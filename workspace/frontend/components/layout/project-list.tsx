'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Circle, CircleAlert, Folder, FolderOpen, Plus } from 'lucide-react';
import { usePendingApprovals } from '@/components/chat/pending-approvals';
import { useWorkspace } from '@/lib/workspace-context';
import { useLayout } from './layout-context';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { basename, ProjectFolderPicker, recentWorkingDirs, rememberWorkingDir } from '@/components/chat/project-folder-picker';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { getSmartSessionTitle } from '@/components/threads/thread-list';

export function ProjectList() {
  const { sessions, activeProjectDir, openProject, currentSessionId, setCurrentSessionId, lastMessageBySession, activeSessionIds } = useWorkspace();
  const { setViewMode, setProjectDetailOpen, setActiveRightTab, projectDetailOpen } = useLayout();
  const { pendingSessionIds } = usePendingApprovals();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [directory, setDirectory] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(recentWorkingDirs()), [activeProjectDir]);
  const paths = new Set(sessions.flatMap((s) => s.workingDir ? [s.workingDir] : []));
  if (activeProjectDir) paths.add(activeProjectDir);
  for (const path of recent) paths.add(path);

  async function selectProject(path: string) {
    try {
      const selected = path.trim();
      if (!selected) return;
      await openProject(selected);
      setPickerOpen(false);
      rememberWorkingDir(selected);
      setRecent(recentWorkingDirs());
      setActiveRightTab(null);
      setProjectDetailOpen(true);
      setViewMode('threads');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open project');
    }
  }

  const row = 'flex w-full min-h-8 min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13px] text-muted-foreground outline-hidden hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
  return (
    <section aria-label="Projects" className="px-3 pt-2">
      <div className="mb-1 flex items-center justify-between px-2 text-xs font-medium text-muted-foreground">
        Projects
        {paths.size > 0 && <button type="button" aria-label="Open Local Folder / Project" title="Open folder"
          className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" onClick={() => setPickerOpen(true)}>
          <Plus className="size-3.5" />
        </button>}
      </div>
      <div className="max-h-[48dvh] overflow-y-auto overscroll-contain">
        {paths.size === 0 ? (
          <button className={row} onClick={() => setPickerOpen(true)}><FolderOpen aria-hidden className="size-4" />Open folder</button>
        ) : (
          [...paths].map((path) => {
            const projectSessions = sessions.filter((session) => session.workingDir === path && session.status === 'active');
            const selected = activeProjectDir === path;
            return (
              <div key={path}>
                <button type="button" title={path} aria-label={'Project ' + basename(path)}
                  aria-pressed={selected} onClick={() => void selectProject(path)}
                  className={cn(row, selected && 'bg-selection font-medium text-selection-foreground hover:bg-selection hover:text-selection-foreground')}>
                  <Folder aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{basename(path)}</span>
                  <span className="text-xs tabular-nums">{projectSessions.length}</span>
                  {selected && <ChevronDown aria-hidden className="size-3 shrink-0" />}
                </button>
                {selected && projectSessions.length > 0 && (
                  <ul aria-label={'Sessions in ' + basename(path)} className="my-0.5 ml-4 border-l border-border pl-1.5">
                    {[...projectSessions].sort((a, b) => (b.lastEventAt || 0) - (a.lastEventAt || 0)).map((session) => {
                      const active = projectDetailOpen && currentSessionId === session.sessionId;
                      const title = getSmartSessionTitle(session, lastMessageBySession[session.sessionId]);
                      return (
                        <li key={session.sessionId}>
                          <button type="button" title={title} aria-current={active ? 'true' : undefined}
                            onClick={() => {
                              if (currentSessionId !== session.sessionId) setActiveRightTab(null);
                              setCurrentSessionId(session.sessionId);
                              setProjectDetailOpen(true);
                              setViewMode('threads');
                            }}
                            className={cn('flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground outline-hidden hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', active && 'bg-muted font-medium text-foreground')}>
                            {pendingSessionIds.has(session.sessionId) ? (
                              <CircleAlert role="img" aria-label="Awaiting approval" className="size-3 shrink-0 text-status-warning" />
                            ) : (
                              <Circle aria-hidden className={cn('size-2.5 shrink-0', activeSessionIds.has(session.sessionId) ? 'fill-primary text-primary' : 'text-muted-foreground')} />
                            )}
                            <span className="min-w-0 truncate">{title}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })
        )}
      </div>
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent>
          <DialogTitle>Open project</DialogTitle>
          <DialogDescription>Choose a working directory on the machine running the agents.</DialogDescription>
          <ProjectFolderPicker value={directory} onChange={setDirectory} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPickerOpen(false)}>Cancel</Button>
            <Button disabled={!directory.trim()} onClick={() => void selectProject(directory)}>Open project</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
