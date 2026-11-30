const { app, BrowserWindow, Menu, Tray, shell, globalShortcut, ipcMain, Notification, dialog, clipboard, powerMonitor, nativeTheme } = require('electron');
const path = require('path');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const { spawn, execSync, fork } = require('child_process');

const isWindows11 = process.platform === 'win32' && parseInt((os.release() || '').split('.')[2], 10) >= 22000;

// 1. Isolate userData folder & configure GPU acceleration
try {
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  const customUserData = path.join(app.getPath('appData'), '52hzAgents-Desktop');
  app.setPath('userData', customUserData);
} catch (e) {}

// Diagnostic File Logger
const LOGS_DIR = path.join(app.getPath('userData'), 'logs');
const LOG_FILE = path.join(LOGS_DIR, 'app.log');
function logToFile(level, ...args) {
  try {
    if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
    const line = `[${new Date().toISOString()}] [${level}] ${args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')}\n`;
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch (e) {}
}

// Register Custom URL Scheme (52hzagents://)
try {
  app.setAsDefaultProtocolClient('52hzagents');
} catch (e) {
  logToFile('WARN', 'Failed to register protocol client:', e.message);
}

function getAssetPath(filename) {
  const unpackedPath = path.join(__dirname.replace(/app\.asar$/, 'app.asar.unpacked'), filename);
  if (fs.existsSync(unpackedPath)) return unpackedPath;
  return path.join(__dirname, filename);
}


/**
 * Height of the app's own titlebar band, and the value handed to
 * `titleBarOverlay.height` so the native caption buttons are drawn exactly
 * inside it. MUST equal TITLEBAR_HEIGHT in frontend/lib/desktop.ts and
 * `--titlebar-height` in frontend/styles/globals.css: the overlay used to be
 * 38px against a 28px reservation in the renderer, which left the bottom of
 * the minimise/close buttons sitting on top of the app's content.
 */
const TITLEBAR_HEIGHT = 40;

// Backgrounds match --background in the renderer's globals.css.
const WINDOW_COLORS = {
  light: { background: '#fafafa', text: '#18181b', muted: '#52525b' },
  dark: { background: '#09090b', text: '#f4f4f5', muted: '#a1a1aa' },
};
const THEME_STATE_FILE = path.join(app.getPath('userData'), 'theme-state.json');

function isThemeSource(theme) {
  return theme === 'light' || theme === 'dark' || theme === 'system';
}

function readThemePreference() {
  try {
    const { theme } = JSON.parse(fs.readFileSync(THEME_STATE_FILE, 'utf8'));
    return isThemeSource(theme) ? theme : null;
  } catch {
    return null;
  }
}

let themePreference = readThemePreference();

let mainWindow = null;
let quickBarWindow = null;
let tray = null;
let isQuitting = false;

function windowColors() {
  return WINDOW_COLORS[nativeTheme.shouldUseDarkColors ? 'dark' : 'light'];
}

function updateWindowColors() {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform === 'darwin') return;
  const colors = windowColors();
  mainWindow.setBackgroundColor(colors.background);
  try {
    mainWindow.setTitleBarOverlay({
      color: 'rgba(0, 0, 0, 0)',
      symbolColor: colors.muted,
      height: TITLEBAR_HEIGHT,
    });
  } catch (error) {
    logToFile('WARN', 'Failed to update titlebar appearance:', error.message);
  }
}

// Production / Development Configuration
const isPackaged = app.isPackaged;

/*
  AN ESCAPE HATCH, BECAUSE "NO DEVTOOLS IN THE SHIPPED BUILD" IS NOT THE SAME
  AS "NO WAY IN".

  Reload and DevTools were removed from the packaged build on purpose: a
  desktop application has no "reload the page", and F12 opening an inspector is
  the loudest way a window can admit it is a browser wearing a titlebar. But
  removing them outright also removed the only way to diagnose the packaged
  build — which is the one users actually run — and the very first thing that
  needed diagnosing proved it.

  Off by default, on when explicitly asked. Awkward enough not to be hit by
  accident, simple enough to give someone over a chat message:

      set OPENAGENTS_DEVTOOLS=1 && "52hzAgent Studio.exe"
      "52hzAgent Studio.exe" --devtools
*/
const devToolsEnabled =
  !app.isPackaged ||
  process.env.OPENAGENTS_DEVTOOLS === '1' ||
  process.argv.includes('--devtools');
const DEFAULT_PORT = parseInt(process.env.API_PORT || process.env.PORT || '8000', 10);
let serverPort = DEFAULT_PORT;
let TARGET_URL = process.env.FRONTEND_URL || (isPackaged ? `http://127.0.0.1:${DEFAULT_PORT}/` : 'http://127.0.0.1:3005/');

let backendProcess = null;
let connectorProcess = null;
let sseReq = null;
let devStackSpawned = false;

/**
 * Window geometry, remembered across launches.
 *
 * A desktop window that reopens at 1360x860 in the middle of the screen every
 * time — forgetting that it was maximised, or parked on a second monitor — is
 * one of the clearest tells that a window is really a web page. Stored as JSON
 * in userData rather than pulling in electron-store, which would be the app's
 * only runtime dependency.
 */
const WINDOW_STATE_FILE = path.join(app.getPath('userData'), 'window-state.json');
const DEFAULT_WINDOW_STATE = { width: 1360, height: 860, maximized: false };

function readWindowState() {
  try {
    const raw = JSON.parse(fs.readFileSync(WINDOW_STATE_FILE, 'utf8'));
    const state = {
      width: Number.isFinite(raw.width) ? Math.max(960, raw.width) : DEFAULT_WINDOW_STATE.width,
      height: Number.isFinite(raw.height) ? Math.max(640, raw.height) : DEFAULT_WINDOW_STATE.height,
      maximized: !!raw.maximized,
    };
    // x/y are only honoured together, and only if they land on a display that
    // still exists — otherwise an unplugged second monitor opens the window
    // off-screen where it cannot be dragged back.
    if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      const { screen } = require('electron');
      const visible = screen.getAllDisplays().some(({ workArea: a }) =>
        raw.x >= a.x - 8 && raw.y >= a.y - 8 &&
        raw.x < a.x + a.width - 48 && raw.y < a.y + a.height - 48);
      if (visible) { state.x = raw.x; state.y = raw.y; }
    }
    return state;
  } catch {
    return { ...DEFAULT_WINDOW_STATE };
  }
}

function persistWindowState(win) {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  try {
    // getNormalBounds(), not getBounds(): while maximised the latter reports the
    // screen, so saving it would make "restore" a no-op forever after.
    const { x, y, width, height } = win.getNormalBounds();
    fs.writeFileSync(
      WINDOW_STATE_FILE,
      JSON.stringify({ x, y, width, height, maximized: win.isMaximized() }),
    );
  } catch {}
}

/**
 * ZOOM SURVIVES A RESTART.
 *
 * The View menu has Ctrl/Cmd +, - and 0, and they worked — for exactly as long
 * as the window stayed open. Nothing read the level back, so every launch
 * started at 100% and a user who had zoomed for a reason (a high-DPI display,
 * eyesight, a projector) re-did it every single time. Window size and position
 * were already persisted right next to this; zoom was the one piece of window
 * state that was not.
 *
 * Stored in the same file as the bounds, so there is one place that answers
 * "what did this window look like last time".
 */
const ZOOM_STATE_FILE = path.join(app.getPath('userData'), 'zoom-state.json');

function readZoomLevel() {
  try {
    const raw = JSON.parse(fs.readFileSync(ZOOM_STATE_FILE, 'utf8'));
    const level = Number(raw.zoomLevel);
    // Clamp to what the menu can reach. A corrupt file must not be able to
    // open the app at a zoom level with no visible way back.
    return Number.isFinite(level) ? Math.max(-5, Math.min(5, level)) : 0;
  } catch {
    return 0;
  }
}

function persistZoomLevel(level) {
  try {
    fs.writeFileSync(ZOOM_STATE_FILE, JSON.stringify({ zoomLevel: level }));
  } catch {}
}

/** Trailing-edge debounce: resize/move fire continuously while dragging. */
function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => { t = null; fn(...args); }, ms);
  };
}

// Dynamic port discovery helper
function findFreePort(startPort = 8000) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(startPort, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', () => {
      resolve(findFreePort(startPort + 1));
    });
  });
}

function checkServerReady(url, callback) {
  const testUrl = url.replace('localhost', '127.0.0.1');
  const req = http.get(testUrl, (res) => {
    if (res.statusCode && res.statusCode < 500) {
      callback(true);
    } else {
      callback(false);
    }
  });
  req.on('error', () => callback(false));
  req.setTimeout(2500, () => {
    req.destroy();
    callback(false);
  });
}

// Kill child process tree cleanly on Windows and Unix
function killProcessTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch (e) {}
}

/*
  WINDOWS JOB OBJECT: NOTHING WE START OUTLIVES US.

  `52hz-server.exe --job-guard` holds a Job Object with KILL_ON_JOB_CLOSE (see
  workspace/backend/cmd/server/jobguard_windows.go). Every child is adopted by
  writing its PID to the guard's stdin; whatever those children start later is
  in the job too. The guard's stdin is a pipe only this process holds, so when
  Electron ends -- including a Task Manager kill, where `before-quit` never
  runs -- the guard sees EOF, gives the server a few seconds to close SQLite,
  and exits; the kernel then kills everything left in the job.

  Children are spawned DETACHED while the guard is up. Without that, libuv puts
  each one in its own kill-on-close job, which (a) kills the server the instant
  Electron dies, before it can checkpoint the database, and (b) is configured
  with silent breakaway, so anything the server or connector launches -- agent
  CLIs, verification commands, terminals -- escapes it and is orphaned.
*/
let jobGuardProcess = null;
let jobGuardBin = null;

function jobGuardActive() {
  return process.platform === 'win32' && !!(jobGuardProcess && jobGuardProcess.pid);
}

function adoptIntoJob(child) {
  if (!jobGuardActive() || !child || !child.pid) return;
  try {
    jobGuardProcess.stdin.write(`${child.pid}\n`);
  } catch (e) {
    console.warn(`[52hzAgents Desktop] Could not adopt PID ${child.pid} into the job: ${e.message}`);
  }
}

function startJobGuard(bin) {
  if (process.platform !== 'win32' || !bin) return;
  jobGuardBin = bin;
  try {
    jobGuardProcess = spawn(bin, ['--job-guard'], {
      env: { ...process.env, PARENT_PID: `${process.pid}` },
      stdio: ['pipe', 'ignore', 'ignore'],
      windowsHide: true,
      // Outside libuv's job, or it would be killed with us before its grace period.
      detached: true,
    });
  } catch (e) {
    console.warn(`[52hzAgents Desktop] Job guard failed to start: ${e.message}`);
    jobGuardProcess = null;
    return;
  }
  const guard = jobGuardProcess;
  guard.stdin.on('error', () => {});
  guard.on('error', (e) => {
    console.warn(`[52hzAgents Desktop] Job guard error: ${e.message}`);
    if (jobGuardProcess === guard) jobGuardProcess = null;
  });
  guard.on('exit', (code) => {
    if (jobGuardProcess === guard) jobGuardProcess = null;
    if (isQuitting) return;
    // Its job took the server and connector with it; their own exit handlers
    // are respawning them. Come back first so the respawned ones are adopted.
    console.warn(`[52hzAgents Desktop] Job guard exited unexpectedly (code: ${code}), restarting`);
    startJobGuard(jobGuardBin);
  });
  // A restart: adopt whatever is still running.
  for (const child of [backendProcess, connectorProcess]) {
    if (child && child.exitCode === null && child.signalCode === null) adoptIntoJob(child);
  }
}

function stopJobGuard() {
  if (!jobGuardProcess) return;
  try {
    jobGuardProcess.stdin.end();
  } catch (e) {}
}

// Clean up any lingering 52hz-server orphan processes from previous crashes
function cleanupOrphans() {
  if (process.platform === 'win32') {
    try {
      execSync('taskkill /IM 52hz-server.exe /F', { stdio: 'ignore', windowsHide: true });
    } catch (e) {}
  }
  // Clear any stale WWJ daemon PID file and kill stale daemon process
  try {
    const os = require('os');
    const wwjConfigDir = path.join(os.homedir(), '.wwj');
    const pidFile = path.join(wwjConfigDir, 'daemon.pid');
    if (fs.existsSync(pidFile)) {
      const pidStr = fs.readFileSync(pidFile, 'utf8').trim();
      const pid = parseInt(pidStr, 10);
      if (pid) {
        killProcessTree(pid);
      }
      try { fs.unlinkSync(pidFile); } catch {}
    }
  } catch (e) {}
}

async function startProductionStack() {
  const userData = app.getPath('userData');
  const dbPath = path.join(userData, 'workspace.db');
  const filesPath = path.join(userData, 'files');

  try {
    fs.mkdirSync(filesPath, { recursive: true });
  } catch (e) {}

  cleanupOrphans();

  // Find an available port dynamically
  serverPort = await findFreePort(DEFAULT_PORT);
  TARGET_URL = `http://127.0.0.1:${serverPort}/`;
  console.log(`[52hzAgents Desktop] Selected port: ${serverPort}`);

  // Locate 52hz-server binary
  const binaryName = process.platform === 'win32' ? '52hz-server.exe' : '52hz-server';
  const possibleServerPaths = [
    path.join(process.resourcesPath, 'bin', binaryName),
    path.join(process.resourcesPath, binaryName),
    path.join(__dirname, 'resources', 'bin', binaryName),
    path.join(__dirname, '..', 'backend', binaryName),
  ];

  const possiblePublicPaths = [
    path.join(process.resourcesPath, 'public'),
    path.join(__dirname, 'resources', 'public'),
    path.join(__dirname, '..', 'frontend', 'out'),
  ];

  let serverBin = possibleServerPaths.find((p) => fs.existsSync(p));
  let publicPath = possiblePublicPaths.find((p) => fs.existsSync(p)) || path.join(process.resourcesPath, 'public');

  if (serverBin) {
    console.log(`[52hzAgents Desktop] Starting bundled server from ${serverBin}`);
    // Before any child exists, so each one can be adopted as it starts.
    startJobGuard(serverBin);
    const spawnServer = () => {
      backendProcess = spawn(serverBin, [], {
        env: {
          ...process.env,
          PARENT_PID: `${process.pid}`,
          ELECTRON_EXE: process.execPath,
          CGO_ENABLED: '0',
          PORT: `${serverPort}`,
          DATABASE_URL: `sqlite://${dbPath.replace(/\\/g, '/')}`,
          FILE_STORAGE_PATH: filesPath,
          AUTH_MODE: 'none',
          CORS_ORIGINS: `http://127.0.0.1:${serverPort},http://localhost:${serverPort},http://127.0.0.1:3005,http://localhost:3005`,
          FRONTEND_STATIC_PATH: publicPath,
        },
        stdio: 'ignore',
        windowsHide: true,
        // Only while the guard's job is there to hold it; see startJobGuard.
        detached: jobGuardActive(),
      });
      adoptIntoJob(backendProcess);
      backendProcess.on('exit', (code, signal) => {
        if (!isQuitting) {
          console.warn(`[52hzAgents Desktop] 52hz-server exited unexpectedly (code: ${code}, signal: ${signal}), restarting in 1s...`);
          setTimeout(spawnServer, 1000);
        }
      });
    };
    spawnServer();
  } else {
    console.warn('[52hzAgents Desktop] Bundled 52hz-server binary not found, attempting fallback');
  }

  // Launch WWJ Agent Connector in foreground mode using Electron's internal Node runtime
  const possibleWwjPaths = [
    path.join(process.resourcesPath, 'wwj', 'bin', 'agent-connector.js'),
    path.join(__dirname, 'resources', 'wwj', 'bin', 'agent-connector.js'),
    path.join(__dirname, '..', '..', 'packages', 'wwj', 'bin', 'agent-connector.js'),
  ];

  const wwjEntry = possibleWwjPaths.find((p) => fs.existsSync(p));
  if (wwjEntry) {
    console.log(`[52hzAgents Desktop] Starting WWJ connector from ${wwjEntry} (endpoint: http://127.0.0.1:${serverPort})`);
    let consecutiveConnectorCrashes = 0;
    let connectorResetTimer = null;
    const MAX_CRASH_RETRIES = 5;

    const spawnConnector = () => {
      connectorProcess = fork(wwjEntry, ['up', '--foreground', '--endpoint', `http://127.0.0.1:${serverPort}`], {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          WWJ_WORKSPACE_ENDPOINT: `http://127.0.0.1:${serverPort}`,
        },
        stdio: 'ignore',
        windowsHide: true,
        detached: jobGuardActive(),
      });
      adoptIntoJob(connectorProcess);

      // If connector runs stably for at least 15s, reset crash counter
      if (connectorResetTimer) clearTimeout(connectorResetTimer);
      connectorResetTimer = setTimeout(() => {
        consecutiveConnectorCrashes = 0;
      }, 15000);

      connectorProcess.on('exit', (code, signal) => {
        if (connectorResetTimer) clearTimeout(connectorResetTimer);
        if (!isQuitting) {
          consecutiveConnectorCrashes += 1;
          if (consecutiveConnectorCrashes > MAX_CRASH_RETRIES) {
            console.error(
              `[52hzAgents Desktop] WWJ connector crashed ${consecutiveConnectorCrashes} times repeatedly. Halting auto-restart to prevent crash loop.`
            );
            return;
          }
          const backoffDelay = Math.min(1500 * Math.pow(2, consecutiveConnectorCrashes - 1), 15000);
          console.warn(
            `[52hzAgents Desktop] WWJ connector exited unexpectedly (code: ${code}, signal: ${signal}), restarting in ${backoffDelay}ms (attempt ${consecutiveConnectorCrashes}/${MAX_CRASH_RETRIES})...`
          );
          setTimeout(spawnConnector, backoffDelay);
        }
      });
    };
    spawnConnector();
  }

  // Subscribe to live SSE events for workspace notifications and approvals
  setTimeout(() => subscribeWorkspaceEvents(`http://127.0.0.1:${serverPort}`), 3000);
}

let activeWorkspaceNetwork = '52hz';

function resolveWorkspaceNetwork(baseUrl) {
  return new Promise((resolve) => {
    const req = http.get(`${baseUrl}/v1/workspaces`, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json && Array.isArray(json.items) && json.items.length > 0) {
            const first = json.items[0];
            const net = first.slug || first.id || '52hz';
            return resolve(net);
          }
        } catch (_) {}
        resolve('52hz');
      });
    });
    req.on('error', () => resolve('52hz'));
    req.setTimeout(2500, () => { req.destroy(); resolve('52hz'); });
  });
}

async function subscribeWorkspaceEvents(baseUrl) {
  try {
    if (sseReq) {
      try { sseReq.destroy(); } catch (_) {}
      sseReq = null;
    }
    const network = await resolveWorkspaceNetwork(baseUrl);
    activeWorkspaceNetwork = network;
    const sseUrl = `${baseUrl}/v1/events/stream?network=${encodeURIComponent(network)}`;
    sseReq = http.get(sseUrl, (res) => {
      if (res.statusCode !== 200) {
        console.warn(`[52hzAgents Desktop] SSE stream returned HTTP ${res.statusCode}, retrying in 5s...`);
        setTimeout(() => subscribeWorkspaceEvents(baseUrl), 5000);
        return;
      }
      let buffer = '';
      res.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop(); // keep partial line
        for (const line of lines) {
          if (line.startsWith('data:')) {
            try {
              const event = JSON.parse(line.slice(5).trim());
              if (!event || !event.type) continue;

              const payload = event.payload || {};
              const targetChannel = (event.target && typeof event.target === 'string' && event.target.startsWith('channel/'))
                ? event.target.replace(/^channel\//, '')
                : 'general';

              // 1. Approval requested
              if (event.type === 'workspace.agent.approval.requested') {
                const approvalId = payload.approval_id || payload.id || event.id;
                const agentName = payload.agent_name || event.source || 'Agent';
                const action = payload.action || payload.command || 'Sensitive Operation';
                showApprovalNotification(agentName, action, approvalId);
              }

              // 2. Timer fired
              if (event.type === 'workspace.timer.fired') {
                const timer = payload.timer || {};
                const message = timer.message || '定时提醒已到期';
                const channel = timer.channel_name || targetChannel;
                showDesktopNotification({
                  title: '⏰ 定时提醒已到期',
                  body: message,
                  channel,
                });
              }

              // 3. Routine triggered (internal execution; quiet in background, no toast needed)
              if (event.type === 'workspace.routine.triggered') {
                // Intentionally quiet: starting a routine is not an alert-worthy event
              }

              // 4. Routine completed
              if (event.type === 'workspace.routine.completed') {
                const routine = payload.routine || {};
                const name = payload.routine_name || routine.name || '周期性计划任务';
                const channel = payload.channel_name || routine.channel_name || targetChannel;
                showDesktopNotification({
                  title: `✅ 周期任务已完成: ${name}`,
                  body: `产出已发布至 #${channel} 频道`,
                  channel,
                });
              }

              // 5. Routine failed
              if (event.type === 'workspace.routine.failed') {
                const routine = payload.routine || {};
                const name = payload.routine_name || routine.name || '周期性计划任务';
                const errMsg = payload.error || '执行异常或超时中断';
                const channel = payload.channel_name || routine.channel_name || targetChannel;
                showDesktopNotification({
                  title: `❌ 周期任务执行失败: ${name}`,
                  body: errMsg,
                  channel,
                });
              }

              // 5. In-app notifications
              if (event.type === 'workspace.notification.created') {
                const notif = payload.notification || {};
                const channel = notif.channel_name || targetChannel;
                showDesktopNotification({
                  title: notif.title || '52hzAgents 消息提醒',
                  body: notif.message || notif.content || '',
                  channel,
                });
              }
            } catch (err) {}
          }
        }
      });
      res.on('end', () => {
        setTimeout(() => subscribeWorkspaceEvents(baseUrl), 3000);
      });
      res.on('error', () => {
        setTimeout(() => subscribeWorkspaceEvents(baseUrl), 5000);
      });
    });
    sseReq.on('error', () => {
      setTimeout(() => subscribeWorkspaceEvents(baseUrl), 5000);
    });
  } catch (e) {}
}

function cleanupDevStack() {
  if (!devStackSpawned) return;
  try {
    const scriptPath = path.resolve(__dirname, '../dev-sqlite.ps1');
    spawn('powershell.exe', ['-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Stop'], {
      cwd: path.resolve(__dirname, '..'),
      stdio: 'ignore',
      windowsHide: true,
    });
  } catch (e) {}
}

function ensureDevStackRunning() {
  if (isPackaged) {
    startProductionStack();
    return;
  }

  checkServerReady(TARGET_URL, (ready) => {
    if (ready) {
      console.log('[52hzAgents Desktop] Connected to local server at 127.0.0.1:3005.');
      subscribeWorkspaceEvents(`http://127.0.0.1:${serverPort || DEFAULT_PORT}`);
      return;
    }
    if (devStackSpawned) return;
    devStackSpawned = true;
    console.log('[52hzAgents Desktop] Starting dev-sqlite.ps1 stack...');
    const scriptPath = path.resolve(__dirname, '../dev-sqlite.ps1');
    const devServerProcess = spawn('powershell.exe', ['-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
      cwd: path.resolve(__dirname, '..'),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    devServerProcess.unref();
    setTimeout(() => subscribeWorkspaceEvents(`http://127.0.0.1:${serverPort || DEFAULT_PORT}`), 5000);
  });
}

/**
 * The tray menu is REBUILT, not built once.
 *
 * The "Start at login" checkbox read `app.getLoginItemSettings()` at the
 * moment the menu was constructed — at startup, once, for the life of the
 * process. Settings → General changes the same setting through
 * `app-set-autostart`, so after using it the tray showed the opposite of the
 * truth until the app was restarted. Two controls for one value, and one of
 * them lying.
 *
 * Strings are English because every other surface in this application is.
 */
function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Show 52hzAgent Studio',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Quick Bar',
      accelerator: 'Alt+Space',
      click: () => toggleQuickBar(),
    },
    { type: 'separator' },
    {
      label: 'Start at login',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
        // Re-read rather than trusting the click: the OS can refuse.
        buildTrayMenu();
      },
    },
    /*
      ALWAYS AVAILABLE, packaged or not. It answers "what does this window
      think its own geometry is" — the one question you cannot ask without
      devtools, which is exactly what a shipped build does not have. Onto the
      clipboard, so it can be pasted into a bug report without anyone reading
      numbers out loud.
    */
    { type: 'separator' },
    { label: 'Copy window diagnostics', click: () => copyDiagnostics() },
    ...(devToolsEnabled ? [
      { label: 'Reload window', click: () => mainWindow?.reload() },
      { label: 'Developer tools', click: () => mainWindow?.webContents.toggleDevTools() },
    ] : []),
    { type: 'separator' },
    { label: 'Quit', click: () => { isQuitting = true; app.quit(); } },
  ]));
}

/**
 * 24. THE UNREAD COUNT HAS TO LEAVE THE WINDOW.
 *
 * `unreadNotificationCount` was computed, rendered in the Inbox header, and
 * went no further. Minimised to the tray — which is where this app spends most
 * of its life, since closing the window hides it — there was no way to learn
 * that an agent was waiting on an approval short of reopening the window and
 * looking.
 *
 * Three surfaces, because no single one exists everywhere: `setBadgeCount` is
 * the dock badge on macOS and Linux, `setOverlayIcon` is the taskbar corner on
 * Windows, and the tray tooltip is the fallback that works on all three. The
 * overlay image is drawn by the RENDERER and arrives here as a data URL —
 * the main process has no canvas, and a pre-baked dot cannot show a number.
 */
function applyUnreadCount(count, overlayDataUrl) {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;

  try {
    app.setBadgeCount(n);
  } catch (e) {
    // Unsupported on some Linux desktops; not worth a log line per update.
  }

  if (tray && !tray.isDestroyed()) {
    tray.setToolTip(n > 0 ? `52hzAgent Studio — ${n} unread` : '52hzAgent Studio');
  }

  if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return;
  try {
    if (n === 0 || !overlayDataUrl) {
      mainWindow.setOverlayIcon(null, '');
      return;
    }
    const { nativeImage } = require('electron');
    const image = nativeImage.createFromDataURL(overlayDataUrl);
    if (image.isEmpty()) return;
    mainWindow.setOverlayIcon(image, `${n} unread`);
  } catch (e) {
    console.warn('[52hzAgents] overlay icon failed:', e.message);
  }
}

/**
 * Window geometry, as the renderer actually sees it, onto the clipboard.
 *
 * `getTitlebarAreaRect()` is a Web API, so it lives in the renderer and the
 * main process asks for it rather than computing it. Everything gathered is a
 * measurement or a version string — nothing about the workspace, the threads
 * or the user — so this is safe to paste anywhere.
 *
 * `underCloseButton` is the decisive field: it names whatever element is
 * sitting at the point where the close button is drawn. If that is anything
 * other than the titlebar's own drag region, something is being painted
 * underneath the caption buttons and this says exactly what.
 */
async function copyDiagnostics() {
  const { clipboard, screen } = require('electron');
  try {
    const fromRenderer = await mainWindow.webContents.executeJavaScript(`(() => {
      const wco = navigator.windowControlsOverlay;
      const r = wco && wco.visible ? wco.getTitlebarAreaRect() : null;
      const cs = getComputedStyle(document.documentElement);
      const el = document.elementFromPoint(window.innerWidth - 30, 18);
      const describe = (n) => n ? (n.tagName.toLowerCase()
        + (n.id ? '#' + n.id : '')
        + (typeof n.className === 'string' && n.className.trim()
            ? '.' + n.className.trim().split(' ').filter(Boolean).slice(0, 5).join('.')
            : '')) : null;
      return {
        wcoVisible: !!(wco && wco.visible),
        rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
        innerWidth: window.innerWidth,
        measuredInset: r ? Math.round(window.innerWidth - (r.x + r.width)) : null,
        cssInset: cs.getPropertyValue('--window-controls-inset').trim(),
        cssTitlebarHeight: cs.getPropertyValue('--titlebar-height').trim(),
        devicePixelRatio: window.devicePixelRatio,
        underCloseButton: describe(el),
        underCloseButtonParent: describe(el && el.parentElement),
      };
    })()`);
    const display = screen.getPrimaryDisplay();
    clipboard.writeText(JSON.stringify({
      ...fromRenderer,
      packaged: isPackaged,
      platform: process.platform,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      displayScaleFactor: display.scaleFactor,
      displaySize: `${display.size.width}x${display.size.height}`,
      windowBounds: mainWindow.getBounds(),
      maximized: mainWindow.isMaximized(),
      titlebarHeightConstant: TITLEBAR_HEIGHT,
      windowControlsInsetConstant: 138,
    }, null, 2));
    if (Notification.isSupported()) {
      new Notification({
        title: '52hzAgent Studio',
        body: 'Window diagnostics copied to clipboard',
      }).show();
    }
  } catch (e) {
    clipboard.writeText(`diagnostics failed: ${e && e.message}`);
    console.error('[52hzAgents] diagnostics failed:', e);
  }
}

function createTray() {
  try {
    const { nativeImage } = require('electron');
    const icoPath = getAssetPath('icon.ico');
    const pngPath = getAssetPath('tray-icon.png');
    let trayIcon = null;
    if (process.platform === 'win32' && fs.existsSync(icoPath)) {
      trayIcon = nativeImage.createFromPath(icoPath);
    } else if (fs.existsSync(pngPath)) {
      trayIcon = nativeImage.createFromPath(pngPath);
    }
    if (!trayIcon || trayIcon.isEmpty()) {
      console.log('[52hzAgents Desktop] Tray icon not found or empty, tray setup skipped');
      return;
    }
    tray = new Tray(trayIcon);
    tray.setToolTip('52hzAgent Studio');

    buildTrayMenu();

    // Windows opens a tray app on a single click; the double-click binding
    // below is the macOS/Linux idiom and was the only one here, so on Windows
    // clicking the icon appeared to do nothing.
    if (process.platform === 'win32') {
      tray.on('click', () => {
        if (!mainWindow) return;
        mainWindow.show();
        mainWindow.focus();
      });
    }

    tray.on('double-click', () => {
      if (mainWindow) {
        if (mainWindow.isVisible()) {
          mainWindow.hide();
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    });
  } catch (e) {
    console.log('[52hzAgents Desktop] Tray setup skipped:', e.message);
  }
}

function createMainWindow() {
  const appIconPath = getAssetPath(process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  const windowState = readWindowState();
  const colors = windowColors();
  mainWindow = new BrowserWindow({
    width: windowState.width,
    height: windowState.height,
    x: windowState.x,
    y: windowState.y,
    minWidth: 960,
    minHeight: 640,
    title: '52hzAgent Studio',
    icon: appIconPath,
    backgroundColor: process.platform === 'darwin' ? '#00000000' : colors.background,
    darkTheme: nativeTheme.shouldUseDarkColors,
    show: false,
    titleBarStyle: 'hidden',
    /*
      MICA IS OFF, AND THIS IS THE REASON THE WINDOW COULD NOT BE DRAGGED.

      electron/electron#41824 — "Maximizing a frameless window with background
      material (Mica) permanently breaks the window" — and #52063, where
      `-webkit-app-region: drag` becomes ineffective. PERMANENTLY is the word
      that matters: a stale app-region cache goes bad after a window event and
      recovers after the next one, which is not what was happening here. The
      window stopped moving and stayed that way, which is this bug, and it
      arrived with the commit that turned Mica on.

      Two earlier attempts aimed at the wrong layer — a rAF cache-flip in the
      renderer, then dropping `backdrop-filter` off the drag regions. Neither
      could have worked, because the region was never the problem: the window's
      non-client area was.

      It also fixes something the design pass kept fighting. `backgroundMaterial`
      requires a transparent window and a transparent body, so every chrome
      surface was an rgba composited against whatever the system backdrop
      happened to be — the wallpaper, through a blur, at an unknown lightness.
      The sidebar and the view header carry the same token and still did not
      land on the same colour, and no value chosen in globals.css could be
      relied on to survive. Opaque chrome is a precondition for the palette
      meaning anything.

      Reversible in one line if Electron fixes it upstream. Keep the transparent
      `backgroundColor` for darwin below: macOS vibrancy is a different API and
      does not carry this bug.
    */
    ...(process.platform === 'darwin' ? { vibrancy: 'under-window' } : {}),
    // On macOS the traffic lights are inset to line up with the 36px band;
    // `titleBarOverlay` is a Windows/Linux-only option and is ignored there.
    trafficLightPosition: { x: 12, y: (TITLEBAR_HEIGHT - 16) / 2 },
    titleBarOverlay: {
      color: 'rgba(0, 0, 0, 0)',
      symbolColor: colors.muted,
      height: TITLEBAR_HEIGHT,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      webSecurity: true,
      // Enables <webview> for the Local Preview panel. A <webview> is its own
      // WebContents, which is the only way to show a dev server running on this
      // machine: an <iframe> in the renderer is blocked as mixed content when
      // the workspace is served over https, is refused outright by any target
      // sending X-Frame-Options, and can never expose its console to us.
      //
      // It also widens the attack surface, so `will-attach-webview` below locks
      // down what may be attached. Only this window gets the flag — the
      // quick-bar window has no use for it.
      webviewTag: true,
    },
  });

  // Flicker-free launch: show window gracefully once initial frame is ready to paint
  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      try {
        if (process.platform === 'win32') {
          mainWindow.setOverlayIcon(null, '');
        }
      } catch {}
    }
  });

  // Safety fallback to guarantee the window is revealed even if ready-to-show does not fire
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  }, 1000);

  if (windowState.maximized) mainWindow.maximize();

  /*
    Applied on every completed load, not once after the first: `setZoomLevel`
    is per-frame-origin and Chromium resets it on navigation, so a reload or a
    route change inside the app would otherwise snap back to 100%.
  */
  mainWindow.webContents.on('did-finish-load', () => {
    try {
      mainWindow.webContents.setZoomLevel(readZoomLevel());
    } catch (e) {}
  });

  const saveZoom = debounce(() => {
    try {
      persistZoomLevel(mainWindow.webContents.getZoomLevel());
    } catch (e) {}
  }, 400);
  mainWindow.webContents.on('zoom-changed', saveZoom);
  // The menu roles change the zoom without emitting `zoom-changed` (that event
  // is for ctrl+wheel only), so the accelerators are sampled on their own.
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (!(input.control || input.meta) || input.type !== 'keyUp') return;
    if (['=', '+', '-', '_', '0'].includes(input.key)) saveZoom();
  });

  const saveState = debounce(() => persistWindowState(mainWindow), 400);
  mainWindow.on('resize', saveState);
  mainWindow.on('move', saveState);
  mainWindow.on('maximize', saveState);
  mainWindow.on('unmaximize', saveState);

  /*
    Tell the renderer whenever the OS has rebuilt the window's non-client area.

    `titleBarStyle: 'hidden'` means the ONLY thing that moves this window is the
    `-webkit-app-region: drag` band the renderer draws. Chromium collects those
    rectangles once and caches them, and a maximise / restore / re-show can
    leave that cache pointing at the old frame — at which point the titlebar
    looks the same and drags nothing. `DesktopIntegration` listens for this and
    re-asserts the region, which forces the collection to run again.

    `show` is in the list because the close button hides the window to the tray
    rather than destroying it, so the common path back into the app is a
    `show()` rather than a fresh window.
  */
  const notifyWindowState = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-state-changed');
    }
  };
  mainWindow.on('maximize', notifyWindowState);
  mainWindow.on('unmaximize', notifyWindowState);
  mainWindow.on('restore', notifyWindowState);
  mainWindow.on('show', notifyWindowState);
  mainWindow.on('enter-full-screen', notifyWindowState);
  mainWindow.on('leave-full-screen', notifyWindowState);
  // 'close' rather than 'closed': the window still has bounds to read here.
  mainWindow.on('close', () => persistWindowState(mainWindow));

  const splashHtml = `
    <html>
      <head><meta charset="utf-8"><title>52hzAgent Studio</title></head>
      <body style="background:${colors.background};color:${colors.text};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;user-select:none;-webkit-user-select:none;overflow:hidden;">
        <div style="display:flex;flex-direction:column;align-items:center;gap:16px;">
          <div style="width:36px;height:36px;border:3px solid color-mix(in srgb, currentColor 14%, transparent);border-top-color:#3b82f6;border-radius:50%;animation:spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;"></div>
          <div style="font-size:15px;font-weight:600;letter-spacing:-0.01em;">52hzAgent Studio</div>
          <div style="font-size:12px;color:${colors.muted};">正在连接本地服务...</div>
        </div>
        <style>@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }</style>
      </body>
    </html>
  `;
  mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml)}`);

  // Download lifecycle & OS Taskbar progress
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const filename = item.getFilename();
    item.on('updated', (_evt, state) => {
      if (state === 'progressing') {
        const received = item.getReceivedBytes();
        const total = item.getTotalBytes();
        const percent = total > 0 ? Math.round((received / total) * 100) : 0;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setProgressBar(total > 0 ? received / total : 0.5);
          mainWindow.webContents.send('download-progress', {
            filename,
            received,
            total,
            percent,
          });
        }
      } else if (state === 'interrupted') {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setProgressBar(-1);
          mainWindow.webContents.send('download-failed', { filename, state: 'interrupted' });
        }
      }
    });

    item.once('done', (_evt, state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setProgressBar(-1);
        if (state === 'completed') {
          const savePath = item.getSavePath();
          mainWindow.webContents.send('download-complete', { filename, savePath });
        } else if (state === 'cancelled') {
          mainWindow.webContents.send('download-cancelled', { filename });
        } else {
          mainWindow.webContents.send('download-failed', { filename, state });
        }
      }
    });
  });

  // Crash recovery & responsiveness monitoring
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logToFile('ERROR', 'Render process gone:', JSON.stringify(details));
    if (details.reason !== 'clean-exit' && details.reason !== 'killed') {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: '52hzAgents: 页面异常',
        message: '窗口渲染进程发生意外退出。',
        detail: `退出原因: ${details.reason} (错误代码: ${details.exitCode})。是否尝试重新加载？`,
        buttons: ['重新加载 (Reload)', '关闭窗口 (Close)'],
        defaultId: 0,
        cancelId: 1,
      }).then(({ response }) => {
        if (response === 0 && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.reload();
        }
      }).catch(() => {});
    }
  });

  mainWindow.on('unresponsive', () => {
    logToFile('WARN', 'Main window became unresponsive');
  });

  // Guard every <webview> attach. Two independent things are enforced here:
  //
  //  1. The child gets no preload and no node integration, whatever the
  //     renderer asked for. Without this a compromised renderer could attach a
  //     webview that runs with the app's own preload bridge.
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;

    let allowed = false;
    try {
      const u = new URL(params.src);
      allowed = u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      allowed = false;
    }

    if (!allowed) {
      console.warn(`[preview] blocked non-http(s) webview src: ${params.src}`);
      event.preventDefault();
    }
  });

  /*
    A real menu, not `Menu.setApplicationMenu(null)`.

    Passing null removed the menu bar — which is what was wanted, the app has
    its own titlebar — but it also took every standard accelerator with it.
    Ctrl/Cmd +/-/0 did nothing, so the window had no zoom at all; Cmd+Q, Cmd+W
    and the Edit roles were gone on macOS, where they are not optional. The
    menu is built from roles and then hidden on Windows/Linux
    (`autoHideMenuBar` + `setMenuBarVisibility(false)`), which keeps the
    accelerators live without drawing a menu bar inside our titlebar.
  */
  const isMac = process.platform === 'darwin';

  /*
    MENU ITEMS THAT ARE THIS APPLICATION, not Chromium.

    Every entry below was previously a Chromium `role` — zoom, fullscreen,
    window. Nothing the app itself can do appeared anywhere in the menu, which
    on macOS (where the bar is always drawn) read as an empty shell.

    `registerAccelerator: false` is the load-bearing flag. These keys are
    already bound in the renderer (components/layout/global-shortcuts.tsx),
    which owns the context needed to decide what "close the topmost panel"
    means. Registering them here too would take the key away from that handler
    and route it through IPC instead — two implementations of one binding, and
    the menu's would win silently. With the flag off the item still PRINTS the
    accelerator, which is the whole point of putting it in a menu, and clicking
    it still works. The key itself stays where it was.
  */
  const command = (label, id, accelerator) => ({
    label,
    ...(accelerator ? { accelerator, registerAccelerator: false } : {}),
    click: () => mainWindow?.webContents.send('menu-command', id),
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        // No accelerator: Chrome and Safari reserve CmdOrCtrl+N for a new
        // window and will not let the page cancel it, so the renderer binds
        // plain `C` instead and this item is the discoverable half of that.
        command('New Chat', 'new-chat'),
        command('Command Palette…', 'palette', 'CmdOrCtrl+K'),
        { type: 'separator' },
        command('Settings…', 'settings', 'CmdOrCtrl+,'),
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Go',
      submenu: [
        command('Threads', 'go:threads'),
        command('Tasks', 'go:tasks'),
        command('Agent Dashboard', 'go:mission'),
        command('Files', 'go:files'),
        command('Knowledge', 'go:knowledge'),
        command('Skills', 'go:skills'),
        command('Routines', 'go:routines'),
        command('Inbox', 'go:inbox'),
        command('Browser', 'go:browser'),
      ],
    },
    {
      label: 'View',
      submenu: [
        /*
          Reload, Force Reload and Inspect are DEVELOPMENT items.

          A shipped desktop application has no "reload the page", because it
          has no page — offering one tells the user this is a browser in a
          costume, and gives them a way to throw away in-flight state that no
          native app would. The right-click menu already gated Inspect Element
          on `!isPackaged`; the View menu did not, so F5 and Ctrl+R stayed live
          in the build users actually run.
        */
        ...(devToolsEnabled ? [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
        ] : []),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        // Ctrl+- only reaches the app as Ctrl+Shift+- on some layouts, so the
        // usual second binding is registered explicitly.
        { role: 'zoomOut' },
        { role: 'zoomOut', accelerator: 'CmdOrCtrl+Shift+-', visible: false },
        { type: 'separator' },
        command('Toggle Sidebar', 'toggle-sidebar', 'CmdOrCtrl+B'),
        command('Toggle Studio Panel', 'toggle-studio', 'CmdOrCtrl+\\'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      label: 'Help',
      submenu: [
        command('Keyboard Shortcuts', 'shortcuts', '?'),
        { type: 'separator' },
        {
          label: 'Open Logs Folder',
          click: () => {
            if (!fs.existsSync(LOGS_DIR)) {
              fs.mkdirSync(LOGS_DIR, { recursive: true });
            }
            shell.openPath(LOGS_DIR);
          },
        },
        {
          label: 'Documentation & GitHub',
          click: () => shell.openExternal('https://github.com/woowonjae1/52hzAgents'),
        },
      ],
    },
  ]));
  if (!isMac) {
    mainWindow.setAutoHideMenuBar(true);
    mainWindow.setMenuBarVisibility(false);
  }

  /*
    Right-click. Without this there is no way to copy selected text with the
    mouse, no paste into an input, and no spelling suggestions — all three are
    things people reach for in a window without thinking, and their absence is
    read as the app being broken rather than as a missing feature.
  */
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const items = [];

    // `dictionarySuggestions` is documented as an array but is only populated
    // for a misspelled word in an editable field, and is absent otherwise —
    // reading `.slice` off it unguarded threw inside the handler, which
    // Electron swallows, so no menu appeared at all anywhere in the app.
    const suggestions = Array.isArray(params.dictionarySuggestions)
      ? params.dictionarySuggestions.slice(0, 5)
      : [];
    for (const suggestion of suggestions) {
      items.push({
        label: suggestion,
        click: () => mainWindow?.webContents.replaceMisspelling(suggestion),
      });
    }
    if (items.length) items.push({ type: 'separator' });

    if (params.linkURL) {
      items.push(
        { label: 'Open Link in Browser', click: () => shell.openExternal(params.linkURL) },
        { label: 'Copy Link Address', click: () => require('electron').clipboard.writeText(params.linkURL) },
        { type: 'separator' },
      );
    }

    if (params.isEditable) {
      items.push(
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
        { role: 'pasteAndMatchStyle' }, { role: 'selectAll' },
      );
    } else if (params.selectionText) {
      items.push({ role: 'copy' }, { role: 'selectAll' });
    } else {
      items.push({ role: 'selectAll' });
    }

    if (!isPackaged) {
      items.push(
        { type: 'separator' },
        { label: 'Inspect Element', click: () => mainWindow?.webContents.inspectElement(params.x, params.y) },
      );
    }

    try {
      Menu.buildFromTemplate(items).popup({ window: mainWindow });
    } catch (e) {
      // An exception thrown in this handler is swallowed by Electron, which is
      // how a bad `dictionarySuggestions` read silently disabled right-click
      // everywhere. Log rather than disappear.
      console.error('[52hzAgents] context menu failed:', e);
    }
  });


  mainWindow.webContents.on('before-input-event', (event, input) => {
    // Same rule as the View menu above: no devtools or reload key unless the
    // build was started with the flag.
    if (!devToolsEnabled) {
      if (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r')) {
        event.preventDefault();
      }
      return;
    }
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      mainWindow.webContents.toggleDevTools();
    }
  });

  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`[Renderer Console] [${level}] ${message} (${sourceId}:${line})`);
  });

  let isAppLoaded = false;
  let retryCount = 0;
  const maxRetries = 60;

  function loadAppUrl() {
    if (isAppLoaded) return;
    checkServerReady(TARGET_URL, (ready) => {
      if (isAppLoaded) return;
      if (ready) {
        isAppLoaded = true;
        mainWindow.webContents.session.clearCache().catch(() => {}).finally(() => {
          mainWindow.loadURL(TARGET_URL);
        });
      } else if (retryCount < maxRetries) {
        retryCount++;
        setTimeout(loadAppUrl, 600);
      } else {
        isAppLoaded = true;
        mainWindow.loadURL(`data:text/html;charset=utf-8,
          <html>
            <body style="background:#09090b;color:#f4f4f5;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;">
              <h2>无法连接到 52hzAgents 本地服务</h2>
              <p style="color:#a1a1aa">目标地址: ${TARGET_URL}</p>
              <button onclick="location.reload()" style="background:#27272a;color:#fff;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;margin-top:16px;">重新尝试连接</button>
            </body>
          </html>
        `);
      }
    });
  }

  loadAppUrl();

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('file:') || url.startsWith('vscode:') || url.startsWith('cursor:')) {
      try {
        if (url.startsWith('file:')) {
          let filePath = decodeURIComponent(url.replace(/^file:\/\/\/?/i, '')).split('#')[0];
          filePath = filePath.replace(/:L\d+.*$/i, '').replace(/:\d+(?::\d+)?$/, '');
          if (process.platform === 'win32') {
            if (filePath.startsWith('/') && /^[a-zA-Z]:/i.test(filePath.slice(1))) {
              filePath = filePath.slice(1);
            }
            filePath = filePath.replace(/\//g, '\\');
          }
          const fs = require('fs');
          if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
            if (process.platform === 'win32') {
              const { exec } = require('child_process');
              exec(`explorer.exe "${filePath}"`);
            } else {
              shell.openPath(filePath);
            }
          } else {
            shell.openPath(filePath);
          }
        } else {
          shell.openExternal(url);
        }
      } catch (e) {
        console.error('[52hzAgents] Failed to open local file link:', e);
      }
      return { action: 'deny' };
    }
    if (url.startsWith('http:') || url.startsWith('https:')) {
      const isInternal =
        (serverPort && (url.includes(`127.0.0.1:${serverPort}`) || url.includes(`localhost:${serverPort}`))) ||
        url.includes('127.0.0.1:3005') ||
        url.includes('localhost:3005') ||
        url.includes('/api/files/');
      if (isInternal) {
        /*
          THIS BRANCH USED TO BE A SILENT DEAD END.

          `deny` with nothing after it is what made the file preview's Download
          button do literally nothing in the desktop build: the renderer called
          `window.open('http://127.0.0.1:8000/v1/files/<id>?token=…')`, this
          matched `isInternal`, the window was denied, and no download, error
          or toast followed. In a browser tab the same code worked, which is
          exactly why it survived.

          Opening an app URL in a new window is still wrong — there is no
          browser chrome to put it in, and the URL carries the session token.
          So it is turned into what the caller actually meant: a download,
          which `will-download` below hands to a native Save As dialog.
        */
        try {
          mainWindow.webContents.downloadURL(url);
        } catch (e) {
          console.error('[52hzAgents] internal downloadURL failed:', e);
        }
        return { action: 'deny' };
      }
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'deny' };
  });

  /*
    DOWNLOADS ARE A NATIVE OPERATION.

    Every "export", "download" and "save" in this app built an `<a download>`
    and clicked it. In a browser that is correct. In a window with no download
    shelf, no downloads page and no Ctrl+J, the file lands somewhere the user
    cannot see, with no confirmation that anything happened at all — the click
    produces silence, twice over, because the in-app toast says "Downloading"
    and then nothing ever says "done".

    Electron prompts for a save location on its own when `setSavePath` is not
    called; what it does not do is tell the renderer how it went. So: give the
    dialog a sensible default name, and report the outcome back with the final
    path, which is what lets the toast offer "Show in folder" — the one gesture
    that makes a saved file feel like it exists.
  */
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const filename = item.getFilename();
    try {
      item.setSaveDialogOptions({
        defaultPath: path.join(app.getPath('downloads'), filename),
      });
    } catch (e) {
      // Older Electron, or a download the dialog cannot describe. The default
      // routine still prompts; only the pre-filled name is lost.
    }

    const send = (channel, payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
      }
    };

    item.on('updated', (_e, state) => {
      if (state !== 'progressing') return;
      const total = item.getTotalBytes();
      send('download-progress', {
        filename,
        received: item.getReceivedBytes(),
        total,
        // -1 rather than a fake 0: a server that sends no Content-Length gives
        // a total of 0, and a progress bar stuck at 0% reads as a hang.
        percent: total > 0 ? Math.round((item.getReceivedBytes() / total) * 100) : -1,
      });
    });

    item.once('done', (_e, state) => {
      if (state === 'completed') {
        send('download-complete', { filename, savePath: item.getSavePath() });
      } else if (state === 'cancelled') {
        // A cancelled download is the user closing the Save dialog. That is an
        // answer, not a failure, and must not raise an error toast.
        send('download-cancelled', { filename });
      } else {
        send('download-failed', { filename, state });
      }
    });
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      if (tray) {
        event.preventDefault();
        mainWindow.hide();
      } else {
        isQuitting = true;
        app.quit();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createQuickBarWindow() {
  quickBarWindow = new BrowserWindow({
    width: 740,
    height: 120,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    transparent: true,
    hasShadow: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });

  const quickBarUrl = TARGET_URL.endsWith('/')
    ? `${TARGET_URL}quickbar`
    : `${TARGET_URL}/quickbar`;

  quickBarWindow.loadURL(quickBarUrl).catch(() => {});

  quickBarWindow.on('blur', () => {
    if (quickBarWindow && quickBarWindow.isVisible()) {
      quickBarWindow.hide();
    }
  });
}

function positionQuickBar() {
  if (!quickBarWindow || quickBarWindow.isDestroyed()) return;
  try {
    const { screen } = require('electron');
    const cursor = screen.getCursorScreenPoint();
    const currentDisplay = screen.getDisplayNearestPoint(cursor);
    const { x, y, width, height } = currentDisplay.workArea;
    const [qWidth] = quickBarWindow.getSize();
    const targetX = Math.round(x + (width - qWidth) / 2);
    const targetY = Math.round(y + height * 0.24); // Raycast-style top 24% eye-level
    quickBarWindow.setPosition(targetX, targetY, false);
  } catch (e) {
    console.warn('[QuickBar] Failed to calculate screen position:', e);
  }
}

function toggleQuickBar() {
  if (!quickBarWindow || quickBarWindow.isDestroyed()) {
    createQuickBarWindow();
  }

  if (quickBarWindow.isVisible()) {
    quickBarWindow.hide();
  } else {
    positionQuickBar();
    quickBarWindow.show();
    quickBarWindow.focus();
  }
}

// OS Notification for Approvals
function showApprovalNotification(agentName, action, approvalId) {
  if (!Notification.isSupported()) return;

  const isWin = process.platform === 'win32';
  const notif = new Notification({
    title: `52hzAgents: 审批请求`,
    body: `Agent @${agentName} 请求执行: ${action}${isWin ? ' (点击前往处理)' : ''}`,
    actions: process.platform === 'darwin' ? [
      { type: 'button', text: 'Approve' },
      { type: 'button', text: 'Reject' },
    ] : [],
  });

  notif.on('action', (event, index) => {
    const decision = index === 0 ? 'approved' : 'rejected';
    const req = http.request(
      `http://127.0.0.1:${serverPort}/v1/approvals/${approvalId}`,
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' } }
    );
    req.write(JSON.stringify({ status: decision }));
    req.end();
  });

  notif.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
      mainWindow.flashFrame(false);
      mainWindow.webContents.send('navigate-approval', { approvalId, agentName, action });
    }
  });

  notif.show();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
    mainWindow.flashFrame(true);
  }
}

const recentDesktopNotifs = new Map();

// OS Native Notification for Tasks, Timers, Routines & Notifications
function showDesktopNotification({ title, body, channel, silent = false }) {
  if (!Notification.isSupported()) return;

  // If the app is currently open and focused by the user, do not interrupt with OS toasts
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) {
    return;
  }

  // Rate-limit / deduplicate identical notifications within 15 seconds
  const notifKey = `${title || ''}::${body || ''}`;
  const now = Date.now();
  if (recentDesktopNotifs.has(notifKey) && now - recentDesktopNotifs.get(notifKey) < 15000) {
    return;
  }
  recentDesktopNotifs.set(notifKey, now);
  if (recentDesktopNotifs.size > 80) {
    for (const [k, t] of recentDesktopNotifs.entries()) {
      if (now - t > 60000) recentDesktopNotifs.delete(k);
    }
  }

  const icoPath = getAssetPath('icon.ico');
  const pngPath = getAssetPath('tray-icon.png');
  let iconPath = undefined;
  if (process.platform === 'win32' && fs.existsSync(icoPath)) {
    iconPath = icoPath;
  } else if (fs.existsSync(pngPath)) {
    iconPath = pngPath;
  }

  const notif = new Notification({
    title: title || '52hzAgents',
    body: (body || '').slice(0, 300),
    icon: iconPath,
    silent: Boolean(silent),
  });

  notif.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.flashFrame(false);
      if (channel) {
        mainWindow.webContents.send('navigate-to-channel', channel);
      }
    }
  });

  notif.show();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused() && !silent) {
    mainWindow.flashFrame(true);
  }
}

// IPC Handlers
ipcMain.handle('show-os-notification', (event, opts) => {
  showDesktopNotification(opts || {});
  return true;
});
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow?.maximize();
  }
});
ipcMain.on('get-api-url-sync', (event) => {
  event.returnValue = `http://127.0.0.1:${serverPort || DEFAULT_PORT}`;
});
ipcMain.handle('get-api-url', () => `http://127.0.0.1:${serverPort || DEFAULT_PORT}`);
ipcMain.on('window-close', () => {
  if (tray) {
    mainWindow?.hide();
  } else {
    isQuitting = true;
    app.quit();
  }
});
ipcMain.handle('window-is-maximized', () => mainWindow?.isMaximized() ?? false);

ipcMain.on('get-window-theme-sync', (event) => {
  event.returnValue = themePreference;
});

ipcMain.on('window-theme-changed', (event, theme) => {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return;
  if (!isThemeSource(theme) || theme === themePreference) return;

  themePreference = theme;
  nativeTheme.themeSource = theme;
  try {
    const tempFile = `${THEME_STATE_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify({ theme }), 'utf8');
    fs.renameSync(tempFile, THEME_STATE_FILE);
  } catch (e) {
    logToFile('WARN', 'Failed to save theme preference:', e.message);
  }
});

ipcMain.on('window-set-progress-bar', (_event, progress) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setProgressBar(typeof progress === 'number' ? progress : -1);
  }
});

ipcMain.on('window-flash-frame', (_event, flag) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.flashFrame(Boolean(flag));
  }
});

ipcMain.on('quickbar:resize-height', (_event, height) => {
  if (!quickBarWindow || quickBarWindow.isDestroyed()) return;
  const clampedHeight = Math.max(100, Math.min(560, Math.round(height)));
  const [w, h] = quickBarWindow.getSize();
  if (h !== clampedHeight) {
    quickBarWindow.setSize(w, clampedHeight);
  }
});

ipcMain.handle('clipboard-write-text', (_event, text) => {
  try {
    clipboard.writeText(String(text || ''));
    return true;
  } catch {
    return false;
  }
});

ipcMain.on('quickbar-hide', () => {
  if (quickBarWindow && !quickBarWindow.isDestroyed()) {
    quickBarWindow.hide();
  }
});
ipcMain.on('main-window-open', (event, route) => {
  if (mainWindow) {
    if (route) {
      const fullUrl = route.startsWith('http') ? route : `${TARGET_URL.replace(/\/$/, '')}${route}`;
      mainWindow.loadURL(fullUrl);
    }
    mainWindow.show();
    mainWindow.focus();
  }
});

ipcMain.handle('app-get-autostart', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('app-set-autostart', (event, enabled) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  // The tray shows the same checkbox. Without this it keeps the value it read
  // at startup and disagrees with Settings for the rest of the session.
  buildTrayMenu();
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.on('set-unread-count', (_event, payload) => {
  const { count, overlayDataUrl } = payload || {};
  applyUnreadCount(count, overlayDataUrl);
});

// Instant Native Folder Picker (0ms delay using Win32 IFileDialog via Electron C++ API)
ipcMain.handle('dialog-open-folder', async (event, defaultPath) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    const result = await dialog.showOpenDialog(win, {
      title: '选择本地项目或工作区目录',
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  } catch (err) {
    console.error('[52hzAgents] Native dialog-open-folder error:', err);
    return null;
  }
});

// Shell local file & folder openers
ipcMain.handle('shell-open-path', async (event, pathStr) => {
  if (!pathStr) return false;
  try {
    if (pathStr.startsWith('http://') || pathStr.startsWith('https://')) {
      const isInternal =
        (serverPort && (pathStr.includes(`127.0.0.1:${serverPort}`) || pathStr.includes(`localhost:${serverPort}`))) ||
        pathStr.includes('127.0.0.1:3005') ||
        pathStr.includes('localhost:3005') ||
        pathStr.includes('/api/files/');
      if (!isInternal) {
        shell.openExternal(pathStr);
      }
      return true;
    }
    if (pathStr.startsWith('vscode:') || pathStr.startsWith('cursor:')) {
      shell.openExternal(pathStr);
      return true;
    }
    let cleanPath = decodeURIComponent(pathStr.replace(/^file:\/\/\/?/i, '')).split('#')[0];
    cleanPath = cleanPath.replace(/:L\d+.*$/i, '').replace(/:\d+(?::\d+)?$/, '');
    if (process.platform === 'win32') {
      if (cleanPath.startsWith('/') && /^[a-zA-Z]:/i.test(cleanPath.slice(1))) {
        cleanPath = cleanPath.slice(1);
      }
      cleanPath = cleanPath.replace(/\//g, '\\');
    }
    const fs = require('fs');
    // Nothing exists at that path. Reporting `true` here is how a click on an
    // unresolvable path came to raise a "Opened locally" toast: `openPath` fails,
    // `showItemInFolder` silently does nothing for a path that is not there, and
    // the handler said it worked anyway.
    if (!fs.existsSync(cleanPath)) {
      console.warn('[52hzAgents] shell-open-path: no such path:', cleanPath);
      return false;
    }

    const err = await shell.openPath(cleanPath);
    if (!err) return true;

    // `openPath` refuses files it has no handler for. Revealing the file in the
    // OS file manager is a real outcome, so it still counts as success — but
    // only if that call itself does not throw.
    try {
      shell.showItemInFolder(cleanPath);
      return true;
    } catch {
      console.error('[52hzAgents] shell-open-path failed:', cleanPath, err);
      return false;
    }
  } catch (e) {
    console.error('[52hzAgents] shell-open-path error:', e);
    return false;
  }
});

ipcMain.handle('shell-show-item', async (event, pathStr) => {
  if (!pathStr) return false;
  try {
    let cleanPath = decodeURIComponent(pathStr.replace(/^file:\/\/\/?/, '')).split('#')[0];
    if (process.platform === 'win32') {
      if (cleanPath.startsWith('/') && /^[a-zA-Z]:/.test(cleanPath.slice(1))) {
        cleanPath = cleanPath.slice(1);
      }
      cleanPath = cleanPath.replace(/\//g, '\\');
    }
    shell.showItemInFolder(cleanPath);
    return true;
  } catch (e) {
    console.error('[52hzAgents] shell-show-item error:', e);
    return false;
  }
});

// Single Instance Lock & Protocol Dispatcher
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.setAlwaysOnTop(true);
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(false);

      // Extract custom URL scheme if launched via 52hzagents://
      const urlArg = commandLine && commandLine.find((arg) => typeof arg === 'string' && arg.startsWith('52hzagents://'));
      if (urlArg && mainWindow.webContents) {
        mainWindow.webContents.send('open-protocol-url', urlArg);
      }
    }
  });

  app.on('open-url', (event, url) => {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
      if (mainWindow.webContents) {
        mainWindow.webContents.send('open-protocol-url', url);
      }
    }
  });
}

app.whenReady().then(async () => {
  if (!gotTheLock) return;
  nativeTheme.themeSource = themePreference ?? 'dark';
  nativeTheme.on('updated', updateWindowColors);
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.52hzagents.app');

    // Windows Taskbar JumpList
    try {
      app.setUserTasks([
        {
          program: process.execPath,
          arguments: '--action=new-chat',
          iconPath: process.execPath,
          iconIndex: 0,
          title: '新建会话 (New Chat)',
          description: '创建新的 Agent 对话',
        },
        {
          program: process.execPath,
          arguments: '--action=quickbar',
          iconPath: process.execPath,
          iconIndex: 0,
          title: '快速悬浮栏 (QuickBar)',
          description: '呼出快速提问浮窗',
        },
      ]);
    } catch (e) {
      logToFile('WARN', 'Failed to register JumpList tasks:', e.message);
    }
  }

  // Power Monitor (System Sleep / Wakeup Sync)
  if (powerMonitor) {
    powerMonitor.on('resume', () => {
      logToFile('INFO', 'System resumed from sleep');
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
        mainWindow.webContents.send('power-monitor-resume');
      }
    });
  }

  if (isPackaged) {
    await startProductionStack();
  } else {
    ensureDevStackRunning();
  }

  createMainWindow();
  createQuickBarWindow();
  createTray();

  // Register Global Hotkey (Alt + Space) to summon Quick Bar
  try {
    globalShortcut.register('Alt+Space', () => {
      toggleQuickBar();
    });
  } catch (e) {
    console.warn('[52hzAgents Desktop] Failed to register Alt+Space global shortcut:', e);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
      createQuickBarWindow();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  if (sseReq) sseReq.destroy();
  if (backendProcess) killProcessTree(backendProcess.pid);
  if (connectorProcess) killProcessTree(connectorProcess.pid);
  // Anything that left the trees above (terminals, reparented helpers) is
  // still in the job; releasing the guard takes it down.
  stopJobGuard();
  cleanupDevStack();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
