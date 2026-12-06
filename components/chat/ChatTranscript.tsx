import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Components } from 'react-markdown';
import type { ChatMessage, Model, Theme } from '../../types';
import { getMessageDomId } from '../../utils/contextAnalytics';
import BrainCircuitIcon from '../icons/BrainCircuitIcon';
import SpinnerIcon from '../icons/SpinnerIcon';
import { MemoizedChatMessage } from './ChatMessageItem';

const INITIAL_VISIBLE_MESSAGES = 24;
const HISTORY_PAGE_SIZE = 20;

export interface ChatTranscriptProps {
  sessionId: string;
  messages: ChatMessage[];
  theme: Theme;
  isResponding: boolean;
  streamingDraft: string | null;
  retrievalStatus: 'idle' | 'retrieving';
  markdownComponents: Components;
  models?: Model[];
  currentModelId?: string;
  onRunCodeSnippet: (language: string, code: string) => void;
  onEditMessage?: (sessionMessageIndex: number, newText: string) => void;
  onRegenerateMessage?: (sessionMessageIndex: number, overrideModelId?: string) => void;
  onContinueMessage?: (sessionMessageIndex: number) => void;
  onForkFromMessage?: (sessionMessageIndex: number) => void;
  onDeleteMessage?: (sessionMessageIndex: number) => void;
  scrollToMessageRequest?: { domId: string; nonce: number } | null;
}

export const ChatTranscript = React.memo<ChatTranscriptProps>(({
  sessionId,
  messages,
  theme,
  isResponding,
  streamingDraft,
  retrievalStatus,
  markdownComponents,
  models,
  currentModelId,
  onRunCodeSnippet,
  onEditMessage,
  onRegenerateMessage,
  onContinueMessage,
  onForkFromMessage,
  onDeleteMessage,
  scrollToMessageRequest,
}) => {
  const chatScrollRef = useRef<HTMLElement | null>(null);
  const isNearBottomRef = useRef(true);
  const isAutoLoadingRef = useRef(false);
  const pendingScrollRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const pendingJumpDomIdRef = useRef<string | null>(null);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_MESSAGES);
  const [highlightedDomId, setHighlightedDomId] = useState<string | null>(null);

  const visibleEntries = useMemo(
    () =>
      messages
        .map((msg, sessionIndex) => ({ msg, sessionIndex }))
        .filter(({ msg }) => msg.role !== 'system' && msg.role !== 'tool'),
    [messages],
  );

  const hiddenCount = Math.max(0, visibleEntries.length - visibleCount);
  const displayedEntries = useMemo(
    () => (hiddenCount > 0 ? visibleEntries.slice(hiddenCount) : visibleEntries),
    [visibleEntries, hiddenCount],
  );

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_MESSAGES);
    isNearBottomRef.current = true;
    pendingScrollRestoreRef.current = null;
    pendingJumpDomIdRef.current = null;
    setHighlightedDomId(null);
  }, [sessionId]);

  const scrollToDomId = useCallback((domId: string): boolean => {
    const container = chatScrollRef.current;
    if (!container) return false;
    const target = container.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(domId)}"]`);
    if (!target) return false;
    isNearBottomRef.current = false;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedDomId(domId);
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    highlightTimeoutRef.current = setTimeout(() => setHighlightedDomId(null), 1800);
    return true;
  }, []);

  useEffect(() => {
    if (!scrollToMessageRequest?.domId) return;
    const { domId } = scrollToMessageRequest;
    const targetIdx = visibleEntries.findIndex(({ msg }, idx) => getMessageDomId(msg, idx) === domId);
    if (targetIdx === -1) return;

    const currentHidden = Math.max(0, visibleEntries.length - visibleCount);
    if (targetIdx < currentHidden) {
      pendingJumpDomIdRef.current = domId;
      isNearBottomRef.current = false;
      setVisibleCount(visibleEntries.length - targetIdx + 2);
      return;
    }

    scrollToDomId(domId);
  }, [scrollToMessageRequest, visibleEntries, visibleCount, scrollToDomId]);

  useEffect(() => {
    if (!pendingJumpDomIdRef.current) return;
    const domId = pendingJumpDomIdRef.current;
    if (scrollToDomId(domId)) {
      pendingJumpDomIdRef.current = null;
    }
  }, [displayedEntries.length, scrollToDomId]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    };
  }, []);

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
  }, [sessionId, displayedEntries.length, visibleEntries.length, streamingDraft, retrievalStatus]);

  return (
    <main ref={chatScrollRef} className="flex-1 overflow-y-auto p-[var(--space-4)] space-y-[var(--space-6)]">
      {hiddenCount > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 py-2 px-3 rounded-xl bg-[--bg-secondary] border border-[--border-primary] text-xs text-[--text-muted]">
          <span>
            Showing latest {displayedEntries.length} of {visibleEntries.length} messages ({hiddenCount} older hidden for fast loading)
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
      {displayedEntries.map(({ msg, sessionIndex }, index) => {
        const absoluteIndex = hiddenCount + index;
        const isLastMessage = index === displayedEntries.length - 1;
        const messageDomId = getMessageDomId(msg, absoluteIndex);
        return (
          <MemoizedChatMessage
            key={messageDomId}
            msg={msg}
            sessionMessageIndex={sessionIndex}
            isLastVisibleMessage={isLastMessage}
            messageDomId={messageDomId}
            isHighlighted={highlightedDomId === messageDomId}
            markdownComponents={markdownComponents}
            theme={theme}
            isResponding={isLastMessage && isResponding}
            isSessionBusy={isResponding}
            streamingDraft={isLastMessage ? streamingDraft : null}
            models={models}
            currentModelId={currentModelId}
            onRunCodeSnippet={onRunCodeSnippet}
            onEditMessage={onEditMessage}
            onRegenerateMessage={onRegenerateMessage}
            onContinueMessage={onContinueMessage}
            onForkFromMessage={onForkFromMessage}
            onDeleteMessage={onDeleteMessage}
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
