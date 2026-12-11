'use client';

import { useCallback, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SidebarExpandButton } from '@/components/layout/sidebar-expand-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useLayout } from '@/components/layout/layout-context';
import { ActivityTimeline } from '@/components/mission/activity-timeline';
import { useActivityFeed } from '@/components/mission/use-activity-feed';
import { useWorkspace } from '@/lib/workspace-context';
import { useAgentTurns, summarizeAgentTurns } from '@/lib/use-agent-turns';
import type { WorkspaceAgent } from '@/lib/types';
import { HomePanel } from './home-panel';
import { NeedsAttentionPanel, RecentSessionsPanel } from './home-sections';
import { AgentGrid } from './agent-grid';

export function HomeDashboard() {
  const { agents, sessions, workingAgentNames, setCurrentSessionId } = useWorkspace();
  const { setViewMode, isMobile, openMobileDetail, openAgentConnect, setSelectedAgentName } = useLayout();
  const { rows: turnRows } = useAgentTurns();
  const feed = useActivityFeed(sessions, 10_000);
  const [tab, setTab] = useState<'all' | 'online'>('all');

  const stateOf = (agent: WorkspaceAgent) => {
    if (agent.status !== 'online') return 'offline';
    const turns = summarizeAgentTurns(turnRows, agent.agentName);
    const working = turns.reported ? turns.running.length > 0 : workingAgentNames.has(agent.agentName);
    return working ? 'working' : 'online';
  };

  const onlineAgents = agents.filter((agent) => agent.status === 'online');
  const shownAgents = tab === 'online' ? onlineAgents : agents;
  const openThread = useCallback((sessionId: string) => {
    setCurrentSessionId(sessionId);
    setViewMode('threads');
    if (isMobile) openMobileDetail();
  }, [isMobile, openMobileDetail, setCurrentSessionId, setViewMode]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface0">
      <div className="app-header justify-between px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <SidebarExpandButton className="-ml-1" />
          <h1 className="text-sm font-semibold">Agent Team</h1>
          {agents.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">{onlineAgents.length}/{agents.length} online</span>
          )}
        </div>
        <Button size="sm" variant="outline" onClick={openAgentConnect} className="shrink-0 gap-1.5">
          <Plus className="size-3.5" />
          Connect Agent
        </Button>
      </div>

      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-6xl gap-4 p-4 sm:p-5 @5xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-4">
            <HomePanel
              id="home-agents"
              title="Agents"
              action={agents.length > 0 && (
                <SegmentedControl
                  size="xs"
                  value={tab}
                  onValueChange={setTab}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'online', label: 'Online' },
                  ]}
                />
              )}
            >
              {shownAgents.length > 0 ? (
                <AgentGrid agents={shownAgents} stateOf={stateOf} onOpen={setSelectedAgentName} />
              ) : (
                <p className="text-xs text-muted-foreground">
                  {tab === 'online' ? 'No agents are online.' : 'No agents connected.'}
                </p>
              )}
            </HomePanel>
            <div className="grid gap-4 @3xl:grid-cols-2">
              <NeedsAttentionPanel onOpenThread={openThread} />
              <RecentSessionsPanel onOpenThread={openThread} />
            </div>
          </div>

          <section aria-labelledby="home-activity-title" className="flex max-h-[34rem] min-h-48 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <h2 id="home-activity-title" className="px-4 py-3 text-sm font-semibold">Activity</h2>
            <ActivityTimeline
              hideHeader
              events={feed.events}
              agents={agents.map((agent) => agent.agentName)}
              onOpenThread={openThread}
              loading={feed.loading}
              className="min-h-0 flex-1 overflow-y-auto border-l-0 bg-transparent"
            />
          </section>
        </div>
      </div>
    </div>
  );
}
