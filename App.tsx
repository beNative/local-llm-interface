import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { Config, Model, ChatMessage, Theme, CodeProject, ChatSession, ChatSessionSummary, ChatMessageContentPart, PredefinedPrompt, ChatMessageMetadata, SystemPrompt, FileSystemEntry, GenerationConfig, LLMProviderConfig, Tool, ToolCall, AssistantToolCallMessage, ToolResponseMessage, StandardChatMessage, ChatMessageContentPartText, ShortcutActionId, ShortcutSettings } from './types';
import { APP_NAME, DEFAULT_PROVIDERS, DEFAULT_SYSTEM_PROMPT, SESSION_NAME_PROMPT } from './constants';
import { fetchModels, streamChatCompletion, LLMServiceError, generateTextCompletion, StreamChunk } from './services/llmService';
import { logger } from './services/logger';
import {
  toSessionSummary,
  listSessionSummaries,
  loadSessionById,
  saveSessionToStore,
  deleteSessionsFromStore,
  importLegacySessionsToStore,
} from './services/sessionStorageService';
import SettingsPanel, { type SettingsSection } from './components/SettingsPanel';
import ModelSelector from './components/ModelSelector';
import ChatView from './components/ChatView';
import ThemeSwitcher from './components/ThemeSwitcher';
import LoggingPanel from './components/LoggingPanel';
import InfoView from './components/InfoView';
import ProjectsView from './components/ProjectsView';
import ApiView from './components/ApiView';
import AboutModal from './components/AboutModal';
import SessionSidebar from './components/SessionSidebar';
import CommandPalette from './components/CommandPalette';
import ModalContainer from './components/Modal';
import StatusBar from './components/StatusBar';
import Icon from './components/Icon';
import MainSidebar from './components/MainSidebar';
import NavButton from './components/NavButton';
import type { View } from './components/NavButton';
import RunOutputModal from './components/RunOutputModal';
import { IconProvider } from './components/IconProvider';
import { TooltipProvider } from './components/TooltipProvider';
import ToolCallApprovalModal from './components/ToolCallApprovalModal';
import { runPythonCode } from './services/pyodideService';
import { ToastProvider, ToastContainer } from './components/ToastProvider';
import { useToast } from './hooks/useToast';
import TitleBar from './components/TitleBar';
import { useTooltipTrigger } from './hooks/useTooltipTrigger';
import { allowsTypingContext, ensureShortcutSettings, eventToShortcut, getDefaultShortcutSettings, getEffectiveShortcut, getGlobalShortcutRegistrations, SHORTCUT_DEFINITION_MAP, SHORTCUT_DEFINITIONS } from './shortcuts';
import { useInstrumentation } from './hooks/useInstrumentation';
import { useAutomationRegistration } from './hooks/useAutomationRegistration';
import type { AutomationTarget } from './services/instrumentation/types';
import { useAppUpdater } from './hooks/useAppUpdater';
import { useWindowState } from './hooks/useWindowState';
import GlobalErrorBoundary from './components/GlobalErrorBoundary';
import { generateMessageId } from './utils/messageId';
import { getToolsForSession } from './services/toolDefinitions';

const SIDEBAR_MIN_WIDTH = 200;
const SIDEBAR_MAX_WIDTH = 600;
const SIDEBAR_KEYBOARD_STEP = 16;
const SIDEBAR_KEYBOARD_LARGE_STEP = 48;
const MAX_CACHED_SESSIONS = 8;

const clampSidebarWidth = (value: number) =>
    Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));

const AppContent: React.FC = () => {
  const [config, setConfig] = useState<Config | null>(null);
  const [models, setModels] = useState<Model[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [view, setView] = useState<View>('chat');
  const [isResponding, setIsResponding] = useState<boolean>(false);
  const [retrievalStatus, setRetrievalStatus] = useState<'idle' | 'retrieving'>('idle');
  const [isElectron, setIsElectron] = useState(false);
  const [isLogPanelVisible, setIsLogPanelVisible] = useState(false);
  const [prefilledInput, setPrefilledInput] = useState('');
  const [runOutput, setRunOutput] = useState<{ title: string; stdout: string; stderr: string; } | null>(null);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [paletteAnchorRect, setPaletteAnchorRect] = useState<DOMRect | null>(null);
  const [editingFile, setEditingFile] = useState<{ path: string; name: string } | null>(null);
  const [appVersion, setAppVersion] = useState('');
  const [pendingToolCalls, setPendingToolCalls] = useState<ToolCall[] | null>(null);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [targetSettingsSection, setTargetSettingsSection] = useState<SettingsSection | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const toolIterationRef = useRef<number>(0);
  const MAX_TOOL_ITERATIONS = 10;
  const [sidebarWidth, setSidebarWidth] = useState(205); // 20% reduction from the previous 256px default
  const chatInputFocusHandlerRef = useRef<(() => void) | null>(null);

  const toggleLogsTooltip = useTooltipTrigger('Toggle the application logs panel for debugging');
  const isResizingRef = useRef(false);
  const mainSidebarRef = useRef<HTMLDivElement>(null);
  const { addToast } = useToast();
  useAppUpdater(isElectron);
  const isMaximized = useWindowState(isElectron);
  const instrumentationApi = useInstrumentation();
  const { log: instrumentationLog, performance: performanceMonitor, hooks: hookRegistry } = instrumentationApi;
  const instrumentationStateRef = useRef({
    view: 'chat' as View,
    isLogPanelVisible: false,
    isCommandPaletteOpen: false,
    isResponding: false,
    activeSessionId: undefined as string | undefined,
    modelsLoaded: 0,
  });
  const lastLoadedModelsSignatureRef = useRef<string | null>(null);
  const lastPersistedConfigSignatureRef = useRef<string | null>(null);
  const persistConfigTimeoutRef = useRef<number | null>(null);
  const pendingConfigRef = useRef<Config | null>(null);
  const pendingConfigSignatureRef = useRef<string | null>(null);

  // Decoupled session state: lightweight index for sidebar + lazy-loaded active session with LRU cache
  const [sessionSummaries, setSessionSummaries] = useState<ChatSessionSummary[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [isLoadingActiveSession, setIsLoadingActiveSession] = useState<boolean>(false);
  const sessionCacheRef = useRef<Map<string, ChatSession>>(new Map());
  const sessionSaveTimersRef = useRef<Map<string, number>>(new Map());
  const pendingSessionSavesRef = useRef<Map<string, ChatSession>>(new Map());
  const sessionLoadSeqRef = useRef<number>(0);

  // Derived state from config
  const sessions = sessionSummaries;
  const activeSessionId = config?.activeSessionId;
  const activeSessionSummary = useMemo(
    () => sessionSummaries.find(s => s.id === activeSessionId) || null,
    [sessionSummaries, activeSessionId],
  );
  const activeSessionIdRef = useRef<string | undefined>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const activeSessionRef = useRef<ChatSession | null>(activeSession);
  activeSessionRef.current = activeSession;
  const selectedProviderIdRef = useRef<string | undefined>(config?.selectedProviderId);
  selectedProviderIdRef.current = config?.selectedProviderId;
  const providers = config?.providers || [];
  const selectedProviderId = config?.selectedProviderId;
  const activeProvider = providers.find(p => p.id === selectedProviderId) || null;

  const cacheSession = useCallback((session: ChatSession) => {
    const cache = sessionCacheRef.current;
    if (cache.has(session.id)) {
      cache.delete(session.id);
    }
    cache.set(session.id, session);

    if (cache.size > MAX_CACHED_SESSIONS) {
      for (const key of cache.keys()) {
        if (key !== activeSessionIdRef.current && !pendingSessionSavesRef.current.has(key)) {
          cache.delete(key);
          if (cache.size <= MAX_CACHED_SESSIONS) break;
        }
      }
    }
  }, []);

  const persistSession = useCallback((session: ChatSession, immediate = false) => {
    const existingTimer = sessionSaveTimersRef.current.get(session.id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      sessionSaveTimersRef.current.delete(session.id);
    }

    if (immediate) {
      pendingSessionSavesRef.current.delete(session.id);
      void saveSessionToStore(session);
      return;
    }

    pendingSessionSavesRef.current.set(session.id, session);
    const timerId = window.setTimeout(() => {
      sessionSaveTimersRef.current.delete(session.id);
      const pending = pendingSessionSavesRef.current.get(session.id);
      if (pending) {
        pendingSessionSavesRef.current.delete(session.id);
        void saveSessionToStore(pending);
      }
    }, 300);
    sessionSaveTimersRef.current.set(session.id, timerId);
  }, []);

  const flushAllPendingSessionSaves = useCallback(() => {
    sessionSaveTimersRef.current.forEach(timerId => window.clearTimeout(timerId));
    sessionSaveTimersRef.current.clear();
    pendingSessionSavesRef.current.forEach(session => {
      void saveSessionToStore(session);
    });
    pendingSessionSavesRef.current.clear();
  }, []);

  const applySessionUpdate = useCallback((updatedSession: ChatSession, immediateSave = false) => {
    cacheSession(updatedSession);
    const nextSummary = toSessionSummary(updatedSession);
    setSessionSummaries(prev => {
      const idx = prev.findIndex(s => s.id === updatedSession.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = nextSummary;
        return next;
      }
      return [...prev, nextSummary];
    });
    if (activeSessionIdRef.current === updatedSession.id) {
      activeSessionRef.current = updatedSession;
      setActiveSession(updatedSession);
    }
    persistSession(updatedSession, immediateSave);
  }, [cacheSession, persistSession]);

  const getFullSession = useCallback(async (sessionId: string): Promise<ChatSession | null> => {
    const cached = sessionCacheRef.current.get(sessionId);
    if (cached) {
      cacheSession(cached);
      return cached;
    }
    const loaded = await loadSessionById(sessionId, selectedProviderIdRef.current || 'ollama');
    if (loaded) {
      cacheSession(loaded);
    }
    return loaded;
  }, [cacheSession]);
  const shortcutSettings = useMemo<ShortcutSettings>(() => ensureShortcutSettings(config?.shortcuts), [config?.shortcuts]);
  const appShortcutMap = useMemo(() => {
    const map = new Map<string, ShortcutActionId>();
    SHORTCUT_DEFINITIONS.forEach(def => {
      const key = getEffectiveShortcut(shortcutSettings, def.id, 'app');
      if (key) {
        map.set(key, def.id);
      }
    });
    return map;
  }, [shortcutSettings]);
  const globalRegistrations = useMemo(() => getGlobalShortcutRegistrations(shortcutSettings), [shortcutSettings]);
  const globalRegistrationSignatureRef = useRef('');

  useEffect(() => {
    instrumentationStateRef.current = {
      view,
      isLogPanelVisible,
      isCommandPaletteOpen,
      isResponding,
      activeSessionId,
      modelsLoaded: models.length,
    };
  }, [view, isLogPanelVisible, isCommandPaletteOpen, isResponding, activeSessionId, models.length]);

  useEffect(() => {
    instrumentationLog('info', 'Primary view changed', { view });
  }, [view, instrumentationLog]);

  useEffect(() => {
    if (!hookRegistry) {
      return;
    }

    const viewHookId = hookRegistry.register<{ view: View }, View>({
      id: 'app:set-view',
      description: 'Switches the primary application view.',
      handler: ({ args }) => {
        const targetView = args?.view;
        if (!['chat', 'projects', 'api', 'settings', 'info'].includes(targetView)) {
          throw new Error(`Invalid view requested: ${String(targetView)}`);
        }
        setView(targetView as View);
        return targetView as View;
      },
    });

    const snapshotHookId = hookRegistry.register<void, typeof instrumentationStateRef.current>({
      id: 'app:get-state',
      description: 'Returns a snapshot of the primary UI state for diagnostics.',
      handler: () => instrumentationStateRef.current,
    });

    const toggleLogsHookId = hookRegistry.register({
      id: 'app:toggle-logs',
      description: 'Toggles the log panel visibility.',
      handler: () => {
        setIsLogPanelVisible(prev => !prev);
      },
    });

    return () => {
      hookRegistry.unregister(viewHookId);
      hookRegistry.unregister(snapshotHookId);
      hookRegistry.unregister(toggleLogsHookId);
    };
  }, [hookRegistry]);

  const registerChatInputFocusHandler = useCallback((handler: (() => void) | null) => {
    chatInputFocusHandlerRef.current = handler;
  }, []);

  const openSettings = useCallback((section?: SettingsSection | null) => {
    setTargetSettingsSection(section ?? null);
    setView('settings');
  }, []);

  const handleThemeToggle = useCallback(() => {
    setConfig(currentConfig => {
      if (!currentConfig) return null;
      const newTheme = currentConfig.theme === 'light' ? 'dark' : 'light';
      logger.info(`Theme toggled to ${newTheme}.`);
      return { ...currentConfig, theme: newTheme };
    });
  }, []);

  const handleNewChat = useCallback(() => {
    instrumentationLog('debug', 'Starting new chat session');
    setConfig(c => (c ? { ...c, activeSessionId: undefined } : null));
    setView('chat');
  }, [instrumentationLog]);

  const performShortcutAction = useCallback((actionId: ShortcutActionId) => {
    switch (actionId) {
      case 'toggleCommandPalette':
        setPaletteAnchorRect(null);
        setIsCommandPaletteOpen(prev => !prev);
        break;
      case 'openSettings':
        openSettings();
        break;
      case 'startNewChat':
        handleNewChat();
        setTimeout(() => chatInputFocusHandlerRef.current?.(), 150);
        break;
      case 'focusChatInput':
        setView('chat');
        setTimeout(() => chatInputFocusHandlerRef.current?.(), 50);
        break;
      case 'toggleLogsPanel':
        setIsLogPanelVisible(prev => !prev);
        break;
      case 'toggleTheme':
        handleThemeToggle();
        break;
      case 'showChatView':
        setView('chat');
        break;
      case 'showProjectsView':
        setView('projects');
        break;
      case 'showApiView':
        setView('api');
        break;
      case 'showInfoView':
        setView('info');
        break;
      default:
        break;
    }
  }, [handleThemeToggle, handleNewChat, openSettings]);

  // Effect for one-time app initialization and loading lean settings + lightweight session index
  useEffect(() => {
    logger.info('App initializing...');
    const loadInitialConfig = async () => {
      logger.debug('Loading initial config.');
      const defaultConfig: Config = { 
        providers: DEFAULT_PROVIDERS,
        selectedProviderId: 'ollama',
        theme: 'dark',
        themeOverrides: {
            light: {},
            dark: {},
            scale: 100,
            density: 'normal',
        },
        logToFile: false,
        allowPrerelease: false,
        autoCheckForUpdates: true,
        pythonProjectsPath: '',
        nodejsProjectsPath: '',
        webAppsPath: '',
        javaProjectsPath: '',
        delphiProjectsPath: '',
        projects: [],
        apiRecentPrompts: [],
        predefinedPrompts: [],
        systemPrompts: [],
        shortcuts: getDefaultShortcutSettings(),
      };

      let loadedConfig: Config = defaultConfig;
      let legacyBrowserSessions: ChatSession[] = [];
      let configNeedsPersist = false;

      if (window.electronAPI) {
        setIsElectron(true);
        window.electronAPI.getVersion().then(setAppVersion);
        logger.info('Electron environment detected.');
        const savedSettings = await window.electronAPI.getSettings();
        if (savedSettings) {
          logger.info('Loaded settings from file.');
          const { sessions: _legacyElectronSessions, ...restSettings } = savedSettings as any;
          loadedConfig = { ...defaultConfig, ...restSettings, projects: restSettings.projects || [] };
        } else {
          logger.info('No settings file found, using defaults.');
          configNeedsPersist = true;
        }
      } else {
        logger.info('Running in browser environment.');
        const localSettings = localStorage.getItem('llm_config');
        if (localSettings) {
          try {
            const savedSettings = JSON.parse(localSettings);
            logger.info('Loaded settings from localStorage.');
            if (Array.isArray(savedSettings.sessions) && savedSettings.sessions.length > 0) {
              legacyBrowserSessions = savedSettings.sessions;
              configNeedsPersist = true;
            }
            const { sessions: _stripped, ...restSettings } = savedSettings;
            loadedConfig = { ...defaultConfig, ...restSettings, projects: restSettings.projects || [] };
          } catch (e) {
             logger.error("Failed to parse local settings, using defaults.");
          }
        }
      }

      // MIGRATION LOGIC from old provider structure
      const oldConf = loadedConfig as any;
      if (!loadedConfig.providers || loadedConfig.providers.length === 0 || oldConf.provider) {
          logger.info('Migrating old provider configuration to new structure.');
          const newProviders = [...DEFAULT_PROVIDERS];
          let newSelectedId = 'ollama';

          if (oldConf.provider === 'LMStudio') newSelectedId = 'lmstudio';
          else if (oldConf.provider === 'OpenAI') newSelectedId = 'openai';
          else if (oldConf.provider === 'Google Gemini') newSelectedId = 'google-gemini';
          else if (oldConf.provider === 'Custom' && oldConf.baseUrl) {
              const customProvider: LLMProviderConfig = {
                  id: 'custom-migrated',
                  name: 'Custom (Migrated)',
                  baseUrl: oldConf.baseUrl,
                  type: 'openai-compatible',
                  isCustom: true,
              };
              newProviders.push(customProvider);
              newSelectedId = 'custom-migrated';
          }
          
          loadedConfig.providers = newProviders;
          loadedConfig.selectedProviderId = newSelectedId;
          delete oldConf.provider;
          delete oldConf.baseUrl;
          configNeedsPersist = true;
      }

      loadedConfig.shortcuts = ensureShortcutSettings(loadedConfig.shortcuts);

      const fallbackProviderId = loadedConfig.selectedProviderId || 'ollama';
      let summaries: ChatSessionSummary[];
      if (legacyBrowserSessions.length > 0) {
        summaries = await importLegacySessionsToStore(legacyBrowserSessions, fallbackProviderId);
      } else {
        summaries = await listSessionSummaries(fallbackProviderId);
      }

      if (!configNeedsPersist) {
        lastPersistedConfigSignatureRef.current = JSON.stringify(loadedConfig);
      }

      setSessionSummaries(summaries);
      setConfig(loadedConfig);
      logger.setConfig({ logToFile: loadedConfig.logToFile });
      logger.info(`Runtime mode after config load: ${window.electronAPI ? 'Electron bridge available' : 'Browser fallback / no Electron bridge'}. Loaded ${summaries.length} session summary record(s).`);
    };
    loadInitialConfig();
  }, []);

  // Lazy-load the active session's full transcript from cache or disk on demand
  useEffect(() => {
    if (!config) return;

    if (!activeSessionId) {
      activeSessionRef.current = null;
      setActiveSession(null);
      setIsLoadingActiveSession(false);
      return;
    }

    const cached = sessionCacheRef.current.get(activeSessionId);
    if (cached) {
      cacheSession(cached);
      activeSessionRef.current = cached;
      setActiveSession(cached);
      setIsLoadingActiveSession(false);
      return;
    }

    const loadSeq = ++sessionLoadSeqRef.current;
    setIsLoadingActiveSession(true);

    void loadSessionById(activeSessionId, config.selectedProviderId || 'ollama')
      .then(loaded => {
        if (sessionLoadSeqRef.current !== loadSeq) return;
        if (loaded) {
          cacheSession(loaded);
          activeSessionRef.current = loaded;
          setActiveSession(loaded);
        } else {
          activeSessionRef.current = null;
          setActiveSession(null);
        }
      })
      .catch(err => {
        if (sessionLoadSeqRef.current !== loadSeq) return;
        logger.error(`Failed to load session ${activeSessionId}: ${err}`);
        activeSessionRef.current = null;
        setActiveSession(null);
      })
      .finally(() => {
        if (sessionLoadSeqRef.current === loadSeq) {
          setIsLoadingActiveSession(false);
        }
      });
  }, [activeSessionId, config !== null, cacheSession]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      flushAllPendingSessionSaves();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushAllPendingSessionSaves();
    };
  }, [flushAllPendingSessionSaves]);
  
  // Effect to apply the theme class to the document.
  useEffect(() => {
    if (!config) return;
    if (config.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    logger.debug(`Theme set to: ${config.theme}`);
  }, [config?.theme]);
  
  // Effect to apply theme overrides as CSS variables.
  useEffect(() => {
    const styleElement = document.getElementById('theme-overrides') || document.createElement('style');
    styleElement.id = 'theme-overrides';

    const overrides = config?.themeOverrides;
    const activeTheme = config?.theme || 'dark';
    
    if (overrides) {
        const themeSpecificOverrides = activeTheme === 'dark' ? overrides.dark : overrides.light;
        const css = `
        :root {
          ${themeSpecificOverrides?.chatBg ? `--chat-bg-color: ${themeSpecificOverrides.chatBg};` : ''}
          ${themeSpecificOverrides?.userMessageBg ? `--user-message-bg-color: ${themeSpecificOverrides.userMessageBg};` : ''}
          ${themeSpecificOverrides?.userMessageColor ? `--user-message-text-color: ${themeSpecificOverrides.userMessageColor};` : ''}
          ${themeSpecificOverrides?.assistantMessageBg ? `--assistant-message-bg-color: ${themeSpecificOverrides.assistantMessageBg};` : ''}
          ${themeSpecificOverrides?.assistantMessageColor ? `--assistant-message-text-color: ${themeSpecificOverrides.assistantMessageColor};` : ''}
          ${overrides.fontFamily ? `--chat-font-family: ${overrides.fontFamily};` : ''}
          ${overrides.fontSize ? `--chat-font-size: ${overrides.fontSize}px;` : ''}
        }
      `;
      styleElement.innerHTML = css;
      document.head.appendChild(styleElement);
      logger.debug(`Applied custom theme overrides for ${activeTheme} mode.`);
    } else {
      styleElement.innerHTML = ''; // Clear styles if no overrides
      logger.debug('No theme overrides to apply.');
    }
  }, [config?.themeOverrides, config?.theme]);

  // Effect to apply application scale (zoom).
  useEffect(() => {
    const scale = config?.themeOverrides?.scale || 100;
    const factor = scale / 100;
    
    // Clear the non-standard CSS zoom property to avoid conflicts
    (document.documentElement.style as any).zoom = '';
    
    // Use native Electron zoom for perfect coordinate and layout consistency
    if (window.electronAPI?.setZoomFactor) {
        window.electronAPI.setZoomFactor(factor);
    }
    
    logger.debug(`Application scale set to: ${scale}%`);
  }, [config?.themeOverrides?.scale]);

  // Effect to apply control density (with brief scoped transition only on user changes).
  const hasAppliedInitialDensityRef = useRef(false);
  useEffect(() => {
      const density = config?.themeOverrides?.density || 'normal';
      const rootEl = document.documentElement;
      const previousDensity = rootEl.getAttribute('data-density');
      let transitionTimer: number | undefined;

      if (hasAppliedInitialDensityRef.current && previousDensity !== density) {
          rootEl.classList.add('density-transitioning');
          transitionTimer = window.setTimeout(() => {
              rootEl.classList.remove('density-transitioning');
          }, 250);
      }

      rootEl.setAttribute('data-density', density);
      hasAppliedInitialDensityRef.current = true;
      logger.debug(`Application density set to: ${density}`);

      return () => {
          if (transitionTimer !== undefined) {
              window.clearTimeout(transitionTimer);
          }
      };
  }, [config?.themeOverrides?.density]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const shortcut = eventToShortcut(event);
      if (!shortcut) return;
      const actionId = appShortcutMap.get(shortcut);
      if (!actionId) return;
      const target = event.target as HTMLElement;
      const isEditable = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isEditable && !allowsTypingContext(actionId)) {
        return;
      }
      event.preventDefault();
      performShortcutAction(actionId);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [appShortcutMap, performShortcutAction]);

  useEffect(() => {
    if (!isElectron || !window.electronAPI) return;
    const handler = (actionId: ShortcutActionId) => {
      performShortcutAction(actionId);
    };
    window.electronAPI.onShortcutTriggered(handler);
    return () => {
      window.electronAPI?.removeShortcutTriggeredListener();
    };
  }, [isElectron, performShortcutAction]);

  useEffect(() => {
    if (!isElectron || !window.electronAPI) return;
    const signature = JSON.stringify(globalRegistrations);
    if (signature === globalRegistrationSignatureRef.current) {
      return;
    }
    globalRegistrationSignatureRef.current = signature;
    let cancelled = false;
    window.electronAPI
      .registerGlobalShortcuts(globalRegistrations)
      .then(results => {
        if (cancelled || !results) return;
        results.forEach(result => {
          if (!result.success) {
            const label = SHORTCUT_DEFINITION_MAP[result.actionId]?.label || result.actionId;
            const accelerator = result.accelerator || 'shortcut';
            const errorDetail = result.error ? ` ${result.error}` : '';
            addToast({
              type: 'error',
              message: `Failed to register ${accelerator} for ${label}.${errorDetail}`,
              duration: 5000,
            });
          }
        });
      })
      .catch(error => {
        if (!cancelled) {
          addToast({ type: 'error', message: `Global shortcut registration failed: ${error instanceof Error ? error.message : String(error)}` });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isElectron, globalRegistrations, addToast]);

  // Effect to persist config changes.
  useEffect(() => {
    if (!config) {
      if (persistConfigTimeoutRef.current !== null) {
        window.clearTimeout(persistConfigTimeoutRef.current);
        persistConfigTimeoutRef.current = null;
      }
      pendingConfigRef.current = null;
      pendingConfigSignatureRef.current = null;
      return;
    }

    const signature = JSON.stringify(config);
    if (signature === lastPersistedConfigSignatureRef.current) {
      return;
    }

    pendingConfigRef.current = config;
    pendingConfigSignatureRef.current = signature;

    if (persistConfigTimeoutRef.current !== null) {
      window.clearTimeout(persistConfigTimeoutRef.current);
    }

    persistConfigTimeoutRef.current = window.setTimeout(() => {
      if (!pendingConfigRef.current || !pendingConfigSignatureRef.current) {
        return;
      }

      if (window.electronAPI) {
        window.electronAPI.saveSettings(pendingConfigRef.current);
      } else {
        localStorage.setItem('llm_config', pendingConfigSignatureRef.current);
      }

      lastPersistedConfigSignatureRef.current = pendingConfigSignatureRef.current;

      persistConfigTimeoutRef.current = null;
    }, 400);

    return () => {
      if (persistConfigTimeoutRef.current !== null) {
        window.clearTimeout(persistConfigTimeoutRef.current);
        persistConfigTimeoutRef.current = null;
      }
    };
  }, [config]);

  useEffect(() => {
    return () => {
      if (persistConfigTimeoutRef.current !== null) {
        window.clearTimeout(persistConfigTimeoutRef.current);
        persistConfigTimeoutRef.current = null;
      }

      if (
        pendingConfigRef.current &&
        pendingConfigSignatureRef.current &&
        pendingConfigSignatureRef.current !== lastPersistedConfigSignatureRef.current
      ) {
        if (window.electronAPI) {
          window.electronAPI.saveSettings(pendingConfigRef.current);
        } else {
          localStorage.setItem('llm_config', pendingConfigSignatureRef.current);
        }

        lastPersistedConfigSignatureRef.current = pendingConfigSignatureRef.current;
      }
    };
  }, []);

    // System stats, app updates, and window state are now handled by extracted hooks:
    // useSystemStats, useAppUpdater, useWindowState (see imports above)


  const handleConfigChange = useCallback((incomingConfig: Config) => {
    logger.info('Configuration change requested.');

    const { sessions: importedLegacySessions, ...leanIncoming } = incomingConfig;
    const normalizedConfig: Config = {
      ...leanIncoming,
      shortcuts: ensureShortcutSettings(incomingConfig.shortcuts),
    };

    if (Array.isArray(importedLegacySessions) && importedLegacySessions.length > 0) {
      const fallbackProviderId = normalizedConfig.selectedProviderId || 'ollama';
      void importLegacySessionsToStore(importedLegacySessions, fallbackProviderId).then(updatedSummaries => {
        setSessionSummaries(updatedSummaries);
      });
    }

    setConfig(currentConfig => {
      if (!currentConfig) return normalizedConfig;

      const oldProvider = currentConfig.providers?.find(p => p.id === currentConfig.selectedProviderId);
      const newProvider = normalizedConfig.providers?.find(p => p.id === normalizedConfig.selectedProviderId);

      const needsModelReload = !oldProvider || !newProvider ||
        newProvider.id !== oldProvider.id ||
        newProvider.baseUrl !== oldProvider.baseUrl ||
        (newProvider.apiKeyName && normalizedConfig.apiKeys?.[newProvider.apiKeyName] !== currentConfig.apiKeys?.[newProvider.apiKeyName]);

      if (needsModelReload) {
        logger.info('Provider, Base URL, or API Key changed. Reloading models.');
        setView('chat');
        return { ...normalizedConfig, activeSessionId: undefined };
      }

      return { ...currentConfig, ...normalizedConfig };
    });

    logger.setConfig({ logToFile: normalizedConfig.logToFile });
  }, []);
  
  const handleProviderChange = useCallback((providerId: string) => {
    instrumentationLog('info', 'Provider change requested', { providerId });
    setConfig(c => {
        if (!c || c.selectedProviderId === providerId) return c;

        logger.info(`Provider changed to ${providerId} from status bar.`);
        setView('chat');
        return {
            ...c,
            selectedProviderId: providerId,
            activeSessionId: undefined,
        };
    });
  }, [instrumentationLog]);

  const loadModels = useCallback(async (provider: LLMProviderConfig, apiKeys: Config['apiKeys']): Promise<boolean> => {
    setIsLoadingModels(true);
    setError(null);
    const sampleId = performanceMonitor?.startSample('load-models') ?? null;
    const startedAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    let success = false;
    instrumentationLog('info', 'Loading models', { providerId: provider.id });
    try {
      const fetchedModels = await fetchModels(provider, apiKeys);
      setModels(fetchedModels);
      success = true;
    } catch (err) {
      const errorMessage = err instanceof LLMServiceError ? err.message : 'An unexpected error occurred.';
      instrumentationLog('error', 'Failed to load models', {
        providerId: provider.id,
        error: errorMessage,
      });
      setError(errorMessage);
      setModels([]);
    } finally {
      const finishedAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      const duration = finishedAt - startedAt;
      if (performanceMonitor && sampleId) {
        performanceMonitor.recordMetric(sampleId, {
          name: 'loadModels',
          duration,
          entryType: 'custom',
          timestamp: Date.now(),
          detail: { providerId: provider.id, success },
        });
        performanceMonitor.finishSample(sampleId, {
          providerId: provider.id,
          success,
        });
      }
      setIsLoadingModels(false);
    }
    return success;
  }, [performanceMonitor, instrumentationLog]);

  const hasConfig = config !== null;
  const apiKeys = config?.apiKeys;
  const activeProviderApiKey = activeProvider?.apiKeyName ? apiKeys?.[activeProvider.apiKeyName] ?? '' : '';
  const activeProviderSignature = useMemo(() => {
    if (!activeProvider) return 'none';
    return [
      activeProvider.id,
      activeProvider.baseUrl,
      activeProvider.type,
      activeProvider.apiKeyName || '',
      activeProviderApiKey,
    ].join('|');
  }, [
    activeProvider?.id,
    activeProvider?.baseUrl,
    activeProvider?.type,
    activeProvider?.apiKeyName,
    activeProviderApiKey,
  ]);

  useEffect(() => {
    const viewRequiresModels = view === 'chat' || view === 'api';

    if (!hasConfig) {
      lastLoadedModelsSignatureRef.current = null;
      return;
    }

    if (!viewRequiresModels) {
      return;
    }

    if (!activeProvider) {
      setError("Provider configuration not loaded. Please select a provider in Settings.");
      setModels([]);
      lastLoadedModelsSignatureRef.current = null;
      return;
    }

    if (lastLoadedModelsSignatureRef.current === activeProviderSignature) {
      return;
    }

    const run = async () => {
      const wasSuccessful = await loadModels(activeProvider, apiKeys);
      lastLoadedModelsSignatureRef.current = wasSuccessful ? activeProviderSignature : null;
    };

    void run();
  }, [
    view,
    hasConfig,
    activeProvider,
    activeProviderSignature,
    loadModels,
    apiKeys,
  ]);
  
  const handleSelectSession = useCallback((sessionId: string) => {
    setConfig(c => (c ? { ...c, activeSessionId: sessionId } : null));
    setView('chat');
  }, []);

  const handleDeleteSession = useCallback((sessionId: string) => {
    const timer = sessionSaveTimersRef.current.get(sessionId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      sessionSaveTimersRef.current.delete(sessionId);
    }
    pendingSessionSavesRef.current.delete(sessionId);
    sessionCacheRef.current.delete(sessionId);

    setSessionSummaries(prev => {
      const next = prev.filter(s => s.id !== sessionId);
      if (activeSessionIdRef.current === sessionId) {
        const nextActiveId = next.length > 0 ? next[0].id : undefined;
        setConfig(c => (c ? { ...c, activeSessionId: nextActiveId } : null));
      }
      return next;
    });

    void deleteSessionsFromStore([sessionId]);
  }, []);

  const handleDeleteMultipleSessions = useCallback((sessionIds: string[]) => {
    const idSet = new Set(sessionIds);
    sessionIds.forEach(id => {
      const timer = sessionSaveTimersRef.current.get(id);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        sessionSaveTimersRef.current.delete(id);
      }
      pendingSessionSavesRef.current.delete(id);
      sessionCacheRef.current.delete(id);
    });

    setSessionSummaries(prev => {
      const next = prev.filter(s => !idSet.has(s.id));
      if (activeSessionIdRef.current && idSet.has(activeSessionIdRef.current)) {
        const nextActiveId = next.length > 0 ? next[0].id : undefined;
        setConfig(c => (c ? { ...c, activeSessionId: nextActiveId } : null));
      }
      return next;
    });

    void deleteSessionsFromStore(sessionIds);
  }, []);

  const handleRenameSession = useCallback((sessionId: string, newName: string) => {
    setSessionSummaries(prev => prev.map(s => (s.id === sessionId ? { ...s, name: newName } : s)));
    const cached = sessionCacheRef.current.get(sessionId);
    if (cached) {
      applySessionUpdate({ ...cached, name: newName }, true);
    } else {
      void getFullSession(sessionId).then(loaded => {
        if (loaded) {
          applySessionUpdate({ ...loaded, name: newName }, true);
        }
      });
    }
  }, [applySessionUpdate, getFullSession]);

  const [streamingDrafts, setStreamingDrafts] = useState<Record<string, string>>({});

  const streamingDraftBufferRef = useRef<Record<string, { pending: string; timeoutId: ReturnType<typeof setTimeout> | null }>>({});

  const commitStreamingDraft = useCallback((sessionId: string, chunk: string) => {
      if (!chunk) {
          return;
      }
      setStreamingDrafts(prev => {
          const existing = prev[sessionId] || '';
          const combined = existing + chunk;
          if (combined === existing) {
              return prev;
          }
          return { ...prev, [sessionId]: combined };
      });
  }, []);

  const flushStreamingDraftBuffer = useCallback((sessionId: string) => {
      const buffer = streamingDraftBufferRef.current[sessionId];
      if (!buffer) return;

      if (buffer.timeoutId !== null) {
          clearTimeout(buffer.timeoutId);
          buffer.timeoutId = null;
      }

      if (buffer.pending) {
          const pending = buffer.pending;
          buffer.pending = '';
          commitStreamingDraft(sessionId, pending);
      }

      delete streamingDraftBufferRef.current[sessionId];
  }, [commitStreamingDraft]);

  const appendStreamingDraft = useCallback((sessionId: string, contentChunk: string) => {
      if (!contentChunk) return;

      let buffer = streamingDraftBufferRef.current[sessionId];
      if (!buffer) {
          buffer = { pending: '', timeoutId: null };
          streamingDraftBufferRef.current[sessionId] = buffer;
      }

      buffer.pending += contentChunk;

      if (buffer.timeoutId === null) {
          buffer.timeoutId = setTimeout(() => {
              buffer.timeoutId = null;
              const pending = buffer.pending;
              buffer.pending = '';
              if (pending) {
                  commitStreamingDraft(sessionId, pending);
              }

              if (!streamingDraftBufferRef.current[sessionId]?.pending) {
                  delete streamingDraftBufferRef.current[sessionId];
              }
          }, 24);
      }
  }, [commitStreamingDraft]);

  const clearStreamingDraft = useCallback((sessionId: string) => {
      const buffer = streamingDraftBufferRef.current[sessionId];
      if (buffer) {
          if (buffer.timeoutId !== null) {
              clearTimeout(buffer.timeoutId);
          }
          delete streamingDraftBufferRef.current[sessionId];
      }

      setStreamingDrafts(prev => {
          if (!(sessionId in prev)) {
              return prev;
          }
          const next = { ...prev };
          delete next[sessionId];
          return next;
      });
  }, []);

  const updateSessionMessages = useCallback((sessionId: string, messages: ChatMessage[], immediateSave = true) => {
      const existing =
        sessionCacheRef.current.get(sessionId) ||
        (activeSessionRef.current?.id === sessionId ? activeSessionRef.current : null);
      if (!existing) {
          return;
      }
      const updatedSession: ChatSession = {
          ...existing,
          messages,
          updatedAt: Date.now(),
      };
      applySessionUpdate(updatedSession, immediateSave);
  }, [applySessionUpdate]);

  const generateSessionName = useCallback(async (session: ChatSession) => {
      if (!config || !config.providers) return;
      
      const providerForSession = config.providers.find(p => p.id === session.providerId);
      if (!providerForSession) {
          logger.error(`Cannot generate session name: Provider with ID ${session.providerId} not found.`);
          return;
      }

      const conversation = session.messages
          .filter(m => ['user', 'assistant'].includes(m.role) && m.content)
          .slice(0, 2) // Base title on first exchange
          .map(m => {
            let contentString = '';
            if (typeof m.content === 'string') {
                contentString = m.content;
            } else if (Array.isArray(m.content)) {
                // Find the first text part and use its content.
                const textPart = m.content.find((p): p is ChatMessageContentPartText => p.type === 'text');
                contentString = textPart ? textPart.text : '[image]';
            }
            return `${m.role}: ${contentString}`;
          })
          .join('\n');

      if (!conversation.trim()) {
        logger.warn(`Cannot generate session name for session ${session.id}: no conversation content found.`);
        return;
      }

      const prompt = `${SESSION_NAME_PROMPT}\n\n---\n\nConversation:\n${conversation}`;
      
      try {
          logger.info(`Generating session title for session ${session.id}`);
          const messagesForCompletion: ChatMessage[] = [{ role: 'user', content: prompt }];
          const title = await generateTextCompletion(providerForSession, config.apiKeys, session.modelId, messagesForCompletion);
          const cleanedTitle = title.trim().replace(/^"|"$/g, '');
          if (cleanedTitle) {
            handleRenameSession(session.id, cleanedTitle);
            logger.info(`Session ${session.id} renamed to: "${cleanedTitle}"`);
          }
      } catch (e) {
          logger.error(`Failed to generate session name: ${e}`);
      }
  }, [config, handleRenameSession]);

  const handleManualGenerateSessionName = useCallback(async (sessionId: string) => {
    const sessionToRename = await getFullSession(sessionId);
    if (sessionToRename) {
      logger.info(`Manually triggered name generation for session: ${sessionToRename.name}`);
      void generateSessionName(sessionToRename);
    } else {
      logger.warn(`Could not find session with id ${sessionId} to generate name.`);
    }
  }, [getFullSession, generateSessionName]);

  const handleSelectModel = useCallback((modelId: string) => {
    if (!config || !config.selectedProviderId) return;
    logger.info(`Model selected for new chat: ${modelId}`);

    const savedConfig = config.modelConfigs?.[modelId];
    const targetModel = models.find(m => m.id === modelId);
    const modelContextLen = targetModel?.details?.context_length;

    const newSession: ChatSession = {
        id: `session_${Date.now()}`,
        name: 'New Chat',
        modelId: modelId,
        providerId: config.selectedProviderId,
        messages: [{ role: 'system', content: DEFAULT_SYSTEM_PROMPT }],
        systemPromptId: null,
        generationConfig: {
            temperature: savedConfig?.temperature ?? 0.8,
            topK: savedConfig?.topK ?? 40,
            topP: savedConfig?.topP ?? 0.9,
            maxTokens: savedConfig?.maxTokens ?? modelContextLen,
            maxContext: savedConfig?.maxContext ?? modelContextLen,
            enableThinking: savedConfig?.enableThinking,
            thinkingBudget: savedConfig?.thinkingBudget,
        },
        projectId: null,
        agentToolsEnabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
    activeSessionIdRef.current = newSession.id;
    applySessionUpdate(newSession, true);
    setConfig(c => (c ? { ...c, activeSessionId: newSession.id } : null));
    setView('chat');
  }, [config, models, applySessionUpdate]);

  const handleNewChatWithProject = useCallback((projectId: string) => {
    if (!config || !config.selectedProviderId || models.length === 0) return;
    const project = config.projects?.find(p => p.id === projectId);
    if (!project) return;

    const defaultModelId = models[0].id;
    const savedConfig = config.modelConfigs?.[defaultModelId];
    const targetModel = models.find(m => m.id === defaultModelId);
    const modelContextLen = targetModel?.details?.context_length;

    logger.info(`Creating new chat with context from project: ${project.name}`);
    const newSession: ChatSession = {
        id: `session_${Date.now()}`,
        name: `Chat about ${project.name}`,
        modelId: defaultModelId, // Default to first available model
        providerId: config.selectedProviderId,
        messages: [{ role: 'system', content: DEFAULT_SYSTEM_PROMPT }],
        systemPromptId: null,
        generationConfig: {
            temperature: savedConfig?.temperature ?? 0.8,
            topK: savedConfig?.topK ?? 40,
            topP: savedConfig?.topP ?? 0.9,
            maxTokens: savedConfig?.maxTokens ?? modelContextLen,
            maxContext: savedConfig?.maxContext ?? modelContextLen,
            enableThinking: savedConfig?.enableThinking,
            thinkingBudget: savedConfig?.thinkingBudget,
        },
        projectId: project.id,
        agentToolsEnabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
    activeSessionIdRef.current = newSession.id;
    applySessionUpdate(newSession, true);
    setConfig(c => (c ? { ...c, activeSessionId: newSession.id } : null));
    setView('chat');
  }, [config, models, applySessionUpdate]);
  
  const handleStopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsResponding(false);
      setRetrievalStatus('idle');
      setPendingToolCalls(null);
      if (activeSessionIdRef.current) {
          clearStreamingDraft(activeSessionIdRef.current);
      }
      logger.info('User requested to stop generation.');
    }
  }, [clearStreamingDraft]);
  
  const handleSetSessionSystemPrompt = useCallback((systemPromptId: string | null) => {
    const currentSession = activeSessionRef.current;
    if (!config || !currentSession) return;

    const systemPrompt = config.systemPrompts?.find(sp => sp.id === systemPromptId);
    const newSystemContent = systemPrompt ? systemPrompt.content : DEFAULT_SYSTEM_PROMPT;

    const newMessages = [...currentSession.messages];
    const systemMessageIndex = newMessages.findIndex(m => m.role === 'system');

    if (systemMessageIndex > -1) {
        newMessages[systemMessageIndex] = { role: 'system', content: newSystemContent };
    } else {
        newMessages.unshift({ role: 'system', content: newSystemContent });
    }
    
    const updatedSession: ChatSession = { 
        ...currentSession, 
        messages: newMessages,
        systemPromptId: systemPromptId,
    };

    logger.info(`Set system prompt for session ${currentSession.id} to "${systemPrompt?.title || 'Default'}".`);
    applySessionUpdate(updatedSession, true);
  }, [config, applySessionUpdate]);

  const handleSetSessionGenerationConfig = useCallback((generationConfig: GenerationConfig) => {
    const currentSession = activeSessionRef.current;
    if (!currentSession) return;
    applySessionUpdate({ ...currentSession, generationConfig }, false);
  }, [applySessionUpdate]);

  const handleSaveModelDefaultConfig = useCallback((modelId: string, generationConfig: GenerationConfig) => {
    logger.info(`Saving default generation config for model ${modelId}: ${JSON.stringify(generationConfig)}`);
    setConfig(c => {
        if (!c) return null;
        return {
            ...c,
            modelConfigs: {
                ...(c.modelConfigs || {}),
                [modelId]: generationConfig,
            }
        };
    });
  }, []);
  
  const handleSetSessionAgentToolsEnabled = useCallback((enabled: boolean) => {
    const currentSession = activeSessionRef.current;
    if (!currentSession) return;
    applySessionUpdate({ ...currentSession, agentToolsEnabled: enabled }, true);
  }, [applySessionUpdate]);

  const executeToolCall = async (toolCall: ToolCall, project: CodeProject | null): Promise<any> => {
      const { name, arguments: argsStr } = toolCall.function;
      logger.info(`Executing tool: ${name} with args: ${argsStr}`);
      let args: any;
      try {
          args = JSON.parse(argsStr);
      } catch (e) {
          const parseErr = `Failed to parse arguments for tool "${name}": ${e instanceof Error ? e.message : String(e)}. Raw arguments: ${argsStr.substring(0, 200)}`;
          logger.error(parseErr);
          return parseErr;
      }

      try {
          switch(name) {
              case 'executePython':
                  if (!window.electronAPI) throw new Error("Code interpreter is only available in the desktop app.");
                  return await window.electronAPI.runPython(args.code);
              case 'listFiles':
                  if (!project) throw new Error("No active project. Cannot list files.");
                  return await window.electronAPI!.projectListFilesRecursive(project.path);
              case 'readFile': {
                  if (!project) throw new Error("No active project. Cannot read file.");
                  const fullPath = await window.electronAPI!.projectFindFile({ projectPath: project.path, fileName: args.path });
                  if (!fullPath) throw new Error(`File not found: ${args.path}`);
                  return await window.electronAPI!.readProjectFile(fullPath);
              }
              case 'writeFile': {
                  if (!project) throw new Error("No active project. Cannot write file.");
                  // The approval flow needs the original content for a diff. We must read it *before* writing.
                  const fullPath = await window.electronAPI!.projectFindFile({ projectPath: project.path, fileName: args.path }) || `${project.path}/${args.path}`;
                  let originalContent = null;
                  try {
                    originalContent = await window.electronAPI!.readProjectFile(fullPath);
                  } catch (e) {
                    // File doesn't exist, which is fine for writeFile.
                  }
                  await window.electronAPI!.writeProjectFile(fullPath, args.content);
                  return { success: true, originalContent };
              }
              case 'runTerminalCommand': {
                  if (!project) throw new Error("No active project. Cannot run terminal command.");
                  const { stdout, stderr } = await window.electronAPI!.projectRunCommand({ projectPath: project.path, command: args.command });
                  return { stdout, stderr };
              }
              default:
                  return `Error: Tool "${name}" not found.`;
          }
      } catch (e) {
          const errorMsg = e instanceof Error ? e.message : String(e);
          logger.error(`Tool execution failed for ${name}: ${errorMsg}`);
          return `Error executing tool ${name}: ${errorMsg}`;
      }
  };

  const processConversationTurn = useCallback(async (sessionId: string, messages: ChatMessage[]) => {
      if (!config) return;

      const session = await getFullSession(sessionId);
      const providerForSession = config.providers?.find(p => p.id === session?.providerId);

      if (!session || !providerForSession) {
          logger.error("Cannot process turn: Session or provider not found.");
          return;
      }

      clearStreamingDraft(sessionId);

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsResponding(true);

      const project = config.projects?.find(p => p.id === session.projectId);
      const tools = getToolsForSession(session, project, isElectron);

      const finalMessages = [...messages];
      if (tools.length > 0) {
          const toolGuidelines = `\n\n[TOOL USAGE GUIDELINES]\n- You have access to tools. Use them ONLY when absolutely necessary to fulfill the user's request.\n- If the user's request can be fulfilled without using tools (e.g. general questions, greetings, or things you already know), do NOT use tools.\n- Avoid using 'executePython' for simple calculations you can do yourself.\n- If you are unsure if a tool is needed, prioritize NOT using it.`;
          
          const systemMsgIndex = finalMessages.findIndex(m => m.role === 'system');
          if (systemMsgIndex >= 0) {
              const originalContent = finalMessages[systemMsgIndex].content;
              if (typeof originalContent === 'string') {
                  finalMessages[systemMsgIndex] = { ...finalMessages[systemMsgIndex], content: originalContent + toolGuidelines };
              }
          } else {
              finalMessages.unshift({ role: 'system', content: toolGuidelines.trim() });
          }
      }

      let accumulatedContent = '';
      let accumulatedToolCalls: ToolCall[] = [];

      await streamChatCompletion(
          providerForSession, config.apiKeys, session.modelId, finalMessages, tools.length > 0 ? tools : undefined, controller.signal,
          (chunk) => { // onChunk
              if (chunk.type === 'content') {
                  accumulatedContent += chunk.text;
                  appendStreamingDraft(sessionId, chunk.text);
              } else if (chunk.type === 'tool_calls') {
                  accumulatedToolCalls.push(...chunk.tool_calls);
              }
          },
          (err) => { // onError
             clearStreamingDraft(sessionId);
             const errorMsg: StandardChatMessage = { id: generateMessageId(), role: 'assistant', content: `Sorry, an error occurred: ${err.message}` };
             updateSessionMessages(sessionId, [...messages, errorMsg], true);
             setIsResponding(false);
          },
          (metadata) => { // onDone
              flushStreamingDraftBuffer(sessionId);
              clearStreamingDraft(sessionId);
              let lastMsg: ChatMessage;

              if (accumulatedToolCalls.length > 0) {
                  lastMsg = {
                      id: generateMessageId(),
                      role: 'assistant',
                      content: accumulatedContent || null,
                      tool_calls: accumulatedToolCalls,
                      metadata,
                  };
                  setPendingToolCalls(accumulatedToolCalls); // Trigger approval modal
              } else {
                  lastMsg = {
                      id: generateMessageId(),
                      role: 'assistant',
                      content: accumulatedContent,
                      metadata,
                  };
                   setIsResponding(false);
              }

              updateSessionMessages(sessionId, [...messages, lastMsg], true);
          },
          session.generationConfig
      );

  }, [config, getFullSession, updateSessionMessages, isElectron, appendStreamingDraft, clearStreamingDraft, flushStreamingDraftBuffer]);


  const handleToolApproval = async (approvedCalls: ToolCall[]) => {
      if (!activeSessionId || !config) return;
      
      const currentSession = await getFullSession(activeSessionId);
      if (!currentSession) return;

      // Guard against infinite tool loops
      toolIterationRef.current += 1;
      if (toolIterationRef.current > MAX_TOOL_ITERATIONS) {
          logger.error(`Tool loop exceeded maximum iterations (${MAX_TOOL_ITERATIONS}). Aborting.`);
          const errorMsg: StandardChatMessage = { id: generateMessageId(), role: 'assistant', content: `⚠️ Tool execution loop reached the maximum of ${MAX_TOOL_ITERATIONS} iterations and was stopped to prevent runaway usage. Please review the results so far and continue manually if needed.` };
          updateSessionMessages(activeSessionId, [...currentSession.messages, errorMsg], true);
          setPendingToolCalls(null);
          setIsResponding(false);
          toolIterationRef.current = 0;
          return;
      }

      setPendingToolCalls(null);
      setIsResponding(true);

      const project = config.projects?.find(p => p.id === currentSession.projectId) || null;
      
      const lastMessageBeforeApproval = currentSession.messages[currentSession.messages.length - 1] as AssistantToolCallMessage;
      const assistantContent = lastMessageBeforeApproval.content;

      const toolResults: ToolResponseMessage[] = [];

      // Update the UI immediately to show tools are running and approved/denied
      const updatedToolCallMsg: AssistantToolCallMessage = {
          id: lastMessageBeforeApproval.id || generateMessageId(),
          role: 'assistant',
          content: assistantContent,
          tool_calls: approvedCalls,
      };
      updateSessionMessages(activeSessionId, [...currentSession.messages.slice(0, -1), updatedToolCallMsg], false);
      
      let allResults = [];
      for (const call of approvedCalls) {
          let result: any;
          if (call.approved) {
              result = await executeToolCall(call, project);
          } else {
              result = "Tool execution was denied by the user.";
          }
          allResults.push({ ...call, result });
          
          toolResults.push({
              id: generateMessageId(),
              role: 'tool',
              tool_call_id: call.id,
              name: call.function.name,
              content: typeof result === 'string' ? result : JSON.stringify(result, null, 2),
          });

          // Update UI with result as it comes
          const finalToolCallMsg: AssistantToolCallMessage = {
              id: updatedToolCallMsg.id,
              role: 'assistant',
              content: assistantContent,
              tool_calls: allResults,
          };
          updateSessionMessages(activeSessionId, [...currentSession.messages.slice(0, -1), finalToolCallMsg], false);
      }
      
      const newMessages = [...currentSession.messages.slice(0, -1), { ...updatedToolCallMsg, tool_calls: allResults }, ...toolResults];
      updateSessionMessages(activeSessionId, newMessages, true);
      await processConversationTurn(activeSessionId, newMessages);
  };
  

  const handleSendMessage = useCallback(async (content: string | ChatMessageContentPart[], options?: { useRAG: boolean }) => {
    if (!config || !config.activeSessionId) return;
    toolIterationRef.current = 0; // Reset iteration counter for new user turn
    
    const sessionId = config.activeSessionId;
    const session = await getFullSession(sessionId);
    if (!session) return;

    const isFirstUserMessage = session.messages.filter(m => m.role === 'user').length === 0;

    const userMessage: StandardChatMessage = { id: generateMessageId(), role: 'user', content };
    const assistantPlaceholder: StandardChatMessage = { id: generateMessageId(), role: 'assistant', content: '' };
    const messagesWithUser = [...session.messages, userMessage];
    updateSessionMessages(sessionId, [...messagesWithUser, assistantPlaceholder], false);
    
    await processConversationTurn(sessionId, messagesWithUser);

    if (isFirstUserMessage) {
        const finalSession = sessionCacheRef.current.get(sessionId);
        if (finalSession) {
            void generateSessionName(finalSession);
        }
    }

  }, [config, getFullSession, generateSessionName, updateSessionMessages, processConversationTurn]);

  const handleInjectContentForChat = (filename: string, content: string) => {
    const formattedContent = `Here is the content of \`${filename}\` for context:\n\n\`\`\`\n${content}\n\`\`\`\n\nI have a question about this file.`;
    setPrefilledInput(formattedContent);
    if (!activeSession) {
        handleNewChat(); // Go to model selection if no chat is active
    }
    setView('chat');
    logger.info(`Injected content of ${filename} into chat input.`);
  };

  const onPrefillConsumed = () => {
    setPrefilledInput('');
  };
  
  const handleSaveApiPrompt = (prompt: string) => {
    setConfig(c => {
        if (!c) return null;
        const recent = c.apiRecentPrompts || [];
        const updatedRecent = [prompt, ...recent.filter(p => p !== prompt)].slice(0, 10);
        return { ...c, apiRecentPrompts: updatedRecent };
    });
    logger.info(`Saved API prompt to history.`);
  };

  const handleClearApiPrompts = () => {
      setConfig(c => c ? { ...c, apiRecentPrompts: [] } : null);
      logger.info('Cleared API prompt history.');
  };

  const handleRunProject = async (project: CodeProject) => {
    if (!window.electronAPI) return;
    setRunOutput({ title: `Running ${project.name}...`, stdout: 'Executing script...', stderr: '' });
    try {
        const result = await window.electronAPI.runProject(project);
        setRunOutput({ title: `Output for ${project.name}`, ...result });
        logger.info(`Ran project ${project.name}. Stdout: ${result.stdout.slice(0,100)}... Stderr: ${result.stderr}`);
    } catch (e) {
        const msg = `Failed to run project: ${e instanceof Error ? e.message : String(e)}`;
        logger.error(msg);
        setRunOutput({ title: `Error running ${project.name}`, stdout: '', stderr: msg });
    }
  };

  const handleRunCodeSnippet = useCallback(async (language: string, code: string) => {
    logger.info(`Run code snippet requested: ${language}. Electron bridge available: ${isElectron}.`);
    if (!isElectron) {
        if (language === 'python') {
            logger.info('Running Python code snippet in browser using Pyodide.');
            setRunOutput({ title: `Running Python (Pyodide)...`, stdout: 'Initializing WASM environment...', stderr: '' });
            const { result, error } = await runPythonCode(code);
            setRunOutput({ title: 'Python (Pyodide) Output', stdout: result, stderr: error || '' });
        } else {
            alert('Running code snippets in the browser is only supported for Python.');
        }
        return;
    }

    logger.info(`Running ${language} code snippet natively.`);
    let result: { stdout: string; stderr: string };
    try {
        if (language === 'python') {
            setRunOutput({ title: `Running ${language}...`, stdout: 'Executing...', stderr: '' });
            result = await window.electronAPI!.runPython(code);
        } else if (language === 'javascript') {
            setRunOutput({ title: `Running ${language}...`, stdout: 'Executing...', stderr: '' });
            result = await window.electronAPI!.runNodejs(code);
        } else if (language === 'html') {
            setRunOutput(null);
            result = await window.electronAPI!.runHtml(code);
            if (result.stderr) {
                const msg = `Failed to open HTML snippet: ${result.stderr}`;
                logger.error(msg);
                addToast({ type: 'error', message: msg, duration: 5000 });
            } else {
                logger.info('Opened HTML snippet in the default browser.');
            }
            return;
        } else {
            throw new Error(`Running snippets for language "${language}" is not supported.`);
        }
        setRunOutput({ title: `Output for ${language} snippet`, ...result });
    } catch (e) {
        const msg = `Failed to run snippet: ${e instanceof Error ? e.message : String(e)}`;
        logger.error(msg);
        setRunOutput({ title: `Error running ${language} snippet`, stdout: '', stderr: msg });
    }
  }, [isElectron, addToast]);
  
  const handleGoToSettings = () => {
    openSettings();
  };

  const handleResizeMouseMove = useCallback((e: MouseEvent) => {
    if (!isResizingRef.current) return;
    const offset = mainSidebarRef.current?.offsetWidth || 0;
    const nextWidth = clampSidebarWidth(e.clientX - offset);
    setSidebarWidth(prev => (prev === nextWidth ? prev : nextWidth));
  }, []);

  const adjustSidebarWidth = useCallback((delta: number) => {
    if (delta === 0) {
      return;
    }
    setSidebarWidth(prev => {
      const next = clampSidebarWidth(prev + delta);
      return next === prev ? prev : next;
    });
  }, []);

  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? SIDEBAR_KEYBOARD_LARGE_STEP : SIDEBAR_KEYBOARD_STEP;

      switch (event.key) {
        case 'ArrowLeft':
        case 'PageDown':
          event.preventDefault();
          adjustSidebarWidth(-step);
          break;
        case 'ArrowRight':
        case 'PageUp':
          event.preventDefault();
          adjustSidebarWidth(step);
          break;
        case 'Home':
          event.preventDefault();
          setSidebarWidth(prev => (prev === SIDEBAR_MIN_WIDTH ? prev : SIDEBAR_MIN_WIDTH));
          break;
        case 'End':
          event.preventDefault();
          setSidebarWidth(prev => (prev === SIDEBAR_MAX_WIDTH ? prev : SIDEBAR_MAX_WIDTH));
          break;
        default:
          break;
      }
    },
    [adjustSidebarWidth],
  );

  const handleResizeMouseUp = useCallback(() => {
    isResizingRef.current = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', handleResizeMouseMove);
    window.removeEventListener('mouseup', handleResizeMouseUp);
  }, [handleResizeMouseMove]);

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleResizeMouseMove);
    window.addEventListener('mouseup', handleResizeMouseUp);
  };
  
  useEffect(() => {
    return () => {
      window.removeEventListener('mousemove', handleResizeMouseMove);
      window.removeEventListener('mouseup', handleResizeMouseUp);
    };
  }, [handleResizeMouseMove, handleResizeMouseUp]);

  useEffect(() => {
    if (view !== 'settings' && targetSettingsSection !== null) {
      setTargetSettingsSection(null);
    }
  }, [view, targetSettingsSection]);

  const handleOpenFileFromPalette = (file: { path: string; name: string }) => {
    setView('projects');
    setEditingFile(file);
    // Note: This won't auto-expand the project tree, but it opens the file, which is the main goal.
  };

  const handleOpenKeyboardShortcuts = useCallback(() => {
    openSettings('shortcuts');
  }, [openSettings]);

  const openCommandPalette = (rect: DOMRect) => {
    setPaletteAnchorRect(rect);
    setIsCommandPaletteOpen(true);
  };

  const closeCommandPalette = () => {
    setIsCommandPaletteOpen(false);
  };


  const renderContent = () => {
    if (!config) {
        return <div className="flex items-center justify-center h-full text-[--text-muted]">Loading settings...</div>;
    }

    switch(view) {
        case 'settings':
            return <SettingsPanel
                config={config}
                onConfigChange={handleConfigChange}
                isElectron={isElectron}
                theme={config.theme || 'dark'}
                initialSection={targetSettingsSection}
              />;
        case 'info':
            return <InfoView theme={config.theme || 'dark'} onOpenAbout={() => setIsAboutModalOpen(true)} />;
        case 'projects':
            return <ProjectsView 
                config={config}
                onConfigChange={handleConfigChange}
                isElectron={isElectron}
                onInjectContentForChat={handleInjectContentForChat}
                onRunProject={handleRunProject}
                onNewChatWithProject={handleNewChatWithProject}
                editingFile={editingFile}
                onSetEditingFile={setEditingFile}
              />;
        case 'api':
            return <ApiView
                isElectron={isElectron}
                theme={config.theme || 'dark'}
                config={config}
                models={models}
                onSaveApiPrompt={handleSaveApiPrompt}
                onClearApiPrompts={handleClearApiPrompts}
              />;
        case 'chat':
        default:
             if (activeSessionId && (!activeSession || activeSession.id !== activeSessionId) && isLoadingActiveSession) {
                 return (
                    <div className="flex flex-col items-center justify-center h-full gap-3 text-[--text-muted] bg-[--bg-primary]">
                        <Icon name="spinner" className="w-6 h-6 text-[--accent-chat]" />
                        <span className="text-sm font-medium">Loading conversation...</span>
                    </div>
                 );
             }
             if (activeSession && activeSession.id === activeSessionId) {
                 const providerForSession = providers.find(p => p.id === activeSession.providerId) || null;
                 return (
                    <ChatView
                        session={activeSession}
                        provider={providerForSession}
                        onSendMessage={handleSendMessage}
                        isResponding={isResponding || retrievalStatus === 'retrieving'}
                        streamingDraft={streamingDrafts[activeSession.id] ?? null}
                        retrievalStatus={retrievalStatus}
                        onStopGeneration={handleStopGeneration}
                        onRenameSession={(newName) => handleRenameSession(activeSession.id, newName)}
                        theme={config.theme || 'dark'}
                        isElectron={isElectron}
                        projects={config.projects || []}
                        predefinedInput={prefilledInput}
                        onPrefillConsumed={onPrefillConsumed}
                        models={models}
                        onSelectModel={handleSelectModel}
                        predefinedPrompts={config.predefinedPrompts || []}
                        systemPrompts={config.systemPrompts || []}
                        onSetSessionSystemPrompt={handleSetSessionSystemPrompt}
                        onSetSessionGenerationConfig={handleSetSessionGenerationConfig}
                        onSetSessionAgentToolsEnabled={handleSetSessionAgentToolsEnabled}
                        onRunCodeSnippet={handleRunCodeSnippet}
                        onRegisterInputFocusHandler={registerChatInputFocusHandler}
                        onSaveModelDefaultConfig={handleSaveModelDefaultConfig}
                    />
                );
             }
             return (
                <div className="h-full overflow-y-auto bg-[--bg-secondary]">
                    <ModelSelector
                        models={models}
                        onSelectModel={handleSelectModel}
                        isLoading={isLoadingModels}
                        error={error}
                        onGoToSettings={handleGoToSettings}
                        provider={activeProvider}
                        theme={config.theme || 'dark'}
                    />
                </div>
            );
    }
  };
  
  const connectionStatus: 'connected' | 'connecting' | 'error' = isLoadingModels
      ? 'connecting'
      : error
      ? 'error'
      : 'connected';

  const statusText =
      connectionStatus === 'connecting'
      ? 'Connecting to LLM provider...'
      : connectionStatus === 'error'
      ? `Connection Error`
      : `Connected to ${activeProvider?.name}. ${models.length} model(s) available.`;

  const activeProjectId = activeSession?.projectId ?? activeSessionSummary?.projectId ?? null;
  const activeProjectName = activeProjectId
      ? config?.projects?.find(p => p.id === activeProjectId)?.name || null
      : null;
      
  return (
    <IconProvider iconSet={config?.themeOverrides?.iconSet || 'default'}>
        <div className="flex flex-row font-sans bg-[--bg-primary] h-screen overflow-hidden text-[--text-primary]">
          <div ref={mainSidebarRef} className="h-full flex-shrink-0">
            <MainSidebar 
                activeView={view} 
                onNavigate={setView} 
                theme={config?.theme || 'dark'} 
            />
          </div>

          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
              {config && <CommandPalette
                isOpen={isCommandPaletteOpen}
                onClose={closeCommandPalette}
                sessions={sessions}
                projects={config.projects || []}
                onNavigate={setView}
                onSelectSession={handleSelectSession}
                onOpenFile={handleOpenFileFromPalette}
                anchorRect={paletteAnchorRect}
                onShowKeyboardShortcuts={handleOpenKeyboardShortcuts}
              />}
              <AboutModal 
                isOpen={isAboutModalOpen} 
                onClose={() => setIsAboutModalOpen(false)} 
                version={appVersion} 
              />
              {runOutput && <RunOutputModal runOutput={runOutput} onClose={() => setRunOutput(null)} />}
              {pendingToolCalls && (
                  <ToolCallApprovalModal
                    toolCalls={pendingToolCalls}
                    onFinalize={handleToolApproval}
                    onClose={() => { setPendingToolCalls(null); setIsResponding(false); toolIterationRef.current = 0; }}
                  />
              )}
              
              {isElectron && config ? (
                <TitleBar
                    activeView={view}
                    onNavigate={setView}
                    onToggleLogs={() => setIsLogPanelVisible(!isLogPanelVisible)}
                    onToggleTheme={handleThemeToggle}
                    theme={config.theme || 'dark'}
                    onOpenCommandPalette={openCommandPalette}
                    isMaximized={isMaximized}
                />
              ) : (
                <header className="flex items-center justify-between p-[var(--space-2)] border-b border-[--border-primary] bg-[--bg-primary] sticky top-0 z-10 flex-shrink-0 h-10">
                   <div className="flex items-center gap-2 pl-2">
                        <span className="text-sm font-semibold tracking-tight">LOCAL LLM</span>
                   </div>

                  <div className="flex items-center gap-2 pr-2">
                    <div className="hidden sm:block text-xs text-[--text-muted] border border-[--border-secondary] rounded-md px-2 py-1 font-mono">
                          Cmd/Ctrl + K
                    </div>
                    <button
                      onClick={() => setIsLogPanelVisible(!isLogPanelVisible)}
                      className="p-1.5 rounded-full text-[--text-muted] hover:bg-[--bg-hover] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-[--bg-primary] focus:ring-[--border-focus]"
                      aria-label="Toggle logs panel"
                      {...toggleLogsTooltip}
                      >
                      <Icon name="fileText" className="w-4 h-4" />
                      </button>
                    <ThemeSwitcher theme={config?.theme || 'dark'} onToggle={handleThemeToggle} />
                  </div>
                </header>
              )}

              <main className="flex-1 flex overflow-hidden">
                {view === 'chat' && (
                  <>
                    <div style={{ width: `${sidebarWidth}px` }} className="flex-shrink-0 h-full">
                      <SessionSidebar
                        sessions={sessions}
                        activeSessionId={activeSessionId || null}
                        onNewChat={handleNewChat}
                        onSelectSession={handleSelectSession}
                        onDeleteSession={handleDeleteSession}
                        onDeleteMultipleSessions={handleDeleteMultipleSessions}
                        onGenerateSessionName={handleManualGenerateSessionName}
                      />
                    </div>
                    <div
                      onMouseDown={handleResizeMouseDown}
                      onKeyDown={handleResizeKeyDown}
                      className="w-1.5 flex-shrink-0 cursor-col-resize bg-[--bg-tertiary] hover:bg-[--border-focus] transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[--border-focus]"
                      aria-label="Resize sidebar"
                      aria-orientation="vertical"
                      aria-valuemin={SIDEBAR_MIN_WIDTH}
                      aria-valuemax={SIDEBAR_MAX_WIDTH}
                      aria-valuenow={sidebarWidth}
                      aria-valuetext={`${sidebarWidth} pixels`}
                      role="separator"
                      tabIndex={0}
                    ></div>
                  </>
                )}
                <div className="flex-1 overflow-hidden min-w-0">
                    {renderContent()}
                </div>
              </main>
              
              {isLogPanelVisible && <LoggingPanel onClose={() => setIsLogPanelVisible(false)} />}
              {isElectron && config && (
                  <StatusBar
                      isElectron={isElectron}
                      connectionStatus={connectionStatus}
                      statusText={statusText}
                      providers={providers}
                      selectedProviderId={selectedProviderId}
                      activeModel={activeSession?.modelId || activeSessionSummary?.modelId || null}
                      activeProject={activeProjectName}
                      models={models}
                      onSelectModel={handleSelectModel}
                      onChangeProvider={handleProviderChange}
                      version={appVersion}
                  />
              )}
          </div>
        </div>
    </IconProvider>
  );
};

const App: React.FC = () => (
  <GlobalErrorBoundary>
    <ToastProvider>
      <TooltipProvider>
        <AppContent />
        <ToastContainer />
      </TooltipProvider>
    </ToastProvider>
  </GlobalErrorBoundary>
);

export default App;
