import { expect, test } from '@playwright/test';

test('session workbench links each agent’s execution to its own diff', async ({ page }) => {
  const channel = 'demo-task';
  const start = Date.now() - 5_000;
  const timestamp = (seconds: number) => new Date(start + seconds * 1_000).toISOString();
  const events = [
    {
      event_id: 'codex-reasoning',
      target: `channel/${channel}`,
      source: 'codex',
      type: 'workspace.message',
      timestamp: timestamp(0.5),
      payload: { sender_type: 'agent', sender_name: 'codex', message_type: 'thinking', content: 'Check the validation branches before editing.' },
      metadata: { turn_id: 'turn-codex' },
    },
    {
      event_id: 'edit-codex',
      target: `channel/${channel}`,
      source: 'codex',
      type: 'workspace.message',
      timestamp: timestamp(1),
      payload: { sender_type: 'agent', sender_name: 'codex', message_type: 'thinking', content: 'Edited validate.ts' },
      metadata: {
        tool_name: 'Edit',
        tool_call_id: 'validate-edit',
        turn_id: 'turn-codex',
        tool_args: { file_path: 'src/validate.ts' },
        tool_status: 'running',
      },
    },
    {
      event_id: 'edit-codex-complete',
      target: `channel/${channel}`,
      source: 'codex',
      type: 'workspace.message',
      timestamp: timestamp(1.5),
      payload: { sender_type: 'agent', sender_name: 'codex', message_type: 'thinking', content: 'Finished editing validate.ts' },
      metadata: {
        tool_name: 'Edit',
        tool_call_id: 'validate-edit',
        turn_id: 'turn-codex',
        tool_status: 'ok',
        tool_output: 'Updated the account validation check.',
      },
    },
    {
      event_id: 'write-opencode',
      target: `channel/${channel}`,
      source: 'opencode',
      type: 'workspace.message',
      timestamp: timestamp(1.8),
      payload: { sender_type: 'agent', sender_name: 'opencode', message_type: 'thinking', content: 'Updated validation fixture' },
      metadata: {
        tool_name: 'Write',
        turn_id: 'turn-opencode',
        tool_args: { file_path: String.raw`C:\projects\demo\src\validate.ts` },
        tool_status: 'ok',
      },
    },
    ...['codex', 'opencode'].map((agent, index) => ({
      event_id: `reply-${agent}`,
      target: `channel/${channel}`,
      source: agent,
      type: 'workspace.message',
      timestamp: timestamp(index + 2),
      payload: { sender_type: 'agent', sender_name: agent, message_type: 'chat', content: `${agent} finished the changes.` },
      metadata: {
        turn_changes: {
          turn_id: `turn-${agent}`,
          status: 'closed',
          file_count: 2,
          additions: 2,
          deletions: 1,
          changes: [
            { path: 'src/validate.ts', status: 'M', additions: 1, deletions: 1 },
            { path: 'docs/validation.md', status: '?', additions: 1, deletions: 0 },
          ],
        },
      },
    })),
    {
      event_id: 'opencode-approval',
      target: `channel/${channel}`,
      source: 'opencode',
      type: 'workspace.message',
      timestamp: timestamp(4),
      payload: { sender_type: 'agent', sender_name: 'opencode', message_type: 'chat', content: 'I need permission to run the validation tests.' },
      metadata: { tool_approval_request: { approval_id: 'validation-approval', tool: 'bash', args: { command: 'npm test' } } },
    },
    {
      event_id: 'opencode-tool-live',
      target: `channel/${channel}`,
      source: 'opencode',
      type: 'workspace.message',
      timestamp: timestamp(4.5),
      payload: { sender_type: 'agent', sender_name: 'opencode', message_type: 'thinking', content: 'Reading edge case notes' },
      metadata: { tool_name: 'Read', tool_call_id: 'edge-notes-read', tool_args: { file_path: 'docs/edge-cases.md' }, tool_status: 'running' },
    },
  ];
  const questionEvent = {
    event_id: 'test-scope-question',
    target: 'channel/another-task',
    source: 'opencode',
    type: 'workspace.message',
    timestamp: timestamp(4),
    payload: { sender_type: 'agent', sender_name: 'opencode', message_type: 'chat', content: 'I can run either test scope.' },
    metadata: {
      questions: [{
        id: 'scope',
        question: 'Which checks should OpenCode run?',
        options: [
          { value: 'smoke', label: 'Smoke tests' },
          { value: 'full', label: 'Full suite' },
        ],
      }],
    },
  };
  const requestedDiffs: { turnId: string | null; path: string | null }[] = [];
  let workingTreeChanged = false;
  const approvalResponse = {
    event_id: 'validation-decision',
    target: `channel/${channel}`,
    source: 'human:user',
    type: 'workspace.message.posted',
    timestamp: timestamp(5),
    payload: { sender_type: 'human', sender_name: 'You', message_type: 'chat', content: 'Approved command execution.' },
    metadata: { tool_approval_response: { approval_id: 'validation-approval', granted: true } },
  };
  let approvalAnswered = false;

  await page.addInitScript((sessionId) => {
    localStorage.setItem('workspace_layout_v1', JSON.stringify({ viewMode: 'threads' }));
    localStorage.setItem('last_workspace_slug', 'default');
    localStorage.setItem('last_session_id_default', sessionId);
    localStorage.setItem('last_session_id', sessionId);
  }, channel);
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/v1/workspaces/default':
        return route.fulfill({ json: { id: 'default', name: 'Workbench', slug: 'default', status: 'active' } });
      case '/v1/discover':
        return route.fulfill({ json: {
          workspace_id: 'default',
          agents: [
            { agent_name: 'codex', agent_type: 'chatgpt', role: 'Implement', status: 'online' },
            { agent_name: 'opencode', agent_type: 'opencode', role: 'Review', status: 'online' },
          ],
          channels: [
            { id: channel, channel, title: 'Validate account names', participants: ['codex', 'opencode'], status: 'active', working_dir: 'C:/projects/demo' },
            { id: 'another-task', channel: 'another-task', title: 'Separate task', participants: [], status: 'active', working_dir: 'C:/projects/demo' },
          ],
        } });
      case '/v1/workspaces/default/agent-turns':
        return route.fulfill({ json: { turns: [
          { agent_name: 'codex', channel_name: channel, state: 'idle', ended_at: '2026-01-01T10:00:02Z' },
          { agent_name: 'opencode', channel_name: channel, state: 'running', started_at: '2026-01-01T10:00:03Z' },
        ] } });
      case '/v1/events':
        if (route.request().method() === 'POST') {
          if (route.request().postDataJSON().metadata?.tool_approval_response) {
            approvalAnswered = true;
            return route.fulfill({ json: { event_id: approvalResponse.event_id, status: 'confirmed', timestamp: timestamp(5) } });
          }
          return route.fulfill({ json: { event_id: 'test-scope-response', status: 'confirmed', timestamp: timestamp(5) } });
        }
        return route.fulfill({ json: { events: url.searchParams.get('channel') === 'another-task' ? [questionEvent]
          : approvalAnswered ? [approvalResponse, ...[...events].reverse()] : [...events].reverse() } });
      case '/v1/git/status':
        return route.fulfill({ json: {
          available: true,
          dir: 'C:/projects/demo',
          dir_name: 'demo',
          branch: 'main',
          ahead: 0,
          behind: 0,
          files: workingTreeChanged ? [{ path: 'src/validate.ts', status: 'M', staged: false, additions: 1, deletions: 0 }] : [],
          additions: workingTreeChanged ? 1 : 0,
          deletions: 0,
        } });
      case '/v1/git/fetch':
        return route.fulfill({ json: { output: '' } });
      case '/v1/git/commit':
        workingTreeChanged = false;
        return route.fulfill({ json: { status: 'ok' } });
      case '/v1/git/diff': {
        const path = url.searchParams.get('path');
        const turnId = url.searchParams.get('turn_id');
        requestedDiffs.push({ turnId, path });
        return route.fulfill({ json: { diff: `@@ -1 +1 @@\n-before\n+${turnId} output for ${path}\n` } });
      }
      case '/v1/events/stream':
        return route.fulfill({ contentType: 'text/event-stream', body: ': ready\n\n' });
      default:
        return route.fulfill({ json: {} });
    }
  });

  await page.goto('/?workspace=default');
  const activity = page.getByRole('region', { name: 'Session activity' });
  const diff = page.getByRole('region', { name: 'Execution diff' });
  const executionTab = page.getByRole('tab', { name: 'Execution', exact: true });
  const diffTab = page.getByRole('tab', { name: 'Diff', exact: true });
  await expect(executionTab).toHaveAttribute('aria-selected', 'true');
  await expect(activity.getByRole('button', { name: 'codex Completed', exact: true })).toBeVisible();
  await expect(activity.getByRole('button', { name: 'opencode Awaiting approval', exact: true })).toBeVisible();
  await expect(activity.getByRole('button', { name: /Edit.*validate\.ts/ })).toBeVisible();

  const gitTrigger = page.getByRole('button', { name: 'Git repository, main' });
  await gitTrigger.click();
  const repository = page.getByRole('dialog', { name: 'Git repository', exact: true });
  await expect(repository.getByText('Working tree clean')).toBeVisible();
  await expect(repository.getByRole('textbox', { name: 'Commit message' })).toHaveCount(0);
  await expect(repository.getByRole('button', { name: 'Commit', exact: true })).toHaveCount(0);
  await expect(repository.getByRole('button', { name: 'Push' })).toBeEnabled();

  workingTreeChanged = true;
  await repository.getByRole('button', { name: 'Fetch' }).click();
  await expect(repository.getByRole('button', { name: 'View diff for src/validate.ts' })).toBeVisible();
  await repository.getByRole('textbox', { name: 'Commit message' }).fill('Update validation');
  const commitRequest = page.waitForRequest((request) => new URL(request.url()).pathname === '/v1/git/commit');
  await repository.getByRole('button', { name: 'Commit', exact: true }).click();
  expect((await commitRequest).postDataJSON()).toEqual({ message: 'Update validation', auto_stage: true });
  await expect(repository).toBeHidden();

  await activity.getByRole('button', { name: 'codex Completed', exact: true }).click();
  await activity.getByRole('button', { name: 'Open diff for src/validate.ts', exact: true }).click();
  await expect(diff).toContainText('turn-codex output for src/validate.ts');
  await expect(activity).toBeHidden();
  await executionTab.click();
  await expect(activity.getByRole('button', { name: 'codex Completed', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const tool = activity.getByRole('button', { name: /Edit.*validate\.ts/ });
  await expect(tool).toHaveCount(1);
  await tool.click();
  await expect(tool).toHaveAttribute('aria-expanded', 'true');
  await expect(activity.getByText(/"file_path": "src\/validate\.ts"/)).toBeVisible();
  await expect(activity.getByText('Updated the account validation check.', { exact: true })).toBeVisible();
  const transcript = page.getByRole('main');
  const transcriptStep = transcript.locator('[data-execution-step-focus="true"]');
  await activity.getByRole('button', { name: 'View in conversation', exact: true }).click();
  await expect(transcriptStep).toContainText('Updated the account validation check.');
  await transcriptStep.getByRole('button', { name: 'Open step diff for src/validate.ts', exact: true }).click();
  await expect(diff).toContainText('turn-codex output for src/validate.ts');
  await diff.getByRole('button', { name: 'View in conversation', exact: true }).click();
  await expect(transcriptStep).toContainText('Updated the account validation check.');
  await transcriptStep.getByRole('button', { name: 'Locate in execution' }).click();
  const focusedExecution = activity.locator('[data-execution-focus="true"]');
  await expect(focusedExecution).toHaveAttribute('data-execution-row', 'edit-codex');
  await expect(tool).toBeFocused();
  await focusedExecution.getByRole('button', { name: 'Open step diff for src/validate.ts', exact: true }).click();
  await expect(diff).toContainText('turn-codex output for src/validate.ts');
  await diff.getByRole('button', { name: 'Execution', exact: true }).click();
  await expect(tool).toBeFocused();
  await activity.getByRole('button', { name: 'Reasoning summary', exact: true }).click();
  const reasoningGroup = transcript.locator('[data-transcript-focus="true"]');
  await expect(reasoningGroup).toContainText('Check the validation branches before editing.');
  await reasoningGroup.getByRole('button', { name: 'Locate reasoning in execution', exact: true }).click();
  await expect(focusedExecution).toHaveAttribute('data-execution-row', 'codex-reasoning');
  await diffTab.click();
  await expect(diff).toContainText('turn-codex output for src/validate.ts');
  await diff.getByRole('tab', { name: 'validate.ts' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(diff.getByRole('tab', { name: 'validation.md' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(diff.getByRole('tab', { name: 'validation.md' })).toHaveAttribute('aria-selected', 'true');
  await expect(diff).toContainText('turn-codex output for docs/validation.md');
  await diff.getByRole('button', { name: 'Execution', exact: true }).click();
  const docsDiff = activity.getByRole('button', { name: 'Open diff for docs/validation.md', exact: true });
  await expect(docsDiff).toHaveAttribute('aria-pressed', 'true');
  await expect(docsDiff).toBeFocused();

  await activity.getByRole('button', { name: 'opencode Awaiting approval', exact: true }).click();
  await activity.getByRole('button', { name: 'Open step diff for src/validate.ts', exact: true }).click();
  await expect(diff).toContainText('turn-opencode output for src/validate.ts');
  await page.getByRole('button', { name: '1 awaiting review', exact: true }).click();
  await activity.getByRole('button', { name: 'Awaiting approval', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Previous position', exact: true })).toBeVisible();
  await diffTab.click();
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeVisible();
  await expect(diff).toContainText('turn-opencode output for src/validate.ts');
  await page.getByRole('button', { name: 'Allow once' }).click();
  await executionTab.click();
  await expect(activity.getByRole('button', { name: 'Tool approved', exact: true })).toBeVisible();
  await expect(activity.getByRole('button', { name: 'opencode Running', exact: true })).toContainText('edge-cases.md');
  await expect(activity.getByRole('region', { name: 'Needs attention' })).toHaveCount(0);

  await page.evaluate((channelName) => {
    window.dispatchEvent(new CustomEvent('wwj:agent-turn-updated', {
      detail: {
        workspace: 'default',
        turn: { agent_name: 'codex', channel_name: channelName, state: 'running', started_at: new Date().toISOString() },
      },
    }));
  }, channel);
  await executionTab.click();
  await expect(activity.getByRole('button', { name: 'codex Running', exact: true })).toBeVisible();
  await diffTab.click();
  await expect(diff).toContainText('turn-opencode output for src/validate.ts');

  await expect(page.getByText('Separate task', { exact: true })).toBeVisible();
  await page.getByText('Separate task', { exact: true }).click();
  await expect(diff).toHaveCount(0);
  const question = page.locator('[data-slot="item"]').filter({ hasText: 'Which checks should OpenCode run?' });
  const submitResponse = question.getByRole('button', { name: 'Submit response' });
  await expect(submitResponse).toBeDisabled();
  await question.getByRole('radio', { name: 'Smoke tests' }).check();
  const decisionRequest = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/v1/events' && request.method() === 'POST',
  );
  await submitResponse.click();
  expect((await decisionRequest).postDataJSON().metadata.decision_response).toEqual({
    source_message_id: 'test-scope-question',
    answers: { scope: 'smoke' },
  });
  await expect(question.getByText('Response submitted')).toBeVisible();
  expect(requestedDiffs).toEqual(expect.arrayContaining([
    { turnId: 'turn-codex', path: 'src/validate.ts' },
    { turnId: 'turn-codex', path: 'docs/validation.md' },
    { turnId: 'turn-opencode', path: 'src/validate.ts' },
  ]));
});
