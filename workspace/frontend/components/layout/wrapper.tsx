'use client';

import { PRODUCT_NAME } from '@/lib/branding';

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
import { PendingApprovalsProvider } from '@/components/chat/pending-approvals';

export function WorkspaceLoadingScreen() {
  return (
    <div
      className="flex h-screen h-dvh w-full overflow-hidden bg-surface0"
      role="status"
      aria-busy="true"
      aria-label="Opening workspace"
    >
      <div
        className="hidden md:flex shrink-0 flex-col bg-surface-sidebar border-e border-border-chrome"
        style={{ width: 'var(--sidebar-width)' }}
      >
        <div className="flex items-center gap-2 px-5 shrink-0" style={{ height: 'var(--header-height)' }}>
          <SignalMark size={16} still className="shrink-0" />
          <span className="text-2xs font-medium tracking-tight text-foreground-extra-muted">{PRODUCT_NAME}</span>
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
      <PendingApprovalsProvider>
        <WrapperInner />
        <ConnectAgentDialog />
      </PendingApprovalsProvider>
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
    selectedAgentName,
    isSidebarOpen,
    sidebarWidth,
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
    min: 320,
    max: () => {
      if (typeof window === 'undefined') return 640;
      const available = window.innerWidth - (isSidebarOpen ? sidebarWidth : 0);
      return Math.max(320, Math.min(720, window.innerWidth >= 1024 ? available - 420 : available - 24));
    },
    defaultWidth: 400,
    storageKey: 'studio_panel_width',
    edge: 'end',
    label: 'Resize session inspector',
  });

  const isStudioOpen =
    !isDetailExpanded &&
    !isAgentPanelOpen &&
    activeRightTab !== null &&
    viewMode === 'threads';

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
      <div className="flex h-dvh w-full flex-col bg-surface-workspace [&_.container-fluid]:px-5">
        <MobileHeader />
        <div className="flex min-h-0 flex-1 flex-col px-1.5 pt-[calc(var(--header-height-mobile)+0.375rem)] pb-[max(0.375rem,env(safe-area-inset-bottom))]">
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-background">
            {isHome ? <HomeDashboard />
              : viewMode === 'settings' ? <SettingsView />
              : viewMode === 'threads' && (mobilePane === 'list' ? <ThreadList /> : (
                <main className="h-full">
                  <ChatView />
                </main>
              ))}
          </div>
        </div>
        {isAgentPanelOpen && <AgentProfilePanel key={selectedAgentName} />}
        <GlobalShortcuts />
        <DesktopIntegration />
        {mobilePane === 'list' || viewMode !== 'threads' ? <RealtimeStatus /> : null}
        <WindowTitle />
        <ErrorLogDialog />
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
      <WindowTitle />
      <ErrorLogDialog />
      <DropzoneOverlay />
      <CommandPalette />
    </>
  );
}
