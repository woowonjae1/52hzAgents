'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execSync, execFileSync, execFile } = require('child_process');
const os = require('os');
const { WorkspaceClient } = require('./workspace-client');
const { getEnhancedEnv, whichBinary, IS_WINDOWS, defaultAgentWorkdir } = require('./paths');
const { AuthDiscovery } = require('./auth-discovery');

// Local-only HTTP server so the (browser-based) frontend can offer a real
// folder picker for "Open Folder" threads. A browser can never learn a real
// absolute filesystem path on its own, but wwj runs on the actual machine
// and can list real paths. Bound to 127.0.0.1 only: this must
// never be reachable from another host on the network.
const BROWSE_SERVER_PORT = Number(process.env.WWJ_BROWSE_PORT) || 47893;

/**
 * Agent process lifecycle manager.
 *
 * Spawns agent subprocesses, monitors them with auto-restart + backoff,
 * writes status to disk, processes commands from daemon.cmd, and handles
 * graceful shutdown.
 *
 * Compatible with the Python SDK's daemon — reads the same config files,
 * writes the same status format, and supports the same command protocol.
 */
class Daemon {
  constructor(config, envManager, registry) {
    this.config = config;
    this.envManager = envManager;
    this.registry = registry;

    // State
    this._processes = {};     // agentName → { proc, state, restarts, startedAt, lastError }
    this._adapters = {};      // agentName → adapter instance
    this._stoppedAgents = new Set();
    this._shuttingDown = false;
    this._statusInterval = null;
    this._cmdInterval = null;
    this._reloadInFlight = null;  // serialize concurrent _reload() calls
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Start the supervisor and block until shutdown.
   *
   * Agents do NOT come up here just because they exist in the config. The
   * desktop and web apps open with every agent Offline and the user picks
   * which ones to connect; a daemon that silently relaunched the whole roster
   * on every `wwj up` made that impossible. Opt an agent in with
   * `autostart: true` in its config entry.
   */
  async start() {
    // Auto-discover local API keys and environment credentials on startup
    try {
      if (this.envManager) {
        const discovery = new AuthDiscovery();
        const res = discovery.importToAgents(this.envManager);
        if (res && res.keysFound > 0) {
          console.log(`[wwj] Auth discovery: Identified ${res.keysFound} credentials, configured for ${res.agentsUpdated} agents.`);
        }
      }
    } catch (e) {}

    const allAgents = this.config.getAgents();
    const agents = allAgents.filter((a) => this._shouldAutostart(a));
    const idle = allAgents.length - agents.length;

    // Install signal handlers
    const shutdown = () => this.stop();
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
    if (!IS_WINDOWS && process.on) {
      try { process.on('SIGHUP', () => this._reload()); } catch {}
    }

    // Crash guards. A bug in one adapter — a rejected fire-and-forget promise,
    // an EBADF from a double fs.closeSync in a child-process callback, a throw
    // inside a stream/'exit' handler — must NEVER take down the whole daemon
    // and every other agent with it. Node ≥15 terminates the process on an
    // unhandled rejection by default, so without these the daemon silently
    // dies and the launcher shows "Daemon stopped". Log loudly, keep
    // supervising; per-agent failures are already isolated in _adapterLoop.
    if (!this._crashGuardsInstalled) {
      this._crashGuardsInstalled = true;
      process.on('unhandledRejection', (reason) => {
        const msg = reason && reason.stack ? reason.stack : String(reason);
        this._log(`UNHANDLED REJECTION (daemon kept alive): ${msg}`);
      });
      process.on('uncaughtException', (err) => {
        const msg = err && err.stack ? err.stack : String(err);
        this._log(`UNCAUGHT EXCEPTION (daemon kept alive): ${msg}`);
      });
    }

    // Write PID file
    this._writePid();

    // Periodic status (heavy: JSON serialize + write) every 5s.
    this._statusInterval = setInterval(() => {
      this._writeStatus();
    }, 5000);

    // Command file poll (cheap: existsSync on a tiny file) every 200ms so
    // start/stop/restart from the launcher feels responsive. With a 5s
    // combined interval, users saw up to 5s before the daemon even noticed
    // a Stop click — this was especially painful on Windows where there's
    // no SIGHUP shortcut and Stop landed near the end of a tick.
    this._cmdInterval = setInterval(() => {
      this._processCommands();
    }, 200);

    // Watch config file for hot-reload
    this._watchConfig();

    this._startBrowseServer();

    this._writeStatus();
    // Seeded from EVERY configured agent, not just the autostarted ones —
    // _reloadUnsafe launches whatever it sees as newly added, so an idle agent
    // missing from this set would get started by the next config reload.
    this._cachedAgentNames = new Set(allAgents.map(a => a.name));
    this._cachedAgentConfigs = {};
    for (const a of allAgents) this._cachedAgentConfigs[a.name] = this._agentConfigFingerprint(a);

    if (idle > 0) {
      this._log(`${idle} agent(s) left idle (no autostart) — waiting for a start/restart command.`);
    }

    // Parallel Async Warm-up Pool: launch the autostart agents concurrently
    // instead of serially.
    this._log(`Launching ${agents.length} agent(s) in parallel warm-up pool...`);
    await Promise.allSettled(agents.map(agent => Promise.resolve(this._launchAgent(agent))));

    this._log(`Daemon started with ${agents.length} agent(s) fully initialized in parallel`);

    // Block until shutdown
    await new Promise((resolve) => {
      this._shutdownResolve = resolve;
    });
  }

  /**
   * Should this agent come up on its own when the daemon boots?
   *
   * Default is no — the workspace UI is the switch. `WWJ_AUTOSTART_AGENTS=all`
   * restores the pre-opt-in behaviour for headless setups that relied on it.
   */
  _shouldAutostart(agent) {
    if (String(process.env.WWJ_AUTOSTART_AGENTS || '').toLowerCase() === 'all') return true;
    return agent.autostart === true;
  }

  /** Is this agent currently supervised (adapter loop or child process)? */
  _isActive(name) {
    return Boolean((this._adapters && this._adapters[name]) || this._processes[name]);
  }

  /**
   * Gracefully stop all agents and exit.
   */
  async stop() {
    if (this._shuttingDown) return;
    this._shuttingDown = true;
    this._log('Shutting down...');

    if (this._statusInterval) clearInterval(this._statusInterval);
    if (this._cmdInterval) clearInterval(this._cmdInterval);
    if (this._configWatcher) { try { this._configWatcher.close(); } catch {} }
    if (this._browseServer) { try { this._browseServer.close(); } catch {} }

    // Kill all child processes
    const kills = Object.keys(this._processes).map((name) =>
      this._killAgent(name, 5000)
    );
    await Promise.all(kills);

    this._writeStatus();
    this._cleanupPid();
    this._log('Daemon stopped');

    if (this._shutdownResolve) this._shutdownResolve();
  }

  /**
   * Stop a single agent by name.
   */
  async stopAgent(agentName) {
    this._stoppedAgents.add(agentName);
    // Mark state as stopped immediately
    if (this._processes[agentName]) {
      this._processes[agentName].state = 'stopped';
    }
    this._writeStatus();
    // Stop the adapter directly if running
    if (this._adapters && this._adapters[agentName]) {
      this._adapters[agentName].stop();
    }
    await this._killAgent(agentName, 5000);
    // Wait for adapter loop to actually exit
    for (let i = 0; i < 10; i++) {
      if (!this._adapters || !this._adapters[agentName]) break;
      await new Promise(r => setTimeout(r, 500));
    }
    // Force-clear the adapter slot if it's still hanging. Without this,
    // a hung adapter.run() promise prevents the slot from ever being
    // released, and subsequent start/restart commands see "already running".
    if (this._adapters && this._adapters[agentName]) {
      this._log(`WARNING: ${agentName} adapter did not exit after stop — force-releasing slot`);
      try { this._adapters[agentName].stop(); } catch {}
      delete this._adapters[agentName];
    }
    this._writeStatus();
  }

  /**
   * Restart a single agent by name.
   */
  async restartAgent(agentName) {
    // Set state to 'starting' immediately so UI never sees 'stopped' during restart
    if (this._processes[agentName]) {
      this._processes[agentName].state = 'starting';
      this._writeStatus();
    }

    await this.stopAgent(agentName);

    // stopAgent only waits 5s for `_adapters[name]` to disappear, but
    // graceful adapter shutdown can take longer (control-poller cleanup,
    // disconnect, in-flight CLI subprocess kill). If the adapter is still
    // there when we reach _launchAgent, the duplicate-launch guard bails
    // and the agent stays stuck in 'stopped'. Wait up to 20s so the
    // launch sees a clean slate.
    for (let i = 0; i < 40; i++) {
      if (!this._adapters || !this._adapters[agentName]) break;
      await new Promise(r => setTimeout(r, 500));
    }

    this._stoppedAgents.delete(agentName);

    // Reload config in case it changed
    this.config.load();

    const agent = this.config.getAgent(agentName);
    if (agent) {
      this._launchAgent(agent);
      this._writeStatus();
    }
  }

  /**
   * Get current status of all agents.
   */
  getStatus() {
    const result = {};
    for (const [name, info] of Object.entries(this._processes)) {
      result[name] = {
        state: info.state,
        type: info.type || 'unknown',
        network: info.network || '(local)',
        restarts: info.restarts,
        started_at: info.startedAt || null,
        last_error: info.lastError || null,
        error_reason: info.errorReason || null,
      };
    }
    return result;
  }

  // ---------------------------------------------------------------------------
  // Daemonize — launch as background process
  // ---------------------------------------------------------------------------

  /**
   * Launch the daemon as a background process.
   * The parent process prints info and exits; the child runs `start()`.
   * @param {string[]} foregroundArgs - CLI args for the foreground child process
   */
  static daemonize(configDir, foregroundArgs, execPath) {
    const logFile = path.join(configDir, 'daemon.log');
    const pidFile = path.join(configDir, 'daemon.pid');
    const bin = execPath || process.execPath;

    fs.mkdirSync(configDir, { recursive: true });

    // Refuse to start if an existing daemon is already running.
    // Without this check, repeated `wwj up` invocations would spawn
    // multiple daemons that each process the same message → duplicate
    // bot replies. Check BOTH the pid file and the status file (a live daemon
    // rewrites the latter every 5s with its own pid): a clobbered/stale pid
    // file must not let a duplicate slip past this guard.
    const existingPid = Daemon.runningDaemonPid(configDir);
    if (existingPid) {
      console.error(`Daemon already running (PID ${existingPid}).`);
      console.error(`Run 'wwj down' first, or 'wwj status' to check.`);
      process.exit(1);
    }
    // Stale pid file — clean up before spawning fresh
    if (Daemon._readPid(pidFile)) {
      try { fs.unlinkSync(pidFile); } catch {}
    }

    const logFd = fs.openSync(logFile, 'a');

    // Build env with enhanced PATH (ensures node/npm are findable)
    const env = getEnhancedEnv();
    // Ensure the directory containing the node binary is on PATH
    const nodeBinDir = path.dirname(bin);
    if (env.PATH && !env.PATH.includes(nodeBinDir)) {
      env.PATH = nodeBinDir + path.delimiter + env.PATH;
    }

    const opts = {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env,
      cwd: configDir,
    };
    if (IS_WINDOWS) opts.windowsHide = true;

    const proc = spawn(bin, foregroundArgs, opts);
    proc.unref();
    fs.writeFileSync(pidFile, String(proc.pid), 'utf-8');

    // Give child a moment to start before closing the log fd
    setTimeout(() => {
      try { fs.closeSync(logFd); } catch {}
    }, 1000);

    console.log(`Daemon started (PID ${proc.pid})`);
    console.log(`Logs: ${logFile}`);
    console.log('Stop: wwj down');
  }

  /**
   * Stop a running daemon by reading PID file and sending signal.
   * @returns {boolean} true if stopped
   */
  static stopDaemon(configDir) {
    const pidFile = path.join(configDir, 'daemon.pid');
    const statusFile = path.join(configDir, 'daemon.status.json');

    // Resolve the REAL running daemon(s) from BOTH the pid file and the status
    // file. A live daemon rewrites the status file every 5s with its own pid,
    // so when the pid file is stale/clobbered the status file is the only
    // record of the actual process. The old code trusted only the pid file:
    // `wwj down` would signal a dead pid, delete the files, report "Daemon
    // stopped", and leave the real daemon orphaned — which then blocked every
    // subsequent `wwj up` ("already running") and kept its agents wedged.
    const pids = Daemon._liveDaemonPids(configDir);

    // SIGTERM every distinct live pid.
    for (const pid of pids) {
      try {
        if (IS_WINDOWS) {
          execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore', timeout: 5000, windowsHide: true });
        } else {
          process.kill(pid, 'SIGTERM');
        }
      } catch {}
    }

    // Wait briefly, then SIGKILL any survivor that ignored SIGTERM (this is
    // what today's zombie required — a foreground daemon that didn't exit on
    // SIGTERM).
    for (const pid of pids) {
      let alive = Daemon._isAlive(pid);
      for (let i = 0; alive && i < 5; i++) {
        execSync(IS_WINDOWS ? 'ping -n 2 127.0.0.1 >nul' : 'sleep 0.5', {
          stdio: 'ignore', timeout: 5000, windowsHide: true,
        });
        alive = Daemon._isAlive(pid);
      }
      if (alive) {
        try {
          if (IS_WINDOWS) {
            execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore', timeout: 5000, windowsHide: true });
          } else {
            process.kill(pid, 'SIGKILL');
          }
        } catch {}
      }
    }

    // Always clear BOTH sources of truth so a fresh `wwj up` starts clean.
    try { fs.unlinkSync(pidFile); } catch {}
    try { fs.unlinkSync(statusFile); } catch {}

    return pids.length > 0;
  }

  /**
   * Read daemon PID, returning null if not running.
   */
  static readDaemonPid(configDir) {
    const pidFile = path.join(configDir, 'daemon.pid');
    const statusFile = path.join(configDir, 'daemon.status.json');
    const pid = Daemon._readPid(pidFile);
    if (pid && Daemon._isAlive(pid)) return pid;

    // pid file missing or stale — fall back to the status file so `wwj status`
    // reports the SAME live daemon the `wwj up` singleton guard detects.
    // Otherwise status says "not running" (dead pid file) while up refuses
    // ("already running", from the status file) — the exact contradiction that
    // hid today's orphaned daemon.
    const live = Daemon.runningDaemonPid(configDir);
    if (live) return live;

    Daemon._cleanupStaleDaemonFiles(pidFile, statusFile);
    return null;
  }

  // ---------------------------------------------------------------------------
  // Internal — agent launch
  // ---------------------------------------------------------------------------

  _launchAgent(agentCfg) {
    const name = agentCfg.name;
    const type = agentCfg.type || 'openclaw';

    // Prevent duplicate launches — if an adapter is already running, skip
    if (this._adapters && this._adapters[name]) {
      this._log(`${name} already running, skipping duplicate launch`);
      return;
    }

    this._stoppedAgents.delete(name);

    const info = {
      type,
      network: agentCfg.network || '(local)',
      state: 'starting',
      restarts: 0,
      startedAt: null,
      lastError: null,
      // Structured failure reason (health-status REASON) paired with lastError,
      // so the UI/TUI can classify "why" without parsing the message.
      errorReason: null,
      proc: null,
      _backoff: 2,
    };
    this._processes[name] = info;

    // Workspace-connected agents use the adapter loop (poll + CLI per message).
    // Local-only agents use the spawn loop (long-running child process).
    const network = agentCfg.network
      ? this.config.getNetworks().find(
          (n) => n.slug === agentCfg.network || n.id === agentCfg.network
        )
      : null;

    if (network) {
      this._adapterLoop(name, agentCfg, info, network);
    } else {
      // No workspace connected — agent is running locally
      info.state = 'running';
      info.network = '(local)';
      this._writeStatus();
      this._log(`${name} running (local only, no workspace connected)`);
    }
  }

  async _spawnLoop(name, agentCfg, info) {
    const cmd = this._getLaunchCommand(agentCfg);
    if (!cmd) {
      info.state = 'running';
      info.startedAt = new Date().toISOString();
      this._log(`${name} registered (no launch command for ${agentCfg.type})`);
      return;
    }

    const env = this._buildAgentEnv(agentCfg);
    const cwd = agentCfg.path || undefined;

    while (!this._shuttingDown && !this._stoppedAgents.has(name)) {
      try {
        info.state = 'starting';
        this._writeStatus();

        this._log(`${name} launching: ${cmd.join(' ')}`);
        const proc = this._spawnAgent(cmd, { env, cwd });
        info.proc = proc;
        info.state = 'running';
        info.startedAt = new Date().toISOString();
        this._writeStatus();
        this._log(`${name} running (PID ${proc.pid})`);

        // Stream output to log
        if (proc.stdout) {
          proc.stdout.on('data', (chunk) => {
            const lines = chunk.toString().split('\n').filter(Boolean);
            for (const line of lines) {
              this._log(`[${name}] ${line}`);
            }
          });
        }

        const exitCode = await new Promise((resolve) => {
          proc.on('exit', (code) => resolve(code));
          proc.on('error', (err) => {
            this._log(`${name} spawn error: ${err.message}`);
            resolve(1);
          });
        });

        info.proc = null;

        if (this._stoppedAgents.has(name)) {
          this._log(`${name} was stopped, not restarting`);
          break;
        }

        if (exitCode === 0) {
          this._log(`${name} exited cleanly`);
          break;
        }

        throw new Error(`Process exited with code ${exitCode}`);
      } catch (err) {
        if (this._stoppedAgents.has(name) || this._shuttingDown) break;

        info.restarts++;
        info.state = 'error';
        info.lastError = (err.message || String(err)).slice(0, 200);
        this._writeStatus();

        if (info.restarts >= 10) {
          this._log(`${name} crashed ${info.restarts} times, giving up. Fix the issue and restart manually.`);
          info.state = 'stopped';
          this._writeStatus();
          break;
        }

        this._log(`${name} crashed: ${info.lastError}, restarting in ${info._backoff}s (attempt ${info.restarts})`);
        await this._sleep(info._backoff * 1000);
        info._backoff = Math.min(info._backoff * 2, 60);
      }
    }

    info.state = 'stopped';
    this._writeStatus();
  }

  // ---------------------------------------------------------------------------
  // Internal — adapter loop (workspace-connected agents)
  // ---------------------------------------------------------------------------

  /**
   * Apply a live status update reported by a running adapter (join/heartbeat
   * health). A genuine failure reason → state 'error' + redacted last_error so
   * the Agents list / TUI show the real cause; a null reason → recovered, clear
   * the error. Ignored once the agent is stopping (a user stop must win).
   */
  _applyAdapterStatus(name, info, update) {
    if (!update || this._shuttingDown || this._stoppedAgents.has(name)) return;
    const { isErrorReason, redactDiagnostic } = require('./adapters/health-status');
    const reason = update.reason || null;
    if (reason && isErrorReason(reason)) {
      info.state = 'error';
      info.errorReason = reason;
      info.lastError = redactDiagnostic(update.message || reason);
    } else {
      // Recovered / healthy again — clear any prior connectivity error.
      if (info.state === 'error') info.state = 'running';
      info.errorReason = null;
      info.lastError = null;
    }
    this._writeStatus();
  }

  async _adapterLoop(name, agentCfg, info, network) {
    const { createAdapter } = require('./adapters');
    const { skillsToDisabledModules } = require('./skill-catalog');
    const { redactDiagnostic } = require('./adapters/health-status');
    const agentType = agentCfg.type || 'openclaw';
    const endpoint = network.endpoint || process.env.WWJ_WORKSPACE_ENDPOINT || process.env.WWJ_ENDPOINT || 'http://localhost:8000';

    let adapter;
    try {
      adapter = createAdapter(agentType, {
        // Networks created via the launcher can be persisted with id: null
        // (the workspace service returns only a slug). The server identifies
        // a workspace by its slug — the same value the web UI uses in its URL —
        // so fall back to it. Joining with a null id makes every poll/heartbeat
        // fail "Network not found", which spins the adapter in an error loop.
        workspaceId: network.id || network.slug,
        channelName: 'general',
        token: network.token,
        agentName: name,
        endpoint,
        agentType,
        openclawAgentId: agentCfg.openclaw_agent_id || 'main',
        disabledModules: skillsToDisabledModules(agentCfg.skills),
        agentEnv: this._buildAgentEnv(agentCfg),
        // Always give the agent a real, writable working directory. Without an
        // explicit `path`, adapters used to fall back to process.cwd(), which on
        // a packaged Windows launcher is C:\WINDOWS\system32 — so writing
        // .claude/skills there failed with EPERM. Root it under ~/.wwj.
        workingDir: agentCfg.path || defaultAgentWorkdir(name),
        toolMode: agentCfg.tool_mode || 'skills',
        // Generic runtime (type 'custom'): the command the user configured is
        // the whole definition of what this agent runs.
        customCommand: agentCfg.command,
        customArgs: agentCfg.args,
        customTimeoutMs: agentCfg.timeout_ms,
        // Live runtime/connectivity status → daemon.status.json (Agents list/TUI).
        onStatus: (update) => this._applyAdapterStatus(name, info, update),
      });
    } catch (e) {
      // A construction failure (e.g. unknown agent type in this core) is a hard
      // error with a real cause — surface it (redacted), do not pretend stopped.
      info.state = 'error';
      info.errorReason = 'adapter_crashed';
      info.lastError = redactDiagnostic(e.message || String(e));
      this._log(`${name} failed to create ${agentType} adapter: ${info.lastError}`);
      this._writeStatus();
      return;
    }

    // Preflight: when the agent's runtime binary is genuinely missing, surface a
    // precise reason ('runtime_missing') and DO NOT join the workspace — there is
    // no point spinning a join/poll loop that can never run the CLI. Adapters
    // that don't override preflight() always pass.
    try {
      const pf =
        typeof adapter.preflight === 'function' ? adapter.preflight() : null;
      if (pf && pf.ok === false) {
        info.state = 'error';
        info.errorReason = pf.reason || 'runtime_missing';
        info.lastError = redactDiagnostic(pf.message || 'runtime not available');
        this._writeStatus();
        this._log(`${name} preflight failed (${info.errorReason}): ${info.lastError}`);
        return;
      }
    } catch (e) {
      this._log(`${name} preflight error (ignored, continuing): ${e.message}`);
    }

    // Store adapter reference for stop and duplicate detection
    this._adapters[name] = adapter;

    info.state = 'running';
    info.startedAt = new Date().toISOString();
    info.lastError = null;
    info.errorReason = null;
    this._writeStatus();
    this._log(`${name} adapter online → ${network.slug} (type: ${agentType})`);

    try {
      // Run adapter poll loop — stops when adapter.stop() is called
      // or when the daemon shuts down
      const checkStop = setInterval(() => {
        if (this._shuttingDown || this._stoppedAgents.has(name)) {
          adapter.stop();
          clearInterval(checkStop);
        }
      }, 1000);

      await adapter.run();
      clearInterval(checkStop);
    } catch (e) {
      info.errorReason = info.errorReason || 'adapter_crashed';
      info.lastError = redactDiagnostic((e.message || String(e)).slice(0, 200));
      this._log(`${name} adapter error: ${info.lastError}`);
    }

    delete this._adapters[name];

    // Final state: a clean stop (user stop / daemon shutdown) is NEVER an error.
    // A terminal failure recorded by the adapter (join/heartbeat/session-revoked)
    // or a crash surfaces as 'error' with its classified, redacted reason.
    const userStopped =
      this._shuttingDown ||
      this._stoppedAgents.has(name) ||
      (typeof adapter.wasStopRequested === 'function' && adapter.wasStopRequested());
    if (userStopped) {
      info.state = 'stopped';
      info.lastError = null;
      info.errorReason = null;
    } else {
      const exit =
        (typeof adapter.getExitInfo === 'function' && adapter.getExitInfo()) ||
        null;
      if (exit && exit.reason) {
        info.state = 'error';
        info.errorReason = exit.reason;
        info.lastError = redactDiagnostic(exit.message || exit.reason);
      } else if (info.errorReason) {
        // A crash, or a live error report that never recovered — keep it visible.
        info.state = 'error';
      } else {
        info.state = 'error';
        info.errorReason = 'adapter_crashed';
        info.lastError = redactDiagnostic('Adapter polling loop exited unexpectedly');
      }
    }
    this._writeStatus();
    this._log(`${name} adapter stopped (state: ${info.state})`);

    /*
      SUPERVISION. A workspace adapter that exits on its own used to stay dead
      until someone pressed Reconnect: local agents had `_spawnLoop` with
      restart + backoff, this path had nothing. Now any exit that was not asked
      for is restarted with backoff (5s doubling to 5 min; reset after 10 min of
      healthy running), EXCEPT a revoked session -- that is another client
      holding this agent name, and restarting would make the two fight.
    */
    const revoked = info.errorReason === 'session_revoked';
    if (!userStopped && !revoked && !this._shuttingDown) {
      const ranMs = info.startedAt ? Date.now() - Date.parse(info.startedAt) : 0;
      info.restartCount = ranMs > 10 * 60 * 1000 ? 0 : (info.restartCount || 0);
      const delay = Math.min(5000 * 2 ** info.restartCount, 5 * 60 * 1000);
      info.restartCount++;
      this._log(`${name} adapter will restart in ${Math.round(delay / 1000)}s (attempt ${info.restartCount})`);
      setTimeout(() => {
        if (this._shuttingDown || this._stoppedAgents.has(name) || this._adapters[name]) return;
        this._adapterLoop(name, agentCfg, info, network);
      }, delay).unref?.();
    }
  }

  // NOTE: Adapter-specific message handling (openclaw, claude, codex)
  // has been moved to src/adapters/. The daemon delegates via createAdapter().

  _resolveAgentBinary(agentCfg) {
    const entry = this.registry.getEntry(agentCfg.type);
    let binary = (entry && entry.install && entry.install.binary);
    if (!binary) {
      const knownBinaries = {
        openclaw: 'openclaw', claude: 'claude', codex: 'codex',
        goose: 'goose', gemini: 'gemini',
      };
      binary = knownBinaries[agentCfg.type];
    }
    return binary || null;
  }

  // ---------------------------------------------------------------------------
  // Internal — spawn loop (local-only agents)
  // ---------------------------------------------------------------------------

  _spawnAgent(cmd, opts) {
    const [binary, ...args] = cmd;
    const spawnOpts = {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: getEnhancedEnv(opts.env),
      cwd: opts.cwd,
    };

    if (IS_WINDOWS) {
      // On Windows, always use shell so .cmd/.ps1 shims on PATH are found
      // Use cmd /c with chcp 65001 to force UTF-8 output (fixes GBK garbled text)
      spawnOpts.shell = true;
      spawnOpts.windowsHide = true;
    }

    const proc = spawn(binary, args, spawnOpts);

    // Force UTF-8 decoding on stdout/stderr
    if (proc.stdout) proc.stdout.setEncoding('utf-8');
    if (proc.stderr) proc.stderr.setEncoding('utf-8');

    // Merge stderr into stdout handler
    if (proc.stderr) {
      proc.stderr.on('data', (chunk) => {
        if (proc.stdout) proc.stdout.emit('data', chunk);
      });
    }

    return proc;
  }

  _getLaunchCommand(agentCfg) {
    const binary = this._resolveAgentBinary(agentCfg);
    if (!binary) return null;

    const entry = this.registry.getEntry(agentCfg.type);
    const args = [];

    // Add launch args from registry
    if (entry && entry.launch && entry.launch.args) {
      for (const arg of entry.launch.args) {
        args.push(arg.replace(/\{agent_name\}/g, agentCfg.name));
      }
    }

    // Built-in launch profiles for local-only agents
    if (!args.length) {
      const type = agentCfg.type || '';
      if (type === 'claude') {
        args.push('--print');
      } else if (type === 'codex') {
        args.push('--quiet');
      }
    }

    return [binary, ...args];
  }

  _buildAgentEnv(agentCfg) {
    const type = agentCfg.type || 'openclaw';
    const saved = this.envManager.load(type);
    const mergedSaved = { ...saved, ...(agentCfg.env || {}) };
    const resolved = this.envManager.resolve(type, mergedSaved, this.registry);
    const merged = { ...mergedSaved, ...resolved };
    const env = { ...process.env, ...merged };

    // A local Codex CLI should use `codex login` unless this launcher has an
    // explicit API configuration for Codex. Do not inherit unrelated keys or
    // proxy URLs from the launcher process.
    if (type === 'codex') {
      for (const key of ['OPENAI_API_KEY', 'OPENAI_BASE_URL']) {
        if (!Object.prototype.hasOwnProperty.call(merged, key) || !merged[key]) {
          delete env[key];
        }
      }
    }

    return env;
  }

  _agentConfigFingerprint(agentCfg) {
    return JSON.stringify({
      network: agentCfg.network || '',
      env: agentCfg.env || {},
    });
  }

  // ---------------------------------------------------------------------------
  // Internal — agent kill
  // ---------------------------------------------------------------------------

  async _killAgent(name, timeoutMs) {
    const info = this._processes[name];
    if (!info || !info.proc) {
      if (info) info.state = 'stopped';
      return;
    }

    const proc = info.proc;
    info.proc = null;

    // Try graceful termination
    try {
      if (IS_WINDOWS) {
        execSync(`taskkill /PID ${proc.pid}`, { stdio: 'ignore', timeout: 5000, windowsHide: true });
      } else {
        proc.kill('SIGTERM');
      }
    } catch {}

    // Wait for exit
    const died = await Promise.race([
      new Promise((resolve) => proc.on('exit', () => resolve(true))),
      this._sleep(timeoutMs).then(() => false),
    ]);

    if (!died) {
      try {
        if (IS_WINDOWS) {
          execSync(`taskkill /F /PID ${proc.pid}`, { stdio: 'ignore', timeout: 5000, windowsHide: true });
        } else {
          proc.kill('SIGKILL');
        }
      } catch {}
    }

    info.state = 'stopped';
  }

  // ---------------------------------------------------------------------------
  // Internal — status, commands, PID
  // ---------------------------------------------------------------------------

  _writeStatus() {
    try {
      const status = { agents: this.getStatus(), pid: process.pid };
      fs.writeFileSync(this.config.statusFile, JSON.stringify(status, null, 2), 'utf-8');
    } catch {}
  }

  _processCommands() {
    const cmdFile = this.config.cmdFile;
    try {
      if (!fs.existsSync(cmdFile)) return;
      // Claim the file by renaming it before reading: a command appended
      // between a read and an unlink was deleted unseen. After the rename a
      // late writer simply starts a fresh file for the next tick.
      const claimed = `${cmdFile}.${process.pid}.processing`;
      fs.renameSync(cmdFile, claimed);
      const raw = fs.readFileSync(claimed, 'utf-8').trim();
      fs.unlinkSync(claimed);
      if (!raw) return;

      for (const line of raw.split('\n')) {
        const cmd = line.trim();
        if (cmd.startsWith('stop:')) {
          const agentName = cmd.slice(5).trim();
          this._log(`Command: stop ${agentName}`);
          this.stopAgent(agentName);
        } else if (cmd.startsWith('start:')) {
          const agentName = cmd.slice(6).trim();
          // 'start' must be idempotent. The launcher sends start:<name> right
          // after (re)spawning the daemon, which may already have launched that
          // agent if it is marked autostart. A blind restart here tears down
          // the just-joined workspace session and re-joins as the same agent;
          // the server revokes the first session and the agent then stops the
          // moment it next touches the workspace (e.g. the first user message →
          // "thinking..." status). Only (re)launch when it isn't running.
          const running =
            (this._adapters && this._adapters[agentName]) ||
            ['running', 'starting'].includes(
              this._processes[agentName] && this._processes[agentName].state
            );
          if (running) {
            this._log(`Command: start ${agentName} — already running, skipping`);
          } else {
            this._log(`Command: start ${agentName}`);
            this.restartAgent(agentName);
          }
        } else if (cmd.startsWith('restart:')) {
          const agentName = cmd.slice(8).trim();
          this._log(`Command: restart ${agentName}`);
          this.restartAgent(agentName);
        } else if (cmd === 'reload') {
          this._log('Command: reload');
          this._reload();
        }
      }
    } catch {}
  }

  _watchConfig() {
    try {
      let debounce = null;
      this._configWatcher = fs.watch(this.config.configFile, () => {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => this._reload(), 1000);
      });
      this._configWatcher.on('error', () => {});
    } catch {}
  }

  async _reload() {
    // Serialize reloads. fs.watch, the 'reload' command, and SIGHUP can
    // all fire concurrently. Without a mutex, two _reload() calls in flight
    // may both observe the same stale `this._adapters[name]` entry between
    // stopAgent() and _launchAgent(), leaving a ghost adapter running
    // alongside the new one → duplicate bot replies per message.
    if (this._reloadInFlight) {
      // Wait for the in-flight reload to finish, then run once more
      // (the config may have changed again since it started).
      this._reloadInFlight = this._reloadInFlight.then(
        () => this._reloadUnsafe(),
        () => this._reloadUnsafe(),
      );
      return this._reloadInFlight;
    }
    this._reloadInFlight = this._reloadUnsafe().finally(() => {
      this._reloadInFlight = null;
    });
    return this._reloadInFlight;
  }

  async _reloadUnsafe() {
    this._log('Reloading config...');
    const oldNames = this._cachedAgentNames || new Set();
    const oldConfigs = this._cachedAgentConfigs || {};
    // Re-read config from disk
    this.config.load();
    const newAgents = this.config.getAgents();
    const newNames = new Set(newAgents.map(a => a.name));
    const newConfigs = {};
    for (const a of newAgents) newConfigs[a.name] = this._agentConfigFingerprint(a);

    // Stop removed agents
    for (const name of oldNames) {
      if (!newNames.has(name)) {
        await this.stopAgent(name);
        this._log(`Reload: stopped removed agent '${name}'`);
      }
    }

    // Start new agents or restart agents whose network changed
    for (const agent of newAgents) {
      if (!oldNames.has(agent.name)) {
        await this._ensureAdapterCleared(agent.name);
        this._launchAgent(agent);
        this._log(`Reload: started new agent '${agent.name}'`);
      } else if (
        (oldConfigs[agent.name] || '') !== newConfigs[agent.name] &&
        (this._isActive(agent.name) || this._shouldAutostart(agent))
      ) {
        // Network or env config changed — restart agent. An idle agent the
        // user never started stays idle: editing its config is not a request
        // to launch it.
        await this.stopAgent(agent.name);
        this._stoppedAgents.delete(agent.name);
        await this._ensureAdapterCleared(agent.name);
        this._launchAgent(agent);
        this._log(`Reload: restarted '${agent.name}' (config changed)`);
      }
    }

    this._cachedAgentNames = newNames;
    this._cachedAgentConfigs = newConfigs;
    this._writeStatus();
  }

  /**
   * Wait until the old adapter (if any) has fully released its slot in
   * this._adapters before relaunching. stopAgent already waits up to 5s,
   * but on slow shutdowns that can be too short — and _launchAgent's
   * duplicate-check would then silently skip the relaunch, leaving the
   * OLD adapter running instead of starting the new one.
   */
  async _ensureAdapterCleared(name) {
    for (let i = 0; i < 20; i++) {
      if (!this._adapters || !this._adapters[name]) return;
      await this._sleep(500);
    }
    // Last resort: force-clear the slot so the new adapter can start.
    // The old adapter will exit on its next poll iteration since its
    // entry in _stoppedAgents triggers adapter.stop() via checkStop.
    if (this._adapters && this._adapters[name]) {
      this._log(`WARNING: adapter '${name}' did not clear after 10s — force-releasing slot to avoid duplicate`);
      try { this._adapters[name].stop(); } catch {}
      delete this._adapters[name];
    }
  }

  _writePid() {
    try {
      fs.writeFileSync(this.config.pidFile, String(process.pid), 'utf-8');
    } catch {}
  }

  _cleanupPid() {
    try { fs.unlinkSync(this.config.pidFile); } catch {}
    try { fs.unlinkSync(this.config.statusFile); } catch {}
  }

  // ---------------------------------------------------------------------------
  // Local folder-browse server (real "Open Folder" picker for the frontend)
  // ---------------------------------------------------------------------------

  _listWindowsDrives() {
    if (!IS_WINDOWS) return Promise.resolve([]);
    if (this._driveList && Date.now() < this._driveList.expiresAt) return this._driveList.result;

    const script = "[IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -in 'Fixed', 'Removable', 'Ram' } | ForEach-Object { $_.Name }";
    const result = new Promise((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        { timeout: 2000, windowsHide: true }, (error, stdout) => {
          const drives = error ? [] : stdout.split(/\r?\n/).map((line) => line.trim())
            .filter((line) => /^[a-z]:\\$/i.test(line));
          resolve(drives);
        });
    });
    this._driveList = { result, expiresAt: Date.now() + 15_000 };
    return result;
  }

  /**
   * Trigger a REAL native OS folder-picker dialog and resolve to the chosen
   * absolute path (or null if the user cancelled). wwj runs on the actual
   * desktop with real GUI access, so — unlike the browser — it can pop a
   * genuine native dialog instead of us building an in-page directory
   * browser. Requires an interactive desktop session; there is no headless
   * fallback (that's inherent to "show a native dialog", not a bug).
   */
  _pickFolderNative(signal) {
    const execFileAsync = (cmd, args) => new Promise((resolve, reject) => {
      // windowsHide only hides the spawned console host window (PowerShell's own
      // black terminal) — it has no effect on GUI windows the process creates,
      // so the FolderBrowserDialog itself still shows normally.
      execFile(cmd, args, { signal, timeout: 300000, windowsHide: true }, (err, stdout) => {
        if (err) { reject(err); return; }
        resolve(stdout.trim());
      });
    });

    if (IS_WINDOWS) {
      const script = [
        'Add-Type -AssemblyName System.Windows.Forms',
        '$owner = New-Object System.Windows.Forms.Form',
        '$owner.TopMost = $true',
        '$owner.ShowInTaskbar = $false',
        '$owner.Opacity = 0',
        '$picker = New-Object System.Windows.Forms.FolderBrowserDialog',
        'try {',
        '  $owner.Show(); $owner.Activate();',
        "  if ($picker.ShowDialog($owner) -eq 'OK') { Write-Output $picker.SelectedPath }",
        '} finally { $picker.Dispose(); $owner.Dispose() }',
      ].join('\n');
      // Deliberately NOT combined with -WindowStyle Hidden: stacking that on top
      // of windowsHide (CREATE_NO_WINDOW) left the process without a usable
      // interactive window station, so the FolderBrowserDialog would open but
      // never receive input or report Cancel/close — it just hung forever.
      // windowsHide alone still flashes a console briefly; that's the accepted
      // tradeoff for a dialog that actually responds to clicks.
      return execFileAsync('powershell.exe', ['-NoProfile', '-STA', '-Command', script])
        .then((out) => out || null);
    }

    if (os.platform() === 'darwin') {
      return execFileAsync('osascript', ['-e', 'POSIX path of (choose folder)'])
        .then((out) => out || null)
        .catch(() => null); // AppleScript exits non-zero when the user cancels — not a real error.
    }

    // Linux: no universal native dialog API: best-effort via zenity if installed.
    return execFileAsync('zenity', ['--file-selection', '--directory'])
      .then((out) => out || null)
      .catch((e) => {
        if (e.code === 'ENOENT') {
          throw new Error('No native folder dialog available on this Linux setup (zenity not found). Type the path manually.');
        }
        return null; // zenity exits non-zero on Cancel.
      });
  }

  /**
   * Bound to 127.0.0.1 only — must never be reachable off this machine.
   * Origin is checked (not just CORS-reflected) so an arbitrary webpage open
   * in another tab can't probe the local filesystem via this port; only the
   * workspace frontend's own localhost origin is allowed to read responses.
   */
  _startBrowseServer() {
    if (this._browseServer) return;

    const isAllowedOrigin = (origin) => !!origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

    this._browseServer = http.createServer((req, res) => {
      const origin = req.headers.origin;
      if (isAllowedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Content-Type, X-WWJ-Directory-Picker' });
        res.end();
        return;
      }

      let url;
      try { url = new URL(req.url, 'http://localhost'); } catch { url = null; }

      if (req.method === 'GET' && url?.pathname === '/directories') {
        const reply = (status, data) => {
          if (res.destroyed) return;
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(data));
        };
        if (!isAllowedOrigin(origin) || req.headers['x-wwj-directory-picker'] !== '1') {
          reply(403, { error: 'Open the local workbench to browse directories.' });
          return;
        }
        const rawPath = url.searchParams.get('path') || os.homedir();
        const requested = IS_WINDOWS && /^[a-z]:$/i.test(rawPath) ? rawPath + '\\' : rawPath;
        // Only local filesystem paths. In particular, do not initiate Windows
        // network-share authentication from a path pasted into the browser.
        if (!path.isAbsolute(requested) || (IS_WINDOWS && !/^[a-z]:[\\/]/i.test(requested))) {
          reply(400, { error: 'Enter an absolute path on this computer.' });
          return;
        }
        const directory = path.resolve(requested);
        Promise.all([fs.promises.readdir(directory, { withFileTypes: true }), this._listWindowsDrives()]).then(([entries, drives]) => {
          const parent = path.dirname(directory);
          const directories = entries.filter((entry) => entry.isDirectory())
            .map((entry) => ({ name: entry.name, path: path.join(directory, entry.name) }))
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          const drive = IS_WINDOWS ? path.parse(directory).root.toUpperCase() : null;
          const availableDrives = drive ? [...new Set([...drives.map((item) => item.toUpperCase()), drive])].sort() : [];
          reply(200, { path: directory, parent: parent === directory ? null : parent, directories, drive, drives: availableDrives });
        }).catch((error) => {
          if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
            reply(404, { error: 'Folder not found on this computer.' });
          } else {
            reply(500, { error: 'Could not read this folder.' });
          }
        });
        return;
      }

      if (!url || url.pathname !== '/browse-folder' || req.method !== 'GET') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
      }

      const picker = new AbortController();
      res.once('close', () => {
        if (!res.writableEnded) picker.abort();
      });
      this._pickFolderNative(picker.signal)
        .then((selected) => {
          if (picker.signal.aborted) return;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ path: selected }));
        })
        .catch((e) => {
          if (picker.signal.aborted) return;
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message }));
        });
    });

    this._browseServer.on('error', (e) => {
      this._log(`Browse server failed to start on port ${BROWSE_SERVER_PORT}: ${e.message}`);
      this._browseServer = null;
    });

    this._browseServer.listen(BROWSE_SERVER_PORT, '127.0.0.1', () => {
      this._log(`Browse server listening on 127.0.0.1:${BROWSE_SERVER_PORT}`);
    });
  }

  _log(msg) {
    const ts = new Date().toISOString();
    const line = `${ts} INFO daemon: ${msg}`;
    try {
      fs.appendFileSync(this.config.logFile, line + '\n', 'utf-8');
      this._maybeRotateLog();
    } catch {}
    // Only log to console if stdout is a TTY (not redirected to log file)
    // to avoid duplicate lines when daemonized
    if (!this._shuttingDown && process.stdout.isTTY) {
      console.log(line);
    }
  }

  _maybeRotateLog() {
    // Rotate at 10MB, keep 1 backup
    const MAX_SIZE = 10 * 1024 * 1024;
    try {
      const stat = fs.statSync(this.config.logFile);
      if (stat.size > MAX_SIZE) {
        const backup = this.config.logFile + '.1';
        try { fs.unlinkSync(backup); } catch {}
        fs.renameSync(this.config.logFile, backup);
      }
    } catch {}
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---------------------------------------------------------------------------
  // Static helpers
  // ---------------------------------------------------------------------------

  static _readPid(pidFile) {
    try {
      if (!fs.existsSync(pidFile)) return null;
      const pid = parseInt(fs.readFileSync(pidFile, 'utf-8').trim(), 10);
      return isNaN(pid) ? null : pid;
    } catch {
      return null;
    }
  }

  static _cleanupStaleDaemonFiles(pidFile, statusFile) {
    Daemon._unlinkIfExists(pidFile);
    Daemon._unlinkIfExists(statusFile);
  }

  static _unlinkIfExists(filePath) {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  static _isAlive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      // EPERM = process exists but cross-session on Windows
      if (e.code === 'EPERM') return true;
      return false;
    }
  }

  /**
   * Return the PID of another live daemon for this configDir, or null.
   *
   * Used to enforce the singleton even on the `up --foreground` path, which the
   * launcher spawns directly (bypassing daemonize's guard). Trusts BOTH the pid
   * file and the status file (a live daemon rewrites the latter every 5s with
   * its own pid), because the pid file gets emptied/clobbered under races. Uses
   * real process-liveness — not just file age — so a daemon that was just
   * stopped for a legitimate restart doesn't block the replacement.
   */
  static runningDaemonPid(configDir) {
    return Daemon._liveDaemonPids(configDir)[0] || null;
  }

  /**
   * Return all distinct live daemon PIDs for this configDir (never including
   * the calling process), gathered from BOTH the pid file and the status file.
   * The pid file is considered first so its PID sorts ahead of the status
   * file's. Used by the singleton guard, `wwj status`, and `wwj down` so every
   * command agrees on which process(es) are the daemon — the divergence that
   * let a stale pid file orphan a running daemon.
   */
  static _liveDaemonPids(configDir) {
    const self = process.pid;
    const pids = [];
    const consider = (pid) => {
      if (pid && pid !== self && Daemon._isAlive(pid) && !pids.includes(pid)) {
        pids.push(pid);
      }
    };

    consider(Daemon._readPid(path.join(configDir, 'daemon.pid')));

    try {
      const statusFile = path.join(configDir, 'daemon.status.json');
      const age = Date.now() - fs.statSync(statusFile).mtimeMs;
      // Bound the age so a long-dead daemon whose pid got reused by an
      // unrelated process can't masquerade as a live daemon.
      if (age < 30000) {
        const raw = JSON.parse(fs.readFileSync(statusFile, 'utf-8'));
        consider(raw && raw.pid);
      }
    } catch {}

    return pids;
  }
}

module.exports = { Daemon };
