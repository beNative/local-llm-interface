import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatSession, GenerationConfig, LiveStreamMetrics, LLMProviderConfig, Model, SystemPrompt, SystemStats } from '../../types';
import { DEFAULT_SYSTEM_PROMPT } from '../../constants';
import { useClickOutside } from '../../hooks/useClickOutside';
import { resolveProviderEngine } from '../../utils/providerEngine';
import { estimateVramContextFit, type ContextBreakdown } from '../../utils/contextAnalytics';
import {
  SAMPLING_PRESETS,
  THINKING_BUDGET_PRESETS,
  THINKING_EFFORT_OPTIONS,
  buildThinkingEffortUpdate,
  detectModelCapabilities,
  formatCompactTokenCount,
  getBaselineGenerationConfig,
  getMatchingPresetId,
  getModifiedGenerationFields,
  getThinkingEffortOption,
  resolveEffectiveThinkingEffort,
} from '../../utils/generationPresets';
import ProviderIcon from '../ProviderIcon';
import CheckIcon from '../icons/CheckIcon';
import ChevronDownIcon from '../icons/ChevronDownIcon';
import IdentityIcon from '../icons/IdentityIcon';
import XIcon from '../icons/XIcon';
import Icon from '../Icon';
import { ContextInspectorContent } from './ContextInspectorContent';

const PANE_MIN_WIDTH = 280;
const PANE_MAX_WIDTH = 520;
const PANE_DEFAULT_WIDTH = 336;
const PANE_WIDTH_STORAGE_KEY = 'local_llm_config_pane_width';

const clampPaneWidth = (width: number) =>
  Math.min(PANE_MAX_WIDTH, Math.max(PANE_MIN_WIDTH, Math.round(width)));

export interface ChatConfigSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  session: ChatSession;
  provider: LLMProviderConfig | null;
  currentModel: Model | undefined;
  systemPrompts: SystemPrompt[];
  savedModelDefaultConfig?: GenerationConfig;
  contextBreakdown?: ContextBreakdown;
  systemStats?: SystemStats | null;
  isResponding?: boolean;
  liveStreamMetrics?: LiveStreamMetrics | null;
  isCompacting?: boolean;
  requestedTab?: { tab: 'params' | 'context'; nonce: number } | null;
  onSetSessionSystemPrompt: (systemPromptId: string | null) => void;
  onSetSessionSystemPromptContent?: (content: string) => void;
  onCreateSystemPrompt?: (title: string, content: string) => void;
  onSetSessionGenerationConfig: (generationConfig: GenerationConfig) => void;
  onSaveModelDefaultConfig?: (modelId: string, generationConfig: GenerationConfig) => void;
  onScrollToMessage?: (targetDomId: string) => void;
  onPruneToolOutputs?: () => void;
  onCompactChat?: () => void;
  onStartFreshWithSummary?: () => void;
}

const parseNumericParam = (value: string | number): number | undefined => {
  if (typeof value === 'number') {
    return isNaN(value) ? undefined : value;
  }
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  const parsed = parseFloat(trimmed);
  return isNaN(parsed) ? undefined : parsed;
};

interface AccordionSectionProps {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  isModified?: boolean;
  badge?: string;
  children: React.ReactNode;
}

const AccordionSection: React.FC<AccordionSectionProps> = ({
  title,
  isOpen,
  onToggle,
  isModified,
  badge,
  children,
}) => (
  <section className="border-b border-[--border-primary]/60 last:border-b-0">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[--bg-hover]/60 transition-colors select-none"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[--text-muted] truncate">
          {title}
        </span>
        {isModified && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0"
            title="Contains values modified from defaults"
          />
        )}
        {badge && (
          <span className="px-1.5 py-0.5 text-[9px] font-mono font-semibold rounded bg-[--bg-tertiary] text-[--text-muted] border border-[--border-primary]">
            {badge}
          </span>
        )}
      </div>
      <ChevronDownIcon
        className={`w-4 h-4 text-[--text-muted] transition-transform duration-200 flex-shrink-0 ${isOpen ? 'rotate-180' : ''}`}
      />
    </button>
    {isOpen && <div className="px-4 pb-4 pt-1 space-y-4">{children}</div>}
  </section>
);

interface FieldHeaderProps {
  label: string;
  valueLabel: string;
  isModified?: boolean;
  onReset?: () => void;
}

const FieldHeader: React.FC<FieldHeaderProps> = ({ label, valueLabel, isModified, onReset }) => (
  <div className="flex items-center justify-between text-xs gap-2">
    <div className="flex items-center gap-1.5 min-w-0">
      <span className="text-[--text-secondary] font-medium truncate">{label}</span>
      {isModified && onReset && (
        <button
          type="button"
          onClick={onReset}
          title={`Reset ${label} to default`}
          className="inline-flex items-center gap-1 px-1 py-0.5 rounded text-[9px] font-semibold text-amber-400 hover:bg-amber-500/15 transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          <span>reset</span>
        </button>
      )}
    </div>
    <span className="font-mono text-[--accent-chat] text-[11px] flex-shrink-0">{valueLabel}</span>
  </div>
);

export const ChatConfigSidebar: React.FC<ChatConfigSidebarProps> = ({
  isOpen,
  onClose,
  session,
  provider,
  currentModel,
  systemPrompts,
  savedModelDefaultConfig,
  contextBreakdown,
  systemStats,
  isResponding = false,
  liveStreamMetrics,
  isCompacting = false,
  requestedTab,
  onSetSessionSystemPrompt,
  onSetSessionSystemPromptContent,
  onCreateSystemPrompt,
  onSetSessionGenerationConfig,
  onSaveModelDefaultConfig,
  onScrollToMessage,
  onPruneToolOutputs,
  onCompactChat,
  onStartFreshWithSummary,
}) => {
  const [activeTab, setActiveTab] = useState<'params' | 'context'>('params');
  const [paneWidth, setPaneWidth] = useState<number>(() => {
    try {
      const stored = localStorage.getItem(PANE_WIDTH_STORAGE_KEY);
      if (stored) return clampPaneWidth(parseInt(stored, 10) || PANE_DEFAULT_WIDTH);
    } catch {
      // ignore storage errors
    }
    return PANE_DEFAULT_WIDTH;
  });

  const [openSections, setOpenSections] = useState({
    persona: true,
    sampling: true,
    advanced: false,
    limits: true,
    reasoning: true,
  });

  const [isPersonaSelectorOpen, setIsPersonaSelectorOpen] = useState(false);
  const [isEditingSystemPrompt, setIsEditingSystemPrompt] = useState(false);
  const [isSavingNewPersona, setIsSavingNewPersona] = useState(false);
  const [newPersonaTitle, setNewPersonaTitle] = useState('');
  const [stopSequenceInput, setStopSequenceInput] = useState('');
  const [isSavedDefault, setIsSavedDefault] = useState(false);

  const personaSelectorRef = useRef<HTMLDivElement>(null);
  const isResizingRef = useRef(false);
  const dragStartRef = useRef<{ x: number; width: number }>({ x: 0, width: PANE_DEFAULT_WIDTH });

  useClickOutside(personaSelectorRef, () => setIsPersonaSelectorOpen(false), isPersonaSelectorOpen);

  useEffect(() => {
    try {
      localStorage.setItem(PANE_WIDTH_STORAGE_KEY, String(paneWidth));
    } catch {
      // ignore storage errors
    }
  }, [paneWidth]);

  const handleResizeMouseMove = useCallback((e: MouseEvent) => {
    if (!isResizingRef.current) return;
    const delta = dragStartRef.current.x - e.clientX;
    const nextWidth = clampPaneWidth(dragStartRef.current.width + delta);
    setPaneWidth(prev => (prev === nextWidth ? prev : nextWidth));
  }, []);

  const handleResizeMouseUp = useCallback(() => {
    isResizingRef.current = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', handleResizeMouseMove);
    window.removeEventListener('mouseup', handleResizeMouseUp);
  }, [handleResizeMouseMove]);

  const handleResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    dragStartRef.current = { x: e.clientX, width: paneWidth };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleResizeMouseMove);
    window.addEventListener('mouseup', handleResizeMouseUp);
  }, [paneWidth, handleResizeMouseMove, handleResizeMouseUp]);

  const handleResizeKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPaneWidth(prev => clampPaneWidth(prev + step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPaneWidth(prev => clampPaneWidth(prev - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setPaneWidth(PANE_MIN_WIDTH);
    } else if (e.key === 'End') {
      e.preventDefault();
      setPaneWidth(PANE_MAX_WIDTH);
    }
  }, []);

  useEffect(() => {
    return () => {
      window.removeEventListener('mousemove', handleResizeMouseMove);
      window.removeEventListener('mouseup', handleResizeMouseUp);
    };
  }, [handleResizeMouseMove, handleResizeMouseUp]);

  const providerEngine = useMemo(() => resolveProviderEngine(provider), [provider]);
  const capabilities = useMemo(() => detectModelCapabilities(currentModel), [currentModel]);

  const baselineConfig = useMemo(
    () => getBaselineGenerationConfig(currentModel, savedModelDefaultConfig),
    [currentModel, savedModelDefaultConfig],
  );

  const modifiedFields = useMemo(
    () => getModifiedGenerationFields(session.generationConfig, baselineConfig),
    [session.generationConfig, baselineConfig],
  );

  const activePresetId = useMemo(
    () => getMatchingPresetId(session.generationConfig),
    [session.generationConfig],
  );

  const currentSystemPrompt = systemPrompts.find(p => p.id === session.systemPromptId);
  const currentPersonaName = currentSystemPrompt ? currentSystemPrompt.title : 'Default Assistant';
  const personaTemplateContent = currentSystemPrompt ? currentSystemPrompt.content : DEFAULT_SYSTEM_PROMPT;
  const sessionSystemMessage = session.messages.find(m => m.role === 'system');
  const activeSystemContent =
    typeof sessionSystemMessage?.content === 'string'
      ? sessionSystemMessage.content
      : personaTemplateContent;
  const isSystemPromptOverridden = activeSystemContent.trim() !== personaTemplateContent.trim();

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const updateConfig = (patch: Partial<GenerationConfig>) => {
    const nextConfig: GenerationConfig = { ...session.generationConfig };
    (Object.keys(patch) as (keyof GenerationConfig)[]).forEach((key) => {
      const value = patch[key];
      if (value === undefined) {
        delete nextConfig[key];
      } else {
        (nextConfig as any)[key] = value;
      }
    });
    onSetSessionGenerationConfig(nextConfig);
  };

  const handleNumericChange = (param: keyof GenerationConfig, rawValue: string | number) => {
    const parsed = parseNumericParam(rawValue);
    updateConfig({ [param]: parsed });
  };

  const resetField = (key: keyof GenerationConfig) => {
    updateConfig({ [key]: baselineConfig[key] });
  };

  const handleResetAll = () => {
    onSetSessionGenerationConfig({ ...baselineConfig });
  };

  const handleAddStopSequence = () => {
    const trimmed = stopSequenceInput.trim();
    if (!trimmed) return;
    const existing = session.generationConfig?.stopSequences || [];
    if (!existing.includes(trimmed)) {
      updateConfig({ stopSequences: [...existing, trimmed] });
    }
    setStopSequenceInput('');
  };

  const handleRemoveStopSequence = (seq: string) => {
    const existing = session.generationConfig?.stopSequences || [];
    const next = existing.filter(s => s !== seq);
    updateConfig({ stopSequences: next.length > 0 ? next : undefined });
  };

  const handleSaveNewPersona = () => {
    if (!onCreateSystemPrompt || !newPersonaTitle.trim() || !activeSystemContent.trim()) return;
    onCreateSystemPrompt(newPersonaTitle.trim(), activeSystemContent);
    setNewPersonaTitle('');
    setIsSavingNewPersona(false);
  };

  const samplingModified =
    modifiedFields.has('temperature') || modifiedFields.has('topP') || modifiedFields.has('topK');
  const advancedModified =
    modifiedFields.has('minP') ||
    modifiedFields.has('repeatPenalty') ||
    modifiedFields.has('frequencyPenalty') ||
    modifiedFields.has('presencePenalty') ||
    modifiedFields.has('seed') ||
    modifiedFields.has('stopSequences');
  const limitsModified =
    modifiedFields.has('maxContext') ||
    modifiedFields.has('maxTokens') ||
    modifiedFields.has('jsonMode') ||
    modifiedFields.has('keepAlive');
  const reasoningModified =
    modifiedFields.has('enableThinking') ||
    modifiedFields.has('thinkingEffort') ||
    modifiedFields.has('thinkingBudget');

  const effectiveThinkingEffort = resolveEffectiveThinkingEffort(session.generationConfig);
  const activeEffortOption = getThinkingEffortOption(effectiveThinkingEffort);

  useEffect(() => {
    if (requestedTab?.tab) {
      setActiveTab(requestedTab.tab);
    }
  }, [requestedTab]);

  const effectiveContextWindow =
    session.generationConfig?.maxContext || currentModel?.details?.context_length || 0;
  const vramEstimate = useMemo(
    () =>
      estimateVramContextFit({
        maxContext: effectiveContextWindow,
        currentModel,
        systemStats,
        provider,
      }),
    [effectiveContextWindow, currentModel, systemStats, provider],
  );

  const nativeCtxLabel = formatCompactTokenCount(currentModel?.details?.context_length);

  if (!isOpen) return null;

  return (
    <div className="flex h-full flex-shrink-0">
      {/* Left-edge drag handle for resizing the configuration pane */}
      <div
        onMouseDown={handleResizeMouseDown}
        onKeyDown={handleResizeKeyDown}
        role="separator"
        aria-label="Resize configuration sidebar"
        aria-orientation="vertical"
        aria-valuemin={PANE_MIN_WIDTH}
        aria-valuemax={PANE_MAX_WIDTH}
        aria-valuenow={paneWidth}
        tabIndex={0}
        className="w-1 flex-shrink-0 cursor-col-resize bg-[--border-primary]/60 hover:bg-[--border-focus] transition-colors focus:outline-none focus-visible:bg-[--border-focus]"
      />

      <aside
        aria-label="Chat Configuration Sidebar"
        style={{ width: `${paneWidth}px` }}
        className="h-full bg-[--bg-sidebar]/90 backdrop-blur-md flex flex-col overflow-hidden flex-shrink-0"
      >
        {/* Sticky Top Header */}
        <header className="border-b border-[--border-primary] bg-[--bg-sidebar] flex-shrink-0">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-[--text-primary] truncate">
                Configuration
              </h2>
              {modifiedFields.size > 0 && activeTab === 'params' && (
                <span
                  className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30"
                  title={`${modifiedFields.size} parameter(s) differ from model defaults`}
                >
                  {modifiedFields.size} modified
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {modifiedFields.size > 0 && activeTab === 'params' && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md text-[--accent-chat] hover:bg-[--bg-hover] transition-colors"
                  title="Reset all parameters to defaults"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-md text-[--text-muted] hover:text-[--text-primary] hover:bg-[--bg-hover] transition-colors"
                title="Close Configuration Sidebar"
                aria-label="Close Configuration Sidebar"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>
          </div>

          {contextBreakdown && (
            <div className="px-4 pb-2.5">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[--bg-tertiary]/80 border border-[--border-primary]">
                <button
                  type="button"
                  onClick={() => setActiveTab('params')}
                  className={`py-1 px-2 rounded-md text-[11px] font-semibold transition-all ${
                    activeTab === 'params'
                      ? 'bg-[--bg-secondary] text-[--text-primary] shadow-sm border border-[--border-primary]/60'
                      : 'text-[--text-muted] hover:text-[--text-primary]'
                  }`}
                >
                  Model &amp; Params
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('context')}
                  className={`py-1 px-2 rounded-md text-[11px] font-semibold transition-all flex items-center justify-center gap-1.5 ${
                    activeTab === 'context'
                      ? 'bg-[--bg-secondary] text-[--text-primary] shadow-sm border border-[--border-primary]/60'
                      : 'text-[--text-muted] hover:text-[--text-primary]'
                  }`}
                >
                  <span>Context</span>
                  <span
                    className={`px-1 py-0.2 rounded text-[9px] font-mono font-bold ${
                      contextBreakdown.usedPercent >= 90
                        ? 'bg-red-500/20 text-red-400'
                        : contextBreakdown.usedPercent >= 70
                          ? 'bg-amber-500/20 text-amber-400'
                          : 'bg-[--accent-chat]/15 text-[--accent-chat]'
                    }`}
                  >
                    {contextBreakdown.usedPercent}%
                  </span>
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {activeTab === 'context' && contextBreakdown ? (
            <div className="p-4">
              <ContextInspectorContent
                breakdown={contextBreakdown}
                mode="sidebar"
                isResponding={isResponding}
                liveStreamMetrics={liveStreamMetrics}
                isCompacting={isCompacting}
                onScrollToMessage={onScrollToMessage}
                onPruneToolOutputs={onPruneToolOutputs}
                onCompactChat={onCompactChat}
                onStartFreshWithSummary={onStartFreshWithSummary}
              />
            </div>
          ) : (
            <>
          {/* Model Capability Card */}
          <div className="px-4 py-3 border-b border-[--border-primary]/60 bg-[--bg-secondary]/40 space-y-2">
            <div className="flex items-center gap-2 min-w-0">
              <ProviderIcon provider={provider} className="w-4 h-4 flex-shrink-0" />
              <span className="text-xs font-semibold text-[--text-primary] truncate" title={session.modelId}>
                {session.modelId}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {currentModel?.details?.parameter_size && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[--bg-tertiary] text-[--text-secondary] border border-[--border-primary]">
                  {currentModel.details.parameter_size}
                </span>
              )}
              {currentModel?.details?.quantization && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[--bg-tertiary] text-[--text-secondary] border border-[--border-primary]">
                  {currentModel.details.quantization}
                </span>
              )}
              {currentModel?.details?.family && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[--bg-tertiary] text-[--text-muted] border border-[--border-primary]">
                  {currentModel.details.family}
                </span>
              )}
              {nativeCtxLabel && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[--bg-tertiary] text-[--text-muted] border border-[--border-primary]">
                  {nativeCtxLabel} native
                </span>
              )}
            </div>
            {(capabilities.hasVision || capabilities.hasTools || capabilities.hasReasoning) && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {capabilities.hasReasoning && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                    <Icon name="brainCircuit" className="w-2.5 h-2.5" />
                    Reasoning
                  </span>
                )}
                {capabilities.hasVision && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    <Icon name="eye" className="w-2.5 h-2.5" />
                    Vision
                  </span>
                )}
                {capabilities.hasTools && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    <Icon name="hammer" className="w-2.5 h-2.5" />
                    Tools
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 1. Persona & Inline System Prompt */}
          <AccordionSection
            title="Persona & System Prompt"
            isOpen={openSections.persona}
            onToggle={() => toggleSection('persona')}
            isModified={isSystemPromptOverridden}
            badge={isSystemPromptOverridden ? 'Custom' : undefined}
          >
            <div className="relative" ref={personaSelectorRef}>
              <button
                type="button"
                onClick={() => setIsPersonaSelectorOpen(prev => !prev)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[--bg-tertiary] border border-[--border-primary] text-xs font-medium hover:border-[--border-focus] transition-all"
              >
                <div className="flex items-center gap-2 truncate">
                  <IdentityIcon className="w-4 h-4 text-[--accent-chat] flex-shrink-0" />
                  <span className="truncate">{currentPersonaName}</span>
                </div>
                <ChevronDownIcon className={`w-4 h-4 text-[--text-muted] transition-transform ${isPersonaSelectorOpen ? 'rotate-180' : ''}`} />
              </button>
              {isPersonaSelectorOpen && (
                <div className="absolute top-full left-0 right-0 mt-1.5 bg-[--bg-secondary] border border-[--border-primary] rounded-xl shadow-2xl z-50 overflow-hidden">
                  <div className="max-h-52 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => {
                        onSetSessionSystemPrompt(null);
                        setIsPersonaSelectorOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-[--bg-hover] transition-colors border-b border-[--border-primary]/10"
                    >
                      Default Assistant
                    </button>
                    {systemPrompts.map(prompt => (
                      <button
                        type="button"
                        key={prompt.id}
                        onClick={() => {
                          onSetSessionSystemPrompt(prompt.id);
                          setIsPersonaSelectorOpen(false);
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-[--bg-hover] transition-colors border-b border-[--border-primary]/10 last:border-0"
                      >
                        {prompt.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[--text-muted]">
                  Session System Prompt
                </span>
                <div className="flex items-center gap-2">
                  {isSystemPromptOverridden && (
                    <button
                      type="button"
                      onClick={() => onSetSessionSystemPromptContent?.(personaTemplateContent)}
                      className="text-[10px] font-semibold text-amber-400 hover:underline"
                    >
                      Revert
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsEditingSystemPrompt(prev => !prev)}
                    className="text-[10px] font-semibold text-[--accent-chat] hover:underline"
                  >
                    {isEditingSystemPrompt ? 'Done' : 'Edit inline'}
                  </button>
                </div>
              </div>

              {isEditingSystemPrompt && onSetSessionSystemPromptContent ? (
                <div className="space-y-2">
                  <textarea
                    value={activeSystemContent}
                    onChange={e => onSetSessionSystemPromptContent(e.target.value)}
                    rows={5}
                    placeholder="Define how the assistant should behave in this chat..."
                    className="w-full rounded-lg bg-[--bg-primary] border border-[--border-primary] focus:border-[--border-focus] focus:outline-none p-2.5 text-xs font-mono text-[--text-primary] leading-relaxed resize-y"
                  />
                  {onCreateSystemPrompt && (
                    isSavingNewPersona ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={newPersonaTitle}
                          onChange={e => setNewPersonaTitle(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleSaveNewPersona();
                            if (e.key === 'Escape') setIsSavingNewPersona(false);
                          }}
                          placeholder="Persona title..."
                          autoFocus
                          className="flex-1 bg-[--bg-tertiary] border border-[--border-primary] focus:border-[--border-focus] focus:outline-none rounded-md px-2 py-1 text-xs text-[--text-primary]"
                        />
                        <button
                          type="button"
                          onClick={handleSaveNewPersona}
                          disabled={!newPersonaTitle.trim()}
                          className="px-2 py-1 text-[10px] font-bold rounded-md bg-[--accent-chat] text-white disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsSavingNewPersona(false)}
                          className="px-1.5 py-1 text-[10px] text-[--text-muted] hover:text-[--text-primary]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsSavingNewPersona(true)}
                        className="text-[10px] font-semibold text-[--text-secondary] hover:text-[--text-primary] flex items-center gap-1"
                      >
                        <Icon name="plus" className="w-3 h-3" />
                        <span>Save as new Persona</span>
                      </button>
                    )
                  )}
                </div>
              ) : (
                <div
                  onClick={() => onSetSessionSystemPromptContent && setIsEditingSystemPrompt(true)}
                  className="p-2.5 bg-[--bg-tertiary]/50 border border-[--border-primary] rounded-lg cursor-pointer hover:border-[--border-secondary] transition-colors"
                  title="Click to edit system prompt for this session"
                >
                  <p className="text-[11px] leading-relaxed text-[--text-muted] italic line-clamp-3">
                    "{activeSystemContent}"
                  </p>
                </div>
              )}
            </div>
          </AccordionSection>

          {/* 2. Presets & Core Sampling */}
          <AccordionSection
            title="Sampling & Presets"
            isOpen={openSections.sampling}
            onToggle={() => toggleSection('sampling')}
            isModified={samplingModified}
          >
            {/* Quick Sampling Presets */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[--text-muted] block">
                Quick Profiles
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {SAMPLING_PRESETS.map(preset => {
                  const isActive = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      onClick={() => updateConfig(preset.config)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border text-left transition-all ${
                        isActive
                          ? 'bg-[--accent-chat]/15 text-[--accent-chat] border-[--accent-chat]/60 shadow-sm'
                          : 'bg-[--bg-tertiary]/60 text-[--text-secondary] border-[--border-primary] hover:bg-[--bg-hover] hover:text-[--text-primary]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <FieldHeader
                label="Temperature"
                valueLabel={(session.generationConfig?.temperature ?? 0.8).toFixed(2)}
                isModified={modifiedFields.has('temperature')}
                onReset={() => resetField('temperature')}
              />
              <input
                type="range"
                min="0" max="2" step="0.01"
                value={session.generationConfig?.temperature ?? 0.8}
                onChange={e => handleNumericChange('temperature', e.target.value)}
                className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
              />
              <p className="text-[10px] text-[--text-muted]">Higher = more creative/random; lower = more focused.</p>
            </div>

            <div className="space-y-2">
              <FieldHeader
                label="Top P (Nucleus)"
                valueLabel={(session.generationConfig?.topP ?? 0.9).toFixed(2)}
                isModified={modifiedFields.has('topP')}
                onReset={() => resetField('topP')}
              />
              <input
                type="range"
                min="0" max="1" step="0.01"
                value={session.generationConfig?.topP ?? 0.9}
                onChange={e => handleNumericChange('topP', e.target.value)}
                className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
              />
            </div>

            <div className="space-y-2">
              <FieldHeader
                label="Top K"
                valueLabel={String(session.generationConfig?.topK ?? 40)}
                isModified={modifiedFields.has('topK')}
                onReset={() => resetField('topK')}
              />
              <input
                type="range"
                min="1" max="100" step="1"
                value={session.generationConfig?.topK ?? 40}
                onChange={e => handleNumericChange('topK', e.target.value)}
                className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
              />
            </div>
          </AccordionSection>

          {/* 3. Advanced Sampling (min_p, penalties, seed, stop sequences) */}
          <AccordionSection
            title="Advanced Sampling"
            isOpen={openSections.advanced}
            onToggle={() => toggleSection('advanced')}
            isModified={advancedModified}
          >
            <div className="space-y-2">
              <FieldHeader
                label="Min P"
                valueLabel={session.generationConfig?.minP !== undefined ? session.generationConfig.minP.toFixed(2) : 'Off'}
                isModified={modifiedFields.has('minP')}
                onReset={() => resetField('minP')}
              />
              <input
                type="range"
                min="0" max="1" step="0.01"
                value={session.generationConfig?.minP ?? 0}
                onChange={e => {
                  const val = parseFloat(e.target.value);
                  updateConfig({ minP: val > 0 ? val : undefined });
                }}
                className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
              />
              <p className="text-[10px] text-[--text-muted]">Filters low-probability tokens relative to the top token (great for local GGUF models).</p>
            </div>

            <div className="space-y-2">
              <FieldHeader
                label="Repeat Penalty"
                valueLabel={session.generationConfig?.repeatPenalty !== undefined ? session.generationConfig.repeatPenalty.toFixed(2) : 'Default'}
                isModified={modifiedFields.has('repeatPenalty')}
                onReset={() => resetField('repeatPenalty')}
              />
              <input
                type="range"
                min="0.5" max="2" step="0.05"
                value={session.generationConfig?.repeatPenalty ?? 1.1}
                onChange={e => handleNumericChange('repeatPenalty', e.target.value)}
                className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <FieldHeader
                  label="Freq Penalty"
                  valueLabel={session.generationConfig?.frequencyPenalty !== undefined ? session.generationConfig.frequencyPenalty.toFixed(1) : '0.0'}
                  isModified={modifiedFields.has('frequencyPenalty')}
                  onReset={() => resetField('frequencyPenalty')}
                />
                <input
                  type="range"
                  min="-2" max="2" step="0.1"
                  value={session.generationConfig?.frequencyPenalty ?? 0}
                  onChange={e => {
                    const val = parseFloat(e.target.value);
                    updateConfig({ frequencyPenalty: val === 0 ? undefined : val });
                  }}
                  className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
                />
              </div>

              <div className="space-y-1.5">
                <FieldHeader
                  label="Pres Penalty"
                  valueLabel={session.generationConfig?.presencePenalty !== undefined ? session.generationConfig.presencePenalty.toFixed(1) : '0.0'}
                  isModified={modifiedFields.has('presencePenalty')}
                  onReset={() => resetField('presencePenalty')}
                />
                <input
                  type="range"
                  min="-2" max="2" step="0.1"
                  value={session.generationConfig?.presencePenalty ?? 0}
                  onChange={e => {
                    const val = parseFloat(e.target.value);
                    updateConfig({ presencePenalty: val === 0 ? undefined : val });
                  }}
                  className="w-full h-1 bg-[--bg-tertiary] rounded-lg appearance-none cursor-pointer accent-[--accent-chat]"
                />
              </div>
            </div>

            {/* Seed */}
            <div className="space-y-1.5">
              <FieldHeader
                label="Seed"
                valueLabel={session.generationConfig?.seed !== undefined ? String(session.generationConfig.seed) : 'Random'}
                isModified={modifiedFields.has('seed')}
                onReset={() => resetField('seed')}
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  step="1"
                  value={session.generationConfig?.seed ?? ''}
                  onChange={e => handleNumericChange('seed', e.target.value)}
                  placeholder="Random"
                  className="w-full bg-[--bg-tertiary] text-[--text-primary] text-xs font-mono px-2.5 py-1.5 rounded-lg border border-[--border-primary] focus:outline-none focus:border-[--accent-chat]"
                />
                <button
                  type="button"
                  onClick={() => updateConfig({ seed: Math.floor(Math.random() * 1_000_000) })}
                  title="Generate random seed"
                  className="px-2 py-1.5 text-[10px] font-bold bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] rounded-lg border border-[--border-primary] transition-colors whitespace-nowrap"
                >
                  Rand
                </button>
                {session.generationConfig?.seed !== undefined && (
                  <button
                    type="button"
                    onClick={() => updateConfig({ seed: undefined })}
                    title="Clear seed"
                    className="p-1.5 text-[--text-muted] hover:text-[--text-primary] rounded-lg hover:bg-[--bg-hover]"
                  >
                    <XIcon className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Stop Sequences */}
            <div className="space-y-1.5">
              <FieldHeader
                label="Stop Sequences"
                valueLabel={`${(session.generationConfig?.stopSequences || []).length} set`}
                isModified={modifiedFields.has('stopSequences')}
                onReset={() => resetField('stopSequences')}
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={stopSequenceInput}
                  onChange={e => setStopSequenceInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddStopSequence();
                    }
                  }}
                  placeholder="Add sequence & press Enter..."
                  className="w-full bg-[--bg-tertiary] text-[--text-primary] text-xs font-mono px-2.5 py-1.5 rounded-lg border border-[--border-primary] focus:outline-none focus:border-[--accent-chat]"
                />
                <button
                  type="button"
                  onClick={handleAddStopSequence}
                  disabled={!stopSequenceInput.trim()}
                  className="px-2 py-1.5 text-[10px] font-bold bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] rounded-lg border border-[--border-primary] disabled:opacity-40 transition-colors"
                >
                  Add
                </button>
              </div>
              {(session.generationConfig?.stopSequences || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(session.generationConfig?.stopSequences || []).map(seq => (
                    <span
                      key={seq}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[--bg-tertiary] border border-[--border-primary] text-[10px] font-mono text-[--text-primary]"
                    >
                      <span>{seq}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveStopSequence(seq)}
                        className="text-[--text-muted] hover:text-red-400"
                        aria-label={`Remove stop sequence ${seq}`}
                      >
                        <XIcon className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </AccordionSection>

          {/* 4. Context Window & Output Limits (Decoupled!) */}
          <AccordionSection
            title="Context & Output Limits"
            isOpen={openSections.limits}
            onToggle={() => toggleSection('limits')}
            isModified={limitsModified}
          >
            {/* Context Window (num_ctx) */}
            <div className="space-y-2">
              <FieldHeader
                label="Context Window"
                valueLabel={
                  session.generationConfig?.maxContext
                    ? `${session.generationConfig.maxContext.toLocaleString()} tok`
                    : nativeCtxLabel
                      ? `${nativeCtxLabel} (Native)`
                      : 'Default'
                }
                isModified={modifiedFields.has('maxContext')}
                onReset={() => resetField('maxContext')}
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="512"
                  max={Math.max(2097152, currentModel?.details?.context_length || 262144)}
                  step="1024"
                  value={session.generationConfig?.maxContext ?? ''}
                  onChange={e => handleNumericChange('maxContext', e.target.value)}
                  placeholder={currentModel?.details?.context_length ? `${currentModel.details.context_length} (model native)` : 'Model default'}
                  className="w-full bg-[--bg-tertiary] text-[--text-primary] text-xs font-mono px-2.5 py-1.5 rounded-lg border border-[--border-primary] focus:outline-none focus:border-[--accent-chat]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const max = currentModel?.details?.context_length || 262144;
                    updateConfig({ maxContext: max });
                  }}
                  className="px-2 py-1.5 text-[10px] font-bold bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] rounded-lg border border-[--border-primary] transition-colors whitespace-nowrap"
                  title="Set to model maximum context window"
                >
                  MAX
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {[8192, 16384, 32768, 65536, 131072, 262144].map(preset => {
                  const isCurrent = session.generationConfig?.maxContext === preset;
                  const label = formatCompactTokenCount(preset);
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateConfig({ maxContext: preset })}
                      className={`px-2 py-0.5 text-[10px] font-mono rounded-md border transition-colors ${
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
                Total memory window (`num_ctx` for Ollama). Decoupled from per-reply output cap.
              </p>
              {vramEstimate && (
                <div
                  className={`p-2 rounded-lg border text-[10px] leading-relaxed ${
                    vramEstimate.status === 'exceeds'
                      ? 'bg-red-500/10 border-red-500/30 text-red-300'
                      : vramEstimate.status === 'tight'
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                        : 'bg-[--bg-tertiary]/50 border-[--border-primary]/60 text-[--text-muted]'
                  }`}
                >
                  {vramEstimate.message}
                </div>
              )}
            </div>

            {/* Max Output Tokens */}
            <div className="space-y-2 pt-2 border-t border-[--border-primary]/40">
              <FieldHeader
                label="Max Output Tokens"
                valueLabel={
                  session.generationConfig?.maxTokens
                    ? `${session.generationConfig.maxTokens.toLocaleString()} tok`
                    : 'Auto'
                }
                isModified={modifiedFields.has('maxTokens')}
                onReset={() => resetField('maxTokens')}
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="128"
                  max={Math.max(262144, currentModel?.details?.context_length || 262144)}
                  step="512"
                  value={session.generationConfig?.maxTokens ?? ''}
                  onChange={e => handleNumericChange('maxTokens', e.target.value)}
                  placeholder="Auto (server default)"
                  className="w-full bg-[--bg-tertiary] text-[--text-primary] text-xs font-mono px-2.5 py-1.5 rounded-lg border border-[--border-primary] focus:outline-none focus:border-[--accent-chat]"
                />
                <button
                  type="button"
                  onClick={() => updateConfig({ maxTokens: undefined })}
                  className="px-2 py-1.5 text-[10px] font-bold bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] rounded-lg border border-[--border-primary] transition-colors whitespace-nowrap"
                  title="Let the server choose output length automatically"
                >
                  Auto
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {[1024, 2048, 4096, 8192, 16384, 32768].map(preset => {
                  const isCurrent = session.generationConfig?.maxTokens === preset;
                  const label = formatCompactTokenCount(preset);
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateConfig({ maxTokens: preset })}
                      className={`px-2 py-0.5 text-[10px] font-mono rounded-md border transition-colors ${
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
            </div>

            {/* JSON Mode */}
            <div className="flex items-center justify-between pt-2 border-t border-[--border-primary]/40">
              <div>
                <span className="text-xs text-[--text-secondary] font-medium block">JSON Mode</span>
                <span className="text-[10px] text-[--text-muted] block">Force valid JSON responses</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(session.generationConfig?.jsonMode)}
                aria-label="Toggle JSON Mode"
                onClick={() => updateConfig({ jsonMode: !session.generationConfig?.jsonMode || undefined })}
                className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${session.generationConfig?.jsonMode ? 'bg-[--accent-chat]' : 'bg-[--bg-tertiary]'}`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm ring-0 transition-transform duration-200 ease-in-out ${session.generationConfig?.jsonMode ? 'translate-x-4' : 'translate-x-0'}`}
                />
              </button>
            </div>

            {/* Ollama Keep-Alive */}
            {providerEngine === 'ollama' && (
              <div className="space-y-1.5 pt-2 border-t border-[--border-primary]/40">
                <FieldHeader
                  label="Ollama Keep-Alive"
                  valueLabel={session.generationConfig?.keepAlive || 'Default (5m)'}
                  isModified={modifiedFields.has('keepAlive')}
                  onReset={() => resetField('keepAlive')}
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={session.generationConfig?.keepAlive ?? ''}
                    onChange={e => updateConfig({ keepAlive: e.target.value || undefined })}
                    placeholder="e.g. 5m, 30m, 0"
                    className="w-full bg-[--bg-tertiary] text-[--text-primary] text-xs font-mono px-2.5 py-1.5 rounded-lg border border-[--border-primary] focus:outline-none focus:border-[--accent-chat]"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {[
                    { value: '0', label: '0 (Unload)' },
                    { value: '5m', label: '5m' },
                    { value: '30m', label: '30m' },
                    { value: '1h', label: '1h' },
                  ].map(item => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => updateConfig({ keepAlive: item.value })}
                      className={`px-2 py-0.5 text-[10px] font-mono rounded-md border transition-colors ${
                        session.generationConfig?.keepAlive === item.value
                          ? 'bg-[--accent-chat] text-white border-[--accent-chat]'
                          : 'bg-[--bg-tertiary]/70 text-[--text-muted] border-[--border-primary] hover:text-[--text-primary] hover:bg-[--bg-hover]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </AccordionSection>

          {/* 5. Model Reasoning / Thinking */}
          <AccordionSection
            title="Reasoning & Thinking"
            isOpen={openSections.reasoning}
            onToggle={() => toggleSection('reasoning')}
            isModified={reasoningModified}
            badge={activeEffortOption.shortLabel}
          >
            <div className="space-y-2">
              <FieldHeader
                label="Thinking Effort"
                valueLabel={activeEffortOption.label}
                isModified={modifiedFields.has('thinkingEffort') || modifiedFields.has('enableThinking')}
                onReset={() =>
                  updateConfig({
                    thinkingEffort: baselineConfig.thinkingEffort,
                    enableThinking: baselineConfig.enableThinking,
                    thinkingBudget: baselineConfig.thinkingBudget,
                  })
                }
              />
              <div
                role="radiogroup"
                aria-label="Thinking Effort"
                className="grid grid-cols-6 gap-1 p-1 rounded-lg bg-[--bg-tertiary]/80 border border-[--border-primary]"
              >
                {THINKING_EFFORT_OPTIONS.map(option => {
                  const isActive = effectiveThinkingEffort === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      title={option.description}
                      onClick={() => updateConfig(buildThinkingEffortUpdate(option.id))}
                      className={`py-1 px-1 text-[10px] font-bold rounded-md transition-all ${
                        isActive
                          ? option.id === 'off'
                            ? 'bg-[--bg-secondary] text-[--text-primary] shadow-sm border border-[--border-secondary]'
                            : 'bg-indigo-500 text-white shadow-sm'
                          : 'text-[--text-muted] hover:text-[--text-primary] hover:bg-[--bg-hover]/60'
                      }`}
                    >
                      {option.shortLabel}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-[--text-muted] leading-relaxed">
                {activeEffortOption.description}
              </p>
            </div>

            {effectiveThinkingEffort !== 'off' && (
              <div className="space-y-2 pt-2 border-t border-[--border-primary]/40">
                <FieldHeader
                  label="Thinking Token Budget"
                  valueLabel={
                    session.generationConfig?.thinkingBudget && session.generationConfig.thinkingBudget > 0
                      ? `${session.generationConfig.thinkingBudget.toLocaleString()} tok`
                      : 'Auto'
                  }
                  isModified={modifiedFields.has('thinkingBudget')}
                  onReset={() => resetField('thinkingBudget')}
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="256"
                    max="65536"
                    step="512"
                    value={
                      session.generationConfig?.thinkingBudget && session.generationConfig.thinkingBudget > 0
                        ? session.generationConfig.thinkingBudget
                        : ''
                    }
                    onChange={e => {
                      const val = parseNumericParam(e.target.value);
                      updateConfig({ thinkingBudget: val && val > 0 ? Math.round(val) : undefined });
                    }}
                    placeholder="Auto (dynamic)"
                    className="w-full bg-[--bg-tertiary] text-[--text-primary] text-xs font-mono px-2.5 py-1.5 rounded-lg border border-[--border-primary] focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => updateConfig({ thinkingBudget: undefined })}
                    className="px-2 py-1.5 text-[10px] font-bold bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] rounded-lg border border-[--border-primary] transition-colors whitespace-nowrap"
                    title="Let provider choose thinking budget dynamically"
                  >
                    Auto
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {THINKING_BUDGET_PRESETS.map(preset => {
                    const isCurrent = session.generationConfig?.thinkingBudget === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateConfig({ thinkingBudget: preset })}
                        className={`px-2 py-0.5 text-[10px] font-mono rounded-md border transition-colors ${
                          isCurrent
                            ? 'bg-indigo-500 text-white border-indigo-500'
                            : 'bg-[--bg-tertiary]/70 text-[--text-muted] border-[--border-primary] hover:text-[--text-primary] hover:bg-[--bg-hover]'
                        }`}
                      >
                        {formatCompactTokenCount(preset)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {effectiveThinkingEffort !== 'off' && !capabilities.hasReasoning && (
              <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[10px] text-amber-300 leading-relaxed">
                This model is not recognized as a native reasoning model. Providers that do not support thinking controls will ignore effort parameters.
              </div>
            )}
          </AccordionSection>
            </>
          )}
        </div>

        {/* Sticky Bottom Footer */}
        {onSaveModelDefaultConfig && activeTab === 'params' && (
          <footer className="p-3 border-t border-[--border-primary] bg-[--bg-sidebar] flex-shrink-0">
            <button
              type="button"
              onClick={() => {
                if (session.generationConfig) {
                  onSaveModelDefaultConfig(session.modelId, session.generationConfig);
                  setIsSavedDefault(true);
                  setTimeout(() => setIsSavedDefault(false), 2000);
                }
              }}
              className={`w-full py-2 px-3 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 ${
                modifiedFields.size > 0 && !isSavedDefault
                  ? 'border-[--accent-chat]/60 bg-[--accent-chat]/15 text-[--accent-chat] hover:bg-[--accent-chat]/25'
                  : 'border-[--border-primary] bg-[--bg-tertiary] hover:bg-[--bg-hover] text-[--text-secondary] hover:text-[--text-primary]'
              }`}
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
          </footer>
        )}
      </aside>
    </div>
  );
};
