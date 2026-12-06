import React, { useMemo, useState } from 'react';
import type { LiveStreamMetrics } from '../../types';
import type { ContextBreakdown, ContextSegment, TurnUsagePoint } from '../../utils/contextAnalytics';
import { formatCompactTokenCount } from '../../utils/generationPresets';
import Icon from '../Icon';
import BrainCircuitIcon from '../icons/BrainCircuitIcon';
import SpinnerIcon from '../icons/SpinnerIcon';

export interface ContextInspectorContentProps {
  breakdown: ContextBreakdown;
  mode: 'popover' | 'sidebar';
  isResponding: boolean;
  liveStreamMetrics?: LiveStreamMetrics | null;
  isCompacting?: boolean;
  onScrollToMessage?: (targetDomId: string) => void;
  onPruneToolOutputs?: () => void;
  onCompactChat?: () => void;
  onStartFreshWithSummary?: () => void;
  onOpenFullSidebar?: () => void;
}

const formatNum = (n: number): string => {
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return n.toLocaleString();
};

const formatCost = (usd: number): string => {
  if (usd < 0.0001) return '<$0.0001';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
};

export const ContextInspectorContent: React.FC<ContextInspectorContentProps> = ({
  breakdown,
  mode,
  isResponding,
  liveStreamMetrics,
  isCompacting = false,
  onScrollToMessage,
  onPruneToolOutputs,
  onCompactChat,
  onStartFreshWithSummary,
  onOpenFullSidebar,
}) => {
  const [hoveredSegment, setHoveredSegment] = useState<ContextSegment | null>(null);
  const [chartMode, setChartMode] = useState<'tokens' | 'speed'>('tokens');
  const [hoveredTurn, setHoveredTurn] = useState<TurnUsagePoint | null>(null);

  const statusTone =
    breakdown.usedPercent >= 90
      ? 'text-red-400'
      : breakdown.usedPercent >= 70
        ? 'text-amber-400'
        : 'text-[--accent-chat]';

  const canCompact = breakdown.sessionTotals.turnCount >= 2 || breakdown.heaviestMessages.length >= 4;

  // Prepare SVG chart scale values
  const chartData = useMemo(() => {
    const turns = breakdown.turnMetrics.slice(-16); // show last 16 turns cleanly
    const maxTokens = Math.max(1, ...turns.map(t => t.totalTokens));
    const maxSpeed = Math.max(1, ...turns.map(t => t.speed || 0));
    return { turns, maxTokens, maxSpeed };
  }, [breakdown.turnMetrics]);

  const liveElapsedSec =
    liveStreamMetrics && isResponding
      ? Math.max(0.1, (Date.now() - liveStreamMetrics.startedAt) / 1000)
      : 0;
  const liveThinkingSec =
    liveStreamMetrics && liveStreamMetrics.thinkingStartedAt
      ? Math.max(
          0.1,
          ((liveStreamMetrics.thinkingEndedAt ?? Date.now()) - liveStreamMetrics.thinkingStartedAt) / 1000,
        )
      : 0;

  return (
    <div className="space-y-4 text-xs">
      {/* Live Streaming Telemetry Banner */}
      {isResponding && liveStreamMetrics && (
        <div className="p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-indigo-400 font-semibold text-[11px]">
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500" />
              </span>
              <span>{liveStreamMetrics.isThinking ? 'Live Reasoning...' : 'Live Streaming'}</span>
            </div>
            <span className="font-mono text-[10px] text-[--text-muted]">
              {liveElapsedSec.toFixed(1)}s
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
            <div className="px-2 py-1 rounded bg-[--bg-primary]/70 border border-[--border-primary]/60">
              <div className="text-[--text-muted] text-[9px] uppercase">Output</div>
              <div className="text-[--text-primary] font-bold">
                ~{formatNum(liveStreamMetrics.generatedTokens)} tok
              </div>
            </div>
            <div className="px-2 py-1 rounded bg-[--bg-primary]/70 border border-[--border-primary]/60">
              <div className="text-[--text-muted] text-[9px] uppercase">Speed</div>
              <div className="text-yellow-400 font-bold">
                {liveStreamMetrics.tokensPerSec > 0 ? `${liveStreamMetrics.tokensPerSec.toFixed(1)} t/s` : '—'}
              </div>
            </div>
            <div className="px-2 py-1 rounded bg-[--bg-primary]/70 border border-[--border-primary]/60">
              <div className="text-[--text-muted] text-[9px] uppercase">Thinking</div>
              <div className="text-indigo-400 font-bold">
                {liveThinkingSec > 0 ? `${liveThinkingSec.toFixed(1)}s` : '—'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Header Usage Readout */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <span className={`text-sm font-bold font-mono ${statusTone}`}>
              {breakdown.usedPercent}%
            </span>
            <span className="text-[11px] font-mono text-[--text-secondary] ml-1.5">
              {breakdown.usedTokens.toLocaleString()} / {formatCompactTokenCount(breakdown.maxContext)}
            </span>
          </div>
          <span className="text-[10px] font-mono text-[--text-muted]">
            {formatNum(breakdown.freeTokens)} free
          </span>
        </div>

        {/* Segmented Context Stacked Bar */}
        <div className="relative pt-1 pb-2">
          <div className="relative h-3.5 w-full rounded-full bg-[--bg-tertiary] border border-[--border-primary] overflow-hidden flex">
            {breakdown.segments.map(seg => {
              const widthPct = Math.max(seg.percent, seg.tokens > 0 ? 1.2 : 0);
              const isHovered = hoveredSegment?.id === seg.id;
              return (
                <div
                  key={seg.id}
                  onMouseEnter={() => setHoveredSegment(seg)}
                  onMouseLeave={() => setHoveredSegment(null)}
                  style={{
                    width: `${widthPct}%`,
                    ...(seg.striped
                      ? {
                          backgroundImage:
                            'repeating-linear-gradient(45deg, rgba(148,163,184,0.35), rgba(148,163,184,0.35) 4px, transparent 4px, transparent 8px)',
                        }
                      : {}),
                  }}
                  className={`h-full transition-opacity cursor-pointer ${seg.striped ? 'border-l border-dashed border-slate-400/70' : seg.colorClass} ${
                    hoveredSegment && !isHovered ? 'opacity-45' : 'opacity-100'
                  }`}
                  title={`${seg.label}: ${seg.tokens.toLocaleString()} tokens (${seg.percent}%)`}
                />
              );
            })}
          </div>

          {/* Threshold Markers (Effective Local Zone / 70% Warn / 90% Critical) */}
          {breakdown.effectiveLocalZonePercent !== null && (
            <div
              style={{ left: `${breakdown.effectiveLocalZonePercent}%` }}
              className="absolute top-0 bottom-1 w-px border-l border-dashed border-sky-400/60 pointer-events-none"
              title="Typical effective quality zone for local models (~65%)"
            />
          )}
          <div
            style={{ left: '70%' }}
            className="absolute top-0 bottom-1 w-px bg-amber-400/60 pointer-events-none"
            title="70% warning threshold"
          />
          <div
            style={{ left: '90%' }}
            className="absolute top-0 bottom-1 w-px bg-red-500/70 pointer-events-none"
            title="90% critical threshold"
          />
        </div>

        {/* Hover Callout or Threshold Legend */}
        <div className="min-h-[20px] flex items-center justify-between text-[10px]">
          {hoveredSegment ? (
            <div className="flex items-center gap-1.5 text-[--text-primary] font-medium">
              <span className={`w-2 h-2 rounded-full ${hoveredSegment.dotClass}`} />
              <span>{hoveredSegment.label}:</span>
              <span className="font-mono font-bold">{hoveredSegment.tokens.toLocaleString()} tok</span>
              <span className="font-mono text-[--text-muted]">({hoveredSegment.percent}%)</span>
            </div>
          ) : (
            <span className="text-[--text-muted]">
              Hover bar segments for exact token breakdown
            </span>
          )}
          {breakdown.effectiveLocalZonePercent !== null && !hoveredSegment && (
            <span className="text-[9px] text-sky-400/80 font-mono" title="Local models often degrade beyond ~65% of max context">
              ~65% eff.
            </span>
          )}
        </div>

        {/* Color Legend Pills */}
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {breakdown.segments.map(seg => (
            <button
              key={seg.id}
              type="button"
              onMouseEnter={() => setHoveredSegment(seg)}
              onMouseLeave={() => setHoveredSegment(null)}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] transition-colors ${
                hoveredSegment?.id === seg.id
                  ? 'bg-[--bg-hover] border-[--border-secondary] text-[--text-primary]'
                  : 'bg-[--bg-tertiary]/60 border-[--border-primary]/70 text-[--text-secondary]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${seg.dotClass}`} />
              <span>{seg.label}</span>
              <span className="font-mono text-[--text-muted]">{formatNum(seg.tokens)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Direct Context Management Actions */}
      {(onPruneToolOutputs || onCompactChat || onStartFreshWithSummary) && (
        <div className="space-y-1.5 pt-2 border-t border-[--border-primary]/60">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[--text-muted] block">
            Context Actions
          </span>
          <div className="grid grid-cols-1 gap-1.5">
            {onPruneToolOutputs && (
              <button
                type="button"
                disabled={breakdown.prunableToolCount === 0 || isResponding || isCompacting}
                onClick={onPruneToolOutputs}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[--border-primary] bg-[--bg-tertiary]/70 hover:bg-[--bg-hover] text-left text-[11px] text-[--text-primary] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title="Replace bulky old tool outputs with compact summaries"
              >
                <span className="font-medium">Prune bulky tool outputs</span>
                <span className="font-mono text-[10px] text-amber-400">
                  {breakdown.prunableToolCount > 0
                    ? `${breakdown.prunableToolCount} (~${formatNum(breakdown.prunableToolTokens)} tok)`
                    : 'None'}
                </span>
              </button>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              {onCompactChat && (
                <button
                  type="button"
                  disabled={!canCompact || isResponding || isCompacting}
                  onClick={onCompactChat}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[--border-primary] bg-[--bg-tertiary]/70 hover:bg-[--bg-hover] text-[11px] font-medium text-[--text-primary] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title="Summarize older turns using the active model to reclaim context"
                >
                  {isCompacting ? <SpinnerIcon className="w-3 h-3" /> : <BrainCircuitIcon className="w-3.5 h-3.5 text-indigo-400" />}
                  <span>{isCompacting ? 'Compacting...' : 'Compact Chat'}</span>
                </button>
              )}
              {onStartFreshWithSummary && (
                <button
                  type="button"
                  disabled={!canCompact || isResponding || isCompacting}
                  onClick={onStartFreshWithSummary}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
                    breakdown.usedPercent >= 80
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                      : 'border-[--border-primary] bg-[--bg-tertiary]/70 hover:bg-[--bg-hover] text-[--text-primary]'
                  }`}
                  title="Summarize this conversation and continue in a fresh chat session"
                >
                  <Icon name="plus" className="w-3 h-3" />
                  <span>New w/ Summary</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Heaviest Messages / Tool Outputs */}
      {breakdown.heaviestMessages.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-[--border-primary]/60">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[--text-muted]">
              Top Context Consumers
            </span>
            <span className="text-[9px] text-[--text-muted]">Click to jump</span>
          </div>
          <div className="space-y-1">
            {breakdown.heaviestMessages.slice(0, mode === 'popover' ? 3 : 5).map(item => (
              <button
                key={`${item.messageId}-${item.index}`}
                type="button"
                disabled={!item.targetDomId || !onScrollToMessage}
                onClick={() => item.targetDomId && onScrollToMessage?.(item.targetDomId)}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[--bg-tertiary]/50 hover:bg-[--bg-hover] border border-[--border-primary]/60 text-left transition-colors group disabled:cursor-default"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-1 py-0.2 rounded text-[9px] font-bold uppercase ${
                        item.isToolOutput
                          ? 'bg-amber-500/15 text-amber-400'
                          : item.role === 'user'
                            ? 'bg-blue-500/15 text-blue-400'
                            : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {item.isToolOutput ? 'Tool' : item.role === 'user' ? 'User' : 'AI'}
                    </span>
                    <span className="text-[11px] font-medium text-[--text-primary] truncate group-hover:text-[--accent-chat] transition-colors">
                      {item.label}
                    </span>
                  </div>
                  <p className="text-[10px] text-[--text-muted] truncate mt-0.5">
                    {item.preview}
                  </p>
                </div>
                <span className="font-mono text-[10px] font-bold text-[--text-secondary] flex-shrink-0">
                  {formatNum(item.tokens)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Per-Turn Interactive SVG Chart (Full view in sidebar, or when turns exist) */}
      {mode === 'sidebar' && chartData.turns.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-[--border-primary]/60">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[--text-muted]">
              Per-Turn Trend
            </span>
            <div className="inline-flex rounded-md bg-[--bg-tertiary] border border-[--border-primary] p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => setChartMode('tokens')}
                className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                  chartMode === 'tokens'
                    ? 'bg-[--accent-chat] text-white'
                    : 'text-[--text-muted] hover:text-[--text-primary]'
                }`}
              >
                Tokens
              </button>
              <button
                type="button"
                onClick={() => setChartMode('speed')}
                className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                  chartMode === 'speed'
                    ? 'bg-[--accent-chat] text-white'
                    : 'text-[--text-muted] hover:text-[--text-primary]'
                }`}
              >
                Speed
              </button>
            </div>
          </div>

          <div className="p-2 rounded-lg bg-[--bg-primary]/70 border border-[--border-primary]/70">
            <svg
              viewBox="0 0 280 96"
              className="w-full h-24 overflow-visible"
              role="img"
              aria-label={chartMode === 'tokens' ? 'Per-turn token usage chart' : 'Per-turn generation speed chart'}
            >
              {/* Baseline & mid guide */}
              <line x1="0" y1="82" x2="280" y2="82" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
              <line x1="0" y1="42" x2="280" y2="42" stroke="currentColor" strokeOpacity="0.1" strokeDasharray="3 3" strokeWidth="1" />

              {chartData.turns.map((turn, idx) => {
                const count = chartData.turns.length;
                const slotWidth = 280 / Math.max(count, 1);
                const barWidth = Math.min(22, Math.max(6, slotWidth - 4));
                const x = idx * slotWidth + (slotWidth - barWidth) / 2;
                const isSelected = hoveredTurn?.messageId === turn.messageId;

                if (chartMode === 'tokens') {
                  const totalH = Math.max(4, (turn.totalTokens / chartData.maxTokens) * 74);
                  const promptRatio = turn.totalTokens > 0 ? turn.promptTokens / turn.totalTokens : 0;
                  const thinkRatio = turn.totalTokens > 0 ? Math.min(1 - promptRatio, turn.thinkingTokens / turn.totalTokens) : 0;
                  const promptH = totalH * promptRatio;
                  const thinkH = totalH * thinkRatio;
                  const compH = Math.max(0, totalH - promptH - thinkH);

                  const yComp = 82 - totalH;
                  const yThink = yComp + compH;
                  const yPrompt = yThink + thinkH;

                  return (
                    <g
                      key={turn.messageId}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredTurn(turn)}
                      onMouseLeave={() => setHoveredTurn(null)}
                      onClick={() => turn.targetDomId && onScrollToMessage?.(turn.targetDomId)}
                    >
                      <rect
                        x={x - 1}
                        y={6}
                        width={barWidth + 2}
                        height={78}
                        fill="transparent"
                      />
                      {promptH > 0 && (
                        <rect
                          x={x}
                          y={yPrompt}
                          width={barWidth}
                          height={promptH}
                          rx="1.5"
                          className={`fill-blue-500 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-75'}`}
                        />
                      )}
                      {thinkH > 0 && (
                        <rect
                          x={x}
                          y={yThink}
                          width={barWidth}
                          height={thinkH}
                          rx="1"
                          className={`fill-indigo-400 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-85'}`}
                        />
                      )}
                      {compH > 0 && (
                        <rect
                          x={x}
                          y={yComp}
                          width={barWidth}
                          height={compH}
                          rx="1.5"
                          className={`fill-emerald-400 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-85'}`}
                        />
                      )}
                      <text
                        x={x + barWidth / 2}
                        y={93}
                        textAnchor="middle"
                        className="fill-[--text-muted] text-[8px] font-mono"
                      >
                        {turn.turnIndex}
                      </text>
                    </g>
                  );
                }

                // Speed mode
                const spd = turn.speed || 0;
                const barH = Math.max(3, (spd / chartData.maxSpeed) * 74);
                const y = 82 - barH;
                return (
                  <g
                    key={turn.messageId}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredTurn(turn)}
                    onMouseLeave={() => setHoveredTurn(null)}
                    onClick={() => turn.targetDomId && onScrollToMessage?.(turn.targetDomId)}
                  >
                    <rect x={x - 1} y={6} width={barWidth + 2} height={78} fill="transparent" />
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barH}
                      rx="2"
                      className={`fill-yellow-400 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-80'}`}
                    />
                    <text
                      x={x + barWidth / 2}
                      y={93}
                      textAnchor="middle"
                      className="fill-[--text-muted] text-[8px] font-mono"
                    >
                      {turn.turnIndex}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="mt-1.5 min-h-[18px] text-[10px] font-mono text-[--text-secondary] flex items-center justify-between gap-2">
              {hoveredTurn ? (
                <span className="truncate">
                  #{hoveredTurn.turnIndex}: {formatNum(hoveredTurn.promptTokens)} in · {formatNum(hoveredTurn.completionTokens)} out
                  {hoveredTurn.thinkingTokens > 0 ? ` · ${formatNum(hoveredTurn.thinkingTokens)} think` : ''}
                  {hoveredTurn.speed ? ` · ${hoveredTurn.speed.toFixed(1)} t/s` : ''}
                  {hoveredTurn.ttft !== undefined ? ` · ${hoveredTurn.ttft.toFixed(2)}s TTFT` : ''}
                </span>
              ) : (
                <span className="text-[--text-muted]">
                  {chartMode === 'tokens'
                    ? 'Blue: Prompt · Indigo: Think · Green: Reply'
                    : 'Yellow: Generation speed (tok/s) · Click bar to jump'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Session Cumulative Stats */}
      <div className="space-y-1.5 pt-2 border-t border-[--border-primary]/60">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[--text-muted] block">
          Session Telemetry
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          <div className="p-2 rounded-lg bg-[--bg-tertiary]/50 border border-[--border-primary]/60">
            <div className="text-[9px] uppercase tracking-wider text-[--text-muted]">Cumulative</div>
            <div className="text-xs font-mono font-bold text-[--text-primary] mt-0.5">
              {formatNum(breakdown.sessionTotals.cumulativeTokens)} tok
            </div>
            <div className="text-[9px] font-mono text-[--text-muted]">
              {formatNum(breakdown.sessionTotals.totalPromptTokens)} in / {formatNum(breakdown.sessionTotals.totalCompletionTokens)} out
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[--bg-tertiary]/50 border border-[--border-primary]/60">
            <div className="text-[9px] uppercase tracking-wider text-[--text-muted]">Avg Speed / TTFT</div>
            <div className="text-xs font-mono font-bold text-[--text-primary] mt-0.5">
              {breakdown.sessionTotals.avgSpeed !== null
                ? `${breakdown.sessionTotals.avgSpeed.toFixed(1)} t/s`
                : '—'}
            </div>
            <div className="text-[9px] font-mono text-[--text-muted]">
              TTFT: {breakdown.sessionTotals.avgTtft !== null ? `${breakdown.sessionTotals.avgTtft.toFixed(2)}s` : '—'}
            </div>
          </div>
          {breakdown.sessionTotals.totalThinkingTokens > 0 && (
            <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/25">
              <div className="text-[9px] uppercase tracking-wider text-indigo-300">Reasoning Total</div>
              <div className="text-xs font-mono font-bold text-indigo-300 mt-0.5">
                {formatNum(breakdown.sessionTotals.totalThinkingTokens)} tok
              </div>
            </div>
          )}
          {breakdown.sessionTotals.estimatedCostUsd !== null && (
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
              <div className="text-[9px] uppercase tracking-wider text-emerald-300">Est. API Cost</div>
              <div className="text-xs font-mono font-bold text-emerald-300 mt-0.5">
                {formatCost(breakdown.sessionTotals.estimatedCostUsd)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer link from Popover to full Sidebar tab */}
      {mode === 'popover' && onOpenFullSidebar && (
        <div className="pt-1 border-t border-[--border-primary]/60">
          <button
            type="button"
            onClick={onOpenFullSidebar}
            className="w-full py-1.5 text-[11px] font-semibold text-[--accent-chat] hover:bg-[--accent-chat]/10 rounded-lg transition-colors"
          >
            Open full Context &amp; Charts in Sidebar →
          </button>
        </div>
      )}
    </div>
  );
};
