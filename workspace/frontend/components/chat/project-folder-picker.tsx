'use client';

import { Hint } from '@/components/ui/hint';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { ArrowUp, ChevronRight, Folder, FolderClock, FolderOpen } from 'lucide-react';
import { getBridge, useIsDesktop } from '@/lib/desktop';
import { toast } from '@/lib/toast';

// WWJ resolves absolute paths on the machine running the local browser.
const WWJ_BROWSE_URL = process.env.NEXT_PUBLIC_WWJ_BROWSE_URL || 'http://127.0.0.1:47893';
const BROWSE_TIMEOUT_MS = 90_000;

const RECENT_KEY = 'recent_working_dirs';
const RECENT_LIMIT = 5;

interface LocalDirectory {
  path: string;
  parent: string | null;
  directories: { name: string; path: string }[];
  drive?: string | null;
  drives?: string[];
}

async function readLocalDirectory(path: string, signal: AbortSignal): Promise<LocalDirectory> {
  const url = new URL('/directories', WWJ_BROWSE_URL);
  if (path) url.searchParams.set('path', path);
  const response = await fetch(url, {
    headers: { 'X-WWJ-Directory-Picker': '1' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || 'Could not open this folder.');
  }
  return response.json();
}

/** Directories this browser has started threads in, most recent first. People
 * work out of the same handful of checkouts every day; re-Browsing for them on
 * every new thread was the single most repeated step in the start flow. */
export function recentWorkingDirs(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((d): d is string => typeof d === 'string' && d.trim().length > 0).slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

/** Record a directory as used. Call when a thread is actually created, not on
 * every keystroke, so half-typed paths never pollute the list. */
export function rememberWorkingDir(dir: string): void {
  const trimmed = dir.trim();
  if (!trimmed) return;
  try {
    const next = [trimmed, ...recentWorkingDirs().filter((d) => d !== trimmed)].slice(0, RECENT_LIMIT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {}
}

/**
 * Ask native Electron bridge (instant 0ms) or local wwj daemon to show the OS folder dialog.
 * Returns null if the user cancelled.
 */
async function browseForFolder(defaultPath?: string, signal?: AbortSignal): Promise<string | null> {
  // 1. In Electron desktop, invoke the native C++ Win32 IFileDialog via Electron IPC (instant popup, 0ms delay)
  const bridge = getBridge();

  if (bridge?.browseFolder) {
    try {
      const selected = await bridge.browseFolder(defaultPath);
      return selected;
    } catch (err) {
      console.warn('[Desktop Bridge] Native folder browse failed, falling back to daemon:', err);
    }
  }

  // 2. Fallback to WWJ local daemon if running in a regular web browser tab
  const timeout = AbortSignal.timeout(BROWSE_TIMEOUT_MS);
  const res = await fetch(`${WWJ_BROWSE_URL}/browse-folder`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  const data: { path: string | null } = await res.json();
  return data.path;
}

/** Last segment of a Windows or POSIX path, for compact display. */
export function basename(dir: string): string {
  const parts = dir.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || dir;
}

interface ProjectFolderPickerProps {
  value: string;
  onChange: (path: string) => void;
  placeholder?: string;
  helperText?: string;
}

/** Directory input with a local browser, native desktop picker, and recent paths. */
export function ProjectFolderPicker({ value, onChange, placeholder, helperText }: ProjectFolderPickerProps) {
  const isDesktop = useIsDesktop();
  const [browsing, setBrowsing] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [localDirectory, setLocalDirectory] = useState<LocalDirectory | null>(null);
  const pendingBrowse = useRef<AbortController | null>(null);
  useEffect(() => () => pendingBrowse.current?.abort(), []);
  // Read on mount, not during render: localStorage doesn't exist on the server.
  const [recents, setRecents] = useState<string[]>([]);
  useEffect(() => setRecents(recentWorkingDirs()), []);

  const handleBrowse = async (path = value.trim()) => {
    pendingBrowse.current?.abort();
    const request = new AbortController();
    pendingBrowse.current = request;
    setBrowsing(true);
    setBrowseError(null);
    try {
      if (isDesktop) {
        const selected = await browseForFolder(path || undefined, request.signal);
        if (selected && !request.signal.aborted) onChange(selected);
      } else {
        const directory = await readLocalDirectory(path, request.signal);
        if (!request.signal.aborted) setLocalDirectory(directory);
      }
    } catch (e) {
      if (request.signal.aborted) return;
      setBrowseError(e instanceof Error && !(e instanceof DOMException) && !(e instanceof TypeError)
        ? e.message
        : 'Could not reach local folder browsing. Check that WWJ is running or enter the full path.');
    } finally {
      if (pendingBrowse.current === request) {
        pendingBrowse.current = null;
        if (!request.signal.aborted) setBrowsing(false);
      }
    }
  };

  const choosePath = (path: string) => {
    pendingBrowse.current?.abort();
    pendingBrowse.current = null;
    setBrowsing(false);
    setBrowseError(null);
    setLocalDirectory(null);
    onChange(path);
  };

  const suggestions = recents.filter((d) => d !== value.trim());

  return (
    <div>
      <div className="flex gap-1.5">
        <input
          type="text"
          aria-label="Working directory path"
          value={value}
          onChange={(e) => choosePath(e.target.value)}
          placeholder={placeholder || 'D:\\code\\my-project'}
          className="min-w-0 flex-1 text-sm rounded-lg border border-border bg-card px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring/40 focus:ring-ring"
        />
        <Button type="button" variant="outline" size="sm" onClick={() => void handleBrowse()} disabled={browsing}>
          {browsing ? 'Opening…' : 'Browse…'}
        </Button>
        {/*
          The shell has exposed `showItemInFolder` since it was written and
          nothing in the app had ever called it. This box holds a real path on
          a real disk; opening it is what anyone looking at it wants to do next.
          Desktop only — a browser tab has no file manager to open.
        */}
        {isDesktop && value.trim() && (
          <Hint label="Open in file manager">
            <Button
              variant="outline"
              size="sm"
              onClick={() => { void getBridge()?.showItemInFolder(value.trim()); }}
            >
              <FolderOpen className="size-3.5" />
            </Button>
          </Hint>
        )}
      </div>
      {localDirectory && (
        <section aria-label="Local folders" aria-busy={browsing} className="mt-2 overflow-hidden rounded-lg border border-border bg-card">
          <div className="flex min-w-0 items-center gap-2 border-b border-border px-2 py-1.5">
            {localDirectory.drive && (localDirectory.drives?.length ?? 0) > 1 && (
              <select aria-label="Drive" value={localDirectory.drive} disabled={browsing}
                onChange={(event) => void handleBrowse(event.target.value)}
                className="h-7 shrink-0 rounded-md border border-border bg-background px-1.5 font-mono text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                {localDirectory.drives?.map((drive) => <option key={drive} value={drive}>{drive.slice(0, 2)}</option>)}
              </select>
            )}
            <Hint label="Parent folder">
              <Button type="button" variant="ghost" mode="icon" size="sm" aria-label="Parent folder"
                disabled={browsing || localDirectory.parent === null} onClick={() => void handleBrowse(localDirectory.parent ?? '')}>
                <ArrowUp aria-hidden className="size-4" />
              </Button>
            </Hint>
            <span title={localDirectory.path} className="min-w-0 flex-1 truncate font-mono text-xs">{localDirectory.path}</span>
          </div>
          <div className="max-h-[min(14rem,35dvh)] overflow-y-auto p-1">
            {localDirectory.directories.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No subfolders</p>}
            {localDirectory.directories.map((directory) => (
              <button key={directory.path} type="button" disabled={browsing} onClick={() => void handleBrowse(directory.path)}
                className="flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <Folder aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{directory.name}</span>
                <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
          <div className="flex justify-end border-t border-border px-2 py-1.5">
            <Button type="button" size="sm" disabled={browsing} onClick={() => choosePath(localDirectory.path)}>Use this folder</Button>
          </div>
        </section>
      )}
      {!localDirectory && suggestions.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <FolderClock className="size-3 text-foreground-extra-muted shrink-0" />
          {suggestions.map((dir) => (
            <Hint key={dir} label={dir}>
              <button
                type="button"
                onClick={() => choosePath(dir)}
                className="max-w-[12rem] truncate rounded-md border border-border/60 px-1.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:border-border-accent hover:text-foreground"
              >
                {basename(dir)}
              </button>
            </Hint>
          ))}
        </div>
      )}
      <p className="mt-1 px-0.5 text-2xs text-muted-foreground/70">
        {browsing && isDesktop ? 'Choose a folder in the system dialog, or enter the full path here.' : (helperText || 'An absolute path on the machine running the agent. Agents in this thread read and write files here.')}
      </p>
      {browseError && (
        <p role="alert" className="mt-1 px-0.5 text-2xs text-status-danger">{browseError}</p>
      )}
    </div>
  );
}

export function ProjectFolderDialog({ initialPath = '', title = 'Open project', onSelect, onClose }: {
  initialPath?: string;
  title?: string;
  onSelect: (path: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [path, setPath] = useState(initialPath);
  const [submitting, setSubmitting] = useState(false);
  const confirm = async () => {
    const directory = path.trim();
    if (!directory || submitting) return;
    setSubmitting(true);
    try {
      await onSelect(/^[a-z]:$/i.test(directory) ? directory + '\\' : directory);
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open this folder.');
      setSubmitting(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Choose a working directory on the machine running the agents.</DialogDescription>
        <ProjectFolderPicker value={path} onChange={setPath} />
        <DialogFooter>
          <Button variant="ghost" disabled={submitting} onClick={onClose}>Cancel</Button>
          <Button disabled={!path.trim() || submitting} onClick={() => void confirm()}>{title}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
