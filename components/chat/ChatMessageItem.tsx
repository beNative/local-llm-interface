import React, { useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AssistantToolCallMessage, ChatMessage, ChatMessageMetadata, Theme } from '../../types';
import { useTooltipTrigger } from '../../hooks/useTooltipTrigger';
import { parseThoughtAndContent } from '../../utils/thoughtParser';
import Icon from '../Icon';
import ToolCallDisplay from '../ToolCallDisplay';
import ChevronDownIcon from '../icons/ChevronDownIcon';
import FileCodeIcon from '../icons/FileCodeIcon';
import ModelIcon from '../icons/ModelIcon';
import SpinnerIcon from '../icons/SpinnerIcon';
import { ThinkingBlock } from './ThinkingBlock';

const REMARK_PLUGINS = [remarkGfm];

const ContextSourceFile: React.FC<{ path: string; name: string }> = ({ path, name }) => {
  const tooltipProps = useTooltipTrigger(path);
  return <div {...tooltipProps} className="truncate">{name}</div>;
};

const ContextSources: React.FC<{ files: string[] }> = ({ files }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  if (!files || files.length === 0) return null;

  const fileNames = files.map(f => f.split(/[/\\]/).pop());

  return (
    <div className="mb-2 text-xs border border-[--assistant-message-text-color]/10 rounded-lg">
      <button
        onClick={() => setIsExpanded(prev => !prev)}
        className="flex items-center w-full p-2 text-left opacity-80 hover:opacity-100"
      >
        <FileCodeIcon className="w-4 h-4 mr-2 flex-shrink-0" />
        <span className="font-semibold flex-grow">Context from {files.length} files</span>
        <ChevronDownIcon className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
      </button>
      {isExpanded && (
        <div className="p-2 border-t border-[--assistant-message-text-color]/10 font-mono">
          {fileNames.map((name, index) => (
            <ContextSourceFile key={index} path={files[index]} name={name ?? files[index]} />
          ))}
        </div>
      )}
    </div>
  );
};

const MessageMetadata: React.FC<{ metadata: ChatMessageMetadata }> = ({ metadata }) => {
  const { usage, speed, duration, ttft } = metadata;
  if (!usage && speed === undefined && duration === undefined) return null;

  const speedTooltip = useTooltipTrigger('Generation Speed: Average tokens generated per second during the generation phase.');
  const tokenTooltip = useTooltipTrigger(`Token Usage: ${usage?.total_tokens || usage?.completion_tokens || 0} total (Prompt: ${usage?.prompt_tokens || 0}, Completion: ${usage?.completion_tokens || 0})`);
  const durationTooltip = useTooltipTrigger(`Timing: Total ${duration?.toFixed(2)}s${ttft !== undefined ? ` | Time to First Token (TTFT): ${ttft.toFixed(2)}s` : ''}`);

  return (
    <div className="mt-4 pt-3 border-t border-[--assistant-message-text-color]/5 flex items-center flex-wrap gap-2 animate-in fade-in slide-in-from-top-1">
      <Icon name="lightbulb" className="w-3.5 h-3.5 text-[--text-muted] opacity-50 mr-1" />

      {speed !== undefined && (
        <div {...speedTooltip} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[--bg-tertiary]/40 border border-[--border-primary]/30 text-[10px] font-bold uppercase tracking-wider text-[--text-muted] hover:bg-[--bg-tertiary]/60 transition-colors cursor-help">
          <Icon name="zap" className="w-3 h-3 text-yellow-500/80" />
          <span>{speed.toFixed(2)} tok/sec</span>
        </div>
      )}

      {usage?.completion_tokens !== undefined && (
        <div {...tokenTooltip} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[--bg-tertiary]/40 border border-[--border-primary]/30 text-[10px] font-bold uppercase tracking-wider text-[--text-muted] hover:bg-[--bg-tertiary]/60 transition-colors cursor-help">
          <Icon name="fileText" className="w-3 h-3 text-blue-500/80" />
          <span>{usage.completion_tokens} tokens</span>
        </div>
      )}

      {duration !== undefined && (
        <div {...durationTooltip} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[--bg-tertiary]/40 border border-[--border-primary]/30 text-[10px] font-bold uppercase tracking-wider text-[--text-muted] hover:bg-[--bg-tertiary]/60 transition-colors cursor-help">
          <Icon name="clock" className="w-3 h-3 text-green-500/80" />
          <span>{duration.toFixed(2)}s</span>
        </div>
      )}
    </div>
  );
};

const CopyButton: React.FC<{ content: string; className?: string }> = ({ content, className }) => {
  const [isCopied, setIsCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTooltip = useTooltipTrigger(isCopied ? 'Copied!' : 'Copy to clipboard');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setIsCopied(true);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  };

  return (
    <button
      onClick={handleCopy}
      {...copyTooltip}
      className={`p-1.5 rounded-lg bg-[--bg-secondary]/80 hover:bg-[--bg-hover] text-[--text-muted] hover:text-[--text-primary] transition-all border border-[--border-primary]/30 shadow-sm ${className || ''}`}
    >
      <Icon name={isCopied ? 'check' : 'clipboard'} className={`w-3.5 h-3.5 ${isCopied ? 'text-green-500' : ''}`} />
    </button>
  );
};

const MarkdownContent = React.memo<{
  content: string;
  markdownComponents: Components;
}>(({ content, markdownComponents }) => (
  <div
    className="prose prose-sm max-w-none prose-p:my-2 prose-headings:my-2 prose-ul:my-2 prose-ol:my-2 prose-pre:my-2 prose-table:my-2 prose-blockquote:my-2 prose-pre:bg-transparent prose-pre:p-0"
    style={{ fontSize: 'var(--chat-font-size)' }}
  >
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={markdownComponents}>
      {content}
    </ReactMarkdown>
  </div>
));

export interface ChatMessageItemProps {
  msg: ChatMessage;
  messageDomId?: string;
  isHighlighted?: boolean;
  markdownComponents: Components;
  theme: Theme;
  isResponding: boolean;
  streamingDraft: string | null;
  onRunCodeSnippet: (language: string, code: string) => void;
}

export const MemoizedChatMessage = React.memo<ChatMessageItemProps>(({
  msg,
  messageDomId,
  isHighlighted,
  markdownComponents,
  theme,
  isResponding,
  streamingDraft,
}) => {
  if (msg.role === 'tool') {
    return null;
  }

  const isStreamingPlaceholder =
    msg.role === 'assistant' &&
    typeof msg.content === 'string' &&
    msg.content.length === 0 &&
    isResponding &&
    !('tool_calls' in msg && msg.tool_calls);

  const effectiveContent =
    isStreamingPlaceholder && streamingDraft !== null ? streamingDraft : msg.content;

  const copyText = useMemo(() => {
    if (typeof effectiveContent === 'string') return effectiveContent;
    if (Array.isArray(effectiveContent)) {
      return effectiveContent.filter(p => p.type === 'text').map(p => (p as any).text).join('\n');
    }
    return '';
  }, [effectiveContent]);

  const { thought, content, isThinkingActive } = useMemo(() => {
    if (typeof effectiveContent === 'string') {
      return parseThoughtAndContent(effectiveContent);
    }
    return { thought: null, content: copyText, isThinkingActive: false };
  }, [effectiveContent, copyText]);

  return (
    <div
      data-message-id={messageDomId}
      className={`flex items-start gap-4 group rounded-2xl transition-all duration-500 ${msg.role === 'user' ? 'justify-end' : ''} ${isHighlighted ? 'ring-2 ring-[--accent-chat] ring-offset-2 ring-offset-[--bg-primary]' : ''}`}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '1px 220px' } as React.CSSProperties}
    >
      {msg.role === 'assistant' && (
        <div className="w-8 h-8 flex-shrink-0 rounded-full bg-[--bg-tertiary] flex items-center justify-center">
          <ModelIcon className="w-5 h-5 text-[--accent-chat]" />
        </div>
      )}
      <div
        style={{
          backgroundColor: msg.role === 'user' ? 'var(--user-message-bg-color)' : 'var(--assistant-message-bg-color)',
          color: msg.role === 'user' ? 'var(--user-message-text-color)' : 'var(--assistant-message-text-color)',
          backgroundImage: msg.role === 'user' ? 'var(--user-message-bg-image)' : 'none',
        }}
        className={`relative p-4 rounded-xl shadow-sm max-w-full overflow-hidden border ${msg.role === 'user' ? 'border-transparent' : 'border-[--border-primary]'}`}
      >
        {msg.role === 'assistant' ? (
          isStreamingPlaceholder && !effectiveContent ? (
            <SpinnerIcon className="w-5 h-5 text-gray-400" />
          ) : (
            <>
              <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                <CopyButton content={copyText} />
              </div>
              {msg.metadata?.ragContext && <ContextSources files={msg.metadata.ragContext.files} />}
              {thought && (
                <ThinkingBlock
                  thought={thought}
                  isThinkingActive={isThinkingActive}
                  theme={theme}
                  markdownComponents={markdownComponents}
                  thinkingDuration={msg.metadata?.thinkingDuration}
                  thinkingTokens={msg.metadata?.thinkingTokens}
                  thinkingEffort={msg.metadata?.thinkingEffort}
                />
              )}
              {content && (
                <MarkdownContent content={content} markdownComponents={markdownComponents} />
              )}
              {'tool_calls' in msg && msg.tool_calls && (
                <ToolCallDisplay message={msg as AssistantToolCallMessage} theme={theme} />
              )}
              {msg.metadata && <MessageMetadata metadata={msg.metadata} />}
            </>
          )
        ) : (
          <>
            <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
              <CopyButton content={copyText} />
            </div>
            <div className="space-y-2" style={{ fontSize: 'var(--chat-font-size)' }}>
              {Array.isArray(msg.content) ? (
                msg.content.map((part, i) => {
                  if (part.type === 'image_url') {
                    return <img key={i} src={part.image_url.url} className="max-w-xs rounded-none" alt="User upload" />;
                  }
                  if (part.type === 'text') {
                    return <p key={i} className="whitespace-pre-wrap">{part.text}</p>;
                  }
                  return null;
                })
              ) : (
                <p className="whitespace-pre-wrap">{msg.content}</p>
              )}
            </div>
          </>
        )}
      </div>
      {msg.role === 'user' && (
        <div className="w-8 h-8 flex-shrink-0 rounded-full bg-[--bg-tertiary] flex items-center justify-center font-bold text-[--text-primary]">
          U
        </div>
      )}
    </div>
  );
});
