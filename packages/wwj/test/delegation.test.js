'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BaseAdapter = require('../src/adapters/base');
const { buildToolDefs } = require('../src/mcp-server');
const { buildApiSkillsPrompt } = require('../src/adapters/workspace-prompt');

class LaneAdapter extends BaseAdapter {
  constructor(opts) {
    super(opts);
    this.seen = [];
  }
  async _handleMessage(msg) {
    this.seen.push({ content: msg.content, mode: this._mode, model: this._resolveModel(msg.sessionId, msg) });
  }
  async sendError() {}
  async sendStatus() {}
  async _registerFilesTouchedSince() {}
}

function makeLaneAdapter(name = 'carol') {
  const reports = [];
  const client = {
    completeParallelLane: async (ws, batchId, agent, result) => { reports.push({ batchId, agent, ...result }); },
    sendMessage: async () => ({}),
    getSession: async () => ({}),
  };
  const a = new LaneAdapter({ agentName: name, workspaceId: 'ws', endpoint: 'http://x', token: 't', client });
  a._log = () => {};
  return { a, reports };
}

function delegatedMsg(lanes, extra = {}) {
  return {
    sessionId: 'ch-1',
    content: '**@alice delegated 2 tasks**',
    metadata: {
      agent_mode: 'execute',
      ...extra,
      parallel_batch: { batch_id: 'b-42', isolation: 'worktree', delegated_by: 'alice', lanes },
    },
  };
}

test('a delegated Review lane runs read-only with its profile model, even inside a Fix message', async () => {
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'wwj-deleg-'));
  const { a, reports } = makeLaneAdapter();
  await a._channelWorker('ch-1', delegatedMsg({
    carol: { task: 'review the parser', working_dir: wt, branch: 'parallel/b-42/carol', mode: 'plan', model: 'strong-model', profile: 'reviewer' },
    bob: { task: 'fix the parser', working_dir: '/elsewhere', branch: 'parallel/b-42/bob', mode: 'execute' },
  }, { agent_models: { carol: 'cheap-model' } }));

  const seen = a.seen[0];
  assert.equal(seen.mode, 'plan', 'the lane mode beats the message agent_mode');
  assert.equal(seen.model, 'strong-model', 'the profile model beats the composer pick');
  assert.match(seen.content, /^\[Delegated\] @alice split work between 2 agents/);
  assert.match(seen.content, /This is a review: .*Do not modify any files/);
  assert.match(seen.content, /delivered to @alice automatically .* do not @mention anyone/);
  assert.equal(reports.length, 1, 'the lane still reports completion');

  // The next, ordinary turn is back to the message's own mode.
  await a._channelWorker('ch-1', { sessionId: 'ch-1', content: 'hi', metadata: { agent_mode: 'execute' } });
  assert.equal(a.seen[1].mode, 'execute');
});

test('a single delegated lane is told it works alone, not "one of 1 agents"', async () => {
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'wwj-deleg-'));
  const { a } = makeLaneAdapter('bob');
  await a._channelWorker('ch-1', delegatedMsg({ bob: { task: 'fix it', working_dir: wt, branch: 'parallel/b-42/bob', mode: 'execute' } }));
  assert.match(a.seen[0].content, /^\[Delegated\] @alice handed you this task to do on your own\./);
  assert.doesNotMatch(a.seen[0].content, /one of 1 agents|other agents are editing/);
  assert.match(a.seen[0].content, /The main checkout is not yours to change/);
});

test('a lane without a mode keeps the message mode (human and @mention batches)', async () => {
  const { a } = makeLaneAdapter('bob');
  const msg = delegatedMsg({ bob: { task: 'x' } });
  delete msg.metadata.parallel_batch.delegated_by;
  msg.metadata.agent_mode = 'plan';
  await a._channelWorker('ch-1', msg);
  assert.equal(a.seen[0].mode, 'plan');
  assert.match(a.seen[0].content, /^\[Parallel batch\]/);
  assert.match(a.seen[0].content, /Finish with a short summary of what you changed\./);
});

test('agent tools and prompts advertise routes available in Studio', () => {
  const tools = buildToolDefs(new Set()).map((tool) => tool.name);
  for (const name of ['workspace_get_history', 'workspace_get_agents', 'workspace_read_file', 'workspace_terminal_execute']) {
    assert.ok(tools.includes(name), name);
  }
  assert.doesNotMatch(tools.join('\n'), /workspace_(?:browser|council|delegate|.*(?:todos|timer|routine|knowledge|notification|workflow))/);

  const options = { endpoint: 'http://studio', workspaceId: 'ws', token: 't', agentName: 'bot', channelName: 'main' };
  for (const mode of ['execute', 'plan']) {
    const prompt = buildApiSkillsPrompt({ ...options, mode });
    assert.match(prompt, /\/v1\/discover/);
    assert.match(prompt, /\/v1\/files/);
    assert.doesNotMatch(prompt, /\/v1\/(?:browser|council|todos|timers|routines|knowledge|notifications)\b|\/delegations\b/);
  }
});
