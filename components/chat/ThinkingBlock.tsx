import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import type { Theme, ThinkingEffort } from '../../types';
import { getThinkingEffortOption } from '../../utils/generationPresets';
import BrainCircuitIcon from '../icons/BrainCircuitIcon';
import ChevronDownIcon from '../icons/ChevronDownIcon';

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatex];

const formatThinkingTokens = (tokens: number): string => {
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(tokens >= 10000 ? 0 : 1)}k`;
  }
  return `${tokens}`;
};

export interface ThinkingBlockProps {
  thought: string;
  isThinkingActive: boolean;
  theme: Theme;
  markdownComponents: Components;
  thinkingDuration?: number;
  thinkingTokens?: number;
  thinkingEffort?: ThinkingEffort;
}

export const ThinkingBlock: React.FC<ThinkingBlockProps> = React.memo(({
  thought,
  isThinkingActive,
  markdownComponents,
  thinkingDuration,
  thinkingTokens,
  thinkingEffort,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const startedAtRef = useRef<number | null>(null);
  const [liveElapsedSec, setLiveElapsedSec] = useState<number>(0);

  useEffect(() => {
    if (!isThinkingActive) {
      startedAtRef.current = null;
      return;
    }
    if (startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }
    const timer = setInterval(() => {
      if (startedAtRef.current !== null) {
        setLiveElapsedSec((Date.now() - startedAtRef.current) / 1000);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [isThinkingActive]);

  const effectiveTokens = thinkingTokens ?? (thought ? Math.ceil(thought.length / 3.5) : 0);
  const effectiveDuration = isThinkingActive ? liveElapsedSec : thinkingDuration;
  const effortLabel =
    thinkingEffort && thinkingEffort !== 'auto' && thinkingEffort !== 'off'
      ? getThinkingEffortOption(thinkingEffort).label
      : null;

  const metaParts: string[] = [];
  if (effectiveTokens > 0) {
    metaParts.push(`${isThinkingActive ? '~' : ''}${formatThinkingTokens(effectiveTokens)} tokens`);
  }
  if (effectiveDuration !== undefined && effectiveDuration > 0) {
    metaParts.push(`${effectiveDuration.toFixed(1)}s`);
  }
  if (effortLabel) {
    metaParts.push(effortLabel);
  }

  return (
    <div className="mb-3 border border-[--border-primary] rounded-xl bg-[--bg-tertiary]/40 overflow-hidden shadow-sm">
      <button
        type="button"
        onClick={() => setIsExpanded(prev => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-[--text-secondary] hover:text-[--text-primary] bg-[--bg-tertiary]/70 transition-colors select-none"
      >
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <BrainCircuitIcon
            className={`w-4 h-4 flex-shrink-0 text-indigo-400 ${isThinkingActive ? 'animate-pulse text-blue-400' : ''}`}
          />
          <span className="font-semibold">
            {isThinkingActive ? 'Thinking...' : 'Thought Process'}
          </span>
          {metaParts.length > 0 && (
            <span className="text-[11px] font-mono text-[--text-muted] truncate">
              · {metaParts.join(' · ')}
            </span>
          )}
          {isThinkingActive && (
            <span className="flex h-2 w-2 relative ml-0.5 flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[--text-muted] flex-shrink-0">
          <span className="text-[10px] uppercase font-bold tracking-wider opacity-70">
            {isExpanded ? 'Hide' : 'Show'}
          </span>
          <ChevronDownIcon
            className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
          />
        </div>
      </button>

      {isExpanded && (
        <div className="p-3.5 border-t border-[--border-primary]/40 text-xs font-mono text-[--text-secondary] bg-[--bg-secondary]/70 max-h-80 overflow-y-auto leading-relaxed custom-scrollbar">
          <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={markdownComponents}>
            {thought}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
});
