import { test, expect } from '@playwright/test';

test('Agent Team navigation and project selection reuse active sessions', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('last_session_for_C:/projects/demo', 'archived-session');
  });
  await page.route('**/v1/workspaces/*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'default',
        name: 'OpenAgents Workspace',
        owner_id: 'user1',
      }),
    });
  });

  await page.route('**/v1/discover*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        workspace_id: 'default',
        agents: [
          { agent_name: 'claude-architect', agent_type: 'claude', role: 'Architect', status: 'online' },
          { agent_name: 'deepseek-coder', agent_type: 'deepseek', role: 'Coder', status: 'online' },
          { agent_name: 'review-station', agent_type: 'opencode', role: 'Reviewer', status: 'offline' },
        ],
        channels: [
          {
            id: 'session-1',
            channel: 'session-1',
            title: 'Architecture Planning',
            working_dir: 'C:/projects/demo',
            topic: 'System Architecture',
            participants: ['claude-architect', 'deepseek-coder'],
            orchestration_mode: 'dynamic',
            status: 'active',
          },
          { id: 'keyword-only', channel: 'keyword-only', title: 'Discuss approval wording', status: 'active' },
          { id: 'resolved-task', channel: 'resolved-task', title: 'Already approved', status: 'active' },
          { id: 'expired-task', channel: 'expired-task', title: 'Expired approval', status: 'active' },
          {
            id: 'archived-session',
            title: 'Archived Planning',
            working_dir: 'C:/projects/demo',
            status: 'archived',
            participants: [],
          },
        ],
      }),
    });
  });

  const now = Date.now();
  const message = (id: string, channel: string, timestamp: number, metadata: Record<string, unknown> = {}, sender = 'claude-architect') => ({
    event_id: id,
    target: 'channel/' + channel,
    source: sender,
    type: 'workspace.message',
    timestamp,
    payload: { sender_type: sender.startsWith('human:') ? 'human' : 'agent', sender_name: sender, message_type: 'chat', content: 'Discussion about approval and permission' },
    metadata,
  });
  const request = (approval_id: string) => ({ tool_approval_request: { approval_id, tool: 'bash', args: { command: 'npm test' } } });
  const planning = message('planning-approval', 'session-1', now - 5000, request('test-permission'));
  const approvalResponse = message('resolved-response', 'resolved-task', now - 1000,
    { tool_approval_response: { approval_id: 'resolved', granted: true } }, 'human:user');
  const recent = [
    approvalResponse,
    message('keyword', 'keyword-only', now - 2000),
    message('resolved-request', 'resolved-task', now - 3000, request('resolved')),
  ];
  let planningResponse: ReturnType<typeof message> | undefined;

  await page.route('**/v1/events*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const channel = query.get('channel');
    if (route.request().method() === 'POST') {
      const metadata = route.request().postDataJSON().metadata;
      planningResponse = message('planning-response', 'session-1', now + 1000, metadata, 'human:user');
      return route.fulfill({ json: { event_id: planningResponse.event_id, status: 'confirmed' } });
    }
    const planningEvents = planningResponse ? [planningResponse, planning] : [planning];
    if (channel) return route.fulfill({ json: { events: channel === 'session-1' ? planningEvents : [] } });
    // The real request sits on the second page. The text-only and resolved events sit on the first.
    if (query.get('before') === 'resolved-request') {
      return route.fulfill({ json: { events: [planning, message('expired', 'expired-task', now - 11 * 60_000, request('expired'))] } });
    }
    return route.fulfill({ json: { events: planningResponse ? [planningResponse, ...recent] : recent, has_more: true } });
  });

  await page.route('**/v1/conversations*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ conversations: [] }),
    });
  });

  await page.goto('/default/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);

  // 1. Verify primary sidebar navigation item "Agent Team" is visible with live online badge
  const agentTeamBtn = page.locator('nav[aria-label="Workbench destinations"] button:has-text("Agent Team")');
  await expect(agentTeamBtn).toBeVisible();
  await expect(agentTeamBtn).toContainText('2 online');

  // 2. Click "Agent Team" in sidebar to open the Agent Management Dashboard
  await agentTeamBtn.click();
  await page.waitForTimeout(500);

  // Verify Agent Team dashboard mounts cleanly
  const agentTeamHeading = page.locator('h1:has-text("Agent Team")');
  await expect(agentTeamHeading).toBeVisible();

  const roster = page.getByRole('region', { name: 'Agents', exact: true });
  const connect = roster.getByRole('button', { name: 'Connect agent', exact: true });
  await expect(connect).toHaveCount(1);
  await expect(roster.getByRole('button', { name: 'review-station offline' })).toBeVisible();
  const filters = roster.getByRole('group', { name: 'Filter agents' });
  await filters.getByRole('button', { name: /Offline/ }).click();
  await expect(roster.getByRole('button', { name: 'review-station offline' })).toBeVisible();
  await expect(roster.getByRole('button', { name: 'claude-architect online' })).toHaveCount(0);
  await filters.getByRole('button', { name: /All agents/ }).click();
  await expect(page.getByRole('heading', { name: 'Recent sessions' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toHaveCount(0);
  const attention = page.getByRole('region', { name: 'Needs your attention' });
  await expect(attention.getByRole('button', { name: /Review claude-architect.* in Architecture Planning/ })).toBeVisible();
  await expect(attention.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  await connect.click();
  const dialog = page.getByRole('dialog', { name: 'Connect an agent' });
  await expect(dialog.getByRole('button', { name: 'Connect OpenCode' })).toHaveCount(0);
  let diagnosticsRequests = 0;
  await page.route('**/v1/workspaces/*/agents/review-station/runtime', (route) => {
    diagnosticsRequests += 1;
    return route.fulfill({ json: { process_status: 'stopped', health_status: 'unknown' } });
  });
  await dialog.getByRole('button', { name: 'Manage OpenCode' }).click();
  const profile = page.getByRole('dialog', { name: 'Agent Profile' });
  await expect(profile.getByRole('heading', { name: 'review-station' })).toBeVisible();
  expect(diagnosticsRequests).toBe(0);
  await profile.getByText('Runtime & approvals', { exact: true }).click();
  await expect(profile.getByText('stopped · unknown')).toBeVisible();
  expect(diagnosticsRequests).toBe(1);
  await page.route('**/v1/agents/review-station/launch?**', (route) => route.fulfill({
    json: { agent_name: 'review-station', status: 'launching' },
  }));
  const reconnect = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/v1/agents/review-station/launch' && request.method() === 'POST',
  );
  await profile.getByRole('button', { name: 'Reconnect', exact: true }).click();
  await reconnect;
  await profile.getByRole('button', { name: 'Close (Esc)' }).click();

  const actions = page.getByRole('button', { name: 'Actions for Architecture Planning', exact: true });
  await actions.focus();
  await actions.press('Enter');
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const titleEditor = page.getByRole('textbox', { name: 'Session title', exact: true });
  await expect(titleEditor).toBeFocused();
  await titleEditor.fill('Draft title');
  await titleEditor.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
  await expect(titleEditor).toBeFocused();
  await titleEditor.press('Escape');
  await expect(actions).toBeFocused();

  await attention.getByRole('button', { name: /Review claude-architect.* in Architecture Planning/ }).click();
  await expect(page.getByRole('heading', { name: 'Architecture Planning' })).toBeVisible();
  const approvalInConversation = page.locator('[data-transcript-focus="true"]').getByRole('button', { name: 'Allow once' });
  await expect(approvalInConversation).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage thread agents' })).toBeVisible();

  const destinations = page.getByRole('navigation', { name: 'Workbench destinations' });
  await expect(destinations.getByRole('button', { name: /Skills|Automations/ })).toHaveCount(0);

  const project = page.getByRole('button', { name: 'Project demo' });
  await project.click();
  const board = page.getByRole('region', { name: 'Project work' });
  const task = board.getByRole('button', { name: 'Open task Architecture Planning', exact: true });
  await expect(task).toBeVisible();
  await expect(page.getByRole('list', { name: 'Sessions in demo' }).getByRole('button', { name: /Architecture Planning/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Architecture Planning' })).toBeVisible();
  await expect(page.locator('textarea[data-chat-input="true"]')).toBeVisible();
  await page.getByRole('button', { name: 'Close task detail' }).click();
  await expect(task).toBeFocused();
  await expect(page.locator('textarea[data-chat-input="true"]')).toBeHidden();
  await task.click();
  await expect(task).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('textarea[data-chat-input="true"]')).toBeVisible();
  await page.getByRole('button', { name: 'Open session inspector' }).click();
  await expect(board).toBeVisible();
  await expect(page.getByRole('region', { name: 'Session activity' })).toBeVisible();
  const inspector = page.getByRole('complementary', { name: 'Studio Panel' });
  const composer = page.locator('textarea[data-chat-input="true"]');
  const execution = inspector.getByRole('tab', { name: 'Execution', exact: true });
  await expect(execution).toBeFocused();
  await expect(composer).toBeHidden();

  await page.setViewportSize({ width: 1536, height: 800 });
  await expect(composer).toBeVisible();
  const toolbar = page.locator('header[aria-label="Session toolbar"]');
  await expect.poll(async () => (await toolbar.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(400);
  const conversationBounds = await composer.boundingBox();
  const inspectorBounds = await inspector.boundingBox();
  expect(conversationBounds!.x + conversationBounds!.width).toBeLessThanOrEqual(inspectorBounds!.x);

  await inspector.getByRole('button', { name: 'Close inspector', exact: true }).click();
  await expect(composer).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open session inspector' })).toBeFocused();

  const views = page.getByRole('navigation', { name: 'Session views' });
  const allSessions = views.getByRole('button', { name: 'All sessions', exact: true });
  const runningSessions = views.getByRole('button', { name: 'Running', exact: true });
  const reviewSessions = views.getByRole('button', { name: 'Review (1)', exact: true });
  await expect(page.getByRole('button', { name: /All projects|All Workspaces & Sessions/ })).toHaveCount(0);
  await expect(board.getByRole('region', { name: 'Awaiting approval' }).getByRole('button', { name: 'Open task Architecture Planning' })).toBeVisible();
  await reviewSessions.click();
  await expect(reviewSessions).toHaveAttribute('aria-pressed', 'true');
  await expect(board).toHaveCount(0);
  const reviewList = page.locator('[aria-label="Sessions"]');
  await expect(reviewList.getByRole('group', { name: 'Architecture Planning' })).toBeVisible();
  await expect(reviewList.getByText('Discuss approval wording')).toHaveCount(0);
  await expect(reviewList.getByText('Already approved')).toHaveCount(0);
  await expect(reviewList.getByText('Expired approval')).toHaveCount(0);
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(views.getByRole('button', { name: 'Review', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(reviewList.getByText('No approvals waiting.')).toBeVisible();
  await runningSessions.click();
  await expect(runningSessions).toHaveAttribute('aria-pressed', 'true');
  await allSessions.click();
  await expect(allSessions).toHaveAttribute('aria-pressed', 'true');
  await expect(reviewList.getByText('Discuss approval wording')).toBeVisible();
});
