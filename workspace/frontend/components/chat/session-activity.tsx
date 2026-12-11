'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, CircleAlert, CornerDownRight, FileDiff } from 'lucide-react';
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
import { isToolCallMessage } from './message-kinds';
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
  | { kind: 'attention'; label: string }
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
  const actions = new Map(pending.map((action) => [action.id, action]));
  const recordedTurns = new Set<string>();
  const rows: ActivityRow[] = [];
  for (const message of resolveToolPairs(messages).slice().reverse()) {
    if (message.senderType !== 'agent') continue;
    const { messageId, senderName, createdAt, metadata, sessionId } = message;
    const row = { id: messageId, messageId, agentName: senderName, time: createdAt };
    const approval = actions.get(messageId);
    if (approval) rows.push({ ...row, id: `${messageId}:action`, kind: 'attention', label: approval.label });
    const turn = metadata.turn_changes;
    if (turn?.turn_id && turn.status !== 'rolled_back' && turn.changes?.length && !recordedTurns.has(turn.turn_id)) {
      recordedTurns.add(turn.turn_id);
      rows.push({
        ...row, id: `${messageId}:files`, kind: 'files',
        changes: { sessionId, agentName: senderName, turnId: turn.turn_id, files: turn.changes },
      });
    }
    if (isToolCallMessage(message) && !approval) {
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
  running: 'text-selection-foreground',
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
  agents, participants, turns, messages, pending, selectedDiff, onOpenDiff, onReveal,
}: {
  agents: WorkspaceAgent[];
  participants: string[];
  turns: AgentTurn[];
  messages: WorkspaceMessage[];
  pending: PendingAction[];
  selectedDiff: TurnDiffSelection | null;
  onOpenDiff: (selection: TurnDiffSelection) => void;
  onReveal: (id: string) => void;
}) {
  const rows = useMemo(() => collectActivity(messages, pending), [messages, pending]);
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const agentNames = [...new Set([
    ...participants,
    ...turns.map((turn) => turn.agentName),
    ...rows.map((row) => row.agentName),
  ])];
  if (agentNames.length < 2 && rows.length === 0 && !turns.some((turn) => turn.state !== 'idle')) return null;

  const shown = agentFilter ? rows.filter((row) => row.agentName === agentFilter) : rows;

  return (
    <section aria-label="Session activity" className="shrink-0 border-b border-border bg-surface1/50 text-2xs">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="h-6 gap-1 px-1.5 text-2xs text-foreground"
        >
          <ChevronDown className={cn('size-3.5 text-foreground-muted', !expanded && '-rotate-90')} />
          <span>Execution</span>
        </Button>
        <div className="flex min-w-0 flex-wrap gap-1 border-l border-border ps-2" aria-label="Agents in this session">
          {agentNames.map((name) => {
            const turn = turns.find((item) => item.agentName === name);
            const action = pending.find((item) => item.agentName === name);
            const online = agents.some((item) => item.agentName === name && item.status === 'online');
            const state = action ? 'approval'
              : turn?.state === 'error' ? 'error'
              : turn?.state === 'running' ? 'running'
              : turn?.endedAt ? 'completed'
              : online ? 'ready' : 'offline';
            const label = action?.label ?? {
              approval: 'Needs attention', error: 'Failed', running: 'Running',
              completed: 'Completed', ready: 'Ready', offline: 'Offline',
            }[state];
            return (
              <Button
                key={name}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={agentFilter === name}
                onClick={() => { setAgentFilter(agentFilter === name ? null : name); setExpanded(true); }}
                className={cn(
                  'h-6 min-w-0 gap-1.5 border border-transparent px-1.5 text-2xs',
                  agentFilter === name && 'border-selection-border bg-selection hover:bg-selection',
                )}
              >
                <BadgeDot aria-hidden className={cn('shrink-0 opacity-100', statusStyles[state], state === 'offline' && 'opacity-45')} />
                <span className="max-w-32 truncate text-foreground">{name}</span>
                <span className={state === 'approval' ? 'text-status-warning' : 'text-foreground-muted'}>{label}</span>
              </Button>
            );
          })}
        </div>
      </div>
      {expanded && (
        <div className="max-h-36 overflow-y-auto overscroll-contain border-t border-border/60 bg-surface0/65 px-3.5 py-1 has-[[data-slot=trace-collapsible-content][data-state=open]]:max-h-[min(16rem,35dvh)]">
          {shown.length === 0 && <p className="py-1.5 pl-1 text-foreground-muted">No execution events yet.</p>}
          <Trace aria-label="Execution events">
            {shown.map((row) => {
              const time = row.time ? new Date(row.time) : null;
              const stamp = time && !Number.isNaN(time.getTime()) ? timeFormat.format(time) : '';
              return (
                <div key={row.id} role="listitem" className="flex min-h-7 items-start gap-2 rounded-md px-1.5 py-0.5 hover:bg-surface2/65">
                  <time className="hidden w-[5.25rem] shrink-0 py-0.5 font-mono tabular-nums text-foreground-muted sm:block">{stamp}</time>
                  <span className="w-[5rem] shrink-0 truncate py-0.5 text-foreground-muted" title={row.agentName}>{row.agentName}</span>
                  {row.kind === 'files' ? (
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <TraceLine className="px-1.5">
                        <TraceIcon><FileDiff /></TraceIcon>
                        <TraceTitle>Changed</TraceTitle>
                      </TraceLine>
                      {row.changes.files.map((file) => {
                        const selection = { ...row.changes, path: file.path };
                        const active = selectedDiff?.turnId === selection.turnId && selectedDiff.path === file.path;
                        return (
                          <Button
                            key={file.path}
                            type="button"
                            variant="ghost"
                            size="sm"
                            title={file.path}
                            aria-label={`Open diff for ${file.path}`}
                            aria-pressed={active}
                            onClick={() => onOpenDiff(selection)}
                            className={cn(
                              'h-6 min-w-0 gap-1 px-1.5 font-mono text-2xs text-selection-foreground hover:bg-selection hover:text-selection-foreground',
                              active && 'bg-selection',
                            )}
                          >
                            <span className="truncate">{file.path}</span>
                          </Button>
                        );
                      })}
                    </div>
                  ) : row.kind === 'attention' ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      title={row.label}
                      onClick={() => onReveal(row.messageId)}
                      className="h-6 min-w-0 justify-start gap-1.5 px-1.5 text-left text-2xs font-normal text-foreground"
                    >
                      <TraceLine status="pending">
                        <TraceIcon><CircleAlert /></TraceIcon>
                        <TraceTitle>{row.label}</TraceTitle>
                      </TraceLine>
                      <CornerDownRight className="size-3 shrink-0 text-foreground-muted" />
                    </Button>
                  ) : <ActivityTool row={row} onReveal={onReveal} />}
                </div>
              );
            })}
          </Trace>
        </div>
      )}
    </section>
  );
}
