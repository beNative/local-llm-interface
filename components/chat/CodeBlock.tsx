import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { atomDark, coy } from 'react-syntax-highlighter/dist/esm/styles/prism';
import type { Theme } from '../../types';
import { logger } from '../../services/logger';
import { useTooltipTrigger } from '../../hooks/useTooltipTrigger';
import PlayIcon from '../icons/PlayIcon';
import GlobeIcon from '../icons/GlobeIcon';
import ClipboardIcon from '../icons/ClipboardIcon';
import CheckIcon from '../icons/CheckIcon';

export interface CodeBlockProps {
  language: string;
  code: string;
  theme: Theme;
  onRunCode: (language: string, code: string) => void;
}

const CODE_HIGHLIGHT_STYLE = { margin: 0, padding: '1rem', background: 'transparent' } as const;
const MAX_AUTO_HIGHLIGHT_CHARS = 40_000;
const MAX_AUTO_HIGHLIGHT_LINES = 1_200;

export const CodeBlock: React.FC<CodeBlockProps> = React.memo(({ language, code, theme, onRunCode }) => {
  const [isCopied, setIsCopied] = useState(false);
  const [isNearViewport, setIsNearViewport] = useState(false);
  const [forceHighlight, setForceHighlight] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const syntaxTheme = theme === 'dark' ? atomDark : coy;
  const isHtml = language === 'html';

  const isHugeBlock = useMemo(() => {
    if (code.length > MAX_AUTO_HIGHLIGHT_CHARS) return true;
    let lineCount = 1;
    for (let i = 0; i < code.length; i++) {
      if (code.charCodeAt(i) === 10) {
        lineCount++;
        if (lineCount > MAX_AUTO_HIGHLIGHT_LINES) return true;
      }
    }
    return false;
  }, [code]);

  useEffect(() => {
    if (isNearViewport) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(e => e.isIntersecting)) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isNearViewport]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleRun = () => {
    logger.info(`Code block action clicked: ${language} (${code.length} chars).`);
    onRunCode(language, code);
  };

  const canRun = ['python', 'javascript', 'html'].includes(language);
  const runText = language === 'html' ? 'Open in Browser' : 'Run Code';
  const RunIconComponent = language === 'html' ? GlobeIcon : PlayIcon;

  const copyTooltip = useTooltipTrigger(isCopied ? 'Copied!' : 'Copy code');
  const runTooltip = useTooltipTrigger(runText);
  const shouldHighlight = isNearViewport && (!isHugeBlock || forceHighlight);

  return (
    <div ref={containerRef} className="my-2 bg-[--code-bg] rounded-lg border border-[--border-primary] text-sm overflow-hidden not-prose">
      <div className="flex justify-between items-center gap-3 px-4 py-1.5 bg-[--bg-tertiary] border-b border-[--border-primary]">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-[--text-muted]">{language}</span>
          {isHugeBlock && !forceHighlight && (
            <button
              type="button"
              onClick={() => setForceHighlight(true)}
              className="text-[10px] px-2 py-0.5 rounded bg-[--bg-secondary] border border-[--border-primary] text-[--text-muted] hover:text-[--text-primary] transition-colors"
              title="Syntax highlighting deferred for large code block to keep scrolling smooth"
            >
              Highlight syntax
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {canRun && (
            <button
              type="button"
              {...runTooltip}
              onMouseDown={isHtml ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                logger.info(`Code block run button pressed: ${language} (${code.length} chars).`);
                handleRun();
              } : undefined}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!isHtml) {
                  logger.info(`Code block run button pressed: ${language} (${code.length} chars).`);
                  handleRun();
                }
              }}
              className={
                isHtml
                  ? 'inline-flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 border border-amber-500/40 hover:border-amber-400/60 shadow-sm cursor-pointer transition-colors'
                  : 'flex items-center gap-1 text-xs text-[--text-muted] hover:text-[--text-primary] transition-colors'
              }
            >
              <RunIconComponent className="w-4 h-4" />
              <span>{runText}</span>
            </button>
          )}
          <button
            type="button"
            {...copyTooltip}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              logger.info(`Code block copy button pressed: ${language} (${code.length} chars).`);
              handleCopy();
            }}
            className="flex items-center gap-1 text-xs text-[--text-muted] hover:text-[--text-primary] transition-colors"
          >
            {isCopied ? <CheckIcon className="w-4 h-4 text-green-500" /> : <ClipboardIcon className="w-4 h-4" />}
            <span>{isCopied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      {shouldHighlight ? (
        <SyntaxHighlighter
          style={syntaxTheme}
          language={language}
          PreTag="div"
          customStyle={CODE_HIGHLIGHT_STYLE}
        >
          {code}
        </SyntaxHighlighter>
      ) : (
        <pre className="m-0 p-4 overflow-x-auto font-mono text-[13px] leading-relaxed text-[--text-primary] bg-transparent">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
});
