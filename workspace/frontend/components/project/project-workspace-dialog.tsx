'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, Copy, FolderGit2, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { copyWithToast } from '@/lib/desktop';
import { useWorkspace } from '@/lib/workspace-context';
import { workspaceApi } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  getProjectName,
  getProjectInstructions,
  saveProjectInstructions,
  INSTRUCTION_TEMPLATES,
} from '@/lib/project-workspace';

export interface ProjectWorkspaceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dir: string;
}

export function ProjectWorkspaceDialog({ open, onOpenChange, dir }: ProjectWorkspaceDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <ProjectRulesForm key={dir} dir={dir} />
    </Dialog>
  );
}

function ProjectRulesForm({ dir }: { dir: string }) {
  const { sessions, setSessionOrchestration } = useWorkspace();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [saved, setSaved] = useState('');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncFailures, setSyncFailures] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const existing = getProjectInstructions(dir);
    setSaved(existing);
    setInstructions(existing);
  }, [dir]);

  const activeSessions = sessions.filter((session) => session.workingDir === dir && session.status === 'active');
  const changed = instructions !== saved;
  const hasPendingSave = changed || syncFailures > 0 || saveFailed;

  async function revealFolder() {
    try {
      await workspaceApi.openLocalPath(dir);
    } catch {
      toast.error('Could not open the project folder on the host');
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dir || !hasPendingSave || saving) return;
    setSaving(true);
    setSaveFailed(false);
    const stored = saveProjectInstructions(dir, instructions);
    try {
      const results = await Promise.allSettled(activeSessions.map((session) =>
        setSessionOrchestration(session.sessionId, { instruction: instructions || null })
      ));
      const failures = results.filter((result) => result.status === 'rejected' || !result.value).length;
      setSyncFailures(failures);
      setSaveFailed(!stored);
      if (stored) setSaved(instructions);
      if (stored && !failures) toast.success('Project instructions saved');
    } finally {
      setSaving(false);
    }
  }

  return (
    <DialogContent className="max-h-[min(85dvh,42rem)] max-w-[40rem] gap-0 overflow-hidden p-0" onOpenAutoFocus={(event) => {
      event.preventDefault();
      titleRef.current?.focus();
    }}>
      <header className="shrink-0 border-b border-border bg-surface2 px-5 pb-3 pt-4 sm:px-6">
        <DialogTitle ref={titleRef} tabIndex={-1} className="flex items-center gap-2 pr-8 text-base outline-hidden">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-selection text-primary"><FolderGit2 aria-hidden className="size-4" /></span>
          <span className="truncate">{getProjectName(dir)}</span>
        </DialogTitle>
        <DialogDescription className="sr-only">Edit project instructions or open the project folder.</DialogDescription>
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
          <code title={dir} className="min-w-0 flex-1 basis-48 truncate select-all text-xs text-muted-foreground">{dir}</code>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button type="button" size="sm" variant="ghost" onClick={() => void copyWithToast(dir, 'Project path copied')}>
              <Copy className="size-3.5" /> Copy path
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => void revealFolder()}>
              <FolderOpen className="size-3.5" /> Open folder
            </Button>
          </div>
        </div>
      </header>

      <form onSubmit={handleSave} className="flex min-h-0 flex-col">
        <div className="min-h-0 space-y-2.5 overflow-y-auto p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="project-instructions" className="text-sm font-semibold">Project instructions</label>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="sm" variant="ghost" disabled={saving}>
                  Insert template <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {INSTRUCTION_TEMPLATES.map((template) => (
                  <DropdownMenuItem key={template.id} title={template.description} onSelect={() => {
                    setInstructions((current) => [current.trimEnd(), template.content].filter(Boolean).join('\n\n'));
                  }}>
                    {template.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <textarea
            id="project-instructions"
            value={instructions}
            disabled={saving}
            onChange={(event) => setInstructions(event.target.value)}
            placeholder="Add repository conventions, test commands, or review requirements…"
            className="min-h-44 w-full resize-y rounded-xl border border-input bg-surface2 p-4 font-mono text-[13px] leading-relaxed outline-hidden placeholder:text-muted-foreground focus-visible:border-ring/50 focus-visible:ring-2 focus-visible:ring-ring/20"
            rows={6}
          />
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-surface2 px-5 py-3 sm:px-6">
          <span aria-live="polite" className="text-xs text-muted-foreground">
            {saving ? 'Applying instructions…' : saveFailed ? 'Local save failed. Try again.'
              : syncFailures > 0 ? syncFailures + (syncFailures === 1 ? ' conversation could not be synced.' : ' conversations could not be synced.')
                : changed ? 'Unsaved changes' : activeSessions.length > 0
                  ? 'Applies to ' + activeSessions.length + (activeSessions.length === 1 ? ' active conversation' : ' active conversations')
                  : 'No active conversations. Saving stores a local copy.'}
          </span>
          <Button type="submit" size="sm" disabled={saving || !hasPendingSave}>Save instructions</Button>
        </footer>
      </form>
    </DialogContent>
  );
}
