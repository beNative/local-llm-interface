

import { GoogleGenAI, GenerateContentResponse, type GenerateContentConfig } from "@google/genai";
import type { Model, ChatMessage, ChatMessageMetadata, ChatMessageUsage, GenerationConfig, ModelDetails, Config, LLMProviderConfig, ChatMessageContentPart, Tool, ToolCall, ToolResponseMessage } from '../types';
import { logger } from './logger';
import { resolveProviderEngine } from '../utils/providerEngine';
import { getThinkingEffortDefaultBudget, isThinkingDisabled, resolveEffectiveThinkingEffort } from '../utils/generationPresets';
import { parseThoughtAndContent } from '../utils/thoughtParser';

/**
 * Extracts all text content from a ChatMessage, handling both plain
 * string content and multi-part content arrays (text + images).
 */
const getMessageText = (m: ChatMessage): string => {
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) {
        return m.content
            .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
            .map(p => p.text)
            .join('');
    }
    return '';
};

const MODELS_CACHE_TTL_MS = 30_000;

type ProviderCacheKey = string;

interface CachedModelsEntry {
    models: Model[];
    expiresAt: number;
}

interface CachedOllamaDetailsEntry {
    details: ModelDetails;
    modifiedAt?: string;
}

const modelsCache = new Map<ProviderCacheKey, CachedModelsEntry>();
const inflightModelRequests = new Map<ProviderCacheKey, Promise<Model[]>>();
const ollamaDetailsCache = new Map<string, CachedOllamaDetailsEntry>();

const hashString = (value: string): string => {
    let hash = 0;
    for (let i = 0; i < value.length; i += 1) {
        hash = (hash << 5) - hash + value.charCodeAt(i);
        hash |= 0; // Convert to 32bit integer
    }
    return hash.toString(16);
};

const buildProviderCacheKey = (provider: LLMProviderConfig, apiKeys: Config['apiKeys']): ProviderCacheKey => {
    const apiKey = provider.apiKeyName ? apiKeys?.[provider.apiKeyName] ?? '' : '';
    const apiKeyHash = apiKey ? hashString(apiKey) : '';
    const engine = resolveProviderEngine(provider);
    return [provider.id, provider.type, engine, provider.baseUrl, provider.apiKeyName ?? '', apiKeyHash].join('|');
};

const safeParseToolArgs = (rawArgs: string): Record<string, any> => {
    try {
        const parsed = JSON.parse(rawArgs);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
        return { value: parsed };
    } catch (e) {
        logger.warn(`Failed to parse tool call arguments as JSON, using empty object fallback: ${e instanceof Error ? e.message : String(e)}`);
        return {};
    }
};

const CURATED_GEMINI_MODELS: Model[] = [
    {
        id: 'gemini-2.5-flash',
        name: 'gemini-2.5-flash',
        object: 'model',
        created: 0,
        owned_by: 'google',
        details: { family: 'gemini', context_length: 1048576 },
    },
    {
        id: 'gemini-2.5-pro',
        name: 'gemini-2.5-pro',
        object: 'model',
        created: 0,
        owned_by: 'google',
        details: { family: 'gemini', context_length: 1048576 },
    },
    {
        id: 'gemini-2.0-flash',
        name: 'gemini-2.0-flash',
        object: 'model',
        created: 0,
        owned_by: 'google',
        details: { family: 'gemini', context_length: 1048576 },
    },
    {
        id: 'gemini-1.5-flash',
        name: 'gemini-1.5-flash',
        object: 'model',
        created: 0,
        owned_by: 'google',
        details: { family: 'gemini', context_length: 1048576 },
    },
    {
        id: 'gemini-1.5-pro',
        name: 'gemini-1.5-pro',
        object: 'model',
        created: 0,
        owned_by: 'google',
        details: { family: 'gemini', context_length: 2097152 },
    },
];

export const buildOpenAIRequestOptions = (
    provider: LLMProviderConfig,
    generationConfig?: GenerationConfig,
    includeThinkingControls = false,
    modelId?: string
): Record<string, any> => {
    const options: Record<string, any> = {};
    if (!generationConfig) return options;

    const isOllama = resolveProviderEngine(provider) === 'ollama';
    const isGptOss = Boolean(modelId && modelId.toLowerCase().includes('gpt-oss'));

    if (generationConfig.temperature !== undefined) options.temperature = generationConfig.temperature;
    if (generationConfig.topK !== undefined) options.top_k = generationConfig.topK;
    if (generationConfig.topP !== undefined) options.top_p = generationConfig.topP;
    if (generationConfig.minP !== undefined) options.min_p = generationConfig.minP;
    if (generationConfig.repeatPenalty !== undefined) options.repeat_penalty = generationConfig.repeatPenalty;
    if (generationConfig.frequencyPenalty !== undefined) options.frequency_penalty = generationConfig.frequencyPenalty;
    if (generationConfig.presencePenalty !== undefined) options.presence_penalty = generationConfig.presencePenalty;
    if (generationConfig.seed !== undefined && Number.isFinite(generationConfig.seed)) {
        options.seed = Math.trunc(generationConfig.seed);
    }
    if (Array.isArray(generationConfig.stopSequences)) {
        const cleanedStops = generationConfig.stopSequences.map(s => s.trim()).filter(Boolean);
        if (cleanedStops.length > 0) {
            options.stop = cleanedStops;
        }
    }
    if (generationConfig.maxTokens !== undefined && generationConfig.maxTokens > 0) {
        options.max_tokens = generationConfig.maxTokens;
    }
    if (generationConfig.jsonMode) {
        options.response_format = { type: 'json_object' };
    }

    if (includeThinkingControls) {
        const effort = resolveEffectiveThinkingEffort(generationConfig);
        if (effort === 'off') {
            options.thinking = false;
            options.reasoning_effort = 'none';
            if (isOllama) {
                options.think = false;
            }
        } else if (effort === 'low' || effort === 'medium' || effort === 'high') {
            options.reasoning_effort = effort;
            if (isOllama) {
                options.think = isGptOss ? effort : true;
            }
            if (generationConfig.thinkingBudget !== undefined && generationConfig.thinkingBudget > 0) {
                options.thinking_budget = generationConfig.thinkingBudget;
            }
        } else if (effort === 'max') {
            options.reasoning_effort = 'high';
            if (isOllama) {
                options.think = isGptOss ? 'high' : true;
            }
            options.thinking_budget =
                generationConfig.thinkingBudget !== undefined && generationConfig.thinkingBudget > 0
                    ? generationConfig.thinkingBudget
                    : 32768;
        } else if (generationConfig.thinkingBudget !== undefined && generationConfig.thinkingBudget > 0) {
            options.thinking_budget = generationConfig.thinkingBudget;
        }
    }

    if (isOllama) {
        const ollamaOptions: Record<string, any> = {};
        if (generationConfig.maxContext !== undefined && generationConfig.maxContext > 0) {
            ollamaOptions.num_ctx = generationConfig.maxContext;
        }
        if (generationConfig.maxTokens !== undefined && generationConfig.maxTokens > 0) {
            ollamaOptions.num_predict = generationConfig.maxTokens;
        }
        if (generationConfig.minP !== undefined) {
            ollamaOptions.min_p = generationConfig.minP;
        }
        if (generationConfig.repeatPenalty !== undefined) {
            ollamaOptions.repeat_penalty = generationConfig.repeatPenalty;
        }
        if (generationConfig.seed !== undefined && Number.isFinite(generationConfig.seed)) {
            ollamaOptions.seed = Math.trunc(generationConfig.seed);
        }
        if (Object.keys(ollamaOptions).length > 0) {
            options.options = ollamaOptions;
        }
        if (generationConfig.keepAlive && generationConfig.keepAlive.trim()) {
            options.keep_alive = generationConfig.keepAlive.trim();
        }
    }

    return options;
};

export const buildGeminiGenerateConfig = (
    generationConfig?: GenerationConfig,
    systemInstruction?: string,
    tools?: Tool[],
    abortSignal?: AbortSignal
): GenerateContentConfig => {
    const config: GenerateContentConfig = {};

    if (generationConfig?.temperature !== undefined) config.temperature = generationConfig.temperature;
    if (generationConfig?.topP !== undefined) config.topP = generationConfig.topP;
    if (generationConfig?.topK !== undefined) config.topK = generationConfig.topK;
    if (generationConfig?.presencePenalty !== undefined) config.presencePenalty = generationConfig.presencePenalty;
    if (generationConfig?.frequencyPenalty !== undefined) config.frequencyPenalty = generationConfig.frequencyPenalty;
    if (generationConfig?.seed !== undefined && Number.isFinite(generationConfig.seed)) {
        config.seed = Math.trunc(generationConfig.seed);
    }
    if (Array.isArray(generationConfig?.stopSequences)) {
        const cleanedStops = generationConfig.stopSequences.map(s => s.trim()).filter(Boolean);
        if (cleanedStops.length > 0) {
            config.stopSequences = cleanedStops;
        }
    }
    if (generationConfig?.maxTokens !== undefined && generationConfig.maxTokens > 0) {
        config.maxOutputTokens = generationConfig.maxTokens;
    }
    if (generationConfig?.jsonMode) {
        config.responseMimeType = 'application/json';
    }

    const effort = resolveEffectiveThinkingEffort(generationConfig);
    if (effort === 'off') {
        config.thinkingConfig = { thinkingBudget: 0 };
    } else if (effort === 'low' || effort === 'medium' || effort === 'high' || effort === 'max') {
        const customBudget =
            generationConfig?.thinkingBudget !== undefined && generationConfig.thinkingBudget > 0
                ? generationConfig.thinkingBudget
                : getThinkingEffortDefaultBudget(effort);
        config.thinkingConfig = {
            includeThoughts: true,
            ...(customBudget !== undefined ? { thinkingBudget: customBudget } : {}),
        };
    } else if (generationConfig?.thinkingBudget !== undefined && generationConfig.thinkingBudget > 0) {
        config.thinkingConfig = {
            thinkingBudget: generationConfig.thinkingBudget,
            includeThoughts: true,
        };
    } else if (generationConfig?.enableThinking === true || generationConfig?.thinkingEffort === 'auto') {
        config.thinkingConfig = { includeThoughts: true };
    }

    if (systemInstruction) {
        config.systemInstruction = systemInstruction;
    }

    if (tools && tools.length > 0) {
        config.tools = tools.map(t => ({ functionDeclarations: [t.function as any] }));
    }

    if (abortSignal) {
        config.abortSignal = abortSignal;
    }

    return config;
};

const buildOllamaDetailsCacheKey = (baseUrl: string, modelName: string) => `${baseUrl}::${modelName}`;

// Helper function to convert messages to Gemini's format, merging consecutive messages.
const toGeminiContents = (messages: ChatMessage[]): ({ role: 'user' | 'model'; parts: any[] })[] => {
    const mergedContents: ({ role: 'user' | 'model'; parts: any[] })[] = [];
    // Gemini API expects alternating user/model roles. Filter out system messages.
    const relevantMessages = messages.filter(m => m.role !== 'system');

    for (const message of relevantMessages) {
        if ('tool_calls' in message && message.tool_calls) {
            // This is a tool call request, handle accordingly
            const role = 'model'; // Tool calls are from the model
            const parts = message.tool_calls.map(tc => ({
                functionCall: {
                    name: tc.function.name,
                    args: safeParseToolArgs(tc.function.arguments),
                }
            }));

            if (parts.length > 0) {
                 mergedContents.push({ role, parts });
            }
        } else if (message.role === 'tool') {
            // This is a tool response, handle accordingly
            const role = 'user'; // Tool responses are mapped to a "function" role, which is user-like
            const parts = [{
                functionResponse: {
                    name: (message as ToolResponseMessage).name,
                    response: {
                        content: message.content,
                    },
                }
            }];
            mergedContents.push({ role, parts });
        } else {
             // This is a standard text/image message
            const role = message.role === 'assistant' ? 'model' : 'user';
            const parts: any[] = [];
            if (typeof message.content === 'string') {
                if (message.content) {
                    parts.push({ text: message.content });
                }
            } else if (Array.isArray(message.content)) {
                for (const p of message.content) {
                    if (p.type === 'text' && p.text) {
                        parts.push({ text: p.text });
                    } else if (p.type === 'image_url' && p.image_url?.url) {
                        const [header, data] = p.image_url.url.split(',');
                        if (header && data) {
                            const mimeType = header.match(/:(.*?);/)?.[1];
                            if (mimeType) {
                                parts.push({ inlineData: { mimeType, data } });
                            }
                        }
                    }
                }
            }
            
            if (parts.length === 0) {
                continue; // Skip messages with no valid parts
            }
             // Gemini requires alternating roles. If the new message has the same role as the last one, we must must merge.
            const lastEntry = mergedContents.length > 0 ? mergedContents[mergedContents.length - 1] : null;

            if (lastEntry && lastEntry.role === role) {
                lastEntry.parts.push(...parts);
            } else {
                mergedContents.push({ role, parts });
            }
        }
    }
    return mergedContents;
};

export class LLMServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LLMServiceError';
  }
}

export type StreamChunk = 
  { type: 'content'; text: string } | 
  { type: 'tool_calls', tool_calls: ToolCall[] };

const getApiKey = (provider: LLMProviderConfig, apiKeys: Config['apiKeys']): string | undefined => {
    if (!provider.apiKeyName) return undefined;
    
    const keyFromConfig = apiKeys?.[provider.apiKeyName];
    if (keyFromConfig) return keyFromConfig;

    // Fallback for environment variables if available (e.g. during development or if exposed)
    if (typeof process !== 'undefined' && process.env) {
        return process.env[provider.apiKeyName] || process.env.API_KEY;
    }
    
    return undefined;
};

const fetchLmStudioModels = async (provider: LLMProviderConfig): Promise<Model[]> => {
    logger.info("Attempting to fetch rich model metadata from LM Studio's beta REST API.");
    try {
        const rootUrl = new URL(provider.baseUrl);
        rootUrl.pathname = '/api/v0/models'; // Use the beta REST API endpoint
        const response = await fetch(rootUrl.toString());

        if (!response.ok) {
            throw new Error(`Failed to fetch from REST API: ${response.status} ${response.statusText}`);
        }
        
        const data = await response.json();
        if (!data.data || !Array.isArray(data.data)) {
            throw new Error('LM Studio REST API returned an unexpected format.');
        }

        logger.info(`Successfully fetched ${data.data.length} models from LM Studio REST API.`);
        return data.data.map((m: any): Model => ({
            id: m.id,
            name: m.id,
            object: 'model',
            created: 0,
            owned_by: 'lmstudio',
            isLoaded: m.state === 'loaded',
            details: {
                family: m.arch,
                quantization: m.quantization,
                context_length: m.max_context_length || m.max_model_len || m.context_length || m.context_window,
            },
        }));

    } catch (e) {
        logger.warn(`Could not fetch rich metadata from LM Studio REST API: ${e instanceof Error ? e.message : String(e)}. Falling back to OpenAI-compatible endpoint.`);
        
        // Fallback to the standard /v1/models endpoint
        const response = await fetch(`${provider.baseUrl}/models`);
        if (!response.ok) {
          const errorText = await response.text();
          throw new LLMServiceError(`Failed to fetch models: ${response.status} ${response.statusText}. ${errorText}`);
        }
        const data = await response.json();
        
        if (data.data) {
            return data.data.map((m: any) => ({
                ...m,
                name: m.id,
                isLoaded: true, // Models from this endpoint are always loaded
            }));
        }
        return [];
    }
}

export const fetchModels = async (provider: LLMProviderConfig, apiKeys: Config['apiKeys']): Promise<Model[]> => {
  const providerEngine = resolveProviderEngine(provider);
  const cacheKey = buildProviderCacheKey(provider, apiKeys);
  const now = Date.now();

  const cachedModels = modelsCache.get(cacheKey);
  if (cachedModels && cachedModels.expiresAt <= now) {
      modelsCache.delete(cacheKey);
  }

  if (cachedModels && cachedModels.expiresAt > now) {
      logger.debug(`Returning cached model list for provider ${provider.id}.`);
      return cachedModels.models;
  }

  const inflightRequest = inflightModelRequests.get(cacheKey);
  if (inflightRequest) {
      logger.debug(`Joining in-flight model request for provider ${provider.id}.`);
      return inflightRequest;
  }

  const requestPromise = (async (): Promise<Model[]> => {
    try {
      if (provider.type === 'google-gemini' || providerEngine === 'google-gemini') {
          const apiKey = getApiKey(provider, apiKeys);
          if (!apiKey) {
              throw new LLMServiceError(`API key for ${provider.name} is not configured in Settings.`);
          }

          try {
              const ai = new GoogleGenAI({ apiKey });
              const pager = await ai.models.list();
              const listedModels: Model[] = [];
              for await (const m of pager) {
                  const rawName = m.name || '';
                  const id = rawName.replace(/^models\//, '');
                  if (!id || !id.toLowerCase().includes('gemini')) continue;
                  if (Array.isArray(m.supportedActions) && m.supportedActions.length > 0 && !m.supportedActions.includes('generateContent')) {
                      continue;
                  }
                  listedModels.push({
                      id,
                      name: m.displayName || id,
                      object: 'model',
                      created: 0,
                      owned_by: 'google',
                      details: {
                          family: 'gemini',
                          context_length: m.inputTokenLimit || undefined,
                      },
                  });
              }

              if (listedModels.length > 0) {
                  logger.info(`Fetched ${listedModels.length} Google Gemini models dynamically.`);
                  modelsCache.set(cacheKey, { models: listedModels, expiresAt: Date.now() + MODELS_CACHE_TTL_MS });
                  return listedModels;
              }
          } catch (listErr) {
              logger.warn(`Failed to list Google Gemini models dynamically, falling back to curated list: ${listErr instanceof Error ? listErr.message : String(listErr)}`);
          }

          logger.info('Returning curated list of Google Gemini models.');
          modelsCache.set(cacheKey, { models: CURATED_GEMINI_MODELS, expiresAt: Date.now() + MODELS_CACHE_TTL_MS });
          return CURATED_GEMINI_MODELS;
      }

      // Special handling for LM Studio (including cloned LM Studio profiles) to get richer metadata
      if (providerEngine === 'lmstudio') {
          const models = await fetchLmStudioModels(provider);
          modelsCache.set(cacheKey, { models, expiresAt: Date.now() + MODELS_CACHE_TTL_MS });
          return models;
      }

      const headers: Record<string, string> = {};
      if (provider.apiKeyName) {
          const apiKey = getApiKey(provider, apiKeys);
          if (!apiKey) {
              throw new LLMServiceError(`API key for ${provider.name} is not configured in Settings.`);
          }
          headers['Authorization'] = `Bearer ${apiKey}`;
      }

      logger.info(`Fetching models from ${provider.baseUrl}/models`);
      const response = await fetch(`${provider.baseUrl}/models`, { headers });
      if (!response.ok) {
        const errorText = await response.text();
        const errorMsg = `Failed to fetch models: ${response.status} ${response.statusText}. ${errorText}`;
        logger.error(errorMsg);
        throw new LLMServiceError(errorMsg);
      }
      const data = await response.json();
      logger.debug(`Received model data: ${JSON.stringify(data)}`);

      let baseModels: Model[] = [];
      if (data.models) {
          logger.info(`Found ${data.models.length} models (Ollama format).`);
          baseModels = data.models.map((m: any) => ({
               ...m,
               id: m.name,
               created: m.modified_at ? Math.floor(new Date(m.modified_at).getTime() / 1000) : 0,
               owned_by: 'ollama',
               object: 'model',
          }));
      } else if (data.data) {
          logger.info(`Found ${data.data.length} models (${provider.name} format).`);
          baseModels = data.data.map((m: any) => ({
            ...m,
            name: m.id,
            details: {
                ...m.details,
                context_length: m.context_length || m.max_context_length || m.max_model_len || m.context_window || m.max_tokens || m.max_sequence_length || m.max_position_embeddings || m.details?.context_length || m.details?.max_context_length || m.details?.max_model_len
            }
          }));
      } else {
          logger.warn('Models endpoint returned unknown format, no models found.');
          modelsCache.set(cacheKey, { models: [], expiresAt: Date.now() + MODELS_CACHE_TTL_MS });
          return [];
      }

      // If the provider uses Ollama (including cloned Ollama profiles), automatically fetch detailed information for each model.
      if (providerEngine === 'ollama' && baseModels.length > 0) {
          const detailPreparation = baseModels.map(model => {
              const cacheEntryKey = buildOllamaDetailsCacheKey(provider.baseUrl, model.name);
              const cachedDetail = ollamaDetailsCache.get(cacheEntryKey);
              const modifiedAt: string | undefined = (model as any)?.modified_at;
              const useCache = Boolean(cachedDetail && cachedDetail.modifiedAt === modifiedAt);
              return { model, cacheEntryKey, cachedDetail, modifiedAt, useCache };
          });

          const modelsNeedingDetailFetch = detailPreparation.filter(entry => !entry.useCache).length;
          if (modelsNeedingDetailFetch > 0) {
              logger.info(`Fetching details for ${modelsNeedingDetailFetch} Ollama models...`);
          } else {
              logger.debug('All Ollama model details satisfied from cache.');
          }

          const modelsWithDetails = await Promise.all(
              detailPreparation.map(async ({ model, cacheEntryKey, cachedDetail, modifiedAt, useCache }) => {
                  if (useCache && cachedDetail) {
                      logger.debug(`Using cached details for Ollama model ${model.name}.`);
                      const mergedDetails = { ...(model.details || {}), ...cachedDetail.details };
                      return { ...model, details: mergedDetails };
                  }

                  try {
                      const details = await fetchOllamaModelDetails(provider.baseUrl, model.name);
                      ollamaDetailsCache.set(cacheEntryKey, { details, modifiedAt });
                      const mergedDetails = { ...(model.details || {}), ...details };
                      return { ...model, details: mergedDetails };
                  } catch (e) {
                      logger.warn(`Could not fetch details for Ollama model ${model.name}: ${e instanceof Error ? e.message : String(e)}`);
                      return model; // Return model without extended details on error
                  }
              })
          );

          if (modelsNeedingDetailFetch > 0) {
              logger.info('Finished fetching Ollama model details.');
          }

          modelsCache.set(cacheKey, { models: modelsWithDetails, expiresAt: Date.now() + MODELS_CACHE_TTL_MS });
          return modelsWithDetails;
      }

      modelsCache.set(cacheKey, { models: baseModels, expiresAt: Date.now() + MODELS_CACHE_TTL_MS });
      return baseModels;

    } catch (error) {
      if (error instanceof LLMServiceError) throw error;
      logger.error(error instanceof Error ? error : String(error));
      let message = 'Could not connect to the specified server. Make sure the service is running, the Base URL is correct, and your API key is valid.';
      if (typeof window !== 'undefined' && !window.electronAPI) {
          message += ' When running in a browser, this could also be a Cross-Origin (CORS) issue. Using the desktop app is recommended.';
      }
      throw new LLMServiceError(message);
    }
  })();

  inflightModelRequests.set(cacheKey, requestPromise);

  try {
      const models = await requestPromise;
      return models;
  } finally {
      inflightModelRequests.delete(cacheKey);
  }
};

export const fetchOllamaModelDetails = async (baseUrl: string, modelName: string): Promise<ModelDetails> => {
    const rootUrl = new URL(baseUrl);
    rootUrl.pathname = ''; // remove /v1 path
    const showUrl = new URL('/api/show', rootUrl.toString());

    try {
        logger.info(`Fetching details for model ${modelName} from ${showUrl.toString()}`);
        const response = await fetch(showUrl.toString(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: modelName }),
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Failed to fetch model details: ${response.status} ${response.statusText}. ${errorText}`);
        }
        const data = await response.json();
        
        // Try to extract context length from parameters or modelfile
        let context_length: number | undefined = undefined;
        
        // Check parameters string (often contains "num_ctx 8192")
        if (data.parameters) {
            const ctxMatch = data.parameters.match(/num_ctx\s+(\d+)/);
            if (ctxMatch) context_length = parseInt(ctxMatch[1], 10);
        }
        
        // Fallback to modelfile if not in parameters
        if (!context_length && data.modelfile) {
            const ctxMatch = data.modelfile.match(/PARAMETER\s+num_ctx\s+(\d+)/i);
            if (ctxMatch) context_length = parseInt(ctxMatch[1], 10);
        }

        // Fallback to model_info if available (GGUF metadata e.g. <arch>.context_length)
        if (!context_length && data.model_info && typeof data.model_info === 'object') {
            for (const key of Object.keys(data.model_info)) {
                if (key.endsWith('.context_length') && typeof data.model_info[key] === 'number') {
                    context_length = data.model_info[key];
                    break;
                }
            }
        }

        return { 
            ...data.details, 
            modelfile: data.modelfile, 
            parameters: data.parameters, 
            template: data.template,
            context_length
        };
    } catch (error) {
        logger.error(`Error fetching Ollama model details: ${error}`);
        throw error;
    }
};

const textCompletionOpenAI = async (
    provider: LLMProviderConfig,
    apiKeys: Config['apiKeys'],
    modelId: string,
    messages: ChatMessage[],
    generationConfig?: GenerationConfig
): Promise<string> => {
    const { baseUrl, apiKeyName } = provider;
    if (apiKeyName) {
        const apiKey = getApiKey(provider, apiKeys);
        if (!apiKey) throw new LLMServiceError('API key is not configured for this provider.');
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKeyName) {
        headers['Authorization'] = `Bearer ${getApiKey(provider, apiKeys)}`;
    }

    const options = buildOpenAIRequestOptions(provider, generationConfig, false);

    const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: modelId, messages, stream: false, ...options }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new LLMServiceError(`API error: ${response.status} ${response.statusText}. ${errorText}`);
    }
    const data = await response.json();
    const message = data.choices?.[0]?.message;
    const content = message?.content || message?.reasoning_content;
    if (!content) throw new LLMServiceError('API response did not contain message content.');
    return content;
};

const textCompletionGemini = async (
    provider: LLMProviderConfig,
    apiKeys: Config['apiKeys'],
    modelId: string,
    messages: ChatMessage[],
    generationConfig?: GenerationConfig
): Promise<string> => {
    const apiKey = getApiKey(provider, apiKeys);
    if (!apiKey) throw new LLMServiceError('Google Gemini API key is not configured.');
    
    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = messages.find(m => m.role === 'system')?.content as string | undefined;
    
    const contents = toGeminiContents(messages);

    if (contents.length === 0) {
        logger.warn('No valid content to send to Gemini API after filtering.');
        return '';
    }
    
    const config = buildGeminiGenerateConfig(generationConfig, systemInstruction);

    const response: GenerateContentResponse = await ai.models.generateContent({
        model: modelId,
        contents,
        config,
    });
    
    return response.text ?? '';
};

export const generateTextCompletion = async (
  provider: LLMProviderConfig,
  apiKeys: Config['apiKeys'],
  modelId: string,
  messages: ChatMessage[],
  generationConfig?: GenerationConfig
): Promise<string> => {
  try {
    logger.info(`Requesting non-streaming text completion from model ${modelId} via ${provider.name}`);

    if (provider.type === 'google-gemini') {
        return await textCompletionGemini(provider, apiKeys, modelId, messages, generationConfig);
    }
    
    // Default to OpenAI-compatible
    return await textCompletionOpenAI(provider, apiKeys, modelId, messages, generationConfig);

  } catch (error) {
     if (error instanceof LLMServiceError) throw error;
     if (error instanceof Error) {
        logger.error(error);
        throw error;
     }
     const unknownError = new LLMServiceError('An unknown error occurred during text completion.');
     logger.error(unknownError);
     throw unknownError;
  }
};

const streamChatCompletionGemini = async (
    provider: LLMProviderConfig,
    apiKeys: Config['apiKeys'],
    modelId: string,
    messages: ChatMessage[],
    tools: Tool[] | undefined,
    signal: AbortSignal,
    onChunk: (chunk: StreamChunk) => void,
    onError: (error: Error) => void,
    onDone: (metadata: ChatMessageMetadata) => void,
    startTime: number,
    generationConfig?: GenerationConfig
) => {
    const apiKey = getApiKey(provider, apiKeys);
    if (!apiKey) {
        onError(new LLMServiceError('Google Gemini API key is not configured.'));
        return;
    }

    try {
        const ai = new GoogleGenAI({ apiKey });
        const systemInstruction = messages.find(m => m.role === 'system')?.content as string || undefined;
        const contents = toGeminiContents(messages);

        if (contents.length === 0) {
            logger.warn('Aborting Gemini stream: No valid content to send after filtering.');
            onDone({});
            return;
        }

        const config = buildGeminiGenerateConfig(generationConfig, systemInstruction, tools, signal);

        let fullText = '';
        let usage: ChatMessageMetadata['usage'] = undefined;
        let firstTokenTime: number | null = null;
        let thinkingStartTime: number | null = null;
        let thinkingEndTime: number | null = null;
        let providerThinkingTokens: number | undefined = undefined;
        let isInsideThought = false;

        const stream = await ai.models.generateContentStream({
            model: modelId,
            contents,
            config,
        });

        for await (const chunk of stream) {
            if (signal.aborted) break;

            const parts = chunk.candidates?.[0]?.content?.parts || [];
            let emittedPartText = false;

            for (const part of parts as Array<{ text?: string; thought?: boolean; functionCall?: any }>) {
                if (part.thought && part.text) {
                    emittedPartText = true;
                    const now = Date.now();
                    if (!firstTokenTime) firstTokenTime = now;
                    if (!thinkingStartTime) thinkingStartTime = now;
                    let chunkToEmit = part.text;
                    if (!isInsideThought) {
                        chunkToEmit = `<think>\n${part.text}`;
                        isInsideThought = true;
                    }
                    fullText += chunkToEmit;
                    onChunk({ type: 'content', text: chunkToEmit });
                } else if (part.text) {
                    emittedPartText = true;
                    const now = Date.now();
                    if (!firstTokenTime) firstTokenTime = now;
                    let chunkToEmit = part.text;
                    if (isInsideThought) {
                        chunkToEmit = `\n</think>\n${part.text}`;
                        isInsideThought = false;
                        if (!thinkingEndTime) thinkingEndTime = now;
                    }
                    fullText += chunkToEmit;
                    onChunk({ type: 'content', text: chunkToEmit });
                }
            }

            if (!emittedPartText && chunk.text) {
                const now = Date.now();
                if (!firstTokenTime) firstTokenTime = now;
                let chunkToEmit = chunk.text;
                if (isInsideThought) {
                    chunkToEmit = `\n</think>\n${chunk.text}`;
                    isInsideThought = false;
                    if (!thinkingEndTime) thinkingEndTime = now;
                }
                fullText += chunkToEmit;
                onChunk({ type: 'content', text: chunkToEmit });
            }

            const functionCalls = parts
                .filter((p: any) => Boolean(p?.functionCall))
                .map((p: any) => p.functionCall);
            if (functionCalls.length > 0) {
                const tool_calls: ToolCall[] = functionCalls.map((fc: any) => {
                    const buffer = new Uint8Array(8);
                    window.crypto.getRandomValues(buffer);
                    const idSuffix = Array.from(buffer, byte => ('0' + byte.toString(16)).slice(-2)).join('');
                    return {
                        id: `call_${idSuffix}`,
                        type: 'function',
                        function: {
                            name: fc.name,
                            arguments: JSON.stringify(fc.args ?? {}),
                        }
                    };
                });
                onChunk({ type: 'tool_calls', tool_calls });
            }

            const usageMetadata = chunk.usageMetadata as any;
            if (usageMetadata) {
                if (typeof usageMetadata.thoughtsTokenCount === 'number' && usageMetadata.thoughtsTokenCount > 0) {
                    providerThinkingTokens = usageMetadata.thoughtsTokenCount;
                }
                usage = {
                    prompt_tokens: usageMetadata.promptTokenCount ?? 0,
                    completion_tokens: usageMetadata.candidatesTokenCount ?? 0,
                    total_tokens: usageMetadata.totalTokenCount ?? ((usageMetadata.promptTokenCount ?? 0) + (usageMetadata.candidatesTokenCount ?? 0)),
                    ...(providerThinkingTokens !== undefined ? { reasoning_tokens: providerThinkingTokens } : {}),
                };
            }
        }

        if (isInsideThought) {
            const closeTag = '\n</think>';
            fullText += closeTag;
            onChunk({ type: 'content', text: closeTag });
            if (!thinkingEndTime) thinkingEndTime = Date.now();
        }
        
        const endTime = Date.now();
        const duration = (endTime - startTime) / 1000;
        
        if (!usage && fullText) {
            const historyText = messages.map(getMessageText).join('\n');
            const promptEst = Math.ceil(historyText.length / 3.5);
            const completionEst = Math.ceil(fullText.length / 3.5);
            usage = { 
                prompt_tokens: promptEst, 
                completion_tokens: completionEst, 
                total_tokens: promptEst + completionEst 
            };
        }
        
        let speed: number | undefined = undefined;
        if (usage?.completion_tokens) {
            const generationDuration = firstTokenTime ? (endTime - firstTokenTime) / 1000 : duration;
            if (generationDuration > 0) {
                speed = usage.completion_tokens / generationDuration;
            }
        }

        const ttft = firstTokenTime ? (firstTokenTime - startTime) / 1000 : undefined;
        const parsedThought = parseThoughtAndContent(fullText).thought;
        const thinkingDuration = thinkingStartTime
            ? Math.max(0.01, ((thinkingEndTime ?? endTime) - thinkingStartTime) / 1000)
            : undefined;
        const thinkingTokens = providerThinkingTokens ?? (parsedThought ? Math.ceil(parsedThought.length / 3.5) : undefined);
        const thinkingEffort = (parsedThought || thinkingTokens) ? resolveEffectiveThinkingEffort(generationConfig) : undefined;
        onDone({ usage, speed, duration, ttft, thinkingDuration, thinkingTokens, thinkingEffort });

    } catch (e) {
        if (signal.aborted || (e instanceof Error && e.name === 'AbortError')) {
            logger.info('Gemini chat stream aborted by user.');
            onDone({});
            return;
        }
        onError(e instanceof Error ? e : new Error(String(e)));
    }
};


export const streamChatCompletion = async (
  provider: LLMProviderConfig,
  apiKeys: Config['apiKeys'],
  modelId: string,
  messages: ChatMessage[],
  tools: Tool[] | undefined,
  signal: AbortSignal,
  onChunk: (chunk: StreamChunk) => void,
  onError: (error: Error) => void,
  onDone: (metadata: ChatMessageMetadata) => void,
  generationConfig?: GenerationConfig
) => {
  const startTime = Date.now();
  
  if (provider.type === 'google-gemini') {
      await streamChatCompletionGemini(provider, apiKeys, modelId, messages, tools, signal, onChunk, onError, onDone, startTime, generationConfig);
      return;
  }
  
  // Default to OpenAI-compatible
  try {
    logger.info(`Starting chat completion stream with model ${modelId}`);
    
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (provider.apiKeyName) {
        const apiKey = getApiKey(provider, apiKeys);
        if (!apiKey) throw new LLMServiceError(`API Key for ${provider.name} not configured.`);
        headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const options = buildOpenAIRequestOptions(provider, generationConfig, true, modelId);

    let normalizedMessages = messages.map(m => {
        if (Array.isArray(m.content)) {
            return {
                ...m,
                content: m.content.map(p => {
                    if (p.type === 'image_url' && !p.image_url.detail) {
                        return { ...p, image_url: { ...p.image_url, detail: 'auto' } };
                    }
                    return p;
                })
            };
        }
        return m;
    });

    if (isThinkingDisabled(generationConfig)) {
        const NO_THINK_DIRECTIVE = `\n\n[SYSTEM DIRECTIVE: Answer directly and concisely. Do NOT generate internal <think> reasoning blocks or chain-of-thought tags.]`;
        const sysIndex = normalizedMessages.findIndex(m => m.role === 'system');
        if (sysIndex >= 0 && typeof normalizedMessages[sysIndex].content === 'string') {
            normalizedMessages[sysIndex] = {
                ...normalizedMessages[sysIndex],
                content: (normalizedMessages[sysIndex].content as string) + NO_THINK_DIRECTIVE
            };
        } else {
            normalizedMessages = [{ role: 'system', content: NO_THINK_DIRECTIVE.trim() }, ...normalizedMessages];
        }
    }

    const body: Record<string, any> = {
      model: modelId,
      messages: normalizedMessages,
      stream: true,
      stream_options: { include_usage: true },
      ...options,
    };
    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = "auto";
    }

    const response = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new LLMServiceError(`API error: ${response.status} ${response.statusText}. ${errorText}`);
    }

    if (!response.body) throw new LLMServiceError('Response body is empty.');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    let fullText = '';
    let usage: ChatMessageMetadata['usage'] = undefined;
    let firstTokenTime: number | null = null;
    let thinkingStartTime: number | null = null;
    let thinkingEndTime: number | null = null;
    let providerReasoningTokens: number | undefined = undefined;
    let lineBuffer = '';

    let toolCallChunks: { [key: number]: { id: string, name: string, arguments: string } } = {};
    let isInsideReasoningDelta = false;

    while (true) {
        const { done, value } = await reader.read();
        
        if (done) {
          // Process any remaining data in the buffer if it doesn't end with a newline
          if (lineBuffer.trim()) {
            processLine(lineBuffer.trim());
          }

          if (isInsideReasoningDelta) {
            const closeChunk = '\n</think>';
            isInsideReasoningDelta = false;
            fullText += closeChunk;
            onChunk({ type: 'content', text: closeChunk });
            if (!thinkingEndTime) thinkingEndTime = Date.now();
          }

          const endTime = Date.now();
          const duration = (endTime - startTime) / 1000;
          
          if (!usage && fullText) {
              const historyText = messages.map(getMessageText).join('\n');
              const promptEst = Math.ceil(historyText.length / 3.5);
              const completionEst = Math.ceil(fullText.length / 3.5);
              usage = { 
                  prompt_tokens: promptEst, 
                  completion_tokens: completionEst, 
                  total_tokens: promptEst + completionEst 
              };
          }

          if (usage && providerReasoningTokens !== undefined && usage.reasoning_tokens === undefined) {
              usage = { ...usage, reasoning_tokens: providerReasoningTokens };
          }

          let speed: number | undefined = undefined;
          if (usage?.completion_tokens) {
            const generationDuration = firstTokenTime ? (endTime - firstTokenTime) / 1000 : duration;
            if (generationDuration > 0) {
                speed = usage.completion_tokens / generationDuration;
            }
          }
          logger.info('Chat stream finished.');
          const ttft = firstTokenTime ? (firstTokenTime - startTime) / 1000 : undefined;
          const parsedThought = parseThoughtAndContent(fullText).thought;
          const thinkingDuration = thinkingStartTime
              ? Math.max(0.01, ((thinkingEndTime ?? endTime) - thinkingStartTime) / 1000)
              : undefined;
          const thinkingTokens = providerReasoningTokens ?? (parsedThought ? Math.ceil(parsedThought.length / 3.5) : undefined);
          const thinkingEffort = (parsedThought || thinkingTokens) ? resolveEffectiveThinkingEffort(generationConfig) : undefined;
          onDone({ usage, speed, duration, ttft, thinkingDuration, thinkingTokens, thinkingEffort });
          break;
        }

        const textChunk = decoder.decode(value, { stream: true });
        lineBuffer += textChunk;

        let lineEndIndex;
        while ((lineEndIndex = lineBuffer.indexOf('\n')) !== -1) {
            const line = lineBuffer.slice(0, lineEndIndex).trim();
            lineBuffer = lineBuffer.slice(lineEndIndex + 1);
            if (line) {
                processLine(line);
            }
        }
    }

    function processLine(line: string) {
        if (line.startsWith('data: ')) {
            const data = line.substring(6);
            if (data.trim() === '[DONE]') {
                return;
            }
            try {
                const json = JSON.parse(data);
                const delta = json.choices?.[0]?.delta;
                
                // Support both standard content and API-level reasoning_content / reasoning fields
                const reasoningDelta = delta?.reasoning_content || delta?.reasoning;
                if (reasoningDelta) {
                    const now = Date.now();
                    if (!firstTokenTime) firstTokenTime = now;
                    if (!thinkingStartTime) thinkingStartTime = now;
                    let chunkToEmit = reasoningDelta;
                    if (!isInsideReasoningDelta && !fullText.includes('<think>')) {
                        chunkToEmit = `<think>\n${reasoningDelta}`;
                        isInsideReasoningDelta = true;
                    }
                    fullText += chunkToEmit;
                    onChunk({ type: 'content', text: chunkToEmit });
                    return;
                }

                if (isInsideReasoningDelta && delta?.content) {
                    // Close thinking block when transitioning back to normal content
                    const now = Date.now();
                    const closeChunk = `\n</think>\n${delta.content}`;
                    isInsideReasoningDelta = false;
                    if (!thinkingEndTime) thinkingEndTime = now;
                    fullText += closeChunk;
                    onChunk({ type: 'content', text: closeChunk });
                    return;
                }
                
                const contentChunk = delta?.content;
                
                if (contentChunk) {
                    const now = Date.now();
                    if (!firstTokenTime) firstTokenTime = now;
                    fullText += contentChunk;
                    if (!thinkingStartTime && (fullText.includes('<think>') || fullText.includes('<thought>'))) {
                        thinkingStartTime = now;
                    }
                    if (thinkingStartTime && !thinkingEndTime && (fullText.includes('</think>') || fullText.includes('</thought>'))) {
                        thinkingEndTime = now;
                    }
                    onChunk({ type: 'content', text: contentChunk });
                }
                
                // Handle tool call streaming
                if (delta?.tool_calls) {
                    for (const toolCall of delta.tool_calls) {
                        const index = toolCall.index;
                        if (!toolCallChunks[index]) {
                            toolCallChunks[index] = { id: '', name: '', arguments: '' };
                        }
                        if (toolCall.id) toolCallChunks[index].id = toolCall.id;
                        if (toolCall.function?.name) toolCallChunks[index].name += toolCall.function.name;
                        if (toolCall.function?.arguments) toolCallChunks[index].arguments += toolCall.function.arguments;
                    }
                }

                const finishReason = json.choices?.[0]?.finish_reason;
                // Emit tool calls on 'tool_calls' (OpenAI) or 'stop' (Ollama) when chunks exist
                if (finishReason && Object.keys(toolCallChunks).length > 0) {
                    const final_tool_calls: ToolCall[] = Object.values(toolCallChunks).map(tc => ({
                        id: tc.id,
                        type: 'function',
                        function: { name: tc.name, arguments: tc.arguments }
                    }));
                    if (final_tool_calls.length > 0) {
                        onChunk({ type: 'tool_calls', tool_calls: final_tool_calls });
                    }
                    toolCallChunks = {};
                }

                if (json.usage) {
                    const rawReasoningTokens =
                        json.usage.completion_tokens_details?.reasoning_tokens ??
                        json.usage.reasoning_tokens;
                    if (typeof rawReasoningTokens === 'number' && rawReasoningTokens > 0) {
                        providerReasoningTokens = rawReasoningTokens;
                    }
                    usage = {
                        prompt_tokens: json.usage.prompt_tokens ?? 0,
                        completion_tokens: json.usage.completion_tokens ?? 0,
                        total_tokens: json.usage.total_tokens ?? ((json.usage.prompt_tokens ?? 0) + (json.usage.completion_tokens ?? 0)),
                        ...(providerReasoningTokens !== undefined ? { reasoning_tokens: providerReasoningTokens } : {}),
                    };
                }
                if (json.done === true && json.prompt_eval_count !== undefined) {
                    usage = {
                        prompt_tokens: json.prompt_eval_count,
                        completion_tokens: json.eval_count,
                        total_tokens: json.prompt_eval_count + (json.eval_count || 0),
                    };
                }
            } catch (e) {
                logger.warn(`Could not parse stream data chunk: ${e}, Data: "${line}"`);
            }
        }
    }


  } catch (error) {
     if (error instanceof Error && error.name === 'AbortError') {
        logger.info('Chat stream aborted by user.');
        onDone({});
        return;
     }
     onError(error instanceof Error ? error : new Error(String(error)));
  }
};