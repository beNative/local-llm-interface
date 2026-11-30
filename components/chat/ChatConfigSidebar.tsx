import React, { useRef, useState } from 'react';
import type { ChatSession, GenerationConfig, Model, SystemPrompt } from '../../types';
import { DEFAULT_SYSTEM_PROMPT } from '../../constants';
import { useClickOutside } from '../../hooks/useClickOutside';
import CheckIcon from '../icons/CheckIcon';
import ChevronDownIcon from '../icons/ChevronDownIcon';
import IdentityIcon from '../icons/IdentityIcon';
import XIcon from '../icons/XIcon';

export interface ChatConfigSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  session: ChatSession;
  currentModel: Model | undefined;
  systemPrompts: SystemPrompt[];
  onSetSessionSystemPrompt: (systemPromptId: string | null) => void;
  onSetSessionGenerationConfig: (generationConfig: GenerationConfig) => void;
  onSaveModelDefaultConfig?: (modelId: string, generationConfig: GenerationConfig) => void;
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

export const ChatConfigSidebar: React.FC<ChatConfigSidebarProps> = ({
  isOpen,
  onClose,
  session,
  currentModel,
  systemPrompts,
  onSetSessionSystemPrompt,
  onSetSessionGenerationConfig,
  onSaveModelDefaultConfig,
}) => {
  const [isPersonaSelectorOpen, setIsPersonaSelectorOpen] = useState(false);
  const [isSavedDefault, setIsSavedDefault] = useState(false);
  const personaSelectorRef = useRef<HTMLDivElement>(null);

  useClickOutside(personaSelectorRef, () => setIsPersonaSelectorOpen(false), isPersonaSelectorOpen);

  const currentSystemPrompt = systemPrompts.find(p => p.id === session.systemPromptId);
  const currentPersonaName = currentSystemPrompt ? currentSystemPrompt.title : 'Default Assistant';
  const currentPersonaContent = currentSystemPrompt ? currentSystemPrompt.content : DEFAULT_SYSTEM_PROMPT;

  const handleParamsChange = (updates: Partial<Record<keyof GenerationConfig, string | number | undefined>>) => {
    const newConfig: GenerationConfig = { ...session.generationConfig };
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

  return (
    <aside
      aria-label="Chat Configuration Sidebar"
      className={`w-80 h-full bg-[--bg-sidebar]/80 backdrop-blur-md border-l border-[--border-primary] overflow-y-auto transition-all duration-300 transform ${isOpen ? 'translate-x-0' : 'translate-x-full fixed right-0 opacity-0 pointer-events-none'}`}
    >
      <div className="p-6 space-y-8">
        <div className="flex items-center justify-between -mb-4">
          <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-[--text-primary]">Configuration</h2>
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
            <button onClick={handleResetParams} className="text-[10px] font-bold text-[--accent-chat] uppercase tracking-wider hover:opacity-80">
              Reset
            </button>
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
                  onChange={e => handleParamsChange({ maxTokens: e.target.value, maxContext: e.target.value })}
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
                  const isCurrent = session.generationConfig?.maxTokens === preset;
                  const label = preset >= 1048576 ? `${preset / 1048576}M` : `${preset / 1024}k`;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleParamsChange({ maxTokens: preset, maxContext: preset })}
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
  );
};
