import type {
  ChatMessage,
  ChatSession,
  LLMProviderConfig,
  Model,
  SystemPrompt,
  SystemStats,
} from '../types';
import { DEFAULT_SYSTEM_PROMPT } from '../constants';
import { resolveProviderEngine } from './providerEngine';
import { resolveEffectiveThinkingEffort } from './generationPresets';

export type ContextSegmentId =
  | 'system'
  | 'tools'
  | 'user'
  | 'assistant'
  | 'tool_results'
  | 'draft'
  | 'reserved';

export interface ContextSegment {
  id: ContextSegmentId;
  label: string;
  tokens: number;
  percent: number;
  colorClass: string;
  dotClass: string;
  striped?: boolean;
}

export interface HeavyMessageItem {
  messageId: string;
  targetDomId: string;
  index: number;
  role: ChatMessage['role'];
  label: string;
  preview: string;
  tokens: number;
  isToolOutput: boolean;
}

export interface TurnUsagePoint {
  turnIndex: number;
  messageId: string;
  targetDomId: string;
  promptTokens: number;
  completionTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  speed?: number;
  ttft?: number;
  duration?: number;
}

export interface SessionUsageTotals {
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalThinkingTokens: number;
  cumulativeTokens: number;
  turnCount: number;
  avgSpeed: number | null;
  avgTtft: number | null;
  estimatedCostUsd: number | null;
}

export interface ContextBreakdown {
  usedTokens: number;
  historyTokens: number;
  draftTokens: number;
  reservedTokens: number;
  freeTokens: number;
  maxContext: number;
  usedPercent: number;
  reservedPercent: number;
  isLocalModel: boolean;
  effectiveLocalZonePercent: number | null;
  segments: ContextSegment[];
  heaviestMessages: HeavyMessageItem[];
  prunableToolCount: number;
  prunableToolTokens: number;
  turnMetrics: TurnUsagePoint[];
  sessionTotals: SessionUsageTotals;
}

export interface VramContextEstimate {
  status: 'ok' | 'tight' | 'exceeds';
  estimatedKvGb: number;
  vramFreeGb: number;
  vramTotalGb: number;
  message: string;
}

export const estimateTextTokens = (text: string): number => {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
};

export const extractMessagePlainText = (msg: ChatMessage): string => {
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
      .map(p => p.text)
      .join('\n');
  }
  return '';
};

export const estimateMessageTokens = (msg: ChatMessage): number => {
  let tokens = 4; // per-message framing overhead
  if (typeof msg.content === 'string') {
    tokens += estimateTextTokens(msg.content);
  } else if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part.type === 'text') {
        tokens += estimateTextTokens(part.text);
      } else if (part.type === 'image_url') {
        tokens += 258; // standard vision tile estimate
      }
    }
  }
  if ('tool_calls' in msg && Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      tokens += estimateTextTokens(tc.function.name) + estimateTextTokens(tc.function.arguments) + 12;
    }
  }
  if (msg.role === 'tool' && msg.name) {
    tokens += estimateTextTokens(msg.name) + 4;
  }
  return tokens;
};

export const getFallbackContextLength = (model?: Model): number => {
  const modelId = model?.id.toLowerCase() || '';
  if (modelId.includes('gemini-2.5') || modelId.includes('gemini-2.0') || modelId.includes('gemini-1.5-flash')) return 1048576;
  if (modelId.includes('gemini-1.5-pro')) return 2097152;
  if (modelId.includes('gemini')) return 1048576;
  if (modelId.includes('gpt-4o') || modelId.includes('gpt-4-turbo') || modelId.includes('o1') || modelId.includes('o3')) return 128000;
  if (modelId.includes('claude-3') || modelId.includes('claude-4')) return 200000;
  return 131072;
};

export const getMessageDomId = (msg: ChatMessage, visibleIndex: number): string =>
  msg.id || `${msg.role}-${visibleIndex}`;

/**
 * Rough cloud pricing lookup ($ per 1M tokens) for informational cost indicators.
 * Returns null for local models/providers.
 */
const getCloudModelPricingPerMillion = (
  provider: LLMProviderConfig | null,
  modelId: string,
): { input: number; output: number } | null => {
  if (!provider) return null;
  const engine = resolveProviderEngine(provider);
  if (engine === 'ollama' || engine === 'lmstudio') return null;

  const isLocalHost =
    provider.baseUrl.includes('localhost') ||
    provider.baseUrl.includes('127.0.0.1') ||
    provider.baseUrl.includes('0.0.0.0');
  if (isLocalHost) return null;

  const id = modelId.toLowerCase();
  if (id.includes('gpt-4o-mini')) return { input: 0.15, output: 0.6 };
  if (id.includes('gpt-4o')) return { input: 2.5, output: 10.0 };
  if (id.includes('gpt-4.1-mini')) return { input: 0.4, output: 1.6 };
  if (id.includes('gpt-4.1')) return { input: 2.0, output: 8.0 };
  if (id.includes('o3-mini') || id.includes('o4-mini')) return { input: 1.1, output: 4.4 };
  if (id.includes('o1') || id.includes('o3')) return { input: 10.0, output: 40.0 };
  if (id.includes('gemini-2.5-pro') || id.includes('gemini-1.5-pro')) return { input: 1.25, output: 10.0 };
  if (id.includes('gemini-2.5-flash') || id.includes('gemini-2.0-flash') || id.includes('gemini-1.5-flash')) {
    return { input: 0.15, output: 0.6 };
  }
  if (id.includes('claude-3-5-sonnet') || id.includes('claude-sonnet')) return { input: 3.0, output: 15.0 };
  if (id.includes('claude-3-5-haiku') || id.includes('claude-haiku')) return { input: 0.8, output: 4.0 };
  return null;
};

export interface AnalyzeSessionContextParams {
  session: ChatSession;
  currentModel?: Model;
  provider: LLMProviderConfig | null;
  systemPrompts?: SystemPrompt[];
  draftInput: string;
  preciseInputTokens?: number;
  hasAttachedImage?: boolean;
  hasProjectTools?: boolean;
}

export const analyzeSessionContext = ({
  session,
  currentModel,
  provider,
  systemPrompts = [],
  draftInput,
  preciseInputTokens = 0,
  hasAttachedImage = false,
  hasProjectTools = false,
}: AnalyzeSessionContextParams): ContextBreakdown => {
  const maxContext = Math.max(
    512,
    session.generationConfig?.maxContext ||
      currentModel?.details?.context_length ||
      getFallbackContextLength(currentModel),
  );

  const engine = provider ? resolveProviderEngine(provider) : 'openai-compatible';
  const isLocalModel =
    engine === 'ollama' ||
    engine === 'lmstudio' ||
    Boolean(
      provider &&
        (provider.baseUrl.includes('localhost') ||
          provider.baseUrl.includes('127.0.0.1') ||
          provider.baseUrl.includes('0.0.0.0')),
    );

  // Raw per-category estimates
  let rawSystem = 0;
  let rawUser = 0;
  let rawAssistant = 0;
  let rawToolResults = 0;

  const hasSystemMsg = session.messages.some(m => m.role === 'system');
  if (!hasSystemMsg) {
    const template = systemPrompts.find(p => p.id === session.systemPromptId)?.content || DEFAULT_SYSTEM_PROMPT;
    rawSystem = estimateTextTokens(template);
  }

  // Approximate tool schema overhead when agent tools or Python execution tools are active
  const rawTools = hasProjectTools ? 1250 : 0;

  // Map message indices to visible DOM IDs (ChatTranscript filters out system & tool messages)
  let visibleCursor = -1;
  let lastVisibleDomId = '';
  const heavyCandidates: HeavyMessageItem[] = [];
  let prunableToolCount = 0;
  let prunableToolTokens = 0;

  const turnMetrics: TurnUsagePoint[] = [];
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalThinkingTokens = 0;
  let speedSum = 0;
  let speedCount = 0;
  let ttftSum = 0;
  let ttftCount = 0;
  let lastVerifiedTotalTokens = 0;

  session.messages.forEach((msg, index) => {
    const est = estimateMessageTokens(msg);
    const isVisible = msg.role !== 'system' && msg.role !== 'tool';
    if (isVisible) {
      visibleCursor += 1;
      lastVisibleDomId = getMessageDomId(msg, visibleCursor);
    }

    if (msg.role === 'system') {
      rawSystem += est;
    } else if (msg.role === 'user') {
      rawUser += est;
    } else if (msg.role === 'assistant') {
      rawAssistant += est;
      const meta = msg.metadata;
      if (meta?.usage) {
        const promptTok = meta.usage.prompt_tokens || 0;
        const compTok = meta.usage.completion_tokens || 0;
        const totTok = meta.usage.total_tokens || promptTok + compTok;
        const thinkTok = meta.thinkingTokens ?? meta.usage.reasoning_tokens ?? 0;

        totalPromptTokens += promptTok;
        totalCompletionTokens += compTok;
        totalThinkingTokens += thinkTok;
        if (totTok > 0) {
          lastVerifiedTotalTokens = totTok;
        }
        if (typeof meta.speed === 'number' && Number.isFinite(meta.speed) && meta.speed > 0) {
          speedSum += meta.speed;
          speedCount += 1;
        }
        if (typeof meta.ttft === 'number' && Number.isFinite(meta.ttft) && meta.ttft >= 0) {
          ttftSum += meta.ttft;
          ttftCount += 1;
        }
        turnMetrics.push({
          turnIndex: turnMetrics.length + 1,
          messageId: msg.id || `turn-${index}`,
          targetDomId: lastVisibleDomId,
          promptTokens: promptTok,
          completionTokens: compTok,
          thinkingTokens: thinkTok,
          totalTokens: totTok,
          speed: meta.speed,
          ttft: meta.ttft,
          duration: meta.duration,
        });
      }
    } else if (msg.role === 'tool') {
      rawToolResults += est;
      if (msg.content.length > 600 && !msg.content.startsWith('[Pruned tool output')) {
        prunableToolCount += 1;
        prunableToolTokens += Math.max(0, est - 24);
      }
    }

    // Build candidate for heaviest messages list (skip empty placeholders)
    if (msg.role !== 'system' && est > 15) {
      const text = extractMessagePlainText(msg).trim();
      const label =
        msg.role === 'tool'
          ? `${msg.name || 'tool'}()`
          : msg.role === 'user'
            ? 'User message'
            : 'tool_calls' in msg && msg.tool_calls?.length
              ? `Tool call (${msg.tool_calls.map(tc => tc.function.name).join(', ')})`
              : 'Assistant reply';
      const previewSource =
        msg.role === 'tool'
          ? msg.content.slice(0, 90)
          : text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().slice(0, 90) || label;

      heavyCandidates.push({
        messageId: msg.id || `msg-${index}`,
        targetDomId: isVisible ? lastVisibleDomId : lastVisibleDomId,
        index,
        role: msg.role,
        label,
        preview: previewSource.replace(/\s+/g, ' '),
        tokens: est,
        isToolOutput: msg.role === 'tool',
      });
    }
  });

  const rawHistoryTotal = rawSystem + rawTools + rawUser + rawAssistant + rawToolResults;

  // Calibrate category estimates to the latest server-reported total_tokens when available
  const historyTokens = lastVerifiedTotalTokens > 0 ? lastVerifiedTotalTokens : rawHistoryTotal;
  const scale = rawHistoryTotal > 0 ? historyTokens / rawHistoryTotal : 1;

  const systemTokens = Math.round(rawSystem * scale);
  const toolsTokens = Math.round(rawTools * scale);
  const userTokens = Math.round(rawUser * scale);
  const assistantTokens = Math.round(rawAssistant * scale);
  const toolResultsTokens = Math.max(
    0,
    historyTokens - (systemTokens + toolsTokens + userTokens + assistantTokens),
  );

  const draftTextTokens = preciseInputTokens > 0 ? preciseInputTokens : estimateTextTokens(draftInput);
  const draftTokens = draftTextTokens + (hasAttachedImage ? 258 : 0);
  const usedTokens = historyTokens + draftTokens;

  // Reserved output + explicit thinking budget (capped cleanly to remaining capacity)
  const explicitMaxOut =
    session.generationConfig?.maxTokens && session.generationConfig.maxTokens > 0
      ? session.generationConfig.maxTokens
      : 0;
  const effectiveEffort = resolveEffectiveThinkingEffort(session.generationConfig);
  const explicitThinkingBudget =
    effectiveEffort !== 'off' &&
    session.generationConfig?.thinkingBudget &&
    session.generationConfig.thinkingBudget > 0
      ? session.generationConfig.thinkingBudget
      : 0;
  const rawReserved = explicitMaxOut + (explicitMaxOut === 0 ? explicitThinkingBudget : 0);
  const reservedTokens = Math.min(Math.max(0, maxContext - usedTokens), rawReserved);
  const freeTokens = Math.max(0, maxContext - usedTokens - reservedTokens);

  const usedPercent = Math.min(100, Math.round((usedTokens / maxContext) * 100));
  const reservedPercent = Math.min(
    Math.max(0, 100 - usedPercent),
    Math.round((reservedTokens / maxContext) * 100),
  );

  const toPct = (t: number) => Math.min(100, Number(((t / maxContext) * 100).toFixed(2)));

  const allSegments: ContextSegment[] = [
    {
      id: 'system',
      label: 'System Prompt',
      tokens: systemTokens,
      percent: toPct(systemTokens),
      colorClass: 'bg-purple-500',
      dotClass: 'bg-purple-500',
    },
    {
      id: 'tools',
      label: 'Tool Schemas',
      tokens: toolsTokens,
      percent: toPct(toolsTokens),
      colorClass: 'bg-cyan-500',
      dotClass: 'bg-cyan-500',
    },
    {
      id: 'user',
      label: 'User Messages',
      tokens: userTokens,
      percent: toPct(userTokens),
      colorClass: 'bg-blue-500',
      dotClass: 'bg-blue-500',
    },
    {
      id: 'assistant',
      label: 'Assistant Replies',
      tokens: assistantTokens,
      percent: toPct(assistantTokens),
      colorClass: 'bg-emerald-500',
      dotClass: 'bg-emerald-500',
    },
    {
      id: 'tool_results',
      label: 'Tool Outputs',
      tokens: toolResultsTokens,
      percent: toPct(toolResultsTokens),
      colorClass: 'bg-amber-500',
      dotClass: 'bg-amber-500',
    },
    {
      id: 'draft',
      label: 'Draft Input',
      tokens: draftTokens,
      percent: toPct(draftTokens),
      colorClass: 'bg-pink-500',
      dotClass: 'bg-pink-500',
    },
    {
      id: 'reserved',
      label: 'Reserved Output',
      tokens: reservedTokens,
      percent: toPct(reservedTokens),
      colorClass: 'bg-slate-400/50',
      dotClass: 'bg-slate-400',
      striped: true,
    },
  ];
  const segments = allSegments.filter(s => s.tokens > 0);

  const heaviestMessages = heavyCandidates
    .map(item => ({ ...item, tokens: Math.round(item.tokens * scale) }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 5);

  const pricing = getCloudModelPricingPerMillion(provider, session.modelId);
  const estimatedCostUsd =
    pricing && (totalPromptTokens > 0 || totalCompletionTokens > 0)
      ? (totalPromptTokens / 1_000_000) * pricing.input +
        (totalCompletionTokens / 1_000_000) * pricing.output
      : null;

  return {
    usedTokens,
    historyTokens,
    draftTokens,
    reservedTokens,
    freeTokens,
    maxContext,
    usedPercent,
    reservedPercent,
    isLocalModel,
    effectiveLocalZonePercent: isLocalModel && maxContext >= 32768 ? 65 : null,
    segments,
    heaviestMessages,
    prunableToolCount,
    prunableToolTokens: Math.round(prunableToolTokens * scale),
    turnMetrics,
    sessionTotals: {
      totalPromptTokens,
      totalCompletionTokens,
      totalThinkingTokens,
      cumulativeTokens: totalPromptTokens + totalCompletionTokens,
      turnCount: turnMetrics.length,
      avgSpeed: speedCount > 0 ? speedSum / speedCount : null,
      avgTtft: ttftCount > 0 ? ttftSum / ttftCount : null,
      estimatedCostUsd,
    },
  };
};

/**
 * Replaces verbose tool output payloads in chat history with compact summaries
 * to reclaim context window space without losing conversational continuity.
 */
export const pruneToolOutputsInMessages = (
  messages: ChatMessage[],
  minCharsToPrune = 600,
): { nextMessages: ChatMessage[]; prunedCount: number; savedTokens: number } => {
  let prunedCount = 0;
  let savedTokens = 0;

  const nextMessages = messages.map(msg => {
    if (
      msg.role === 'tool' &&
      msg.content.length > minCharsToPrune &&
      !msg.content.startsWith('[Pruned tool output')
    ) {
      const origTokens = estimateTextTokens(msg.content);
      const snippet = msg.content.slice(0, 140).replace(/\s+/g, ' ').trim();
      const summary = `[Pruned tool output from "${msg.name || 'tool'}": originally ${msg.content.length.toLocaleString()} chars (~${origTokens.toLocaleString()} tokens). Preview: "${snippet}..."]`;
      const newTokens = estimateTextTokens(summary);
      prunedCount += 1;
      savedTokens += Math.max(0, origTokens - newTokens);
      return { ...msg, content: summary };
    }
    return msg;
  });

  return { nextMessages, prunedCount, savedTokens };
};

const parseParameterBillions = (model?: Model): number | null => {
  const sources = [model?.details?.parameter_size, model?.id, model?.name].filter(Boolean) as string[];
  for (const src of sources) {
    const moeMatch = src.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*b/i);
    if (moeMatch) {
      return parseFloat(moeMatch[1]) * parseFloat(moeMatch[2]) * 0.5; // MoE active KV footprint is smaller
    }
    const match = src.match(/(\d+(?:\.\d+)?)\s*b(?:\b|[^a-z])/i);
    if (match) {
      return parseFloat(match[1]);
    }
  }
  return null;
};

/**
 * Estimates KV-cache VRAM requirement for a given context length on local models
 * and compares it against live GPU free VRAM from useSystemStats.
 */
export const estimateVramContextFit = ({
  maxContext,
  currentModel,
  systemStats,
  provider,
}: {
  maxContext: number;
  currentModel?: Model;
  systemStats?: SystemStats | null;
  provider: LLMProviderConfig | null;
}): VramContextEstimate | null => {
  if (!systemStats?.vram?.total || !maxContext || maxContext <= 0) return null;
  const engine = provider ? resolveProviderEngine(provider) : 'openai-compatible';
  const isLocal =
    engine === 'ollama' ||
    engine === 'lmstudio' ||
    Boolean(provider && (provider.baseUrl.includes('localhost') || provider.baseUrl.includes('127.0.0.1')));
  if (!isLocal) return null;

  const BYTES_PER_GB = 1024 * 1024 * 1024;
  const vramTotalGb = systemStats.vram.total / BYTES_PER_GB;
  const vramUsedGb = (systemStats.vram.used ?? 0) / BYTES_PER_GB;
  const vramFreeGb = Math.max(0, vramTotalGb - vramUsedGb);
  const memLabel = systemStats.vram.isUnified ? 'Unified Memory' : 'VRAM';

  // Rough FP16/GQA KV-cache size per 1k tokens scaled by model parameter count
  const paramsB = parseParameterBillions(currentModel) ?? 8;
  // ~0.13 GB per 1k tokens for 8B GQA, scaling sublinearly with model size
  const gbPer1kTokens = Math.min(0.65, Math.max(0.06, 0.045 * Math.pow(paramsB, 0.52)));
  const estimatedKvGb = Number(((maxContext / 1024) * gbPer1kTokens).toFixed(2));

  if (estimatedKvGb > vramTotalGb * 0.85) {
    return {
      status: 'exceeds',
      estimatedKvGb,
      vramFreeGb: Number(vramFreeGb.toFixed(1)),
      vramTotalGb: Number(vramTotalGb.toFixed(1)),
      message: `~${estimatedKvGb.toFixed(1)} GB KV-cache likely exceeds ${vramTotalGb.toFixed(1)} GB ${memLabel} (${vramFreeGb.toFixed(1)} GB free) — expect CPU offloading.`,
    };
  }
  if (estimatedKvGb > vramFreeGb * 0.9 && vramFreeGb > 0.5) {
    return {
      status: 'tight',
      estimatedKvGb,
      vramFreeGb: Number(vramFreeGb.toFixed(1)),
      vramTotalGb: Number(vramTotalGb.toFixed(1)),
      message: `Tight ${memLabel} fit: ~${estimatedKvGb.toFixed(1)} GB KV-cache vs ${vramFreeGb.toFixed(1)} GB free.`,
    };
  }
  return {
    status: 'ok',
    estimatedKvGb,
    vramFreeGb: Number(vramFreeGb.toFixed(1)),
    vramTotalGb: Number(vramTotalGb.toFixed(1)),
    message: `~${estimatedKvGb.toFixed(1)} GB est. KV-cache · ${vramFreeGb.toFixed(1)} / ${vramTotalGb.toFixed(1)} GB ${memLabel} free`,
  };
};
