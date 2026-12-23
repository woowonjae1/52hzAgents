'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { approvalDeadline, pendingToolApprovals, TOOL_APPROVAL_WINDOW_MS } from './approval-expiry';
import { workspaceApi } from '@/lib/api';
import { eventToMessage, type WorkspaceMessage } from '@/lib/types';
import { useVisibilityPolling } from '@/lib/use-visibility-polling';
import { useWorkspace } from '@/lib/workspace-context';

interface PendingApproval {
  id: string;
  approvalId: string;
  agentName: string;
  channelId: string;
  toolName?: string;
  timestamp: number;
  expiresAt: number;
}

interface PendingApprovals {
  approvals: (PendingApproval & { channelTitle?: string | null })[];
  pendingSessionIds: ReadonlySet<string>;
}

const PendingApprovalsContext = createContext<PendingApprovals | null>(null);
const MarkApprovalAnsweredContext = createContext<(channelId: string, approvalId: string) => void>(() => {});

export function PendingApprovalsProvider({ children }: { children: ReactNode }) {
  const { workspaceId } = useWorkspace();
  return <WorkspaceApprovals key={workspaceId}>{children}</WorkspaceApprovals>;
}

function WorkspaceApprovals({ children }: { children: ReactNode }) {
  const { sessions } = useWorkspace();
  const [items, setItems] = useState<PendingApproval[]>([]);
  const scanVersion = useRef(0);
  useEffect(() => () => { scanVersion.current++; }, []);

  const scan = useCallback(async () => {
    const version = scanVersion.current;
    const cutoff = Date.now() - TOOL_APPROVAL_WINDOW_MS;
    const eventsByChannel = new Map<string, WorkspaceMessage[]>();
    let before: string | undefined;
    for (;;) {
      const { events, has_more } = await workspaceApi.pollEvents({
        type: 'workspace.message', sort: 'desc', limit: 250, before,
      });
      if (version !== scanVersion.current) return;
      for (const event of events ?? []) {
        if (!event.target?.startsWith('channel/') || !event.type?.startsWith('workspace.message')) continue;
        const message = eventToMessage(event);
        if (Date.parse(message.createdAt ?? '') <= cutoff) continue;
        const channel = eventsByChannel.get(message.sessionId) ?? [];
        channel.push(message);
        eventsByChannel.set(message.sessionId, channel);
      }
      const oldest = events?.at(-1);
      const cursor = oldest?.event_id || oldest?.id;
      if (!has_more || !oldest || !cursor || cursor === before || new Date(oldest.timestamp).getTime() <= cutoff) break;
      before = cursor;
    }

    const now = Date.now();
    const pending: PendingApproval[] = [];
    for (const messages of eventsByChannel.values()) {
      for (const { message, request } of pendingToolApprovals(messages.reverse(), now)) {
        pending.push({
          id: message.messageId || request.approval_id,
          approvalId: request.approval_id,
          agentName: message.senderName,
          channelId: message.sessionId,
          toolName: request.tool,
          timestamp: Date.parse(message.createdAt ?? '') || now,
          expiresAt: approvalDeadline(message),
        });
      }
    }
    setItems(pending.sort((a, b) => b.timestamp - a.timestamp));
  }, []);

  useVisibilityPolling(scan, 10_000, { enabled: sessions.length > 0 });

  useEffect(() => {
    const nextExpiry = Math.min(...items.map((item) => item.expiresAt));
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(() => {
      setItems((current) => current.filter((item) => item.expiresAt > Date.now()));
    }, Math.max(0, nextExpiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [items]);

  const markApprovalAnswered = useCallback((channelId: string, approvalId: string) => {
    scanVersion.current++;
    setItems((current) => current.filter((item) => item.channelId !== channelId || item.approvalId !== approvalId));
  }, []);

  const value = useMemo(() => {
    const activeSessions = new Map(sessions
      .filter((session) => session.status !== 'archived' && session.status !== 'deleted')
      .map((session) => [session.sessionId, session.title]));
    const approvals = items
      .filter((item) => activeSessions.has(item.channelId))
      .map((item) => ({ ...item, channelTitle: activeSessions.get(item.channelId) }));
    return { approvals, pendingSessionIds: new Set(approvals.map((item) => item.channelId)) };
  }, [items, sessions]);

  return (
    <MarkApprovalAnsweredContext.Provider value={markApprovalAnswered}>
      <PendingApprovalsContext.Provider value={value}>{children}</PendingApprovalsContext.Provider>
    </MarkApprovalAnsweredContext.Provider>
  );
}

export function usePendingApprovals() {
  const context = useContext(PendingApprovalsContext);
  if (!context) throw new Error('PendingApprovalsProvider is missing');
  return context;
}

export function useMarkApprovalAnswered() {
  return useContext(MarkApprovalAnsweredContext);
}
