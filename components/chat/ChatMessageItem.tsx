import React, { useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import type { AssistantToolCallMessage, ChatMessage, ChatMessageMetadata, Model, Theme } from '../../types';
import { useTooltipTrigger } from '../../hooks/useTooltipTrigger';
import { useClickOutside } from '../../hooks/useClickOutside';
import { parseThoughtAndContent } from '../../utils/thoughtParser';
import Icon from '../Icon';
import ToolCallDisplay from '../ToolCallDisplay';
import ChevronDownIcon from '../icons/ChevronDownIcon';
import FileCodeIcon from '../icons/FileCodeIcon';
import ModelIcon from '../icons/ModelIcon';
import SpinnerIcon from '../icons/SpinnerIcon';
import { ThinkingBlock } from './ThinkingBlock';

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatex];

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
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={markdownComponents}>
      {content}
    </ReactMarkdown>
  </div>
));

export interface ChatMessageItemProps {
  msg: ChatMessage;
  sessionMessageIndex: number;
  isLastVisibleMessage?: boolean;
  messageDomId?: string;
  isHighlighted?: boolean;
  markdownComponents: Components;
  theme: Theme;
  isResponding: boolean;
  isSessionBusy?: boolean;
  streamingDraft: string | null;
  models?: Model[];
  currentModelId?: string;
  onRunCodeSnippet: (language: string, code: string) => void;
  onEditMessage?: (sessionMessageIndex: number, newText: string) => void;
  onRegenerateMessage?: (sessionMessageIndex: number, overrideModelId?: string) => void;
  onContinueMessage?: (sessionMessageIndex: number) => void;
  onForkFromMessage?: (sessionMessageIndex: number) => void;
  onDeleteMessage?: (sessionMessageIndex: number) => void;
}

export const MemoizedChatMessage = React.memo<ChatMessageItemProps>(({
  msg,
  sessionMessageIndex,
  isLastVisibleMessage = false,
  messageDomId,
  isHighlighted,
  markdownComponents,
  theme,
  isResponding,
  isSessionBusy = false,
  streamingDraft,
  models = [],
  currentModelId,
  onEditMessage,
  onRegenerateMessage,
  onContinueMessage,
  onForkFromMessage,
  onDeleteMessage,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [isRegenMenuOpen, setIsRegenMenuOpen] = useState(false);
  const regenMenuRef = useRef<HTMLDivElement>(null);

  useClickOutside(regenMenuRef, () => setIsRegenMenuOpen(false), isRegenMenuOpen);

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

  const startEditing = () => {
    setEditDraft(copyText);
    setIsEditing(true);
  };

  const commitEdit = () => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    setIsEditing(false);
    onEditMessage?.(sessionMessageIndex, trimmed);
  };

  const canModify = !isResponding && !isSessionBusy;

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
      <div className={`flex flex-col min-w-0 max-w-full ${msg.role === 'user' ? 'items-end' : 'items-start flex-1'}`}>
        <div
          style={{
            backgroundColor: msg.role === 'user' ? 'var(--user-message-bg-color)' : 'var(--assistant-message-bg-color)',
            color: msg.role === 'user' ? 'var(--user-message-text-color)' : 'var(--assistant-message-text-color)',
            backgroundImage: msg.role === 'user' ? 'var(--user-message-bg-image)' : 'none',
          }}
          className={`relative p-4 rounded-xl shadow-sm max-w-full overflow-hidden border ${msg.role === 'user' ? 'border-transparent' : 'border-[--border-primary]'} ${isEditing ? 'w-full min-w-[280px] sm:min-w-[420px]' : ''}`}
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
          ) : isEditing ? (
            <div className="space-y-2">
              <textarea
                value={editDraft}
                onChange={e => setEditDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    setIsEditing(false);
                  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    commitEdit();
                  }
                }}
                rows={4}
                autoFocus
                className="w-full rounded-lg bg-[--bg-primary] text-[--text-primary] border border-[--border-focus] p-2.5 text-sm focus:outline-none resize-y"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-2.5 py-1 text-xs rounded-md bg-[--bg-tertiary] text-[--text-secondary] hover:bg-[--bg-hover] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={commitEdit}
                  disabled={!editDraft.trim()}
                  className="px-3 py-1 text-xs font-semibold rounded-md bg-[--accent-chat] text-white hover:opacity-90 disabled:opacity-40 transition-colors"
                >
                  Save &amp; Resend
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                <CopyButton content={copyText} />
              </div>
              <div className="space-y-2" style={{ fontSize: 'var(--chat-font-size)' }}>
                {Array.isArray(msg.content) ? (
                  msg.content.map((part, i) => {
                    if (part.type === 'image_url') {
                      return <img key={i} src={part.image_url.url} className="max-w-xs rounded-lg border border-[--border-primary]/40" alt="User upload" />;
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

        {/* Message Action Toolbar (visible on hover / focus-within) */}
        {canModify && !isEditing && (
          <div className="mt-1.5 px-1 flex items-center flex-wrap gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity text-[11px] text-[--text-muted]">
            {msg.role === 'user' && onEditMessage && (
              <button
                type="button"
                onClick={startEditing}
                className="px-2 py-0.5 rounded-md hover:bg-[--bg-hover] hover:text-[--text-primary] transition-colors flex items-center gap-1"
                title="Edit message and regenerate reply"
              >
                <Icon name="settings" className="w-3 h-3" />
                <span>Edit</span>
              </button>
            )}

            {msg.role === 'assistant' && onRegenerateMessage && (
              <div className="relative flex items-center" ref={regenMenuRef}>
                <button
                  type="button"
                  onClick={() => onRegenerateMessage(sessionMessageIndex)}
                  className="px-2 py-0.5 rounded-l-md hover:bg-[--bg-hover] hover:text-[--text-primary] transition-colors flex items-center gap-1"
                  title="Regenerate response with current model"
                >
                  <Icon name="sparkles" className="w-3 h-3" />
                  <span>Regenerate</span>
                </button>
                {models.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setIsRegenMenuOpen(prev => !prev)}
                    className="px-1 py-0.5 rounded-r-md hover:bg-[--bg-hover] hover:text-[--text-primary] transition-colors border-l border-[--border-primary]/40"
                    title="Regenerate with a different model"
                    aria-label="Regenerate with another model"
                  >
                    <ChevronDownIcon className="w-3 h-3" />
                  </button>
                )}
                {isRegenMenuOpen && (
                  <div className="absolute bottom-full left-0 mb-1.5 w-60 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-40 overflow-hidden">
                    <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[--text-muted] bg-[--bg-sidebar] border-b border-[--border-primary]">
                      Regenerate with model
                    </div>
                    <div className="max-h-52 overflow-y-auto p-1">
                      {models.map(m => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setIsRegenMenuOpen(false);
                            onRegenerateMessage(sessionMessageIndex, m.id);
                          }}
                          className={`w-full text-left px-2 py-1.5 rounded-md text-xs truncate transition-colors ${
                            m.id === currentModelId
                              ? 'bg-[--accent-chat]/15 text-[--accent-chat] font-semibold'
                              : 'text-[--text-secondary] hover:bg-[--bg-hover] hover:text-[--text-primary]'
                          }`}
                        >
                          {m.id}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {msg.role === 'assistant' && isLastVisibleMessage && onContinueMessage && (
              <button
                type="button"
                onClick={() => onContinueMessage(sessionMessageIndex)}
                className="px-2 py-0.5 rounded-md hover:bg-[--bg-hover] hover:text-[--text-primary] transition-colors flex items-center gap-1"
                title="Continue generating from where this response stopped"
              >
                <Icon name="play" className="w-3 h-3" />
                <span>Continue</span>
              </button>
            )}

            {onForkFromMessage && (
              <button
                type="button"
                onClick={() => onForkFromMessage(sessionMessageIndex)}
                className="px-2 py-0.5 rounded-md hover:bg-[--bg-hover] hover:text-[--text-primary] transition-colors flex items-center gap-1"
                title="Fork conversation into a new branch from this message"
              >
                <Icon name="copy" className="w-3 h-3" />
                <span>Fork</span>
              </button>
            )}

            {onDeleteMessage && (
              <button
                type="button"
                onClick={() => onDeleteMessage(sessionMessageIndex)}
                className="px-2 py-0.5 rounded-md hover:bg-red-500/15 hover:text-red-400 transition-colors flex items-center gap-1"
                title="Delete this message"
              >
                <Icon name="trash" className="w-3 h-3" />
                <span>Delete</span>
              </button>
            )}
          </div>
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
