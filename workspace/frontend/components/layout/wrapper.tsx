'use client';

import * as React from 'react';
import { MobileHeader } from './mobile-header';
import { useLayout } from './layout-context';
import { ChatView } from '@/components/chat/chat-view';
import { SessionMessagesProvider } from '@/components/chat/session-messages-context';
import { ThreadList } from '@/components/threads/thread-list';
import { AgentProfilePanel } from '@/components/agents/agent-profile-panel';
import { useWorkspace } from '@/lib/workspace-context';
import { SettingsView } from '@/components/settings/settings-view';
import { HomeDashboard } from '@/components/home/home-dashboard';
import { ConnectAgentDialog } from '@/components/connect/connect-agent-dialog';

import { NewThreadDialogHost } from '@/components/threads/new-thread-dialog-host';
import { DropzoneOverlay } from '@/components/files/dropzone-overlay';
import { CommandPalette } from './command-palette';
import { GlobalShortcuts } from './global-shortcuts';
import { useSplitter } from '@/hooks/use-splitter';
import { DesktopIntegration } from './desktop-integration';
import { RealtimeStatus } from './realtime-status';
import { WindowTitle } from './window-title';
import { ErrorLogDialog } from './error-log-dialog';
import { installErrorCapture } from '@/lib/error-log';
import { syncDesktopAttributes } from '@/lib/desktop';

import { SignalMark } from '@/components/brand/signal-mark';
import { WorkbenchLayout } from '@/components/workbench/workbench-layout';

export function WorkspaceLoadingScreen() {
  return (
    <div
      className="flex h-screen h-dvh w-full overflow-hidden bg-surface0"
      role="status"
      aria-busy="true"
      aria-label="Opening workspace"
    >
      <div
        className="hidden md:flex shrink-0 flex-col bg-surface-sidebar dark:bg-[#0c0d12] border-e border-border-chrome"
        style={{ width: 'var(--dock-width, 48px)' }}
      />
      <div
        className="hidden md:flex shrink-0 flex-col bg-surface-sidebar border-e border-border-chrome"
        style={{ width: 'var(--sidebar-width)' }}
      >
        <div className="flex items-center gap-2 px-5 shrink-0" style={{ height: 'var(--header-height)' }}>
          <SignalMark size={16} still className="shrink-0" />
          <span className="text-2xs font-medium tracking-tight text-foreground-extra-muted">52hzAgents</span>
        </div>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div
          className="shrink-0 bg-surface-sidebar border-b border-border-chrome"
          style={{ height: 'var(--header-height)' }}
        />
      </div>
    </div>
  );
}

const MIN_DOCKED_WIDTH = 680;

export function Wrapper() {
  return (
    <SessionMessagesProvider>
      <WrapperInner />
      <ConnectAgentDialog />
    </SessionMessagesProvider>
  );
}

function WrapperInner() {
  React.useEffect(() => {
    installErrorCapture();
    syncDesktopAttributes();
  }, []);

  const {
    isMobile,
    viewMode,
    isAgentPanelOpen,
    isSidebarOpen,
    setSidebarOpen,
    isDetailExpanded,
    mobilePane,
    activeRightTab,
    setActiveRightTab,
  } = useLayout();
  const { loading, workspace } = useWorkspace();

  const isHome = viewMode === 'home';
  const desktopContainerRef = React.useRef<HTMLDivElement>(null);
  const narrowStateRef = React.useRef<boolean | null>(null);

  const {
    width: studioWidth,
    isResizing: isStudioResizing,
    separatorProps: studioSeparatorProps,
  } = useSplitter({
    min: 380,
    max: () => (typeof window !== 'undefined' ? Math.max(400, window.innerWidth - 380) : 900),
    defaultWidth: 480,
    storageKey: 'studio_panel_width',
    edge: 'end',
    label: 'Resize Studio panel',
  });

  const isStudioOpen =
    !isDetailExpanded &&
    !isAgentPanelOpen &&
    activeRightTab !== null &&
    !isHome;

  const effectiveStudioTab = activeRightTab;

  const handleCloseStudio = React.useCallback(() => {
    setActiveRightTab(null);
  }, [setActiveRightTab]);

  const sidebarOpenRef = React.useRef(isSidebarOpen);
  sidebarOpenRef.current = isSidebarOpen;
  React.useEffect(() => {
    if (isMobile) return;
    const el = desktopContainerRef.current;
    if (!el) return;

    const observer = new ResizeObserver(([entry]) => {
      const isNarrow = entry.contentRect.width < MIN_DOCKED_WIDTH;
      if (narrowStateRef.current === isNarrow) return;
      const first = narrowStateRef.current === null;
      narrowStateRef.current = isNarrow;
      if (first && !isNarrow) return;

      const wanted = !isNarrow;
      if (sidebarOpenRef.current === wanted) return;
      setSidebarOpen(wanted);
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, [isMobile, setSidebarOpen]);

  if (loading && !workspace) {
    return <WorkspaceLoadingScreen />;
  }

  if (isMobile) {
    return (
      <div className="flex flex-col h-screen h-dvh w-full bg-surface0 [&_.container-fluid]:px-5">
        <MobileHeader />
        <div className="flex-1 min-h-0 pt-[var(--header-height-mobile)] pb-[env(safe-area-inset-bottom)]">
          {isHome ? (
            <div className="h-full mx-2 my-1.5 bg-card overflow-hidden border border-border dark:border-border rounded-xl shadow-sm">
              <HomeDashboard />
            </div>
          ) : viewMode === 'settings' ? (
            <div className="h-full mx-2 my-1.5 bg-card overflow-hidden border border-border dark:border-border rounded-xl shadow-sm">
              <SettingsView />
            </div>
          ) : mobilePane === 'list' ? (
            <div className="h-full mx-2 my-1.5 bg-card overflow-hidden border border-border dark:border-border rounded-xl shadow-sm flex flex-col">
              {viewMode === 'threads' && <ThreadList />}
            </div>
          ) : (
            <div className="relative h-full bg-card overflow-hidden border border-border dark:border-border rounded-xl shadow-sm">
              {viewMode === 'threads' && (
                <main className="h-full">
                  <ChatView />
                </main>
              )}
              {isAgentPanelOpen && <AgentProfilePanel />}
            </div>
          )}
        </div>
        <GlobalShortcuts />
        <DesktopIntegration />
        <RealtimeStatus />
        <WindowTitle />
        <ErrorLogDialog />
        <NewThreadDialogHost />
      </div>
    );
  }

  return (
    <>
      <WorkbenchLayout
        desktopContainerRef={desktopContainerRef}
        isStudioOpen={isStudioOpen}
        studioWidth={studioWidth}
        isStudioResizing={isStudioResizing}
        effectiveStudioTab={effectiveStudioTab}
        studioSeparatorProps={studioSeparatorProps}
        handleCloseStudio={handleCloseStudio}
      />
      <GlobalShortcuts />
      <DesktopIntegration />
      <RealtimeStatus />
      <WindowTitle />
      <ErrorLogDialog />
      <NewThreadDialogHost />
      <DropzoneOverlay />
      <CommandPalette />
    </>
  );
}
