'use client';

import { createContext, useContext } from 'react';
import type { TurnDiffSelection } from '@/components/layout/layout-context';
import type { WorkspaceMessage } from '@/lib/types';
import { toolAction } from './step-parser';

export interface ExecutionFocus {
  messageId: string;
}

interface TranscriptExecution {
  focus: ExecutionFocus | null;
  inspect: (messageId: string) => void;
  openDiff: (selection: TurnDiffSelection) => void;
  turnDiffs: ReadonlyMap<string, TurnDiffSelection>;
  workingDir?: string | null;
}

export const TranscriptExecutionContext = createContext<TranscriptExecution | null>(null);

export function useTranscriptExecution() {
  return useContext(TranscriptExecutionContext);
}

function turnKey(sessionId: string, agentName: string, turnId: string) {
  return JSON.stringify([sessionId, agentName, turnId]);
}

export function indexTurnDiffs(messages: WorkspaceMessage[]) {
  const turns = new Map<string, TurnDiffSelection>();
  for (const message of messages) {
    const change = message.metadata.turn_changes;
    if (message.senderType !== 'agent' || !change?.turn_id) continue;
    const key = turnKey(message.sessionId, message.senderName, change.turn_id);
    const files = change.changes?.filter((file) => !file.reverted);
    if (change.status === 'rolled_back' || !files?.length) {
      turns.delete(key);
      continue;
    }
    turns.set(key, {
      sessionId: message.sessionId,
      agentName: message.senderName,
      turnId: change.turn_id,
      files,
      path: files[0].path,
      sourceMessageId: message.messageId,
    });
  }
  return turns;
}

function normalizePath(path: string) {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
}

export function resolveStepDiff(
  turns: ReadonlyMap<string, TurnDiffSelection>,
  message: WorkspaceMessage,
  tool: string,
  args?: string,
  workingDir?: string | null,
): TurnDiffSelection | undefined {
  const turnId = message.metadata.turn_id;
  const action = toolAction(tool);
  if (!turnId || !args || (action !== 'edit' && action !== 'write')) return;
  const turn = turns.get(turnKey(message.sessionId, message.senderName, turnId));
  if (!turn) return;

  let filePath: string;
  try {
    const input = JSON.parse(args);
    const path = input?.file_path ?? input?.filePath ?? input?.path;
    if (typeof path !== 'string') return;
    filePath = normalizePath(path);
  } catch {
    return;
  }

  const root = workingDir ? normalizePath(workingDir) : '';
  const shortPath = root && filePath.startsWith(root + '/') ? filePath.slice(root.length + 1) : filePath;
  const file = turn.files.find((entry) => normalizePath(entry.path) === shortPath);
  if (file) return { ...turn, path: file.path, stepMessageId: message.messageId };
}
