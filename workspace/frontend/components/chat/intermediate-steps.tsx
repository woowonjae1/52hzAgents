'use client';

import { Hint } from '@/components/ui/hint';
import { memo, useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { formatElapsed } from '@/lib/use-elapsed';
import {
  Brain,
  Wrench,
  Activity,
  Pencil,
  Eye,
  Terminal,
  Search,
  Clock,
  Users,
  RefreshCw,
  ListTodo,
  Copy,
  Check,
  CheckCircle2,
  Circle,
  Ban,
  Dot,
  GitFork,
  Bot,
  Cpu,
  Layers,
  ChevronRight,
  ChevronDown,
  FileDiff,
} from 'lucide-react';
import { AgentTranscriptRow } from './agent-transcript-row';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { AgentActivity, type AgentActivityItem } from '@/components/agents/agent-activity';
import { toolActivity } from './tool-activity';
import { resolveStepDiff, useTranscriptExecution } from './execution-navigation';
import { Button } from '@/components/ui/button';
import { WorkingIndicator } from './working-indicator';
import { EventLine, EventLineAction, EventLinePre } from '@/components/ai-elements/event-line';
import { SubagentList } from '@/components/ai-elements/subagent-list';
import { MarkdownContent } from './markdown-content';
import type { WorkspaceMessage, WorkspaceAgent } from '@/lib/types';
import { isToolCallMessage, isThinkingText } from './message-kinds';

import {
  type SubagentInfo,
  type ParsedStep,
  parseMessageStep,
  parseSubagentsPayload,
  parseStepContent,
  cleanToolName,
  extractToolSummary,
  TOOL_ICONS,
  getStepIcon,
  isPlaceholderThinking,
  describeStep,
} from './step-parser';
import {
  ChatAggregatedToolEntries,
  ChatToolSummary,
  ToolStatusDot,
  type AggregatedToolEntry,
} from './chat-tool-entries';

export {
  type SubagentInfo,
  type ParsedStep,
  describeStep,
  cleanToolName,
  extractToolSummary,
  ChatAggregatedToolEntries,
  ChatToolSummary,
  ToolStatusDot,
  type AggregatedToolEntry,
};

function SubagentTree({ subagents }: { subagents: SubagentInfo[] }) {
  const [open, setOpen] = useState(true);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  if (!subagents || subagents.length === 0) return null;

  return (
    <div className="my-2 rounded-xl border border-border bg-surface1/70 backdrop-blur-md p-3">
      {/* Root Header */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-left group"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <GitFork className="size-3.5" />
          </span>
          <span className="text-xs font-semibold text-foreground tracking-tight">
            Subagents Pool ({subagents.length} Concurrent Worker{subagents.length > 1 ? 's' : ''})
          </span>
          <span className="text-3xs font-mono px-1.5 py-0.5 rounded bg-surface2 text-foreground-muted border border-border/60">
            Parallel Delegations
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-foreground-extra-muted">
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </div>
      </button>

      {/* Subagents Nested Tree */}
      {open && (
        <div className="mt-2.5 space-y-2 border-l-2 border-primary/30 pl-3 ml-2.5">
          {subagents.map((agent, i) => {
            const isRunning = agent.status === 'running';
            return (
              <div key={agent.index ?? i} className="rounded-lg border border-border/60 bg-surface2/60 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="flex size-5 items-center justify-center rounded-md bg-surface3 text-foreground-muted">
                      <Bot className="size-3" />
                    </span>
                    <span className="text-xs font-semibold text-foreground truncate">
                      {agent.role}
                    </span>
                    <span className="text-3xs font-mono px-1.5 py-0.2 rounded bg-surface3 text-foreground-muted">
                      {agent.typeName}
                    </span>
                    {agent.workspace && agent.workspace !== 'inherit' && (
                      <span className="text-3xs font-mono px-1.5 py-0.2 rounded bg-surface2/10 text-foreground-muted">
                        ws:{agent.workspace}
                      </span>
                    )}
                    {agent.model && agent.model !== 'inherit' && (
                      <span className="text-3xs font-mono px-1.5 py-0.2 rounded bg-status-warning/10 text-status-warning">
                        {agent.model}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isRunning ? (
                      <span className="inline-flex items-center gap-1 text-3xs font-medium text-status-success">
                        <span className="size-1.5 rounded-full bg-status-success animate-pulse" />
                        <span>Working</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-3xs font-medium text-foreground-muted">
                        <Check className="size-3 text-status-success" />
                        <span>Ready</span>
                      </span>
                    )}
                    <Hint label="Copy subagent prompt">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(agent.prompt);
                          setCopiedId(agent.index ?? i);
                          setTimeout(() => setCopiedId(null), 2000);
                        }}
                        className="p-1 rounded text-foreground-extra-muted hover:text-foreground hover:bg-surface3 transition-colors"
                      >
                        {copiedId === (agent.index ?? i) ? (
                          <Check className="size-3 text-status-success" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                      </button>
                    </Hint>
                  </div>
                </div>

                {agent.prompt && (
                  <div className="text-2xs font-mono text-foreground-muted bg-surface1/80 border border-border/60 p-2 rounded-md whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                    {agent.prompt}
                  </div>
                )}

                {/* Subagent Internal Steps Trace */}
                {agent.steps && agent.steps.length > 0 && (
                  <div className="mt-1 space-y-1 pl-2 border-l border-border/60">
                    {agent.steps.map((st, sIdx) => (
                      <div key={sIdx} className="flex items-center gap-1.5 text-3xs font-mono text-foreground-extra-muted">
                        <span>└──</span>
                        <span className="font-semibold text-foreground-muted">{st.tool}:</span>
                        <span className="truncate">{st.summary}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Step Item ──

const SingleStep = memo(function SingleStep({ message, live }: { message: WorkspaceMessage; live?: boolean }) {
  // No `expanded` state: the disclosure is a native `<details>` inside
  // `EventLine` now, so nothing here owns open/closed.
  const [copied, setCopied] = useState(false);

  if (message.messageType === 'todos') {
    const todos = (message.metadata?.todos as Array<{ content: string; status: string; assignee?: string }>) || [];
    if (!todos.length) return null;
    return (
      <div className="py-0.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
          <ListTodo className="size-3.5 shrink-0 text-foreground-muted" />
          <span className="font-medium">To-do list</span>
        </div>
        <div className="ml-[22px] space-y-0.5">
          {todos.map((t, i) => (
            <div key={i} className="flex items-baseline gap-1.5 text-xs">
              {t.status === 'completed' ? (
                <Check className="size-3 shrink-0 text-foreground-extra-muted" />
              ) : t.status === 'in_progress' ? (
                <Dot className="size-3 shrink-0 text-foreground-muted" />
              ) : t.status === 'cancelled' ? (
                <Ban className="size-3 shrink-0 text-foreground-extra-muted" />
              ) : (
                <Circle className="size-3 shrink-0 text-foreground-extra-muted opacity-50" />
              )}
              {/* Shimmer on the active item, matching `TodoList` and every other
                  in-flight thing in the app. Was a spinning primary-coloured
                  `Loader2` beside a green `CheckCircle2` -- a two-colour status
                  scheme inside a step body, three levels deep in the transcript. */}
              <span className={cn(
                t.status === 'in_progress' && 'event-running',
                (t.status === 'completed' || t.status === 'cancelled') && 'line-through text-foreground-extra-muted'
              )}>{t.content}</span>
              {t.assignee && (
                <span className="text-muted-foreground/50 text-3xs">{t.assignee}</span>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isPlaceholderThinking(message)) return null;

  const parsed = isToolCallMessage(message)
    ? parseMessageStep(message)
    : message.messageType === 'thinking'
    ? { type: 'thinking' as const, text: message.content }
    : parseStepContent(message.content);
  const Icon = getStepIcon(parsed);
  const hasDetail = parsed.type === 'tool_call' && !!parsed.args;
  const isThinkingWithContent = parsed.type === 'thinking' && !!parsed.text && parsed.text !== 'thinking...' && parsed.text.toLowerCase() !== 'thinking';

  if (isThinkingWithContent) {
    // A `**Thinking:**` prefix inside a status message -- the shape a couple of
    // connectors use instead of a real thinking event. Collapsed by default like
    // any other thought, and indented off the shared rail rather than the
    // hand-measured `ml-[22px]` that used to approximate it.
    return (
      <EventLine icon={<Icon />} label="Thought">
        <div className="whitespace-pre-wrap py-0.5 text-xs leading-relaxed text-foreground-muted">
          {parsed.text}
        </div>
      </EventLine>
    );
  }

  if (parsed.type === 'subagents' && parsed.subagents && parsed.subagents.length > 0) {
    const agentItems = parsed.subagents.map((a) => ({
      name: a.role || a.typeName || 'Subagent',
      role: a.role,
      model: a.model && a.model !== 'inherit' ? a.model : undefined,
      workspace: a.workspace,
      prompt: a.prompt,
      status: a.status || 'running',
      steps: a.steps,
    }));
    const completedCount = agentItems.filter((a) => a.status === 'completed').length;
    return (
      <SubagentList
        agents={agentItems}
        completedCount={completedCount}
        showSummary={agentItems.length > 1}
        summaryAgent={{ name: 'Synthesis Lead', model: 'Lead Orchestrator' }}
      />
    );
  }

  if (parsed.type === 'tool_call') {
    /*
     * The last block in the transcript that still drew its own frame.
     *
     * It was a full-width `rounded-lg border px-2.5 py-1.5` row holding a 20px
     * `bg-surface3` icon TILE, a `ChevronRight` pinned to the far right by
     * `ml-auto`, and — once expanded — a second bordered, shadowed card with its
     * own header bar. Three frames for one event. Since every tool call draws
     * through here, it was also the most-seen block in the app, so P0 unifying
     * `ai-elements/*` while leaving this alone meant the thing people look at
     * most was the thing still shaped differently from everything else.
     *
     * Now it is an `EventLine` like a plan, a diff or an approval prompt: the
     * icon and the chevron share one 16px slot at the head of the row, the
     * argument sits in a chip, and the expanded body uses the shared rail and
     * the shared `<pre>` instead of a card.
     */
    const formattedArgs = (() => {
      if (!parsed.args) return '';
      const trimmed = parsed.args.trim();
      if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try {
          return JSON.stringify(JSON.parse(trimmed), null, 2);
        } catch {
          return parsed.args;
        }
      }
      return parsed.args;
    })();

    return (
      <EventLine
        icon={<Icon />}
        label={parsed.toolDisplay || 'Tool'}
        detail={parsed.summary || undefined}
        state={(() => {
          const status = String(message.metadata?.tool_status || '').toLowerCase();
          if (status === 'failed' || status === 'error') return 'failed' as const;
          if (status === 'blocked') return 'blocked' as const;
          if (status === 'running' || status === 'pending' || status === 'in_progress') {
            // Still 'running' here means no end was reported for this call (a
            // reported end is folded in by resolveToolPairs). It is only drawn
            // as running while it is the live edge of a live trace; once the
            // trace has moved on or settled it reads as done. No age cutoff:
            // a 10-minute `npm install` at the live edge IS still running.
            return live ? ('running' as const) : ('ok' as const);
          }
          return 'ok' as const;
        })()}
        startTime={message.createdAt ? Date.parse(message.createdAt) : null}
        actions={
          hasDetail ? (
            <EventLineAction
              title="Copy parameters"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                if (parsed.args) {
                  navigator.clipboard.writeText(formattedArgs || parsed.args);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }
              }}
            >
              {copied ? <Check className="size-3 text-status-success" /> : <Copy className="size-3" />}
            </EventLineAction>
          ) : undefined
        }
      >
        {hasDetail && parsed.args ? <EventLinePre>{formattedArgs || parsed.args}</EventLinePre> : undefined}
      </EventLine>
    );
  }

  return (
    <div>
      {/*
        Three in-flight states announced three different ways: an amber pulsing
        icon, a violet spinning icon beside violet pulsing italic text, and a
        green icon. Violet was a fifth hue with no token behind it, and "Vibing
        ..." did not say what was happening. All three now use the one running
        signal (`.event-running`) on the words, with the icon left as a quiet
        glyph on the text baseline.
      */}
      <div className="flex items-baseline gap-2 text-xs py-0.5 text-foreground-extra-muted">
        <Icon className="size-3.5 shrink-0 translate-y-px" />
        {parsed.type === 'compacting' && (
          <span className="event-running">Compacting the conversation</span>
        )}
        {parsed.type === 'status' && <span className="text-foreground-muted font-mono text-2xs">{parsed.text}</span>}
        {parsed.type === 'thinking' && <span className="event-running text-2xs">thinking</span>}
      </div>
    </div>
  );
});

function ActivityIndicator({ startTime }: { startTime?: number | null }) {
  return (
    <div className="py-1.5">
      <WorkingIndicator startTime={startTime} />
    </div>
  );
}

/**
 * Consecutive `thinking` messages become ONE run.
 *
 * This is the fix for a trace that rendered as four separate lightbulb rows,
 * each holding a fragment of a single thought. The cause was one line in
 * `chat-messages.tsx`:
 *
 *     const thinkingOnly = own.every((m) => m.messageType === 'thinking');
 *
 * An all-or-nothing test. A run of pure `thinking` was handed to
 * `ThinkingMessage`, which joins the fragments and renders one clean `Thinking`
 * event — but a SINGLE interleaved `status` message ("Antigravity is
 * reasoning…", "idle") flipped that test false and demoted the entire run to
 * per-message rows. Since connectors emit a status at the start and end of
 * nearly every turn, the clean path almost never ran while the agent was
 * actually working. The tidy version only appeared after the answer landed,
 * which is why the transcript seemed to change design halfway through a reply.
 *
 * Segmenting here rather than fixing that predicate is deliberate: the grouping
 * in `chat-messages.tsx` also decides avatar/header suppression and per-sender
 * separation, and loosening its test would change all of that at once. This
 * keeps the blast radius to how a run is drawn.
 */
type StepRun =
  /** Chain-of-thought. Collapsed behind a "Thought" disclosure. */
  | { kind: 'thinking'; messages: WorkspaceMessage[] }
  /**
   * The reply itself, streamed early (`reply_preview`). Rendered as prose — it
   * IS the answer, so putting it inside a disclosure labelled "Thought" is what
   * made the same text appear twice under two different headings. It only
   * reaches here while it is still the live edge; once the real message lands,
   * `chat-messages.tsx` drops it outright.
   */
  | { kind: 'reply'; messages: WorkspaceMessage[] }
  | { kind: 'step'; message: WorkspaceMessage };

/**
 * Fragments of one thought, rejoined cleanly.
 * Complete sentences / paragraphs receive blank lines, while mid-sentence streaming
 * fragments are connected seamlessly without breaking into jagged lines.
 */
function joinThoughts(messages: WorkspaceMessage[]): string {
  if (messages.length === 0) return '';
  if (messages.length === 1) return messages[0].content;

  let result = '';
  for (let i = 0; i < messages.length; i++) {
    const text = messages[i].content;
    if (!text) continue;
    const trimmed = text.trim();
    if (!trimmed) continue;
    if (!result) {
      result = text;
      continue;
    }
    // If new text is an accumulated superset, replace with the fuller text
    if (trimmed.startsWith(result.trim())) {
      result = text;
      continue;
    }
    // If we already fully contain this exact prefix, skip duplicate
    if (result.trim().startsWith(trimmed)) {
      continue;
    }
    // If the exact same fragment was just appended at the tail, skip duplicate
    if (result.trim().endsWith(trimmed)) {
      continue;
    }
    if (result.endsWith('\n\n') || text.startsWith('\n\n')) {
      result = result + text;
    } else if (result.endsWith('\n') || text.startsWith('\n')) {
      result = result + '\n' + text.trimStart();
    } else if (/[。！？.!?\n]$/.test(result.trimEnd())) {
      result = result.trimEnd() + '\n\n' + text.trimStart();
    } else {
      const needsSpace = /[a-zA-Z0-9]$/.test(result) && /^[a-zA-Z0-9]/.test(text);
      result = result + (needsSpace ? ' ' : '') + text;
    }
  }
  return result;
}

/**
 * Wall time from the run's first fragment to its last.
 *
 * The only honest duration available for a finished thought: the caller holds
 * both ends, whereas `Reasoning` alone can see only where it started — which is
 * how a twenty-minute-old reply came to report `Thought 1367.1s`. Returns
 * undefined for a single fragment, since a one-message run has no measurable
 * span and `0.0s` would claim it was instant.
 */
function runDuration(messages: WorkspaceMessage[]): number | undefined {
  const first = messages[0]?.createdAt;
  const last = messages[messages.length - 1]?.createdAt;
  if (!first || !last || messages.length < 2) return undefined;
  const ms = new Date(last).getTime() - new Date(first).getTime();
  return ms > 0 ? ms : undefined;
}

/** A trace shorter than this carries no elapsed time in its header: 4s is the normal case. */
const TRACE_ELAPSED_MIN_MS = 15_000;

const OPEN_TOOL_STATUSES = new Set(['', 'running', 'pending', 'in_progress']);

/**
 * Fold each tool call's start and end into ONE step, in its final state.
 *
 * Adapters report a call as two messages -- 'running' when it starts, 'ok' /
 * 'failed' when it ends -- sharing `metadata.tool_call_id`. Drawn one per
 * message, the start line said "running" for ever and the end drew a second
 * line under it. Paired here by sender + id: the step keeps the start's
 * position, arguments and start time, and takes the end's status and summary.
 * Calls without an id, or with no reported end, pass through unchanged.
 */
export function resolveToolPairs(steps: WorkspaceMessage[]): WorkspaceMessage[] {
  const keyOf = (m: WorkspaceMessage) => {
    const id = m.metadata?.tool_call_id;
    return isToolCallMessage(m) && typeof id === 'string' && id ? `${m.senderName}\u0000${m.metadata.turn_id ?? m.metadata.task_id ?? ""}\u0000${id}` : null;
  };
  const statusOf = (m: WorkspaceMessage) => String(m.metadata?.tool_status || '').toLowerCase();

  const ends = new Map<string, WorkspaceMessage>();
  for (const m of steps) {
    const k = keyOf(m);
    if (k && !OPEN_TOOL_STATUSES.has(statusOf(m))) ends.set(k, m);
  }
  if (ends.size === 0) return steps;

  const drawn = new Set<string>();
  const out: WorkspaceMessage[] = [];
  for (const m of steps) {
    const k = keyOf(m);
    const end = k ? ends.get(k) : undefined;
    if (!k || !end) {
      out.push(m);
      continue;
    }
    if (drawn.has(k)) continue; // the pair is already drawn at its first message
    drawn.add(k);
    if (m === end) {
      out.push(m); // an end whose start never arrived
      continue;
    }
    const endSummary = end.metadata?.tool_summary;
    const output = end.metadata?.tool_output ?? end.metadata?.tool_result;
    out.push({
      ...m,
      metadata: {
        ...m.metadata,
        tool_status: end.metadata?.tool_status,
        ...(typeof endSummary === 'string' && endSummary ? { tool_summary: endSummary } : {}),
        ...(output != null ? { tool_output: output } : {}),
      },
    });
  }
  return out;
}

function coalesceThinking(steps: WorkspaceMessage[]): StepRun[] {
  // Group by tool step boundaries:
  // Non-step messages (tool calls) separate execution phases.
  // Within each phase, consolidate thinking runs and reply previews
  // so a single phase doesn't fragment into 10 interleaved micro-boxes.
  const phases: {
    thinking: WorkspaceMessage[];
    replies: WorkspaceMessage[];
    tools: WorkspaceMessage[];
  }[] = [];

  let currentPhase = {
    thinking: [] as WorkspaceMessage[],
    replies: [] as WorkspaceMessage[],
    tools: [] as WorkspaceMessage[],
  };

  const isPunctuationOnly = (text?: string | null) => {
    if (!text) return true;
    const trimmed = text.trim();
    return !trimmed || /^[.\s,，。！？!?\-_/\\:：;；…·]+$/.test(trimmed);
  };

  for (const step of steps) {
    if (isPlaceholderThinking(step)) continue;

    const isThinkingMsg = isThinkingText(step);
    if (!isThinkingMsg) {
      // Tool call or status message ends current thinking/reply phase
      currentPhase.tools.push(step);
      phases.push(currentPhase);
      currentPhase = { thinking: [], replies: [], tools: [] };
      continue;
    }

    const isReply = step.metadata?.reply_preview === true;
    const content = step.content?.trim() || '';

    // If it's pure punctuation or empty, merge into current reply or thinking if available, else skip
    if (isPunctuationOnly(content)) {
      if (currentPhase.replies.length > 0) {
        currentPhase.replies.push(step);
      } else if (currentPhase.thinking.length > 0) {
        currentPhase.thinking.push(step);
      }
      continue;
    }

    if (isReply) {
      currentPhase.replies.push(step);
    } else {
      // If a tiny thinking fragment (< 15 chars) arrives while replies are already streaming
      // and without any prior thinking in this phase, treat as continuation of reply preview
      if (currentPhase.replies.length > 0 && content.length <= 15 && currentPhase.thinking.length === 0) {
        currentPhase.replies.push(step);
      } else {
        currentPhase.thinking.push(step);
      }
    }
  }
  if (currentPhase.thinking.length > 0 || currentPhase.replies.length > 0 || currentPhase.tools.length > 0) {
    phases.push(currentPhase);
  }

  const runs: StepRun[] = [];
  for (const phase of phases) {
    if (phase.thinking.length > 0) {
      runs.push({ kind: 'thinking', messages: phase.thinking });
    }
    if (phase.replies.length > 0) {
      runs.push({ kind: 'reply', messages: phase.replies });
    }
    for (const tool of phase.tools) {
      runs.push({ kind: 'step', message: tool });
    }
  }

  return runs;
}

function isTerminalStatus(step: WorkspaceMessage) {
  return (
    step.messageType === 'status' &&
    /stopped|stopping failed/i.test(step.content)
  );
}

// ── Tool Calls Disclosure ──

interface ToolCallsDisclosureProps {
  steps: WorkspaceMessage[];
  defaultOpen?: boolean;
}

/**
 * The tool activity that led to a reply, rendered INSIDE that reply's bubble and
 * collapsed by default.
 *
 * Tool activity arrives as separate `status` events, so it used to render as its
 * own block above the messages, with every agent's steps interleaved in one
 * list — in a multi-agent channel it was impossible to tell who had done what.
 * Attaching the steps to their author's message makes attribution structural,
 * and collapsing them keeps the conversation readable while the detail stays one
 * click away.
 */
export const ToolCallsDisclosure = memo(function ToolCallsDisclosure({
  steps,
  defaultOpen = false,
}: ToolCallsDisclosureProps) {
  return <TraceActivity steps={steps || []} defaultOpen={defaultOpen} />;
});

/** Readable height of a finished trace before it scrolls inside itself. */
const TRACE_MAX_HEIGHT = 360;
/** The live window: only the newest few rows, gliding up as more arrive. */
const LIVE_TRACE_HEIGHT = 224;

/**
 * An agent's run of steps, live or finished, as one `AgentActivity`.
 *
 * THE TRACE IS AN ASIDE, AND IT MUST LOOK LIKE ONE. Drawn as a stack of
 * "Thought" cards and "2 parallel tools  bash, bash" rows it read as part of the
 * answer: same type scale, same left margin, and a batch of tools named only by
 * how many there were. Here the agent's own words are quiet lines, every tool
 * call is its own "Action  target" row, and the window is capped -- live it
 * shows the newest rows and glides, finished it folds to one line -- so a long
 * run never pushes the answer off screen.
 *
 * One component for both states on purpose: when the turn ends the same
 * instance flips from working to complete and folds itself, instead of a live
 * block being swapped for a different-looking settled one.
 *
 * The reply that is being typed out is NOT part of the window. It is the
 * answer, so it is drawn below as the answer -- inside a 224px viewport it would
 * scroll past like a log line.
 */
const TraceActivity = memo(function TraceActivity({
  steps,
  live = false,
  multiAgent = false,
  defaultOpen = false,
}: {
  steps: WorkspaceMessage[];
  live?: boolean;
  multiAgent?: boolean;
  defaultOpen?: boolean;
}) {
  const navigation = useTranscriptExecution();
  const focus = navigation?.focus && steps.some((step) => step.messageId === navigation.focus?.messageId) ? navigation.focus : null;
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { if (focus) setOpen(true); }, [focus]);

  const model = useMemo(() => {
    const visible = steps.filter((st) => !isPlaceholderThinking(st));
    const senders: { sender: string; steps: WorkspaceMessage[] }[] = [];
    for (const step of visible) {
      const last = senders[senders.length - 1];
      if (last && last.sender === step.senderName) last.steps.push(step);
      else senders.push({ sender: step.senderName, steps: [step] });
    }

    const items: AgentActivityItem[] = [];
    let tail: WorkspaceMessage[] | null = null;
    let thoughts = 0;
    senders.forEach((group, gi) => {
      let runs = coalesceThinking(resolveToolPairs(group.steps));
      const isLast = gi === senders.length - 1;
      const edge = runs[runs.length - 1];
      // The live edge, when it is the reply being typed, is the answer.
      if (live && isLast && edge && edge.kind === 'reply') {
        tail = edge.messages;
        runs = runs.slice(0, -1);
      }
      thoughts += runs.filter((r) => r.kind === 'thinking').length;
      if (multiAgent && gi > 0) {
        items.push({
          id: `who-${gi}`,
          type: 'custom',
          node: (
            <div className="flex items-baseline gap-1.5 pt-1">
              <AgentAvatar name={group.sender} size={14} className="translate-y-px" />
              <span className="text-3xs font-medium text-foreground-muted">{group.sender}</span>
            </div>
          ),
        });
      }
      items.push(...runsToActivity(runs, { live: live && isLast, prefix: `g${gi}`, navigation }));
    });

    const calls = items.filter((item) => item.type === 'tool');
    const failures = calls.filter((call) => call.status === 'failed' || call.status === 'blocked');
    const actions = new Map<string, number>();
    for (const { action } of calls) {
      const unit = action === 'read' ? 'read' : action === 'edit' || action === 'write' ? 'edit'
        : action === 'run' ? 'command' : action === 'search' ? 'search' : 'tool call';
      actions.set(unit, (actions.get(unit) ?? 0) + 1);
    }
    const overview = Array.from(actions, ([unit, count]) =>
      count + ' ' + unit + (count === 1 ? '' : unit === 'search' ? 'es' : 's'));
    if (thoughts) overview.unshift('Reasoning');
    const first = visible[0]?.createdAt;
    return {
      items,
      tail: tail as WorkspaceMessage[] | null,
      overview: items.every((item) => item.type === 'tool' || item.type === 'text') ? overview.join(' · ') : null,
      stepCount: items.length,
      failures: failures.length,
      elapsedMs: runDuration(visible),
      startTime: first ? new Date(first).getTime() : undefined,
    };
  }, [steps, live, multiAgent, navigation]);

  const { items, tail, overview, stepCount, elapsedMs, startTime, failures } = model;
  if (!live && items.length === 0) return null;

  /* The elapsed time only speaks when it has news (see Reasoning). */
  const elapsed = elapsedMs && elapsedMs >= TRACE_ELAPSED_MIN_MS ? formatElapsed(elapsedMs) : null;

  return (
    <>
      <AgentActivity
        items={items}
        status={live ? 'working' : 'complete'}
        open={open}
        onOpenChange={setOpen}
        collapseOnComplete={!focus}
        followLive={!focus}
        maxHeight={live ? LIVE_TRACE_HEIGHT : TRACE_MAX_HEIGHT}
        duration={(elapsedMs ?? 0) / 1000}
        renderWorkingStatus={() => <ActivityIndicator startTime={startTime} />}
        summary={
          <>
            {overview || (stepCount === 1 ? 'Activity' : stepCount + ' steps')}
            {failures > 0 && <span className="text-status-danger"> · {failures} unsuccessful</span>}
            {elapsed && <span className="font-normal text-muted-foreground/70"> · {elapsed}</span>}
          </>
        }
        className="min-w-0"
      />
      {tail && (
        <div className="py-0.5 text-sm leading-relaxed text-foreground">
          <MarkdownContent content={joinThoughts(tail)} />
          <span className="streaming-cursor" aria-hidden />
        </div>
      )}
    </>
  );
});

/**
 * A finished run of steps as `AgentActivity` rows.
 *
 * Thoughts become quiet paragraphs, tool calls become "Action target" rows that
 * open to their arguments, and everything this mapping does not know (a to-do
 * list, a subagent tree, a status line) is drawn by the same `SingleStep` the
 * live trace uses, so nothing that was visible before is lost.
 */
function runsToActivity(
  runs: StepRun[],
  { live = false, prefix = 'r', navigation }: { live?: boolean; prefix?: string; navigation?: ReturnType<typeof useTranscriptExecution> } = {}
): AgentActivityItem[] {
  const items: AgentActivityItem[] = [];

  const pushText = (key: string, text: string, reasoning?: WorkspaceMessage[]) => {
    text
      .split(/\n{2,}/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean)
      .forEach((paragraph, i) =>
        items.push({
          id: `${key}-${i}`,
          type: 'text',
          content: (
            <div className="flex min-w-0 items-start gap-1">
              <div className="min-w-0 flex-1 text-[13px] leading-relaxed [&_li]:text-muted-foreground [&_p]:my-0 [&_p]:text-muted-foreground">
                <MarkdownContent content={paragraph} />
              </div>
              {i === 0 && navigation && reasoning?.[0] && (
                <Button type="button" variant="ghost" mode="icon" size="sm" className="size-7"
                  title="Locate reasoning in execution" aria-label="Locate reasoning in execution"
                  onClick={() => navigation.inspect(reasoning[0].messageId)}>
                  <ListTodo aria-hidden className="size-3.5" />
                </Button>
              )}
            </div>
          ),
        })
      );
  };

  const pushStep = (message: WorkspaceMessage, key: string, running = false) => {
    if (isPlaceholderThinking(message)) return;
    const parsed =
      message.messageType === 'todos'
        ? null
        : isToolCallMessage(message)
        ? parseMessageStep(message)
        : message.messageType === 'thinking'
        ? null
        : parseStepContent(message.content);

    if (parsed && parsed.type === 'tool_call') {
      const status = String(message.metadata.tool_status ?? message.metadata.status ?? '').toLowerCase();
      const item = toolActivity(key, parsed, message, running && OPEN_TOOL_STATUSES.has(status));
      if (navigation && isToolCallMessage(message)) {
        const diff = resolveStepDiff(navigation.turnDiffs, message, parsed.toolDisplay ?? '', parsed.args, navigation.workingDir);
        item.focus = navigation.focus?.messageId === message.messageId ? navigation.focus : undefined;
        item.actions = (
          <>
            {diff && (
              <Button type="button" variant="ghost" mode="icon" size="sm" className="size-7"
                title={'Open step diff for ' + diff.path} aria-label={'Open step diff for ' + diff.path} onClick={() => navigation.openDiff(diff)}>
                <FileDiff aria-hidden className="size-3.5" />
              </Button>
            )}
            <Button type="button" variant="ghost" mode="icon" size="sm" className="size-7"
              title="Locate in execution" aria-label="Locate in execution" onClick={() => navigation.inspect(message.messageId)}>
              <ListTodo aria-hidden className="size-3.5" />
            </Button>
          </>
        );
      }
      items.push(item);
      return;
    }
    if (message.messageType === 'thinking' && message.content?.trim()) {
      pushText(key, message.content);
      return;
    }
    items.push({ id: key, type: 'custom', node: <SingleStep message={message} /> });
  };

  runs.forEach((run, i) => {
    const isEdge = i === runs.length - 1;
    if (run.kind === 'thinking' || run.kind === 'reply') {
      pushText(`${prefix}-${run.kind}-${run.messages[0]?.messageId || i}`, joinThoughts(run.messages),
        run.kind === 'thinking' ? run.messages : undefined);
    } else {
      pushStep(run.message, `${prefix}-${run.message.messageId || 'step'}-${i}`, live && isEdge);
    }
  });
  return items;
}

// ── Intermediate Steps Group ──

interface IntermediateStepsProps {
  steps: WorkspaceMessage[];
  agents?: WorkspaceAgent[];
  isActive?: boolean;
}

export const IntermediateSteps = memo(function IntermediateSteps({ steps, agents, isActive = false }: IntermediateStepsProps) {
  if (!steps || steps.length === 0) return null;
  const renderableSteps = steps.filter((st) => !isPlaceholderThinking(st));
  if (renderableSteps.length === 0) return null;
  const hasTerminalStatus = steps.some(isTerminalStatus);

  const primarySender = steps[0]?.senderName || '';
  const primaryAgent = agents?.find((a) => a.agentName === primarySender);
  // A stopped run is finished even if the channel still reads as active.
  const live = isActive && !hasTerminalStatus;

  return (
    <AgentTranscriptRow name={primarySender} agentType={primaryAgent?.agentType} className="py-2">
      <TraceActivity steps={renderableSteps} live={live} multiAgent={(agents?.length ?? 0) > 1} />
    </AgentTranscriptRow>
  );
});
