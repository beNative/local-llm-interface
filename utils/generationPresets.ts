import type { GenerationConfig, Model, ThinkingEffort } from '../types';

export interface ThinkingEffortOption {
  id: ThinkingEffort;
  label: string;
  shortLabel: string;
  description: string;
  defaultBudget?: number;
}

export const THINKING_EFFORT_OPTIONS: ThinkingEffortOption[] = [
  {
    id: 'off',
    label: 'Off',
    shortLabel: 'Off',
    description: 'Disable internal reasoning for fastest direct answers',
    defaultBudget: 0,
  },
  {
    id: 'auto',
    label: 'Auto',
    shortLabel: 'Auto',
    description: 'Let the model dynamically choose how long to think',
  },
  {
    id: 'low',
    label: 'Low',
    shortLabel: 'Low',
    description: 'Light reasoning pass (~1k token budget)',
    defaultBudget: 1024,
  },
  {
    id: 'medium',
    label: 'Medium',
    shortLabel: 'Med',
    description: 'Balanced reasoning depth (~4k token budget)',
    defaultBudget: 4096,
  },
  {
    id: 'high',
    label: 'High',
    shortLabel: 'High',
    description: 'Deep step-by-step analysis (~16k token budget)',
    defaultBudget: 16384,
  },
  {
    id: 'max',
    label: 'Max',
    shortLabel: 'Max',
    description: 'Maximum reasoning budget for hard problems (~32k tokens)',
    defaultBudget: 32768,
  },
];

export const THINKING_BUDGET_PRESETS = [1024, 4096, 8192, 16384, 32768] as const;

export const getThinkingEffortOption = (effort: ThinkingEffort): ThinkingEffortOption =>
  THINKING_EFFORT_OPTIONS.find(o => o.id === effort) || THINKING_EFFORT_OPTIONS[1];

export const getThinkingEffortDefaultBudget = (effort: ThinkingEffort): number | undefined =>
  getThinkingEffortOption(effort).defaultBudget;

export const resolveEffectiveThinkingEffort = (config?: GenerationConfig): ThinkingEffort => {
  if (config?.thinkingEffort) {
    return config.thinkingEffort;
  }
  if (config?.enableThinking === false || config?.thinkingBudget === 0) {
    return 'off';
  }
  return 'auto';
};

export const isThinkingDisabled = (config?: GenerationConfig): boolean =>
  resolveEffectiveThinkingEffort(config) === 'off';

export const buildThinkingEffortUpdate = (effort: ThinkingEffort): Partial<GenerationConfig> => {
  if (effort === 'off') {
    return {
      thinkingEffort: 'off',
      enableThinking: false,
      thinkingBudget: 0,
    };
  }
  if (effort === 'auto') {
    return {
      thinkingEffort: 'auto',
      enableThinking: true,
      thinkingBudget: undefined,
    };
  }
  return {
    thinkingEffort: effort,
    enableThinking: true,
    thinkingBudget: getThinkingEffortDefaultBudget(effort),
  };
};

export interface SamplingPreset {
  id: string;
  label: string;
  description: string;
  config: Partial<GenerationConfig>;
}

export const SAMPLING_PRESETS: SamplingPreset[] = [
  {
    id: 'precise',
    label: 'Precise',
    description: 'Low randomness for coding, extraction & factual answers',
    config: { temperature: 0.2, topP: 0.85, topK: 40, minP: 0.05 },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Good all-round default for everyday chat',
    config: { temperature: 0.7, topP: 0.9, topK: 40, minP: 0.05 },
  },
  {
    id: 'creative',
    label: 'Creative',
    description: 'More varied phrasing for brainstorming & writing',
    config: { temperature: 1.1, topP: 0.95, topK: 80, minP: 0.02 },
  },
  {
    id: 'deterministic',
    label: 'Deterministic',
    description: 'Greedy decoding with fixed seed for repeatable runs',
    config: { temperature: 0.0, topP: 1.0, topK: 1, seed: 42 },
  },
];

export const DEFAULT_GENERATION_VALUES: Pick<GenerationConfig, 'temperature' | 'topP' | 'topK'> = {
  temperature: 0.8,
  topP: 0.9,
  topK: 40,
};

export const getBaselineGenerationConfig = (
  currentModel?: Model,
  savedModelDefaultConfig?: GenerationConfig,
): GenerationConfig => ({
  ...savedModelDefaultConfig,
  temperature: savedModelDefaultConfig?.temperature ?? DEFAULT_GENERATION_VALUES.temperature,
  topP: savedModelDefaultConfig?.topP ?? DEFAULT_GENERATION_VALUES.topP,
  topK: savedModelDefaultConfig?.topK ?? DEFAULT_GENERATION_VALUES.topK,
  maxContext: savedModelDefaultConfig?.maxContext ?? currentModel?.details?.context_length,
  maxTokens: savedModelDefaultConfig?.maxTokens,
  enableThinking: savedModelDefaultConfig?.enableThinking,
  thinkingEffort: savedModelDefaultConfig?.thinkingEffort,
  thinkingBudget: savedModelDefaultConfig?.thinkingBudget,
});

const normalizeComparable = (key: keyof GenerationConfig, value: unknown): unknown => {
  if (key === 'enableThinking') {
    return value !== false;
  }
  if (key === 'thinkingEffort') {
    return value ?? 'auto';
  }
  if (key === 'jsonMode') {
    return Boolean(value);
  }
  if (key === 'stopSequences') {
    if (!Array.isArray(value)) return '';
    return value.map(v => String(v).trim()).filter(Boolean).join('\u0000');
  }
  if (key === 'keepAlive') {
    return typeof value === 'string' ? value.trim() : '';
  }
  if (value === undefined || value === null || value === '') return undefined;
  return value;
};

export const isGenerationFieldModified = (
  current: GenerationConfig | undefined,
  baseline: GenerationConfig,
  key: keyof GenerationConfig,
): boolean => {
  if (key === 'thinkingEffort') {
    return resolveEffectiveThinkingEffort(current) !== resolveEffectiveThinkingEffort(baseline);
  }
  const curVal = normalizeComparable(key, current?.[key]);
  const baseVal = normalizeComparable(key, baseline[key]);
  if (typeof curVal === 'number' && typeof baseVal === 'number') {
    return Math.abs(curVal - baseVal) > 1e-6;
  }
  return curVal !== baseVal;
};

const COMPARABLE_KEYS: (keyof GenerationConfig)[] = [
  'temperature',
  'topP',
  'topK',
  'minP',
  'repeatPenalty',
  'frequencyPenalty',
  'presencePenalty',
  'seed',
  'stopSequences',
  'keepAlive',
  'maxContext',
  'maxTokens',
  'jsonMode',
  'enableThinking',
  'thinkingEffort',
  'thinkingBudget',
];

export const getModifiedGenerationFields = (
  current: GenerationConfig | undefined,
  baseline: GenerationConfig,
): Set<keyof GenerationConfig> => {
  const modified = new Set<keyof GenerationConfig>();
  for (const key of COMPARABLE_KEYS) {
    if (isGenerationFieldModified(current, baseline, key)) {
      modified.add(key);
    }
  }
  return modified;
};

export const getMatchingPresetId = (config: GenerationConfig | undefined): string | null => {
  if (!config) return null;
  for (const preset of SAMPLING_PRESETS) {
    const keys = Object.keys(preset.config) as (keyof GenerationConfig)[];
    const matches = keys.every(key => {
      const target = preset.config[key];
      const actual = config[key];
      if (typeof target === 'number' && typeof actual === 'number') {
        return Math.abs(target - actual) < 1e-6;
      }
      return target === actual;
    });
    if (matches) return preset.id;
  }
  return null;
};

export interface ModelCapabilities {
  hasVision: boolean;
  hasTools: boolean;
  hasReasoning: boolean;
}

export const detectModelCapabilities = (model?: Model): ModelCapabilities => {
  if (!model) return { hasVision: false, hasTools: false, hasReasoning: false };
  const id = model.id.toLowerCase();
  const family = model.details?.family?.toLowerCase() || '';

  const hasVision =
    id.includes('vision') ||
    id.includes('vl') ||
    id.includes('llava') ||
    id.includes('moondream') ||
    id.includes('gemini') ||
    id.includes('gpt-4o') ||
    id.includes('claude-3') ||
    family.includes('vision') ||
    family.includes('vl');

  const hasTools =
    id.includes('gemini') ||
    id.includes('gpt-') ||
    id.includes('claude') ||
    id.includes('llama-3') ||
    id.includes('llama3') ||
    id.includes('mistral') ||
    id.includes('qwen') ||
    id.includes('deepseek');

  const hasReasoning =
    id.includes('r1') ||
    id.includes('qwq') ||
    id.includes('qwen3') ||
    id.includes('qwen-3') ||
    id.includes('thinking') ||
    id.includes('reasoner') ||
    id.includes('gpt-oss') ||
    id.includes('gemini-2.5') ||
    id.includes('gemini-3') ||
    /\bo[134](-|$)/.test(id);

  return { hasVision, hasTools, hasReasoning };
};

export const formatCompactTokenCount = (tokens?: number): string | null => {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1048576) {
    const m = tokens / 1048576;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1024) {
    const k = Math.round(tokens / 1024);
    return `${k}k`;
  }
  return String(tokens);
};
