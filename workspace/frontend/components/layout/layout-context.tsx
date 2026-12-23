'use client';

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import { TooltipProvider } from '@/components/ui/tooltip';
import { RowContextMenu } from '@/components/layout/row-context-menu';
import { useWorkspace } from '@/lib/workspace-context';
import { toast } from '@/lib/toast';
import type { TurnFileChange, WorkspaceSession } from '@/lib/types';
import { loadThreadProfile, saveThreadProfile } from '@/lib/agent-profiles';
import {
  clampSidebarWidth,
  readStoredSidebarWidth,
  storeSidebarWidth,
} from '@/lib/panel-store';

export type ViewMode = 'home' | 'threads' | 'settings';

interface NewThreadOptions {
  workingDir?: string | null;
  agentName?: string;
  resumeFrom?: WorkspaceSession;
}

export type RightPanelTab = 'activity' | 'diff' | 'terminal' | null;

export interface TurnDiffSelection {
  sessionId: string;
  turnId: string;
  agentName: string;
  files: TurnFileChange[];
  path: string;
  sourceMessageId?: string;
  stepMessageId?: string;
}

const RESTORABLE_RIGHT_TABS = new Set<string>(['activity', 'diff', 'terminal']);

export type MobilePane = 'list' | 'detail';

interface LayoutState {
  isMobile: boolean;
  isSidebarOpen: boolean;
  sidebarToggle: () => void;
  setSidebarOpen: (open: boolean) => void;
  sidebarWidth: number;
  setSidebarWidth: (width: number) => void;
  isSidebarResizing: boolean;
  setSidebarResizing: (v: boolean) => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
  openSettings: () => void;
  selectedAgentName: string | null;
  setSelectedAgentName: (name: string | null) => void;
  isAgentPanelOpen: boolean;
  mobilePane: MobilePane;
  openMobileDetail: () => void;
  openMobileList: () => void;
  projectDetailOpen: boolean;
  setProjectDetailOpen: (open: boolean) => void;
  isDetailExpanded: boolean;
  toggleDetailExpanded: () => void;
  activeRightTab: RightPanelTab;
  setActiveRightTab: (tab: RightPanelTab) => void;
  turnDiff: TurnDiffSelection | null;
  lastReviewedDiff: TurnDiffSelection | null;
  openTurnDiff: (selection: TurnDiffSelection) => void;
  clearTurnDiff: () => void;
  transcriptReveal: { sessionId: string; messageId: string } | null;
  revealTranscript: (sessionId: string, messageId: string) => void;
  agentConnectOpen: boolean;
  setAgentConnectOpen: (open: boolean) => void;
  openAgentConnect: () => void;
  openNewThread: (options?: NewThreadOptions) => Promise<void>;
}

const LAYOUT_STORAGE_KEY = 'workspace_layout_v1';

interface PersistedLayout {
  viewMode?: ViewMode;
  activeRightTab?: RightPanelTab;
  sidebarOpen?: boolean;
  detailExpanded?: boolean;
}

function readLayout(): PersistedLayout {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return {};
    const { viewMode, settingsTab, ...layout } = JSON.parse(raw) as
      Omit<PersistedLayout, 'viewMode'> & { viewMode?: string; settingsTab?: string };
    if (viewMode === 'settings' && settingsTab !== 'agents') {
      return { ...layout, viewMode: 'settings' };
    }
    if (viewMode && ['home', 'mission', 'connect', 'agents', 'settings'].includes(viewMode)) {
      return { ...layout, viewMode: 'home' };
    }
    return { ...layout, viewMode: 'threads' };
  } catch {
    return {};
  }
}

function writeLayout(patch: PersistedLayout) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      LAYOUT_STORAGE_KEY,
      JSON.stringify({ ...readLayout(), ...patch }),
    );
  } catch {
    /* ignore storage failures */
  }
}

const LayoutContext = createContext<LayoutState | undefined>(undefined);

export function LayoutProvider({ children }: { children: ReactNode }) {
  const isMobile = useIsMobile();
  const { createSession, sessions, currentSessionId, draftSession, activeProjectDir, workspaceId } = useWorkspace();
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => readLayout().sidebarOpen ?? true);
  const [sidebarWidth, setSidebarWidthState] = useState(() => readStoredSidebarWidth());
  const setSidebarWidth = useCallback((width: number) => {
    const clamped = clampSidebarWidth(width);
    setSidebarWidthState(clamped);
    storeSidebarWidth(clamped);
  }, []);
  const [isSidebarResizing, setSidebarResizing] = useState(false);

  const [viewMode, setViewModeState] = useState<ViewMode>(
    () => readLayout().viewMode ?? 'threads',
  );

  const applyViewMode = useCallback((view: ViewMode) => {
    setViewModeState(view);
    writeLayout({ viewMode: view });
  }, []);

  const [nav, setNav] = useState<{ stack: ViewMode[]; index: number }>(() => ({
    stack: [viewMode],
    index: 0,
  }));

  const setViewMode = useCallback((mode: ViewMode) => {
    applyViewMode(mode);
    setNav((prev) => {
      if (prev.stack[prev.index] === mode) return prev;
      const stack = [...prev.stack.slice(0, prev.index + 1), mode].slice(-50);
      return { stack, index: stack.length - 1 };
    });
  }, [applyViewMode]);

  const canGoBack = nav.index > 0;
  const canGoForward = nav.index < nav.stack.length - 1;

  const goBack = useCallback(() => {
    if (nav.index <= 0) return;
    applyViewMode(nav.stack[nav.index - 1]);
    setNav((prev) => ({ ...prev, index: Math.max(0, prev.index - 1) }));
  }, [nav, applyViewMode]);

  const goForward = useCallback(() => {
    if (nav.index >= nav.stack.length - 1) return;
    applyViewMode(nav.stack[nav.index + 1]);
    setNav((prev) => ({ ...prev, index: Math.min(nav.stack.length - 1, prev.index + 1) }));
  }, [nav, applyViewMode]);

  const openSettings = useCallback(() => setViewMode('settings'), [setViewMode]);

  const [selectedAgentName, setSelectedAgentName] = useState<string | null>(null);
  const [projectDetailOpen, setProjectDetailOpen] = useState(true);
  const [mobilePane, setMobilePane] = useState<MobilePane>('list');
  const [isDetailExpanded, setIsDetailExpanded] = useState(() => readLayout().detailExpanded ?? false);

  const [activeRightTab, setActiveRightTabState] = useState<RightPanelTab>(() => {
    const saved = readLayout().activeRightTab as string | null | undefined;
    return saved && RESTORABLE_RIGHT_TABS.has(saved) ? (saved as RightPanelTab) : null;
  });
  useEffect(() => {
    if (!activeProjectDir && readLayout().activeRightTab === undefined && window.matchMedia('(min-width: 1024px)').matches) {
      setActiveRightTabState('activity');
    }
  }, [activeProjectDir]);
  const setActiveRightTab = useCallback((tab: RightPanelTab) => {
    setActiveRightTabState(tab);
    writeLayout({ activeRightTab: tab });
  }, []);
  const [diffSelection, setDiffSelection] = useState<(TurnDiffSelection & { workspaceId: string | null }) | null>(null);
  const lastReviewedDiff = diffSelection?.workspaceId === workspaceId ? diffSelection : null;
  const turnDiff = lastReviewedDiff?.sessionId === currentSessionId ? lastReviewedDiff : null;
  const openTurnDiff = useCallback((selection: TurnDiffSelection) => {
    setProjectDetailOpen(true);
    setDiffSelection({ ...selection, workspaceId });
    setSelectedAgentName(null);
    if (isDetailExpanded) {
      setIsDetailExpanded(false);
      writeLayout({ detailExpanded: false });
    }
    setActiveRightTab('diff');
  }, [isDetailExpanded, setActiveRightTab, workspaceId]);
  const clearTurnDiff = useCallback(() => setDiffSelection(null), []);
  const [transcriptReveal, setTranscriptReveal] = useState<LayoutState['transcriptReveal']>(null);
  const revealTranscript = useCallback((sessionId: string, messageId: string) => {
    setTranscriptReveal({ sessionId, messageId });
  }, []);

  const [agentConnectOpen, setAgentConnectOpen] = useState(false);
  const openAgentConnect = useCallback(() => setAgentConnectOpen(true), []);

  const isAgentPanelOpen = selectedAgentName !== null;
  const openMobileDetail = useCallback(() => setMobilePane('detail'), []);
  const openMobileList = useCallback(() => setMobilePane('list'), []);

  const openNewThread = useCallback(async (options?: NewThreadOptions) => {
    const source = options?.resumeFrom;
    const agentName = options?.agentName;
    const current = draftSession?.sessionId === currentSessionId
      ? draftSession
      : sessions.find((session) => session.sessionId === currentSessionId);
    const workingDir = options?.workingDir !== undefined
      ? options.workingDir
      : source ? source.workingDir : activeProjectDir ?? current?.workingDir;

    try {
      const draft = await createSession({
        workingDir: workingDir ?? undefined,
        participants: agentName ? [agentName] : source?.participants,
        master: agentName ?? source?.master ?? undefined,
        orchestrationMode: source?.orchestrationMode,
        resumeFrom: source?.sessionId,
      });
      const profile = source ? loadThreadProfile(source.sessionId) : null;
      if (profile) saveThreadProfile(draft.sessionId, profile);
      setSelectedAgentName(null);
      setProjectDetailOpen(true);
      setViewMode('threads');
      if (isMobile) openMobileDetail();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create a session');
    }
  }, [activeProjectDir, createSession, currentSessionId, draftSession, isMobile, openMobileDetail, sessions, setViewMode]);
  const toggleDetailExpanded = useCallback(() => setIsDetailExpanded((v) => {
    writeLayout({ detailExpanded: !v });
    return !v;
  }), []);

  const cssVariables = useMemo(() => ({
    '--sidebar-width': `${sidebarWidth}px`,
    '--sidebar-width-collapsed': '52px',
    '--header-height-mobile': '60px',
  } as React.CSSProperties), [sidebarWidth]);

  const sidebarToggle = useCallback(() => setIsSidebarOpen((open) => {
    writeLayout({ sidebarOpen: !open });
    return !open;
  }), []);

  const setSidebarOpen = useCallback((next: boolean) => setIsSidebarOpen((open) => {
    if (open === next) return open;
    writeLayout({ sidebarOpen: next });
    return next;
  }), []);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;

    Object.entries(cssVariables).forEach(([prop, val]) => {
      html.style.setProperty(prop, val as string);
    });

    body.setAttribute('data-sidebar-open', isSidebarOpen.toString());

    return () => {
      Object.keys(cssVariables).forEach((prop) => {
        html.style.removeProperty(prop);
      });
      body.removeAttribute('data-sidebar-open');
    };
  }, [cssVariables, isSidebarOpen]);

  const value = useMemo<LayoutState>(() => ({
    isMobile,
    isSidebarOpen,
    sidebarToggle,
    setSidebarOpen,
    sidebarWidth,
    setSidebarWidth,
    isSidebarResizing,
    setSidebarResizing,
    viewMode,
    setViewMode,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    openSettings,
    selectedAgentName,
    setSelectedAgentName,
    isAgentPanelOpen,
    mobilePane,
    openMobileDetail,
    openMobileList,
    projectDetailOpen,
    setProjectDetailOpen,
    isDetailExpanded,
    toggleDetailExpanded,
    activeRightTab,
    setActiveRightTab,
    turnDiff,
    lastReviewedDiff,
    openTurnDiff,
    clearTurnDiff,
    transcriptReveal,
    revealTranscript,
    agentConnectOpen,
    setAgentConnectOpen,
    openAgentConnect,
    openNewThread,
  }), [
    isMobile, isSidebarOpen, sidebarToggle, setSidebarOpen, sidebarWidth, setSidebarWidth,
    isSidebarResizing, viewMode, setViewMode, canGoBack, canGoForward, goBack, goForward,
    openSettings,
    selectedAgentName, isAgentPanelOpen, mobilePane, openMobileDetail,
    openMobileList, projectDetailOpen, isDetailExpanded, toggleDetailExpanded,
    activeRightTab, setActiveRightTab, turnDiff, lastReviewedDiff, openTurnDiff, clearTurnDiff, transcriptReveal, revealTranscript,
    agentConnectOpen, openAgentConnect, openNewThread,
  ]);

  return (
    <LayoutContext.Provider value={value}>
      <div data-slot="layout-wrapper" className="flex grow">
        <TooltipProvider delayDuration={0}>
          <RowContextMenu />
          {children}
        </TooltipProvider>
      </div>
    </LayoutContext.Provider>
  );
}

export const useLayout = () => {
  const context = useContext(LayoutContext);
  if (!context) {
    throw new Error('useLayout must be used within a LayoutProvider');
  }
  return context;
};
