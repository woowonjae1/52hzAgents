'use client';

import * as React from 'react';
import { useState, useCallback } from 'react';
import {
  GitBranch,
  GitCommit,
  GitPullRequest,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Check,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  Minus,
  UploadCloud,
  DownloadCloud,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { toast } from '@/lib/toast';
import { workspaceApi } from '@/lib/api';
import type { GitStatus, GitFileChange } from '@/lib/use-git-status';

interface GitPanelProps {
  channelId?: string;
  gitStatus: GitStatus;
  onRefresh: () => Promise<void>;
  onSelectFile?: (path: string) => void;
  className?: string;
}

export function GitPanel({
  channelId,
  gitStatus,
  onRefresh,
  onSelectFile,
  className,
}: GitPanelProps) {
  const [commitMessage, setCommitMessage] = useState('');
  const [isCommitting, setIsCommitting] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoStage, setAutoStage] = useState(true);

  const files = gitStatus.files || [];
  const stagedFiles = files.filter((f) => f.staged);
  const unstagedFiles = files.filter((f) => !f.staged);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleStageAll = async () => {
    if (!channelId || unstagedFiles.length === 0) return;
    try {
      await workspaceApi.stageGitFiles(
        channelId,
        unstagedFiles.map((f) => f.path)
      );
      toast.success(`Staged ${unstagedFiles.length} file(s)`);
      await onRefresh();
    } catch (err) {
      toast.error(`Failed to stage files: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleUnstageAll = async () => {
    if (!channelId || stagedFiles.length === 0) return;
    try {
      await workspaceApi.unstageGitFiles(
        channelId,
        stagedFiles.map((f) => f.path)
      );
      toast.success(`Unstaged ${stagedFiles.length} file(s)`);
      await onRefresh();
    } catch (err) {
      toast.error(`Failed to unstage files: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleStageFile = async (path: string) => {
    if (!channelId) return;
    try {
      await workspaceApi.stageGitFiles(channelId, [path]);
      await onRefresh();
    } catch (err) {
      toast.error(`Failed to stage file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleUnstageFile = async (path: string) => {
    if (!channelId) return;
    try {
      await workspaceApi.unstageGitFiles(channelId, [path]);
      await onRefresh();
    } catch (err) {
      toast.error(`Failed to unstage file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCommit = async (andPush = false) => {
    if (!channelId) return;
    const msg = commitMessage.trim();
    if (!msg) {
      toast.error('Please enter a commit message');
      return;
    }

    if (!autoStage && stagedFiles.length === 0) {
      toast.error('No changes staged for commit');
      return;
    }

    setIsCommitting(true);
    try {
      await workspaceApi.createGitCommit(channelId, msg, autoStage);
      toast.success('Commit created successfully');
      setCommitMessage('');
      await onRefresh();

      if (andPush) {
        setIsPushing(true);
        try {
          const pushRes = await workspaceApi.pushGitRemote(channelId);
          toast.success(`Pushed to ${pushRes.branch || 'remote'} successfully`);
          await onRefresh();
        } catch (pushErr) {
          toast.error(`Commit created, but push failed: ${pushErr instanceof Error ? pushErr.message : String(pushErr)}`);
        } finally {
          setIsPushing(false);
        }
      }
    } catch (err) {
      toast.error(`Failed to create commit: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsCommitting(false);
    }
  };

  const handlePull = async () => {
    if (!channelId || isPulling) return;
    setIsPulling(true);
    try {
      await workspaceApi.pullGitRemote(channelId);
      toast.success('Pulled latest changes from remote');
      await onRefresh();
    } catch (err) {
      toast.error(`Failed to pull: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPulling(false);
    }
  };

  const handlePushOnly = async () => {
    if (!channelId || isPushing) return;
    setIsPushing(true);
    try {
      const res = await workspaceApi.pushGitRemote(channelId);
      toast.success(`Pushed to ${res.branch || 'remote'}`);
      await onRefresh();
    } catch (err) {
      toast.error(`Push failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPushing(false);
    }
  };

  return (
    <div className={cn('flex flex-col h-full bg-surface0 overflow-y-auto select-none', className)}>
      {/* Branch & Sync Card (ported from cdesktop RepoCard) */}
      <div className="space-y-2 border-b border-border px-3.5 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex size-7 items-center justify-center text-primary">
              <GitBranch className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground truncate">
                {gitStatus.branch || 'HEAD'}
              </p>
              <p className="text-3xs font-mono text-foreground-extra-muted truncate">
                {gitStatus.dir_name || 'repository'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Hint label="Refresh Git status">
              <button
                type="button"
                aria-label="Refresh Git status"
                onClick={handleManualRefresh}
                disabled={isRefreshing}
                className="p-1.5 rounded-md hover:bg-surface2 text-foreground-muted hover:text-foreground transition-colors cursor-pointer"
              >
                <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} />
              </button>
            </Hint>
          </div>
        </div>

        {(gitStatus.ahead > 0 || gitStatus.behind > 0) && (
          <div className="flex gap-3 px-1 text-xs text-muted-foreground">
            {gitStatus.ahead > 0 && (
              <span className="flex items-center gap-1">
                <ArrowUp className="size-3 text-status-success" />
                <span className="font-mono tabular-nums">{gitStatus.ahead}</span> ahead
              </span>
            )}
            {gitStatus.behind > 0 && (
              <span className="flex items-center gap-1">
                <ArrowDown className="size-3 text-status-warning" />
                <span className="font-mono tabular-nums">{gitStatus.behind}</span> behind
              </span>
            )}
          </div>
        )}

        {/* Quick Sync Remote Buttons */}
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={handlePull}
            disabled={!channelId || isPulling || isPushing || isCommitting}
          >
            {isPulling ? <Loader2 className="size-3 animate-spin" /> : <DownloadCloud className="size-3" />}
            Pull
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={handlePushOnly}
            disabled={!channelId || isPulling || isPushing || isCommitting}
          >
            {isPushing ? <Loader2 className="size-3 animate-spin" /> : <UploadCloud className="size-3" />}
            Push
          </Button>
        </div>
      </div>

      {files.length > 0 && (
        <div className="space-y-2.5 border-b border-border p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="studio-commit-message" className="text-xs font-medium">Commit message</label>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={autoStage}
                onChange={(event) => setAutoStage(event.target.checked)}
                className="size-3 accent-primary"
              />
              Auto-stage all
            </label>
          </div>

          <textarea
            id="studio-commit-message"
            rows={2}
            value={commitMessage}
            onChange={(event) => setCommitMessage(event.target.value)}
            placeholder="Summarize the changes"
            className="block w-full resize-y rounded-md border border-input bg-background px-2.5 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          />

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => handleCommit(true)}
              disabled={!channelId || isCommitting || isPushing || isPulling || !commitMessage.trim()}
            >
              {isPushing ? <Loader2 className="size-3 animate-spin" /> : <UploadCloud className="size-3" />}
              Commit &amp; push
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => handleCommit(false)}
              disabled={!channelId || isCommitting || isPushing || isPulling || !commitMessage.trim()}
            >
              {isCommitting && !isPushing ? <Loader2 className="size-3 animate-spin" /> : <GitCommit className="size-3" />}
              Commit
            </Button>
          </div>
        </div>
      )}

      {/* Changes & Staging Overview */}
      <div className="flex-1 p-3.5 space-y-4">
        {/* Staged files */}
        {stagedFiles.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-3xs font-semibold text-foreground-muted uppercase tracking-wider">
                Staged Changes ({stagedFiles.length})
              </span>
              <button
                type="button"
                onClick={handleUnstageAll}
                className="text-3xs text-foreground-extra-muted hover:text-foreground cursor-pointer transition-colors"
              >
                Unstage All
              </button>
            </div>
            <div className="space-y-1">
              {stagedFiles.map((f) => (
                <div
                  key={f.path}
                  className="flex items-center justify-between p-1.5 rounded-md bg-surface1 hover:bg-surface2/60 border border-border/50 text-2xs font-mono group"
                >
                  <button
                    type="button"
                    onClick={() => onSelectFile?.(f.path)}
                    className="truncate text-left flex-1 text-foreground/90 hover:text-primary transition-colors cursor-pointer"
                  >
                    {f.path}
                  </button>
                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    <span className="text-status-success text-3xs font-semibold">Staged</span>
                    <button
                      type="button"
                      onClick={() => handleUnstageFile(f.path)}
                      className="p-0.5 rounded text-foreground-extra-muted hover:text-foreground hover:bg-surface3"
                      title="Unstage file"
                    >
                      <Minus className="size-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Unstaged files */}
        {files.length === 0 && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-status-success" aria-hidden="true" />
            Working tree clean
          </p>
        )}
        {unstagedFiles.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Unstaged ({unstagedFiles.length})</span>
              <Button type="button" variant="ghost" size="sm" onClick={handleStageAll}>Stage all</Button>
            </div>

            <div className="space-y-1">
              {unstagedFiles.map((f) => (
                <div
                  key={f.path}
                  className="flex items-center justify-between p-1.5 rounded-md bg-surface1/60 hover:bg-surface2/60 border border-border/50 text-2xs font-mono group"
                >
                  <button
                    type="button"
                    onClick={() => onSelectFile?.(f.path)}
                    className="truncate text-left flex-1 text-foreground/80 hover:text-foreground transition-colors cursor-pointer"
                  >
                    {f.path}
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                    <span className="text-3xs text-foreground-extra-muted">
                      {f.status === '?' ? 'Untracked' : f.status === 'A' ? 'Added' : 'Modified'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStageFile(f.path)}
                      className="p-0.5 rounded text-foreground-extra-muted hover:text-foreground hover:bg-surface3 cursor-pointer"
                      title="Stage file"
                    >
                      <Plus className="size-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
