'use client';

import * as React from 'react';
import { workspaceApi } from '@/lib/api';
import { eventToMessage, type WorkspaceSession } from '@/lib/types';
import { useVisibilityPolling } from '@/lib/use-visibility-polling';
import {
  pendingApprovalsFromMessages,
  type PendingActionItem,
} from '@/components/mission/action-required-banner';

function liveThreads(sessions: WorkspaceSession[]): WorkspaceSession[] {
  return sessions
    .filter((s) => s.status !== 'archived' && s.status !== 'deleted')
    .sort((a, b) => (b.lastEventAt || 0) - (a.lastEventAt || 0));
}

export function usePendingToolApprovals(sessions: WorkspaceSession[]) {
  const [items, setItems] = React.useState<PendingActionItem[]>([]);
  const sessionsRef = React.useRef(sessions);
  sessionsRef.current = sessions;

  const scan = React.useCallback(async () => {
    const threads = liveThreads(sessionsRef.current).slice(0, 20);
    if (threads.length === 0) {
      setItems([]);
      return;
    }
    const found = await Promise.all(
      threads.map(async (s) => {
        try {
          const res = await workspaceApi.loadMessageHistory(s.sessionId, { limit: 12 });
          return pendingApprovalsFromMessages(s, (res.events || []).map(eventToMessage));
        } catch {
          return [];
        }
      }),
    );
    setItems(found.flat().sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime()));
  }, []);

  useVisibilityPolling(scan, 15_000);
  return { items, refresh: scan };
}
