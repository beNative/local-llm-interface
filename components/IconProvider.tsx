import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import type { IconSet } from '../types';
import type { PartialIconMap } from './iconSets/types';
import { logger } from '../services/logger';

// Expose shared React runtime once so lazy-loaded icon-set chunks don't duplicate React.
if (typeof window !== 'undefined') {
  if (!window.__LOCAL_LLM_REACT__) {
    window.__LOCAL_LLM_REACT__ = React;
  }
  if (!window.__LOCAL_LLM_JSX_RUNTIME__) {
    window.__LOCAL_LLM_JSX_RUNTIME__ = jsxRuntime;
  }
  if (!window.__LOCAL_LLM_ICON_SETS__) {
    window.__LOCAL_LLM_ICON_SETS__ = {};
  }
}

const VALID_LAZY_SETS = new Set<Exclude<IconSet, 'default'>>([
  'lucide',
  'heroicons',
  'feather',
  'fontawesome',
  'material',
]);

const pendingIconSetLoads = new Map<string, Promise<PartialIconMap | null>>();

const loadIconSetChunk = (setName: Exclude<IconSet, 'default'>): Promise<PartialIconMap | null> => {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }

  const existing = window.__LOCAL_LLM_ICON_SETS__?.[setName];
  if (existing) {
    return Promise.resolve(existing);
  }

  const inflight = pendingIconSetLoads.get(setName);
  if (inflight) {
    return inflight;
  }

  if (!VALID_LAZY_SETS.has(setName)) {
    return Promise.resolve(null);
  }

  const promise = new Promise<PartialIconMap | null>((resolve) => {
    const script = document.createElement('script');
    script.src = `./icons/${setName}.js`;
    script.async = true;
    script.onload = () => {
      pendingIconSetLoads.delete(setName);
      resolve(window.__LOCAL_LLM_ICON_SETS__?.[setName] ?? null);
    };
    script.onerror = () => {
      pendingIconSetLoads.delete(setName);
      logger.warn(`Failed to lazy-load icon set "${setName}". Falling back to default icons.`);
      resolve(null);
    };
    document.head.appendChild(script);
  });

  pendingIconSetLoads.set(setName, promise);
  return promise;
};

interface IconContextType {
  iconSet: IconSet;
  activeIconMap: PartialIconMap | null;
}

const IconContext = createContext<IconContextType>({ iconSet: 'default', activeIconMap: null });

export const useIconSet = () => useContext(IconContext);

export const IconProvider: React.FC<{ children: React.ReactNode; iconSet: IconSet }> = ({ children, iconSet }) => {
  const [loadedMap, setLoadedMap] = useState<PartialIconMap | null>(() => {
    if (iconSet === 'default' || typeof window === 'undefined') return null;
    return window.__LOCAL_LLM_ICON_SETS__?.[iconSet] ?? null;
  });

  useEffect(() => {
    if (iconSet === 'default') {
      setLoadedMap(null);
      return;
    }

    const cached = typeof window !== 'undefined' ? window.__LOCAL_LLM_ICON_SETS__?.[iconSet] : undefined;
    if (cached) {
      setLoadedMap(cached);
      return;
    }

    let cancelled = false;
    void loadIconSetChunk(iconSet).then((map) => {
      if (!cancelled) {
        setLoadedMap(map);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [iconSet]);

  const contextValue = useMemo<IconContextType>(
    () => ({ iconSet, activeIconMap: loadedMap }),
    [iconSet, loadedMap],
  );

  return <IconContext.Provider value={contextValue}>{children}</IconContext.Provider>;
};
