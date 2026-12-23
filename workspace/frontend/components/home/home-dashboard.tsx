'use client';

import { ArrowUpRight, ChevronRight, CircleAlert, Folder, Plus, Terminal, UserRound } from 'lucide-react';
import { useState } from 'react';
import { basename } from '@/components/chat/project-folder-picker';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { SidebarExpandButton } from '@/components/layout/sidebar-expand-button';
import { useLayout } from '@/components/layout/layout-context';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { summarizeAgentTurns, useAgentTurns } from '@/lib/use-agent-turns';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace-context';
import { usePendingApprovals } from '@/components/chat/pending-approvals';
import { PersonalAgentsPanel } from './personal-agents-panel';

const states = {
  Working: { order: 0, dot: 'bg-primary', tone: 'bg-selection text-selection-foreground' },
  Starting: { order: 1, dot: 'bg-status-warning', tone: 'bg-status-muted-warning text-status-warning' },
  Online: { order: 2, dot: 'bg-status-success', tone: 'bg-status-muted-success text-status-success' },
  Offline: { order: 3, dot: 'bg-muted-foreground/55', tone: 'bg-muted text-muted-foreground' },
};

export function HomeDashboard() {
  const { agents, sessions, workingAgentNames, setCurrentSessionId, setActiveProjectDir } = useWorkspace();
  const { setViewMode, isMobile, openMobileDetail, openAgentConnect, setSelectedAgentName, setProjectDetailOpen, setActiveRightTab, revealTranscript } = useLayout();
  const { rows: turnRows } = useAgentTurns();
  const { approvals } = usePendingApprovals();
  const [filter, setFilter] = useState<'all' | 'working' | 'offline'>('all');
  const roster = agents.map((agent) => {
    const turns = summarizeAgentTurns(turnRows, agent.agentName);
    const busy = turns.reported ? turns.running.length > 0 : workingAgentNames.has(agent.agentName);
    const state: keyof typeof states = agent.status === 'online' ? (busy ? 'Working' : 'Online') : agent.status === 'launching' ? 'Starting' : 'Offline';
    return { agent, state, running: turns.running };
  }).sort((a, b) => states[a.state].order - states[b.state].order || a.agent.agentName.localeCompare(b.agent.agentName));

  const filters = [
    ['all', 'All agents', roster.length],
    ['working', 'Running', roster.filter(({ state }) => state === 'Working').length],
    ['offline', 'Offline', roster.filter(({ state }) => state === 'Offline').length],
  ] as const;
  const visibleAgents = roster.filter(({ state }) => filter === 'all' || state.toLowerCase() === filter);
  const actionCounts = new Map<string, number>();
  for (const approval of approvals) actionCounts.set(approval.agentName, (actionCounts.get(approval.agentName) || 0) + 1);
  const sessionByName = new Map(sessions.map((session) => [session.sessionId, session]));

  const openThread = (sessionId: string, messageId?: string) => {
    setActiveProjectDir(sessionByName.get(sessionId)?.workingDir ?? null);
    setCurrentSessionId(sessionId);
    setProjectDetailOpen(true);
    setActiveRightTab(null);
    setViewMode('threads');
    if (messageId) revealTranscript(sessionId, messageId);
    if (isMobile) openMobileDetail();
  };

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-background">
      <header className="app-header gap-2 px-4">
        <SidebarExpandButton className="-ml-1" />
        <h1 className="text-[15px] font-semibold tracking-tight">Agent Team</h1>
      </header>

      <Tabs defaultValue="workspace" className="flex min-h-0 flex-1 flex-col bg-surface2">
        <div className="shrink-0 border-b border-border bg-background">
          <TabsList aria-label="Agent categories" className="mx-auto w-full max-w-5xl gap-2 px-3 @md:px-5 @xl:px-7">
            <TabsTrigger value="workspace" className="h-10">
              <Terminal aria-hidden className="size-3.5" /> Workspace Agents
            </TabsTrigger>
            <TabsTrigger value="personal" className="h-10">
              <UserRound aria-hidden className="size-3.5" /> Personal Agents
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="workspace" className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-5xl space-y-4 p-3 @md:p-5 @xl:p-7">
            <section aria-label="Needs your attention" className={cn(
              'overflow-hidden rounded-xl border bg-card',
              approvals.length ? 'border-status-warning/30' : 'border-border',
            )}>
              <div className={cn('flex items-center gap-2 px-3 py-2.5 @md:px-4', approvals.length > 0 && 'bg-status-muted-warning/55')}>
                <CircleAlert aria-hidden className={cn('size-4 shrink-0', approvals.length ? 'text-status-warning' : 'text-muted-foreground')} />
                <h2 className="min-w-0 text-xs font-semibold">{approvals.length === 0 ? 'No approvals waiting' : 'Awaiting approval'}</h2>
                {approvals.length > 0 && <span className="ml-auto rounded-md bg-status-muted-warning px-2 py-0.5 text-xs tabular-nums text-status-warning">{approvals.length}</span>}
              </div>
              {approvals.length > 0 && (
                <ul className="max-h-[min(17rem,40dvh)] divide-y divide-border overflow-y-auto border-t border-border">
                  {approvals.map((item) => (
                    <li key={item.channelId + ':' + item.id}>
                      <button type="button" onClick={() => openThread(item.channelId, item.id)}
                        aria-label={'Review ' + item.agentName + '’s approval in ' + (item.channelTitle || item.channelId)}
                        className="flex min-h-12 w-full min-w-0 items-center gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @md:px-4">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium">{item.channelTitle || item.channelId}</span>
                          <span className="block truncate text-xs text-muted-foreground">{item.agentName}{item.toolName && ' · ' + item.toolName}</span>
                        </span>
                        <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="agent-roster-title" className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 @md:px-4">
                <h2 id="agent-roster-title" className="text-base font-semibold tracking-tight">Agents</h2>
                <Button type="button" size="sm" onClick={openAgentConnect}><Plus aria-hidden className="size-3.5" /> Connect agent</Button>
              </div>
              <div role="group" aria-label="Filter agents" className="flex flex-wrap gap-1 border-b border-border px-3 pb-2.5 @md:px-4">
                {filters.map(([id, label, count]) => (
                  <Button type="button" variant="ghost" size="sm" key={id} aria-pressed={id === filter} onClick={() => setFilter(id)}
                    className={cn('h-7 gap-1.5 px-2', id === filter && 'bg-selection text-selection-foreground hover:bg-selection hover:text-selection-foreground')}>
                    {label}<span className="text-[11px] tabular-nums text-muted-foreground">{count}</span>
                  </Button>
                ))}
              </div>
              {visibleAgents.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground" role="status">
                  {roster.length === 0 ? 'Connect an agent to start working.' : filter === 'working' ? 'No agents are running a task.' : 'No agents are offline.'}
                </p>
              ) : (
                <>
                  <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_7.5rem_1rem] gap-3 border-b border-border bg-surface2 px-4 py-2 text-xs font-medium text-muted-foreground @xl:grid">
                    <span>Agent</span><span>Project</span><span>Status</span>
                  </div>
                  <ul className="divide-y divide-border">
                    {visibleAgents.map(({ agent, state, running }) => {
                      const waiting = actionCounts.get(agent.agentName) ?? 0;
                      const directory = agent.workingDir ? basename(agent.workingDir) : '';
                      return (
                        <li key={agent.agentName}>
                          <button type="button" aria-label={agent.agentName + ' ' + state.toLowerCase()}
                            aria-description={waiting ? waiting + ' awaiting approval' : undefined}
                            onClick={() => setSelectedAgentName(agent.agentName)}
                            className="grid min-h-14 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @md:px-4 @xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_7.5rem_1rem] @xl:gap-3">
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span aria-hidden="true"><AgentAvatar name={agent.agentName} agentType={agent.agentType} size={32} tile /></span>
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium">{agent.agentName}</span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {[agent.agentType, agent.role].filter(Boolean).join(' · ')}
                                  {directory && <span className="@xl:hidden">{(agent.agentType || agent.role ? ' · ' : '') + directory}</span>}
                                </span>
                              </span>
                            </span>
                            <span title={agent.workingDir ?? undefined} className="hidden min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground @xl:flex">
                              {directory && <Folder aria-hidden className="size-3.5 shrink-0" />}
                              <span className="truncate">{directory || '—'}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              <span className={cn('inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium', states[state].tone)}>
                                <span aria-hidden="true" className={cn('size-1.5 rounded-full', states[state].dot)} />
                                {state}
                              </span>
                              {waiting > 0 && <span title={waiting + ' awaiting approval'} className="flex items-center gap-0.5 text-[11px] text-status-warning"><CircleAlert aria-hidden className="size-3" />{waiting}</span>}
                            </span>
                            <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                          </button>
                          {state === 'Working' && running.length > 0 && (
                            <ul aria-label={'Running tasks for ' + agent.agentName} className="ml-[2.875rem] space-y-0.5 border-l border-border pb-2 pl-2 pr-3 @md:ml-[3.125rem]">
                              {running.map((turn) => (
                                <li key={turn.channelName}>
                                  <button type="button" onClick={() => openThread(turn.channelName)}
                                    className="flex min-h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                                    <Folder aria-hidden className="size-3.5 shrink-0" />
                                    <span className="min-w-0 flex-1 truncate">{sessionByName.get(turn.channelName)?.title || turn.channelName}</span>
                                    <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          </div>
        </TabsContent>
        <TabsContent value="personal" className="flex-1 overflow-y-auto">
          <PersonalAgentsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
