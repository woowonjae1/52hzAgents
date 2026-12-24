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
import { useIsDesktop } from '@/lib/desktop';
import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { ArrowLeft, X, FileDiff, Terminal, ListTree, PanelRight } from 'lucide-react';

const inspectorTabs = [
  { value: 'activity', label: 'Execution', Icon: ListTree },
  { value: 'diff', label: 'Diff', Icon: FileDiff },
  { value: 'terminal', label: 'Terminal', Icon: Terminal },
] as const;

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
  const isDesktop = useIsDesktop();
  const [activityTarget, setActivityTarget] = React.useState<HTMLDivElement | null>(null);
  const isHome = viewMode === 'home';
  const isSettings = viewMode === 'settings';
  const shouldShowSidebar = !isDetailExpanded && !isSettings;
  const projectView = viewMode === 'threads' && Boolean(activeProjectDir) && !isDetailExpanded;
  const openInspector = isStudioOpen && (!projectView || projectDetailOpen);
  const taskPane = React.useRef<HTMLDivElement>(null);
  const inspector = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    if (projectView && openInspector && taskPane.current && getComputedStyle(taskPane.current).visibility === 'hidden') {
      inspector.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    }
  }, [projectView, openInspector]);

  const closeInspector = () => {
    handleCloseStudio();
    requestAnimationFrame(() => {
      taskPane.current?.querySelector<HTMLButtonElement>('[data-inspector-toggle]')?.focus();
    });
  };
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
        className="app-root-container workbench-root flex h-screen h-dvh w-full bg-surface-workspace overflow-hidden select-none [&_.container-fluid]:px-5"
      >
        {shouldShowSidebar && <Sidebar />}

        {/* Center & Right Area */}
        <div
          className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
          data-studio-open={openInspector ? 'true' : 'false'}
        >
          <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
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

            <div className="workbench-canvas relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
            {projectView && activeProjectDir && (
              <div className="min-w-0 flex-1">
                <ProjectBoard key={activeProjectDir} directory={activeProjectDir} />
              </div>
            )}

            <div className={cn(
              'relative flex h-full min-w-0 overflow-hidden',
              projectView
                ? 'absolute inset-y-0 right-0 z-10 w-full max-w-[36rem] shrink-0 border-l border-border bg-background shadow-(--elevation-4) lg:relative lg:w-[54%] lg:min-w-[25rem] lg:shadow-none'
                : 'flex-1',
              projectView && openInspector && 'min-[1440px]:w-[min(calc(100%-17rem),68rem)] min-[1440px]:max-w-none',
              projectView && !projectDetailOpen && 'hidden',
            )}>
            <div ref={taskPane} className={cn(
              'relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-background',
              projectView && openInspector && 'invisible min-[1440px]:visible',
            )}>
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
              ref={inspector}
              aria-label="Studio Panel"
              style={{ "--inspector-width": studioWidth + "px" } as React.CSSProperties}
              hidden={!openInspector}
              className={cn(
                'absolute inset-y-0 right-0 z-20 flex h-full shrink-0 flex-col border-l border-border bg-card shadow-(--elevation-4) select-text w-[min(var(--inspector-width),calc(100%-24px))] lg:relative lg:w-[min(var(--inspector-width),calc(100%-420px))] lg:shadow-none',
                projectView && 'absolute inset-0 w-full border-l-0 lg:absolute lg:w-full min-[1440px]:relative min-[1440px]:w-[clamp(20rem,var(--inspector-width),45%)] min-[1440px]:border-l',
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
                <header className="@container shrink-0 border-b border-border bg-card select-none">
                  <div className="app-header inspector-titlebar relative">
                    <div className="flex min-w-0 items-center gap-2">
                      <PanelRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      <h2 className="truncate text-sm font-semibold">Inspector</h2>
                    </div>
                    <Hint label="Close inspector">
                      <Button type="button" variant="ghost" mode="icon" size="sm"
                        className="absolute top-1/2 size-8 -translate-y-1/2"
                        style={{ insetInlineEnd: isDesktop ? 'calc(var(--window-controls-inset, 138px) + 0.25rem)' : '0.25rem' }}
                        aria-label="Close inspector" onClick={closeInspector}>
                        {projectView ? (
                          <><ArrowLeft aria-hidden className="size-4 min-[1440px]:hidden" /><X aria-hidden className="hidden size-4 min-[1440px]:block" /></>
                        ) : <X aria-hidden className="size-4" />}
                      </Button>
                    </Hint>
                  </div>
                  <TabsList aria-label="Session inspector views" className="grid h-9 grid-cols-3 gap-0 px-2 @min-[17rem]:px-3">
                    {inspectorTabs.map(({ value, label, Icon }) => (
                      <TabsTrigger key={value} value={value} aria-label={label} title={label}
                        className="h-full min-w-0 justify-center gap-1.5 rounded-t-md px-1 after:inset-x-1.5 after:h-0.5 data-[state=active]:text-primary data-[state=active]:after:bg-primary">
                        <Icon aria-hidden className="size-3.5 shrink-0" />
                        <span className="sr-only @min-[16rem]:not-sr-only">{label}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </header>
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
      </div>
    </ReviewProvider>
  );
}
