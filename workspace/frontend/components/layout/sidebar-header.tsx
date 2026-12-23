'use client';

import { headerIconButtonClass } from '@/components/headers/header-chip';
import { workspaceDisplayName } from '@/lib/branding';

import { Hint } from '@/components/ui/hint';
import { PanelLeft, Layers2 } from 'lucide-react';
import { useLayout } from './layout-context';
import { useWorkspace } from '@/lib/workspace-context';

export function SidebarHeader() {
  const { sidebarToggle } = useLayout();
  const { workspace } = useWorkspace();
  const name = workspaceDisplayName(workspace?.name);

  return (
    <div
      className="app-header justify-between gap-2 pe-3"
      style={{
        paddingInlineStart: 'max(0.75rem, var(--traffic-lights-inset, 0px))',
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-selection text-primary"><Layers2 aria-hidden className="size-4" /></span>
        <span title={name} className="truncate text-sm font-semibold tracking-tight">{name}</span>
      </div>
      <Hint label="Collapse sidebar">
        <button type="button" onClick={sidebarToggle} aria-label="Collapse sidebar" data-no-drag
          className={headerIconButtonClass}>
          <PanelLeft className="size-4" />
        </button>
      </Hint>
    </div>
  );
}

