'use client';

import { ArrowUpRight, CircleAlert, Folder, Plus, Radio } from 'lucide-react';
import { useState } from 'react';
import { basename } from '@/components/chat/project-folder-picker';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { SidebarExpandButton } from '@/components/layout/sidebar-expand-button';
import { useLayout } from '@/components/layout/layout-context';
import { Button } from '@/components/ui/button';
import { summarizeAgentTurns, useAgentTurns } from '@/lib/use-agent-turns';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace-context';
import { usePendingApprovals } from '@/components/chat/pending-approvals';

const statusStyles = {
  Working: 'bg-primary',
  Online: 'bg-status-success',
  Starting: 'bg-status-warning',
  Offline: 'bg-foreground-extra-muted/50',
};

export function HomeDashboard() {
  const { agents, sessions, workingAgentNames, setCurrentSessionId, setActiveProjectDir } = useWorkspace();
  const { setViewMode, isMobile, openMobileDetail, openAgentConnect, setSelectedAgentName, setProjectDetailOpen, setActiveRightTab } = useLayout();
  const { rows: turnRows } = useAgentTurns();
  const { approvals } = usePendingApprovals();
  const [filter, setFilter] = useState<'all' | 'working' | 'offline'>('all');
  const roster = agents.map((agent) => {
    const turns = summarizeAgentTurns(turnRows, agent.agentName);
    const busy = turns.reported ? turns.running.length > 0 : workingAgentNames.has(agent.agentName);
    const state: keyof typeof statusStyles = agent.status === 'online' ? (busy ? 'Working' : 'Online') : agent.status === 'launching' ? 'Starting' : 'Offline';
    return { agent, state, running: turns.running };
  }).sort((a, b) => Number(b.state === 'Working') - Number(a.state === 'Working') || a.agent.agentName.localeCompare(b.agent.agentName));
  const workingCount = roster.filter(({ state }) => state === 'Working').length;
  const offlineCount = roster.filter(({ state }) => state === 'Offline').length;
  const visibleAgents = roster.filter(({ state }) => filter === 'all' || state.toLowerCase() === filter);
  const actionCounts = new Map<string, number>();
  for (const item of approvals) actionCounts.set(item.agentName, (actionCounts.get(item.agentName) || 0) + 1);
  const sessionByName = new Map(sessions.map((session) => [session.sessionId, session]));


  const openThread = (sessionId: string) => {
    setActiveProjectDir(sessions.find((session) => session.sessionId === sessionId)?.workingDir ?? null);
    setCurrentSessionId(sessionId);
    setProjectDetailOpen(true);
    setActiveRightTab(null);
    setViewMode('threads');
    if (isMobile) openMobileDetail();
  };

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-background">
      <header className="app-header gap-2 px-4">
        <SidebarExpandButton className="-ml-1" />
        <h1 className="text-[15px] font-semibold tracking-tight">Agent Team</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-surface2">
        <div className="mx-auto grid w-full max-w-6xl content-start gap-5 p-4 @lg:p-7 @4xl:grid-cols-[minmax(0,1fr)_minmax(15rem,0.48fr)]">
          <section aria-labelledby="agent-roster-title" className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface2 px-4 py-4 @lg:px-5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-selection text-primary"><Radio className="size-4" aria-hidden="true" /></span>
                <h2 id="agent-roster-title" className="text-lg font-semibold tracking-tight">Agents</h2>
              </div>
              <Button type="button" size="sm" onClick={openAgentConnect}><Plus className="size-3.5" /> Connect agent</Button>
            </div>

            <div role="group" aria-label="Filter agents" className="flex flex-wrap gap-1 border-b border-border px-3 py-2.5 @lg:px-4">
              {([
                ['all', 'All agents', roster.length],
                ['working', 'Running', workingCount],
                ['offline', 'Offline', offlineCount],
              ] as const).map(([id, label, count]) => (
                <Button type="button" variant="ghost" size="sm" key={id}
                  aria-pressed={id === filter} onClick={() => setFilter(id)}
                  className={cn('h-7 gap-1.5 rounded-md', id === filter && 'bg-selection text-selection-foreground hover:bg-selection hover:text-selection-foreground')}>
                  {label}<span className="text-[11px] tabular-nums text-muted-foreground">{count}</span>
                </Button>
              ))}
            </div>

            {visibleAgents.length === 0 ? (
              <p className="px-4 py-5 text-sm text-muted-foreground" role="status">
                {roster.length === 0 ? 'Connect an agent to start working.' : filter === 'working' ? 'No agents are running a task.' : 'No agents are offline.'}
              </p>
            ) : (
              <ul className="grid gap-2 p-3 @4xl:grid-cols-2">
                {visibleAgents.map(({ agent, state, running }) => {
                  const waiting = actionCounts.get(agent.agentName) ?? 0;
                  return (
                    <li key={agent.agentName} className="min-w-0 rounded-xl border border-border bg-background p-1.5">
                      <button type="button" aria-label={agent.agentName + ' ' + state.toLowerCase()}
                        onClick={() => setSelectedAgentName(agent.agentName)}
                        className="grid min-h-12 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                        <AgentAvatar name={agent.agentName} agentType={agent.agentType} size={26} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{agent.agentName}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[agent.agentType, agent.role, agent.workingDir && basename(agent.workingDir)].filter(Boolean).join(' · ') || 'Agent'}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1.5">
                            <span className={cn('size-1.5 rounded-full', statusStyles[state])} aria-hidden="true" />
                            {state}
                          </span>
                          {waiting > 0 && <span title={waiting + ' awaiting approval'} className="flex items-center gap-0.5 text-status-warning">
                            <CircleAlert aria-hidden className="size-3.5" />{waiting}
                          </span>}
                        </span>
                      </button>
                      {state === 'Working' && running.length > 0 && (
                        <ul aria-label={'Running tasks for ' + agent.agentName} className="ml-5 space-y-0.5 border-l border-border pb-1 pl-3">
                          {running.map((turn) => (
                            <li key={turn.channelName}>
                              <button type="button" onClick={() => openThread(turn.channelName)}
                                className="flex min-h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                                <Folder className="size-3.5 shrink-0" aria-hidden="true" />
                                <span className="min-w-0 flex-1 truncate">{sessionByName.get(turn.channelName)?.title || turn.channelName}</span>
                                <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="home-attention-title" className={cn("min-w-0 self-start overflow-hidden rounded-2xl border border-border bg-card shadow-2xs", approvals.length > 0 && "order-first @4xl:order-none")}>
            <div className="flex items-center gap-2 border-b border-border bg-surface2 px-4 py-4">
              <CircleAlert className={cn('size-4', approvals.length ? 'text-status-warning' : 'text-muted-foreground')} aria-hidden="true" />
              <h2 id="home-attention-title" className="flex-1 text-sm font-semibold">Needs your attention</h2>
              <span className="text-xs tabular-nums text-muted-foreground">{approvals.length}</span>
            </div>
            {approvals.length === 0 ? (
              <p className="px-4 py-4 text-[13px] text-muted-foreground">No approvals waiting.</p>
            ) : (
              <ul className="divide-y divide-border">
                {approvals.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => openThread(item.channelId)}
                      aria-label={'Review ' + item.agentName + '’s approval in ' + (item.channelTitle || item.channelId)}
                      className="flex min-h-14 w-full items-center gap-2 px-4 py-2.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold">{item.channelTitle || item.channelId}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {item.agentName}{item.toolName ? ' · ' + item.toolName : ' · Tool approval'}
                        </span>
                      </span>
                      <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
