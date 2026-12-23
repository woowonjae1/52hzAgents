'use client';

import * as React from 'react';
import { useState, useMemo, useCallback } from 'react';
import {
  Plus,
  Search,
  MessageSquare,
  SquarePen,
  Trash2,
  FolderGit2,
  X,
  Settings,
  Bot,
  Blocks,
  Clock3,
  FileDiff,
  Pin,
  Hand,
  FileText,
  Circle,
  ChevronDown,
  MoreHorizontal,
} from 'lucide-react';
import { ProjectList } from '@/components/layout/project-list';
import { COMMAND_PALETTE_EVENT } from '@/components/layout/command-palette';
import { useWorkspace, isDraftSessionId } from '@/lib/workspace-context';
import { useLayout } from '@/components/layout/layout-context';
import { useGitStatus } from '@/lib/use-git-status';
import { usePendingApprovals } from '@/components/chat/pending-approvals';
import { getSmartSessionTitle } from '@/components/threads/thread-list';
import { basename } from '@/components/chat/project-folder-picker';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { BadgeDot } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, InputWrapper } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Kbd } from '@/components/ui/kbd';
import { ThemeToggle } from '@/components/motion/theme-toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Hint } from '@/components/ui/hint';
import { toast } from '@/lib/toast';
import { isComposing } from '@/lib/ime';
import { cn } from '@/lib/utils';
import { isToday, isYesterday, subDays, isAfter } from 'date-fns';
import type { WorkspaceSession } from '@/lib/types';

/* -------------------------------------------------------------------------- */
/* RunningDots (ported from cdesktop RunningDots.tsx)                         */
/* -------------------------------------------------------------------------- */

export function RunningDots({
  sizeClass = 'size-1',
  colorClass = 'bg-brand',
}: {
  sizeClass?: string;
  colorClass?: string;
} = {}) {
  const dot = cn('rounded-full animate-pulse', sizeClass, colorClass);
  return (
    <div className="flex items-center gap-[2px] shrink-0" aria-label="Agent running">
      <span className={dot} style={{ animationDelay: '0ms' }} />
      <span className={dot} style={{ animationDelay: '180ms' }} />
      <span className={dot} style={{ animationDelay: '360ms' }} />
    </div>
  );
}

const formatRelativeElapsed = (timestamp?: number | string | null): string => {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 60) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
};

const PINNED_STORAGE_KEY = '52hz_pinned_sessions_v1';

function loadPinnedSessionIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

function savePinnedSessionIds(ids: Set<string>): void {
  try {
    localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore storage errors
  }
}

interface GroupedSessions {
  needsAttention: WorkspaceSession[];
  running: WorkspaceSession[];
  pinned: WorkspaceSession[];
  today: WorkspaceSession[];
  yesterday: WorkspaceSession[];
  lastWeek: WorkspaceSession[];
  older: WorkspaceSession[];
}

export function WorkbenchSidebarContent() {
  const {
    sessions,
    agents,
    currentSessionId,
    setCurrentSessionId,
    lastMessageBySession,
    activeSessionIds,
    renameSession,
    updateSession,
    activeProjectDir,
    setActiveProjectDir,
  } = useWorkspace();

  const {
    viewMode,
    setViewMode,
    isMobile,
    openMobileDetail,
    openSettings,
    openNewThread,
    activeRightTab,
    setActiveRightTab,
  } = useLayout();
  const { status: gitStatus } = useGitStatus(currentSessionId);
  const { pendingSessionIds } = usePendingApprovals();

  const gitDiffCount = gitStatus?.files?.length || 0;
  const gitAdditions = gitStatus?.additions;
  const gitDeletions = gitStatus?.deletions;

  const [searchQuery, setSearchQuery] = useState('');
  const [sessionFilter, setSessionFilter] = useState<'all' | 'running' | 'review'>('all');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const renameFromMenu = React.useRef(false);
  const cancelRename = React.useRef(false);
  const [editingTitle, setEditingTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => loadPinnedSessionIds());
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  const onlineAgentsCount = useMemo(() => agents.filter((a) => a.status === 'online').length, [agents]);

  React.useEffect(() => {
    setPinnedIds(loadPinnedSessionIds());
  }, []);

  const togglePinSession = useCallback((sessionId: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      savePinnedSessionIds(next);
      return next;
    });
  }, []);

  const toggleSection = useCallback((key: string) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const validSessions = useMemo(() => sessions
    .filter((session) => session.status !== 'deleted' && session.status !== 'archived')
    .sort((a, b) => (b.lastEventAt || 0) - (a.lastEventAt || 0)), [sessions]);

  // Grouped into cdesktop's smart status buckets + chronological buckets
  const grouped = useMemo<GroupedSessions>(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = validSessions.filter((s) => {
      if (!query) return true;
      const title = getSmartSessionTitle(s, lastMessageBySession[s.sessionId]);
      return title.toLowerCase().includes(query);
    });

    const now = new Date();
    const sevenDaysAgo = subDays(now, 7);

    const res: GroupedSessions = {
      needsAttention: [],
      running: [],
      pinned: [],
      today: [],
      yesterday: [],
      lastWeek: [],
      older: [],
    };

    for (const session of filtered) {
      const isRunning = activeSessionIds.has(session.sessionId);
      const needsHand = pendingSessionIds.has(session.sessionId);
      const isPinned = pinnedIds.has(session.sessionId);

      if (needsHand) {
        res.needsAttention.push(session);
        continue;
      }
      if (isRunning) {
        res.running.push(session);
        continue;
      }
      if (isPinned) {
        res.pinned.push(session);
        continue;
      }

      const time = session.lastEventAt
        ? new Date(session.lastEventAt)
        : session.createdAt
        ? new Date(session.createdAt)
        : new Date(0);

      if (isToday(time)) {
        res.today.push(session);
      } else if (isYesterday(time)) {
        res.yesterday.push(session);
      } else if (isAfter(time, sevenDaysAgo)) {
        res.lastWeek.push(session);
      } else {
        res.older.push(session);
      }
    }

    return res;
  }, [validSessions, searchQuery, lastMessageBySession, activeSessionIds, pendingSessionIds, pinnedIds]);

  const handleCommitRename = useCallback(async (sessionId: string, originalTitle: string) => {
    const trimmed = editingTitle.trim();
    setEditingSessionId(null);
    if (cancelRename.current) {
      cancelRename.current = false;
      return;
    }
    if (!trimmed || trimmed === originalTitle) return;
    try {
      await renameSession(sessionId, trimmed);
    } catch {
      toast.error('Failed to rename session');
    }
  }, [editingTitle, renameSession]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await updateSession(deleteTarget.id, { status: 'deleted' });
      if (currentSessionId === deleteTarget.id) {
        setCurrentSessionId(null);
      }
      toast.success('Session deleted');
    } catch {
      toast.error('Failed to delete session');
    } finally {
      setDeleteTarget(null);
    }
  }, [deleteTarget, updateSession, currentSessionId, setCurrentSessionId]);

  // Ported from cdesktop WorkspaceSummary.tsx
  const renderSessionItem = (session: WorkspaceSession) => {
    const isSelected = session.sessionId === currentSessionId && viewMode === 'threads';
    const isRunning = activeSessionIds.has(session.sessionId);
    const hasPendingApproval = pendingSessionIds.has(session.sessionId);
    const isPinned = pinnedIds.has(session.sessionId);
    const isDraft = isDraftSessionId(session.sessionId);
    const title = getSmartSessionTitle(session, lastMessageBySession[session.sessionId]);
    const isEditing = editingSessionId === session.sessionId;

    // Show live git diff stats on the active session (like cdesktop WorkspaceSummary)
    const isCurrentSession = session.sessionId === currentSessionId;
    const filesChanged = isCurrentSession && gitDiffCount > 0 ? gitDiffCount : undefined;
    const linesAdded = isCurrentSession && gitDiffCount > 0 ? gitAdditions : undefined;
    const linesRemoved = isCurrentSession && gitDiffCount > 0 ? gitDeletions : undefined;
    const hasChanges = filesChanged !== undefined && filesChanged > 0;
    const elapsed = formatRelativeElapsed(session.lastEventAt || session.createdAt);
    const showSecondRow = hasChanges || (!activeProjectDir && Boolean(session.workingDir));

    return (
      <div
        key={session.sessionId}
        data-session-summary={session.sessionId}
        tabIndex={isEditing ? -1 : 0}
        aria-current={isSelected ? 'page' : undefined}
        aria-label={title}
        role="group"
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
        onClick={() => {
          if (isEditing) return;
          setCurrentSessionId(session.sessionId);
          setViewMode('threads');
          if (isMobile) openMobileDetail();
        }}
        className={cn(
          'group relative overflow-hidden rounded-lg transition-colors cursor-pointer select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          isSelected
            ? 'bg-selection text-selection-foreground'
            : 'text-foreground-muted hover:bg-surface-sidebar-hover hover:text-foreground'
        )}
      >
        <div className="flex w-full flex-col text-left px-2.5 py-2">
          <div className={cn('flex min-w-0 items-center gap-2', !isEditing && 'pr-6')}>
            <span className="inline-flex size-3.5 items-center justify-center shrink-0">
              {hasPendingApproval ? (
                <Hand className="size-3.5 text-status-warning" />
              ) : isRunning ? (
                <RunningDots sizeClass="size-[3px]" colorClass="bg-selection-foreground" />
              ) : isPinned ? (
                <Pin className="size-3 text-brand rotate-45" />
              ) : (
                <Circle
                  className={cn(
                    'size-2',
                    isSelected
                      ? 'text-brand fill-brand'
                      : 'text-foreground-extra-muted opacity-45'
                  )}
                />
              )}
            </span>

            {isEditing ? (
              <input
                type="text"
                aria-label="Session title"
                value={editingTitle}
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                onChange={(e) => setEditingTitle(e.target.value)}
                onBlur={() => handleCommitRename(session.sessionId, title)}
                onKeyDown={(event) => {
                  if (isComposing(event) || (event.key !== 'Enter' && event.key !== 'Escape')) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const row = event.currentTarget.closest('[data-session-summary]');
                  cancelRename.current = event.key === 'Escape';
                  event.currentTarget.blur();
                  requestAnimationFrame(() => row?.querySelector<HTMLButtonElement>('[data-slot="dropdown-menu-trigger"]')?.focus());
                }}
                onClick={(e) => e.stopPropagation()}
                className="w-full bg-surface3 px-1.5 py-0.5 rounded text-xs text-foreground outline-hidden border border-primary/40 font-normal"
              />
            ) : (
              <span
                title={title}
                className={cn(
                  'min-w-0 flex-1 text-[13px] tracking-tight truncate',
                  isSelected ? 'font-medium text-foreground' : 'font-normal'
                )}
              >
                {title}
              </span>
            )}
          </div>

          {/* Secondary Metadata Row (cdesktop WorkspaceSummary stats + elapsed + folder) */}
          {!isEditing && showSecondRow && (
            <div className="flex w-full items-center gap-1.5 text-[10px] h-4 mt-0.5 pl-5 text-foreground-extra-muted">
              {session.workingDir && (
                <span className="truncate max-w-[90px] font-mono opacity-80">
                  {basename(session.workingDir)}
                </span>
              )}
              {!isRunning && (
                <span className="min-w-0 flex-1 truncate opacity-75">
                  {isDraft ? 'Draft' : elapsed}
                </span>
              )}
              {isRunning && <span className="flex-1" />}

              {hasChanges && (
                <span className="shrink-0 text-right flex items-center gap-1 font-mono">
                  <FileText className="size-2.5" />
                  <span>{filesChanged}</span>
                  {linesAdded !== undefined && (
                    <span className="text-status-success font-medium">+{linesAdded}</span>
                  )}
                  {linesRemoved !== undefined && (
                    <span className="text-status-danger font-medium">-{linesRemoved}</span>
                  )}
                </span>
              )}
            </div>
          )}
        </div>

        {!isEditing && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={'Actions for ' + title} onClick={(event) => event.stopPropagation()}
                className={cn(
                  'absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted',
                  !isSelected && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(pointer:coarse)]:opacity-100',
                )}>
                <MoreHorizontal aria-hidden className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={5} collisionPadding={12} className="w-44"
              onClick={(event) => event.stopPropagation()}
              onCloseAutoFocus={(event) => {
                if (!renameFromMenu.current) return;
                renameFromMenu.current = false;
                event.preventDefault();
              }}>
              <DropdownMenuItem onSelect={() => togglePinSession(session.sessionId)}>
                <Pin /> {isPinned ? 'Unpin session' : 'Pin session'}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => {
                renameFromMenu.current = true;
                setEditingSessionId(session.sessionId);
                setEditingTitle(title);
              }}>
                <SquarePen /> Rename
              </DropdownMenuItem>
              <DropdownMenuSeparator className="mx-0" />
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleteTarget({ id: session.sessionId, title })}>
                <Trash2 /> Delete session
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    );
  };

  const renderSection = (
    key: string,
    label: string,
    items: WorkspaceSession[],
    badge?: React.ReactNode
  ) => {
    if (items.length === 0) return null;
    const isCollapsed = Boolean(collapsedSections[key]);
    return (
      <div className="space-y-0.5">
        <button
          type="button"
          onClick={() => toggleSection(key)}
          className="group w-full flex items-center justify-between px-2 py-0.5 text-xs font-medium text-foreground-extra-muted hover:text-foreground transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <span>{label}</span>
            {badge}
          </span>
          <ChevronDown
            className={cn(
              'size-3 opacity-0 group-hover:opacity-100 transition-transform',
              isCollapsed && '-rotate-90 opacity-70'
            )}
          />
        </button>
        {!isCollapsed && items.map(renderSessionItem)}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-sidebar text-foreground select-none">
      {/* ── Top Controls: New Task & Primary Destinations ── */}
      <div className="space-y-3 px-3 pb-3 pt-2 shrink-0">
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => void openNewThread()}
          className="h-9 w-full justify-between gap-2 rounded-lg px-3 text-[13px] font-semibold"
        >
          <span className="flex items-center gap-2">
            <Plus className="size-4 shrink-0" />
            <span>New Session</span>
          </span>
          <Kbd className="h-4 min-w-4 border-primary-foreground/20 bg-primary-foreground/10 px-1 text-primary-foreground">C</Kbd>
        </Button>

        <nav aria-label="Session views" className="grid grid-cols-3 items-stretch gap-0.5 rounded-lg bg-surface3/60 p-1">
          {([
            ['all', 'All', 0],
            ['running', 'Running', grouped.running.length],
            ['review', 'Review', grouped.needsAttention.length],
          ] as const).map(([id, label, count]) => {
            const selected = !activeProjectDir && viewMode === 'threads' && sessionFilter === id;
            return (
              <Button key={id} type="button" variant="ghost" size="sm" aria-pressed={selected}
                title={id === 'all' ? 'All sessions' : undefined}
                aria-label={id === 'all' ? 'All sessions' : label + (count ? ' (' + count + ')' : '')}
                className={cn('h-7 min-w-0 gap-1 rounded-md px-1 text-xs', selected && 'bg-background text-primary shadow-2xs hover:bg-background hover:text-primary')}
                onClick={() => {
                  setSearchQuery('');
                  setSessionFilter(id);
                  setActiveProjectDir(null);
                  setViewMode('threads');
                }}>
                <span className="truncate">{label}</span>
                {count > 0 && <span className={cn('shrink-0 text-[10px] tabular-nums text-muted-foreground', id === 'review' && 'text-status-warning')}>{count}</span>}
              </Button>
            );
          })}
        </nav>
        {/* Search Input Box */}
        {!activeProjectDir && <InputWrapper variant="sm" className="gap-1.5 border-border bg-background px-2 shadow-none focus-within:border-ring">
          <Search aria-hidden className="size-3.5" />
          <Input
            type="text"
            variant="sm"
            placeholder="Search sessions…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="min-w-0"
          />
          {searchQuery && (
            <Button
              type="button"
              variant="ghost"
              mode="icon"
              size="sm"
              aria-label="Clear session search"
              onClick={() => setSearchQuery('')}
              className="size-5"
            >
              <X className="size-3" />
            </Button>
          )}
        </InputWrapper>}
      </div>

      <ProjectList />
      <div aria-label={activeProjectDir ? undefined : "Sessions"} className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2 pt-2 no-scrollbar">
        {!activeProjectDir && <div className="space-y-3">
        {sessionFilter !== 'all' ? (
          (sessionFilter === 'review' ? grouped.needsAttention : grouped.running).length ? (
            <div className="space-y-0.5">
              {(sessionFilter === 'review' ? grouped.needsAttention : grouped.running).map(renderSessionItem)}
            </div>
          ) : (
            <p className="px-2 py-3 text-xs text-muted-foreground">
              {sessionFilter === 'review' ? 'No approvals waiting.' : 'No sessions running.'}
            </p>
          )
        ) : Object.values(grouped).every((items) => items.length === 0) ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            {searchQuery.trim() ? 'No matching sessions.' : 'No active sessions yet.'}
          </p>
        ) : (
          <>
            {renderSection(
              'needsAttention',
              'Awaiting approval',
              grouped.needsAttention,
              <span className="px-1.5 py-0.2 rounded-full bg-brand/15 text-brand font-mono text-[9px]">
                {grouped.needsAttention.length}
              </span>
            )}
            {renderSection(
              'running',
              'Running',
              grouped.running,
              <RunningDots sizeClass="size-[3px]" colorClass="bg-brand" />
            )}
            {renderSection('pinned', 'Pinned', grouped.pinned)}
            {renderSection('today', 'Today', grouped.today)}
            {renderSection('yesterday', 'Yesterday', grouped.yesterday)}
            {renderSection('lastWeek', 'Previous 7 Days', grouped.lastWeek)}
            {renderSection('older', 'Older', grouped.older)}
          </>
        )}
        </div>}
      </div>

      <div className="shrink-0 border-t border-border px-0.5 py-2.5">
        <nav aria-label="Workbench destinations" className="px-2.5 pb-1">
          <button
            type="button"
            onClick={() => {
              setViewMode('home');
              if (isMobile) openMobileDetail();
            }}
            className={cn(
              'group flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              viewMode === 'home'
                ? 'border-selection-border bg-selection text-selection-foreground'
                : 'border-transparent text-foreground-muted hover:bg-surface-sidebar-hover hover:text-foreground'
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="size-3.5 text-foreground-muted group-hover:text-foreground shrink-0 transition-colors" />
              <span className="truncate">Agent Team</span>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-3xs font-medium tabular-nums text-foreground-muted">
              <BadgeDot aria-hidden className={onlineAgentsCount > 0 ? 'text-status-success' : 'text-foreground-extra-muted opacity-45'} />
              <span>{onlineAgentsCount} online</span>
            </span>
          </button>
        </nav>

        <div className="flex items-center gap-1 px-3 text-muted-foreground">
          <button aria-label="Workspace Settings" onClick={openSettings}
            className="flex flex-1 items-center gap-2 rounded-lg px-2 py-2 text-[13px] hover:bg-surface-sidebar-hover">
            <Settings className="size-4" /> Settings
          </button>
          <Hint label="Command palette">
            <button aria-label="Command Palette (Ctrl+K)" className="rounded-md p-2 hover:bg-surface-sidebar-hover"
              onClick={() => window.dispatchEvent(new Event(COMMAND_PALETTE_EVENT))}>
              <Search className="size-4" />
            </button>
          </Hint>
          <ThemeToggle className="size-8 rounded-md hover:bg-surface-sidebar-hover" iconClassName="size-4" />
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete Session"
        description={`Are you sure you want to delete "${deleteTarget?.title}"? All session history will be archived.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
