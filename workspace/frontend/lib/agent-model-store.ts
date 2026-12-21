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
export function modelsFor(snapshot: AgentModelState, agentName: string): AgentModelOption[] {
  return snapshot[agentName]?.options ?? [];
}

/** Read the current model id for one agent out of a snapshot. */
export function currentModelFor(snapshot: AgentModelState, agentName: string): string | undefined {
  if (!agentName) return undefined;
  let raw: string | undefined = snapshot[agentName]?.current;
  if (!raw) {
    const lower = agentName.toLowerCase();
    for (const [k, v] of Object.entries(snapshot)) {
      if (k.toLowerCase() === lower && v.current) {
        raw = v.current;
        break;
      }
    }
  }
  const opts = modelsFor(snapshot, agentName);
  if (!raw) return opts[0]?.id || undefined;
  const isAntigravity = agentName.toLowerCase() === 'antigravity' || agentName.toLowerCase() === 'agy';
  if (isAntigravity && /3\.5/i.test(raw)) {
    return opts[0]?.id || undefined;
  }
  // Validate against live upstream options: if the model was delisted, fall back to first available
  if (opts.length > 0) {
    const lower = raw.toLowerCase();
    const exists = opts.some(
      (o) => o.id.toLowerCase() === lower || o.name.toLowerCase() === lower || o.shortName.toLowerCase() === lower,
    );
    if (!exists) {
      return opts[0]?.id || undefined;
    }
  }
  return raw;
}

/**
 * Fold in what a heartbeat just reported.
 *
 * `current` from the adapter does NOT overwrite a value set locally: a switch
 * is optimistic and the next `getAgentUsage` may still be answering with the
 * pre-switch model, which would make the menu flip back for one poll cycle.
 * Only fills a blank, while validating stale/deprecated models against options.
 */
export function hydrateAgentModels(
  agentName: string,
  reported: { options?: AgentModelOption[]; current?: string | null },
): void {
  const prev = state[agentName];
  const nextOptions =
    reported.options && reported.options.length > 0
      ? reported.options
      : prev?.options ?? [];

  const isAntigravity = agentName.toLowerCase() === 'antigravity' || agentName.toLowerCase() === 'agy';

  let candidateCurrent = prev?.current;
  if (candidateCurrent && isAntigravity && /3\.5/i.test(candidateCurrent)) {
    candidateCurrent = undefined;
  }
  if (candidateCurrent && nextOptions.length > 0) {
    const lower = candidateCurrent.toLowerCase();
    const exists = nextOptions.some(
      (o) => o.id.toLowerCase() === lower || o.name.toLowerCase() === lower || o.shortName.toLowerCase() === lower,
    );
    if (!exists) {
      candidateCurrent = undefined;
    }
  }

  let nextCurrent = candidateCurrent ?? reported.current ?? undefined;
  if (nextCurrent && isAntigravity && /3\.5/i.test(nextCurrent)) {
    nextCurrent = nextOptions[0]?.id;
  }
  // If the reported/selected model is not present in live options (e.g. delisted upstream),
  // fall back immediately to the first valid option.
  if (nextCurrent && nextOptions.length > 0) {
    const lower = nextCurrent.toLowerCase();
    const exists = nextOptions.some(
      (o) => o.id.toLowerCase() === lower || o.name.toLowerCase() === lower || o.shortName.toLowerCase() === lower,
    );
    if (!exists) {
      nextCurrent = nextOptions[0]?.id;
    }
  }

  const optionsUnchanged =
    prev !== undefined &&
    prev.options.length === nextOptions.length &&
    prev.options.every((o, i) => o.id === nextOptions[i]?.id);
  if (optionsUnchanged && prev.current === nextCurrent) return;

  state = { ...state, [agentName]: { options: nextOptions, current: nextCurrent } };
  emit();
}

/** Record a switch. Pass `undefined` to fall back to the environment default. */
export function setCurrentModel(agentName: string, modelId: string | undefined): void {
  const prev = state[agentName];
  if (prev?.current === modelId) return;
  state = {
    ...state,
    [agentName]: { options: prev?.options ?? [], current: modelId },
  };
  emit();
}

// Keep the existing keys so saved choices continue to apply.
const storageKey = (sessionId: string | null | undefined, agentName: string) =>
  `52hz_model_${sessionId || 'default'}_${agentName}`;

export function rememberModel(sessionId: string | null | undefined, agentName: string, modelId: string): void {
  try {
    localStorage.setItem(storageKey(sessionId, agentName), modelId);
  } catch {
    // The live selection remains usable with browser storage disabled.
  }
}

export function rememberedModel(sessionId: string | null | undefined, agentName: string): string | undefined {
  try {
    const saved = localStorage.getItem(storageKey(sessionId, agentName)) ||
      localStorage.getItem(storageKey(sessionId, agentName.toLowerCase()));
    const isAntigravity = /^(antigravity|agy)$/i.test(agentName);
    return saved && !(isAntigravity && /3\.5/i.test(saved)) ? saved : undefined;
  } catch {
    return undefined;
  }
}
