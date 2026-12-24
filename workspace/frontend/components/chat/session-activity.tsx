'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ChevronRight, CircleAlert, CornerDownRight, FileDiff, Files, ShieldCheck, ShieldX,
} from 'lucide-react';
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
import { getStepIcon, isPlaceholderThinking, parseMessageStep } from './step-parser';
import { isAssignmentPlan } from '@/lib/assignments';
import { executionKind } from './message-kinds';
import { resolveToolPairs } from './intermediate-steps';
import { resolveStepDiff, type ExecutionFocus } from './execution-navigation';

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
  | { kind: 'event'; label: string; decision?: 'approved' | 'denied'; retrySource?: WorkspaceMessage }
  | { kind: 'files'; changes: Omit<TurnDiffSelection, 'path'> }
  | {
    kind: 'tool';
    label: string;
    summary?: string;
    input?: string;
    output?: string;
    diff?: TurnDiffSelection;
    status?: TraceStatus;
    Icon: ReturnType<typeof getStepIcon>;
  }
);

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function collectActivity(
  messages: WorkspaceMessage[],
  pending: PendingAction[],
  turnDiffs: ReadonlyMap<string, TurnDiffSelection>,
  workingDir?: string | null,
): ActivityRow[] {
  const attentionIds = new Set(pending.map((action) => action.id));
  const diffBySource = new Map(Array.from(turnDiffs.values()).map((diff) => [diff.sourceMessageId, diff]));
  const approvals = new Map(messages.flatMap((message) => {
    const request = message.metadata.tool_approval_request;
    return request?.approval_id ? [[request.approval_id, message] as const] : [];
  }));
  const assignments = new Map(messages.flatMap((message) =>
    isAssignmentPlan(message.metadata.assignments) && !message.messageId.startsWith('optimistic-')
      ? [[message.metadata.task_id || message.messageId, message] as const] : []));
  const attempts = new Map(assignments);
  const latestRetries = new Map<string, string>();
  for (const message of messages) {
    const original = message.metadata.assignment_retry_of;
    const source = original && assignments.get(original);
    if (source && message.senderType === 'human' && !message.messageId.startsWith('optimistic-')) {
      attempts.set(message.metadata.task_id || message.messageId, source);
      const agent = message.content.match(/^@([\w.-]+)\s/)?.[1];
      if (agent) latestRetries.set(JSON.stringify([source.messageId, agent]), message.metadata.task_id || message.messageId);
    }
  }
  const activeAssignments = new Map<string, string>();
  const legacyFailures = new Map<string, string>();
  for (const message of messages) {
    if (message.senderType !== 'agent') continue;
    const kind = executionKind(message);
    if (kind === 'status') {
      const id = message.metadata.task_id;
      if (id && attempts.has(id)) activeAssignments.set(message.senderName, id);
      else activeAssignments.delete(message.senderName);
    } else if (kind === 'error' || kind === 'message') {
      // Older connectors tagged the start of an assignment but not its error.
      const id = activeAssignments.get(message.senderName);
      if (kind === 'error' && !message.metadata.task_id && id) legacyFailures.set(message.messageId, id);
      activeAssignments.delete(message.senderName);
    }
  }
  const rows: ActivityRow[] = [];
  for (const message of resolveToolPairs(messages).slice().reverse()) {
    const { messageId, senderName, createdAt, metadata } = message;
    const row = { id: messageId, messageId, agentName: senderName, time: createdAt };
    if (message.senderType !== 'agent') {
      const handoff = metadata.handoff_source;
      if (handoff?.message_id && handoff.agent && handoff.recipient) {
        rows.push({ ...row, agentName: handoff.recipient, messageId: handoff.message_id, kind: 'event',
          label: 'Handoff from @' + handoff.agent });
      }
      const response = metadata.tool_approval_response;
      const request = response && approvals.get(response.approval_id);
      if (typeof response?.granted === 'boolean' && request?.sessionId === message.sessionId) {
        rows.push({
          ...row, kind: 'event', agentName: request.senderName, messageId: request.messageId,
          label: response.granted ? 'Tool approved' : 'Tool denied',
          decision: response.granted ? 'approved' : 'denied',
        });
      }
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
    const change = diffBySource.get(messageId);
    if (change) {
      rows.push({ ...row, id: `${messageId}:files`, kind: 'files', changes: change });
    }
    if (!approval && !messageId.startsWith('optimistic-')) {
      const label = kind === 'reasoning' && !isPlaceholderThinking(message) ? 'Reasoning summary'
        : kind === 'plan' ? 'Plan updated'
        : kind === 'status' ? message.content.trim().slice(0, 100)
        : kind === 'error' ? 'Execution failed'
        : kind === 'message' && !turn?.changes?.length && message.content ? 'Reply' : '';
      if (label) {
        const taskId = metadata.task_id || legacyFailures.get(messageId);
        const source = kind === 'error' && taskId ? attempts.get(taskId) : undefined;
        const latestRetry = source && latestRetries.get(JSON.stringify([source.messageId, senderName]));
        const superseded = latestRetry && taskId !== latestRetry;
        const retrySource = !superseded && source?.metadata.assignments?.items.some((item) => item.agent === senderName)
          ? source : undefined;
        rows.push({ ...row, kind: 'event', label, retrySource });
      }
    }
    if (kind === 'tool' && !approval) {
      const step = parseMessageStep(message);
      const label = step.toolDisplay || 'Tool call';
      const summary = step.summary?.toLowerCase().startsWith(`${label.toLowerCase()} `)
        ? step.summary.slice(label.length + 1)
        : step.summary;
      const rawStatus = String(metadata.tool_status ?? metadata.status ?? '').toLowerCase();
      const status = ['failed', 'error', 'blocked', 'denied', 'timed_out'].includes(rawStatus) ? 'error'
        : rawStatus === 'pending' ? 'pending'
        : rawStatus === 'running' || rawStatus === 'in_progress' ? 'running'
        : undefined;
      const rawOutput = metadata.tool_output ?? metadata.tool_result;
      const output = typeof rawOutput === 'string' ? rawOutput : rawOutput == null ? undefined : JSON.stringify(rawOutput, null, 2);
      rows.push({
        ...row, kind: 'tool', label, summary,
        input: step.args, output, status, Icon: getStepIcon(step),
        diff: resolveStepDiff(turnDiffs, message, label, step.args, workingDir),
      });
    }
  }
  return rows;
}

const statusStyles = {
  approval: 'text-status-warning',
  error: 'text-status-danger',
  queued: 'text-foreground-muted',
  running: 'text-primary',
  completed: 'text-status-success',
  ready: 'text-foreground-muted',
  offline: 'text-foreground-extra-muted',
};

function ActivityTool({
  row, focus, onReveal, onOpenDiff,
}: {
  row: Extract<ActivityRow, { kind: 'tool' }>;
  focus: object | null;
  onReveal: (id: string) => void;
  onOpenDiff: (selection: TurnDiffSelection) => void;
}) {
  const { Icon, input, output, status, diff } = row;
  const [open, setOpen] = useState(false);
  useEffect(() => { if (focus) setOpen(true); }, [focus]);
  const diffAction = diff && (
    <Button type="button" size="sm" variant="ghost" mode="icon" className="size-7 shrink-0"
      title={'Open step diff for ' + diff.path} aria-label={'Open step diff for ' + diff.path} onClick={() => onOpenDiff(diff)}>
      <FileDiff aria-hidden className="size-3.5" />
    </Button>
  );
  const statusText = status === 'error' ? 'Unsuccessful' : status === 'pending' ? 'Pending' : status === 'running' ? 'Running' : null;
  const line = (
    <TraceLine status={status}>
      <TraceIcon><Icon /></TraceIcon>
      <TraceTitle className={status ? undefined : 'text-foreground'}>{row.label}</TraceTitle>
      {row.summary && <TraceDescription title={row.summary}>{row.summary}</TraceDescription>}
    </TraceLine>
  );

  if (!input && !output) {
    return (
      <div className="flex min-w-0 items-center">
        <Button type="button" variant="ghost" size="sm" data-execution-trigger onClick={() => onReveal(row.messageId)}
          className="h-6 min-w-0 max-w-full flex-1 justify-start gap-1 px-1.5">
          {line}
          {statusText && <span className="shrink-0 text-[10px] text-muted-foreground">{statusText}</span>}
          <CornerDownRight aria-hidden className="size-3 shrink-0" />
        </Button>
        {diffAction}
      </div>
    );
  }

  return (
    <TraceCollapsible open={open} onOpenChange={setOpen} className="min-w-0 flex-1">
      <div className="flex min-w-0 items-center">
        <TraceCollapsibleTrigger data-execution-trigger className="min-w-0 flex-1 justify-start">
          {line}
          {statusText && <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{statusText}</span>}
        </TraceCollapsibleTrigger>
        {diffAction}
      </div>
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
  agents, participants, turns, messages, pending, selectedDiff, turnDiffs, workingDir, active, focus, onOpenDiff, onReveal, onOpenAgents, onRetryAssignment,
}: {
  agents: WorkspaceAgent[];
  participants: string[];
  turns: AgentTurn[];
  messages: WorkspaceMessage[];
  pending: PendingAction[];
  selectedDiff: TurnDiffSelection | null;
  turnDiffs: ReadonlyMap<string, TurnDiffSelection>;
  workingDir?: string | null;
  active: boolean;
  focus: ExecutionFocus | null;
  onOpenDiff: (selection: TurnDiffSelection) => void;
  onReveal: (id: string) => void;
  onOpenAgents: () => void;
  onRetryAssignment: (source: WorkspaceMessage, agent: string) => Promise<void>;
}) {
  const rows = useMemo(() => collectActivity(messages, pending, turnDiffs, workingDir), [messages, pending, turnDiffs, workingDir]);
  const log = useRef<HTMLDivElement>(null);
  const previousActive = useRef(false);
  const handledFocus = useRef<ExecutionFocus | null>(null);
  const [target, setTarget] = useState<{ rowId: string; path?: string; openTool?: boolean } | null>(null);
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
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
  useEffect(() => {
    const entering = active && !previousActive.current;
    previousActive.current = active;
    if (!active) return;

    if (focus && handledFocus.current !== focus) {
      const row = rows.find((item) => item.messageId === focus.messageId);
      if (row) {
        handledFocus.current = focus;
        setAgentFilter(row.agentName);
        setTarget({ rowId: row.id, openTool: row.kind === 'tool' });
        return;
      }
    }
    if (entering && selectedDiff) {
      const step = selectedDiff.stepMessageId && rows.find((row) => row.id === selectedDiff.stepMessageId && row.kind === 'tool');
      const row = step || rows.find((item) => item.kind === 'files'
        && item.changes.turnId === selectedDiff.turnId && item.changes.agentName === selectedDiff.agentName);
      if (row) {
        setAgentFilter(row.agentName);
        setTarget({ rowId: row.id, path: row.kind === 'files' ? selectedDiff.path : undefined });
      }
    }
  }, [active, focus, rows, selectedDiff]);

  useEffect(() => {
    if (!active || !target) return;
    const frame = requestAnimationFrame(() => {
      const row = Array.from(log.current?.querySelectorAll<HTMLElement>('[data-execution-row]') ?? [])
        .find((node) => node.dataset.executionRow === target.rowId);
      const button = target.path
        ? Array.from(row?.querySelectorAll<HTMLButtonElement>('[data-execution-file]') ?? [])
          .find((node) => node.dataset.executionFile === target.path)
        : row?.querySelector<HTMLButtonElement>('[data-execution-trigger]');
      (button ?? row)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      button?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [active, target]);
  const latestToolByAgent = new Map<string, Extract<ActivityRow, { kind: 'tool' }>>();
  for (const row of rows) {
    if (row.kind === 'tool' && !latestToolByAgent.has(row.agentName)) latestToolByAgent.set(row.agentName, row);
  }
  const hasRun = turns.some((turn) => turn.state === 'running') || queued.size > 0;
  const relevantAgents = agentNames.length ? agents.filter((agent) => agentNames.includes(agent.agentName)) : agents;
  const hasAvailableAgent = relevantAgents.some((agent) => agent.status === 'online' || agent.status === 'launching');

  return (
    <section aria-label="Session activity" className="flex h-full min-h-0 flex-col bg-card">
      {pending.length > 0 && (
        <section aria-label="Needs attention" className="shrink-0 border-b border-border bg-status-muted-warning/45 px-3 py-3">
          <h2 className="mb-1.5 flex items-center gap-2 text-xs font-semibold">
            <CircleAlert aria-hidden className="size-3.5 text-status-warning" /> Needs attention
            <span className="ml-auto rounded bg-status-muted-warning px-1.5 py-0.5 tabular-nums text-status-warning">{pending.length}</span>
          </h2>
          <div className="max-h-36 divide-y divide-border/70 overflow-y-auto rounded-lg border border-status-warning/20 bg-card">
            {pending.map(({ id, agentName, label }) => (
              <button key={id} type="button" onClick={() => onReveal(id)} aria-label={label}
                className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{agentName}</span>
                </span>
                <CornerDownRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </section>
      )}

      {agentNames.length > 0 && (
        <section aria-label="Agents in this session" className="shrink-0 border-b border-border bg-surface2 px-3 py-2.5">
          <h2 className="mb-1.5 text-xs font-semibold text-muted-foreground">Agents</h2>
          <div className="max-h-[min(12rem,25vh)] space-y-0.5 overflow-y-auto">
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
              const latestTool = latestToolByAgent.get(name);
              const toolStartedDuringTurn = turn?.startedAt && latestTool?.time
                && Date.parse(latestTool.time) >= Date.parse(turn.startedAt);
              const currentTool = state === 'running' && toolStartedDuringTurn
                && (latestTool.status === 'running' || latestTool.status === 'pending') ? latestTool : null;
              const summary = currentTool?.summary?.trim();
              const currentAction = currentTool && (summary && !/^[{\[]/.test(summary)
                ? `${currentTool.label} · ${summary}`
                : currentTool.label);
              return (
                <button key={name} type="button" aria-pressed={filteredAgent === name}
                  aria-label={name + ' ' + label} aria-description={currentAction || undefined}
                  onClick={() => setAgentFilter(filteredAgent === name ? null : name)}
                  className={cn(
                    'flex min-h-8 w-full items-center gap-2 rounded-md border border-transparent px-2 text-left text-[13px] hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    filteredAgent === name && 'border-border bg-card hover:bg-card',
                  )}>
                  <BadgeDot aria-hidden className={cn('shrink-0 opacity-100', statusStyles[state], state === 'running' && 'motion-safe:animate-pulse')} />
                  <span className="min-w-0 flex-1 py-1">
                    <span className="block truncate font-medium">{name}</span>
                    {currentAction && <span className="block truncate text-xs text-muted-foreground" title={currentAction}>{currentAction}</span>}
                  </span>
                  <span className={cn('max-w-[45%] truncate text-[11px] font-medium', statusStyles[state])}
                    title={label}>{label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex min-h-0 flex-1 flex-col bg-background">
        {(rows.length > 0 || filteredAgent) && (
          <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-border bg-card px-3 text-xs">
            <h2 className="min-w-0 truncate font-semibold">Execution log</h2>
            <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{shown.length} {shown.length === 1 ? 'event' : 'events'}</span>
            {filteredAgent && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setAgentFilter(null)} className="h-6 shrink-0 px-1.5">
                Clear filter
              </Button>
            )}
          </div>
        )}
        <div ref={log} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2">
          {shown.length === 0 && (
            <div className="mx-1 flex items-start gap-2.5 border-b border-border py-4">
              <Activity aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="text-[13px] font-medium">
                  {filteredAgent ? 'No events from this agent' : hasRun ? 'Waiting for the first event' : 'No execution yet'}
                </p>
                {!filteredAgent && (!hasAvailableAgent && !hasRun && pending.length === 0 ? (
                  <Button type="button" size="sm" variant="ghost" onClick={onOpenAgents} className="mt-1 h-6 px-0">
                    {agents.length > 0 ? 'Manage connections' : 'Connect an agent'}
                  </Button>
                ) : (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {pending.length > 0 ? 'Review the request above to continue.' : hasRun ? 'Tool activity will appear here as it arrives.' : 'Send a task in the conversation to start a run.'}
                  </p>
                ))}
              </div>
            </div>
          )}
          <Trace aria-label="Execution events">
            {shown.map((row) => {
              const time = row.time ? new Date(row.time) : null;
              const stamp = time && !Number.isNaN(time.getTime()) ? timeFormat.format(time) : '';
              return (
                <div key={row.id} role="listitem" data-execution-row={row.id} data-execution-focus={target?.rowId === row.id ? 'true' : undefined}
                  className={cn('relative min-w-0 border-l border-border pb-3 pl-3 before:absolute before:-left-[3px] before:top-2 before:size-[5px] before:rounded-full before:bg-muted-foreground/50', target?.rowId === row.id && 'rounded-r-md bg-selection/65 before:bg-primary')}>
                  <div className="flex min-w-0 items-center justify-between gap-2 px-1.5 text-[11px] text-muted-foreground">
                    <span className="truncate font-medium" title={row.agentName}>{row.agentName}</span>
                    <time className="shrink-0 tabular-nums">{stamp}</time>
                  </div>
                  {row.kind === 'files' ? (
                    <div className="mt-1 overflow-hidden rounded-lg border border-border bg-surface2">
                      <div className="flex items-center gap-1.5 border-b border-border bg-background px-2 py-1.5 text-xs text-muted-foreground">
                        <Files aria-hidden className="size-3.5 shrink-0" />
                        {row.changes.files.length} {row.changes.files.length === 1 ? 'file changed' : 'files changed'}
                      </div>
                      {row.changes.files.map((file) => {
                        const selection = { ...row.changes, path: file.path };
                        const active = selectedDiff?.turnId === selection.turnId && selectedDiff.path === file.path;
                        return (
                          <button key={file.path} type="button" title={file.path} data-execution-file={file.path} aria-label={'Open diff for ' + file.path}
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
                    <ActivityTool row={row} focus={target?.rowId === row.id && target.openTool ? target : null} onReveal={onReveal} onOpenDiff={onOpenDiff} />
                  ) : (
                    <div className="flex min-w-0 items-center gap-1">
                      <Button type="button" variant="ghost" size="sm" data-execution-trigger title={row.label} onClick={() => onReveal(row.messageId)}
                        className="h-auto min-h-7 min-w-0 justify-start gap-2 px-1.5 text-left text-xs font-normal">
                        {row.decision === 'approved' && <ShieldCheck aria-hidden className="size-3.5 text-status-success" />}
                        {row.decision === 'denied' && <ShieldX aria-hidden className="size-3.5 text-status-warning" />}
                        <span className="min-w-0 truncate">{row.label}</span>
                        <CornerDownRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                      </Button>
                      {row.retrySource && (
                        <Button type="button" variant="outline" size="sm" className="ml-auto shrink-0"
                          aria-label={`Retry assignment for @${row.agentName}`}
                          disabled={retrying !== null || turns.some((turn) => turn.agentName === row.agentName && turn.state === 'running')}
                          onClick={async () => {
                            if (!row.retrySource) return;
                            setRetrying(row.id);
                            try {
                              await onRetryAssignment(row.retrySource, row.agentName);
                            } finally {
                              setRetrying(null);
                            }
                          }}>
                          {retrying === row.id ? 'Retrying…' : 'Retry'}
                        </Button>
                      )}
                    </div>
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
