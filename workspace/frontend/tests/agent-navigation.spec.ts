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
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ events: [] }),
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

  await expect(page.getByRole('button', { name: 'Connect Agent', exact: true })).toBeVisible();
  await page.getByRole('region', { name: 'Recent sessions' })
    .getByRole('button', { name: /Architecture Planning/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Architecture Planning' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage thread agents' })).toBeVisible();

  const destinations = page.getByRole('navigation', { name: 'Workbench destinations' });
  await expect(destinations.getByRole('button', { name: /Skills|Automations/ })).toHaveCount(0);

  const project = page.getByRole('button', { name: 'Project demo' });
  await project.click();
  await expect(page.getByRole('heading', { name: 'Architecture Planning' })).toBeVisible();
  await expect(page.locator('textarea[data-chat-input="true"]')).toBeVisible();
});
