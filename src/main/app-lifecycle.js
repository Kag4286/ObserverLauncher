// App window lifecycle + auto-update + graceful quit (extracted from main.js).
const path = require('path');
const { app, BrowserWindow, protocol } = require('electron');
const { killTree } = require('./kill.js');
const { loadSettings } = require('./settings.js');
const { detectJava } = require('./java.js');
const { serverFiles } = require('./server-files.js');
const { startMetrics } = require('./server-lifecycle.js');
const { startAutoBackupWatcher } = require('./backups.js');
const { startScheduler } = require('./scheduler.js');
const { cleanOrphanTmp } = require('./fs-utils.js');
const { getAllowedAppUrl } = require('./ipc-guard.js');
const logger = require('./logger.js');
const textures = require('./textures');

async function createWindow(ctx) {
  if (process.platform === 'win32') app.setAppUserModelId('dev.observerlauncher.minecraftservercontrol');
  const winOpts = {
    width: 1480, height: 930, minWidth: 1080, minHeight: 720,
    backgroundColor: '#08090a',
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'icons', 'observer.png'),
    // 2.4.0 (perf): backgroundThrottling lets Chromium throttle timers/rAF when the window is
    // hidden, cutting renderer CPU while the app sits in the tray. The live charts keep updating
    // because they are driven by IPC pushes, not rAF.
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: true }
  };
  if (process.platform === 'win32') Object.assign(winOpts, { titleBarStyle: 'hidden', titleBarOverlay: { color: '#08090a', symbolColor: '#e9edf0', height: 42 } });
  ctx.win = new BrowserWindow(winOpts);
  // SECURITY: the renderer must never navigate away from the bundled local index.html, attach
  // a <webview>, grant browser permissions, or create popup windows. Blocking arbitrary file://
  // navigations prevents dragged-and-dropped local HTML files from inheriting window.observer.
  const allowedAppUrl = getAllowedAppUrl();
  ctx.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ctx.win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  ctx.win.webContents.on('will-navigate', (e, url) => {
    const norm = u => { const c = String(u || '').split('#')[0].split('?')[0]; return process.platform === 'win32' ? c.toLowerCase() : c; };
    if (norm(url) !== norm(allowedAppUrl)) e.preventDefault();
  });
  try {
    ctx.win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    if (typeof ctx.win.webContents.session.setPermissionCheckHandler === 'function') {
      ctx.win.webContents.session.setPermissionCheckHandler(() => false);
    }
  } catch {}
  // v8.1.1 (low RAM): trim transient Chromium HTTP/image caches & terminate worldmap worker on minimize.
  ctx.win.on('minimize', () => {
    try { ctx.win.webContents.session.clearCache().catch(() => {}); } catch {}
    try { require('./worldmap-worker.js').terminate().catch(() => {}); } catch {}
    try { require('./worldmap.js').clearBiomeCaches(); } catch {}
  });
  await ctx.win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

// v6.0.0 H4: resolve the update policy from a settings object. Falls back to the old
// `autoCheckUpdates` boolean ONCE so an existing profile is not lost: true -> 'ask', false -> 'off'.
// Pure + exported so a test can pin it without electron-updater.
const UPDATE_POLICIES = ['auto', 'ask', 'off'];
function updatePolicyOf(settings) {
  const s = settings || {};
  if (UPDATE_POLICIES.includes(s.updatePolicy)) return s.updatePolicy;
  if (s.autoCheckUpdates === false) return 'off';
  return 'ask';
}

function setupAutoUpdater(ctx, ipcMain) {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  const policy = (() => { try { return updatePolicyOf(loadSettings()); } catch { return 'ask'; } })();
  autoUpdater.on('update-available', v => {
    ctx.send('app:update-available', v);
    // 'auto' downloads the update as soon as it is known; 'ask'/'off' wait for the user.
    if (policy === 'auto') { try { autoUpdater.downloadUpdate().catch(() => {}); } catch {} }
  });
  autoUpdater.on('update-not-available', () => ctx.send('app:update-none', {}));
  autoUpdater.on('download-progress', p => ctx.send('app:update-progress', p));
  autoUpdater.on('update-downloaded', () => ctx.send('app:update-downloaded', {}));
  // BUGFIX: no error handler meant a failed check/download (offline, 404 asset, bad signature)
  // silently did nothing — the button stayed on "Checking…" forever. Surface it to the renderer.
  autoUpdater.on('error', err => ctx.send('app:update-error', { message: err?.message || String(err) }));
  // Only check automatically when actually packaged — electron-updater has no app-update.yml in dev.
  // 'off' skips the startup check entirely; the manual button still works either way.
  if (app.isPackaged && policy !== 'off') autoUpdater.checkForUpdates().catch(err => ctx.send('app:update-error', { message: err?.message || String(err) }));

  // Every handler resolves {ok:false} instead of rejecting, so the renderer's await never throws
  // an unhandled rejection and the UI can always show a reason.
  const guard = fn => async (...args) => {
    if (!app.isPackaged) return { ok: false, error: 'Updates are only available in the installed build.' };
    try { return { ok: true, result: await fn(...args) }; }
    catch (err) { const message = err?.message || String(err); ctx.send('app:update-error', { message }); return { ok: false, error: message }; }
  };
  ipcMain.handle('app:check-update', guard(() => autoUpdater.checkForUpdates()));
  ipcMain.handle('app:download-update', guard(() => autoUpdater.downloadUpdate()));
  ipcMain.handle('app:quit-install', async () => {
    try {
      // BUGFIX (2.5.0): quitAndInstall() triggers an app quit -> before-quit. setupQuitHandler
      // preventDefault()s that event while a server is running (to let the world save), which can
      // leave the NSIS installer half-triggered / the update not applied. So STOP the server FIRST
      // and wait for the process to exit, then install with a clean quit path.
      if (ctx.serverProcess && ctx.serverStatus !== 'stopped') {
        ctx.manualStop = true;               // the exit handler must not auto-restart
        try { clearTimeout(ctx.restartTimer); } catch {}
        try { const { sendConsoleCommand } = require('./server-lifecycle.js'); await sendConsoleCommand(ctx, 'stop'); }
        catch { try { if (ctx.serverProcess?.stdin?.writable) ctx.serverProcess.stdin.write('stop\r\n'); } catch {} }
        const deadline = Date.now() + 30000;
        while (ctx.serverProcess && Date.now() < deadline) await new Promise(r => setTimeout(r, 300));
        // Still alive after 30s -> force-kill so the installer can proceed (world may not be fully saved).
        if (ctx.serverProcess) { try { require('./kill.js').killTree(ctx.serverProcess.pid); } catch {} await new Promise(r => setTimeout(r, 500)); }
      }
      autoUpdater.quitAndInstall();
      return { ok: true };
    } catch (err) { return { ok: false, error: err?.message || String(err) }; }
  });
}

// Unified shutdown coordinator (replaces the split before-quit handlers in main.js + app-lifecycle.js).
// Stops all auxiliary servers/services, clears all per-instance timers/watchers, sends graceful
// RCON-first `stop` to every running instance, and returns live status helpers so quit finishes
// immediately when servers exit (fixing the 10-second hang caused by polling a stale PID snapshot).
function shutdownAll(ctx, opts = {}) {
  const killFn = typeof opts.killFn === 'function' ? opts.killFn : killTree;
  const sendStopFn = typeof opts.sendStopFn === 'function'
    ? opts.sendStopFn
    : ((c) => require('./server-lifecycle.js').sendConsoleCommand(c, 'stop'));

  // 1. Stop auxiliary services & flush metrics (Prometheus, Remote, MCP, Discord RPC, Tunnels).
  try { if (typeof ctx.stopPrometheus === 'function') ctx.stopPrometheus(); } catch (e) { logger.warn('shutdown', 'stopPrometheus failed', e); }
  try { if (typeof ctx.stopRemoteServer === 'function') ctx.stopRemoteServer(); } catch (e) { logger.warn('shutdown', 'stopRemoteServer failed', e); }
  try { if (typeof ctx.stopMcpServer === 'function') ctx.stopMcpServer(); } catch (e) { logger.warn('shutdown', 'stopMcpServer failed', e); }
  try { if (ctx.discordRpc && typeof ctx.discordRpc.stop === 'function') ctx.discordRpc.stop(); } catch {}
  try {
    const stopT = opts.stopTunnelFn || require('./tunnel.js').stopTunnel;
    if (typeof stopT === 'function') stopT(ctx);
  } catch {}
  try {
    const stopP = opts.stopPinggyFn || require('./pinggy-tunnel.js').stopAllPinggy;
    if (typeof stopP === 'function') stopP(ctx);
  } catch {}
  try { require('./metrics-store.js').flushAll(); } catch {}

  // 2. Clear timers and file watchers across ALL instances.
  clearInterval(ctx.sampleTimer);
  try {
    const ids = ctx.instances ? [...ctx.instances.keys()] : [];
    for (const id of ids) {
      const st = ctx.instances.get(id);
      if (!st) continue;
      clearTimeout(st.restartTimer);
      clearTimeout(st.stabilityTimer);
      clearTimeout(st.pinggyRestartTimer);
      clearTimeout(st.contentWatchDebounce);
      clearTimeout(st.edWatchDebounce);
      clearInterval(st.sampleTimer);
      clearInterval(st.autoPollTimer);
      clearInterval(st.autoBackupTimer);
      clearInterval(st.schedulerTimer);
      clearInterval(st.shutdownTimer);
      clearInterval(st.adoptWatchTimer);
      try { if (st.contentWatcher) st.contentWatcher.close(); } catch {}
      try { if (Array.isArray(st.contentWatchers)) st.contentWatchers.forEach(w => { try { w.close(); } catch {} }); } catch {}
      try { if (st.edWatcher) st.edWatcher.close(); } catch {}
    }
  } catch {}
  clearTimeout(ctx.restartTimer);
  clearTimeout(ctx.stabilityTimer);
  clearInterval(ctx.autoPollTimer);
  clearInterval(ctx.autoBackupTimer);
  clearInterval(ctx.schedulerTimer);

  // 3. Stop persistent helpers (PowerShell host + World Map worker thread).
  try { if (opts.disposeHelpers !== false) require('./platform/ps-host.js').dispose(); } catch {}
  try { if (opts.disposeHelpers !== false) require('./worldmap-worker.js').terminate().catch(() => {}); } catch {}

  // 4. Collect every running instance and issue a graceful stop (RCON-first, stdin fallback).
  const targets = [];
  const ids = [];
  try { for (const k of ctx.instances.keys()) ids.push(k); } catch {}
  const active = ctx.activeInstanceId || 'default';
  if (!ids.includes(active)) ids.push(active);
  for (const id of ids) {
    try {
      ctx.runInInstance(id, () => {
        const proc = ctx.serverProcess;
        const build = ctx.buildProcess;
        if (!proc && !build) return;
        const extra = [];
        if (ctx.monitoredPid) extra.push(ctx.monitoredPid);
        try {
          const rec = require('./runtime-state.js').getInstanceProcess(id);
          if (rec && rec.javaPid) extra.push(rec.javaPid);
        } catch {}
        targets.push({
          id,
          serverPid: proc && proc.pid ? proc.pid : (build && build.pid ? build.pid : null),
          extraPids: extra.filter(Boolean),
        });
        ctx.manualStop = true;
        if (proc) {
          Promise.resolve(sendStopFn(ctx)).catch(() => {
            try { if (proc.stdin && proc.stdin.writable) proc.stdin.write('stop\r\n'); } catch {}
          });
        }
        if (build && build.pid) { try { killFn(build.pid); } catch {} }
      });
    } catch {}
  }

  const isTargetAlive = (t) => {
    const st = ctx.instances && ctx.instances.get(t.id);
    if (!st) return false;
    return !!(st.serverProcess || st.buildProcess) && st.serverStatus !== 'stopped';
  };
  const isAnyAlive = () => targets.some(isTargetAlive);
  const forceKillSurvivors = () => {
    const killed = [];
    for (const t of targets) {
      if (!isTargetAlive(t)) continue;
      const st = ctx.instances && ctx.instances.get(t.id);
      const pids = new Set();
      if (st && st.serverProcess && st.serverProcess.pid) pids.add(st.serverProcess.pid);
      else if (t.serverPid) pids.add(t.serverPid);
      if (st && st.monitoredPid) pids.add(st.monitoredPid);
      for (const p of t.extraPids) pids.add(p);
      for (const pid of pids) {
        try { killFn(pid); killed.push(pid); } catch {}
      }
    }
    return killed;
  };
  return { targets, isAnyAlive, forceKillSurvivors };
}

function setupQuitHandler(ctx) {
  let quitHandled = false;
  app.on('before-quit', event => {
    if (quitHandled) return;
    const { targets, isAnyAlive, forceKillSurvivors } = shutdownAll(ctx);
    if (!targets.length || !isAnyAlive()) return;
    event.preventDefault();
    quitHandled = true;
    const deadline = Date.now() + 10000;
    const waitStop = setInterval(() => {
      if (isAnyAlive() && Date.now() < deadline) return;
      clearInterval(waitStop);
      if (isAnyAlive()) {
        logger.warn('shutdown', 'Graceful stop timed out after 10s; force-killing surviving servers');
        forceKillSurvivors();
      }
      setTimeout(() => app.quit(), 150);
    }, 200);
  });
}

async function initApp(ctx, ipcMain) {
  // Remove any .tmp-* orphan left by a crash mid-atomic-write (settings.json etc.).
  cleanOrphanTmp(app.getPath('userData'));
  textures.init({
    serverNames: () => {
      try {
        const root = ctx.currentServerPath || ctx.instances?.get(ctx.activeInstanceId || ctx.inst())?.serverPath || loadSettings().serverPath;
        const i = serverFiles(root);
        return [i.jar, i.launchScript, i.target && i.target.mc, i.nativeBinary].filter(Boolean);
      } catch { return []; }
    },
    // FEATURE (v6.0.0): mod item icons read their PNG straight from the server's mods/*.jar,
    // because the PrismarineJS mirror is vanilla-only. A getter so the active instance can change.
    modsDir: () => {
      const root = ctx.currentServerPath || ctx.instances?.get(ctx.activeInstanceId || ctx.inst())?.serverPath || loadSettings().serverPath;
      return root ? path.join(root, 'mods') : null;
    }
  });
  protocol.handle('tex', textures.handle);
  ctx.currentServerPath = loadSettings().serverPath;
  ctx.watchServerFolder();
  ctx.javaInfo = await detectJava(loadSettings().javaPath || 'java');
  startMetrics(ctx);
  startAutoBackupWatcher(ctx);
  startScheduler(ctx);
}

module.exports = { killTree, createWindow, setupAutoUpdater, setupQuitHandler, shutdownAll, initApp, updatePolicyOf, UPDATE_POLICIES };
