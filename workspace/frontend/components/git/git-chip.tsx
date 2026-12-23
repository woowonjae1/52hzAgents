'use client';

import { Hint } from '@/components/ui/hint';
import { useState } from 'react';
import {
  GitBranch,
  ChevronDown,
  Loader2,
  RefreshCw,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Undo2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { headerChipClass } from '@/components/headers/header-chip';
import { workspaceApi } from '@/lib/api';
import { type GitStatus } from '@/lib/use-git-status';
import { toast } from '@/lib/toast';
import { MultiDiffInspector } from '@/components/diff/multi-diff-inspector';

function StatusLetter({ letter }: { letter: string }) {
  const tone =
    letter === 'A' || letter === '?' ? 'text-status-success'
      : letter === 'D' ? 'text-status-danger'
        : 'text-status-warning';
  return (
    <span className={cn('w-2.5 shrink-0 text-3xs font-medium font-mono', tone)}>
      {letter === '?' ? 'U' : letter}
    </span>
  );
}

function FileRow({
  file,
  onViewDiff,
  onDiscard,
}: {
  file: GitStatus['files'][number];
  onViewDiff: (path: string) => void;
  onDiscard?: (path: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="group flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-muted focus-within:bg-muted">
      <StatusLetter letter={file.status} />
      <Hint label={file.path}>
        <button
          type="button"
          aria-label={`View diff for ${file.path}`}
          className="min-w-0 flex-1 truncate rounded-sm py-1 text-left font-mono text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          onClick={() => onViewDiff(file.path)}
        >
          {file.path}
        </button>
      </Hint>
      <span className="shrink-0 font-mono tabular-nums text-3xs">
        {file.additions > 0 && <span className="text-status-success">+{file.additions}</span>}
        {file.additions > 0 && file.deletions > 0 && ' '}
        {file.deletions > 0 && <span className="text-status-danger">−{file.deletions}</span>}
      </span>
      <div className="opacity-100 sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 flex items-center gap-1 shrink-0 transition-opacity">
        {confirming ? (
          <div className="flex items-center gap-1 bg-status-danger/10 text-status-danger px-1.5 py-0.5 rounded text-3xs font-medium border border-status-danger/20">
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onDiscard?.(file.path);
              }}
              className="font-semibold hover:underline cursor-pointer"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="hover:underline text-foreground-extra-muted cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : onDiscard && !file.staged && (
          <Hint label="Discard changes">
            <Button
              type="button"
              size="sm"
              mode="icon"
              variant="ghost"
              onClick={() => setConfirming(true)}
              className="size-6 hover:text-status-danger"
              aria-label={`Discard changes in ${file.path}`}
            >
              <Undo2 className="size-3" />
            </Button>
          </Hint>
        )}
      </div>
    </div>
  );
}

export function GitChip({
  channelId,
  status,
  refresh,
}: {
  channelId: string | null;
  status: GitStatus | null;
  refresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [committing, setCommitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  if (!status || !status.available) return null;

  const staged = status.files.filter((f) => f.staged);
  const unstaged = status.files.filter((f) => !f.staged);
  const branch = status.branch || 'detached';
  const hasChanges = status.files.length > 0;
  const working = committing || syncing || pulling || pushing;

  const commit = async () => {
    if (!channelId || !message.trim() || status.files.length === 0) return;
    setCommitting(true);
    try {
      const autoStage = staged.length === 0;
      await workspaceApi.createGitCommit(channelId, message.trim(), autoStage);
      toast.success(autoStage ? 'All changes staged & committed' : 'Changes committed');
      setMessage('');
      setOpen(false);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Commit failed');
    } finally {
      setCommitting(false);
    }
  };

  // Fetch first, then re-read status: without the fetch, ahead/behind are stale
  // numbers from whenever something else last talked to the remote.
  const handleSync = async () => {
    if (!channelId) return;
    setSyncing(true);
    try {
      await workspaceApi.fetchGitRemote(channelId);
      await refresh();
      toast.success('Fetched remote updates');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Fetch failed');
    } finally {
      setSyncing(false);
    }
  };

  const handlePull = async () => {
    if (!channelId) return;
    setPulling(true);
    try {
      await workspaceApi.pullGitRemote(channelId);
      await refresh();
      toast.success('Pulled from remote');
    } catch (e) {
      // --ff-only refusals land here; the git message names the real problem
      // (diverged branches), so show it rather than a generic failure.
      toast.error(e instanceof Error ? e.message : 'Pull failed');
    } finally {
      setPulling(false);
    }
  };

  const handlePush = async () => {
    if (!channelId) return;
    setPushing(true);
    try {
      const res = await workspaceApi.pushGitRemote(channelId);
      await refresh();
      toast.success(`Pushed to origin/${res.branch}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Push failed');
    } finally {
      setPushing(false);
    }
  };

  const stageAll = async () => {
    if (!channelId || unstaged.length === 0) return;
    try {
      await workspaceApi.stageGitFiles(channelId, unstaged.map((f) => f.path));
      await refresh();
      toast.success('All files staged');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Stage failed');
    }
  };

  const unstageAll = async () => {
    if (!channelId || staged.length === 0) return;
    try {
      await workspaceApi.unstageGitFiles(channelId, staged.map((f) => f.path));
      await refresh();
      toast.success('Unstaged');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unstage failed');
    }
  };

  const handleViewDiff = (filePath: string) => {
    if (!channelId) return;
    setSelectedDiffFile(filePath);
    setInspectorOpen(true);
    setOpen(false);
  };

  const handleDiscard = async (filePath: string) => {
    if (!channelId) return;
    try {
      await workspaceApi.discardGitChanges(channelId, [filePath]);
      await refresh();
      toast.success(`Discarded changes in ${filePath}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Discard failed');
    }
  };

  return (
    <div className="shrink-0">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Git repository, ${branch}`}
            title={`${status.dir}${status.commit ? ` @ ${status.commit}` : ''}`}
            className={cn(headerChipClass, 'data-[state=open]:bg-selection data-[state=open]:border-selection-border')}
          >
            <GitBranch className="size-3 shrink-0 text-muted-foreground" />
            <span className="max-w-[85px] truncate font-medium sm:max-w-[120px]">{branch}</span>
            {status.additions > 0 && (
              <span className="font-mono text-2xs tabular-nums text-status-success">+{status.additions}</span>
            )}
            {status.deletions > 0 && (
              <span className="font-mono text-2xs tabular-nums text-status-danger">−{status.deletions}</span>
            )}
            <ChevronDown className={cn('size-2.5 text-muted-foreground transition-transform', open && 'rotate-180')} />
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="end"
          collisionPadding={12}
          aria-label="Git repository"
          className="w-[min(21rem,calc(100vw-1.5rem))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-0"
        >
          <div className="flex min-w-0 items-center gap-2.5 bg-surface2 px-4 py-3.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-selection text-primary"><GitBranch className="size-4" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-mono text-xs font-semibold" title={branch}>{branch}</h2>
              <p className="truncate text-xs text-muted-foreground" title={status.dir}>{status.dir_name || status.dir}</p>
            </div>
            {(status.ahead > 0 || status.behind > 0) && (
              <div className="flex shrink-0 gap-2 font-mono text-xs tabular-nums text-muted-foreground">
                {status.ahead > 0 && <span aria-label={`${status.ahead} commits ahead`}>↑{status.ahead}</span>}
                {status.behind > 0 && <span aria-label={`${status.behind} commits behind`}>↓{status.behind}</span>}
              </div>
            )}
          </div>

          {hasChanges ? (
            <>
              <div className="max-h-48 overflow-y-auto border-t border-border px-2 py-1.5">
                {staged.length > 0 && (
                  <section aria-label="Staged files">
                    <div className="flex items-center justify-between gap-2 px-2 py-0.5">
                      <h3 className="text-xs font-medium text-muted-foreground">Staged ({staged.length})</h3>
                      <Button type="button" variant="ghost" size="sm" onClick={unstageAll} disabled={working || !channelId}>Unstage all</Button>
                    </div>
                    {staged.map((file) => <FileRow key={file.path} file={file} onViewDiff={handleViewDiff} />)}
                  </section>
                )}
                {unstaged.length > 0 && (
                  <section aria-label="Unstaged files">
                    <div className="flex items-center justify-between gap-2 px-2 py-0.5">
                      <h3 className="text-xs font-medium text-muted-foreground">Unstaged ({unstaged.length})</h3>
                      <Button type="button" variant="ghost" size="sm" onClick={stageAll} disabled={working || !channelId}>Stage all</Button>
                    </div>
                    {unstaged.map((file) => <FileRow key={file.path} file={file} onViewDiff={handleViewDiff} onDiscard={handleDiscard} />)}
                  </section>
                )}
              </div>
              <form
                className="border-t border-border px-3.5 py-3"
                onSubmit={(event) => { event.preventDefault(); void commit(); }}
              >
                <label htmlFor="git-commit-message" className="mb-1.5 block text-xs font-medium">Commit message</label>
                <textarea
                  id="git-commit-message"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  disabled={committing}
                  rows={2}
                  className="block w-full resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Summarize the changes"
                />
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {staged.length ? `${staged.length} staged` : 'Stages all changes before committing'}
                  </span>
                  <Button type="submit" size="sm" disabled={working || !channelId || !message.trim()}>
                    {committing && <Loader2 className="size-3 animate-spin" />}
                    Commit
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex items-center gap-2 border-t border-border px-3.5 py-2.5 text-[13px] text-muted-foreground" role="status">
              <Check className="size-3.5 text-status-success" aria-hidden="true" />
              Working tree clean
            </div>
          )}

          <div className="flex items-center gap-1 border-t border-border bg-surface2 px-2.5 py-2" aria-label="Remote actions">
            <Button type="button" variant="ghost" size="sm" onClick={handleSync} disabled={working || !channelId}>
              <RefreshCw className={cn('size-3', syncing && 'animate-spin')} />
              Fetch
            </Button>
            <div className="ms-auto flex items-center gap-0.5">
              <Button type="button" variant="ghost" size="sm" onClick={handlePull} disabled={working || !channelId}>
                {pulling ? <Loader2 className="size-3 animate-spin" /> : <ArrowDownToLine className="size-3" />}
                Pull
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handlePush} disabled={working || !channelId}>
                {pushing ? <Loader2 className="size-3 animate-spin" /> : <ArrowUpFromLine className="size-3" />}
                Push
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      <MultiDiffInspector
        isOpen={inspectorOpen}
        onClose={() => {
          setInspectorOpen(false);
          setSelectedDiffFile(null);
        }}
        channelId={channelId}
        files={status.files}
        initialFilePath={selectedDiffFile || undefined}
        title="Working Tree Changes"
        subtitle={`${branch} @ ${status.dir}`}
      />
    </div>
  );
}
