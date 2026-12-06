import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import type { Components } from 'react-markdown';
import type { ChatMessageContentPart, ChatSession, CodeProject, GenerationConfig, LiveStreamMetrics, LLMProviderConfig, Model, PredefinedPrompt, SystemPrompt, SystemStats, Theme } from '../types';
import SendIcon from './icons/SendIcon';
import CodeIcon from './icons/CodeIcon';
import ChevronDownIcon from './icons/ChevronDownIcon';
import StopIcon from './icons/StopIcon';
import PaperclipIcon from './icons/PaperclipIcon';
import XIcon from './icons/XIcon';
import BookmarkIcon from './icons/BookmarkIcon';
import BrainCircuitIcon from './icons/BrainCircuitIcon';
import SlidersIcon from './icons/SlidersIcon';
import ProviderIcon from './ProviderIcon';
import { useTooltipTrigger } from '../hooks/useTooltipTrigger';
import { useClickOutside } from '../hooks/useClickOutside';
import { countTokens } from '../services/tokenizerService';
import { analyzeSessionContext } from '../utils/contextAnalytics';
import {
  THINKING_EFFORT_OPTIONS,
  buildThinkingEffortUpdate,
  formatCompactTokenCount,
  getThinkingEffortOption,
  resolveEffectiveThinkingEffort,
} from '../utils/generationPresets';
import Icon from './Icon';
import { CodeBlock } from './chat/CodeBlock';
import { ChatTranscript } from './chat/ChatTranscript';
import { ChatConfigSidebar } from './chat/ChatConfigSidebar';
import { ContextInspectorContent } from './chat/ContextInspectorContent';

const PredefinedPromptButton: React.FC<{ prompt: PredefinedPrompt; onSelect: (content: string) => void }> = ({ prompt, onSelect }) => {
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
  savedModelDefaultConfig?: GenerationConfig;
  onSetSessionSystemPrompt: (systemPromptId: string | null) => void;
  onSetSessionSystemPromptContent?: (content: string) => void;
  onCreateSystemPrompt?: (title: string, content: string) => void;
  onSetSessionGenerationConfig: (generationConfig: GenerationConfig) => void;
  onSetSessionAgentToolsEnabled: (enabled: boolean) => void;
  onRunCodeSnippet: (language: string, code: string) => void;
  onRegisterInputFocusHandler?: (handler: (() => void) | null) => void;
  onSaveModelDefaultConfig?: (modelId: string, generationConfig: GenerationConfig) => void;
  systemStats?: SystemStats | null;
  liveStreamMetrics?: LiveStreamMetrics | null;
  isCompacting?: boolean;
  onPruneToolOutputs?: () => void;
  onCompactChat?: () => void;
  onStartFreshWithSummary?: () => void;
}

export default function ChatView({
  session,
  provider,
  onSendMessage,
  isResponding,
  streamingDraft,
  retrievalStatus,
  onStopGeneration,
  onRenameSession,
  theme,
  projects,
  predefinedInput,
  onPrefillConsumed,
  models,
  onSelectModel,
  predefinedPrompts,
  systemPrompts,
  savedModelDefaultConfig,
  onSetSessionSystemPrompt,
  onSetSessionSystemPromptContent,
  onCreateSystemPrompt,
  onSetSessionGenerationConfig,
  onSetSessionAgentToolsEnabled,
  onRunCodeSnippet,
  onRegisterInputFocusHandler,
  onSaveModelDefaultConfig,
  systemStats,
  liveStreamMetrics,
  isCompacting,
  onPruneToolOutputs,
  onCompactChat,
  onStartFreshWithSummary,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState(session.name);
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false);
  const [isParamsOpen, setIsParamsOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('local_llm_config_pane_open') === 'true';
    } catch {
      return false;
    }
  });
  const [isPromptsOpen, setIsPromptsOpen] = useState(false);
  const [isThinkingPickerOpen, setIsThinkingPickerOpen] = useState(false);
  const [isContextPopoverOpen, setIsContextPopoverOpen] = useState(false);
  const [requestedSidebarTab, setRequestedSidebarTab] = useState<{ tab: 'params' | 'context'; nonce: number } | null>(null);
  const [scrollToMessageRequest, setScrollToMessageRequest] = useState<{ domId: string; nonce: number } | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [preciseInputTokens, setPreciseInputTokens] = useState<number>(0);
  const [isTokenCountVerified, setIsTokenCountVerified] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const modelSelectorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptsPopoverRef = useRef<HTMLDivElement>(null);
  const promptsButtonRef = useRef<HTMLButtonElement>(null);
  const thinkingPickerRef = useRef<HTMLDivElement>(null);
  const thinkingButtonRef = useRef<HTMLButtonElement>(null);
  const contextPopoverRef = useRef<HTMLDivElement>(null);
  const contextButtonRef = useRef<HTMLButtonElement>(null);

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

  const contextBreakdown = useMemo(
    () =>
      analyzeSessionContext({
        session,
        currentModel,
        provider,
        systemPrompts,
        draftInput: input,
        preciseInputTokens,
        hasAttachedImage: Boolean(attachedImage),
        hasProjectTools: Boolean(projectId && agentToolsEnabled),
      }),
    [session, currentModel, provider, systemPrompts, input, preciseInputTokens, attachedImage, projectId, agentToolsEnabled],
  );

  const contextStats = {
    used: contextBreakdown.usedTokens,
    max: contextBreakdown.maxContext,
    percent: contextBreakdown.usedPercent,
    verified: isTokenCountVerified,
  };

  const currentProject = useMemo(() => projects.find(p => p.id === projectId), [projects, projectId]);
  const effectiveThinkingEffort = resolveEffectiveThinkingEffort(session.generationConfig);
  const activeEffortOption = getThinkingEffortOption(effectiveThinkingEffort);
  const isThinkingEnabled = effectiveThinkingEffort !== 'off';

  const handleScrollToMessage = useCallback((domId: string) => {
    setScrollToMessageRequest({ domId, nonce: Date.now() });
    setIsContextPopoverOpen(false);
  }, []);

  const handleOpenContextSidebar = useCallback(() => {
    setIsContextPopoverOpen(false);
    setIsParamsOpen(true);
    setRequestedSidebarTab({ tab: 'context', nonce: Date.now() });
  }, []);

  const contextTooltip = useTooltipTrigger(`Context Usage: ${contextStats.used.toLocaleString()} / ${contextStats.max.toLocaleString()} tokens (${contextStats.percent}%) — Click to inspect`);
  const visionTooltip = useTooltipTrigger('This model supports image analysis (Vision)');
  const toolsTooltip = useTooltipTrigger('This model supports native tool use (Function Calling)');
  const titleTooltip = useTooltipTrigger('Click to rename');
  const modelTooltip = useTooltipTrigger('Start new chat with a different model');
  const projectContextTooltip = useTooltipTrigger(`This chat has context of the project: ${currentProject?.name}.`);
  const agentToolsTooltip = useTooltipTrigger('Enable Project Agent: Allows the AI to read/write files and run commands in your project to answer questions and perform tasks.');
  const removeImgTooltip = useTooltipTrigger('Remove image');
  const attachImgTooltip = useTooltipTrigger('Attach image');
  const predefinedPromptsTooltip = useTooltipTrigger('Use a predefined prompt');
  const stopGenTooltip = useTooltipTrigger('Stop generating');
  const sendMsgTooltip = useTooltipTrigger('Send message');
  const thinkingTooltip = useTooltipTrigger(
    `Thinking Effort: ${activeEffortOption.label} — ${activeEffortOption.description} (Click to change)`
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

  useEffect(() => {
    try {
      localStorage.setItem('local_llm_config_pane_open', String(isParamsOpen));
    } catch {
      // ignore storage errors
    }
  }, [isParamsOpen]);

  useEffect(() => {
    setInput('');
    setAttachedImage(null);
    setIsEditingTitle(false);
    setIsModelSelectorOpen(false);
    setIsPromptsOpen(false);
    setIsThinkingPickerOpen(false);
    setIsContextPopoverOpen(false);
    setScrollToMessageRequest(null);
  }, [session.id]);

  useEffect(() => {
    if (isEditingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [isEditingTitle]);

  useClickOutside(modelSelectorRef, () => setIsModelSelectorOpen(false), isModelSelectorOpen);
  useClickOutside([promptsPopoverRef, promptsButtonRef], () => setIsPromptsOpen(false), isPromptsOpen);
  useClickOutside([thinkingPickerRef, thinkingButtonRef], () => setIsThinkingPickerOpen(false), isThinkingPickerOpen);
  useClickOutside([contextPopoverRef, contextButtonRef], () => setIsContextPopoverOpen(false), isContextPopoverOpen);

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
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  }, [input]);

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
    }, 300);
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
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDraggingOver(false);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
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
    },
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
          scrollToMessageRequest={scrollToMessageRequest}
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
                placeholder={isResponding ? 'AI is thinking...' : 'Ask anything... (Shift+Enter for newline)'}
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

                  <div className="relative ml-1">
                    <button
                      ref={thinkingButtonRef}
                      type="button"
                      {...thinkingTooltip}
                      onClick={() => setIsThinkingPickerOpen(prev => !prev)}
                      className={`p-1.5 px-2.5 rounded-lg transition-all flex items-center gap-1.5 ${
                        isThinkingEnabled
                          ? effectiveThinkingEffort === 'high' || effectiveThinkingEffort === 'max'
                            ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/45 shadow-sm'
                            : 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 shadow-sm'
                          : 'text-[--text-muted] opacity-65 hover:bg-[--bg-hover] hover:text-[--text-primary]'
                      }`}
                    >
                      <BrainCircuitIcon className={`w-4 h-4 ${isThinkingEnabled ? 'text-indigo-400' : ''}`} />
                      <span className="text-[10px] font-bold uppercase tracking-wider hidden sm:inline">
                        Think: {activeEffortOption.shortLabel}
                      </span>
                      <ChevronDownIcon className={`w-3 h-3 opacity-70 transition-transform ${isThinkingPickerOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {isThinkingPickerOpen && (
                      <div
                        ref={thinkingPickerRef}
                        className="absolute bottom-full left-0 mb-2 w-64 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-bottom-2"
                      >
                        <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[--text-muted] bg-[--bg-sidebar] border-b border-[--border-primary] flex items-center justify-between">
                          <span>Thinking Effort</span>
                          <span className="font-mono text-indigo-400">{activeEffortOption.label}</span>
                        </div>
                        <div className="p-1.5 space-y-0.5">
                          {THINKING_EFFORT_OPTIONS.map(option => {
                            const isSelected = effectiveThinkingEffort === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => {
                                  const nextConfig: GenerationConfig = {
                                    ...session.generationConfig,
                                    ...buildThinkingEffortUpdate(option.id),
                                  };
                                  if (option.id === 'auto') {
                                    delete nextConfig.thinkingBudget;
                                  }
                                  onSetSessionGenerationConfig(nextConfig);
                                  setIsThinkingPickerOpen(false);
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors flex items-start justify-between gap-2 ${
                                  isSelected
                                    ? 'bg-indigo-500/15 text-[--text-primary] border border-indigo-500/35'
                                    : 'text-[--text-secondary] hover:bg-[--bg-hover] border border-transparent'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold flex items-center gap-1.5">
                                    <span>{option.label}</span>
                                    {option.defaultBudget !== undefined && option.defaultBudget > 0 && (
                                      <span className="text-[9px] font-mono text-[--text-muted]">
                                        ~{formatCompactTokenCount(option.defaultBudget)}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-[--text-muted] leading-snug">
                                    {option.description}
                                  </div>
                                </div>
                                {isSelected && (
                                  <span className="w-2 h-2 rounded-full bg-indigo-400 mt-1.5 flex-shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {isResponding && liveStreamMetrics && (
                    <div
                      className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-[10px] font-mono text-[--text-secondary]"
                      title="Live streaming generation metrics"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
                      {liveStreamMetrics.isThinking && (
                        <span className="text-indigo-400 font-semibold">Thinking</span>
                      )}
                      <span>~{liveStreamMetrics.generatedTokens} tok</span>
                      {liveStreamMetrics.tokensPerSec > 0 && (
                        <span className="text-yellow-400 font-bold">
                          {liveStreamMetrics.tokensPerSec.toFixed(1)} t/s
                        </span>
                      )}
                    </div>
                  )}

                  <div className="relative">
                    <button
                      ref={contextButtonRef}
                      type="button"
                      {...contextTooltip}
                      onClick={() => setIsContextPopoverOpen(prev => !prev)}
                      aria-expanded={isContextPopoverOpen}
                      aria-label="Inspect context window and token usage"
                      className={`flex items-center gap-2 px-2 py-1 rounded-lg transition-colors group ${
                        isContextPopoverOpen
                          ? 'bg-[--bg-hover] text-[--text-primary]'
                          : 'hover:bg-[--bg-hover]/70'
                      }`}
                    >
                      <div className="relative w-5 h-5">
                        <svg className="w-full h-full transform -rotate-90">
                          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" fill="transparent" className="text-[--border-primary]" />
                          <circle
                            cx="10" cy="10" r="8"
                            stroke="currentColor" strokeWidth="2" fill="transparent"
                            strokeDasharray={50.26}
                            strokeDashoffset={50.26 - (50.26 * contextStats.percent) / 100}
                            className={`${contextStats.percent >= 90 ? 'text-red-500' : contextStats.percent >= 70 ? 'text-yellow-500' : 'text-blue-500'} transition-all duration-500`}
                            strokeLinecap="round"
                          />
                        </svg>
                        {contextStats.verified && (
                          <div className="absolute -top-1 -right-1 bg-[--bg-primary] rounded-full p-0.5 shadow-sm">
                            <Icon name="check" className="w-2 h-2 text-green-500" />
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-[--text-muted] tabular-nums font-bold group-hover:text-[--text-primary] transition-colors">
                        {contextStats.percent}%
                      </span>
                    </button>

                    {isContextPopoverOpen && (
                      <div
                        ref={contextPopoverRef}
                        className="absolute bottom-full right-0 mb-2 w-80 sm:w-96 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-bottom-2"
                      >
                        <div className="px-3.5 py-2.5 bg-[--bg-sidebar] border-b border-[--border-primary] flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[--text-primary]">
                            Context &amp; Token Inspector
                          </span>
                          <button
                            type="button"
                            onClick={() => setIsContextPopoverOpen(false)}
                            className="p-0.5 rounded text-[--text-muted] hover:text-[--text-primary]"
                            aria-label="Close context inspector"
                          >
                            <XIcon className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="p-3.5 max-h-[70vh] overflow-y-auto custom-scrollbar">
                          <ContextInspectorContent
                            breakdown={contextBreakdown}
                            mode="popover"
                            isResponding={isResponding}
                            liveStreamMetrics={liveStreamMetrics}
                            isCompacting={isCompacting}
                            onScrollToMessage={handleScrollToMessage}
                            onPruneToolOutputs={onPruneToolOutputs}
                            onCompactChat={onCompactChat}
                            onStartFreshWithSummary={onStartFreshWithSummary}
                            onOpenFullSidebar={handleOpenContextSidebar}
                          />
                        </div>
                      </div>
                    )}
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

      <ChatConfigSidebar
        isOpen={isParamsOpen}
        onClose={() => setIsParamsOpen(false)}
        session={session}
        provider={provider}
        currentModel={currentModel}
        systemPrompts={systemPrompts}
        savedModelDefaultConfig={savedModelDefaultConfig}
        contextBreakdown={contextBreakdown}
        systemStats={systemStats}
        isResponding={isResponding}
        liveStreamMetrics={liveStreamMetrics}
        isCompacting={isCompacting}
        requestedTab={requestedSidebarTab}
        onSetSessionSystemPrompt={onSetSessionSystemPrompt}
        onSetSessionSystemPromptContent={onSetSessionSystemPromptContent}
        onCreateSystemPrompt={onCreateSystemPrompt}
        onSetSessionGenerationConfig={onSetSessionGenerationConfig}
        onSaveModelDefaultConfig={onSaveModelDefaultConfig}
        onScrollToMessage={handleScrollToMessage}
        onPruneToolOutputs={onPruneToolOutputs}
        onCompactChat={onCompactChat}
        onStartFreshWithSummary={onStartFreshWithSummary}
      />
    </div>
  );
}
