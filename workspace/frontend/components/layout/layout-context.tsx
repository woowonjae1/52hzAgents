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
import {
  clampSidebarWidth,
  readStoredSidebarWidth,
  storeSidebarWidth,
} from '@/lib/panel-store';

export type ViewMode = 'home' | 'threads' | 'settings';

export type SettingsTab = 'general' | 'agents';

function resolveView(mode: string): { view: ViewMode; settingsTab?: SettingsTab } {
  if (mode === 'connect' || mode === 'agents') return { view: 'settings', settingsTab: 'agents' };
  if (mode === 'home' || mode === 'mission') return { view: 'home' };
  if (mode === 'settings') return { view: 'settings' };
  return { view: 'threads' };
}

export type RightPanelTab = 'diff' | 'terminal' | null;

const RESTORABLE_RIGHT_TABS = new Set<string>(['diff', 'terminal']);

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
  settingsTab: SettingsTab;
  setSettingsTab: (tab: SettingsTab) => void;
  openSettings: (tab?: SettingsTab) => void;
  selectedAgentName: string | null;
  setSelectedAgentName: (name: string | null) => void;
  isAgentPanelOpen: boolean;
  mobilePane: MobilePane;
  openMobileDetail: () => void;
  openMobileList: () => void;
  isDetailExpanded: boolean;
  toggleDetailExpanded: () => void;
  activeRightTab: RightPanelTab;
  setActiveRightTab: (tab: RightPanelTab) => void;
  agentConnectOpen: boolean;
  setAgentConnectOpen: (open: boolean) => void;
  openAgentConnect: () => void;
  newThreadOpen: boolean;
  setNewThreadOpen: (v: boolean) => void;
  openNewThread: () => void;
}

const LAYOUT_STORAGE_KEY = 'workspace_layout_v1';

interface PersistedLayout {
  viewMode?: ViewMode;
  settingsTab?: SettingsTab;
  activeRightTab?: RightPanelTab;
  sidebarOpen?: boolean;
  detailExpanded?: boolean;
}

function readLayout(): PersistedLayout {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedLayout) : {};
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
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => readLayout().sidebarOpen ?? true);
  const [sidebarWidth, setSidebarWidthState] = useState(() => readStoredSidebarWidth());
  const setSidebarWidth = useCallback((width: number) => {
    const clamped = clampSidebarWidth(width);
    setSidebarWidthState(clamped);
    storeSidebarWidth(clamped);
  }, []);
  const [isSidebarResizing, setSidebarResizing] = useState(false);

  const [viewMode, setViewModeState] = useState<ViewMode>(
    () => resolveView(readLayout().viewMode ?? 'home').view,
  );
  const [settingsTab, setSettingsTabState] = useState<SettingsTab>(() => {
    const saved = readLayout().settingsTab as string | undefined;
    return saved === 'agents' ? 'agents' : 'general';
  });

  const setSettingsTab = useCallback((tab: SettingsTab) => {
    setSettingsTabState(tab);
    writeLayout({ settingsTab: tab });
  }, []);

  const applyViewMode = useCallback((mode: ViewMode) => {
    const { view, settingsTab: tab } = resolveView(mode);
    if (tab) {
      setSettingsTabState(tab);
      setViewModeState(view);
      writeLayout({ viewMode: view, settingsTab: tab });
      return;
    }
    setViewModeState(view);
    writeLayout({ viewMode: view });
  }, []);

  const [nav, setNav] = useState<{ stack: ViewMode[]; index: number }>(() => ({
    stack: [resolveView(readLayout().viewMode ?? 'home').view],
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

  const openSettings = useCallback((tab: SettingsTab = 'general') => {
    setSettingsTabState(tab);
    setViewModeState('settings');
    writeLayout({ viewMode: 'settings', settingsTab: tab });
  }, []);

  const [selectedAgentName, setSelectedAgentName] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<MobilePane>('list');
  const [isDetailExpanded, setIsDetailExpanded] = useState(() => readLayout().detailExpanded ?? false);

  const [activeRightTab, setActiveRightTabState] = useState<RightPanelTab>(() => {
    const saved = readLayout().activeRightTab as string | null | undefined;
    return saved && RESTORABLE_RIGHT_TABS.has(saved) ? (saved as RightPanelTab) : null;
  });
  const setActiveRightTab = useCallback((tab: RightPanelTab) => {
    setActiveRightTabState(tab);
    writeLayout({ activeRightTab: tab });
  }, []);

  const [agentConnectOpen, setAgentConnectOpen] = useState(false);
  const openAgentConnect = useCallback(() => setAgentConnectOpen(true), []);

  const [newThreadOpen, setNewThreadOpen] = useState(false);
  const openNewThread = useCallback(() => setNewThreadOpen(true), []);

  const isAgentPanelOpen = selectedAgentName !== null;
  const openMobileDetail = useCallback(() => setMobilePane('detail'), []);
  const openMobileList = useCallback(() => setMobilePane('list'), []);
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
    settingsTab,
    setSettingsTab,
    openSettings,
    selectedAgentName,
    setSelectedAgentName,
    isAgentPanelOpen,
    mobilePane,
    openMobileDetail,
    openMobileList,
    isDetailExpanded,
    toggleDetailExpanded,
    activeRightTab,
    setActiveRightTab,
    agentConnectOpen,
    setAgentConnectOpen,
    openAgentConnect,
    newThreadOpen,
    setNewThreadOpen,
    openNewThread,
  }), [
    isMobile, isSidebarOpen, sidebarToggle, setSidebarOpen, sidebarWidth, setSidebarWidth,
    isSidebarResizing, viewMode, setViewMode, canGoBack, canGoForward, goBack, goForward,
    settingsTab, setSettingsTab, openSettings,
    selectedAgentName, isAgentPanelOpen, mobilePane, openMobileDetail,
    openMobileList, isDetailExpanded, toggleDetailExpanded,
    activeRightTab, setActiveRightTab, agentConnectOpen, openAgentConnect, newThreadOpen, openNewThread,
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
