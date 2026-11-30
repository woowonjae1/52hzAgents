'use client';

import * as React from 'react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { Sidebar } from '@/components/layout/sidebar';
import { ChatView } from '@/components/chat/chat-view';
import { HomeDashboard } from '@/components/home/home-dashboard';
import { SettingsView } from '@/components/settings/settings-view';
import { AgentProfilePanel } from '@/components/agents/agent-profile-panel';
import { DiffStudioPanel } from './diff-studio-panel';
import { TerminalPanel } from './terminal-panel';
import { ReviewProvider } from '@/lib/review-context';
import { DesktopAppBar } from '@/components/layout/desktop-app-bar';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import { X, FileDiff, Terminal } from 'lucide-react';

interface WorkbenchLayoutProps {
  desktopContainerRef: React.RefObject<HTMLDivElement | null>;
  isStudioOpen: boolean;
  studioWidth: number;
  isStudioResizing: boolean;
  effectiveStudioTab: string | null;
  studioSeparatorProps: Record<string, unknown>;
  handleCloseStudio: () => void;
}

export function WorkbenchLayout({
  desktopContainerRef,
  isStudioOpen,
  studioWidth,
  isStudioResizing,
  effectiveStudioTab,
  studioSeparatorProps,
  handleCloseStudio,
}: WorkbenchLayoutProps) {
  const {
    viewMode,
    isSidebarOpen,
    isSidebarResizing,
    isDetailExpanded,
    isAgentPanelOpen,
    setActiveRightTab,
  } = useLayout();

  const { currentSessionId } = useWorkspace();
  const isHome = viewMode === 'home';
  const isSettings = viewMode === 'settings';
  const shouldShowSidebar = !isDetailExpanded && !isSettings;

  return (
    <ReviewProvider workspaceId={currentSessionId}>
      <div
        ref={desktopContainerRef}
        className="app-root-container workbench-root flex h-screen h-dvh w-full bg-surface0 overflow-hidden select-none [&_.container-fluid]:px-5"
      >
        {/* Far-Left Project & System Dock */}
        <DesktopAppBar />

        {/* Left Pane: Collapsible Sidebar */}
        {shouldShowSidebar && <Sidebar />}

        {/* Center & Right Area */}
        <div
          className="flex flex-col flex-grow min-w-0 w-full relative h-full overflow-hidden"
          data-studio-open={isStudioOpen ? 'true' : 'false'}
        >
          <div className="flex grow min-h-0 h-full overflow-hidden relative">
            <div
              className="hidden md:block shrink-0"
              style={{ width: 'var(--dock-width, 48px)' }}
              aria-hidden="true"
            />

            {shouldShowSidebar && (
              <div
                data-sidebar-sized
                className={cn(
                  'shrink-0',
                  !isSidebarResizing && 'transition-[width] duration-[var(--shell-duration)] ease-[var(--shell-ease)]'
                )}
                style={{ width: isSidebarOpen ? 'var(--sidebar-width)' : '0px' }}
              />
            )}

            {/* Center Stage */}
            <div className="relative flex-grow flex-1 min-w-0 bg-surface0 overflow-hidden flex flex-col h-full">
              <div className={cn('h-full w-full', (viewMode !== 'threads' || isHome) && 'hidden')}>
                <main className="h-full">
                  <ChatView />
                </main>
              </div>

              {isHome && <HomeDashboard />}
              {viewMode === 'settings' && <SettingsView />}
              {isAgentPanelOpen && <AgentProfilePanel />}
            </div>

            {/* Right Pane: Studio Inspector (Diff & Terminal) */}
            {isStudioOpen && (
              <aside
                aria-label="Studio Panel"
                style={{ width: `${studioWidth}px` }}
                className={cn(
                  'shrink-0 h-full border-l border-border-chrome bg-surface1 flex flex-col z-20 relative select-text',
                  isStudioResizing ? 'select-none transition-none' : 'transition-[width] duration-75'
                )}
              >
                <Hint label="Drag to resize · double-click to reset" side="left">
                  <div
                    {...studioSeparatorProps}
                    className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-col-resize group z-30 flex items-center justify-center select-none focus-visible:outline-none focus-visible:bg-primary/40"
                  >
                    <div className="w-[3px] h-full bg-transparent group-hover:bg-primary/50 group-active:bg-primary transition-colors" />
                  </div>
                </Hint>

                {/* Studio Header Bar: Diff & Terminal only */}
                <div className="app-header justify-between px-3 shrink-0 flex-nowrap select-none">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
                    <button
                      type="button"
                      onClick={() => setActiveRightTab('diff')}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-2xs font-medium transition-colors shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer active:scale-95',
                        effectiveStudioTab === 'diff'
                          ? 'bg-surface3 text-foreground font-semibold border border-border'
                          : 'text-foreground-muted hover:text-foreground hover:bg-surface2'
                      )}
                    >
                      <FileDiff className="size-3.5" />
                      <span>Diff</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveRightTab('terminal')}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-2xs font-medium transition-colors shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer active:scale-95',
                        effectiveStudioTab === 'terminal'
                          ? 'bg-surface3 text-foreground font-semibold border border-border'
                          : 'text-foreground-muted hover:text-foreground hover:bg-surface2'
                      )}
                    >
                      <Terminal className="size-3.5" />
                      <span>Terminal</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Hint label="Close Studio (Esc)">
                      <button
                        type="button"
                        aria-label="Close Studio"
                        onClick={handleCloseStudio}
                        className="size-7 rounded-lg hover:bg-surface2 text-foreground-muted hover:text-foreground flex items-center justify-center transition-colors shrink-0 cursor-pointer active:scale-95"
                      >
                        <X className="size-3.5" />
                      </button>
                    </Hint>
                    <span className="desktop-only h-4 w-px bg-border/60 shrink-0 ms-1 me-0.5" aria-hidden />
                  </div>
                </div>

                {/* Studio Content Pane */}
                <div className="flex-1 min-h-0 overflow-hidden relative flex flex-col">
                  {effectiveStudioTab === 'diff' && <DiffStudioPanel />}
                  {effectiveStudioTab === 'terminal' && <TerminalPanel />}
                </div>
              </aside>
            )}
          </div>
        </div>
      </div>
    </ReviewProvider>
  );
}
