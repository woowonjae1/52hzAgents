'use client';

import { useState } from 'react';
import { Activity, ArrowUpRight, Circle, CircleAlert, FileDiff, Folder, Plus, Search } from 'lucide-react';
import { usePendingApprovals } from '@/components/chat/pending-approvals';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { basename } from '@/components/chat/project-folder-picker';
import { SidebarExpandButton } from '@/components/layout/sidebar-expand-button';
import { useLayout } from '@/components/layout/layout-context';
import { getSmartSessionTitle } from '@/components/threads/thread-list';
import { Button } from '@/components/ui/button';
import { Input, InputWrapper } from '@/components/ui/input';
import { useWorkspace } from '@/lib/workspace-context';
import { cn } from '@/lib/utils';

const lanes = [
  { id: 'review', title: 'Awaiting approval', Icon: CircleAlert, tone: 'text-status-warning' },
  { id: 'running', title: 'In progress', Icon: Activity, tone: 'text-primary' },
  { id: 'sessions', title: 'Other tasks', Icon: Circle, tone: 'text-muted-foreground' },
] as const;

const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function updatedLabel(timestamp: number | null) {
  if (!timestamp) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (minutes < 60) return relativeTime.format(-minutes, 'minute');
  if (minutes < 1440) return relativeTime.format(-Math.floor(minutes / 60), 'hour');
  return relativeTime.format(-Math.floor(minutes / 1440), 'day');
}

export function ProjectBoard({ directory }: { directory: string }) {
  const { sessions, agents, currentSessionId, setCurrentSessionId, lastMessageBySession, activeSessionIds } = useWorkspace();
  const { projectDetailOpen, setProjectDetailOpen, activeRightTab, setActiveRightTab, openNewThread, lastReviewedDiff, openTurnDiff } = useLayout();
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLowerCase();

  const projectSessions = sessions.filter((session) => session.workingDir === directory && session.status === 'active');
  const reviewSession = lastReviewedDiff && projectSessions.find((session) => session.sessionId === lastReviewedDiff.sessionId);
  const showReview = Boolean(reviewSession && (currentSessionId !== reviewSession.sessionId || activeRightTab !== 'diff' || !projectDetailOpen));
  const { pendingSessionIds } = usePendingApprovals();

  const cards = projectSessions
    .map((session) => {
      const last = lastMessageBySession[session.sessionId];
      const title = getSmartSessionTitle(session, last);
      const state = pendingSessionIds.has(session.sessionId) ? 'review'
        : activeSessionIds.has(session.sessionId) ? 'running' : 'sessions';
      return { session, title, last, state };
    })
    .filter(({ title, session }) => !normalizedQuery || [title, ...session.participants].some((value) => value.toLowerCase().includes(normalizedQuery)))
    .sort((a, b) => (b.session.lastEventAt ?? 0) - (a.session.lastEventAt ?? 0));

  return (
    <section aria-label="Project work" className="@container flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface2">
      <header className="app-header gap-2.5 px-3 @md:px-5">
        <SidebarExpandButton />
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-selection text-primary"><Folder aria-hidden className="size-4" /></span>
        <h1 title={directory} className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{basename(directory)}</h1>
        <Button type="button" aria-label="New task" title="New task" variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 px-2.5" onClick={() => { setActiveRightTab(null); void openNewThread(); }}>
          <Plus aria-hidden className="size-4" /><span className="hidden @xs:inline">New task</span>
        </Button>
      </header>
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface2 px-3 py-2.5 @md:px-5">
        <InputWrapper variant="sm" className="h-8 w-full max-w-80 gap-2 border-border bg-background shadow-none focus-within:border-ring">
          <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <Input variant="sm" value={query} aria-label="Search project tasks" placeholder="Search project tasks…" onChange={(event) => setQuery(event.target.value)} />
        </InputWrapper>
        <span className="ml-auto hidden shrink-0 font-mono text-xs tabular-nums text-muted-foreground @sm:inline">
          {cards.length} {cards.length === 1 ? 'task' : 'tasks'}
        </span>
      </div>

      {showReview && lastReviewedDiff && reviewSession && (
        <div className="shrink-0 border-b border-border bg-background px-3 py-2">
          <button type="button" aria-label={'Resume review of ' + lastReviewedDiff.path}
            title={lastReviewedDiff.path}
            onClick={() => {
              setCurrentSessionId(reviewSession.sessionId);
              openTurnDiff(lastReviewedDiff);
            }}
            className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-selection-border bg-selection px-3 py-2.5 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <FileDiff className="size-4 shrink-0 text-primary" />
            <span className="shrink-0 font-semibold">Resume review</span>
            <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{lastReviewedDiff.path}</span>
            <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </div>
      )}

      {cards.length === 0 ? (
        <p role="status" className="px-4 py-7 text-sm text-muted-foreground">
          {normalizedQuery ? 'No tasks match this search.' : 'Start a task to add it to this project.'}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-3 pb-6 pt-4 @md:px-5">
          {lanes.map(({ id, title, Icon, tone }) => {
            const items = cards.filter((item) => item.state === id);
            if (!items.length) return null;
            return (
              <section key={id} aria-label={title} className="mb-5 min-w-0">
                <h2 className="mb-1.5 flex h-8 items-center gap-2 px-1 text-[13px] font-semibold">
                  <Icon aria-hidden className={cn('size-3.5', tone)} /> {title}
                  <span className="ml-auto rounded bg-muted px-1.5 py-0.5 font-normal tabular-nums text-muted-foreground">{items.length}</span>
                </h2>
                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
                  {items.map(({ session, title: taskTitle, last }) => {
                    const selected = projectDetailOpen && currentSessionId === session.sessionId;
                    const participants = session.participants;
                    return (
                      <li key={session.sessionId}>
                        <button type="button" data-board-session={session.sessionId}
                          aria-label={'Open task ' + taskTitle} aria-pressed={selected}
                          onClick={() => {
                            if (currentSessionId !== session.sessionId) setActiveRightTab(null);
                            setCurrentSessionId(session.sessionId);
                            setProjectDetailOpen(true);
                          }}
                          className={cn(
                            'relative grid min-h-16 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 px-3.5 py-2 text-left hover:bg-surface2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                            selected && 'bg-selection before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary',
                          )}>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{taskTitle}</span>
                            {last?.content && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{last.content}</span>}
                          </span>
                          <span className="flex max-w-32 flex-col items-end gap-1 text-[11px] text-muted-foreground">
                            <span title={participants.join(', ')} className="flex max-w-full items-center gap-1">
                              {participants.slice(0, 2).map((name) => (
                                <AgentAvatar key={name} name={name} agentType={agents.find((agent) => agent.agentName === name)?.agentType} size={15} />
                              ))}
                              {participants.length === 0 && 'Any agent'}
                            </span>
                            {session.lastEventAt && <span className="whitespace-nowrap tabular-nums">{updatedLabel(session.lastEventAt)}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
