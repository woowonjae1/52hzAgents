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
import { TurnDiffPanel } from './turn-diff-panel';
import { ReviewProvider } from '@/lib/review-context';
import { DesktopAppBar } from '@/components/layout/desktop-app-bar';
import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
    selectedAgentName,
    setActiveRightTab,
    turnDiff,
    openTurnDiff,
    clearTurnDiff,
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
              {isAgentPanelOpen && <AgentProfilePanel key={selectedAgentName} />}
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

                <Tabs
                  value={effectiveStudioTab ?? 'diff'}
                  activationMode="manual"
                  onValueChange={(value) => setActiveRightTab(value === 'terminal' ? 'terminal' : 'diff')}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <div className="app-header shrink-0 flex-nowrap justify-between px-2.5 select-none">
                    <TabsList aria-label="Studio views" className="h-full items-end">
                      <TabsTrigger value="diff"><FileDiff className="size-3.5" />Diff</TabsTrigger>
                      <TabsTrigger value="terminal"><Terminal className="size-3.5" />Terminal</TabsTrigger>
                    </TabsList>
                    <div className="flex shrink-0 items-center gap-1">
                      <Hint label="Close Studio (Esc)">
                        <Button type="button" variant="ghost" mode="icon" size="sm" className="size-7" aria-label="Close Studio" onClick={handleCloseStudio}>
                          <X className="size-3.5" />
                        </Button>
                      </Hint>
                      <span className="desktop-only ms-1 me-0.5 h-4 w-px shrink-0 bg-border" aria-hidden />
                    </div>
                  </div>
                  <TabsContent value="diff" className="flex-1 overflow-hidden">
                    {turnDiff ? (
                      <TurnDiffPanel
                        key={turnDiff.turnId}
                        selection={turnDiff}
                        onBack={clearTurnDiff}
                        onSelect={openTurnDiff}
                      />
                    ) : <DiffStudioPanel key={currentSessionId} />}
                  </TabsContent>
                  <TabsContent value="terminal" className="flex-1 overflow-hidden"><TerminalPanel /></TabsContent>
                </Tabs>
              </aside>
            )}
          </div>
        </div>
      </div>
    </ReviewProvider>
  );
}
