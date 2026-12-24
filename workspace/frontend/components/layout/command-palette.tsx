'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLayout, ViewMode } from './layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { useGitStatus } from '@/lib/use-git-status';
import { useThemeToggle } from '@/components/motion/theme-toggle';
import {
  Search,
  Bot,
  Plus,
  Moon,
  Sun,
  Laptop,
  Compass,
  MessageSquare,
  CheckSquare,
  BookOpen,
  Folder,
  Globe,
  Activity,
  Repeat,
  Inbox,
  Radio,
  Settings,
  CornerDownLeft,
  X,
  FileText,
  FileCode,
  Keyboard,
  AlertCircle,
  PanelLeft,
  Users,
  House,
  ChevronLeft,
  GitBranch,
  FolderGit2,
  Columns2,
  FileDiff,
  Download,
  Upload,
  RefreshCw,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { ProjectFolderDialog, recentWorkingDirs, rememberWorkingDir } from '@/components/chat/project-folder-picker';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';
import { workspaceApi } from '@/lib/api';
import { Kbd } from '@/components/ui/kbd';
import { shortcutKeys } from '@/lib/shortcuts';
import { SHORTCUTS_EVENT } from './global-shortcuts';
import { ERROR_LOG_EVENT } from './error-log-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { VisuallyHidden } from 'radix-ui';
import { isComposing } from '@/lib/ime';

export type CommandCategory =
  | 'All'
  | 'Projects'
  | 'Git'
  | 'Navigation'
  | 'Actions'
  | 'Sessions'
  | 'Files';

export type CommandBarPageId = 'root' | 'projects' | 'git' | 'sessions' | 'actions';

export interface CommandItem {
  id: string;
  category: CommandCategory;
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  shortcut?: string[];
  pageTarget?: CommandBarPageId;
  action?: () => void;
  badge?: string;
}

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

/**
 * Custom event any surface can fire to open the palette
 */
export const COMMAND_PALETTE_EVENT = 'app:command-palette';

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [activeCategory, setActiveCategory] = useState<CommandCategory>('All');
  const [pageStack, setPageStack] = useState<CommandBarPageId[]>(['root']);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const {
    setViewMode,
    openSettings,
    openNewThread,
    activeRightTab,
    setActiveRightTab,
    isMobile,
    openMobileDetail,
    sidebarToggle,
  } = useLayout();

  const {
    agents,
    currentSessionId,
    currentUser,
    sessions,
    files,
    setCurrentSessionId,
    setSelectedFileId,
    workspaceId,
    openProject,
  } = useWorkspace();

  const activeSession = useMemo(
    () => sessions.find((s) => s.sessionId === currentSessionId) || null,
    [sessions, currentSessionId]
  );
  const { status: gitStatus, refresh: refreshGit } = useGitStatus(
    activeSession?.sessionId && !activeSession.sessionId.startsWith('draft-')
      ? activeSession.sessionId
      : null
  );

  const { resolvedTheme, toggleTheme } = useThemeToggle();

  const currentPage = pageStack[pageStack.length - 1];

  // Open / Close listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    const openFromEvent = () => setOpen(true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener(COMMAND_PALETTE_EVENT, openFromEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener(COMMAND_PALETTE_EVENT, openFromEvent);
    };
  }, []);

  // Reset state on open
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setActiveCategory('All');
      setPageStack(['root']);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  // Keep selected row visible
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const row = list.querySelector<HTMLElement>('[data-palette-row][data-selected="true"]');
    row?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, query, open, currentPage, activeCategory]);

  const pushPage = useCallback((page: CommandBarPageId) => {
    setPageStack((prev) => [...prev, page]);
    setQuery('');
    setSelectedIndex(0);
  }, []);

  const popPage = useCallback(() => {
    setPageStack((prev) => (prev.length > 1 ? prev.slice(0, prev.length - 1) : prev));
    setQuery('');
    setSelectedIndex(0);
  }, []);

  const execute = useCallback(
    (item: CommandItem) => {
      if (item.pageTarget) {
        pushPage(item.pageTarget);
        return;
      }
      if (item.action) {
        setOpen(false);
        item.action();
      }
    },
    [pushPage]
  );

  // Recent working directories for project switching
  const [recentDirs, setRecentDirs] = useState<string[]>([]);
  useEffect(() => {
    if (open) setRecentDirs(recentWorkingDirs());
  }, [open]);

  // Build complete command registry across pages
  const { allCommands, pageCommands } = useMemo(() => {
    // 1. Projects Items
    const projectMap = new Map<string, { path: string; count: number }>();
    for (const s of sessions) {
      if (s.workingDir) {
        const norm = s.workingDir.trim();
        const prev = projectMap.get(norm);
        if (prev) prev.count += 1;
        else projectMap.set(norm, { path: norm, count: 1 });
      }
    }
    for (const d of recentDirs) {
      const norm = d.trim();
      if (!projectMap.has(norm)) projectMap.set(norm, { path: norm, count: 0 });
    }

    const projectItems: CommandItem[] = [
      {
        id: 'project-open-folder',
        category: 'Projects',
        title: 'Open folder',
        icon: <Plus className="size-4 text-primary" />,
        action: () => setProjectPickerOpen(true),
      },
      ...Array.from(projectMap.values()).map(({ path, count }) => {
        const name = basename(path);
        const isCurrent = activeSession?.workingDir === path;
        return {
          id: `project-${path}`,
          category: 'Projects' as CommandCategory,
          title: name,
          subtitle: `${path}${count > 0 ? ` • ${count} sessions` : ''}`,
          icon: (
            <div className="size-4 rounded-md flex items-center justify-center bg-selection font-mono text-3xs font-bold text-selection-foreground">
              {getProjectInitials(name)}
            </div>
          ),
          badge: isCurrent ? 'Active Project' : undefined,
          action: async () => {
            await openProject(path);
            setViewMode('threads');
            toast.info(`Switched to project: ${name}`);
          },
        };
      }),
    ];

    // 2. Git Items
    const stagedCount = gitStatus?.files?.filter((f) => f.staged).length ?? 0;
    const unstagedCount = gitStatus?.files?.filter((f) => !f.staged).length ?? 0;
    const gitItems: CommandItem[] = [
      {
        id: 'git-status-branch',
        category: 'Git',
        title: gitStatus?.branch ? `Branch · ${gitStatus.branch}` : 'Repository status',
        subtitle: gitStatus
          ? `${stagedCount} staged, ${unstagedCount} unstaged (+${gitStatus.additions} -${gitStatus.deletions})`
          : undefined,
        icon: <GitBranch className="size-4" />,
        action: () => {
          setActiveRightTab('diff');
          refreshGit();
        },
      },
      {
        id: 'git-pull',
        category: 'Git',
        title: 'Pull changes',
        subtitle: 'Fast-forward only',
        icon: <Download className="size-4 text-foreground-muted" />,
        action: async () => {
          if (!activeSession) {
            toast.error('No active session for Git operation');
            return;
          }
          try {
            toast.info('Pulling changes from remote...');
            const res = await workspaceApi.pullGitRemote(activeSession.sessionId);
            toast.success(res.output || 'Git pull completed');
            refreshGit();
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Git pull failed');
          }
        },
      },
      {
        id: 'git-push',
        category: 'Git',
        title: 'Push commits',
        icon: <Upload className="size-4 text-foreground-muted" />,
        action: async () => {
          if (!activeSession) {
            toast.error('No active session for Git operation');
            return;
          }
          try {
            toast.info('Pushing commits to remote...');
            const res = await workspaceApi.pushGitRemote(activeSession.sessionId);
            toast.success(res.output || 'Git push completed');
            refreshGit();
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Git push failed');
          }
        },
      },
      {
        id: 'git-diff-studio',
        category: 'Git',
        title: 'Open Diff',
        icon: <FileDiff className="size-4 text-foreground-muted" />,
        action: () => setActiveRightTab('diff'),
      },
    ];

    // 3. Navigation Items
    const navItems: CommandItem[] = [
      {
        id: 'nav-home',
        category: 'Navigation',
        title: 'Agent Team',
        icon: <House className="size-4 text-foreground-muted" />,
        shortcut: ['G', 'H'],
        action: () => {
          setCurrentSessionId(null);
          setViewMode('home');
        },
      },
      {
        id: 'nav-threads',
        category: 'Navigation',
        title: 'Sessions',
        icon: <MessageSquare className="size-4 text-foreground-muted" />,
        shortcut: ['G', 'T'],
        action: () => setViewMode('threads'),
      },
    ];

    // 4. Quick Actions
    const actionItems: CommandItem[] = [
      {
        id: 'act-new-chat',
        category: 'Actions',
        title: 'New session',
        icon: <Plus className="size-4 text-foreground-muted" />,
        shortcut: ['C'],
        action: () => void openNewThread(),
      },
      {
        id: 'act-diff-studio',
        category: 'Actions',
        title: activeRightTab === 'diff' ? 'Close Diff' : 'Show Diff',
        icon: <FileDiff className="size-4 text-foreground-muted" />,
        action: () => setActiveRightTab(activeRightTab === 'diff' ? null : 'diff'),
      },
      {
        id: 'act-terminal',
        category: 'Actions',
        title: activeRightTab === 'terminal' ? 'Close Terminal' : 'Show Terminal',
        icon: <Globe className="size-4 text-foreground-muted" />,
        action: () => setActiveRightTab(activeRightTab === 'terminal' ? null : 'terminal'),
      },
      {
        id: 'act-theme',
        category: 'Actions',
        title: `Switch to ${resolvedTheme === 'light' ? 'dark' : 'light'} theme`,
        icon: resolvedTheme !== 'light' ? <Sun className="size-4 text-foreground-muted" /> : <Moon className="size-4 text-foreground-muted" />,
        action: toggleTheme,
      },
      {
        id: 'act-sidebar',
        category: 'Actions',
        title: 'Toggle sidebar',
        icon: <PanelLeft className="size-4 text-foreground-muted" />,
        shortcut: ['Ctrl', 'B'],
        action: () => sidebarToggle(),
      },
      {
        id: 'act-settings',
        category: 'Actions',
        title: 'Open Settings',
        icon: <Settings className="size-4 text-foreground-muted" />,
        action: () => openSettings(),
      },
    ];

    // 5. Session items
    const sessionItems: CommandItem[] = (sessions || []).map((s) => {
      const channelTag = s.sessionId.replace(/^channel\//, '');
      const parts = s.participants?.length ? ` • ${s.participants.map((p) => `@${p}`).join(', ')}` : '';
      const dirTag = s.workingDir ? ` [${basename(s.workingDir)}]` : '';
      return {
        id: `session-${s.sessionId}`,
        category: 'Sessions',
        title: s.title || `Thread #${channelTag}`,
        subtitle: `#${channelTag}${dirTag}${parts}`,
        icon: <MessageSquare className="size-4 text-foreground-muted" />,
        action: () => {
          setCurrentSessionId(s.sessionId);
          setViewMode('threads');
          if (isMobile) openMobileDetail();
        },
      };
    });

    // 6. Subpage Navigator Shortcuts on Root
    const pageTriggers: CommandItem[] = [
      {
        id: 'page-trigger-projects',
        category: 'Projects',
        title: 'Switch project',
        icon: <FolderGit2 className="size-4 text-primary" />,
        pageTarget: 'projects',
      },
      {
        id: 'page-trigger-git',
        category: 'Git',
        title: 'Git commands',
        icon: <GitBranch className="size-4" />,
        pageTarget: 'git',
      },
      {
        id: 'page-trigger-sessions',
        category: 'Sessions',
        title: 'Browse sessions',
        icon: <MessageSquare className="size-4" />,
        pageTarget: 'sessions',
      },
    ];

    // Compose page-specific lists
    const mapByPage: Record<CommandBarPageId, CommandItem[]> = {
      root: [...pageTriggers, ...actionItems, ...navItems, ...sessionItems.slice(0, 5)],
      projects: projectItems,
      git: gitItems,
      sessions: sessionItems,
      actions: actionItems,
    };

    const all = [
      ...pageTriggers,
      ...projectItems,
      ...gitItems,
      ...actionItems,
      ...navItems,
      ...sessionItems,
    ];

    return {
      allCommands: all,
      pageCommands: mapByPage[currentPage] || mapByPage.root,
    };
  }, [
    sessions,
    recentDirs,
    activeSession,
    gitStatus,
    refreshGit,
    setActiveRightTab,
    setCurrentSessionId,
    setViewMode,
    openNewThread,
    openSettings,
    sidebarToggle,
    openProject,
    resolvedTheme,
    toggleTheme,
    isMobile,
    openMobileDetail,
    currentPage,
  ]);

  // Filter commands by Category tab + search Query
  const filtered = useMemo(() => {
    let base = pageCommands;

    // Category filtering
    if (activeCategory !== 'All') {
      base = base.filter((c) => c.category === activeCategory);
    }

    if (!query.trim()) return base;

    const q = query.toLowerCase().trim();
    return base.filter((item) => {
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [pageCommands, activeCategory, query]);

  // Keyboard navigation & Enter execution
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (isComposing(e)) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % Math.max(1, filtered.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        execute(filtered[selectedIndex]);
      }
    } else if (e.key === 'Backspace' && query === '' && pageStack.length > 1) {
      e.preventDefault();
      popPage();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      // Cycle category
      const categories: CommandCategory[] = [
        'All',
        'Projects',
        'Git',
        'Navigation',
        'Actions',
        'Sessions',
      ];
      const nextIdx = (categories.indexOf(activeCategory) + 1) % categories.length;
      setActiveCategory(categories[nextIdx]);
      setSelectedIndex(0);
    }
  };

  const pageTitle = useMemo(() => {
    switch (currentPage) {
      case 'projects':
        return 'Projects';
      case 'git':
        return 'Git';
      case 'sessions':
        return 'Sessions';
      case 'actions':
        return 'Actions';
      default:
        return 'Omni Command';
    }
  }, [currentPage]);

  const categories: CommandCategory[] = [
    'All',
    'Projects',
    'Git',
    'Navigation',
    'Actions',
    'Sessions',
  ];

  if (projectPickerOpen) {
    return (
      <ProjectFolderDialog onClose={() => setProjectPickerOpen(false)} onSelect={async (dir) => {
        await openProject(dir);
        rememberWorkingDir(dir);
        setViewMode('threads');
      }} />
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'p-0 gap-0 max-w-2xl top-[12%] translate-y-0 overflow-hidden',
          'bg-popover border border-border shadow-xl rounded-xl'
        )}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <VisuallyHidden.Root asChild>
          <DialogTitle>Command Palette</DialogTitle>
        </VisuallyHidden.Root>
        <DialogDescription className="sr-only">Search for a command, project, branch, or session.</DialogDescription>

        {/* ── Search Input Row ── */}
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          {pageStack.length > 1 ? (
            <button
              type="button"
              onClick={popPage}
              aria-label="Back to previous page"
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-surface3 border border-border/80 text-2xs font-semibold text-foreground hover:bg-surface4 transition-colors shrink-0 cursor-pointer active:scale-95"
            >
              <ChevronLeft className="size-3.5" />
              <span>{pageTitle}</span>
            </button>
          ) : (
            <Search className="size-4 text-foreground-extra-muted shrink-0" />
          )}

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={pageStack.length > 1 ? `Search ${pageTitle.toLowerCase()}…` : 'Search commands, projects, sessions…'}
            role="combobox"
            aria-expanded
            aria-controls="command-palette-list"
            aria-activedescendant={filtered[selectedIndex] ? `command-palette-option-${selectedIndex}` : undefined}
            aria-autocomplete="list"
            className="flex-1 text-sm bg-transparent text-foreground placeholder:text-foreground-extra-muted focus:outline-none"
          />

          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 rounded text-foreground-extra-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}

          <div className="flex items-center gap-1.5 shrink-0 pl-2">
            <Kbd>ESC</Kbd>
          </div>
        </div>

        {/* ── Category Filter Tabs ── */}
        {pageStack.length === 1 && (
          <div className="flex items-center gap-1 px-3 py-1.5 border-b border-border overflow-x-auto no-scrollbar">
            {categories.map((cat) => {
              const isActive = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setActiveCategory(cat);
                    setSelectedIndex(0);
                  }}
                  className={cn(
                    'rounded-md px-2 py-1 text-xs font-medium transition-colors shrink-0 cursor-pointer select-none',
                    isActive
                      ? 'bg-selection text-selection-foreground'
                      : 'text-foreground-muted hover:text-foreground hover:bg-surface3/60'
                  )}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}

        {/* ── Filtered Command List ── */}
        <div
          ref={listRef}
          id="command-palette-list"
          role="listbox"
          aria-label="Commands"
          className="max-h-[min(380px,50dvh)] overflow-y-auto p-1.5 select-none"
        >
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-foreground-extra-muted">
              No matching commands or actions found.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const isNavPage = Boolean(item.pageTarget);

              return (
                <div
                  key={item.id}
                  id={`command-palette-option-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  data-palette-row
                  data-selected={isSelected ? 'true' : 'false'}
                  onClick={() => execute(item)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={cn(
                    'group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer select-none',
                    isSelected
                      ? 'bg-selection text-selection-foreground'
                      : 'text-foreground-muted hover:bg-surface2/60'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="grid size-5 shrink-0 place-items-center text-muted-foreground">
                      {item.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p
                          className={cn(
                            'font-medium truncate',
                          isSelected ? 'text-selection-foreground font-semibold' : 'text-foreground'
                          )}
                        >
                          {item.title}
                        </p>
                        {item.badge && (
                          <span className="shrink-0 text-2xs text-muted-foreground">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <p className="mt-0.5 truncate text-2xs text-muted-foreground">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right side: Shortcut, Page Arrow or Category Tag */}
                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    {item.shortcut ? (
                      <div className="flex items-center gap-1">
                        {item.shortcut.map((k, i) => (
                          <Kbd key={i}>{k}</Kbd>
                        ))}
                      </div>
                    ) : isNavPage ? (
                      <ArrowRight className="size-3.5 text-muted-foreground" />
                    ) : isSelected ? (
                      <CornerDownLeft className="size-3.5 text-muted-foreground" />
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* ── Footer ── */}
        <div className="border-t border-border px-4 py-2 text-2xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              Navigate
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd>
              Select
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Tab</Kbd>
              Filter
            </span>
            {pageStack.length > 1 && (
              <span className="flex items-center gap-1">
                <Kbd>⌫</Kbd>
                Back
              </span>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
