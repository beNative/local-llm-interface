import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamChatCompletion, type StreamChunk } from '../services/llmService';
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
