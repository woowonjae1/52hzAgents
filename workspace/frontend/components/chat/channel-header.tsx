'use client';

import { useState, useRef, useEffect } from 'react';
import {
  MessageSquare,
  Crown,
  FolderGit2,
  PanelRight,
  MoreHorizontal,
  Download,
  GitFork,
  X,
  Search,
  SquarePen,
  ChevronRight,
  CircleAlert,
} from 'lucide-react';
import { SessionAgentSettings } from './session-agent-settings';
import { Hint } from '@/components/ui/hint';
import { GitChip } from '@/components/git/git-chip';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { headerIconButtonClass } from '@/components/headers/header-chip';
import { stripTitleMentions } from '@/lib/thread-title';
import { stripAddressPrefix } from '@/lib/types';
import { isComposing } from '@/lib/ime';
import { cn } from '@/lib/utils';
import { SidebarExpandButton } from '@/components/layout/sidebar-expand-button';
import { isDraftSessionId } from '@/lib/workspace-context';
import type { WorkspaceAgent, WorkspaceSession } from '@/lib/types';
import type { GitStatus } from '@/lib/use-git-status';

function basename(pathStr: string): string {
  const parts = pathStr.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || pathStr;
}

export interface ChannelHeaderProps {
  currentSession: WorkspaceSession | null | undefined;
  onCloseTask?: () => void;
  currentSessionId: string | null;
  isDM: boolean;
  agents: WorkspaceAgent[];
  activeHeaderAgents: string[];
  workingHere: string[];
  currentSessionWorkingDir?: string | null;
  gitChannelId: string | null;
  gitStatus: GitStatus | null;
  refreshGit: () => Promise<void>;
  isStudioOpen: boolean;
  executionActive: boolean;
  attentionCount: number;
  onOpenActivity: () => void;
  filterOpen: boolean;
  filterActive: boolean;
  exporting: boolean;
  onRenameSession: (title: string) => Promise<void>;
  onResumeSession: () => void;
  onToggleFilter: () => void;
  onToggleStudio: () => void;
  onOpenProjectWorkspace: () => void;
  onExportMarkdown: () => Promise<void>;
}

export function ChannelHeader({
  currentSession,
  onCloseTask,
  currentSessionId,
  isDM,
  agents,
  activeHeaderAgents,
  workingHere,
  currentSessionWorkingDir,
  gitChannelId,
  gitStatus,
  refreshGit,
  isStudioOpen,
  executionActive,
  attentionCount,
  onOpenActivity,
  filterOpen,
  filterActive,
  exporting,
  onRenameSession,
  onResumeSession,
  onToggleFilter,
  onToggleStudio,
  onOpenProjectWorkspace,
  onExportMarkdown,
}: ChannelHeaderProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const cancelRename = useRef(false);
  const renameFromMenu = useRef(false);
  const restoreTitleFocus = useRef(false);
  const titleButtonRef = useRef<HTMLButtonElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const startEditingTitle = () => {
    if (isDM) return;
    setTitleDraft(currentSession?.title ? stripTitleMentions(currentSession.title) : '');
    setEditingTitle(true);
  };

  useEffect(() => {
    if (editingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    } else if (restoreTitleFocus.current) {
      restoreTitleFocus.current = false;
      titleButtonRef.current?.focus();
    }
  }, [editingTitle]);

  const commitTitle = async () => {
    setEditingTitle(false);
    if (cancelRename.current) {
      cancelRename.current = false;
      return;
    }
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === (currentSession?.title || '')) return;
    await onRenameSession(trimmed);
  };

  const title = isDM
    ? (currentSessionId || '').slice(3).split(',').map(stripAddressPrefix).join(' · ')
    : currentSession?.title && !['new channel', 'new session', 'untitled', 'new chat', 'untitled channel', '新频道'].includes(currentSession.title.trim().toLowerCase())
      ? stripTitleMentions(currentSession.title)
      : currentSessionId && !isDraftSessionId(currentSessionId) ? 'Session' : 'New Session';

  return (
    <header aria-label="Session toolbar" className="@container app-header session-toolbar min-h-[var(--header-height)]">
      <div className={cn(
        'grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 py-1.5',
        !onCloseTask && '@min-[40rem]:grid-cols-[minmax(0,1fr)_auto_auto]',
      )}>
        <div className="flex min-w-0 items-center gap-1.5">
          {!onCloseTask && <SidebarExpandButton />}
          {!isDM && currentSessionWorkingDir && !onCloseTask && (
            <div className="hidden min-w-0 shrink-0 items-center gap-0.5 @min-[55rem]:flex">
              <button type="button" onClick={onOpenProjectWorkspace} title={currentSessionWorkingDir}
                className="flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <FolderGit2 className="size-3.5 shrink-0" />
                <span className="max-w-28 truncate">{basename(currentSessionWorkingDir)}</span>
              </button>
              <ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
            </div>
          )}
          {isDM ? (
            <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
              <MessageSquare aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span title={title} className="truncate">{title}</span>
            </h2>
          ) : editingTitle ? (
            <input
              ref={titleInputRef}
              aria-label="Session title"
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(event) => {
                if (isComposing(event)) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  restoreTitleFocus.current = true;
                  event.currentTarget.blur();
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelRename.current = true;
                  restoreTitleFocus.current = true;
                  event.currentTarget.blur();
                }
              }}
              className="h-7 w-full min-w-0 rounded-md border border-input bg-background px-1.5 text-sm font-medium outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          ) : (
            <h2 className="min-w-0 flex-1 text-[15px] font-semibold leading-tight tracking-tight">
              <button ref={titleButtonRef} type="button" onClick={startEditingTitle} title={title}
                className={cn(
                  'block min-w-0 max-w-full rounded-md px-1 py-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  onCloseTask ? 'line-clamp-2 [overflow-wrap:anywhere]' : 'truncate',
                )}>
                {title}
              </button>
            </h2>
          )}
        </div>

        <div role="group" aria-label="Session controls" className={cn(
          'col-start-2 row-start-1 flex shrink-0 items-center gap-0.5 justify-self-end',
          !onCloseTask && '@min-[40rem]:col-start-3',
        )}>
          <Hint label="Search and filter conversation">
            <button type="button" aria-label="Search and filter conversation" aria-pressed={filterOpen || filterActive}
              onClick={onToggleFilter} className={cn(headerIconButtonClass, (filterOpen || filterActive) && 'bg-muted text-foreground')}>
              <Search className="size-4" />
            </button>
          </Hint>
          <Hint label={isStudioOpen ? 'Close session inspector' : 'Open session inspector'}>
            <button type="button" aria-label={isStudioOpen ? 'Close session inspector' : 'Open session inspector'} aria-expanded={isStudioOpen} data-inspector-toggle
              onClick={onToggleStudio} className={cn(headerIconButtonClass, 'relative', isStudioOpen && 'bg-muted text-foreground')}>
              <PanelRight className="size-4" />
              {executionActive && <span aria-hidden className="absolute right-0.5 top-0.5 size-1 rounded-full bg-primary" />}
            </button>
          </Hint>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" title="Session actions" aria-label="Session actions" className={headerIconButtonClass}>
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" collisionPadding={8} className="w-48" onCloseAutoFocus={(event) => {
              if (!renameFromMenu.current) return;
              renameFromMenu.current = false;
              event.preventDefault();
              titleInputRef.current?.focus();
            }}>
              {!isDM && <DropdownMenuItem onSelect={() => {
                renameFromMenu.current = true;
                startEditingTitle();
              }}><SquarePen /> Rename</DropdownMenuItem>}
              {currentSessionWorkingDir && (
                <DropdownMenuItem onSelect={onOpenProjectWorkspace} title={basename(currentSessionWorkingDir)}>
                  <FolderGit2 /> <span>Open project settings</span>
                </DropdownMenuItem>
              )}
              {(!isDM || currentSessionWorkingDir) && <DropdownMenuSeparator />}
              {!isDM && currentSession && !isDraftSessionId(currentSessionId) && (
                <DropdownMenuItem onSelect={onResumeSession}><GitFork /> Continue in new session</DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void onExportMarkdown()} disabled={exporting || !currentSessionId}>
                <Download /> Export as Markdown
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {onCloseTask && (
            <>
              <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
              <Hint label="Close task detail">
                <button type="button" aria-label="Close task detail" onClick={onCloseTask} className={headerIconButtonClass}>
                  <X aria-hidden className="size-4" />
                </button>
              </Hint>
            </>
          )}
        </div>

        {(currentSession || gitStatus || attentionCount > 0 || workingHere.length > 0 || isDM) && (
          <div aria-label="Session status" className={cn(
            'col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5',
            !onCloseTask && '@min-[40rem]:col-span-1 @min-[40rem]:col-start-2 @min-[40rem]:row-start-1',
          )}>
            {isDM && <span className="px-1 text-xs text-muted-foreground">Read only</span>}
            {!isDM && currentSession && (
              <SessionAgentSettings key={currentSession.sessionId} session={currentSession} agents={agents} activeCount={activeHeaderAgents.length} />
            )}
            <GitChip channelId={gitChannelId} status={gitStatus} refresh={refreshGit} />
            {currentSession?.master && (
              <span className="flex min-w-0 items-center gap-1 px-1.5 text-xs text-muted-foreground"
                title={(currentSession.orchestrationMode === 'master' ? 'Leader: ' : 'Preferred agent: ') + currentSession.master}>
                <Crown aria-hidden className="size-3 shrink-0" />
                <span className="max-w-20 truncate">{currentSession.master}</span>
              </span>
            )}
            {attentionCount > 0 ? (
              <button type="button" aria-label={attentionCount + ' awaiting review'} onClick={onOpenActivity}
                className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-status-warning hover:bg-status-muted-warning focus-visible:ring-2 focus-visible:ring-ring">
                <CircleAlert aria-hidden className="size-3.5" /> {attentionCount} <span className="hidden @min-[27rem]:inline">to review</span>
              </button>
            ) : workingHere.length > 0 && (
              <button type="button" onClick={onOpenActivity} title={workingHere.join(', ')}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs text-primary hover:bg-muted">
                <span className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
                {workingHere.length} running
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
