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

  await page.route('**/v1/events*', async (route) => {
    const isPlanning = new URL(route.request().url()).searchParams.get('channel') === 'session-1';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        events: isPlanning ? [{
          event_id: 'planning-approval',
          target: 'channel/session-1',
          source: 'claude-architect',
          type: 'workspace.message',
          timestamp: new Date().toISOString(),
          payload: { sender_type: 'agent', sender_name: 'claude-architect', message_type: 'chat', content: 'May I run the tests?' },
          metadata: { tool_approval_request: { approval_id: 'test-permission', tool: 'bash', args: { command: 'npm test' } } },
        }] : [],
      }),
    });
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

  await attention.getByRole('button', { name: /Review claude-architect.* in Architecture Planning/ }).click();
  await expect(page.getByRole('heading', { name: 'Architecture Planning' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage thread agents' })).toBeVisible();

  const destinations = page.getByRole('navigation', { name: 'Workbench destinations' });
  await expect(destinations.getByRole('button', { name: /Skills|Automations/ })).toHaveCount(0);

  const project = page.getByRole('button', { name: 'Project demo' });
  await project.click();
  const board = page.getByRole('region', { name: 'Project work' });
  const task = board.getByRole('button', { name: 'Open task Architecture Planning', exact: true });
  await expect(task).toBeVisible();
  await expect(page.getByRole('list', { name: 'Sessions in demo' }).getByRole('button', { name: 'Architecture Planning' })).toBeVisible();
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
  await page.getByRole('button', { name: 'Back to task', exact: true }).click();
  await expect(page.locator('textarea[data-chat-input="true"]')).toBeVisible();
});
