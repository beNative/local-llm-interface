import React, { useEffect, useId, useState } from 'react';
import type { Theme } from '../../types';
import ClipboardIcon from '../icons/ClipboardIcon';
import CheckIcon from '../icons/CheckIcon';

interface MermaidApi {
  initialize: (config: Record<string, any>) => void;
  render: (id: string, text: string) => Promise<{ svg: string }>;
}

declare global {
  interface Window {
    mermaid?: MermaidApi;
  }
}

let mermaidLoadPromise: Promise<MermaidApi> | null = null;

const loadMermaid = (): Promise<MermaidApi> => {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Mermaid requires a browser environment.'));
  }
  if (window.mermaid) {
    return Promise.resolve(window.mermaid);
  }
  if (mermaidLoadPromise) {
    return mermaidLoadPromise;
  }

  mermaidLoadPromise = new Promise<MermaidApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './vendor/mermaid.min.js';
    script.async = true;
    script.onload = () => {
      if (window.mermaid) {
        resolve(window.mermaid);
      } else {
        mermaidLoadPromise = null;
        reject(new Error('Mermaid script loaded but window.mermaid is unavailable.'));
      }
    };
    script.onerror = () => {
      mermaidLoadPromise = null;
      reject(new Error('Failed to load local Mermaid bundle.'));
    };
    document.head.appendChild(script);
  });

  return mermaidLoadPromise;
};

export interface MermaidBlockProps {
  code: string;
  theme: Theme;
}

export const MermaidBlock: React.FC<MermaidBlockProps> = React.memo(({ code, theme }) => {
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diagram' | 'code'>('diagram');
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const renderDiagram = async () => {
      try {
        const mermaid = await loadMermaid();
        mermaid.initialize({
          startOnLoad: false,
          theme: theme === 'dark' ? 'dark' : 'default',
          securityLevel: 'strict',
        });
        const safeId = `mmd_${reactId.replace(/[^a-zA-Z0-9]/g, '')}_${Date.now()}`;
        const result = await mermaid.render(safeId, code.trim());
        if (!cancelled) {
          setSvg(result.svg);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvg(null);
          setError(err instanceof Error ? err.message : 'Unable to render Mermaid diagram.');
        }
      }
    };
    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [code, theme, reactId]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <div className="my-2 bg-[--code-bg] rounded-lg border border-[--border-primary] text-sm overflow-hidden not-prose">
      <div className="flex justify-between items-center gap-3 px-4 py-1.5 bg-[--bg-tertiary] border-b border-[--border-primary]">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-[--text-muted]">mermaid</span>
          <div className="inline-flex rounded-md bg-[--bg-secondary] border border-[--border-primary] p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                viewMode === 'diagram'
                  ? 'bg-[--accent-chat] text-white'
                  : 'text-[--text-muted] hover:text-[--text-primary]'
              }`}
            >
              Diagram
            </button>
            <button
              type="button"
              onClick={() => setViewMode('code')}
              className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                viewMode === 'code'
                  ? 'bg-[--accent-chat] text-white'
                  : 'text-[--text-muted] hover:text-[--text-primary]'
              }`}
            >
              Source
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-xs text-[--text-muted] hover:text-[--text-primary] transition-colors"
        >
          {isCopied ? <CheckIcon className="w-4 h-4 text-green-500" /> : <ClipboardIcon className="w-4 h-4" />}
          <span>{isCopied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {viewMode === 'diagram' && svg ? (
        <div
          className="p-4 overflow-x-auto flex justify-center bg-[--bg-secondary]/50 [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div>
          {viewMode === 'diagram' && error && (
            <div className="px-4 py-2 text-[11px] bg-amber-500/10 border-b border-amber-500/25 text-amber-400">
              Mermaid syntax preview unavailable ({error}). Showing source:
            </div>
          )}
          <pre className="m-0 p-4 overflow-x-auto font-mono text-[13px] leading-relaxed text-[--text-primary] bg-transparent">
            <code>{code}</code>
          </pre>
        </div>
      )}
    </div>
  );
});
