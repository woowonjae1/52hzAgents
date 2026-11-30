'use client';

import * as React from 'react';
import { useLayout } from './layout-context';
import { useWorkspace } from '@/lib/workspace-context';

export function WindowTitle() {
  const { viewMode, settingsTab } = useLayout();
  const { workspace, sessions, currentSessionId } = useWorkspace();

  React.useEffect(() => {
    const app = workspace?.name ? `${workspace.name} · 52hzAgents` : '52hzAgents';

    let subject: string | null = null;
    if (viewMode === 'threads') {
      const s = sessions.find((x) => x.sessionId === currentSessionId);
      subject = s?.title || (currentSessionId ? `#${currentSessionId.replace(/^channel\//, '')}` : 'Home');
    } else if (viewMode === 'settings') {
      subject = settingsTab === 'agents' ? 'Agents' : 'Settings';
    } else {
      subject = 'Agents';
    }

    document.title = `${subject} — ${app}`;
  }, [viewMode, settingsTab, workspace?.name, sessions, currentSessionId]);

  return null;
}
