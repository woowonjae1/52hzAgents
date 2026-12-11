'use client';

import { ChevronRight, Plus, ShieldAlert } from 'lucide-react';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { SidebarExpandButton } from '@/components/layout/sidebar-expand-button';
import { useLayout } from '@/components/layout/layout-context';
import { Button } from '@/components/ui/button';
import { summarizeAgentTurns, useAgentTurns } from '@/lib/use-agent-turns';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace-context';
import { usePendingToolApprovals } from './use-home-attention';

const statusStyles = {
  Working: 'bg-primary',
  Online: 'bg-status-success',
  Starting: 'bg-status-warning',
  Offline: 'bg-foreground-extra-muted/50',
};

export function HomeDashboard() {
  const { agents, sessions, workingAgentNames, setCurrentSessionId } = useWorkspace();
  const { setViewMode, isMobile, openMobileDetail, openAgentConnect, setSelectedAgentName } = useLayout();
  const { rows: turnRows } = useAgentTurns();
  const approvals = usePendingToolApprovals(sessions);
  const onlineCount = agents.filter(({ status }) => status === 'online').length;
  const roster = [...agents].sort((first, second) => first.agentName.localeCompare(second.agentName));

  const openThread = (sessionId: string) => {
    setCurrentSessionId(sessionId);
    setViewMode('threads');
    if (isMobile) openMobileDetail();
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="app-header gap-2 px-4">
        <SidebarExpandButton className="-ml-1" />
        <h1 className="text-sm font-semibold">Agent Team</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-5 sm:px-6 sm:py-7">
          {approvals.length > 0 && (
            <section aria-labelledby="home-attention-title" className="rounded-lg border border-border">
              <h2 id="home-attention-title" className="flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium">
                <ShieldAlert className="size-4 text-status-warning" aria-hidden="true" />
                Needs your attention
              </h2>
              <ul className="divide-y divide-border border-t border-border">
                {approvals.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openThread(item.channelId)}
                      aria-label={`Review ${item.agentName}’s approval in ${item.channelTitle || item.channelId}`}
                      className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">@{item.agentName} is waiting for approval</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {item.channelTitle || item.channelId}{item.toolName && ` · ${item.toolName}`}
                        </span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="agent-roster-title">
            <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5">
                <h2 id="agent-roster-title" className="text-base font-semibold tracking-tight">Agents</h2>
                {agents.length > 0 && <span className="text-xs tabular-nums text-muted-foreground">{onlineCount} of {agents.length} online</span>}
              </div>
              <Button type="button" size="sm" onClick={openAgentConnect}>
                <Plus className="size-3.5" />
                Connect agent
              </Button>
            </div>

            {roster.length > 0 ? (
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {roster.map((agent) => {
                  const turns = summarizeAgentTurns(turnRows, agent.agentName);
                  const busy = turns.reported ? turns.running.length > 0 : workingAgentNames.has(agent.agentName);
                  const state = agent.status === 'online' ? (busy ? 'Working' : 'Online') : agent.status === 'launching' ? 'Starting' : 'Offline';
                  return (
                    <li key={agent.agentName}>
                      <button
                        type="button"
                        aria-label={`${agent.agentName} ${state.toLowerCase()}`}
                        onClick={() => setSelectedAgentName(agent.agentName)}
                        className="flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring sm:px-3.5"
                      >
                        <AgentAvatar name={agent.agentName} agentType={agent.agentType} size={24} />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{agent.agentName}</span>
                        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                          <span className={cn('size-1.5 rounded-full', statusStyles[state])} aria-hidden="true" />
                          {state}
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rounded-lg border border-border px-3.5 py-3 text-sm text-muted-foreground">No agents registered yet.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
