'use strict';

/**
 * MCP (Model Context Protocol) server for WWJ workspace tools.
 *
 * Implements JSON-RPC 2.0 over stdio, exposing workspace operations
 * (history, files, agents) as MCP tools that Claude Code can use.
 *
 * Usage:
 *   wwj mcp-server --workspace-id <id> --channel-name <ch> --agent-name <name>
 *
 * The workspace token is read from the WWJ_WORKSPACE_TOKEN env var.
 */

const readline = require('readline');
const { execSync, spawn: spawnChild } = require('child_process');
const net = require('net');
const { WorkspaceClient } = require('./workspace-client');

// Active tunnels: port → { proc, url }
const _activeTunnels = {};

// Active background processes: name → { proc, command, pid, port, startTime, running, logs }
const _activeProcesses = {};

function _cleanupBackgroundProcesses() {
  for (const k of Object.keys(_activeProcesses)) {
    const p = _activeProcesses[k];
    if (p && p.running && p.pid) {
      try {
        if (process.platform === 'win32') {
          execSync(`taskkill /F /T /PID ${p.pid}`, { stdio: 'ignore', windowsHide: true });
        } else {
          p.proc.kill('SIGKILL');
        }
      } catch {}
    }
  }
}
process.on('exit', _cleanupBackgroundProcesses);

// ── Tool definitions ────────────────────────────────────────────────────────

function buildToolDefs(disabledModules) {
  const tools = [
    // -- Workspace core (always enabled) --
    {
      name: 'workspace_get_history',
      description: 'Read recent messages in a workspace channel. Defaults to the current channel; pass channel to query another.',
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'integer', description: 'Number of messages to return (default 20)', default: 20 },
          channel: { type: 'string', description: 'Channel name (e.g. "channel-9bcd8e66"); omit to use the current channel.' },
        },
      },
    },
    {
      name: 'workspace_get_agents',
      description: 'List all agents connected to the workspace with their status.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'workspace_status',
      description: 'Post a short status update visible to workspace viewers (e.g. "analyzing code...").',
      inputSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', description: 'Short status description' },
        },
        required: ['status'],
      },
    },
  ];

  // -- Files module --
  if (!disabledModules.has('files')) {
    tools.push(
      {
        name: 'workspace_list_files',
        description: 'List files shared in the workspace.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'workspace_read_file',
        description: 'Read a shared file by its ID. Returns text content or base64 for binary.',
        inputSchema: {
          type: 'object',
          properties: {
            file_id: { type: 'string', description: 'File ID to read' },
          },
          required: ['file_id'],
        },
      },
      {
        name: 'workspace_write_file',
        description: 'Write/upload a file to shared workspace storage.',
        inputSchema: {
          type: 'object',
          properties: {
            filename: { type: 'string', description: 'Filename (e.g. "report.md")' },
            content: { type: 'string', description: 'File content (text or base64 for binary)' },
            content_type: { type: 'string', description: 'MIME type (auto-detected from filename if omitted)' },
          },
          required: ['filename', 'content'],
        },
      },
      {
        name: 'workspace_delete_file',
        description: 'Delete a shared file by its ID.',
        inputSchema: {
          type: 'object',
          properties: {
            file_id: { type: 'string', description: 'File ID to delete' },
          },
          required: ['file_id'],
        },
      },
    );
  }

  // -- Browser module --
  if (!disabledModules.has('tunnel')) {
    tools.push(
      {
        name: 'tunnel_expose',
        description:
          'Expose a local port as a public URL via Cloudflare tunnel. ' +
          'Use this to let workspace users preview a local dev server ' +
          '(e.g. React, Next.js, Flask on localhost). Returns the public URL.',
        inputSchema: {
          type: 'object',
          properties: {
            port: { type: 'integer', description: 'Local port to expose (e.g. 3000)' },
          },
          required: ['port'],
        },
      },
      {
        name: 'tunnel_close',
        description: 'Close a tunnel that was previously opened with tunnel_expose.',
        inputSchema: {
          type: 'object',
          properties: {
            port: { type: 'integer', description: 'Port of the tunnel to close' },
          },
          required: ['port'],
        },
      },
      {
        name: 'tunnel_list',
        description: 'List all active tunnels.',
        inputSchema: { type: 'object', properties: {} },
      },
    );
  }

  if (!disabledModules.has('terminal')) {
    tools.push({
      name: 'workspace_terminal_execute',
      description:
        'Execute a shell command within the workspace. Safe read commands run automatically; ' +
        'state-modifying commands (npm install, rm, git push) trigger human approval workflow in the workspace UI.',
      inputSchema: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command to execute' },
          working_dir: { type: 'string', description: 'Working directory relative to workspace root (optional)' },
          approval_id: { type: 'string', description: 'Approval ID if granted by human (optional)' },
        },
        required: ['command'],
      },
    });

    tools.push({
      name: 'workspace_process_start',
      description:
        'Start a long-running background command or dev server (e.g. "npm run dev", "go run .", "npm test") ' +
        'for self-verifying changes. Output is buffered and can be inspected with workspace_process_logs.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Unique name identifier for this process (e.g. "dev-server")' },
          command: { type: 'string', description: 'Shell command to execute' },
          working_dir: { type: 'string', description: 'Working directory relative to workspace root (optional)' },
          port: { type: 'integer', description: 'Port number the service is expected to use (optional)' },
        },
        required: ['name', 'command'],
      },
    });

    tools.push({
      name: 'workspace_process_status',
      description:
        'Check status of background processes started with workspace_process_start (running state, exit code, uptime, port, log count).',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Process name to check; omit to list all background processes' },
        },
      },
    });

    tools.push({
      name: 'workspace_process_logs',
      description: 'Read recent stdout/stderr output lines from a background process started with workspace_process_start.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Process name to read logs for' },
          tail: { type: 'integer', description: 'Number of recent lines to return (default 50)', default: 50 },
        },
        required: ['name'],
      },
    });

    tools.push({
      name: 'workspace_process_stop',
      description: 'Stop a running background process started with workspace_process_start.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Process name to stop' },
        },
        required: ['name'],
      },
    });
  }

  return tools;
}

// ── MIME type detection ─────────────────────────────────────────────────────

const MIME_MAP = {
  '.txt': 'text/plain', '.md': 'text/markdown', '.json': 'application/json',
  '.js': 'text/javascript', '.ts': 'text/typescript', '.py': 'text/x-python',
  '.html': 'text/html', '.css': 'text/css', '.xml': 'application/xml',
  '.yaml': 'application/yaml', '.yml': 'application/yaml',
  '.csv': 'text/csv', '.log': 'text/plain', '.sh': 'text/x-shellscript',
  '.toml': 'application/toml', '.rs': 'text/x-rust', '.go': 'text/x-go',
  '.java': 'text/x-java', '.rb': 'text/x-ruby', '.c': 'text/x-c',
  '.cpp': 'text/x-c++', '.h': 'text/x-c', '.tsx': 'text/typescript',
  '.jsx': 'text/javascript', '.sql': 'application/sql',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
};

function detectMime(filename) {
  const ext = (filename.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function isTextMime(mime) {
  return mime.startsWith('text/') || ['application/json', 'application/xml',
    'application/javascript', 'application/yaml'].includes(mime);
}

// ── MCP Server ──────────────────────────────────────────────────────────────

class McpServer {
  constructor({ wsClient, workspaceId, channelName, agentName, token, sessionId, disabledModules }) {
    this.ws = wsClient;
    this.workspaceId = workspaceId;
    this.channelName = channelName;
    this.agentName = agentName;
    this.token = token;
    this.sessionId = sessionId || null;
    this.disabledModules = disabledModules || new Set();
    this.tools = buildToolDefs(this.disabledModules);
  }

  start() {
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    rl.on('line', (line) => {
      line = line.trim();
      if (!line) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        this._write(jsonRpcError(null, -32700, 'Parse error'));
        return;
      }
      // Notifications (no id) — acknowledge but don't respond
      if (msg.id === undefined || msg.id === null) return;
      this._handleRequest(msg).catch((e) => {
        this._write(jsonRpcError(msg.id, -32603, e.message));
      });
    });
    rl.on('close', () => process.exit(0));
    this._log('MCP server started');
  }

  async _handleRequest(msg) {
    const { id, method, params } = msg;
    switch (method) {
      case 'initialize':
        this._write(jsonRpcResponse(id, {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'wwj-workspace', version: '1.0.0' },
        }));
        break;
      case 'tools/list':
        this._write(jsonRpcResponse(id, { tools: this.tools }));
        break;
      case 'tools/call':
        await this._handleToolCall(id, params || {});
        break;
      default:
        this._write(jsonRpcError(id, -32601, `Unknown method: ${method}`));
    }
  }

  async _handleToolCall(id, { name, arguments: args = {} }) {
    try {
      const result = await this._dispatch(name, args);
      this._write(jsonRpcResponse(id, result));
    } catch (e) {
      this._write(jsonRpcResponse(id, {
        content: [{ type: 'text', text: `Error: ${e.message}` }],
        isError: true,
      }));
    }
  }

  async _dispatch(name, args) {
    const text = (t) => ({ content: [{ type: 'text', text: t }] });
    const image = (data, mime) => ({ content: [{ type: 'image', data, mimeType: mime }] });

    switch (name) {

      // ── Workspace core ──

      case 'workspace_get_history': {
        const limit = args.limit || 20;
        const channel = args.channel || this.channelName;

        const messages = await this.ws.getRecentMessages(this.workspaceId, channel, this.token, limit);
        if (!messages.length) return text('No messages yet.');
        const lines = messages.map((m) => {
          const mt = m.messageType || 'chat';
          if (mt === 'status') return null;
          const sender = m.senderName || m.senderType || '';
          const content = m.content || '';
          let line = `[${sender}] ${content}`;
          if (m.attachments && m.attachments.length > 0) {
            const atts = m.attachments.map((a) =>
              `[Attached: ${a.filename || 'file'} (file_id: ${a.fileId || '?'})]`
            ).join(' ');
            line += `\n  ${atts}`;
          }
          return line;
        }).filter(Boolean);
        if (!lines.length) return text('No messages yet.');
        return text(lines.join('\n'));
      }

      case 'workspace_get_agents': {
        const data = await this.ws.getAgents(this.workspaceId, this.token);
        const agents = data.agents || data || [];
        if (!agents.length) return text('No agents connected.');
        const lines = agents.map((a) =>
          `- ${a.name} (${a.type || 'unknown'}) — ${a.status || 'unknown'}${a.role ? ` [${a.role}]` : ''}`
        );
        return text(lines.join('\n'));
      }

      case 'workspace_status': {
        await this.ws.sendMessage(this.workspaceId, this.channelName, this.token, args.status, {
          senderType: 'agent',
          senderName: this.agentName,
          messageType: 'status',
        });
        return text(`Status updated: ${args.status}`);
      }

      // ── Files ──

      case 'workspace_list_files': {
        const data = await this.ws.listFiles(this.workspaceId, this.token, { limit: 50, offset: 0 });
        const files = data.files || data || [];
        if (!files.length) return text('No files shared yet.');
        const lines = files.map((f) => {
          const size = f.size ? `${(f.size / 1024).toFixed(1)}KB` : '?';
          return `- ${f.filename || f.name} (id: ${f.id}, ${size}, by ${f.uploaded_by || f.source || 'unknown'})`;
        });
        return text(lines.join('\n'));
      }

      case 'workspace_read_file': {
        const info = await this.ws.getFileInfo(this.token, args.file_id);
        const buf = await this.ws.readFile(this.workspaceId, this.token, args.file_id);
        const mime = info.content_type || 'application/octet-stream';
        if (mime.startsWith('image/')) {
          const b64 = Buffer.isBuffer(buf) ? buf.toString('base64') : buf;
          return image(b64, mime);
        }
        // Try to decode as text
        const str = Buffer.isBuffer(buf) ? buf.toString('utf-8') : String(buf);
        return text(str);
      }

      case 'workspace_write_file': {
        const mime = args.content_type || detectMime(args.filename);
        let b64;
        if (isTextMime(mime)) {
          b64 = Buffer.from(args.content, 'utf-8').toString('base64');
        } else {
          b64 = args.content; // assume already base64
        }
        const result = await this.ws.uploadFile(this.workspaceId, this.token, args.filename, b64, {
          contentType: mime,
          source: `52hz:${this.agentName}`,
          channelName: this.channelName,
        });
        const fileId = result.id || result.file_id || 'unknown';
        return text(`File written: ${args.filename} (id: ${fileId})`);
      }

      case 'workspace_delete_file': {
        await this.ws.deleteFile(this.workspaceId, this.token, args.file_id);
        return text(`File deleted: ${args.file_id}`);
      }

      // ── Browser ──

      case 'tunnel_expose': {
        const port = args.port;
        if (!port) throw new Error('port is required');

        if (_activeTunnels[port]) {
          return text(`Tunnel already open for port ${port}: ${_activeTunnels[port].url}`);
        }

        // Check cloudflared is available
        let cfBin;
        try {
          cfBin = execSync('which cloudflared 2>/dev/null || echo ""', { encoding: 'utf-8' }).trim();
        } catch {}
        if (!cfBin) {
          return text(
            'Error: cloudflared is not installed. Install it:\n' +
            '  macOS:  brew install cloudflared\n' +
            '  Linux:  curl -fsSL https://github.com/cloudflare/cloudflared/' +
            'releases/latest/download/cloudflared-linux-amd64 ' +
            '-o /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared'
          );
        }

        // Pre-flight: check port is listening
        const portOpen = await new Promise((resolve) => {
          const sock = new net.Socket();
          sock.setTimeout(2000);
          sock.on('connect', () => { sock.destroy(); resolve(true); });
          sock.on('error', () => resolve(false));
          sock.on('timeout', () => { sock.destroy(); resolve(false); });
          sock.connect(port, 'localhost');
        });
        if (!portOpen) {
          return text(`Error: nothing is listening on localhost:${port}. Start a server on that port first.`);
        }

        // Start cloudflared
        const proc = spawnChild('cloudflared', ['tunnel', '--url', `http://localhost:${port}`], {
          stdio: ['ignore', 'pipe', 'pipe'],
          detached: true,
        });

        // Wait for URL from stderr (cloudflared logs the URL there)
        const url = await new Promise((resolve, reject) => {
          const urlRe = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
          let buf = '';
          const timeout = setTimeout(() => {
            proc.kill();
            reject(new Error('cloudflared did not produce a URL within 20 seconds'));
          }, 20000);

          const onData = (chunk) => {
            buf += chunk.toString();
            const match = buf.match(urlRe);
            if (match) {
              clearTimeout(timeout);
              proc.stderr.removeListener('data', onData);
              resolve(match[0]);
            }
          };
          proc.stderr.on('data', onData);
          proc.on('exit', (code) => {
            clearTimeout(timeout);
            reject(new Error(`cloudflared exited with code ${code}: ${buf.slice(0, 200)}`));
          });
        });

        _activeTunnels[port] = { proc, url };
        proc.unref(); // don't block MCP server exit
        return text(`Tunnel open: localhost:${port} → ${url}`);
      }

      case 'tunnel_close': {
        const port = args.port;
        const tunnel = _activeTunnels[port];
        if (!tunnel) return text(`No tunnel open for port ${port}`);
        try { tunnel.proc.kill(); } catch {}
        delete _activeTunnels[port];
        return text(`Tunnel closed for port ${port}`);
      }

      case 'tunnel_list': {
        const ports = Object.keys(_activeTunnels);
        if (!ports.length) return text('No active tunnels.');
        const lines = ports.map((p) => {
          const t = _activeTunnels[p];
          const running = t.proc && t.proc.exitCode === null;
          return `- localhost:${p} → ${t.url} (${running ? 'running' : 'stopped'})`;
        });
        return text(lines.join('\n'));
      }


      case 'workspace_terminal_execute': {
        const res = await this.ws.executeTerminalCommand(
          this.workspaceId,
          {
            command: args.command,
            workingDir: args.working_dir,
            agentName: this.agentName,
            approvalId: args.approval_id,
          },
          this.token
        );
        if (res.status === 'approval_required') {
          return text(
            `[APPROVAL REQUIRED] Command "${args.command}" requires human approval before execution.\n` +
            `Approval ID: ${res.approval_id}\n` +
            `Risk Level: ${res.risk}\n` +
            `Reason: ${res.reason}\n` +
            `Please ask the human to click Approve in the 52hzAgents desktop workspace.`
          );
        }
        if (res.status === 'denied') {
          return text(`[EXECUTION DENIED] Command blocked by workspace security policy.\nReason: ${res.reason}`);
        }
        return text(`[COMMAND EXECUTED (exit code: ${res.exit_code || 0})]\n${res.output || '(No output)'}`);
      }

      // ── Process & Dev Server Management ──

      case 'workspace_process_start': {
        const pName = String(args.name || '').trim();
        if (!pName) throw new Error('Missing process name');
        const cmd = String(args.command || '').trim();
        if (!cmd) throw new Error('Missing command');
        if (_activeProcesses[pName] && _activeProcesses[pName].running) {
          return text(`Process "${pName}" is already running (PID: ${_activeProcesses[pName].pid}). Use workspace_process_stop first if you want to restart it.`);
        }
        const path = require('path');
        const cwd = args.working_dir ? path.resolve(process.cwd(), args.working_dir) : process.cwd();
        const env = { ...process.env };
        if (args.port) env.PORT = String(args.port);
        const child = spawnChild(cmd, {
          shell: true,
          cwd,
          env,
          windowsHide: true,
        });
        const record = {
          name: pName,
          command: cmd,
          pid: child.pid,
          port: args.port || null,
          startTime: Date.now(),
          running: true,
          exitCode: null,
          signal: null,
          proc: child,
          logs: [],
        };
        const appendLog = (data) => {
          const lines = String(data).split('\n');
          for (const line of lines) {
            if (line.length > 0) {
              record.logs.push(`[${new Date().toISOString().slice(11, 19)}] ${line}`);
              if (record.logs.length > 1000) record.logs.shift();
            }
          }
        };
        if (child.stdout) child.stdout.on('data', appendLog);
        if (child.stderr) child.stderr.on('data', appendLog);
        child.on('exit', (code, sig) => {
          record.running = false;
          record.exitCode = code;
          record.signal = sig;
          appendLog(`[Process exited with code ${code}${sig ? ` (${sig})` : ''}]`);
        });
        child.on('error', (err) => {
          record.running = false;
          appendLog(`[Process error: ${err.message}]`);
        });
        _activeProcesses[pName] = record;
        return text(
          `Process "${pName}" started in background (PID: ${child.pid}${args.port ? `, PORT: ${args.port}` : ''}).\n` +
          `Use workspace_process_logs(name: "${pName}") to inspect output, and workspace_process_stop(name: "${pName}") when finished.`
        );
      }

      case 'workspace_process_status': {
        const pName = args.name ? String(args.name).trim() : null;
        if (pName) {
          const p = _activeProcesses[pName];
          if (!p) return text(`No process found with name "${pName}".`);
          const uptime = p.running ? `${Math.round((Date.now() - p.startTime) / 1000)}s` : 'stopped';
          return text(JSON.stringify({
            name: p.name,
            running: p.running,
            pid: p.pid,
            port: p.port,
            uptime,
            exitCode: p.exitCode,
            logLines: p.logs.length,
          }, null, 2));
        }
        const keys = Object.keys(_activeProcesses);
        if (keys.length === 0) return text('No background processes have been started.');
        const list = keys.map((k) => {
          const p = _activeProcesses[k];
          const uptime = p.running ? `${Math.round((Date.now() - p.startTime) / 1000)}s` : 'stopped';
          return `${p.name}: ${p.running ? 'RUNNING' : 'STOPPED'} (PID ${p.pid}, uptime ${uptime}${p.port ? `, port ${p.port}` : ''}, ${p.logs.length} logs)`;
        });
        return text(`Active background processes:\n` + list.join('\n'));
      }

      case 'workspace_process_logs': {
        const pName = String(args.name || '').trim();
        const p = _activeProcesses[pName];
        if (!p) return text(`No process found with name "${pName}".`);
        const tail = Number(args.tail) > 0 ? Number(args.tail) : 50;
        const slice = p.logs.slice(-tail);
        return text(slice.length > 0 ? slice.join('\n') : '(No log output yet)');
      }

      case 'workspace_process_stop': {
        const pName = String(args.name || '').trim();
        const p = _activeProcesses[pName];
        if (!p) return text(`No process found with name "${pName}".`);
        if (!p.running) return text(`Process "${pName}" is already stopped (exit code: ${p.exitCode}).`);
        try {
          if (process.platform === 'win32') {
            execSync(`taskkill /F /T /PID ${p.pid}`, { stdio: 'ignore', windowsHide: true });
          } else {
            p.proc.kill('SIGTERM');
          }
        } catch {
          try { p.proc.kill('SIGKILL'); } catch {}
        }
        p.running = false;
        return text(`Process "${pName}" (PID ${p.pid}) stopped successfully.`);
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  _write(json) {
    process.stdout.write(json + '\n');
  }

  _log(msg) {
    process.stderr.write(`[mcp] ${msg}\n`);
  }
}

// ── JSON-RPC helpers ────────────────────────────────────────────────────────

function jsonRpcResponse(id, result) {
  return JSON.stringify({ jsonrpc: '2.0', id, result });
}

function jsonRpcError(id, code, message) {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });
}

// ── Entry point (called from cli.js) ────────────────────────────────────────

function runMcpServer(opts) {
  const wsClient = new WorkspaceClient(opts.endpoint);
  const server = new McpServer({
    wsClient,
    workspaceId: opts.workspaceId,
    channelName: opts.channelName,
    agentName: opts.agentName,
    token: opts.token,
    sessionId: opts.sessionId,
    disabledModules: opts.disabledModules,
  });
  server.start();
}

module.exports = { McpServer, runMcpServer, buildToolDefs };
