'use client';

import * as React from 'react';
import {
  FolderGit2,
  FileText,
  Folder,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  Save,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Hint } from '@/components/ui/hint';
import { useWorkspace } from '@/lib/workspace-context';
import { workspaceApi } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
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

type TabType = 'instructions' | 'files';

export function ProjectWorkspaceDialog({
  open,
  onOpenChange,
  dir,
}: ProjectWorkspaceDialogProps) {
  const {
    sessions,
    setSessionOrchestration,
  } = useWorkspace();

  const [activeTab, setActiveTab] = React.useState<TabType>('instructions');
  const [copied, setCopied] = React.useState(false);

  // Instructions State
  const [instructions, setInstructions] = React.useState('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = React.useState(false);
  const [savingInstructions, setSavingInstructions] = React.useState(false);

  const projectName = React.useMemo(() => getProjectName(dir), [dir]);

  // Project Sessions
  const projectSessions = React.useMemo(() => {
    return sessions.filter((s) => s.workingDir === dir);
  }, [sessions, dir]);

  // Load Instructions on open or dir change
  React.useEffect(() => {
    if (open && dir) {
      const saved = getProjectInstructions(dir);
      setInstructions(saved);
      setHasUnsavedChanges(false);
    }
  }, [open, dir]);

  const handleCopyPath = () => {
    if (!dir) return;
    navigator.clipboard.writeText(dir);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    toast.success('Project path copied to clipboard');
  };

  const handleRevealExplorer = async () => {
    if (!dir) return;
    try {
      await workspaceApi.openLocalPath(dir);
    } catch {
      toast.error('Could not reveal folder in host file manager');
    }
  };

  const handleSaveInstructions = async () => {
    if (!dir) return;
    setSavingInstructions(true);
    try {
      saveProjectInstructions(dir, instructions);

      // Auto-sync instructions to all active sessions in this project
      const targetSessions = projectSessions.filter((s) => s.status === 'active');
      let syncCount = 0;
      for (const s of targetSessions) {
        try {
          await setSessionOrchestration(s.sessionId, { instruction: instructions || null });
          syncCount++;
        } catch {
          // Best effort sync per session
        }
      }

      setHasUnsavedChanges(false);
      toast.success(
        syncCount > 0
          ? `Project instructions saved & synced to ${syncCount} conversation${syncCount > 1 ? 's' : ''}`
          : 'Project instructions saved successfully'
      );
    } catch {
      toast.error('Failed to save instructions');
    } finally {
      setSavingInstructions(false);
    }
  };

  const tabOptions = [
    { value: 'instructions' as const, label: 'Instructions', icon: FileText },
    { value: 'files' as const, label: 'Files', icon: Folder },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] p-0 flex flex-col overflow-hidden bg-surface0 border-border/80 shadow-2xl rounded-2xl">
        {/* Header */}
        <div className="px-6 pr-14 pt-5 pb-4 border-b border-border/60 bg-surface1/60 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0 shadow-xs">
                <FolderGit2 className="size-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <DialogTitle className="text-base font-semibold text-foreground truncate">
                    {projectName}
                  </DialogTitle>
                  <span className="text-2xs font-mono px-2 py-0.5 rounded-full bg-surface2 text-muted-foreground border border-border/60 shrink-0">
                    Project Workspace
                  </span>
                </div>
                <div className="flex items-center gap-1.5 mt-1 text-xs text-muted-foreground min-w-0">
                  <span className="truncate font-mono text-2xs select-all">{dir}</span>
                  <Hint label={copied ? 'Copied' : 'Copy path'}>
                    <button
                      type="button"
                      onClick={handleCopyPath}
                      className="p-1 rounded hover:bg-surface2 text-muted-foreground hover:text-foreground shrink-0 transition-colors"
                    >
                      {copied ? <Check className="size-3 text-status-success" /> : <Copy className="size-3" />}
                    </button>
                  </Hint>
                  <Hint label="Reveal in File Explorer">
                    <button
                      type="button"
                      onClick={handleRevealExplorer}
                      className="p-1 rounded hover:bg-surface2 text-muted-foreground hover:text-foreground shrink-0 transition-colors"
                    >
                      <ExternalLink className="size-3" />
                    </button>
                  </Hint>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-2xs text-muted-foreground shrink-0">
              <span className="flex items-center gap-1 bg-surface2 px-2 py-1 rounded-md border border-border/50">
                <Layers className="size-3 text-primary" />
                <span>{projectSessions.length} conversation{projectSessions.length !== 1 ? 's' : ''}</span>
              </span>
            </div>
          </div>

          {/* Segmented Tab Navigation */}
          <div className="mt-4">
            <SegmentedControl
              options={tabOptions}
              value={activeTab}
              onValueChange={setActiveTab}
              size="sm"
              className="w-full justify-start bg-surface2/70 p-0.5"
            />
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 bg-surface0">
          {activeTab === 'instructions' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <FileText className="size-4 text-primary" />
                    Project System Instructions
                  </h3>
                  <p className="text-2xs text-muted-foreground mt-0.5">
                    Persistent instructions and guidelines automatically applied to agents working in this project.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingInstructions || !hasUnsavedChanges}
                  onClick={handleSaveInstructions}
                  className={cn(
                    'inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-1.5 rounded-lg transition-all shadow-xs',
                    hasUnsavedChanges
                      ? 'bg-primary text-primary-foreground hover:opacity-90 ring-1 ring-primary/40'
                      : 'bg-surface2 text-muted-foreground cursor-not-allowed opacity-60'
                  )}
                >
                  <Save className="size-3.5" />
                  {savingInstructions ? 'Saving…' : 'Save Instructions'}
                </button>
              </div>

              {/* Template Quick Inserts */}
              <div className="space-y-1.5">
                <span className="text-2xs font-medium text-muted-foreground flex items-center gap-1">
                  <Sparkles className="size-3 text-primary" />
                  Insert template:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {INSTRUCTION_TEMPLATES.map((tmpl) => (
                    <button
                      key={tmpl.id}
                      type="button"
                      onClick={() => {
                        setInstructions((prev) => (prev ? `${prev}\n\n${tmpl.content}` : tmpl.content));
                        setHasUnsavedChanges(true);
                      }}
                      className="text-2xs px-2.5 py-1 rounded-md bg-surface2 hover:bg-surface3 border border-border/60 text-foreground transition-colors hover:border-primary/40"
                      title={tmpl.description}
                    >
                      {tmpl.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Textarea */}
              <div className="relative">
                <textarea
                  value={instructions}
                  onChange={(e) => {
                    setInstructions(e.target.value);
                    setHasUnsavedChanges(true);
                  }}
                  rows={10}
                  placeholder="Define technical conventions, test commands, architectural patterns, and guidelines for this repository..."
                  className="w-full rounded-xl bg-surface1 border border-border/80 p-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-all font-mono leading-relaxed"
                />
                <div className="flex items-center justify-between text-3xs text-muted-foreground mt-1 px-1">
                  <span>
                    {hasUnsavedChanges ? (
                      <span className="text-status-warning font-medium">Unsaved changes</span>
                    ) : (
                      <span className="text-status-success font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="size-2.5" /> Saved
                      </span>
                    )}
                  </span>
                  <span>{instructions.length} characters</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'files' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Folder className="size-4 text-primary" />
                  Local Repository Files
                </h3>
                <p className="text-2xs text-muted-foreground mt-0.5">
                  Project directory structure and quick file actions.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-surface1 border border-border/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="min-w-0">
                    <span className="text-2xs font-medium text-muted-foreground uppercase tracking-wider">Root Path</span>
                    <p className="text-xs font-mono text-foreground break-all mt-0.5">{dir}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyPath}
                      className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-surface2 hover:bg-surface3 border border-border text-foreground transition-colors"
                    >
                      <Copy className="size-3" />
                      Copy Path
                    </button>
                    <button
                      type="button"
                      onClick={handleRevealExplorer}
                      className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
                    >
                      <ExternalLink className="size-3" />
                      Open Folder
                    </button>
                  </div>
                </div>

                <div className="h-px bg-border/60 my-2" />

                <div className="flex items-center justify-between text-2xs text-muted-foreground">
                  <span>Linked Conversations: {projectSessions.length}</span>
                  <span className="italic">Use File Tree in the main view for full multi-tier browsing</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
