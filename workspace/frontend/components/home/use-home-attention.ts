'use client';

import * as React from 'react';
import { isApprovalExpired } from '@/components/chat/approval-expiry';
import { workspaceApi } from '@/lib/api';
import { eventToMessage, type WorkspaceSession } from '@/lib/types';
import { useVisibilityPolling } from '@/lib/use-visibility-polling';

interface PendingApproval {
  id: string;
  agentName: string;
  channelId: string;
  channelTitle?: string | null;
  toolName?: string;
  timestamp: number;
}

export function usePendingToolApprovals(sessions: WorkspaceSession[]) {
  const [items, setItems] = React.useState<PendingApproval[]>([]);
  const sessionsRef = React.useRef(sessions);
  sessionsRef.current = sessions;

  const scan = React.useCallback(async () => {
    const threads = sessionsRef.current
      .filter((session) => session.status !== 'archived' && session.status !== 'deleted')
      .sort((a, b) => (b.lastEventAt || 0) - (a.lastEventAt || 0))
      .slice(0, 20);
    if (threads.length === 0) {
      setItems([]);
      return;
    }
    const now = Date.now();
    const found = await Promise.all(
      threads.map(async (session) => {
        try {
          const res = await workspaceApi.loadMessageHistory(session.sessionId, { limit: 12 });
          const messages = (res.events || []).map(eventToMessage).reverse();
          const answered = new Set(messages.map((message) => message.metadata.tool_approval_response?.approval_id));
          return messages.flatMap((message): PendingApproval[] => {
            const request = message.metadata.tool_approval_request;
            if (!request || answered.has(request.approval_id) || isApprovalExpired(message, messages, now)) return [];
            return [{
              id: message.messageId || request.approval_id,
              agentName: message.senderName,
              channelId: session.sessionId,
              channelTitle: session.title,
              toolName: request.tool,
              timestamp: Date.parse(message.createdAt || '') || now,
            }];
          });
        } catch {
          return [];
        }
      }),
    );
    setItems(found.flat().sort((a, b) => b.timestamp - a.timestamp));
  }, []);

  useVisibilityPolling(scan, 15_000);
  return items;
}
