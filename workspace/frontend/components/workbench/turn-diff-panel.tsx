'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileDiff, Loader2, MessageSquare } from 'lucide-react';
import { DiffBlock } from '@/components/chat/diff-block';
import { useLayout, type TurnDiffSelection } from '@/components/layout/layout-context';
import { workspaceApi } from '@/lib/api';
import { useWorkspace } from '@/lib/workspace-context';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const diffPositions = new Map<string, { left: number; top: number }>();

export function TurnDiffPanel({
  selection,
  onBack,
  onSelect,
  onWorkingTree,
}: {
  selection: TurnDiffSelection;
  onBack: () => void;
  onSelect: (selection: TurnDiffSelection) => void;
  onWorkingTree?: () => void;
}) {
  const { agentName, files, path: selectedPath, sessionId, turnId } = selection;
  const { workspaceId } = useWorkspace();
  const { revealTranscript } = useLayout();
  const sourceMessageId = selection.stepMessageId ?? selection.sourceMessageId;
  const scrollRef = useRef<HTMLDivElement>(null);
  const positionKey = JSON.stringify([workspaceId, sessionId, turnId, selectedPath]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; turnId: string; snapshot?: boolean; attempt: number; diff?: string; error?: string }>();

  useEffect(() => {
    let current = true;
    void workspaceApi.getGitDiff(sessionId, selectedPath, turnId).then(
      ({ diff, snapshot }) => {
        if (current) setResult({ turnId, path: selectedPath, attempt, diff, snapshot });
      },
      (error: unknown) => {
        if (current) setResult({
          turnId, path: selectedPath,
          attempt,
          error: error instanceof Error ? error.message : 'Could not load the diff.',
        });
      },
    );
    return () => { current = false; };
  }, [sessionId, turnId, selectedPath, attempt]);

  const activeResult = result?.turnId === turnId && result.path === selectedPath && result.attempt === attempt ? result : undefined;

  useEffect(() => {
    if (activeResult?.diff == null) return;
    const frame = requestAnimationFrame(() => {
      const saved = diffPositions.get(positionKey);
      if (saved) scrollRef.current?.scrollTo(saved);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeResult, positionKey]);

  return (
    <section aria-label="Execution diff" className="flex h-full min-h-0 flex-col overflow-hidden bg-surface0">
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface2 px-3 py-2 text-xs">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onBack}
          className="h-6 shrink-0 px-1.5 text-2xs"
        >
          <ArrowLeft className="size-3.5" />
          <span>Execution</span>
        </Button>
        <span className="truncate border-l border-border pl-2 font-medium text-foreground" title={agentName}>{agentName}</span>
        <div className="ml-auto flex shrink-0 items-center">
          {sourceMessageId && (
            <Button type="button" size="sm" mode="icon" variant="ghost" title="View in conversation" aria-label="View in conversation"
              className="size-7" onClick={() => revealTranscript(sessionId, sourceMessageId)}>
              <MessageSquare aria-hidden className="size-3.5" />
            </Button>
          )}
          {onWorkingTree && <Button type="button" size="sm" variant="ghost" className="h-7" onClick={onWorkingTree}>Working tree</Button>}
        </div>
      </div>
      <Tabs
        value={selectedPath}
        activationMode="manual"
        onValueChange={(path) => onSelect({ ...selection, path, stepMessageId: path === selectedPath ? selection.stepMessageId : undefined })}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsList aria-label="Files from this execution" className="shrink-0 border-b border-border bg-card px-3">
          {files.map((file) => (
            <TabsTrigger key={file.path} value={file.path} title={file.path} className="max-w-48 font-mono text-2xs">
              <FileDiff className="size-3 shrink-0" />
              <span className="truncate">{file.path.split('/').pop()}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        {files.map((file) => (
          <TabsContent key={file.path} value={file.path} className="flex-1 overflow-hidden">
            {file.path === selectedPath && (
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-surface2 px-3 py-2.5">
                  <span className="min-w-0 truncate font-mono text-2xs text-foreground" title={selectedPath}>{selectedPath}</span>
                  <span className="text-3xs text-foreground-muted">{activeResult?.diff != null && (activeResult.snapshot ? 'Before → after execution' : 'Turn baseline → current checkout')}</span>
                </div>
                <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto p-3 text-xs"
                  onScroll={(event) => {
                    if (activeResult?.diff == null || !event.currentTarget.clientHeight) return;
                    const { scrollLeft: left, scrollTop: top } = event.currentTarget;
                    diffPositions.delete(positionKey);
                    diffPositions.set(positionKey, { left, top });
                    if (diffPositions.size > 64) {
                      const oldest = diffPositions.keys().next().value;
                      if (oldest !== undefined) diffPositions.delete(oldest);
                    }
                  }}>
                  {!activeResult ? (
                    <p role="status" className="flex items-center gap-2 text-foreground-muted">
                      <Loader2 className="size-3.5 motion-safe:animate-spin" /> Loading diff…
                    </p>
                  ) : activeResult.error ? (
                    <div className="space-y-2">
                      <p role="alert" className="text-foreground-muted">{activeResult.error}</p>
                      <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Retry</Button>
                    </div>
                  ) : activeResult.diff ? (
                    <DiffBlock code={activeResult.diff} filePath={selectedPath} embedded />
                  ) : (
                    <p className="text-foreground-muted">No textual changes against this execution’s baseline.</p>
                  )}
                </div>
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
