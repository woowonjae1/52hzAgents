'use client';

import { PRODUCT_NAME, workspaceDisplayName } from '@/lib/branding';

import * as React from 'react';
import { useLayout } from './layout-context';
import { useWorkspace } from '@/lib/workspace-context';

export function WindowTitle() {
  const { viewMode } = useLayout();
  const { workspace, sessions, currentSessionId } = useWorkspace();

  React.useEffect(() => {
    const name = workspaceDisplayName(workspace?.name);
    const app = name === PRODUCT_NAME ? PRODUCT_NAME : `${name} · ${PRODUCT_NAME}`;

    let subject: string | null = null;
    if (viewMode === 'threads') {
      const s = sessions.find((x) => x.sessionId === currentSessionId);
      subject = s?.title || (currentSessionId ? `#${currentSessionId.replace(/^channel\//, '')}` : 'Home');
    } else if (viewMode === 'settings') {
      subject = 'Settings';
    } else {
      subject = 'Agents';
    }

    document.title = `${subject} — ${app}`;
  }, [viewMode, workspace?.name, sessions, currentSessionId]);

  return null;
}
