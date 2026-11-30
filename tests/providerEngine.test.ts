import { describe, expect, it } from 'vitest';
import { resolveProviderEngine } from '../utils/providerEngine';
import type { LLMProviderConfig } from '../types';

describe('resolveProviderEngine', () => {
  it('returns explicit engine even for custom/cloned provider IDs', () => {
    const clonedOllama: LLMProviderConfig = {
      id: 'custom_1730000000000',
      name: 'Ollama (Copy)',
      baseUrl: 'http://192.168.1.50:11434/v1',
      type: 'openai-compatible',
      engine: 'ollama',
      isCustom: true,
    };
    expect(resolveProviderEngine(clonedOllama)).toBe('ollama');

    const clonedLmStudio: LLMProviderConfig = {
      id: 'custom_1730000000001',
      name: 'LMStudio LAN',
      baseUrl: 'http://192.168.1.51:1234/v1',
      type: 'openai-compatible',
      engine: 'lmstudio',
      isCustom: true,
    };
    expect(resolveProviderEngine(clonedLmStudio)).toBe('lmstudio');
  });

  it('falls back to legacy built-in provider IDs when engine is omitted', () => {
    expect(resolveProviderEngine({
      id: 'ollama',
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
      type: 'openai-compatible',
      isCustom: false,
    })).toBe('ollama');

    expect(resolveProviderEngine({
      id: 'lmstudio',
      name: 'LMStudio',
      baseUrl: 'http://127.0.0.1:1234/v1',
      type: 'openai-compatible',
      isCustom: false,
    })).toBe('lmstudio');

    expect(resolveProviderEngine({
      id: 'custom_gemini',
      name: 'Gemini',
      baseUrl: 'gemini-api',
      type: 'google-gemini',
      isCustom: true,
    })).toBe('google-gemini');
  });

  it('defaults to custom for unknown or null providers', () => {
    expect(resolveProviderEngine(null)).toBe('custom');
    expect(resolveProviderEngine(undefined)).toBe('custom');
    expect(resolveProviderEngine({
      id: 'custom_vllm',
      name: 'vLLM',
      baseUrl: 'http://localhost:8000/v1',
      type: 'openai-compatible',
      isCustom: true,
    })).toBe('custom');
  });
});
