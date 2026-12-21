import type { WorkspaceMessage } from '@/lib/types';

/**
 * A structured tool call: a message carrying `metadata.tool_name` (or one of
 * its older aliases).
 *
 * Adapters send these through `sendToolCall`, which posts them as
 * `messageType: 'thinking'` so they survive the transcript's "only the last
 * status" pruning. That makes `messageType` alone useless for telling a tool
 * call from reasoning: every place that joins thinking text into one block has
 * to exclude these first, or a run of calls renders as
 * "run_command run_command view_file ..." inside a Thought box.
 */
export function isToolCallMessage(m: WorkspaceMessage): boolean {
  const tool = m.metadata?.tool_name ?? m.metadata?.tool ?? m.metadata?.tool_call;
  return typeof tool === 'string' && tool.trim() !== '';
}

/** Reasoning text (or a streamed reply preview) — `thinking` that is not a tool call. */
export function isThinkingText(m: WorkspaceMessage): boolean {
  return m.messageType === 'thinking' && !isToolCallMessage(m);
}

export function executionKind(message: WorkspaceMessage) {
  const { metadata, messageType } = message;
  if (message.senderType === 'system') return metadata.queued_wake ? 'wake' : 'notice';
  if (metadata.tool_approval_request || metadata.questions || metadata.decision_questions) return 'attention';
  if (metadata.tool_approval_response || metadata.decision_response) return 'decision';
  if (metadata.queued_wake) return 'wake';
  if (messageType === 'error') return 'error';
  if (isToolCallMessage(message)) return 'tool';
  if (messageType === 'thinking') return metadata.reply_preview ? 'preview' : 'reasoning';
  if (messageType === 'todos') return 'plan';
  if (messageType === 'status' || messageType === 'loading') return 'status';
  return 'message';
}

export function isExecutionStep(message: WorkspaceMessage) {
  const kind = executionKind(message);
  return kind === 'tool' || kind === 'reasoning' || kind === 'preview' || kind === 'plan' || kind === 'status';
}
