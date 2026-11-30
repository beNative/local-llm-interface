import React, { useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Theme } from '../../types';
import BrainCircuitIcon from '../icons/BrainCircuitIcon';
import ChevronDownIcon from '../icons/ChevronDownIcon';

const REMARK_PLUGINS = [remarkGfm];

export interface ThinkingBlockProps {
  thought: string;
  isThinkingActive: boolean;
  theme: Theme;
  markdownComponents: Components;
}

export const ThinkingBlock: React.FC<ThinkingBlockProps> = React.memo(({
  thought,
  isThinkingActive,
  markdownComponents,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="mb-3 border border-[--border-primary] rounded-xl bg-[--bg-tertiary]/40 overflow-hidden shadow-sm">
      <button
        onClick={() => setIsExpanded(prev => !prev)}
        className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[--text-secondary] hover:text-[--text-primary] bg-[--bg-tertiary]/70 transition-colors select-none"
      >
        <div className="flex items-center gap-2">
          <BrainCircuitIcon
            className={`w-4 h-4 text-indigo-400 ${isThinkingActive ? 'animate-pulse text-blue-400' : ''}`}
          />
          <span className="font-semibold">{isThinkingActive ? 'Thinking...' : 'Thought Process'}</span>
          {isThinkingActive && (
            <span className="flex h-2 w-2 relative ml-1">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[--text-muted]">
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
          <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={markdownComponents}>
            {thought}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
});
