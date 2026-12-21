'use client';

import * as React from 'react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { RealtimeStatus } from '@/components/layout/realtime-status';
import { Sidebar } from '@/components/layout/sidebar';
import { ChatView } from '@/components/chat/chat-view';
import { HomeDashboard } from '@/components/home/home-dashboard';
import { SettingsView } from '@/components/settings/settings-view';
import { AgentProfilePanel } from '@/components/agents/agent-profile-panel';
import { ProjectBoard } from './project-board';
import { DiffStudioPanel } from './diff-studio-panel';
import { TerminalPanel } from './terminal-panel';
import { TurnDiffPanel } from './turn-diff-panel';
import { ReviewProvider } from '@/lib/review-context';
import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { X, FileDiff, Terminal, ListTree } from 'lucide-react';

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
    selectedAgentName,
    projectDetailOpen,
    setProjectDetailOpen,
    setActiveRightTab,
    turnDiff,
    openTurnDiff,
    clearTurnDiff,
  } = useLayout();

  const { currentSessionId, activeProjectDir } = useWorkspace();
  const [activityTarget, setActivityTarget] = React.useState<HTMLDivElement | null>(null);
  const isHome = viewMode === 'home';
  const isSettings = viewMode === 'settings';
  const shouldShowSidebar = !isDetailExpanded && !isSettings;
  const projectView = viewMode === 'threads' && Boolean(activeProjectDir) && !isDetailExpanded;
  const openInspector = isStudioOpen && (!projectView || projectDetailOpen);
  const closeTask = () => {
    setActiveRightTab(null);
    setProjectDetailOpen(false);
    requestAnimationFrame(() => {
      const card = Array.from(document.querySelectorAll<HTMLElement>('[data-board-session]'))
        .find((item) => item.dataset.boardSession === currentSessionId);
      card?.focus();
    });
  };

  return (
    <ReviewProvider workspaceId={currentSessionId}>
      <div
        ref={desktopContainerRef}
        className="app-root-container workbench-root flex h-screen h-dvh w-full bg-surface0 overflow-hidden select-none [&_.container-fluid]:px-5"
      >
        {shouldShowSidebar && <Sidebar />}

        {/* Center & Right Area */}
        <div
          className="flex flex-col flex-grow min-w-0 w-full relative h-full overflow-hidden"
          data-studio-open={openInspector ? 'true' : 'false'}
        >
          <div className="flex grow min-h-0 h-full overflow-hidden relative">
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

            {projectView && activeProjectDir && (
              <div className="min-w-0 flex-1">
                <ProjectBoard key={activeProjectDir} directory={activeProjectDir} />
              </div>
            )}

            <div className={cn(
              'relative flex h-full min-w-0 overflow-hidden',
              projectView
                ? 'absolute inset-y-0 right-0 z-10 w-full max-w-[36rem] shrink-0 border-l border-border bg-background shadow-(--elevation-4) lg:relative lg:w-[45%] lg:min-w-[25rem] lg:shadow-none'
                : 'flex-1',
              projectView && !projectDetailOpen && 'hidden',
            )}>
            <div className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-background"
              inert={projectView && openInspector || undefined}>
              <div className={cn('h-full w-full', (viewMode !== 'threads' || isHome) && 'hidden')}>
                <main className="h-full">
                  <ChatView activityTarget={activityTarget} onCloseTask={projectView ? closeTask : undefined} />
                </main>
              </div>

              {isHome && <HomeDashboard />}
              {viewMode === 'settings' && <SettingsView />}
              {viewMode !== 'threads' && <RealtimeStatus />}
              {isAgentPanelOpen && <AgentProfilePanel key={selectedAgentName} />}
            </div>

            {/* Keep the execution list mounted while reviewing a diff, including its filter and scroll position. */}
            <aside
              aria-label="Studio Panel"
              style={{ "--inspector-width": studioWidth + "px" } as React.CSSProperties}
              hidden={!openInspector}
              className={cn(
                'absolute inset-y-0 right-0 z-20 flex h-full shrink-0 flex-col border-l border-border bg-surface2 shadow-(--elevation-4) select-text w-[min(var(--inspector-width),calc(100%-24px))] lg:relative lg:w-[min(var(--inspector-width),calc(100%-420px))] lg:shadow-none',
                projectView && 'absolute inset-0 z-20 w-full border-l-0 lg:absolute lg:w-full',
                !openInspector && 'hidden',
                isStudioResizing ? 'select-none transition-none' : 'transition-[width] duration-75'
              )}
            >
              {!projectView && <Hint label="Drag to resize · double-click to reset" side="left">
                <div
                  {...studioSeparatorProps}
                  className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-col-resize group z-30 flex items-center justify-center select-none focus-visible:outline-none focus-visible:bg-primary/40"
                >
                  <div className="w-[3px] h-full bg-transparent group-hover:bg-primary/50 group-active:bg-primary transition-colors" />
                </div>
              </Hint>}

              <Tabs
                value={effectiveStudioTab ?? 'activity'}
                activationMode="manual"
                onValueChange={(value) => {
                  if (value === 'activity' || value === 'diff' || value === 'terminal') setActiveRightTab(value);
                }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="@container grid h-11 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 border-b border-border bg-background px-2 select-none">
                  <TabsList aria-label="Session inspector views" className="grid h-8 min-w-0 grid-cols-3 gap-0.5 overflow-hidden rounded-md bg-muted/75 p-0.5">
                    <TabsTrigger value="activity" className="h-full min-w-0 justify-center rounded-sm px-1 after:hidden data-[state=active]:bg-background">
                      <ListTree aria-hidden className="hidden size-3.5 @min-[21rem]:block" /><span className="truncate">Execution</span>
                    </TabsTrigger>
                    <TabsTrigger value="diff" className="h-full min-w-0 justify-center rounded-sm px-1 after:hidden data-[state=active]:bg-background">
                      <FileDiff aria-hidden className="hidden size-3.5 @min-[21rem]:block" /><span className="truncate">Diff</span>
                    </TabsTrigger>
                    <TabsTrigger value="terminal" className="h-full min-w-0 justify-center rounded-sm px-1 after:hidden data-[state=active]:bg-background">
                      <Terminal aria-hidden className="hidden size-3.5 @min-[21rem]:block" /><span className="truncate">Terminal</span>
                    </TabsTrigger>
                  </TabsList>
                  <div className="flex shrink-0 items-center">
                    <Hint label={projectView ? "Back to task (Esc)" : "Close inspector (Esc)"}>
                      <Button type="button" variant="ghost" mode="icon" size="sm" className="size-7" aria-label={projectView ? "Back to task" : "Close inspector"} onClick={handleCloseStudio}>
                        <X className="size-3.5" />
                      </Button>
                    </Hint>
                  </div>
                </div>
                <TabsContent value="activity" forceMount className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden">
                  <div ref={setActivityTarget} className="h-full min-h-0" />
                </TabsContent>
                <TabsContent value="diff" forceMount className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden">
                  {turnDiff ? (
                    <TurnDiffPanel
                      key={turnDiff.turnId}
                      selection={turnDiff}
                      onBack={() => setActiveRightTab('activity')}
                      onWorkingTree={clearTurnDiff}
                      onSelect={openTurnDiff}
                    />
                  ) : effectiveStudioTab === 'diff' ? <DiffStudioPanel key={currentSessionId} /> : null}
                </TabsContent>
                <TabsContent value="terminal" className="flex-1 overflow-hidden"><TerminalPanel /></TabsContent>
              </Tabs>
            </aside>
            </div>
          </div>
        </div>
      </div>
    </ReviewProvider>
  );
}
