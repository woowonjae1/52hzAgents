import type { WorkspaceMessage } from '@/lib/types';

export const TOOL_APPROVAL_WINDOW_MS = 10 * 60 * 1000;

export function approvalDeadline(message: WorkspaceMessage): number {
  return message.createdAt ? Date.parse(message.createdAt) + TOOL_APPROVAL_WINDOW_MS : Infinity;
}

export function isApprovalExpired(message: WorkspaceMessage, messages: WorkspaceMessage[], now: number): boolean {
  if (now >= approvalDeadline(message)) return true;
  const index = messages.indexOf(message);
  return index >= 0 && messages.slice(index + 1).some((next) => {
    if (next.metadata.tool_approval_response) return false;
    return next.senderName === message.senderName && !next.metadata.tool_approval_request &&
      ['chat', 'response', 'error'].includes(next.messageType);
  });
}

export function pendingToolApprovals(messages: WorkspaceMessage[], now: number) {
  const answered = new Set(messages.map((message) => message.metadata.tool_approval_response?.approval_id));
  return messages.flatMap((message) => {
    const request = message.metadata.tool_approval_request;
    return request?.approval_id && !answered.has(request.approval_id) && !isApprovalExpired(message, messages, now)
      ? [{ message, request }]
      : [];
  });
}
