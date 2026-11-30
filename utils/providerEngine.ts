import type { LLMProviderConfig, LLMProviderEngine } from '../types';

/**
 * Resolves the backend engine/flavor for a provider configuration so that
 * cloned or custom Ollama / LM Studio / OpenAI / Gemini profiles retain
 * full engine-specific capabilities regardless of their generated `id`.
 */
export const resolveProviderEngine = (
  provider: LLMProviderConfig | null | undefined
): LLMProviderEngine => {
  if (!provider) return 'custom';
  if (provider.engine) return provider.engine;
  if (provider.type === 'google-gemini') return 'google-gemini';
  if (provider.id === 'ollama') return 'ollama';
  if (provider.id === 'lmstudio') return 'lmstudio';
  if (provider.id === 'openai') return 'openai';
  if (provider.id === 'google-gemini') return 'google-gemini';
  return 'custom';
};
