import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { ChatSessionSummary } from '../types';
import Icon from './Icon';
import XIcon from './icons/XIcon';
import { useTooltipTrigger } from '../hooks/useTooltipTrigger';

interface SessionSidebarProps {
  sessions: ChatSessionSummary[];
  activeSessionId: string | null;
  respondingSessionIds?: Set<string>;
  onNewChat: () => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onDeleteMultipleSessions?: (sessionIds: string[]) => void;
  onGenerateSessionName: (sessionId: string) => void;
  onTogglePinSession?: (sessionId: string) => void;
  onUpdateSessionTags?: (sessionId: string, tags: string[]) => void;
  onCollapse?: () => void;
  collapseShortcutLabel?: string | null;
}

const getSessionTime = (session: ChatSessionSummary) => {
  return session.updatedAt || session.createdAt || parseInt(session.id.replace('session_', '')) || 0;
};

const SessionSidebar: React.FC<SessionSidebarProps> = React.memo(({
  sessions,
  activeSessionId,
  respondingSessionIds,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onDeleteMultipleSessions,
  onGenerateSessionName,
  onTogglePinSession,
  onUpdateSessionTags,
  onCollapse,
  collapseShortcutLabel,
}) => {
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);
  const [editingTagsSessionId, setEditingTagsSessionId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');

  const newChatTooltip = useTooltipTrigger('Start a new conversation');
  const multiSelectTooltip = useTooltipTrigger(isSelectMode ? 'Exit select mode' : 'Select multiple conversations');
  const collapseTooltip = useTooltipTrigger(
    collapseShortcutLabel ? `Collapse chat sidebar (${collapseShortcutLabel})` : 'Collapse chat sidebar',
  );
  const generateNameTooltip = useTooltipTrigger('Generate name');
  const deleteSessionTooltip = useTooltipTrigger('Delete session');
  const navRef = useRef<HTMLElement>(null);

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const s of sessions) {
      if (Array.isArray(s.tags)) {
        for (const t of s.tags) {
          if (t.trim()) tagSet.add(t.trim());
        }
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter(session => {
      if (selectedTagFilter) {
        if (!Array.isArray(session.tags) || !session.tags.includes(selectedTagFilter)) {
          return false;
        }
      }
      if (!q) return true;
      const inName = session.name.toLowerCase().includes(q);
      const inModel = session.modelId.toLowerCase().includes(q);
      const inTags = Array.isArray(session.tags) && session.tags.some(t => t.toLowerCase().includes(q));
      const inContent = Boolean(session.searchPreview && session.searchPreview.toLowerCase().includes(q));
      return inName || inModel || inTags || inContent;
    });
  }, [sessions, searchQuery, selectedTagFilter]);

  /** Flat, sorted list of filtered sessions (newest first) */
  const sortedSessions = useMemo(() => {
    return [...filteredSessions].sort((a, b) => getSessionTime(b) - getSessionTime(a));
  }, [filteredSessions]);

  const groupedSessions = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterday = today - 86400000;
    const sevenDaysAgo = today - 7 * 86400000;
    const thirtyDaysAgo = today - 30 * 86400000;

    const groups: { title: string; items: ChatSessionSummary[] }[] = [
      { title: 'Pinned', items: [] },
      { title: 'Today', items: [] },
      { title: 'Yesterday', items: [] },
      { title: 'Previous 7 Days', items: [] },
      { title: 'Previous 30 Days', items: [] },
      { title: 'Earlier', items: [] },
    ];

    sortedSessions.forEach(session => {
      if (session.pinned) {
        groups[0].items.push(session);
        return;
      }
      const time = getSessionTime(session);
      if (time >= today) groups[1].items.push(session);
      else if (time >= yesterday) groups[2].items.push(session);
      else if (time >= sevenDaysAgo) groups[3].items.push(session);
      else if (time >= thirtyDaysAgo) groups[4].items.push(session);
      else groups[5].items.push(session);
    });

    return groups.filter(g => g.items.length > 0);
  }, [sortedSessions]);

  const toggleSelectSession = (sessionId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(filteredSessions.map(s => s.id)));
  };

  const handleDeselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    const idsArray = Array.from(selectedIds);
    if (onDeleteMultipleSessions) {
      onDeleteMultipleSessions(idsArray);
    } else {
      idsArray.forEach(id => onDeleteSession(id));
    }
    setSelectedIds(new Set());
    setIsSelectMode(false);
  };

  const handleAddTag = (session: ChatSessionSummary) => {
    if (!onUpdateSessionTags) return;
    const cleaned = tagDraft.trim().replace(/^#+/, '').toLowerCase();
    if (!cleaned) return;
    const existing = Array.isArray(session.tags) ? session.tags : [];
    if (!existing.includes(cleaned)) {
      onUpdateSessionTags(session.id, [...existing, cleaned]);
    }
    setTagDraft('');
  };

  const handleRemoveTag = (session: ChatSessionSummary, tag: string) => {
    if (!onUpdateSessionTags) return;
    const existing = Array.isArray(session.tags) ? session.tags : [];
    const next = existing.filter(t => t !== tag);
    onUpdateSessionTags(session.id, next);
    if (selectedTagFilter === tag && !sessions.some(s => s.id !== session.id && s.tags?.includes(tag))) {
      setSelectedTagFilter(null);
    }
  };

  /**
   * Keyboard navigation handler for the session list.
   */
  const handleNavKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>) => {
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
      return;
    }

    const nav = navRef.current;
    if (!nav) return;

    const sessionButtons = Array.from(
      nav.querySelectorAll<HTMLButtonElement>('[data-session-id]')
    );
    if (sessionButtons.length === 0) return;

    const currentIndex = sessionButtons.findIndex(
      btn => btn === document.activeElement || btn.parentElement?.parentElement === document.activeElement?.closest('[data-session-row]')
    );

    let handled = false;

    if (e.key === 'ArrowDown') {
      const nextIndex = currentIndex < sessionButtons.length - 1 ? currentIndex + 1 : 0;
      sessionButtons[nextIndex].focus();
      const sessionId = sessionButtons[nextIndex].getAttribute('data-session-id');
      if (sessionId && !isSelectMode) onSelectSession(sessionId);
      handled = true;
    } else if (e.key === 'ArrowUp') {
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : sessionButtons.length - 1;
      sessionButtons[prevIndex].focus();
      const sessionId = sessionButtons[prevIndex].getAttribute('data-session-id');
      if (sessionId && !isSelectMode) onSelectSession(sessionId);
      handled = true;
    } else if (e.key === 'Enter' || e.key === ' ') {
      const focused = document.activeElement as HTMLButtonElement;
      const sessionId = focused?.getAttribute('data-session-id');
      if (sessionId) {
        if (isSelectMode) {
          toggleSelectSession(sessionId);
        } else {
          onSelectSession(sessionId);
        }
        handled = true;
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      const focused = document.activeElement as HTMLButtonElement;
      const sessionId = focused?.getAttribute('data-session-id');
      if (sessionId && !isSelectMode) {
        const nextIndex = currentIndex < sessionButtons.length - 1 ? currentIndex + 1 : currentIndex - 1;
        if (nextIndex >= 0 && nextIndex < sessionButtons.length && nextIndex !== currentIndex) {
          sessionButtons[nextIndex].focus();
        }
        onDeleteSession(sessionId);
        handled = true;
      }
    } else if (e.key === 'Home') {
      sessionButtons[0]?.focus();
      handled = true;
    } else if (e.key === 'End') {
      sessionButtons[sessionButtons.length - 1]?.focus();
      handled = true;
    }

    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, [onSelectSession, onDeleteSession, isSelectMode]);

  return (
    <aside className="h-full bg-[--bg-sidebar]/80 backdrop-blur-md border-r border-[--border-primary]/70 flex flex-col select-none">
      {/* Top Action Header */}
      <div className="p-3 border-b border-[--border-primary]/40 flex-shrink-0 space-y-2">
        {onCollapse && (
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[--text-muted] pl-0.5">
              Chats
            </span>
            <button
              type="button"
              {...collapseTooltip}
              onClick={() => {
                collapseTooltip.onMouseLeave?.();
                onCollapse();
              }}
              aria-label="Collapse chat sidebar"
              className="p-1 rounded-md text-[--text-muted] hover:text-[--text-primary] hover:bg-[--bg-hover] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[--border-focus]"
            >
              <Icon name="panelLeftClose" className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex items-center gap-2">
          <button
            {...newChatTooltip}
            onClick={onNewChat}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold uppercase tracking-wider rounded-lg text-white bg-[--accent-chat] hover:opacity-90 transition-all shadow-md shadow-blue-500/20"
          >
            <Icon name="plus" className="w-4 h-4" />
            New Chat
          </button>
          {sessions.length > 0 && (
            <button
              {...multiSelectTooltip}
              onClick={() => {
                setIsSelectMode(prev => !prev);
                setSelectedIds(new Set());
              }}
              className={`p-2 rounded-lg border transition-all ${
                isSelectMode
                  ? 'bg-[--accent-chat]/20 border-[--accent-chat] text-[--accent-chat]'
                  : 'bg-[--bg-tertiary] border-[--border-secondary] text-[--text-muted] hover:text-[--text-primary] hover:bg-[--bg-hover]'
              }`}
              aria-label="Toggle multi-select"
            >
              <Icon name="clipboard" className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Search Input */}
        {sessions.length > 0 && (
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search chats & messages..."
              aria-label="Search chats and messages"
              className="w-full bg-[--bg-tertiary]/80 border border-[--border-primary] focus:border-[--border-focus] focus:outline-none rounded-lg pl-2.5 pr-7 py-1.5 text-xs text-[--text-primary] placeholder:text-[--text-muted]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[--text-muted] hover:text-[--text-primary]"
                aria-label="Clear search"
              >
                <XIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Tag Filter Chips */}
        {allTags.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {selectedTagFilter && (
              <button
                type="button"
                onClick={() => setSelectedTagFilter(null)}
                className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[--bg-tertiary] text-[--text-muted] hover:text-[--text-primary] border border-[--border-primary]"
              >
                All
              </button>
            )}
            {allTags.map(tag => {
              const isSelectedTag = selectedTagFilter === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTagFilter(isSelectedTag ? null : tag)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                    isSelectedTag
                      ? 'bg-[--accent-chat]/20 text-[--accent-chat] border-[--accent-chat]/60 font-semibold'
                      : 'bg-[--bg-tertiary]/60 text-[--text-muted] border-[--border-primary] hover:text-[--text-primary]'
                  }`}
                >
                  #{tag}
                </button>
              );
            })}
          </div>
        )}

        {/* Multi-Select Toolbar */}
        {isSelectMode && (
          <div className="p-2 rounded-lg bg-[--bg-tertiary] border border-[--border-secondary] space-y-2 text-xs">
            <div className="flex items-center justify-between font-medium text-[--text-secondary]">
              <span>{selectedIds.size} selected</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSelectAll}
                  className="text-[--accent-chat] hover:underline"
                >
                  All
                </button>
                <span className="text-[--text-muted]">|</span>
                <button
                  onClick={handleDeselectAll}
                  className="text-[--text-muted] hover:text-[--text-primary]"
                >
                  None
                </button>
              </div>
            </div>
            {selectedIds.size > 0 && (
              <button
                onClick={handleDeleteSelected}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors"
              >
                <Icon name="trash" className="w-3.5 h-3.5" />
                Delete Selected ({selectedIds.size})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Session Group List */}
      <nav
        ref={navRef}
        role="listbox"
        aria-label="Chat sessions"
        aria-activedescendant={activeSessionId ? `session-${activeSessionId}` : undefined}
        onKeyDown={handleNavKeyDown}
        className="flex-1 overflow-y-auto px-2 py-3 custom-scrollbar"
      >
        {groupedSessions.map((group) => (
          <div key={group.title} role="group" aria-label={group.title} className="mb-5 last:mb-0">
            <div className="px-2 py-1.5 flex items-center justify-between">
              <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-[--text-muted]">
                {group.title}
              </h3>
              {group.title === 'Pinned' && (
                <span className="text-[9px] font-mono text-amber-400/80">{group.items.length}</span>
              )}
            </div>
            <div className="space-y-1">
              {group.items.map((session) => {
                const isSelected = selectedIds.has(session.id);
                const isActive = activeSessionId === session.id && !isSelectMode;
                const isStreaming = Boolean(respondingSessionIds?.has(session.id));
                const isEditingTags = editingTagsSessionId === session.id;

                return (
                  <div
                    key={session.id}
                    data-session-row
                    className={`group w-full text-left rounded-xl text-sm transition-all relative overflow-hidden border ${
                      isSelected
                        ? 'border-[--accent-chat] bg-[--accent-chat]/10 text-[--text-primary]'
                        : isActive
                        ? 'border-[--border-primary] bg-[--bg-hover] text-[--text-primary]'
                        : 'border-transparent text-[--text-secondary] hover:bg-[--bg-hover]/50 hover:text-[--text-primary]'
                    }`}
                  >
                    <div className="flex items-stretch">
                      {/* Selection Checkbox in Multi-Select Mode */}
                      {isSelectMode && (
                        <div className="flex items-center pl-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectSession(session.id)}
                            className="w-4 h-4 rounded border-[--border-secondary] bg-[--bg-tertiary] text-[--accent-chat] focus:ring-[--accent-chat]"
                          />
                        </div>
                      )}

                      <button
                        id={`session-${session.id}`}
                        role="option"
                        aria-selected={isActive}
                        data-session-id={session.id}
                        onClick={() => {
                          if (isSelectMode) {
                            toggleSelectSession(session.id);
                          } else {
                            onSelectSession(session.id);
                          }
                        }}
                        className="flex flex-1 items-start gap-2.5 text-left truncate px-3 py-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[--accent-chat] focus-visible:ring-inset rounded-xl"
                      >
                        <div className={`relative mt-0.5 p-1.5 rounded-lg flex-shrink-0 ${
                          isActive
                            ? 'bg-[--accent-chat] text-white'
                            : 'bg-[--bg-tertiary] text-[--text-muted]'
                        }`}>
                          <Icon name="messageSquare" className="w-3.5 h-3.5" />
                          {isStreaming && (
                            <span
                              className="absolute -top-1 -right-1 flex h-2.5 w-2.5"
                              title="Generating response..."
                            >
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-indigo-500 border border-[--bg-sidebar]" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 truncate">
                          <div className="flex items-center gap-1 mb-0.5">
                            <span className="block font-medium truncate text-xs text-[--text-primary]" title={session.name}>
                              {session.name}
                            </span>
                            {session.pinned && (
                              <span className="text-[9px] text-amber-400 flex-shrink-0" title="Pinned">★</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-[--text-muted] font-mono uppercase tracking-wider">
                            {session.projectId && <Icon name="code" className="w-3 h-3 flex-shrink-0 text-emerald-400" />}
                            <span className="truncate">{session.modelId}</span>
                          </div>
                          {Array.isArray(session.tags) && session.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {session.tags.map(tag => (
                                <span
                                  key={tag}
                                  className="px-1 py-0.2 rounded bg-[--bg-tertiary]/80 border border-[--border-primary]/60 text-[9px] font-mono text-[--text-muted]"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </button>

                      {!isSelectMode && (
                        <div className="flex flex-col justify-center gap-0.5 pr-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                          <div className="flex items-center gap-0.5">
                            {onTogglePinSession && (
                              <button
                                type="button"
                                aria-label={session.pinned ? 'Unpin session' : 'Pin session'}
                                title={session.pinned ? 'Unpin chat' : 'Pin chat'}
                                tabIndex={-1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onTogglePinSession(session.id);
                                }}
                                className={`p-1 rounded transition-colors ${
                                  session.pinned
                                    ? 'text-amber-400 hover:bg-amber-500/15'
                                    : 'text-[--text-muted] hover:bg-[--bg-tertiary] hover:text-[--text-primary]'
                                }`}
                              >
                                <Icon name="bookmark" className="w-3 h-3" />
                              </button>
                            )}
                            {onUpdateSessionTags && (
                              <button
                                type="button"
                                aria-label="Edit session tags"
                                title="Edit tags"
                                tabIndex={-1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingTagsSessionId(prev => (prev === session.id ? null : session.id));
                                  setTagDraft('');
                                }}
                                className={`p-1 rounded transition-colors text-[10px] font-mono font-bold ${
                                  isEditingTags
                                    ? 'text-[--accent-chat] bg-[--accent-chat]/15'
                                    : 'text-[--text-muted] hover:bg-[--bg-tertiary] hover:text-[--text-primary]'
                                }`}
                              >
                                #
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            <button
                              aria-label="Generate session name"
                              {...generateNameTooltip}
                              tabIndex={-1}
                              onClick={(e) => {
                                e.stopPropagation();
                                onGenerateSessionName(session.id);
                              }}
                              className="p-1 rounded text-[--text-muted] hover:bg-[--bg-tertiary] hover:text-[--text-primary]"
                            >
                              <Icon name="sparkles" className="w-3 h-3" />
                            </button>
                            <button
                              aria-label="Delete session"
                              {...deleteSessionTooltip}
                              tabIndex={-1}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteSession(session.id);
                              }}
                              className="p-1 rounded text-[--text-muted] hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Icon name="trash" className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Inline Tag Editor */}
                    {isEditingTags && onUpdateSessionTags && (
                      <div
                        className="px-2.5 pb-2 pt-1 border-t border-[--border-primary]/40 bg-[--bg-secondary]/60 space-y-1.5"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={tagDraft}
                            onChange={e => setTagDraft(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddTag(session);
                              } else if (e.key === 'Escape') {
                                setEditingTagsSessionId(null);
                              }
                            }}
                            placeholder="Add tag & Enter..."
                            autoFocus
                            className="flex-1 bg-[--bg-primary] border border-[--border-primary] focus:border-[--border-focus] focus:outline-none rounded px-1.5 py-0.5 text-[10px] font-mono text-[--text-primary]"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddTag(session)}
                            className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[--accent-chat] text-white"
                          >
                            Add
                          </button>
                        </div>
                        {Array.isArray(session.tags) && session.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {session.tags.map(tag => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[--bg-tertiary] border border-[--border-primary] text-[9px] font-mono text-[--text-primary]"
                              >
                                #{tag}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTag(session, tag)}
                                  className="text-[--text-muted] hover:text-red-400"
                                  aria-label={`Remove tag ${tag}`}
                                >
                                  <XIcon className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isActive && (
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-[--accent-chat] rounded-r-full" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {filteredSessions.length === 0 && (
          <div className="px-4 py-8 text-center space-y-1">
            <p className="text-xs text-[--text-muted]">
              {sessions.length === 0 ? 'No recent chats' : 'No matching conversations'}
            </p>
            {(searchQuery || selectedTagFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedTagFilter(null);
                }}
                className="text-[11px] text-[--accent-chat] hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </nav>
    </aside>
  );
});

export default SessionSidebar;
