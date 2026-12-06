import { describe, expect, it } from 'vitest';
import type { ChatMessage, ChatSession, LLMProviderConfig, Model, SystemStats } from '../types';
import {
  analyzeSessionContext,
  estimateVramContextFit,
  pruneToolOutputsInMessages,
} from '../utils/contextAnalytics';

const ollamaProvider: LLMProviderConfig = {
  id: 'ollama',
  name: 'Ollama',
  baseUrl: 'http://localhost:11434/v1',
  type: 'openai-compatible',
  engine: 'ollama',
  isCustom: false,
};

const openaiProvider: LLMProviderConfig = {
  id: 'openai',
  name: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  type: 'openai-compatible',
  engine: 'openai',
  apiKeyName: 'OPENAI_API_KEY',
  isCustom: false,
};

const localModel: Model = {
  id: 'qwen3:32b',
  name: 'qwen3:32b',
  object: 'model',
  created: 0,
  owned_by: 'ollama',
  details: { parameter_size: '32B', context_length: 131072 },
};

describe('contextAnalytics utilities', () => {
  it('breaks down session context segments, heaviest messages, and per-turn telemetry', () => {
    const bigToolOutput = 'line of file content\n'.repeat(250);
    const messages: ChatMessage[] = [
      { id: 'sys-1', role: 'system', content: 'You are a helpful coding assistant.' },
      { id: 'u-1', role: 'user', content: 'Read main.ts and explain the architecture.' },
      {
        id: 'a-1',
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'readFile', arguments: '{"path":"main.ts"}' },
          },
        ],
        metadata: {
          usage: { prompt_tokens: 400, completion_tokens: 50, total_tokens: 450 },
          speed: 50,
          ttft: 0.3,
          duration: 1.3,
        },
      },
      {
        id: 't-1',
        role: 'tool',
        tool_call_id: 'call_1',
        name: 'readFile',
        content: bigToolOutput,
      },
      {
        id: 'a-2',
        role: 'assistant',
        content: '<think>Analyzing structure</think>\nHere is the architecture overview.',
        metadata: {
          usage: { prompt_tokens: 2100, completion_tokens: 300, total_tokens: 2400 },
          thinkingTokens: 80,
          speed: 40,
          ttft: 0.5,
          duration: 8.0,
        },
      },
    ];

    const session: ChatSession = {
      id: 'sess-1',
      name: 'Test',
      modelId: 'qwen3:32b',
      providerId: 'ollama',
      messages,
      systemPromptId: null,
      projectId: 'proj-1',
      agentToolsEnabled: true,
      generationConfig: { maxContext: 32768, maxTokens: 4096 },
      createdAt: 1,
      updatedAt: 2,
    };

    const breakdown = analyzeSessionContext({
      session,
      currentModel: localModel,
      provider: ollamaProvider,
      draftInput: 'Can you refactor the IPC handlers?',
      hasProjectTools: true,
    });

    expect(breakdown.maxContext).toBe(32768);
    expect(breakdown.historyTokens).toBe(2400);
    expect(breakdown.draftTokens).toBeGreaterThan(0);
    expect(breakdown.reservedTokens).toBe(4096);
    expect(breakdown.isLocalModel).toBe(true);
    expect(breakdown.effectiveLocalZonePercent).toBe(65);
    expect(breakdown.prunableToolCount).toBe(1);
    expect(breakdown.prunableToolTokens).toBeGreaterThan(0);

    // Heaviest item should be the big readFile tool output pointing to the visible tool-call assistant card
    expect(breakdown.heaviestMessages[0].isToolOutput).toBe(true);
    expect(breakdown.heaviestMessages[0].targetDomId).toBe('a-1');

    // Per-turn metrics and session totals
    expect(breakdown.turnMetrics).toHaveLength(2);
    expect(breakdown.sessionTotals.totalPromptTokens).toBe(2500);
    expect(breakdown.sessionTotals.totalCompletionTokens).toBe(350);
    expect(breakdown.sessionTotals.totalThinkingTokens).toBe(80);
    expect(breakdown.sessionTotals.avgSpeed).toBeCloseTo(45, 5);
    expect(breakdown.sessionTotals.avgTtft).toBeCloseTo(0.4, 5);
    expect(breakdown.sessionTotals.estimatedCostUsd).toBeNull();
  });

  it('estimates cloud API cost for OpenAI models', () => {
    const session: ChatSession = {
      id: 'sess-cloud',
      name: 'Cloud',
      modelId: 'gpt-4o',
      providerId: 'openai',
      messages: [
        { id: 'u-1', role: 'user', content: 'Hello' },
        {
          id: 'a-1',
          role: 'assistant',
          content: 'Hi!',
          metadata: {
            usage: { prompt_tokens: 100_000, completion_tokens: 50_000, total_tokens: 150_000 },
          },
        },
      ],
      systemPromptId: null,
      projectId: null,
      createdAt: 1,
      updatedAt: 2,
    };

    const breakdown = analyzeSessionContext({
      session,
      provider: openaiProvider,
      draftInput: '',
    });

    expect(breakdown.isLocalModel).toBe(false);
    // 0.1M * $2.5 + 0.05M * $10.0 = $0.25 + $0.50 = $0.75
    expect(breakdown.sessionTotals.estimatedCostUsd).toBeCloseTo(0.75, 4);
  });

  it('prunes verbose tool outputs cleanly and is idempotent', () => {
    const messages: ChatMessage[] = [
      { id: 'u-1', role: 'user', content: 'Inspect files' },
      { id: 't-1', role: 'tool', tool_call_id: 'c1', name: 'readFile', content: 'x'.repeat(2100) },
      { id: 't-2', role: 'tool', tool_call_id: 'c2', name: 'listFiles', content: 'small.ts' },
    ];

    const first = pruneToolOutputsInMessages(messages);
    expect(first.prunedCount).toBe(1);
    expect(first.savedTokens).toBeGreaterThan(500);
    expect((first.nextMessages[1] as any).content).toContain('[Pruned tool output from "readFile"');
    expect((first.nextMessages[2] as any).content).toBe('small.ts');

    const second = pruneToolOutputsInMessages(first.nextMessages);
    expect(second.prunedCount).toBe(0);
    expect(second.savedTokens).toBe(0);
  });

  it('estimates local VRAM KV-cache fit accurately and skips cloud providers', () => {
    const gb = 1024 * 1024 * 1024;
    const stats8Gb: SystemStats = {
      cpu: 20,
      memory: { used: 16 * gb, total: 32 * gb },
      gpu: 40,
      vram: { used: 6 * gb, total: 8 * gb },
    };

    const exceeds = estimateVramContextFit({
      maxContext: 131072,
      currentModel: localModel,
      systemStats: stats8Gb,
      provider: ollamaProvider,
    });
    expect(exceeds?.status).toBe('exceeds');

    const ok = estimateVramContextFit({
      maxContext: 4096,
      currentModel: { ...localModel, id: 'llama3.1:8b', details: { parameter_size: '8B' } },
      systemStats: { ...stats8Gb, vram: { used: 4 * gb, total: 24 * gb } },
      provider: ollamaProvider,
    });
    expect(ok?.status).toBe('ok');

    const cloud = estimateVramContextFit({
      maxContext: 131072,
      currentModel: localModel,
      systemStats: stats8Gb,
      provider: openaiProvider,
    });
    expect(cloud).toBeNull();
  });
});
