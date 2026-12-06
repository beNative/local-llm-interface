import { describe, expect, it } from 'vitest';
import {
  SAMPLING_PRESETS,
  buildThinkingEffortUpdate,
  detectModelCapabilities,
  formatCompactTokenCount,
  getBaselineGenerationConfig,
  getMatchingPresetId,
  getModifiedGenerationFields,
  resolveEffectiveThinkingEffort,
} from '../utils/generationPresets';
import type { Model } from '../types';

describe('generationPresets utilities', () => {
  it('matches sampling presets accurately', () => {
    const precise = SAMPLING_PRESETS.find(p => p.id === 'precise')!;
    expect(getMatchingPresetId({ ...precise.config })).toBe('precise');

    const deterministic = SAMPLING_PRESETS.find(p => p.id === 'deterministic')!;
    expect(getMatchingPresetId({ ...deterministic.config })).toBe('deterministic');

    expect(getMatchingPresetId({ temperature: 0.42, topP: 0.88 })).toBeNull();
  });

  it('tracks modified fields accurately against baseline and saved defaults', () => {
    const model: Model = {
      id: 'qwen3:32b',
      name: 'qwen3:32b',
      object: 'model',
      created: 0,
      owned_by: 'ollama',
      details: { context_length: 131072 },
    };

    const baseline = getBaselineGenerationConfig(model);
    expect(baseline.maxContext).toBe(131072);
    expect(baseline.maxTokens).toBeUndefined();

    const unmodified = getModifiedGenerationFields({ ...baseline }, baseline);
    expect(unmodified.size).toBe(0);

    const modified = getModifiedGenerationFields(
      { ...baseline, temperature: 0.2, maxTokens: 4096, minP: 0.05, stopSequences: ['END'] },
      baseline,
    );
    expect(Array.from(modified).sort()).toEqual(['maxTokens', 'minP', 'stopSequences', 'temperature']);
  });

  it('detects model capabilities from ID and family metadata', () => {
    expect(detectModelCapabilities({
      id: 'qwen3:32b-q4_K_M',
      name: 'qwen3:32b-q4_K_M',
      object: 'model',
      created: 0,
      owned_by: 'ollama',
    })).toEqual({ hasVision: false, hasTools: true, hasReasoning: true });

    expect(detectModelCapabilities({
      id: 'gemini-2.5-flash',
      name: 'gemini-2.5-flash',
      object: 'model',
      created: 0,
      owned_by: 'google',
    })).toEqual({ hasVision: true, hasTools: true, hasReasoning: true });
  });

  it('formats compact token counts cleanly', () => {
    expect(formatCompactTokenCount(8192)).toBe('8k');
    expect(formatCompactTokenCount(131072)).toBe('128k');
    expect(formatCompactTokenCount(1048576)).toBe('1M');
    expect(formatCompactTokenCount(undefined)).toBeNull();
  });

  it('resolves thinking effort with backwards compatibility and builds updates', () => {
    expect(resolveEffectiveThinkingEffort(undefined)).toBe('auto');
    expect(resolveEffectiveThinkingEffort({ enableThinking: false })).toBe('off');
    expect(resolveEffectiveThinkingEffort({ thinkingBudget: 0 })).toBe('off');
    expect(resolveEffectiveThinkingEffort({ thinkingEffort: 'high' })).toBe('high');

    expect(buildThinkingEffortUpdate('off')).toEqual({
      thinkingEffort: 'off',
      enableThinking: false,
      thinkingBudget: 0,
    });
    expect(buildThinkingEffortUpdate('medium')).toEqual({
      thinkingEffort: 'medium',
      enableThinking: true,
      thinkingBudget: 4096,
    });
    expect(buildThinkingEffortUpdate('auto')).toEqual({
      thinkingEffort: 'auto',
      enableThinking: true,
      thinkingBudget: undefined,
    });
  });
});
