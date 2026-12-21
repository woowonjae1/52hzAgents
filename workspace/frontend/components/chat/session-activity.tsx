'use client';

import { useMemo, useState } from 'react';
import { Activity, ChevronRight, CircleAlert, CornerDownRight, FileDiff, ListTree } from 'lucide-react';
import type { TurnDiffSelection } from '@/components/layout/layout-context';
import { EventLinePre } from '@/components/ai-elements/event-line';
import { BadgeDot } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle, type TraceStatus,
} from '@/components/ui/trace';
import type { AgentTurn } from '@/lib/use-agent-turns';
import type { WorkspaceAgent, WorkspaceMessage } from '@/lib/types';
import { cn } from '@/lib/utils';
import { getStepIcon, parseMessageStep } from './step-parser';
import { isAssignmentPlan } from '@/lib/assignments';
import { executionKind } from './message-kinds';
import { resolveToolPairs } from './intermediate-steps';

interface PendingAction {
  id: string;
  agentName: string;
  label: string;
}

type ActivityRow = {
  id: string;
  messageId: string;
  agentName: string;
  time: string | null;
} & (
  | { kind: 'event'; label: string }
  | { kind: 'files'; changes: Omit<TurnDiffSelection, 'path'> }
  | {
    kind: 'tool';
    label: string;
    summary?: string;
    input?: string;
    output?: string;
    status?: TraceStatus;
    Icon: ReturnType<typeof getStepIcon>;
  }
);

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function collectActivity(messages: WorkspaceMessage[], pending: PendingAction[]): ActivityRow[] {
  const attentionIds = new Set(pending.map((action) => action.id));
  const recordedTurns = new Set<string>();
  const rows: ActivityRow[] = [];
  for (const message of resolveToolPairs(messages).slice().reverse()) {
    const { messageId, senderName, createdAt, metadata, sessionId } = message;
    const row = { id: messageId, messageId, agentName: senderName, time: createdAt };
    if (message.senderType !== 'agent') {
      if (isAssignmentPlan(metadata.assignments)) {
        metadata.assignments.items.forEach(({ agent, instruction }, index) => {
          rows.push({ ...row, id: messageId + ':' + index, agentName: agent, kind: 'event',
            label: 'Assigned · ' + instruction.split('\n', 1)[0].slice(0, 100) });
        });
      }
      continue;
    }
    const kind = executionKind(message);
    const approval = attentionIds.has(messageId);
    const turn = metadata.turn_changes;
    if (turn?.turn_id && turn.status !== 'rolled_back' && turn.changes?.length && !recordedTurns.has(turn.turn_id)) {
      recordedTurns.add(turn.turn_id);
      rows.push({
        ...row, id: `${messageId}:files`, kind: 'files',
        changes: { sessionId, agentName: senderName, turnId: turn.turn_id, files: turn.changes },
      });
    }
    if (!approval && !messageId.startsWith('optimistic-')) {
      const label = kind === 'reasoning' ? 'Reasoning summary'
        : kind === 'plan' ? 'Plan updated'
        : kind === 'status' ? message.content.trim().slice(0, 100)
        : kind === 'error' ? 'Execution failed'
        : kind === 'message' && !turn?.changes?.length && message.content ? 'Reply' : '';
      if (label) rows.push({ ...row, kind: 'event', label });
    }
    if (kind === 'tool' && !approval) {
      const step = parseMessageStep(message);
      const label = step.toolDisplay || 'Tool call';
      const summary = step.summary?.toLowerCase().startsWith(`${label.toLowerCase()} `)
        ? step.summary.slice(label.length + 1)
        : step.summary;
      const rawStatus = String(metadata.tool_status ?? metadata.status ?? '').toLowerCase();
      const status = rawStatus === 'failed' || rawStatus === 'error' ? 'error'
        : rawStatus === 'pending' ? 'pending'
        : rawStatus === 'running' || rawStatus === 'in_progress' ? 'running'
        : undefined;
      const rawOutput = metadata.tool_output ?? metadata.tool_result;
      const output = typeof rawOutput === 'string' ? rawOutput : rawOutput == null ? undefined : JSON.stringify(rawOutput, null, 2);
      rows.push({
        ...row, kind: 'tool', label, summary,
        input: step.args, output, status, Icon: getStepIcon(step),
      });
    }
  }
  return rows;
}

const statusStyles = {
  approval: 'text-status-warning',
  error: 'text-status-danger',
  queued: 'text-foreground-muted',
  running: 'text-selection-foreground motion-safe:animate-pulse',
  completed: 'text-status-success',
  ready: 'text-foreground-muted',
  offline: 'text-foreground-extra-muted',
};

function ActivityTool({
  row,
  onReveal,
}: {
  row: Extract<ActivityRow, { kind: 'tool' }>;
  onReveal: (id: string) => void;
}) {
  const { Icon, input, output, status } = row;
  const line = (
    <TraceLine status={status}>
      <TraceIcon><Icon /></TraceIcon>
      <TraceTitle className={status ? undefined : 'text-foreground'}>{row.label}</TraceTitle>
      {row.summary && <TraceDescription>{row.summary}</TraceDescription>}
    </TraceLine>
  );

  if (!input && !output) {
    return (
      <Button type="button" variant="ghost" size="sm" onClick={() => onReveal(row.messageId)} className="h-6 max-w-full justify-start gap-1 px-1.5">
        {line}
        <CornerDownRight aria-hidden className="size-3 shrink-0" />
      </Button>
    );
  }

  return (
    <TraceCollapsible className="min-w-0 flex-1">
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="select-text">
        {input && (
          <div className="space-y-1">
            <div className="text-2xs text-foreground-muted">Arguments</div>
            <EventLinePre className="max-h-24 py-1.5">{input}</EventLinePre>
          </div>
        )}
        {output && (
          <div className="space-y-1">
            <div className="text-2xs text-foreground-muted">Output</div>
            <EventLinePre tone={status === 'error' ? 'bad' : 'default'} className="max-h-24 py-1.5">{output}</EventLinePre>
          </div>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={() => onReveal(row.messageId)} className="-ms-1 h-6 gap-1 px-1.5 text-2xs">
          <CornerDownRight aria-hidden className="size-3" /> View in conversation
        </Button>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

export function SessionActivity({
  agents, participants, turns, messages, pending, selectedDiff, onOpenDiff, onReveal, onOpenAgents,
}: {
  agents: WorkspaceAgent[];
  participants: string[];
  turns: AgentTurn[];
  messages: WorkspaceMessage[];
  pending: PendingAction[];
  selectedDiff: TurnDiffSelection | null;
  onOpenDiff: (selection: TurnDiffSelection) => void;
  onReveal: (id: string) => void;
  onOpenAgents: () => void;
}) {
  const rows = useMemo(() => collectActivity(messages, pending), [messages, pending]);
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(() => pending.length > 0);
  const queued = useMemo(() => {
    const waiting = new Map<string, string>();
    for (const message of messages) {
      const { task_id, queued_agents, queued_wake } = message.metadata;
      if (!task_id) continue;
      if (Array.isArray(queued_agents)) {
        for (const name of queued_agents) waiting.set(name, task_id);
      }
      if (queued_wake) {
        for (const name of message.targetAgents ?? []) {
          if (waiting.get(name) === task_id) waiting.delete(name);
        }
      } else if (message.senderType === 'agent' && waiting.get(message.senderName) === task_id) {
        waiting.delete(message.senderName);
      }
    }
    return waiting;
  }, [messages]);
  const agentNames = [...new Set([
    ...participants,
    ...queued.keys(),
    ...turns.map((turn) => turn.agentName),
    ...rows.map((row) => row.agentName),
  ])];
  const filteredAgent = agentFilter && agentNames.includes(agentFilter) ? agentFilter : null;
  const shown = rows.filter((row) => !filteredAgent || row.agentName === filteredAgent);
  const hasRun = turns.some((turn) => turn.state === 'running') || queued.size > 0;
  const relevantAgents = agentNames.length ? agents.filter((agent) => agentNames.includes(agent.agentName)) : agents;
  const hasAvailableAgent = relevantAgents.some((agent) => agent.status === 'online' || agent.status === 'launching');

  return (
    <section aria-label="Session activity" className="flex h-full min-h-0 flex-col bg-surface2">
      {pending.length > 0 && (
        <section aria-label="Needs attention" className="shrink-0 border-b border-border bg-background px-3 py-2.5">
          <h2 className="mb-1 flex items-center gap-2 text-xs font-semibold text-status-warning">
            <CircleAlert className="size-3.5" /> Needs attention <span className="tabular-nums">{pending.length}</span>
          </h2>
          <div className="max-h-36 overflow-y-auto">
            {pending.map(({ id, agentName, label }) => (
              <button key={id} type="button" onClick={() => onReveal(id)} aria-label={label}
                className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <span className="min-w-0 flex-1 truncate font-medium">{agentName}</span>
                <span className="text-xs text-muted-foreground">{label}</span>
                <CornerDownRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </section>
      )}

      {agentNames.length > 0 && (
        <section aria-label="Agents in this session" className="shrink-0 border-b border-border px-3 py-2.5">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-xs font-semibold">Agents</h2>
            {rows.length > 0 && <Button type="button" variant="ghost" size="sm" aria-pressed={filteredAgent === null}
              onClick={() => setAgentFilter(null)} className={cn('h-6', filteredAgent === null && 'bg-muted text-foreground')}>
              All agents
            </Button>}
          </div>
          <div className="max-h-[min(12rem,25vh)] overflow-y-auto">
            {agentNames.map((name) => {
              const turn = turns.find((item) => item.agentName === name);
              const action = pending.find((item) => item.agentName === name);
              const online = agents.some((item) => item.agentName === name && item.status === 'online');
              const state = action ? 'approval'
                : queued.has(name) ? 'queued'
                : turn?.state === 'error' ? 'error'
                : turn?.state === 'running' ? 'running'
                : turn?.endedAt ? 'completed'
                : online ? 'ready' : 'offline';
              const label = action?.label ?? {
                approval: 'Needs attention', queued: 'Queued', error: 'Failed', running: 'Running',
                completed: 'Completed', ready: 'Ready', offline: 'Offline',
              }[state];
              return (
                <button key={name} type="button" aria-pressed={filteredAgent === name}
                  onClick={() => setAgentFilter(filteredAgent === name ? null : name)}
                  className={cn(
                    'flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    filteredAgent === name && 'bg-selection hover:bg-selection',
                  )}>
                  <BadgeDot aria-hidden className={cn('shrink-0 opacity-100', statusStyles[state])} />
                  <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                  <span className={cn('text-xs', statusStyles[state])}>{label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex min-h-0 flex-1 flex-col bg-background">
        {rows.length > 0 && (
          <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-border px-3 text-xs font-semibold">
            <ListTree className="size-3.5 text-muted-foreground" /> Timeline
            <span className="ml-auto truncate font-normal text-muted-foreground">{filteredAgent ?? 'Newest first'}</span>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2">
          {shown.length === 0 && (
            <div className="mx-1 flex items-start gap-2.5 border-b border-border py-4">
              <Activity aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="text-[13px] font-medium">
                  {filteredAgent ? 'No events from this agent' : hasRun ? 'Waiting for the first event' : 'No execution yet'}
                </p>
                {filteredAgent ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAgentFilter(null)} className="mt-1 h-6 px-0">
                    Show all events
                  </Button>
                ) : !hasAvailableAgent && !hasRun && pending.length === 0 ? (
                  <Button type="button" size="sm" variant="ghost" onClick={onOpenAgents} className="mt-1 h-6 px-0">
                    {agents.length > 0 ? 'Manage connections' : 'Connect an agent'}
                  </Button>
                ) : (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {pending.length > 0 ? 'Review the request above to continue.' : hasRun ? 'Tool activity will appear here as it arrives.' : 'Send a task in the conversation to start a run.'}
                  </p>
                )}
              </div>
            </div>
          )}
          <Trace aria-label="Execution events">
            {shown.map((row) => {
              const time = row.time ? new Date(row.time) : null;
              const stamp = time && !Number.isNaN(time.getTime()) ? timeFormat.format(time) : '';
              return (
                <div key={row.id} role="listitem" className="min-w-0 border-l border-border pl-2 pb-2">
                  <div className="flex min-w-0 items-center justify-between gap-2 px-1.5 text-[11px] text-muted-foreground">
                    <span className="truncate font-medium" title={row.agentName}>{row.agentName}</span>
                    <time className="shrink-0 tabular-nums">{stamp}</time>
                  </div>
                  {row.kind === 'files' ? (
                    <div className="mt-1 rounded-md border border-border bg-surface2">
                      {row.changes.files.map((file) => {
                        const selection = { ...row.changes, path: file.path };
                        const active = selectedDiff?.turnId === selection.turnId && selectedDiff.path === file.path;
                        return (
                          <button key={file.path} type="button" title={file.path} aria-label={'Open diff for ' + file.path}
                            aria-pressed={active} onClick={() => onOpenDiff(selection)}
                            className={cn('flex min-h-8 w-full min-w-0 items-center gap-1.5 px-2 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', active && 'bg-selection hover:bg-selection')}>
                            <FileDiff aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
                            {file.additions > 0 && <span className="tabular-nums text-status-success">+{file.additions}</span>}
                            {file.deletions > 0 && <span className="tabular-nums text-status-danger">−{file.deletions}</span>}
                            <ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                          </button>
                        );
                      })}
                    </div>
                  ) : row.kind === 'tool' ? (
                    <ActivityTool row={row} onReveal={onReveal} />
                  ) : (
                    <Button type="button" variant="ghost" size="sm" title={row.label} onClick={() => onReveal(row.messageId)}
                      className="h-auto min-h-7 max-w-full justify-start gap-2 px-1.5 text-left text-xs font-normal">
                      <span className="min-w-0 truncate">{row.label}</span>
                      <CornerDownRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                    </Button>
                  )}
                </div>
              );
            })}
          </Trace>
        </div>
      </div>
    </section>
  );
}
