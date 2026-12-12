import React, { useRef } from 'react';
import Icon from './Icon';
import ThemeSwitcher from './ThemeSwitcher';
import type { Theme } from '../types';
import { useTooltipTrigger } from '../hooks/useTooltipTrigger';

type View = 'chat' | 'projects' | 'api' | 'settings' | 'info';

const TitleBarNavButton: React.FC<{
    active: boolean;
    onClick: () => void;
    children: React.ReactNode;
    view: View;
    title: string;
}> = ({ active, onClick, children, view, title }) => {
    const tooltipProps = useTooltipTrigger(title);
    return (
        <button
            onClick={onClick}
            aria-label={title}
            {...tooltipProps}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            className={`relative flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors duration-200 ${
                active
                    ? `bg-[--accent-${view}]/10 text-[--accent-${view}]`
                    : 'text-[--text-muted] hover:bg-[--bg-hover]'
            }`}
        >
            {children}
        </button>
    );
};


interface TitleBarProps {
    activeView: View;
    onNavigate: (view: View) => void;
    onToggleLogs: () => void;
    onToggleTheme: () => void;
    theme: Theme;
    onOpenCommandPalette: (rect: DOMRect) => void;
    isMaximized: boolean;
    isSessionSidebarCollapsed?: boolean;
    onToggleSessionSidebar?: () => void;
    sidebarShortcutLabel?: string | null;
}

const TitleBar: React.FC<TitleBarProps> = ({
    activeView,
    onNavigate,
    onToggleLogs,
    onToggleTheme,
    theme,
    onOpenCommandPalette,
    isMaximized,
    isSessionSidebarCollapsed = false,
    onToggleSessionSidebar,
    sidebarShortcutLabel,
}) => {
    const searchBoxRef = useRef<HTMLDivElement>(null);
    const logsTooltip = useTooltipTrigger('Toggle logs panel');
    const sidebarActionLabel = isSessionSidebarCollapsed ? 'Expand chat sidebar' : 'Collapse chat sidebar';
    const sidebarTooltip = useTooltipTrigger(
        sidebarShortcutLabel ? `${sidebarActionLabel} (${sidebarShortcutLabel})` : sidebarActionLabel,
    );

    const handleMinimize = () => window.electronAPI?.minimizeWindow();
    const handleMaximize = () => isMaximized ? window.electronAPI?.unmaximizeWindow() : window.electronAPI?.maximizeWindow();
    const handleClose = () => window.electronAPI?.closeWindow();

    const handleSearchClick = () => {
        if (searchBoxRef.current) {
            onOpenCommandPalette(searchBoxRef.current.getBoundingClientRect());
        }
    };

    return (
        <div 
            style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
            className="flex items-center justify-between h-9 bg-[--bg-primary]/90 backdrop-blur-sm border-b border-[--border-primary] flex-shrink-0"
        >
            {/* Left side: Sidebar toggle (chat view) & App title */}
            <div className="flex items-center gap-2 pl-2">
                 {activeView === 'chat' && onToggleSessionSidebar && (
                     <button
                         type="button"
                         onClick={() => {
                             sidebarTooltip.onMouseLeave?.();
                             onToggleSessionSidebar();
                         }}
                         style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                         className={`p-1.5 rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[--border-focus] ${
                             !isSessionSidebarCollapsed
                                 ? 'text-[--text-primary] bg-[--bg-hover]/70 hover:bg-[--bg-hover]'
                                 : 'text-[--text-muted] hover:text-[--text-primary] hover:bg-[--bg-hover]'
                         }`}
                         aria-label={sidebarActionLabel}
                         aria-expanded={!isSessionSidebarCollapsed}
                         {...sidebarTooltip}
                     >
                         <Icon name={isSessionSidebarCollapsed ? 'panelLeftOpen' : 'panelLeftClose'} className="w-4 h-4" />
                     </button>
                 )}
                 <span className={`text-[11px] font-bold tracking-tight text-[--text-muted]/70 select-none ${activeView === 'chat' && onToggleSessionSidebar ? '' : 'pl-1'}`}>LOCAL LLM</span>
            </div>

            {/* Center: Search / Command Palette */}
            <div 
                ref={searchBoxRef}
                onClick={handleSearchClick}
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                className="flex-grow max-w-xl mx-4"
            >
                <div className="flex items-center gap-2 px-3 py-1 bg-[--bg-tertiary] border border-[--border-secondary] rounded-md text-[--text-muted] text-sm cursor-pointer hover:bg-[--bg-hover] hover:border-[--border-focus] transition-colors">
                    <Icon name="search" className="w-4 h-4" />
                    <span>Search...</span>
                    <span className="ml-auto text-xs border border-[--border-secondary] rounded px-1.5 py-0.5 font-mono">
                        Cmd K
                    </span>
                </div>
            </div>
            
            {/* Right Side: Nav buttons and Window controls */}
            <div className="flex items-center h-full">
                <div className="w-px h-5 bg-[--border-secondary] mx-2"/>
                
                <div style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} className="flex items-center px-2">
                    <button
                        onClick={onToggleLogs}
                        className="p-2 rounded-full text-[--text-muted] hover:bg-[--bg-hover]"
                        aria-label="Toggle logs panel"
                        {...logsTooltip}
                    >
                        <Icon name="fileText" className="w-4 h-4" />
                    </button>
                    <ThemeSwitcher theme={theme} onToggle={onToggleTheme} />
                </div>
                
                {/* Window Controls */}
                <div style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} className="flex items-center h-full">
                    <button onClick={handleMinimize} className="px-4 h-full text-[--text-muted] hover:bg-[--bg-hover]">
                       <svg width="10" height="10" viewBox="0 0 10 1"><path d="M0,0.5 L10,0.5" stroke="currentColor" strokeWidth="1"/></svg>
                    </button>
                    <button onClick={handleMaximize} className="px-4 h-full text-[--text-muted] hover:bg-[--bg-hover]">
                        {isMaximized ? (
                             <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" fill="none" strokeWidth="1"><path d="m3.5,1.5 5,0 0,5" /><path d="M1.5,3.5 1.5,8.5 6.5,8.5" /></svg>
                        ) : (
                            <svg width="10" height="10" viewBox="0 0 10 10"><path d="M1.5,1.5 L8.5,1.5 L8.5,8.5 L1.5,8.5 Z" stroke="currentColor" strokeWidth="1" fill="none"/></svg>
                        )}
                    </button>
                    <button onClick={handleClose} className="px-4 h-full text-[--text-muted] hover:bg-red-600 hover:text-white">
                         <svg width="10" height="10" viewBox="0 0 10 10"><path d="M1.5,1.5 L8.5,8.5 M8.5,1.5 L1.5,8.5" stroke="currentColor" strokeWidth="1.5"/></svg>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default TitleBar;