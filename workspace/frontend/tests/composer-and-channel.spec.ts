import { test, expect } from '@playwright/test';

function attachErrorGuards(page: import('@playwright/test').Page) {
  const errors: string[] = [];

  page.on('pageerror', (err) => {
    errors.push(`[PageError] ${err.message}\n${err.stack || ''}`);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore routine network failures when API backend is offline during test
      if (
        text.includes('Failed to fetch') ||
        text.includes('NetworkError') ||
        text.includes('ERR_CONNECTION_REFUSED') ||
        text.includes('/v1/workspaces') ||
        text.includes('EventSource') ||
        text.includes('404')
      ) {
        return;
      }
      errors.push(`[ConsoleError] ${text}`);
    }
  });

  return errors;
}

test.describe('Composer & Channel Header Regression Tests', () => {
  test.beforeEach(async ({ page }) => {
    // Pre-seed layout to 'threads' and active session so ChatView is the visible active view
    await page.addInitScript(() => {
      localStorage.setItem('workspace_layout_v1', JSON.stringify({ viewMode: 'threads' }));
      localStorage.setItem('last_session_id_default', 'general');
      localStorage.setItem('last_session_id', 'general');
    });

    await page.route('**/v1/workspaces/*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'default',
          name: 'Default Workspace',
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
            { agent_name: 'deepseek-reviewer', agent_type: 'deepseek', role: 'Reviewer', status: 'online' },
          ],
          channels: [
            {
              id: 'general',
              channel: 'general',
              name: 'general',
              topic: 'Architecture Deliberation',
              participants: ['claude-architect', 'deepseek-reviewer'],
              orchestration_mode: 'dynamic',
              status: 'active',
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
  });

  test('ChannelHeader renders with app-header chrome, studio toggle and overflow controls', async ({ page }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/default/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    // ChannelHeader in the main chat view
    const mainHeader = page.locator('main .app-header-fade').first();
    await expect(mainHeader).toBeVisible();

    // Verify Studio panel toggle button is present
    const studioBtn = page.locator('button:has(svg.lucide-panel-right)').first();
    await expect(studioBtn).toBeVisible();

    // Verify More actions button is present
    const moreBtn = page.getByRole('button', { name: 'More actions' });
    await expect(moreBtn).toBeVisible();

    expect(errors, `Uncaught errors in ChannelHeader: ${errors.join('\n')}`).toEqual([]);
  });

  test('Settings keeps draft changes across sections and saves on request', async ({ page }) => {
    let name = 'Default Workspace';
    await page.route('**/v1/workspaces/default', async (route) => {
      if (route.request().method() === 'PATCH') name = route.request().postDataJSON().name;
      return route.fulfill({ json: {
        id: 'default',
        workspaceId: 'default',
        name,
        slug: 'default',
        status: 'active',
        agents: [],
        channels: [],
      } });
    });
    await page.goto('/default/');
    await page.getByRole('button', { name: 'Workspace Settings' }).click();
    const sections = page.getByRole('navigation', { name: 'Settings sections' });
    await expect(sections.getByRole('button', { name: 'Desktop' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    const nameField = page.getByRole('textbox', { name: 'Workspace name' });
    await nameField.fill('Review workspace');
    await sections.getByRole('button', { name: 'Appearance' }).click();
    const theme = page.getByRole('combobox', { name: 'Theme' });
    await theme.click();
    await page.getByRole('option', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveClass(/\blight\b/);
    await sections.getByRole('button', { name: 'Workspace' }).click();
    await expect(nameField).toHaveValue('Review workspace');
    expect(name).toBe('Default Workspace');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    expect(name).toBe('Review workspace');
  });

  test('PromptComposer keeps attachment and agent mentions with the simplified toolbar', async ({ page }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/default/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const textarea = page.locator('textarea[data-chat-input="true"]');
    await expect(textarea).toBeVisible();

    // Verify 1-click direct attachment (Paperclip) button is present
    const attachBtn = page.locator('button[aria-label="Attach file or image"]');
    await expect(attachBtn).toBeVisible();
    const composer = page.getByRole('group', { name: 'Message composer' });
    await expect(composer.getByRole('button', { name: 'Attach file or image' })).toBeVisible();
    const picker = page.waitForEvent('filechooser');
    await attachBtn.click();
    await (await picker).setFiles({
      name: 'notes.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('Local attachment preview'),
    });
    const removeFile = composer.getByRole('button', { name: 'Remove attachment notes.md' });
    await expect(removeFile).toBeVisible();
    await removeFile.click();
    await expect(removeFile).toHaveCount(0);

    await expect(page.getByRole('button', { name: 'Toggle RFC deliberation' })).toHaveCount(0);
    await textarea.fill('@claude');
    await expect(page.getByRole('button', { name: /@claude-architect.*Online/ })).toBeVisible();
    await textarea.press('Enter');
    await expect(textarea).toHaveValue('@claude-architect ');

    expect(errors, `Uncaught errors in PromptComposer: ${errors.join('\n')}`).toEqual([]);
  });

  test('Sidebar can be collapsed and restored via mouse toggle and keyboard shortcut', async ({ page }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/default/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const collapseBtn = page.locator('button[aria-label="Collapse sidebar"]');
    await expect(collapseBtn).toBeVisible();

    // 1. Click collapse button to close sidebar
    await collapseBtn.click();
    await page.waitForTimeout(300);

    // Expand button should now appear in ChannelHeader
    const expandBtn = page.locator('button[aria-label="Expand sidebar"]');
    await expect(expandBtn).toBeVisible();

    // 2. Click expand button to restore sidebar
    await expandBtn.click();
    await page.waitForTimeout(300);

    // Collapse button in sidebar should be visible again
    await expect(collapseBtn).toBeVisible();
    await expect(expandBtn).not.toBeVisible();

    // 3. Test keyboard shortcut (Control+b) to toggle
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(300);
    await expect(expandBtn).toBeVisible();

    await page.keyboard.press('Control+b');
    await page.waitForTimeout(300);
    await expect(collapseBtn).toBeVisible();

    expect(errors, `Uncaught errors in Sidebar toggle: ${errors.join('\n')}`).toEqual([]);
  });

  test('Fresh workbench session displays Claude Desktop welcome canvas and populates prompt suggestions', async ({ page }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/default/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    // 1. The sidebar opens a draft without opening a setup dialog.
    const newSessionBtn = page.getByRole('button', { name: /^New Session C$/i });
    await expect(newSessionBtn).toBeVisible();
    await newSessionBtn.click();
    await page.waitForTimeout(400);

    // 2. Verify ChannelHeader shows "New Session"
    const headerTitle = page.locator('main .app-header-fade h2:has-text("New Session")');
    await expect(headerTitle).toBeVisible();

    // 3. Verify Claude Desktop welcome screen greeting
    const greeting = page.locator('text=/what can I help you build/i');
    await expect(greeting).toBeVisible();

    // 4. Verify prompt inspiration pills
    const refactorPill = page.locator('button:has-text("Refactor & review")');
    await expect(refactorPill).toBeVisible();

    // 5. Click prompt suggestion
    await refactorPill.click();
    await page.waitForTimeout(200);

    // 6. Verify PromptComposer textarea has the prompt populated
    const textarea = page.locator('textarea[data-chat-input="true"]');
    const val = await textarea.inputValue();
    expect(val).toContain('Review the core architecture');

    expect(errors, `Uncaught errors in fresh session journey: ${errors.join('\n')}`).toEqual([]);
  });
});
