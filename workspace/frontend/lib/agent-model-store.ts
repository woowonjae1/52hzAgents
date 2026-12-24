'use client';

// Model options reported by each agent, shared by the picker and the composer.
import { useSyncExternalStore } from 'react';

export interface AgentModelOption {
  id: string;
  name: string;
  shortName: string;
  provider?: string;
}

/**
 * The adapter reports its model list as either a JSON array or a comma-separated
 * string, and either form may carry `provider/model` ids.
 *
 * Lives here rather than in the switcher component because all three surfaces
 * parse the same payload; the switcher re-exports it so existing imports keep
 * working.
 */
export function parseReportedModels(raw?: string | null): AgentModelOption[] {
  if (!raw) return [];
  const toOption = (id: string, name?: string): AgentModelOption => {
    const trimmed = id.trim();
    const slash = trimmed.indexOf('/');
    const provider = slash > 0 ? trimmed.slice(0, slash) : undefined;
    const bare = slash > 0 ? trimmed.slice(slash + 1) : trimmed;
    return {
      id: trimmed,
      name: (name || '').trim() || bare,
      shortName: bare,
      provider,
    };
  };

  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((m) =>
          typeof m === 'string'
            ? toOption(m)
            : toOption(String(m?.id ?? m?.name ?? ''), m?.name || m?.label),
        )
        .filter((m) => m.id.length > 0);
    }
  } catch {
    if (/^\s*[[{]/.test(raw)) return [];
  }
  return raw
    .split(',')
    .map((s) => toOption(s))
    .filter((m) => m.id.length > 0);
}

export interface AgentModelEntry {
  /** The model id the agent is running, as last reported or last set here. */
  current?: string;
  /** Only what the agent's own adapter reported — never a made-up list. */
  options: AgentModelOption[];
}

export type AgentModelState = Readonly<Record<string, AgentModelEntry>>;

const EMPTY: AgentModelState = Object.freeze({});

let state: AgentModelState = EMPTY;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * MUST return the same reference when nothing changed. Every mutator below
 * builds a new object only when it has something to change, because
 * `useSyncExternalStore` compares by identity and a fresh object every call is
 * an infinite render loop.
 */
export function getSnapshot(): AgentModelState {
  return state;
}

/** The prerender has no agents; `output: 'export'` builds this file too. */
function getServerSnapshot(): AgentModelState {
  return EMPTY;
}

export function useAgentModels(): AgentModelState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Read the model list for one agent out of a snapshot. */
const modelKey = (workspaceId: string | null | undefined, agentName: string) =>
  JSON.stringify([workspaceId ?? '', agentName.toLowerCase()]);

export function modelsFor(snapshot: AgentModelState, agentName: string, workspaceId?: string | null): AgentModelOption[] {
  return snapshot[modelKey(workspaceId, agentName)]?.options ?? [];
}

/** Read the current model id for one agent out of a snapshot. */
export function currentModelFor(snapshot: AgentModelState, agentName: string, workspaceId?: string | null): string | undefined {
  return snapshot[modelKey(workspaceId, agentName)]?.current;
}

/**
 * Fold in what a heartbeat just reported.
 *
 * Keep the runtime's current model separate from a saved user choice.
 */
export function hydrateAgentModels(
  agentName: string,
  reported: { options?: AgentModelOption[]; current?: string | null },
  workspaceId?: string | null,
): void {
  const key = modelKey(workspaceId, agentName);
  const prev = state[key];
  const nextOptions =
    reported.options && reported.options.length > 0
      ? reported.options
      : prev?.options ?? [];

  const nextCurrent = reported.current === undefined ? prev?.current : reported.current || undefined;

  const optionsUnchanged =
    prev !== undefined &&
    prev.options.length === nextOptions.length &&
    prev.options.every((o, i) => o.id === nextOptions[i]?.id);
  if (optionsUnchanged && prev.current === nextCurrent) return;

  state = { ...state, [key]: { options: nextOptions, current: nextCurrent } };
  emit();
}

/** Record a switch. Pass `undefined` to fall back to the environment default. */
export function setCurrentModel(agentName: string, modelId: string | undefined, workspaceId?: string | null): void {
  const key = modelKey(workspaceId, agentName);
  const prev = state[key];
  if (prev?.current === modelId) return;
  state = {
    ...state,
    [key]: { options: prev?.options ?? [], current: modelId },
  };
  emit();
}

// Session IDs are already unique. Defaults must also identify the workspace.
const storageKey = (sessionId: string | null | undefined, agentName: string, workspaceId?: string | null) =>
  sessionId ? `52hz_model_${sessionId}_${agentName}` : `52hz_model_default_${modelKey(workspaceId, agentName)}`;

export function rememberModel(sessionId: string | null | undefined, agentName: string, modelId: string, workspaceId?: string | null): void {
  try {
    localStorage.setItem(storageKey(sessionId, agentName, workspaceId), modelId);
  } catch {
    // The live selection remains usable with browser storage disabled.
  }
}

export function rememberedModel(sessionId: string | null | undefined, agentName: string, workspaceId?: string | null): string | undefined {
  try {
    const saved = localStorage.getItem(storageKey(sessionId, agentName, workspaceId)) ||
      localStorage.getItem(storageKey(sessionId, agentName.toLowerCase(), workspaceId));
    const isAntigravity = /^(antigravity|agy)$/i.test(agentName);
    return saved && !(isAntigravity && /3\.5/i.test(saved)) ? saved : undefined;
  } catch {
    return undefined;
  }
}
