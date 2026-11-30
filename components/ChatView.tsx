
import React, { useState, useRef, useEffect, useCallback, useMemo, useLayoutEffect } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { atomDark, coy } from 'react-syntax-highlighter/dist/esm/styles/prism';
import remarkGfm from 'remark-gfm';
import type { ChatMessage, Theme, CodeProject, ProjectType, FileSystemEntry, ChatSession, Model, ChatMessageContentPart, PredefinedPrompt, ChatMessageMetadata, SystemPrompt, GenerationConfig, LLMProviderConfig, AssistantToolCallMessage, ToolResponseMessage, StandardChatMessage } from '../types';
import SendIcon from './icons/SendIcon';
import SpinnerIcon from './icons/SpinnerIcon';
import ModelIcon from './icons/ModelIcon';
import CodeIcon from './icons/CodeIcon';
import ChevronDownIcon from './icons/ChevronDownIcon';
import { logger } from '../services/logger';
import StopIcon from './icons/StopIcon';
import PaperclipIcon from './icons/PaperclipIcon';
import XIcon from './icons/XIcon';
import BookmarkIcon from './icons/BookmarkIcon';
import IdentityIcon from './icons/IdentityIcon';
import { DEFAULT_SYSTEM_PROMPT } from '../constants';
import BrainCircuitIcon from './icons/BrainCircuitIcon';
import FileCodeIcon from './icons/FileCodeIcon';
import SlidersIcon from './icons/SlidersIcon';
import ProviderIcon from './ProviderIcon';
import { useTooltipTrigger } from '../hooks/useTooltipTrigger';
import { useClickOutside } from '../hooks/useClickOutside';
import { countTokens } from '../services/tokenizerService';
import ToolCallDisplay from './ToolCallDisplay';
import PlayIcon from './icons/PlayIcon';
import GlobeIcon from './icons/GlobeIcon';
import ClipboardIcon from './icons/ClipboardIcon';
import CheckIcon from './icons/CheckIcon';
import Icon from './Icon';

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
                    {fileNames.map((name, index) => {
                        return <ContextSourceFile key={index} path={files[index]} name={name ?? files[index]} />;
                    })}
                </div>
            )}
        </div>
    );
};

const ContextSourceFile: React.FC<{ path: string; name: string }> = ({ path, name }) => {
    const tooltipProps = useTooltipTrigger(path);
    return <div {...tooltipProps} className="truncate">{name}</div>;
};

const PredefinedPromptButton: React.FC<{ prompt: PredefinedPrompt; onSelect: (content: string) => void; }> = ({ prompt, onSelect }) => {
    const tooltipProps = useTooltipTrigger(prompt.content);
    return (
        <button
            {...tooltipProps}
            onClick={() => onSelect(prompt.content)}
            className="w-full text-left block px-3 py-1.5 text-sm text-[--text-secondary] hover:bg-[--bg-hover] hover:text-[--text-primary] truncate"
        >
            {prompt.title}
        </button>
    );
};

const MessageMetadata: React.FC<{ metadata: ChatMessageMetadata }> = ({ metadata }) => {
    const { usage, speed, duration, ttft } = metadata;
    if (!usage && speed === undefined && duration === undefined) return null;

    const speedTooltip = useTooltipTrigger("Generation Speed: Average tokens generated per second during the generation phase.");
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
    const timeoutRef = useRef<NodeJS.Timeout | null>(null);
    const copyTooltip = useTooltipTrigger(isCopied ? "Copied!" : "Copy to clipboard");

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
            className={`p-1.5 rounded-lg bg-[--bg-secondary]/80 hover:bg-[--bg-hover] text-[--text-muted] hover:text-[--text-primary] transition-all border border-[--border-primary]/30 shadow-sm ${className}`}
        >
            <Icon name={isCopied ? 'check' : 'clipboard'} className={`w-3.5 h-3.5 ${isCopied ? 'text-green-500' : ''}`} />
        </button>
    );
};

interface CodeBlockProps {
    language: string;
    code: string;
    theme: Theme;
    onRunCode: (language: string, code: string) => void;
}

const REMARK_PLUGINS = [remarkGfm];
const CODE_HIGHLIGHT_STYLE = { margin: 0, padding: '1rem', background: 'transparent' } as const;
const MAX_AUTO_HIGHLIGHT_CHARS = 40_000;
const MAX_AUTO_HIGHLIGHT_LINES = 1_200;
const INITIAL_VISIBLE_MESSAGES = 24;
const HISTORY_PAGE_SIZE = 20;

const CodeBlock: React.FC<CodeBlockProps> = React.memo(({ language, code, theme, onRunCode }) => {
    const [isCopied, setIsCopied] = React.useState(false);
    const [isNearViewport, setIsNearViewport] = React.useState(false);
    const [forceHighlight, setForceHighlight] = React.useState(false);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const syntaxTheme = theme === 'dark' ? atomDark : coy;
    const isHtml = language === 'html';

    const isHugeBlock = useMemo(() => {
        if (code.length > MAX_AUTO_HIGHLIGHT_CHARS) return true;
        let lineCount = 1;
        for (let i = 0; i < code.length; i++) {
            if (code.charCodeAt(i) === 10) {
                lineCount++;
                if (lineCount > MAX_AUTO_HIGHLIGHT_LINES) return true;
            }
        }
        return false;
    }, [code]);

    useEffect(() => {
        if (isNearViewport) return;
        const node = containerRef.current;
        if (!node || typeof IntersectionObserver === 'undefined') {
            setIsNearViewport(true);
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some(e => e.isIntersecting)) {
                    setIsNearViewport(true);
                    observer.disconnect();
                }
            },
            { rootMargin: '400px 0px' }
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [isNearViewport]);

    const handleCopy = () => {
        navigator.clipboard.writeText(code);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
    };

    const handleRun = () => {
        logger.info(`Code block action clicked: ${language} (${code.length} chars).`);
        onRunCode(language, code);
    };

    const canRun = ['python', 'javascript', 'html'].includes(language);
    const runText = language === 'html' ? 'Open in Browser' : 'Run Code';
    const RunIconComponent = language === 'html' ? GlobeIcon : PlayIcon;
    
    const copyTooltip = useTooltipTrigger(isCopied ? 'Copied!' : 'Copy code');
    const runTooltip = useTooltipTrigger(runText);
    const shouldHighlight = isNearViewport && (!isHugeBlock || forceHighlight);

    return (
        <div ref={containerRef} className="my-2 bg-[--code-bg] rounded-lg border border-[--border-primary] text-sm overflow-hidden not-prose">
            <div className="flex justify-between items-center gap-3 px-4 py-1.5 bg-[--bg-tertiary] border-b border-[--border-primary]">
                <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-[--text-muted]">{language}</span>
                    {isHugeBlock && !forceHighlight && (
                        <button
                            type="button"
                            onClick={() => setForceHighlight(true)}
                            className="text-[10px] px-2 py-0.5 rounded bg-[--bg-secondary] border border-[--border-primary] text-[--text-muted] hover:text-[--text-primary] transition-colors"
                            title="Syntax highlighting deferred for large code block to keep scrolling smooth"
                        >
                            Highlight syntax
                        </button>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    {canRun && (
                        <button
                            type="button"
                            {...runTooltip}
                            onMouseDown={isHtml ? (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                logger.info(`Code block run button pressed: ${language} (${code.length} chars).`);
                                handleRun();
                            } : undefined}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (!isHtml) {
                                    logger.info(`Code block run button pressed: ${language} (${code.length} chars).`);
                                    handleRun();
                                }
                            }}
                            className={
                                isHtml
                                    ? 'inline-flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 border border-amber-500/40 hover:border-amber-400/60 shadow-sm cursor-pointer transition-colors'
                                    : 'flex items-center gap-1 text-xs text-[--text-muted] hover:text-[--text-primary] transition-colors'
                            }
                        >
                            <RunIconComponent className="w-4 h-4" />
                            <span>{runText}</span>
                        </button>
                    )}
                    <button
                        type="button"
                        {...copyTooltip}
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            logger.info(`Code block copy button pressed: ${language} (${code.length} chars).`);
                            handleCopy();
                        }}
                        className="flex items-center gap-1 text-xs text-[--text-muted] hover:text-[--text-primary] transition-colors"
                    >
                        {isCopied ? <CheckIcon className="w-4 h-4 text-green-500"/> : <ClipboardIcon className="w-4 h-4" />}
                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                </div>
            </div>
            {shouldHighlight ? (
                <SyntaxHighlighter
                    style={syntaxTheme}
                    language={language}
                    PreTag="div"
                    customStyle={CODE_HIGHLIGHT_STYLE}
                >
                    {code}
                </SyntaxHighlighter>
            ) : (
                <pre className="m-0 p-4 overflow-x-auto font-mono text-[13px] leading-relaxed text-[--text-primary] bg-transparent">
                    <code>{code}</code>
                </pre>
            )}
        </div>
    );
});

const parseThoughtAndContent = (rawText: string): { thought: string | null; content: string; isThinkingActive: boolean } => {
  if (!rawText) return { thought: null, content: '', isThinkingActive: false };

  // 1. Check for closing tag (handles models like Qwen 3.6 that omit opening <think> tag)
  const closingMatch = rawText.match(/<\/(think|thought|reasoning)>/i);
  if (closingMatch && closingMatch.index !== undefined) {
    const closingTag = closingMatch[0];
    const closingIndex = closingMatch.index;

    let rawThought = rawText.slice(0, closingIndex);
    const afterThought = rawText.slice(closingIndex + closingTag.length).trim();

    // Strip opening tag if present inside rawThought
    const openingMatch = rawThought.match(/<(think|thought|reasoning)>/i);
    let beforeThought = '';
    if (openingMatch && openingMatch.index !== undefined) {
      beforeThought = rawThought.slice(0, openingMatch.index).trim();
      rawThought = rawThought.slice(openingMatch.index + openingMatch[0].length);
    }

    const cleanThought = rawThought.trim();
    const finalContent = [beforeThought, afterThought].filter(Boolean).join('\n\n');

    return {
      thought: cleanThought || null,
      content: finalContent,
      isThinkingActive: false,
    };
  }

  // 2. Check for explicit opening tags (<think>, <thought>, <reasoning>) during active streaming
  const openingMatch = rawText.match(/<(think|thought|reasoning)>/i);
  if (openingMatch && openingMatch.index !== undefined) {
    const beforeThought = rawText.slice(0, openingMatch.index).trim();
    const thought = rawText.slice(openingMatch.index + openingMatch[0].length).trim();
    return {
      thought: thought || 'Analyzing prompt and reasoning...',
      content: beforeThought,
      isThinkingActive: true,
    };
  }

  // 3. Check for implicit thinking headers at start of output during active streaming
  const implicitHeaderMatch = rawText.match(/^(Here's a thinking process:|Thinking process:|Thought process:|Reasoning:)/i);
  if (implicitHeaderMatch) {
    return {
      thought: rawText.trim(),
      content: '',
      isThinkingActive: true,
    };
  }

  // 4. Default: No thinking tags detected
  return { thought: null, content: rawText, isThinkingActive: false };
};

const ThinkingBlock: React.FC<{
  thought: string;
  isThinkingActive: boolean;
  theme: Theme;
  markdownComponents: Components;
}> = React.memo(({ thought, isThinkingActive, theme, markdownComponents }) => {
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
          <ReactMarkdown
            remarkPlugins={REMARK_PLUGINS}
            components={markdownComponents}
          >
            {thought}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
});

const MarkdownContent = React.memo<{
  content: string;
  markdownComponents: Components;
}>(({ content, markdownComponents }) => (
  <div
    className="prose prose-sm max-w-none prose-p:my-2 prose-headings:my-2 prose-ul:my-2 prose-ol:my-2 prose-pre:my-2 prose-table:my-2 prose-blockquote:my-2 prose-pre:bg-transparent prose-pre:p-0"
    style={{ fontSize: 'var(--chat-font-size)' }}
  >
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      components={markdownComponents}
    >
      {content}
    </ReactMarkdown>
  </div>
));

const MemoizedChatMessage = React.memo<{
  msg: ChatMessage;
  markdownComponents: Components;
  theme: Theme;
  isResponding: boolean;
  streamingDraft: string | null;
  onRunCodeSnippet: (language: string, code: string) => void;
}>(({ msg, markdownComponents, theme, isResponding, streamingDraft, onRunCodeSnippet }) => {
  if (msg.role === 'tool') {
    // Tool responses are handled within the ToolCallDisplay of the preceding assistant message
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
      className={`flex items-start gap-4 group ${msg.role === 'user' ? 'justify-end' : ''}`}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '1px 220px' } as React.CSSProperties}
    >
      {msg.role === 'assistant' && <div className="w-8 h-8 flex-shrink-0 rounded-full bg-[--bg-tertiary] flex items-center justify-center"><ModelIcon className="w-5 h-5 text-[--accent-chat]" /></div>}
      <div
        style={{
          backgroundColor: msg.role === 'user' ? 'var(--user-message-bg-color)' : 'var(--assistant-message-bg-color)',
          color: msg.role === 'user' ? 'var(--user-message-text-color)' : 'var(--assistant-message-text-color)',
          backgroundImage: msg.role === 'user' ? 'var(--user-message-bg-image)' : 'none',
        }}
        className={`relative p-4 rounded-xl shadow-sm max-w-full overflow-hidden border ${msg.role === 'user' ? 'border-transparent' : 'border-[--border-primary]'}`}
      >
        {msg.role === 'assistant' ? (
          (isStreamingPlaceholder && !effectiveContent) ? (
            <SpinnerIcon className="w-5 h-5 text-gray-400"/>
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
                />
              )}
              {content && (
                <MarkdownContent content={content} markdownComponents={markdownComponents} />
              )}
              {('tool_calls' in msg && msg.tool_calls) && (
                <ToolCallDisplay
                    message={msg as AssistantToolCallMessage} 
                    theme={theme}
                />
              )}
              {msg.metadata && <MessageMetadata metadata={msg.metadata} />}
            </>
          )
        ) : ( 
          <>
            <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                <CopyButton content={copyText} />
            </div>
            <div
              className="space-y-2"
              style={{ fontSize: 'var(--chat-font-size)' }}
            >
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
       {msg.role === 'user' && <div className="w-8 h-8 flex-shrink-0 rounded-full bg-[--bg-tertiary] flex items-center justify-center font-bold text-[--text-primary]">U</div>}
    </div>
    );
});

interface ChatTranscriptProps {
  sessionId: string;
  messages: ChatMessage[];
  theme: Theme;
  isResponding: boolean;
  streamingDraft: string | null;
  retrievalStatus: 'idle' | 'retrieving';
  markdownComponents: Components;
  onRunCodeSnippet: (language: string, code: string) => void;
}

const ChatTranscript = React.memo<ChatTranscriptProps>(({
  sessionId,
  messages,
  theme,
  isResponding,
  streamingDraft,
  retrievalStatus,
  markdownComponents,
  onRunCodeSnippet,
}) => {
  const chatScrollRef = useRef<HTMLElement | null>(null);
  const isNearBottomRef = useRef(true);
  const isAutoLoadingRef = useRef(false);
  const pendingScrollRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_MESSAGES);

  const visibleMessages = useMemo(
    () => messages.filter(m => m.role !== 'system' && m.role !== 'tool'),
    [messages],
  );

  // Reset rendered window and jump to latest messages whenever the active session changes
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_MESSAGES);
    isNearBottomRef.current = true;
    pendingScrollRestoreRef.current = null;
  }, [sessionId]);

  const hiddenCount = Math.max(0, visibleMessages.length - visibleCount);
  const displayedMessages = useMemo(
    () => (hiddenCount > 0 ? visibleMessages.slice(hiddenCount) : visibleMessages),
    [visibleMessages, hiddenCount],
  );

  const loadOlderMessages = useCallback((count: number) => {
    const container = chatScrollRef.current;
    if (container && !pendingScrollRestoreRef.current) {
      pendingScrollRestoreRef.current = {
        scrollHeight: container.scrollHeight,
        scrollTop: container.scrollTop,
      };
    }
    isNearBottomRef.current = false;
    setVisibleCount(prev => prev + count);
  }, []);

  const handleLoadAllMessages = useCallback(() => {
    if (hiddenCount <= 0) return;
    loadOlderMessages(hiddenCount);
  }, [hiddenCount, loadOlderMessages]);

  const updateNearBottomState = useCallback(() => {
    const container = chatScrollRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 120;
  }, []);

  useEffect(() => {
    const container = chatScrollRef.current;
    if (!container) return;

    const handleScroll = () => {
      updateNearBottomState();
      // Automatically prepend the next page of older messages as the user scrolls near the top
      if (hiddenCount > 0 && !isAutoLoadingRef.current && container.scrollTop < 140) {
        isAutoLoadingRef.current = true;
        loadOlderMessages(HISTORY_PAGE_SIZE);
      }
    };

    updateNearBottomState();
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
    };
  }, [updateNearBottomState, hiddenCount, loadOlderMessages]);

  useLayoutEffect(() => {
    const container = chatScrollRef.current;
    if (!container) return;

    if (pendingScrollRestoreRef.current) {
      const { scrollHeight: prevScrollHeight, scrollTop: prevScrollTop } = pendingScrollRestoreRef.current;
      const delta = container.scrollHeight - prevScrollHeight;
      container.scrollTop = Math.max(0, prevScrollTop + delta);
      pendingScrollRestoreRef.current = null;
      isAutoLoadingRef.current = false;
      return;
    }

    if (isNearBottomRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [sessionId, displayedMessages.length, visibleMessages.length, streamingDraft, retrievalStatus]);

  return (
    <main ref={chatScrollRef} className="flex-1 overflow-y-auto p-[var(--space-4)] space-y-[var(--space-6)]">
      {hiddenCount > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 py-2 px-3 rounded-xl bg-[--bg-secondary] border border-[--border-primary] text-xs text-[--text-muted]">
          <span>
            Showing latest {displayedMessages.length} of {visibleMessages.length} messages ({hiddenCount} older hidden for fast loading)
          </span>
          <button
            type="button"
            onClick={() => loadOlderMessages(HISTORY_PAGE_SIZE)}
            className="px-2.5 py-1 rounded-md bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-primary] font-medium border border-[--border-primary] transition-colors"
          >
            Load {Math.min(HISTORY_PAGE_SIZE, hiddenCount)} older
          </button>
          <button
            type="button"
            onClick={handleLoadAllMessages}
            className="px-2.5 py-1 rounded-md bg-transparent hover:bg-[--bg-hover] text-[--text-secondary] hover:text-[--text-primary] border border-[--border-primary]/70 transition-colors"
          >
            Load all
          </button>
        </div>
      )}
      {displayedMessages.map((msg, index) => {
          const absoluteIndex = hiddenCount + index;
          const isLastMessage = index === displayedMessages.length - 1;
          return (
              <MemoizedChatMessage
                  key={msg.id || `${msg.role}-${absoluteIndex}`}
                  msg={msg}
                  markdownComponents={markdownComponents}
                  theme={theme}
                  isResponding={isLastMessage && isResponding}
                  streamingDraft={isLastMessage ? streamingDraft : null}
                  onRunCodeSnippet={onRunCodeSnippet}
              />
          );
      })}
      {retrievalStatus === 'retrieving' && (
          <div className="flex items-start gap-4">
              <div className="w-8 h-8 flex-shrink-0 rounded-full bg-[--bg-tertiary] flex items-center justify-center">
                  <BrainCircuitIcon className="w-5 h-5 text-[--accent-chat] animate-pulse" />
              </div>
              <div className="p-4 rounded-2xl rounded-bl-lg shadow-sm w-full bg-[--assistant-message-bg-color] border border-[--border-primary]">
                  <h4 className="font-semibold text-sm text-[--assistant-message-text-color]/80 flex items-center gap-2">
                      <SpinnerIcon className="w-4 h-4" />
                      Analyzing project to find relevant context...
                  </h4>
              </div>
          </div>
      )}
    </main>
  );
});

interface ChatViewProps {
  session: ChatSession;
  provider: LLMProviderConfig | null;
  onSendMessage: (content: string | ChatMessageContentPart[], options?: { useRAG: boolean }) => void;
  isResponding: boolean;
  streamingDraft: string | null;
  retrievalStatus: 'idle' | 'retrieving';
  onStopGeneration: () => void;
  onRenameSession: (newName: string) => void;
  theme: Theme;
  isElectron: boolean;
  projects: CodeProject[];
  predefinedInput: string;
  onPrefillConsumed: () => void;
  models: Model[];
  onSelectModel: (modelId: string) => void;
  predefinedPrompts: PredefinedPrompt[];
  systemPrompts: SystemPrompt[];
  onSetSessionSystemPrompt: (systemPromptId: string | null) => void;
  onSetSessionGenerationConfig: (generationConfig: GenerationConfig) => void;
  onSetSessionAgentToolsEnabled: (enabled: boolean) => void;
  onRunCodeSnippet: (language: string, code: string) => void;
  onRegisterInputFocusHandler?: (handler: (() => void) | null) => void;
  onSaveModelDefaultConfig?: (modelId: string, generationConfig: GenerationConfig) => void;
}

const PersonaSelectorItem: React.FC<{
  prompt: SystemPrompt;
  onSelect: (id: string) => void;
}> = ({ prompt, onSelect }) => {
  const promptTooltip = useTooltipTrigger(prompt.content);

  return (
    <button
      {...promptTooltip}
      onClick={() => onSelect(prompt.id)}
      className="w-full text-left block px-3 py-1.5 text-sm text-[--text-secondary] hover:bg-[--bg-hover] hover:text-[--text-primary]"
    >
      {prompt.title}
    </button>
  );
};

export default function ChatView({ session, provider, onSendMessage, isResponding, streamingDraft, retrievalStatus, onStopGeneration, onRenameSession, theme, isElectron, projects, predefinedInput, onPrefillConsumed, models, onSelectModel, predefinedPrompts, systemPrompts, onSetSessionSystemPrompt, onSetSessionGenerationConfig, onSetSessionAgentToolsEnabled, onRunCodeSnippet, onRegisterInputFocusHandler, onSaveModelDefaultConfig }: ChatViewProps) {
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState(session.name);
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false);
  const [isPersonaSelectorOpen, setIsPersonaSelectorOpen] = useState(false);
  const [isParamsOpen, setIsParamsOpen] = useState(false);
  const [isSavedDefault, setIsSavedDefault] = useState(false);
  const [isPromptsOpen, setIsPromptsOpen] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [preciseInputTokens, setPreciseInputTokens] = useState<number>(0);
  const [isTokenCountVerified, setIsTokenCountVerified] = useState<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const modelSelectorRef = useRef<HTMLDivElement>(null);
  const personaSelectorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptsPopoverRef = useRef<HTMLDivElement>(null);
  const promptsButtonRef = useRef<HTMLButtonElement>(null);

  const { messages, name: sessionName, projectId, agentToolsEnabled } = session;

  const currentModel = useMemo(() => models.find(m => m.id === session.modelId), [models, session.modelId]);

  const hasVision = useMemo(() => {
    if (!currentModel) return false;
    const id = currentModel.id.toLowerCase();
    const family = currentModel.details?.family?.toLowerCase() || '';
    return id.includes('vision') || id.includes('llava') || id.includes('moondream') || id.includes('gemini') || family.includes('vision');
  }, [currentModel]);

  const hasTools = useMemo(() => {
    if (!currentModel) return false;
    const id = currentModel.id.toLowerCase();
    return id.includes('gemini') || id.includes('gpt-') || id.includes('claude') || id.includes('llama-3') || id.includes('mistral') || id.includes('qwen');
  }, [currentModel]);

  const historyUsedTokens = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const usage = messages[i]?.metadata?.usage;
      if (usage) {
        return usage.total_tokens || 0;
      }
    }
    return 0;
  }, [messages]);

  const contextStats = useMemo(() => {
    // Use precise count if available, otherwise heuristic
    const inputUsed = preciseInputTokens > 0 ? preciseInputTokens : Math.ceil(input.length / 3.5);
    const used = historyUsedTokens + inputUsed;

    const getFallbackContextLength = () => {
      const modelId = currentModel?.id.toLowerCase() || '';
      if (modelId.includes('gemini-1.5-flash')) return 1048576;
      if (modelId.includes('gemini-1.5-pro')) return 2097152;
      if (modelId.includes('gemini')) return 1048576;
      if (modelId.includes('gpt-4o') || modelId.includes('gpt-4-turbo')) return 128000;
      if (modelId.includes('claude-3')) return 200000;
      return 131072; // Default to 128K for modern models
    };

    const max = session.generationConfig?.maxContext || session.generationConfig?.maxTokens || currentModel?.details?.context_length || getFallbackContextLength();
    const percent = Math.min(100, Math.round((used / max) * 100));
    return { used, max, percent, verified: isTokenCountVerified };
  }, [historyUsedTokens, currentModel, input, preciseInputTokens, isTokenCountVerified, session.generationConfig]);

  const contextTooltip = useTooltipTrigger(`Context Usage: ${contextStats.used.toLocaleString()} / ${contextStats.max.toLocaleString()} tokens (${contextStats.percent}%)`);
  const visionTooltip = useTooltipTrigger("This model supports image analysis (Vision)");
  const toolsTooltip = useTooltipTrigger("This model supports native tool use (Function Calling)");
  
  const currentProject = useMemo(() => projects.find(p => p.id === projectId), [projects, projectId]);

  const currentSystemPrompt = systemPrompts.find(p => p.id === session.systemPromptId);
  const currentPersonaName = currentSystemPrompt ? currentSystemPrompt.title : 'Default Assistant';
  const currentPersonaContent = currentSystemPrompt ? currentSystemPrompt.content : DEFAULT_SYSTEM_PROMPT;
  
  const titleTooltip = useTooltipTrigger("Click to rename");
  const modelTooltip = useTooltipTrigger("Start new chat with a different model");
  const personaTooltip = useTooltipTrigger(currentPersonaContent);
  const paramsTooltip = useTooltipTrigger("Adjust model parameters");
  const projectContextTooltip = useTooltipTrigger(`This chat has context of the project: ${currentProject?.name}.`);
  const agentToolsTooltip = useTooltipTrigger("Enable Project Agent: Allows the AI to read/write files and run commands in your project to answer questions and perform tasks.");
  const removeImgTooltip = useTooltipTrigger("Remove image");
  const attachImgTooltip = useTooltipTrigger("Attach image");
  const predefinedPromptsTooltip = useTooltipTrigger("Use a predefined prompt");
  const stopGenTooltip = useTooltipTrigger("Stop generating");
  const sendMsgTooltip = useTooltipTrigger("Send message");
  const isThinkingEnabled = session.generationConfig?.enableThinking !== false;
  const thinkingTooltip = useTooltipTrigger(
    isThinkingEnabled
      ? "Model Reasoning / Thinking: ON (Click to disable thinking)"
      : "Model Reasoning / Thinking: OFF (Click to enable thinking)"
  );
  

  useEffect(() => {
    setEditedTitle(sessionName);
  }, [sessionName]);

  useEffect(() => {
    if (!onRegisterInputFocusHandler) return;
    const handler = () => textareaRef.current?.focus();
    onRegisterInputFocusHandler(handler);
    return () => {
      onRegisterInputFocusHandler(null);
    };
  }, [onRegisterInputFocusHandler]);

// FIX: This hook resets component state when switching sessions.
// This prevents carrying over state like input text or attachments between different conversations.
  useEffect(() => {
    setInput('');
    setAttachedImage(null);
    setIsEditingTitle(false);
    setIsModelSelectorOpen(false);
    setIsPersonaSelectorOpen(false);
    setIsParamsOpen(false);
    setIsPromptsOpen(false);
  }, [session.id]);

  useEffect(() => {
    if (isEditingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [isEditingTitle]);

  useClickOutside(modelSelectorRef, () => setIsModelSelectorOpen(false), isModelSelectorOpen);
  useClickOutside(personaSelectorRef, () => setIsPersonaSelectorOpen(false), isPersonaSelectorOpen);
  useClickOutside([promptsPopoverRef, promptsButtonRef], () => setIsPromptsOpen(false), isPromptsOpen);
  
  useEffect(() => {
    if (predefinedInput) {
      setInput(predefinedInput);
      onPrefillConsumed();
    }
  }, [predefinedInput, onPrefillConsumed]);

  useEffect(() => {
    if (!isResponding) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isResponding]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
        textarea.style.height = 'auto';
        const scrollHeight = textarea.scrollHeight;
        textarea.style.height = `${scrollHeight}px`;
    }
  }, [input]);

  // Update precise token count for current input
  useEffect(() => {
    const timer = setTimeout(async () => {
        if (!input.trim()) {
            setPreciseInputTokens(0);
            setIsTokenCountVerified(true);
            return;
        }
        const result = await countTokens(input, currentModel?.id || '');
        setPreciseInputTokens(result.count);
        setIsTokenCountVerified(result.verified);
    }, 300); // 300ms debounce
    return () => clearTimeout(timer);
  }, [input, currentModel?.id]);

  const handleSend = () => {
    if ((!input.trim() && !attachedImage) || isResponding) return;

    if (attachedImage) {
        const contentParts: ChatMessageContentPart[] = [];
        if (input.trim()) {
            contentParts.push({ type: 'text', text: input.trim() });
        }
        contentParts.push({ type: 'image_url', image_url: { url: attachedImage, detail: 'auto' } });
        onSendMessage(contentParts);
    } else {
        onSendMessage(input.trim());
    }
    
    setInput('');
    setAttachedImage(null);
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };
  
  const handleImageChange = (file: File | null) => {
    if (file && file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onloadend = () => {
            setAttachedImage(reader.result as string);
        };
        reader.readAsDataURL(file);
    }
  };

  const handleTitleRename = () => {
    if (editedTitle.trim() && editedTitle.trim() !== session.name) {
      onRenameSession(editedTitle.trim());
    } else {
      setEditedTitle(session.name);
    }
    setIsEditingTitle(false);
  };
  
  const handleSelectPrompt = (promptContent: string) => {
    setInput(promptContent);
    setIsPromptsOpen(false);
    textareaRef.current?.focus();
  };
  
  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingOver(true);
  };
  
  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
        return;
      }
      setIsDraggingOver(false);
  };
  
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault(); // Necessary to allow dropping
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
            const file = items[i].getAsFile();
            if (file) {
                handleImageChange(file);
                e.preventDefault();
            }
        }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingOver(false);

      const files = e.dataTransfer.files;
      if (files && files.length > 0) {
          const file = files[0];
          if (file.type.startsWith('image/')) {
              handleImageChange(file);
          }
      }
  };

  const parseNumericParam = (value: string | number): number | undefined => {
    if (typeof value === 'number') {
        return isNaN(value) ? undefined : value;
    }
    const trimmed = value.trim();
    if (trimmed === '') {
        return undefined;
    }
    const parsed = parseFloat(trimmed);
    return isNaN(parsed) ? undefined : parsed;
  };

  const handleParamsChange = (updates: Partial<Record<keyof GenerationConfig, string | number | undefined>>) => {
    const newConfig: GenerationConfig = {
        ...session.generationConfig,
    };

    (Object.keys(updates) as (keyof GenerationConfig)[]).forEach((param) => {
        const rawValue = updates[param];
        if (rawValue === undefined) {
            delete newConfig[param];
            return;
        }
        const numValue = parseNumericParam(rawValue);
        if (numValue === undefined) {
            delete newConfig[param];
        } else {
            (newConfig as any)[param] = numValue;
        }
    });

    onSetSessionGenerationConfig(newConfig);
  };

  const handleParamChange = (param: keyof GenerationConfig, value: string | number) => {
    handleParamsChange({ [param]: value });
  };
  
  const handleResetParams = () => {
    const defaultContext = currentModel?.details?.context_length;
    onSetSessionGenerationConfig({
        temperature: 0.8,
        topK: 40,
        topP: 0.9,
        maxTokens: defaultContext,
        maxContext: defaultContext,
    });
  };
  
  const markdownComponents = useMemo<Components>(() => ({
    code({ inline, className, children, ...props }: any) {
      const match = /language-(\w+)/.exec(className || '');
      const codeString = String(children).replace(/\n$/, '');
      
      return !inline && match ? (
          <CodeBlock 
            language={match[1]}
            code={codeString}
            theme={theme}
            onRunCode={onRunCodeSnippet}
          />
      ) : (
        <code className="bg-[--bg-tertiary] text-[--text-secondary] px-1.5 py-1 rounded font-mono text-sm" {...props}>
          {children}
        </code>
      );
    }
  }), [theme, onRunCodeSnippet]);

  return (
    <div 
        className="relative flex h-full bg-[--bg-primary] overflow-hidden"
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
    >
      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        <header className="flex items-center justify-between px-6 py-2 bg-[--bg-sidebar] border-b border-[--border-primary] z-10">
          <div className="flex items-center gap-4 min-w-0 flex-1">
             <div className="relative flex-shrink-0" ref={modelSelectorRef}>
                <button
                    {...modelTooltip}
                    onClick={() => setIsModelSelectorOpen(prev => !prev)}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[--bg-tertiary] border border-[--border-primary] text-sm font-medium hover:border-[--border-focus] transition-all"
                >
                    <ProviderIcon provider={provider} className="w-4 h-4" />
                    <span className="truncate max-w-[200px]">{session.modelId}</span>
                    <ChevronDownIcon className={`w-4 h-4 text-[--text-muted] transition-transform ${isModelSelectorOpen ? 'rotate-180' : ''}`} />
                </button>
                {isModelSelectorOpen && (
                    <div className="absolute top-full left-0 mt-2 w-72 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden">
                        <div className="p-3 text-xs font-bold uppercase tracking-wider text-[--text-muted] bg-[--bg-sidebar] border-b border-[--border-primary]">Change Model</div>
                        <div className="max-h-80 overflow-y-auto">
                            {models.map(model => (
                                <button 
                                    key={model.id}
                                    onClick={() => {
                                        onSelectModel(model.id);
                                        setIsModelSelectorOpen(false);
                                    }}
                                    className="w-full text-left px-4 py-2.5 text-sm hover:bg-[--bg-hover] transition-colors border-b border-[--border-primary]/5 last:border-0"
                                >
                                    <div className="font-medium text-[--text-primary]">{model.id}</div>
                                    <div className="text-xs text-[--text-muted] truncate">{model.owned_by || provider?.name || ''}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            <div className="h-4 w-px bg-[--border-primary]" />

            {isEditingTitle ? (
                <input
                  ref={titleInputRef}
                  value={editedTitle}
                  onChange={(e) => setEditedTitle(e.target.value)}
                  onBlur={handleTitleRename}
                  onKeyDown={(e) => e.key === 'Enter' && handleTitleRename()}
                  className="flex-1 bg-transparent border-b border-[--border-focus] focus:outline-none text-sm font-medium py-1 px-2"
                />
              ) : (
                <h2
                  {...titleTooltip}
                  className="text-sm font-medium text-[--text-secondary] truncate cursor-pointer hover:bg-[--bg-hover] px-2 py-1 rounded-md transition-colors"
                  onClick={() => setIsEditingTitle(true)}
                >
                  {session.name}
                </h2>
              )}
          </div>

          <div className="flex items-center gap-2">
            {projectId && (
                <div {...projectContextTooltip} className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-green-500/10 text-green-500 text-xs font-medium border border-green-500/20">
                    <CodeIcon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Project Context</span>
                </div>
            )}
            <button
                onClick={() => setIsParamsOpen(prev => !prev)}
                className={`p-2 rounded-lg transition-colors ${isParamsOpen ? 'bg-[--accent-chat] text-white' : 'text-[--text-muted] hover:bg-[--bg-hover]'}`}
                title="Toggle Configuration Sidebar"
            >
                <SlidersIcon className="w-5 h-5" />
            </button>
          </div>
        </header>

        <ChatTranscript
          sessionId={session.id}
          messages={messages}
          theme={theme}
          isResponding={isResponding}
          streamingDraft={streamingDraft}
          retrievalStatus={retrievalStatus}
          markdownComponents={markdownComponents}
          onRunCodeSnippet={onRunCodeSnippet}
        />

        <div className="p-4 bg-[--bg-primary]">
          {isDraggingOver && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-[--bg-backdrop] backdrop-blur-sm">
                <div className="flex flex-col items-center p-8 border-4 border-dashed border-[--accent-chat] rounded-3xl bg-[--bg-primary] shadow-2xl">
                    <PaperclipIcon className="w-16 h-16 text-[--accent-chat] mb-4 animate-bounce" />
                    <p className="text-xl font-bold text-[--text-primary]">Drop Image Here</p>
                    <p className="text-[--text-muted]">to analyze it with {session.modelId}</p>
                </div>
            </div>
          )}
          
          <div className="max-w-4xl mx-auto relative">
            {attachedImage && (
              <div className="absolute bottom-full left-0 mb-4 p-2 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-2">
                <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-[--border-secondary]">
                    <img src={attachedImage} className="w-full h-full object-cover" alt="Attachment" />
                    <button
                        {...removeImgTooltip}
                        onClick={() => setAttachedImage(null)}
                        className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full shadow-lg hover:bg-red-600 transition-colors"
                    >
                        <XIcon className="w-3 h-3" />
                    </button>
                </div>
                <div className="pr-4">
                    <p className="text-xs font-bold text-[--text-primary]">Image Ready</p>
                    <p className="text-[10px] text-[--text-muted]">Analysis enabled for this model</p>
                </div>
              </div>
            )}
            
            <div className={`relative flex flex-col border rounded-2xl transition-all duration-300 shadow-sm ${isResponding ? 'bg-[--bg-tertiary] border-transparent' : 'bg-[--bg-secondary] border-[--border-primary] focus-within:border-[--border-focus] focus-within:ring-1 focus-within:ring-[--border-focus] focus-within:shadow-md'}`}>
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyPress}
                onPaste={handlePaste}
                placeholder={isResponding ? "AI is thinking..." : "Ask anything... (Shift+Enter for newline)"}
                disabled={isResponding}
                rows={1}
                className="w-full p-4 pr-12 bg-transparent resize-none focus:outline-none text-[--text-primary] text-base min-h-[56px] max-h-[40vh]"
              />
              
              <div className="flex items-center justify-between px-3 py-2 border-t border-[--border-primary]/50">
                <div className="flex items-center gap-1.5 ml-1">
                   <button
                        {...attachImgTooltip}
                        onClick={() => fileInputRef.current?.click()}
                        className="p-2 rounded-lg text-[--text-muted] hover:bg-[--bg-hover] hover:text-[--text-primary] transition-all"
                    >
                        <Icon name="plus" className="w-4 h-4" />
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={(e) => {
                                handleImageChange(e.target.files ? e.target.files[0] : null);
                                e.target.value = ''; 
                            }}
                            className="hidden"
                            accept="image/*"
                        />
                    </button>
                    
                    {hasTools && (
                        <div {...toolsTooltip} className="p-2 text-[--text-muted] opacity-60">
                            <Icon name="hammer" className="w-4 h-4" />
                        </div>
                    )}

                    {hasVision && (
                        <div {...visionTooltip} className="flex items-center gap-1.5 px-2 py-0.5 ml-1 rounded-md bg-yellow-500/10 border border-yellow-500/20 text-[10px] font-bold text-yellow-600 dark:text-yellow-500">
                            <Icon name="eye" className="w-3 h-3" />
                            <span>Vision</span>
                        </div>
                    )}
                    
                    <div className="relative ml-1">
                        <button
                            ref={promptsButtonRef}
                            {...predefinedPromptsTooltip}
                            onClick={() => setIsPromptsOpen(!isPromptsOpen)}
                            className={`p-2 rounded-lg transition-all ${isPromptsOpen ? 'bg-[--bg-hover] text-[--text-primary]' : 'text-[--text-muted] hover:bg-[--bg-hover] hover:text-[--text-primary]'}`}
                        >
                            <BookmarkIcon className="w-4 h-4" />
                        </button>
                        {isPromptsOpen && (
                            <div 
                                ref={promptsPopoverRef}
                                className="absolute bottom-full left-0 mb-2 w-64 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-bottom-2"
                            >
                                <div className="p-3 text-xs font-bold uppercase tracking-wider text-[--text-muted] bg-[--bg-sidebar] border-b border-[--border-primary]">Prompts</div>
                                <div className="max-h-60 overflow-y-auto">
                                    {predefinedPrompts.length === 0 ? (
                                        <div className="p-4 text-center text-xs text-[--text-muted]">No prompts saved</div>
                                    ) : (
                                        predefinedPrompts.map((p, i) => (
                                            <PredefinedPromptButton key={i} prompt={p} onSelect={handleSelectPrompt} />
                                        ))
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    <button
                        {...thinkingTooltip}
                        onClick={() => {
                            onSetSessionGenerationConfig({
                                ...session.generationConfig,
                                enableThinking: !isThinkingEnabled,
                            });
                        }}
                        className={`p-1.5 px-2.5 rounded-lg transition-all flex items-center gap-1.5 ml-1 ${
                            isThinkingEnabled
                                ? 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 shadow-sm'
                                : 'text-[--text-muted] opacity-60 hover:bg-[--bg-hover] hover:text-[--text-primary]'
                        }`}
                    >
                        <BrainCircuitIcon className={`w-4 h-4 ${isThinkingEnabled ? 'text-indigo-400' : ''}`} />
                        <span className="text-[10px] font-bold uppercase tracking-wider hidden sm:inline">
                            {isThinkingEnabled ? 'Think ON' : 'Think OFF'}
                        </span>
                    </button>
                </div>

                <div className="flex items-center gap-4">
                    <div {...contextTooltip} className="flex items-center gap-2 pr-2 cursor-help group">
                        <div className="relative w-5 h-5">
                            <svg className="w-full h-full transform -rotate-90">
                                <circle
                                    cx="10" cy="10" r="8"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    fill="transparent"
                                    className="text-[--border-primary]"
                                />
                                <circle
                                    cx="10" cy="10" r="8"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    fill="transparent"
                                    strokeDasharray={50.26}
                                    strokeDashoffset={50.26 - (50.26 * contextStats.percent) / 100}
                                    className={`${contextStats.percent > 90 ? 'text-red-500' : contextStats.percent > 70 ? 'text-yellow-500' : 'text-blue-500'} transition-all duration-500`}
                                    strokeLinecap="round"
                                />
                            </svg>
                            {contextStats.verified && (
                                <div className="absolute -top-1 -right-1 bg-[--bg-primary] rounded-full p-0.5 shadow-sm">
                                    <Icon name="check" className="w-2 h-2 text-green-500" />
                                </div>
                            )}
                        </div>
                        <span className="text-[10px] font-mono text-[--text-muted] tabular-nums font-bold group-hover:text-[--text-primary] transition-colors">{contextStats.percent}%</span>
                    </div>
                    {projectId && (
                        <div className="flex items-center gap-2 mr-2">
                             <label className="text-[10px] font-bold uppercase tracking-widest text-[--text-muted] cursor-help" {...agentToolsTooltip}>
                                Agent Mode
                            </label>
                            <button
                                role="switch"
                                aria-checked={!!agentToolsEnabled}
                                aria-label="Toggle Agent Mode"
                                onClick={() => onSetSessionAgentToolsEnabled(!agentToolsEnabled)}
                                className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[--accent-chat] ${agentToolsEnabled ? 'bg-green-500' : 'bg-[--bg-tertiary]'}`}
                            >
                                <span
                                    className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm ring-0 transition-transform duration-200 ease-in-out ${agentToolsEnabled ? 'translate-x-4' : 'translate-x-0'}`}
                                />
                            </button>
                        </div>
                    )}
                    {isResponding ? (
                        <button
                            {...stopGenTooltip}
                            onClick={onStopGeneration}
                            className="p-2 rounded-xl bg-red-500 text-white hover:bg-red-600 shadow-lg shadow-red-500/20 transition-all flex items-center gap-2 px-4"
                        >
                            <StopIcon className="w-4 h-4" />
                            <span className="text-xs font-bold uppercase tracking-wider">Stop</span>
                        </button>
                    ) : (
                        <button
                            {...sendMsgTooltip}
                            onClick={handleSend}
                            disabled={!input.trim() && !attachedImage}
                            className={`p-2 rounded-xl transition-all flex items-center gap-2 px-4 ${(!input.trim() && !attachedImage) ? 'bg-[--bg-tertiary] text-[--text-muted] cursor-not-allowed' : 'bg-[--accent-chat] text-white hover:opacity-90 shadow-lg shadow-blue-500/20'}`}
                        >
                            <span className="text-xs font-bold uppercase tracking-wider">Send</span>
                            <SendIcon className="w-4 h-4" />
                        </button>
                    )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sidebar for Parameters (LM Studio Style) */}
      <aside
        aria-label="Chat Configuration Sidebar"
        className={`w-80 h-full bg-[--bg-sidebar]/80 backdrop-blur-md border-l border-[--border-primary] overflow-y-auto transition-all duration-300 transform ${isParamsOpen ? 'translate-x-0' : 'translate-x-full fixed right-0 opacity-0 pointer-events-none'}`}
      >
          <div className="p-6 space-y-8">
              <div className="flex items-center justify-between -mb-4">
                  <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-[--text-primary]">Configuration</h2>
                  <button
                      type="button"
                      onClick={() => setIsParamsOpen(false)}
                      className="p-1 rounded-md text-[--text-muted] hover:text-[--text-primary] hover:bg-[--bg-hover] transition-colors"
                      title="Close Configuration Sidebar"
                      aria-label="Close Configuration Sidebar"
                  >
                      <XIcon className="w-4 h-4" />
                  </button>
              </div>
              <div>
                  <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-[--text-muted] mb-4">Chat Context</h3>
                  <div className="space-y-4">
                      <div>
                          <label className="text-xs font-medium text-[--text-secondary] mb-2 block">System Prompt / Persona</label>
                          <div className="relative" ref={personaSelectorRef}>
                            <button
                                onClick={() => setIsPersonaSelectorOpen(prev => !prev)}
                                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[--bg-tertiary] border border-[--border-primary] text-sm hover:border-[--border-focus] transition-all"
                            >
                                <div className="flex items-center gap-2 truncate">
                                    <IdentityIcon className="w-4 h-4 text-[--accent-chat]" />
                                    <span className="truncate">{currentPersonaName}</span>
                                </div>
                                <ChevronDownIcon className={`w-4 h-4 text-[--text-muted] transition-transform ${isPersonaSelectorOpen ? 'rotate-180' : ''}`} />
                            </button>
                            {isPersonaSelectorOpen && (
                                <div className="absolute top-full left-0 right-0 mt-2 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden">
                                    <div className="max-h-60 overflow-y-auto">
                                        <button 
                                            onClick={() => {
                                                onSetSessionSystemPrompt(null);
                                                setIsPersonaSelectorOpen(false);
                                            }}
                                            className="w-full text-left px-4 py-2.5 text-sm hover:bg-[--bg-hover] transition-colors border-b border-[--border-primary]/5 last:border-0"
                                        >
                                            Default Assistant
                                        </button>
                                        {systemPrompts.map(prompt => (
                                            <button 
                                                key={prompt.id}
                                                onClick={() => {
                                                    onSetSessionSystemPrompt(prompt.id);
                                                    setIsPersonaSelectorOpen(false);
                                                }}
                                                className="w-full text-left px-4 py-2.5 text-sm hover:bg-[--bg-hover] transition-colors border-b border-[--border-primary]/5 last:border-0"
                                            >
                                                {prompt.title}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                          </div>
                      </div>
                      <div className="p-3 bg-[--bg-tertiary]/50 border border-[--border-primary] rounded-lg">
                          <p className="text-[11px] leading-relaxed text-[--text-muted] italic">
                              "{currentPersonaContent.length > 150 ? currentPersonaContent.substring(0, 150) + '...' : currentPersonaContent}"
                          </p>
                      </div>
                  </div>
              </div>

              <div className="h-px bg-[--border-primary]" />

              <div>
                  <div className="flex justify-between items-center mb-4">
                      <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-[--text-muted]">Parameters</h3>
                      <button onClick={handleResetParams} className="text-[10px] font-bold text-[--accent-chat] uppercase tracking-wider hover:opacity-80">Reset</button>
                  </div>
                  <div className="space-y-6">
                      <div className="space-y-3">
                          <div className="flex justify-between text-xs">
                              <span className="text-[--text-secondary] font-medium">Temperature</span>
                              <span className="font-mono text-[--accent-chat]">{session.generationConfig?.temperature?.toFixed(2) ?? '0.80'}</span>
                          </div>
                          <input
                              type="range"
                              min="0" max="2" step="0.01"
                              value={session.generationConfig?.temperature ?? 0.8}
                              onChange={e => handleParamChange('temperature', e.target.value)}
                              className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
                          />
                          <p className="text-[10px] text-[--text-muted]">Higher values make output more random, lower more deterministic.</p>
                      </div>

                      <div className="space-y-3">
                          <div className="flex justify-between text-xs">
                              <span className="text-[--text-secondary] font-medium">Top P (Nucleus)</span>
                              <span className="font-mono text-[--accent-chat]">{session.generationConfig?.topP?.toFixed(2) ?? '0.90'}</span>
                          </div>
                          <input
                              type="range"
                              min="0" max="1" step="0.01"
                              value={session.generationConfig?.topP ?? 0.9}
                              onChange={e => handleParamChange('topP', e.target.value)}
                              className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
                          />
                      </div>

                      <div className="space-y-3">
                          <div className="flex justify-between text-xs">
                              <span className="text-[--text-secondary] font-medium">Top K</span>
                              <span className="font-mono text-[--accent-chat]">{session.generationConfig?.topK ?? '40'}</span>
                          </div>
                          <input
                              type="range"
                              min="1" max="100" step="1"
                              value={session.generationConfig?.topK ?? 40}
                              onChange={e => handleParamChange('topK', e.target.value)}
                              className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
                          />
                      </div>

                      <div className="space-y-3 pt-4 border-t border-[--border-primary]/40">
                          <div className="flex justify-between items-center text-xs">
                              <span className="text-[--text-secondary] font-medium">Max Context / Output Tokens</span>
                              <span className="font-mono text-[--accent-chat] text-[11px]">
                                  {session.generationConfig?.maxTokens
                                      ? `${session.generationConfig.maxTokens.toLocaleString()} tokens`
                                      : (currentModel?.details?.context_length
                                          ? `${currentModel.details.context_length.toLocaleString()} (Model Max)`
                                          : 'Default')}
                              </span>
                          </div>
                          <div className="flex items-center gap-2">
                              <input
                                  type="number"
                                  min="512"
                                  max={Math.max(1048576, currentModel?.details?.context_length || 262144)}
                                  step="1024"
                                  value={session.generationConfig?.maxTokens ?? session.generationConfig?.maxContext ?? currentModel?.details?.context_length ?? ''}
                                  onChange={e => {
                                      handleParamsChange({ maxTokens: e.target.value, maxContext: e.target.value });
                                  }}
                                  placeholder={currentModel?.details?.context_length ? String(currentModel.details.context_length) : 'e.g. 262144'}
                                  className="w-full bg-[--bg-tertiary] text-[--text-primary] text-xs font-mono px-3 py-1.5 rounded-lg border border-[--border-primary] focus:outline-none focus:border-[--accent-chat]"
                              />
                              <button
                                  type="button"
                                  onClick={() => {
                                      const max = currentModel?.details?.context_length || 262144;
                                      handleParamsChange({ maxTokens: max, maxContext: max });
                                  }}
                                  className="px-2.5 py-1.5 text-[10px] font-bold bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] hover:text-[--text-primary] rounded-lg border border-[--border-primary] transition-colors whitespace-nowrap"
                                  title="Set to model maximum context length"
                              >
                                  MAX
                              </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                              {[8192, 16384, 32768, 65536, 131072, 262144].map(preset => {
                                  const isCurrent = (session.generationConfig?.maxTokens === preset);
                                  const label = preset >= 1048576 ? `${preset / 1048576}M` : `${preset / 1024}k`;
                                  return (
                                      <button
                                          key={preset}
                                          type="button"
                                          onClick={() => {
                                              handleParamsChange({ maxTokens: preset, maxContext: preset });
                                          }}
                                          className={`px-2 py-1 text-[10px] font-mono rounded-md border transition-colors ${
                                              isCurrent
                                                  ? 'bg-[--accent-chat] text-white border-[--accent-chat]'
                                                  : 'bg-[--bg-tertiary]/70 text-[--text-muted] border-[--border-primary] hover:text-[--text-primary] hover:bg-[--bg-hover]'
                                          }`}
                                      >
                                          {label}
                                      </button>
                                  );
                              })}
                          </div>
                          <p className="text-[10px] text-[--text-muted]">
                              Sets the maximum response and context tokens. Increase to 262k+ to prevent models with large context windows from being cut off at 64k.
                          </p>
                      </div>

                      {onSaveModelDefaultConfig && (
                          <div className="pt-2">
                              <button
                                  type="button"
                                  onClick={() => {
                                      if (session.generationConfig) {
                                          onSaveModelDefaultConfig(session.modelId, session.generationConfig);
                                          setIsSavedDefault(true);
                                          setTimeout(() => setIsSavedDefault(false), 2000);
                                      }
                                  }}
                                  className="w-full py-2 px-3 text-xs font-medium rounded-lg border border-[--border-primary] bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] hover:text-[--text-primary] transition-colors flex items-center justify-center gap-1.5"
                              >
                                  {isSavedDefault ? (
                                      <>
                                          <CheckIcon className="w-4 h-4 text-green-500" />
                                          <span className="text-green-500 font-semibold">Saved for {session.modelId}</span>
                                      </>
                                  ) : (
                                      <span>Save as Default for this Model</span>
                                  )}
                              </button>
                          </div>
                      )}

                      <div className="space-y-3 pt-4 border-t border-[--border-primary]/40">
                          <div className="flex items-center justify-between">
                              <div>
                                  <span className="text-xs text-[--text-secondary] font-medium block">Model Reasoning / Thinking</span>
                                  <span className="text-[10px] text-[--text-muted] block">Enable internal thinking for reasoning models</span>
                              </div>
                              <button
                                  role="switch"
                                  aria-checked={session.generationConfig?.enableThinking !== false}
                                  aria-label="Toggle Model Thinking"
                                  onClick={() => {
                                      const currentEnable = session.generationConfig?.enableThinking !== false;
                                      onSetSessionGenerationConfig({
                                          ...session.generationConfig,
                                          enableThinking: !currentEnable,
                                      });
                                  }}
                                  className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${session.generationConfig?.enableThinking !== false ? 'bg-[--accent-chat]' : 'bg-[--bg-tertiary]'}`}
                              >
                                  <span
                                      className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm ring-0 transition-transform duration-200 ease-in-out ${session.generationConfig?.enableThinking !== false ? 'translate-x-4' : 'translate-x-0'}`}
                                  />
                              </button>
                          </div>
                      </div>
                  </div>
              </div>
          </div>
      </aside>
    </div>
  );
}
