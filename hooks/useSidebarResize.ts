import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 600;
const SIDEBAR_KEYBOARD_STEP = 16;
const SIDEBAR_KEYBOARD_LARGE_STEP = 48;
const SIDEBAR_WIDTH_STORAGE_KEY = 'local_llm_session_sidebar_width';

const clampSidebarWidth = (value: number) =>
  Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));

export function useSidebarResize(
  mainSidebarRef: React.RefObject<HTMLDivElement | null>,
  initialWidth = 205,
) {
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const stored = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (stored) {
        const parsed = parseInt(stored, 10);
        if (Number.isFinite(parsed)) {
          return clampSidebarWidth(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
    return clampSidebarWidth(initialWidth);
  });
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {
      // ignore storage errors
    }
  }, [sidebarWidth]);

  const handleResizeMouseMove = useCallback((e: MouseEvent) => {
    if (!isResizingRef.current) return;
    const offset = mainSidebarRef.current?.offsetWidth || 0;
    const nextWidth = clampSidebarWidth(e.clientX - offset);
    setSidebarWidth(prev => (prev === nextWidth ? prev : nextWidth));
  }, [mainSidebarRef]);

  const handleResizeMouseUp = useCallback(() => {
    isResizingRef.current = false;
    setIsResizing(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', handleResizeMouseMove);
    window.removeEventListener('mouseup', handleResizeMouseUp);
  }, [handleResizeMouseMove]);

  const handleResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    setIsResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleResizeMouseMove);
    window.addEventListener('mouseup', handleResizeMouseUp);
  }, [handleResizeMouseMove, handleResizeMouseUp]);

  const adjustSidebarWidth = useCallback((delta: number) => {
    if (delta === 0) return;
    setSidebarWidth(prev => {
      const next = clampSidebarWidth(prev + delta);
      return next === prev ? prev : next;
    });
  }, []);

  const handleResizeKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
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
    }
  }, [adjustSidebarWidth]);

  useEffect(() => {
    return () => {
      window.removeEventListener('mousemove', handleResizeMouseMove);
      window.removeEventListener('mouseup', handleResizeMouseUp);
    };
  }, [handleResizeMouseMove, handleResizeMouseUp]);

  return {
    sidebarWidth,
    isResizing,
    handleResizeMouseDown,
    handleResizeKeyDown,
  };
}
