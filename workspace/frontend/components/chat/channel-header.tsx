'use client';

import * as React from 'react';
import { useState, useRef, useEffect } from 'react';
import {
  MessageSquare,
  Crown,
  FolderGit2,
  PanelRight,
  MoreHorizontal,
  Filter,
  Download,
  Users,
  GitFork,
  SlidersHorizontal,
} from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { Hint } from '@/components/ui/hint';
import { GitChip } from '@/components/git/git-chip';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
  currentSessionId: string | null;
  isDM: boolean;
  agents: WorkspaceAgent[];
  activeHeaderAgents: string[];
  sessionParticipants: string[];
  workingHere: string[];
  currentSessionWorkingDir?: string | null;
  gitChannelId: string | null;
  gitStatus: GitStatus | null;
  refreshGit: () => Promise<void>;
  isStudioOpen: boolean;
  filterOpen: boolean;
  filterActive: boolean;
  exporting: boolean;
  onRenameSession: (title: string) => Promise<void>;
  onParticipantChange: (agentName: string, included: boolean) => void;
  onLeaderChange: (agentName: string) => void;
  onOrchestrationChange: (mode: string) => void;
  onResumeSession: () => void;
  onToggleFilter: () => void;
  onToggleStudio: () => void;
  onOpenProjectWorkspace: () => void;
  onExportMarkdown: () => Promise<void>;
}

export function ChannelHeader({
  currentSession,
  currentSessionId,
  isDM,
  agents,
  activeHeaderAgents,
  sessionParticipants,
  workingHere,
  currentSessionWorkingDir,
  gitChannelId,
  gitStatus,
  refreshGit,
  isStudioOpen,
  filterOpen,
  filterActive,
  exporting,
  onRenameSession,
  onParticipantChange,
  onLeaderChange,
  onOrchestrationChange,
  onResumeSession,
  onToggleFilter,
  onToggleStudio,
  onOpenProjectWorkspace,
  onExportMarkdown,
}: ChannelHeaderProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const titleInputRef = useRef<HTMLInputElement>(null);
  const { openAgentConnect } = useLayout();
  const agentCount = sessionParticipants.length || agents.length;

  const startEditingTitle = () => {
    if (isDM) return;
    setTitleDraft(currentSession?.title ? stripTitleMentions(currentSession.title) : '');
    setEditingTitle(true);
  };

  useEffect(() => {
    if (editingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [editingTitle]);

  const commitTitle = async () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === (currentSession?.title || '')) return;
    await onRenameSession(trimmed);
  };

  return (
    <div className="app-header app-header-fade sticky top-0 z-10 px-3.5">
      <div className="flex flex-1 items-center gap-2 lg:gap-3 min-w-0">
        <SidebarExpandButton />
        {isDM ? (
          <h2 className="text-sm font-bold tracking-tight truncate flex items-center gap-2 text-foreground">
            <MessageSquare className="size-4 text-muted-foreground" />
            <span>{currentSessionId!.slice(3).split(',').map(stripAddressPrefix).join(' · ')}</span>
            <span className="text-3xs px-2 py-0.5 rounded-full bg-surface3/80 text-muted-foreground border border-border/60 font-mono">
              read-only
            </span>
          </h2>
        ) : editingTitle ? (
          <input
            ref={titleInputRef}
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (isComposing(e)) return;
              if (e.key === 'Enter') commitTitle();
              if (e.key === 'Escape') setEditingTitle(false);
            }}
            className="text-sm font-semibold tracking-tight bg-surface2/50 border-b-2 border-border-accent px-2 py-0.5 rounded-t min-w-0 max-w-[300px] text-foreground h-7"
            autoFocus
          />
        ) : (
          <Hint label="Click to rename">
            <div className="flex min-w-0 items-center gap-2 cursor-pointer group" onClick={startEditingTitle}>
              <h2 className="truncate text-xs font-semibold tracking-tight text-foreground transition-colors group-hover:text-primary">
                {currentSession?.title && !['new channel', 'new session', 'untitled', 'new chat', 'untitled channel', '新频道'].includes(currentSession.title.trim().toLowerCase())
                  ? stripTitleMentions(currentSession.title)
                  : (currentSessionId && !isDraftSessionId(currentSessionId) ? 'Session' : 'New Session')}
              </h2>
              {currentSession?.master && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-primary/10 text-primary border border-primary/20 shrink-0"
                  title={`Master agent: ${currentSession.master}`}
                >
                  <Crown className="size-2.5" />
                  <span>{currentSession.master}</span>
                </span>
              )}
              {currentSessionWorkingDir && (
                <span className="hidden lg:inline-flex text-[11px] font-mono text-foreground-extra-muted truncate max-w-[120px]">
                  · {basename(currentSessionWorkingDir)}
                </span>
              )}
            </div>
          </Hint>
        )}

        {!isDM && currentSession && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-no-drag
                className={cn(headerIconButtonClass, 'w-auto shrink-0 gap-1.5 px-2')}
                aria-label="Manage thread agents"
                title="Manage thread agents"
              >
                <Users className="size-3.5" />
                <span className="text-2xs tabular-nums">{activeHeaderAgents.length}/{agentCount}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-48 overflow-y-auto">
              {agents.length === 0 ? (
                <DropdownMenuItem onSelect={openAgentConnect}>Connect Agent</DropdownMenuItem>
              ) : (
                <>
                  <DropdownMenuLabel>
                    Participants
                    {sessionParticipants.length === 0 && (
                      <span className="block text-2xs font-normal text-muted-foreground">Open to all agents</span>
                    )}
                  </DropdownMenuLabel>
                  {agents.map((agent) => (
                    <DropdownMenuCheckboxItem
                      key={agent.agentName}
                      checked={sessionParticipants.includes(agent.agentName)}
                      onCheckedChange={(included) => onParticipantChange(agent.agentName, included)}
                    >
                      <span className="truncate">{agent.agentName}</span>
                      <span className="ml-auto pl-3 text-2xs text-muted-foreground">{agent.status === 'online' ? 'Online' : 'Offline'}</span>
                    </DropdownMenuCheckboxItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger><Crown className="size-3.5" /> Set leader</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto">
                      <DropdownMenuRadioGroup value={currentSession.master ?? ''} onValueChange={onLeaderChange}>
                        {agents.map((agent) => (
                          <DropdownMenuRadioItem key={agent.agentName} value={agent.agentName}>
                            {agent.agentName}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <SlidersHorizontal className="size-3.5" /> Collaboration mode
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuRadioGroup value={currentSession.orchestrationMode || 'dynamic'} onValueChange={onOrchestrationChange}>
                        <DropdownMenuRadioItem value="dynamic">Automatic routing</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="master" disabled={!currentSession.master}>
                          {currentSession.master ? 'Leader-led' : 'Leader-led · set a leader first'}
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="parallel">Parallel</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <span className="ml-auto" aria-hidden />

        {!isDM && workingHere.length > 0 && (
          <div className="hidden sm:flex items-baseline gap-2 shrink min-w-0 max-w-[45%]">
            <span className="event-running inline-flex items-baseline gap-1.5 text-xs min-w-0 text-foreground-muted">
              <span className="truncate text-foreground">{workingHere.join(', ')}</span>
              <span className="shrink-0">working</span>
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <GitChip channelId={gitChannelId} status={gitStatus} refresh={refreshGit} />
        <span className="h-4 w-px bg-border/60 shrink-0 mx-0.5" aria-hidden />

        {/* Studio Panel Toggle (Diff & Terminal) */}
        <Hint label={isStudioOpen ? 'Close Studio panel' : 'Open Diff & Terminal'}>
          <button
            onClick={onToggleStudio}
            className={cn(
              headerIconButtonClass,
              'relative cursor-pointer',
              isStudioOpen && 'bg-surface3 text-foreground border border-border',
            )}
          >
            <PanelRight className="size-4" />
          </button>
        </Hint>

        {/* More Actions Menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Hint label="More actions">
              <button className={cn(headerIconButtonClass, 'cursor-pointer')}>
                <MoreHorizontal className="size-4" />
              </button>
            </Hint>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {!isDM && currentSession && !isDraftSessionId(currentSessionId) && (
              <DropdownMenuItem onSelect={onResumeSession}>
                <GitFork className="size-4 mr-2 text-foreground-muted" />
                <span>Continue in new session</span>
              </DropdownMenuItem>
            )}
            {currentSessionWorkingDir && (
              <>
                <DropdownMenuItem onClick={onOpenProjectWorkspace}>
                  <FolderGit2 className="size-4 mr-2 text-primary" />
                  <span className="truncate">Project: {basename(currentSessionWorkingDir)}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={onToggleFilter}>
              <Filter className="size-4 mr-2 text-foreground-muted" />
              <span>{filterOpen || filterActive ? 'Clear filter' : 'Filter this thread'}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => void onExportMarkdown()}
              disabled={exporting || !currentSessionId}
            >
              <Download className="size-4 mr-2" />
              <span>Export as Markdown</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <span className="desktop-only h-4 w-px bg-border shrink-0 ms-1" aria-hidden />
      </div>
    </div>
  );
}
