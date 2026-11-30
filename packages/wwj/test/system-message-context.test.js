'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const BaseAdapter = require('../src/adapters/base');

class Probe extends BaseAdapter {
  constructor(opts) { super(opts); this.seen = []; }
  async _handleMessage(msg) { this.seen.push(msg.content); }
  async sendError() {}
  async sendStatus() {}
  async _registerFilesTouchedSince() {}
}

function make() {
  const sent = [];
  const client = {
    sendMessage: async (ws, ch, token, content, opts) => { sent.push({ content, opts }); return {}; },
  };
  const a = new Probe({ agentName: 'antigravity', workspaceId: 'ws', endpoint: 'http://x', token: 't', client });
  a._log = () => {};
  return { a, sent };
}

test('a received message reaches the adapter unchanged', async () => {
  const { a } = make();
  const content = 'How do I read the system logs?';
  await a._channelWorker('ch', { sessionId: 'ch', senderName: 'user', senderType: 'human', content, metadata: {} });
  assert.equal(a.seen[0], content);
});

test('Antigravity-shaped tool arguments keep their detail in the message body', async () => {
  const { a, sent } = make();
  await a.sendToolCall('ch', { name: 'run_command', args: { CommandLine: 'npx tsc --noEmit' } });
  await a.sendToolCall('ch', { name: 'view_file', args: { AbsolutePath: 'D:/app/notes/page.tsx' } });
  assert.deepEqual(sent.map((s) => s.content), ['run_command npx tsc --noEmit', 'view_file D:/app/notes/page.tsx']);
  assert.equal(sent[0].opts.metadata.tool_name, 'run_command');
});
