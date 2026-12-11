'use client';

import { AgentAvatar } from '@/components/agents/agent-avatar';
import type { WorkspaceAgent } from '@/lib/types';
import { cn } from '@/lib/utils';
import { StatusDot } from './home-panel';

type AgentState = 'online' | 'working' | 'offline';

interface AgentGridProps {
  agents: WorkspaceAgent[];
  stateOf: (agent: WorkspaceAgent) => AgentState;
  onOpen: (name: string) => void;
}

export function AgentGrid({ agents, stateOf, onOpen }: AgentGridProps) {
  return (
    <div role="group" aria-label="Agents" className="grid grid-cols-[repeat(auto-fill,minmax(116px,1fr))] gap-2">
      {agents.map((agent) => {
        const state = stateOf(agent);
        return (
          <button
            key={agent.agentName}
            type="button"
            aria-label={`${agent.agentName} ${state}`}
            onClick={() => onOpen(agent.agentName)}
            className="flex min-w-0 flex-col items-center gap-2 rounded-lg border border-border bg-surface0 px-2 py-3 text-center hover:bg-surface2"
          >
            <AgentAvatar name={agent.agentName} agentType={agent.agentType} size={28} status={agent.status} />
            <span className={cn('w-full truncate text-xs font-medium', state === 'offline' && 'text-muted-foreground')}>
              {agent.agentName}
            </span>
            <span className="inline-flex items-center gap-1 text-2xs capitalize text-muted-foreground">
              <StatusDot state={state} />
              {state}
            </span>
          </button>
        );
      })}
    </div>
  );
}
