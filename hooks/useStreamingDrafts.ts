import { useCallback, useRef, useState } from 'react';

/**
 * Manages batched per-session streaming draft text so high-frequency SSE token chunks
 * are coalesced (~24ms frames) without triggering excessive React re-renders.
 */
export function useStreamingDrafts() {
  const [streamingDrafts, setStreamingDrafts] = useState<Record<string, string>>({});
  const streamingDraftBufferRef = useRef<
    Record<string, { pending: string; timeoutId: ReturnType<typeof setTimeout> | null }>
  >({});

  const commitStreamingDraft = useCallback((sessionId: string, chunk: string) => {
    if (!chunk) return;
    setStreamingDrafts(prev => {
      const existing = prev[sessionId] || '';
      const combined = existing + chunk;
      if (combined === existing) return prev;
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
      if (!(sessionId in prev)) return prev;
      const next = { ...prev };
      delete next[sessionId];
      return next;
    });
  }, []);

  return {
    streamingDrafts,
    appendStreamingDraft,
    flushStreamingDraftBuffer,
    clearStreamingDraft,
  };
}
