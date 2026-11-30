'use client';

import * as React from 'react';
import {
  Archive,
  Pencil,
  SquarePen,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { PromptDialog } from '@/components/ui/prompt-dialog';
import { useAgentTurns } from '@/lib/use-agent-turns';
import { AgentAvatarStack } from '@/components/agents/agent-avatar';
import { useWorkspace, isUnusedSession, isReviewThreadId } from '@/lib/workspace-context';
import { toast } from '@/lib/toast';
import { formatCompactRelativeTime } from '@/lib/helpers';
import { basename } from '@/components/chat/project-folder-picker';
import { getSmartSessionTitle, extractSessionAgents } from '@/components/threads/thread-list';
import { respondToToolApproval, type PendingActionItem } from '@/components/mission/action-required-banner';
import type { WorkspaceSession } from '@/lib/types';
import { HomePanel, HomeRow } from './home-panel';
import { usePendingToolApprovals } from './use-home-attention';

function useThreadTitle() {
  const { sessions, lastMessageBySession } = useWorkspace();
  return React.useCallback(
    (sessionId: string): string => {
      const s = sessions.find((x) => x.sessionId === sessionId);
      return s ? getSmartSessionTitle(s, lastMessageBySession[sessionId]) : sessionId;
    },
    [sessions, lastMessageBySession],
  );
}

export function NeedsAttentionPanel({
  onOpenThread,
}: {
  onOpenThread: (sessionId: string) => void;
}) {
  const { sessions } = useWorkspace();
  const threadTitle = useThreadTitle();
  const approvals = usePendingToolApprovals(sessions);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [answered, setAnswered] = React.useState<Set<string>>(new Set());

  const openApprovals = approvals.items.filter((a) => !answered.has(a.id));

  const answer = async (item: PendingActionItem, granted: boolean) => {
    setBusy(item.id);
    try {
      await respondToToolApproval(item, granted);
      setAnswered((prev) => new Set(prev).add(item.id));
      if (granted) toast.success(`Approved @${item.agentName}`);
      else toast.info(`Denied @${item.agentName}`);
      void approvals.refresh();
    } catch {
      toast.error(granted ? 'Approval failed' : 'Could not submit the denial');
    } finally {
      setBusy(null);
    }
  };

  return (
    <HomePanel
      id="home-attention"
      title="Needs your attention"
      subtitle={
        openApprovals.length === 0
          ? 'Pending tool approvals show up here.'
          : `${openApprovals.length} ${openApprovals.length === 1 ? 'item is' : 'items are'} waiting on you.`
      }
    >
      {openApprovals.length === 0 ? (
        <p className="text-xs text-foreground-extra-muted">Nothing needs you right now.</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {openApprovals.map((item) => (
            <HomeRow
              key={item.id}
              icon={<ShieldAlert className="size-3.5" />}
              title={`@${item.agentName} is waiting for approval`}
              detail={
                <>
                  {item.command ? <span className="font-mono">$ {item.command}</span> : item.path || item.toolName || 'Tool call'}
                  {' · '}
                  {threadTitle(item.channelId)}
                </>
              }
              onClick={() => onOpenThread(item.channelId)}
              actions={
                <>
                  <Button variant="ghost" size="sm" disabled={busy === item.id} onClick={() => answer(item, false)}>
                    Deny
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy === item.id} onClick={() => answer(item, true)}>
                    Approve
                  </Button>
                </>
              }
            />
          ))}
        </ul>
      )}
    </HomePanel>
  );
}

export function RecentSessionsPanel({
  onOpenThread,
  onNewSession,
}: {
  onOpenThread: (sessionId: string) => void;
  onNewSession: () => void;
}) {
  const { sessions, agents, lastMessageBySession, activeSessionIds, renameSession, updateSession } = useWorkspace();
  const { rows: turnRows } = useAgentTurns();
  const [renaming, setRenaming] = React.useState<WorkspaceSession | null>(null);

  const failedByChannel = React.useMemo(() => {
    const map = new Map<string, boolean>();
    const recentMs = 60 * 60 * 1000;
    for (const t of turnRows) {
      if (t.state === 'running') map.set(t.channelName, false);
      else if (t.state === 'error' && !map.has(t.channelName)) {
        const ended = t.endedAt ? new Date(t.endedAt).getTime() : 0;
        if (ended && Date.now() - ended < recentMs) map.set(t.channelName, true);
      }
    }
    return map;
  }, [turnRows]);

  const recent = React.useMemo(
    () =>
      sessions
        .filter(
          (s) =>
            s.status !== 'archived' &&
            s.status !== 'deleted' &&
            !isReviewThreadId(s.sessionId) &&
            !isUnusedSession(s, lastMessageBySession),
        )
        .sort((a, b) => sessionTime(b) - sessionTime(a))
        .slice(0, 6),
    [sessions, lastMessageBySession],
  );

  return (
    <HomePanel
      id="home-recent"
      title="Recent sessions"
      subtitle={recent.length === 0 ? 'Sessions you start appear here.' : 'Pick up where you left off.'}
    >
      {recent.length === 0 ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-xs text-foreground-extra-muted">No sessions yet.</p>
          <Button variant="outline" size="sm" onClick={onNewSession}>
            <SquarePen className="size-3.5" />
            Describe a task
          </Button>
        </div>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {recent.map((s) => {
            const last = lastMessageBySession[s.sessionId];
            const title = getSmartSessionTitle(s, last);
            const who = extractSessionAgents(s, agents, last, title);
            const running = activeSessionIds.has(s.sessionId);
            const failed = !running && failedByChannel.get(s.sessionId) === true;
            return (
              <HomeRow
                key={s.sessionId}
                icon={
                  who.length > 0 ? (
                    <AgentAvatarStack agents={who} max={2} size={16} />
                  ) : (
                    <MessageSquare className="size-3.5" />
                  )
                }
                title={title}
                detail={
                  <>
                    {running && <span className="event-running me-1.5">Working</span>}
                    {failed && <span className="me-1.5 text-destructive">Stopped mid-turn</span>}
                    {s.workingDir ? basename(s.workingDir) : 'Direct chat'}
                    {who.length > 0 && ` · ${who.map((a) => `@${a.name}`).join(', ')}`}
                  </>
                }
                meta={formatCompactRelativeTime(sessionTime(s))}
                onClick={() => onOpenThread(s.sessionId)}
                actions={
                  <span className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <Hint label="Rename">
                      <button
                        type="button"
                        onClick={() => setRenaming(s)}
                        aria-label={`Rename ${title}`}
                        className="grid size-6 place-items-center rounded-md text-foreground-extra-muted hover:bg-surface2 hover:text-foreground"
                      >
                        <Pencil className="size-3" />
                      </button>
                    </Hint>
                    <Hint label="Archive">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await updateSession(s.sessionId, { status: 'archived' });
                            toast.success('Session archived');
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : 'Failed to archive session');
                          }
                        }}
                        aria-label={`Archive ${title}`}
                        className="grid size-6 place-items-center rounded-md text-foreground-extra-muted hover:bg-surface2 hover:text-foreground"
                      >
                        <Archive className="size-3" />
                      </button>
                    </Hint>
                  </span>
                }
              />
            );
          })}
        </ul>
      )}
      <PromptDialog
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        title="Rename session"
        initialValue={renaming ? getSmartSessionTitle(renaming, lastMessageBySession[renaming.sessionId]) : ''}
        confirmLabel="Rename"
        onSubmit={async (value) => {
          if (renaming && value.trim()) await renameSession(renaming.sessionId, value.trim());
          setRenaming(null);
        }}
      />
    </HomePanel>
  );
}

function sessionTime(s: WorkspaceSession): number {
  return s.lastEventAt || (s.createdAt ? new Date(s.createdAt).getTime() || 0 : 0);
}
