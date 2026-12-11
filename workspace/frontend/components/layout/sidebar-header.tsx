'use client';

import { PRODUCT_NAME, workspaceDisplayName } from '@/lib/branding';

import { Hint } from '@/components/ui/hint';
import { PanelLeft } from 'lucide-react';
import { useLayout } from './layout-context';
import { SignalMark } from '@/components/brand/signal-mark';
import { useWorkspace } from '@/lib/workspace-context';

export function SidebarHeader() {
  const { sidebarToggle } = useLayout();
  const { workspace } = useWorkspace();
  const name = workspaceDisplayName(workspace?.name);

  return (
    <div
      className="app-header justify-between px-4"
      style={{
        paddingInlineStart: 'max(0.875rem, var(--traffic-lights-inset, 0px))',
      }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Hint label="Collapse sidebar">
          <button
            onClick={sidebarToggle}
            aria-label="Collapse sidebar"
            data-no-drag
            className="size-7 -ml-1 shrink-0 rounded-lg hover:bg-surface2 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
          >
            <PanelLeft className="size-4" />
          </button>
        </Hint>
        <SignalMark size={22} className="shrink-0" title={PRODUCT_NAME} />
        <div className="flex items-center gap-1.5 min-w-0">
          <Hint label={name}>
            <span className="text-sm font-bold tracking-tight text-foreground font-sans truncate">
              {name}
            </span>
          </Hint>
          <Hint label="Workspace connected">
            <span className="size-2 rounded-full bg-status-success shrink-0" />
          </Hint>
        </div>
      </div>

    </div>
  );
}

