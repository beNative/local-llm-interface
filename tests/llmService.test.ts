import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildGeminiGenerateConfig,
  buildOpenAIRequestOptions,
  streamChatCompletion,
  type StreamChunk,
} from '../services/llmService';
import type { ChatMessageMetadata, LLMProviderConfig } from '../types';

const createSseStream = (chunks: string[]): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('llmService streamChatCompletion', () => {
  it('sends stream_options.include_usage, parses reasoning_content, content, and usage', async () => {
    let capturedBody: any = null;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body));
      const sse = [
        'data: {"choices":[{"delta":{"reasoning_content":"Thinking step"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Final answer"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":8,"total_tokens":20}}\n\n',
        'data: [DONE]\n\n',
      ];
      return new Response(createSseStream(sse), { status: 200 });
    });

    const provider: LLMProviderConfig = {
      id: 'custom_ollama_clone',
      name: 'Ollama Clone',
      baseUrl: 'http://localhost:11434/v1',
      type: 'openai-compatible',
      engine: 'ollama',
      isCustom: true,
    };

    const chunks: StreamChunk[] = [];
    let finalMeta: ChatMessageMetadata | undefined;
    let streamError: Error | null = null;

    await streamChatCompletion(
      provider,
      undefined,
      'qwen3:8b',
      [{ role: 'user', content: 'hello' }],
      undefined,
      new AbortController().signal,
      (c) => chunks.push(c),
      (err) => { streamError = err; },
      (meta) => { finalMeta = meta; },
      { maxContext: 32768, maxTokens: 4096 },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(streamError).toBeNull();
    expect(capturedBody.stream_options).toEqual({ include_usage: true });
    // Cloned Ollama provider retains Ollama-specific num_ctx/num_predict options
    expect(capturedBody.options).toEqual({ num_ctx: 32768, num_predict: 4096 });

    const combinedText = chunks
      .filter((c): c is { type: 'content'; text: string } => c.type === 'content')
      .map(c => c.text)
      .join('');
    expect(combinedText).toBe('<think>\nThinking step\n</think>\nFinal answer');
    expect(finalMeta?.usage).toEqual({ prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 });
  });

  it('assembles streamed tool_calls chunks cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        createSseStream([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read","arguments":"{\\"path\\":"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"File","arguments":"\\"a.txt\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
          'data: [DONE]\n\n',
        ]),
        { status: 200 },
      ),
    );

    const provider: LLMProviderConfig = {
      id: 'openai',
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      type: 'openai-compatible',
      engine: 'openai',
      apiKeyName: 'openAI',
      isCustom: false,
    };

    const chunks: StreamChunk[] = [];
    await streamChatCompletion(
      provider,
      { openAI: 'sk-test' },
      'gpt-4o',
      [{ role: 'user', content: 'read a.txt' }],
      undefined,
      new AbortController().signal,
      (c) => chunks.push(c),
      (err) => { throw err; },
      () => undefined,
    );

    const toolChunk = chunks.find(c => c.type === 'tool_calls');
    expect(toolChunk).toEqual({
      type: 'tool_calls',
      tool_calls: [
        {
          id: 'call_1',
          type: 'function',
          function: { name: 'readFile', arguments: '{"path":"a.txt"}' },
        },
      ],
    });
  });
});

describe('generation config payload builders', () => {
  it('decouples maxContext from max_tokens and maps advanced sampling + Ollama options', () => {
    const ollamaProvider: LLMProviderConfig = {
      id: 'custom_ollama',
      name: 'Remote Ollama',
      baseUrl: 'http://192.168.1.20:11434/v1',
      type: 'openai-compatible',
      engine: 'ollama',
      isCustom: true,
    };

    const optsWithoutMaxTokens = buildOpenAIRequestOptions(ollamaProvider, {
      maxContext: 131072,
      minP: 0.05,
      repeatPenalty: 1.15,
      frequencyPenalty: 0.2,
      presencePenalty: 0.1,
      seed: 42,
      stopSequences: ['###', '  '],
      keepAlive: '30m',
      jsonMode: true,
    });

    expect(optsWithoutMaxTokens.max_tokens).toBeUndefined();
    expect(optsWithoutMaxTokens.min_p).toBe(0.05);
    expect(optsWithoutMaxTokens.repeat_penalty).toBe(1.15);
    expect(optsWithoutMaxTokens.frequency_penalty).toBe(0.2);
    expect(optsWithoutMaxTokens.presence_penalty).toBe(0.1);
    expect(optsWithoutMaxTokens.seed).toBe(42);
    expect(optsWithoutMaxTokens.stop).toEqual(['###']);
    expect(optsWithoutMaxTokens.response_format).toEqual({ type: 'json_object' });
    expect(optsWithoutMaxTokens.keep_alive).toBe('30m');
    expect(optsWithoutMaxTokens.options).toEqual({
      num_ctx: 131072,
      min_p: 0.05,
      repeat_penalty: 1.15,
      seed: 42,
    });
  });

  it('maps advanced sampling fields cleanly into Gemini GenerateContentConfig', () => {
    const geminiConfig = buildGeminiGenerateConfig({
      temperature: 0.4,
      topP: 0.9,
      topK: 32,
      maxTokens: 4096,
      presencePenalty: 0.3,
      frequencyPenalty: 0.2,
      seed: 123,
      stopSequences: ['STOP'],
      jsonMode: true,
    });

    expect(geminiConfig).toMatchObject({
      temperature: 0.4,
      topP: 0.9,
      topK: 32,
      maxOutputTokens: 4096,
      presencePenalty: 0.3,
      frequencyPenalty: 0.2,
      seed: 123,
      stopSequences: ['STOP'],
      responseMimeType: 'application/json',
    });
  });

  it('maps Thinking Effort levels across OpenAI, Ollama, gpt-oss, and Gemini', () => {
    const openaiProvider: LLMProviderConfig = {
      id: 'openai',
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      type: 'openai-compatible',
      engine: 'openai',
      apiKeyName: 'OPENAI_API_KEY',
      isCustom: false,
    };
    const ollamaProvider: LLMProviderConfig = {
      id: 'ollama',
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
      type: 'openai-compatible',
      engine: 'ollama',
      isCustom: false,
    };

    const openaiHigh = buildOpenAIRequestOptions(openaiProvider, { thinkingEffort: 'high' }, true, 'o3-mini');
    expect(openaiHigh.reasoning_effort).toBe('high');
    expect(openaiHigh.think).toBeUndefined();

    const openaiMax = buildOpenAIRequestOptions(openaiProvider, { thinkingEffort: 'max' }, true, 'o3');
    expect(openaiMax.reasoning_effort).toBe('high');
    expect(openaiMax.thinking_budget).toBe(32768);

    const ollamaOff = buildOpenAIRequestOptions(ollamaProvider, { thinkingEffort: 'off' }, true, 'qwen3:32b');
    expect(ollamaOff.think).toBe(false);
    expect(ollamaOff.thinking).toBe(false);
    expect(ollamaOff.reasoning_effort).toBe('none');

    const ollamaQwenMed = buildOpenAIRequestOptions(ollamaProvider, { thinkingEffort: 'medium' }, true, 'qwen3:32b');
    expect(ollamaQwenMed.think).toBe(true);
    expect(ollamaQwenMed.reasoning_effort).toBe('medium');

    const ollamaGptOssMed = buildOpenAIRequestOptions(ollamaProvider, { thinkingEffort: 'medium' }, true, 'gpt-oss:20b');
    expect(ollamaGptOssMed.think).toBe('medium');
    expect(ollamaGptOssMed.reasoning_effort).toBe('medium');

    const geminiLow = buildGeminiGenerateConfig({ thinkingEffort: 'low' });
    expect(geminiLow.thinkingConfig).toEqual({ includeThoughts: true, thinkingBudget: 1024 });

    const geminiCustom = buildGeminiGenerateConfig({ thinkingEffort: 'high', thinkingBudget: 12000 });
    expect(geminiCustom.thinkingConfig).toEqual({ includeThoughts: true, thinkingBudget: 12000 });

    const geminiOff = buildGeminiGenerateConfig({ thinkingEffort: 'off' });
    expect(geminiOff.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });
});
