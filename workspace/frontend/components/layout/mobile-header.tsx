'use client';

import { workspaceDisplayName } from '@/lib/branding';

import { Hint } from '@/components/ui/hint';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Menu, MessageSquare, FileText, Globe, Plus, Network, ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { WorkbenchSidebarContent } from '@/components/workbench/workbench-sidebar-content';
import { useLayout, type ViewMode } from './layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { cn } from '@/lib/utils';

export function MobileHeader() {
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const { viewMode, setViewMode, mobilePane, openMobileList, openNewThread } = useLayout();
  const { workspace, currentSessionId } = useWorkspace();

  // Close sheet when selecting a session, switching views, or receiving session-selected
  useEffect(() => {
    setIsSheetOpen(false);
  }, [currentSessionId, viewMode]);

  useEffect(() => {
    if (isSheetOpen) {
      const handler = () => setIsSheetOpen(false);
      window.addEventListener('session-selected', handler);
      document.addEventListener('session-selected', handler);
      return () => {
        window.removeEventListener('session-selected', handler);
        document.removeEventListener('session-selected', handler);
      };
    }
  }, [isSheetOpen]);

  const handleViewSwitch = (mode: ViewMode) => {
    setViewMode(mode);
    openMobileList();
  };

  return (
    <>
      <header className="fixed top-0 start-0 end-0 z-50 flex items-center shrink-0 border-b border-border bg-surface-sidebar h-[var(--header-height-mobile)]">
        <div className="grow flex items-center justify-between gap-2 px-3">
          {/* Left: back button (if in detail) or menu drawer + logo + workspace name */}
          <div className="flex items-center gap-2 min-w-0">
            {mobilePane === 'detail' ? (
              <Button
                variant="ghost"
                mode="icon"
                size="sm"
                className="shrink-0"
                onClick={openMobileList}
                aria-label="Back to threads"
              >
                <ArrowLeft className="size-4" />
              </Button>
            ) : (
              <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" mode="icon" size="sm" className="shrink-0" aria-label="Open menu">
                    <Menu className="size-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent className="p-0 gap-0 w-[280px]" side="left" close={false}>
                  <SheetHeader className="p-0 space-y-0">
                    <SheetTitle className="sr-only">Navigation</SheetTitle>
                  </SheetHeader>
                  <SheetBody className="flex grow p-0">
                    <WorkbenchSidebarContent />
                  </SheetBody>
                </SheetContent>
              </Sheet>
            )}

            <div className="size-8 shrink-0 flex items-center justify-center rounded-lg bg-selection text-primary">
              <Network className="size-4" />
            </div>

            <span className="truncate text-sm font-semibold tracking-tight">
              {workspaceDisplayName(workspace?.name)}
            </span>
          </div>

          {/* Right: new session button */}
          <Hint label="New Session">
            <button
              type="button"
              aria-label="New session"
              onClick={() => void openNewThread()}
              className="size-8 flex items-center justify-center rounded-lg bg-primary text-primary-foreground shrink-0"
            >
              <Plus className="size-4" />
            </button>
          </Hint>
        </div>
      </header>

      {/*
        No bottom tab bar. It held Channels (the thread list -- already the
        default pane and in the menu), Files (now a row in the sidebar menu)
        and Browser (removed), so what was left was one tab.
      */}
    </>
  );
}
