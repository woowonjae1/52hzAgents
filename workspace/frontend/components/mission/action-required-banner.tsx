import { workspaceApi } from '@/lib/api';
import type { WorkspaceMessage } from '@/lib/types';

export interface PendingActionItem {
  id: string;
  type: 'approval' | 'stalled' | 'error';
  agentName: string;
  channelId: string;
  channelTitle?: string;
  toolName?: string;
  command?: string;
  path?: string;
  approvalId?: string;
  stalledMs?: number;
  errorMessage?: string;
  timestamp: Date;
}

/**
 * Answer an agent's in-thread tool approval request. The reply rides the
 * channel as a human message carrying `tool_approval_response`, which is what
 * the adapter waiting on that `approval_id` listens for. Used by the Home dashboard.
 */
export async function respondToToolApproval(item: PendingActionItem, granted: boolean): Promise<void> {
  if (!item.approvalId) return;
  await workspaceApi.sendEvent({
    type: 'workspace.message.posted',
    source: 'human:user',
    target: `channel/${item.channelId}`,
    payload: {
      content: granted
        ? 'Approved command execution via Agent Dashboard.'
        : 'Rejected command execution via Agent Dashboard.',
      sender_type: 'human',
      sender_name: 'user',
    },
    metadata: {
      target_agents: [item.agentName],
      tool_approval_response: {
        approval_id: item.approvalId,
        granted,
      },
    },
    visibility: 'channel',
  });
}

/**
 * Tool approval requests in a slice of one thread's history that nothing in
 * the same slice has answered yet.
 */
export function pendingApprovalsFromMessages(
  session: { sessionId: string; title?: string | null },
  msgs: WorkspaceMessage[],
): PendingActionItem[] {
  const responded = new Set(
    msgs.map((m) => m.metadata?.tool_approval_response?.approval_id).filter(Boolean)
  );
  const out: PendingActionItem[] = [];
  for (const m of msgs) {
    const appReq = m.metadata?.tool_approval_request;
    if (!appReq || responded.has(appReq.approval_id)) continue;
    const isTimedOut = m.createdAt ? Date.now() - new Date(m.createdAt).getTime() > 10 * 60 * 1000 : false;
    const idx = msgs.indexOf(m);
    const hasSubsequent = idx >= 0 && msgs.slice(idx + 1).some((other) => other.senderType === 'human' || other.senderType === 'user' || other.senderName === m.senderName);
    if (isTimedOut || hasSubsequent) continue;
    out.push({
      id: `app-${m.messageId || appReq.approval_id}`,
      type: 'approval',
      agentName: m.senderName,
      channelId: session.sessionId,
      channelTitle: session.title || undefined,
      toolName: appReq.tool,
      command: appReq.args?.command,
      path: appReq.args?.path,
      approvalId: appReq.approval_id,
      timestamp: m.createdAt ? new Date(m.createdAt) : new Date(),
    });
  }
  return out;
}
