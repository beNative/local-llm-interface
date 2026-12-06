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
  exportSessionToHtml,
  exportSessionToJson,
  exportSessionToMarkdown,
  sanitizeExportFilename,
  triggerFileDownload,
} from '../utils/chatExport';
import {
  type AttachedFileItem,
  type AttachedImageItem,
  buildMessagePayloadWithAttachments,
  extractBasicPdfText,
  getFileExtension,
  inferFileLanguage,
  isImageFile,
  isSupportedDocumentFile,
} from '../utils/attachmentUtils';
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
  onSwitchSessionModel?: (modelId: string) => void;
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
  onEditMessage?: (sessionMessageIndex: number, newText: string) => void;
  onRegenerateMessage?: (sessionMessageIndex: number, overrideModelId?: string) => void;
  onContinueMessage?: (sessionMessageIndex: number) => void;
  onForkFromMessage?: (sessionMessageIndex: number) => void;
  onDeleteMessage?: (sessionMessageIndex: number) => void;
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
  onSwitchSessionModel,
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
  onEditMessage,
  onRegenerateMessage,
  onContinueMessage,
  onForkFromMessage,
  onDeleteMessage,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [attachedImages, setAttachedImages] = useState<AttachedImageItem[]>([]);
  const [attachedFiles, setAttachedFiles] = useState<AttachedFileItem[]>([]);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState(session.name);
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false);
  const [modelSwitchMode, setModelSwitchMode] = useState<'switch' | 'new'>('switch');
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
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
  const exportMenuRef = useRef<HTMLDivElement>(null);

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

  const draftTextWithFiles = useMemo(() => {
    if (attachedFiles.length === 0) return input;
    return [input, ...attachedFiles.map(f => f.content)].filter(Boolean).join('\n\n');
  }, [input, attachedFiles]);

  const contextBreakdown = useMemo(
    () =>
      analyzeSessionContext({
        session,
        currentModel,
        provider,
        systemPrompts,
        draftInput: draftTextWithFiles,
        preciseInputTokens: attachedFiles.length === 0 ? preciseInputTokens : 0,
        hasAttachedImage: attachedImages.length > 0,
        hasProjectTools: Boolean(projectId && agentToolsEnabled),
      }),
    [session, currentModel, provider, systemPrompts, draftTextWithFiles, preciseInputTokens, attachedFiles.length, attachedImages.length, projectId, agentToolsEnabled],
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
  const modelTooltip = useTooltipTrigger('Switch model in this chat or start a new chat');
  const projectContextTooltip = useTooltipTrigger(`This chat has context of the project: ${currentProject?.name}.`);
  const agentToolsTooltip = useTooltipTrigger('Enable Project Agent: Allows the AI to read/write files and run commands in your project to answer questions and perform tasks.');
  const removeImgTooltip = useTooltipTrigger('Remove attachment');
  const attachImgTooltip = useTooltipTrigger('Attach images or document/code files');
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
    setAttachedImages([]);
    setAttachedFiles([]);
    setIsEditingTitle(false);
    setIsModelSelectorOpen(false);
    setIsExportMenuOpen(false);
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
  useClickOutside(exportMenuRef, () => setIsExportMenuOpen(false), isExportMenuOpen);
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

  const hasAttachments = attachedImages.length > 0 || attachedFiles.length > 0;

  const handleSend = () => {
    if ((!input.trim() && !hasAttachments) || isResponding) return;

    const payload = buildMessagePayloadWithAttachments(input, attachedImages, attachedFiles);
    if (typeof payload === 'string' && !payload.trim()) return;
    onSendMessage(payload);

    setInput('');
    setAttachedImages([]);
    setAttachedFiles([]);
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFilesSelected = (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    for (const file of files) {
      if (isImageFile(file)) {
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = reader.result as string;
          if (!dataUrl) return;
          setAttachedImages(prev => [
            ...prev,
            { id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, name: file.name, dataUrl },
          ]);
        };
        reader.readAsDataURL(file);
      } else if (isSupportedDocumentFile(file)) {
        const ext = getFileExtension(file.name);
        const reader = new FileReader();
        reader.onloadend = () => {
          let content = '';
          if (ext === 'pdf' && reader.result instanceof ArrayBuffer) {
            content = extractBasicPdfText(reader.result);
          } else if (typeof reader.result === 'string') {
            content = reader.result;
          }
          if (!content.trim()) return;
          setAttachedFiles(prev => [
            ...prev,
            {
              id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              name: file.name,
              size: file.size,
              content,
              language: inferFileLanguage(file.name),
            },
          ]);
        };
        if (ext === 'pdf') {
          reader.readAsArrayBuffer(file);
        } else {
          reader.readAsText(file);
        }
      }
    }
  };

  const handleExportSession = (format: 'md' | 'json' | 'html') => {
    setIsExportMenuOpen(false);
    if (format === 'md') {
      triggerFileDownload(
        sanitizeExportFilename(session.name, 'md'),
        exportSessionToMarkdown(session),
        'text/markdown;charset=utf-8',
      );
    } else if (format === 'json') {
      triggerFileDownload(
        sanitizeExportFilename(session.name, 'json'),
        exportSessionToJson(session),
        'application/json;charset=utf-8',
      );
    } else {
      triggerFileDownload(
        sanitizeExportFilename(session.name, 'html'),
        exportSessionToHtml(session),
        'text/html;charset=utf-8',
      );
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
    const pastedFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          pastedFiles.push(file);
        }
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      handleFilesSelected(pastedFiles);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      handleFilesSelected(files);
    }
  };

  const markdownComponents = useMemo<Components>(() => ({
    code({ inline, className, children, ...props }: any) {
      const match = /language-([\w+-]+)/.exec(className || '');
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
                <div className="absolute top-full left-0 mt-2 w-80 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden">
                  <div className="p-2.5 bg-[--bg-sidebar] border-b border-[--border-primary] space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[--text-muted]">
                      Change Model
                    </div>
                    {onSwitchSessionModel && (
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[--bg-tertiary] border border-[--border-primary] text-[11px]">
                        <button
                          type="button"
                          onClick={() => setModelSwitchMode('switch')}
                          className={`py-1 px-2 rounded-md font-semibold transition-colors ${
                            modelSwitchMode === 'switch'
                              ? 'bg-[--accent-chat] text-white'
                              : 'text-[--text-muted] hover:text-[--text-primary]'
                          }`}
                        >
                          Switch in chat
                        </button>
                        <button
                          type="button"
                          onClick={() => setModelSwitchMode('new')}
                          className={`py-1 px-2 rounded-md font-semibold transition-colors ${
                            modelSwitchMode === 'new'
                              ? 'bg-[--accent-chat] text-white'
                              : 'text-[--text-muted] hover:text-[--text-primary]'
                          }`}
                        >
                          Start new chat
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    {models.map(model => {
                      const isCurrent = model.id === session.modelId;
                      return (
                        <button
                          key={model.id}
                          onClick={() => {
                            if (modelSwitchMode === 'switch' && onSwitchSessionModel) {
                              onSwitchSessionModel(model.id);
                            } else {
                              onSelectModel(model.id);
                            }
                            setIsModelSelectorOpen(false);
                          }}
                          className={`w-full text-left px-4 py-2.5 text-sm hover:bg-[--bg-hover] transition-colors border-b border-[--border-primary]/5 last:border-0 ${
                            isCurrent ? 'bg-[--accent-chat]/10' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`font-medium truncate ${isCurrent ? 'text-[--accent-chat]' : 'text-[--text-primary]'}`}>
                              {model.id}
                            </span>
                            {isCurrent && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[--accent-chat]/15 text-[--accent-chat]">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[--text-muted] truncate">{model.owned_by || provider?.name || ''}</div>
                        </button>
                      );
                    })}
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
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setIsExportMenuOpen(prev => !prev)}
                className={`p-2 rounded-lg transition-colors ${isExportMenuOpen ? 'bg-[--bg-hover] text-[--text-primary]' : 'text-[--text-muted] hover:bg-[--bg-hover] hover:text-[--text-primary]'}`}
                title="Export conversation (Markdown, JSON, HTML)"
                aria-label="Export conversation"
              >
                <Icon name="fileText" className="w-4 h-4" />
              </button>
              {isExportMenuOpen && (
                <div className="absolute top-full right-0 mt-2 w-44 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden">
                  <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[--text-muted] bg-[--bg-sidebar] border-b border-[--border-primary]">
                    Export Chat
                  </div>
                  <div className="p-1">
                    <button
                      type="button"
                      onClick={() => handleExportSession('md')}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[--text-secondary] hover:bg-[--bg-hover] hover:text-[--text-primary]"
                    >
                      Markdown (.md)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportSession('json')}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[--text-secondary] hover:bg-[--bg-hover] hover:text-[--text-primary]"
                    >
                      JSON (.json)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportSession('html')}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[--text-secondary] hover:bg-[--bg-hover] hover:text-[--text-primary]"
                    >
                      Standalone HTML (.html)
                    </button>
                  </div>
                </div>
              )}
            </div>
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
          models={models}
          currentModelId={session.modelId}
          onRunCodeSnippet={onRunCodeSnippet}
          onEditMessage={onEditMessage}
          onRegenerateMessage={onRegenerateMessage}
          onContinueMessage={onContinueMessage}
          onForkFromMessage={onForkFromMessage}
          onDeleteMessage={onDeleteMessage}
          scrollToMessageRequest={scrollToMessageRequest}
        />

        <div className="p-4 bg-[--bg-primary]">
          {isDraggingOver && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-[--bg-backdrop] backdrop-blur-sm">
              <div className="flex flex-col items-center p-8 border-4 border-dashed border-[--accent-chat] rounded-3xl bg-[--bg-primary] shadow-2xl">
                <PaperclipIcon className="w-16 h-16 text-[--accent-chat] mb-4 animate-bounce" />
                <p className="text-xl font-bold text-[--text-primary]">Drop Images or Files Here</p>
                <p className="text-[--text-muted]">Images, PDFs, Markdown, CSV, JSON &amp; source code</p>
              </div>
            </div>
          )}

          <div className="max-w-4xl mx-auto relative">
            {hasAttachments && (
              <div className="mb-2.5 p-2.5 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-lg flex flex-wrap items-center gap-2.5 animate-in fade-in slide-in-from-bottom-2">
                {attachedImages.map(img => (
                  <div
                    key={img.id}
                    className="relative w-16 h-16 rounded-lg overflow-hidden border border-[--border-secondary] flex-shrink-0 group"
                    title={img.name}
                  >
                    <img src={img.dataUrl} className="w-full h-full object-cover" alt={img.name} />
                    <button
                      type="button"
                      {...removeImgTooltip}
                      onClick={() => setAttachedImages(prev => prev.filter(item => item.id !== img.id))}
                      className="absolute top-1 right-1 p-0.5 bg-red-500 text-white rounded-full shadow-lg hover:bg-red-600 transition-colors"
                    >
                      <XIcon className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {attachedFiles.map(file => (
                  <div
                    key={file.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[--bg-tertiary] border border-[--border-primary] text-xs max-w-[220px]"
                    title={`${file.name} (${Math.ceil(file.content.length / 3.5)} est. tokens)`}
                  >
                    <Icon name="fileText" className="w-3.5 h-3.5 text-[--accent-chat] flex-shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[--text-primary] text-[11px]">{file.name}</div>
                      <div className="text-[9px] font-mono text-[--text-muted]">
                        ~{Math.ceil(file.content.length / 3.5).toLocaleString()} tok
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachedFiles(prev => prev.filter(item => item.id !== file.id))}
                      className="p-0.5 rounded text-[--text-muted] hover:text-red-400 transition-colors"
                      aria-label={`Remove ${file.name}`}
                    >
                      <XIcon className="w-3 h-3" />
                    </button>
                  </div>
                ))}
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
                      multiple
                      ref={fileInputRef}
                      onChange={(e) => {
                        handleFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                      accept="image/*,.txt,.md,.markdown,.json,.csv,.tsv,.xml,.yaml,.yml,.toml,.html,.htm,.css,.scss,.js,.jsx,.mjs,.cjs,.ts,.tsx,.py,.java,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.sql,.sh,.bash,.ps1,.pas,.dpr,.log,.pdf"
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
                      disabled={!input.trim() && !hasAttachments}
                      className={`p-2 rounded-xl transition-all flex items-center gap-2 px-4 ${(!input.trim() && !hasAttachments) ? 'bg-[--bg-tertiary] text-[--text-muted] cursor-not-allowed' : 'bg-[--accent-chat] text-white hover:opacity-90 shadow-lg shadow-blue-500/20'}`}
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
