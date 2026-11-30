'use client';

import { useState, useEffect, Suspense } from 'react';
import { WorkspaceContent, WorkspaceLoadingSplash } from './[workspaceId]/workspace-client';

function getInitialWorkspaceSlug(): string {
  if (typeof window === 'undefined') return '52hz';
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const search = new URLSearchParams(window.location.search);

  const querySlug = search.get('workspace') || search.get('ws');
  if (querySlug) return querySlug;

  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 1 && !['quickbar', 'api', '_next', 'default'].includes(segments[0])) {
    return segments[0];
  }

  return localStorage.getItem('last_workspace_slug') || '52hz';
}

export default function HomePage() {
  const [slug, setSlug] = useState(() => getInitialWorkspaceSlug());

  useEffect(() => {
    setSlug(getInitialWorkspaceSlug());
  }, []);

  return (
    <Suspense fallback={<WorkspaceLoadingSplash />}>
      <WorkspaceContent workspaceId={slug} />
    </Suspense>
  );
}
