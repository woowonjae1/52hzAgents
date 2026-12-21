'use client';

import { useId, useState } from 'react';
import { Users } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { headerIconButtonClass } from '@/components/headers/header-chip';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { WorkspaceAgent, WorkspaceSession } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace-context';

const routingModes = [
  { value: 'dynamic', label: 'Automatic' },
  { value: 'master', label: 'Leader-led' },
];

export function SessionAgentSettings({ session, agents, activeCount }: {
  session: WorkspaceSession;
  agents: WorkspaceAgent[];
  activeCount: number;
}) {
  const [open, setOpen] = useState(false);
  const { openAgentConnect } = useLayout();
  const participantCount = session.participants.length || agents.length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-no-drag
          className={cn(headerIconButtonClass, 'w-auto shrink-0 gap-1.5 px-2')}
          aria-label="Manage thread agents"
          title="Session agents and routing"
        >
          <Users className="size-3.5" />
          <span className="text-2xs tabular-nums">{activeCount}/{participantCount}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label="Session agents and routing"
        className="w-[min(22rem,calc(100vw-1.5rem))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto bg-popover p-0"
      >
        {agents.length > 0 || session.participants.length > 0 ? (
          <SessionAgentFields session={session} agents={agents} />
        ) : (
          <div className="space-y-2 p-3.5">
            <p className="text-sm text-muted-foreground">No agents registered.</p>
            <Button type="button" size="sm" onClick={() => { setOpen(false); openAgentConnect(); }}>Connect agent</Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function SessionAgentFields({ session, agents }: { session: WorkspaceSession; agents: WorkspaceAgent[] }) {
  const { addParticipant, removeParticipant, setSessionOrchestration } = useWorkspace();
  const [pendingParticipant, setPendingParticipant] = useState<string | null>(null);
  const [routing, setRouting] = useState<{ mode: string; leader: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const modeId = useId();
  const leaderId = useId();
  const savedMode = session.orchestrationMode || 'dynamic';
  const savedLeader = session.master || '';
  const mode = routing?.mode ?? savedMode;
  const leader = routing?.leader ?? savedLeader;
  const members = new Map(agents.map((agent) => [agent.agentName, agent.status]));
  for (const name of session.participants) {
    if (!members.has(name)) members.set(name, 'unavailable');
  }
  const leaderNames = [...members.keys()];
  if (leader && !members.has(leader)) leaderNames.push(leader);
  const hasRoutingChange = mode !== savedMode || leader !== savedLeader;
  const selectClass = 'mt-1 block w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden';

  const changeParticipant = async (name: string, included: boolean) => {
    if (pendingParticipant || saving) return;
    setPendingParticipant(name);
    try {
      if (included) await addParticipant(session.sessionId, name);
      else await removeParticipant(session.sessionId, name);
    } finally {
      setPendingParticipant(null);
    }
  };

  return (
    <>
      <fieldset className="p-3.5" disabled={pendingParticipant !== null || saving}>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-xs font-semibold">Participants</h2>
          {session.participants.length === 0 && <span className="text-xs text-muted-foreground">Open to all agents</span>}
        </div>
        <div className="mt-1.5 max-h-44 overflow-y-auto">
          {[...members].map(([name, status]) => (
            <label key={name} className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1 text-sm hover:bg-muted">
              <input
                type="checkbox"
                checked={session.participants.includes(name)}
                onChange={(event) => void changeParticipant(name, event.target.checked)}
                className="size-3.5 shrink-0 accent-primary"
                aria-label={name}
              />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span className="text-xs capitalize text-muted-foreground">{status === 'launching' ? 'starting' : status}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <form
        className="space-y-2.5 border-t border-border p-3.5"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!hasRoutingChange || saving || pendingParticipant || (mode === 'master' && !leader)) return;
          setSaving(true);
          try {
            if (await setSessionOrchestration(session.sessionId, { mode, leader })) setRouting(null);
          } finally {
            setSaving(false);
          }
        }}
      >
        <div>
          <label htmlFor={modeId} className="block text-xs font-medium">Routing</label>
          <select
            id={modeId}
            value={mode}
            onChange={(event) => setRouting({ mode: event.target.value, leader })}
            disabled={saving}
            className={selectClass}
          >
            {!routingModes.some((option) => option.value === mode) && <option value={mode}>{mode === 'parallel' ? 'Automatic (legacy parallel)' : mode}</option>}
            {routingModes.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={leaderId} className="block text-xs font-medium">{mode === 'master' ? 'Leader' : 'Preferred agent'}</label>
          <select
            id={leaderId}
            value={leader}
            onChange={(event) => setRouting({ mode, leader: event.target.value })}
            disabled={saving}
            required={mode === 'master'}
            className={selectClass}
          >
            <option value="" disabled={mode === 'master'}>{mode === 'master' ? 'Choose a leader' : 'None'}</option>
            {leaderNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        {hasRoutingChange && (
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={saving || pendingParticipant !== null || (mode === 'master' && !leader)}>
              {saving ? 'Saving…' : 'Save routing'}
            </Button>
          </div>
        )}
      </form>
    </>
  );
}
