'use client';

import * as React from 'react';
import { useState, useMemo, useCallback } from 'react';
import {
  Layers,
  Plus,
  Search,
  Settings,
} from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { useLayout } from '@/components/layout/layout-context';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ThemeToggle } from '@/components/motion/theme-toggle';
import { browseForFolder, recentWorkingDirs, rememberWorkingDir } from '@/components/chat/project-folder-picker';
import { COMMAND_PALETTE_EVENT } from '@/components/layout/command-palette';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

function basename(pathStr: string): string {
  if (!pathStr) return '';
  const parts = pathStr.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || pathStr;
}

function getProjectInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'PR';
  const clean = trimmed.replace(/^[^a-zA-Z0-9]+/, '');
  const words = clean.split(/[\s\-_.]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || 'PR';
}

function getDeterministicHsl(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h = Math.abs(hash) % 360;
  return `hsl(${h}, 65%, 52%)`;
}

interface ProjectEntry {
  id: string;
  name: string;
  path: string;
  initials: string;
  color: string;
  sessionCount: number;
}

export function DesktopAppBar() {
  const {
    sessions,
    currentSessionId,
    setCurrentSessionId,
    createSession,
    activeProjectDir,
    setActiveProjectDir,
  } = useWorkspace();

  const {
    viewMode,
    setViewMode,
    openSettings,
  } = useLayout();

  const activeSession = useMemo(
    () => sessions.find((s) => s.sessionId === currentSessionId) || null,
    [sessions, currentSessionId]
  );
  const activeWorkingDir = activeSession?.workingDir || null;

  const [recentDirs, setRecentDirs] = useState<string[]>([]);
  React.useEffect(() => {
    setRecentDirs(recentWorkingDirs());
  }, []);

  const projects = useMemo<ProjectEntry[]>(() => {
    const map = new Map<string, { path: string; count: number }>();

    for (const s of sessions) {
      if (s.workingDir) {
        const normalized = s.workingDir.trim();
        const existing = map.get(normalized);
        if (existing) existing.count += 1;
        else map.set(normalized, { path: normalized, count: 1 });
      }
    }

    for (const dir of recentDirs) {
      const normalized = dir.trim();
      if (!map.has(normalized)) {
        map.set(normalized, { path: normalized, count: 0 });
      }
    }

    if (activeWorkingDir && !map.has(activeWorkingDir)) {
      map.set(activeWorkingDir, { path: activeWorkingDir, count: 1 });
    }

    return Array.from(map.values()).map(({ path, count }) => {
      const name = basename(path);
      return {
        id: path,
        name,
        path,
        initials: getProjectInitials(name),
        color: getDeterministicHsl(name),
        sessionCount: count,
      };
    });
  }, [sessions, recentDirs, activeWorkingDir]);

  const handleSelectProject = useCallback(
    async (project: ProjectEntry) => {
      setActiveProjectDir(project.path);
      setViewMode('threads');

      const match = sessions.find((s) => s.workingDir === project.path);
      if (match) {
        const stored = typeof window !== 'undefined' ? localStorage.getItem(`last_session_for_${project.path}`) : null;
        if (!stored) {
          setCurrentSessionId(match.sessionId);
        }
      } else {
        try {
          const s = await createSession({
            workingDir: project.path,
            title: `Workspace in ${project.name}`,
          });
          setCurrentSessionId(s.sessionId);
        } catch {
          toast.error(`Could not start session in ${project.name}`);
        }
      }
    },
    [sessions, setActiveProjectDir, setCurrentSessionId, setViewMode, createSession]
  );

  const handleAddProject = useCallback(async () => {
    try {
      const dir = await browseForFolder(activeWorkingDir || undefined);
      if (!dir) return;
      rememberWorkingDir(dir);
      setRecentDirs(recentWorkingDirs());

      const s = await createSession({
        workingDir: dir,
        title: `Workspace in ${basename(dir)}`,
      });
      setActiveProjectDir(dir);
      setCurrentSessionId(s.sessionId);
      setViewMode('threads');
      toast.success(`Opened project: ${basename(dir)}`);
    } catch {
      toast.error('Failed to open project folder');
    }
  }, [activeWorkingDir, createSession, setActiveProjectDir, setCurrentSessionId, setViewMode]);

  const isAllWorkspacesActive = !activeProjectDir && viewMode === 'threads';
  const handleAllWorkspacesClick = useCallback(() => {
    setActiveProjectDir(null);
    setViewMode('threads');
  }, [setActiveProjectDir, setViewMode]);

  const handleOpenCommandPalette = useCallback(() => {
    window.dispatchEvent(new CustomEvent(COMMAND_PALETTE_EVENT));
  }, []);

  return (
    <nav
      aria-label="Desktop App Rail"
      className={cn(
        'hidden md:flex fixed top-0 bottom-0 start-0 z-30 flex-col items-center justify-between',
        'w-[var(--dock-width,48px)] py-2.5 px-1 bg-surface-sidebar dark:bg-[#0c0d12] border-r border-border-chrome select-none'
      )}
      style={{
        width: 'var(--dock-width, 48px)',
      }}
    >
      {/* Top Group: Workspaces & Project Squircles */}
      <div className="flex flex-col items-center gap-2 w-full">
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="relative flex items-center justify-center w-full group">
              <span
                className={cn(
                  'absolute -start-1 w-1 rounded-e-full bg-primary transition-all duration-150',
                  isAllWorkspacesActive ? 'h-5 opacity-100' : 'h-2 opacity-0 group-hover:opacity-60'
                )}
                aria-hidden="true"
              />
              <button
                type="button"
                data-no-drag
                onClick={handleAllWorkspacesClick}
                aria-label="All Workspaces & Sessions"
                className={cn(
                  'size-9 rounded-xl flex items-center justify-center transition-all duration-150 cursor-pointer active:scale-95',
                  isAllWorkspacesActive
                    ? 'bg-primary/20 text-primary border border-primary/40 shadow-xs'
                    : 'text-foreground-muted hover:text-foreground hover:bg-surface2'
                )}
              >
                <Layers className="size-4.5" />
              </button>
            </div>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            <div className="font-semibold text-xs">All Sessions</div>
          </TooltipContent>
        </Tooltip>

        <span className="w-5 h-px bg-border/60 my-0.5 shrink-0" aria-hidden="true" />

        <div className="flex flex-col items-center gap-1.5 w-full max-h-[56vh] overflow-y-auto no-scrollbar">
          {projects.map((p) => {
            const isActive = (activeProjectDir ? activeProjectDir === p.path : activeWorkingDir === p.path) && viewMode === 'threads';
            return (
              <Tooltip key={p.id}>
                <TooltipTrigger asChild>
                  <div className="relative flex items-center justify-center w-full group">
                    <span
                      className={cn(
                        'absolute -start-1 w-1 rounded-e-full bg-primary transition-all duration-150',
                        isActive ? 'h-5 opacity-100' : 'h-2 opacity-0 group-hover:opacity-60'
                      )}
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      data-no-drag
                      onClick={() => handleSelectProject(p)}
                      aria-label={`Project ${p.name}`}
                      className={cn(
                        'size-9 rounded-xl flex items-center justify-center font-mono font-bold text-xs tracking-tight transition-all duration-150 cursor-pointer active:scale-95',
                        isActive
                          ? 'border shadow-xs'
                          : 'bg-surface2/60 text-foreground-muted hover:text-foreground hover:bg-surface3/80'
                      )}
                      style={
                        isActive
                          ? {
                              color: p.color,
                              backgroundColor: `color-mix(in srgb, ${p.color} 16%, transparent)`,
                              borderColor: `color-mix(in srgb, ${p.color} 50%, transparent)`,
                            }
                          : undefined
                      }
                    >
                      {p.initials}
                    </button>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={8}>
                  <div className="font-semibold text-xs flex items-center gap-1.5">
                    <span>{p.name}</span>
                    {p.sessionCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-3xs font-mono bg-surface3 text-foreground-muted">
                        {p.sessionCount}
                      </span>
                    )}
                  </div>
                  <div className="text-3xs font-mono text-foreground-muted truncate max-w-[220px]">
                    {p.path}
                  </div>
                </TooltipContent>
              </Tooltip>
            );
          })}

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-no-drag
                onClick={handleAddProject}
                aria-label="Open Local Folder / Project"
                className="size-9 rounded-xl border border-dashed border-border/70 hover:border-primary/80 hover:bg-surface2 text-foreground-muted hover:text-foreground flex items-center justify-center transition-all duration-150 cursor-pointer active:scale-95 mt-0.5"
              >
                <Plus className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              <div className="font-semibold text-xs">Open Local Folder…</div>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Bottom Group: Command Palette, Theme, Settings */}
      <div className="flex flex-col items-center gap-1.5 w-full">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-no-drag
              onClick={handleOpenCommandPalette}
              aria-label="Command Palette (Ctrl+K)"
              className="size-8 rounded-lg flex items-center justify-center hover:bg-surface2 text-foreground-muted hover:text-foreground transition-colors cursor-pointer active:scale-95"
            >
              <Search className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            <div className="font-semibold text-xs">Command Palette</div>
            <div className="text-3xs text-foreground-muted font-mono">Ctrl + K</div>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <ThemeToggle
              variant="circle"
              start="bottom-left"
              className="size-8 rounded-lg flex items-center justify-center hover:bg-surface2 text-foreground-muted hover:text-foreground transition-colors cursor-pointer active:scale-95"
              iconClassName="size-4"
            />
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            <div className="font-semibold text-xs">Toggle Theme</div>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-no-drag
              onClick={() => openSettings()}
              aria-label="Workspace Settings"
              className="size-8 rounded-lg flex items-center justify-center hover:bg-surface2 text-foreground-muted hover:text-foreground transition-colors cursor-pointer active:scale-95"
            >
              <Settings className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            <div className="font-semibold text-xs">Settings</div>
          </TooltipContent>
        </Tooltip>
      </div>
    </nav>
  );
}
