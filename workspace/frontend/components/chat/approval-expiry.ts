import type { WorkspaceMessage } from '@/lib/types';

export function approvalDeadline(message: WorkspaceMessage): number {
  return message.createdAt ? Date.parse(message.createdAt) + 10 * 60 * 1000 : Infinity;
}

export function isApprovalExpired(message: WorkspaceMessage, messages: WorkspaceMessage[], now: number): boolean {
  if (now >= approvalDeadline(message)) return true;
  const index = messages.indexOf(message);
  return index >= 0 && messages.slice(index + 1).some((next) => {
    if (next.metadata.tool_approval_response) return false;
    return next.senderName === message.senderName || next.senderType === 'human' || next.senderType === 'user';
  });
}
