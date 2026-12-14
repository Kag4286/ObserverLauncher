// headless.js — the NO-WINDOW entry point (v3.0.0 Phase B3).
//
// WHY: the launcher's whole backend (feature modules + MCP tools) is already window-free after B1
// (dataDir) and B2 (ipc shim). This entry boots that same backend under plain `node src/headless.js`
// with NO Electron: no BrowserWindow, no auto-updater, no tex:// protocol, no single-instance lock.
// An AI / CLI then drives it over the existing MCP loopback server (Phase C) or via the shim (CLI).
//
// What it DOES reuse (identical to main.js):
//   - createContext() + every feature register*(ipcWrap, ctx) call
//   - the backend init steps of app-lifecycle.initApp() (java detect, folder watcher, metrics,
//     auto-backup watcher, scheduler) MINUS the GUI-only pieces (textures + tex protocol)
// What it DROPS (GUI-only):
//   - createWindow / setupAutoUpdater / setupQuitHandler / protocol scheme registration
//   - registerMcpConfirm + registerOrphanPrompt: they push GUI dialogs. Leaving ctx.onMcpConfirm
//     undefined makes server.js's confirmOnGui auto-DENY write/destroy cleanly (no 60s hang).
const fs = require('fs');
const { createContext } = require('./main/context.js');
const { createIpcShim } = require('./main/ipc-shim.js');
const { dataDir } = require('./main/data-dir.js');

// Feature modules (same set main.js registers, minus the two GUI-confirm ones).
const { registerServer } = require('./main/server-lifecycle.js');
const { registerBackups } = require('./main/backups.js');
const { registerPlayers } = require('./main/players.js');
const { registerMarketplace } = require('./main/marketplace.js');
const { registerModpacks } = require('./main/modpacks.js');
const { registerWizard } = require('./main/wizard.js');
const { registerSettings } = require('./main/settings-handlers.js');
const { registerContent } = require('./main/content-handlers.js');
const { registerTunnel, stopTunnel } = require('./main/tunnel.js');
const { registerPinggy } = require('./main/pinggy-tunnel.js');
const { registerDoctor } = require('./main/gui-doctor.js');
const { registerUpgrade } = require('./main/server-upgrade.js');

const { startMcpServer, stopMcpServer } = require('./mcp/server.js');
const { loadSettings } = require('./main/settings.js');
const { detectJava } = require('./main/java.js');
const { cleanOrphanTmp } = require('./main/fs-utils.js');
const { startMetrics } = require('./main/server-metrics.js');
const { startAutoBackupWatcher } = require('./main/backups.js');
const { startScheduler } = require('./main/scheduler.js');

// Build the headless runtime: ctx + shim + all feature handlers registered. Returns everything a
// caller (CLI, tests) needs to drive the backend. Pure wiring — safe to call from a test process.
function createHeadless() {
  const ctx = createContext();
  const shim = createIpcShim(ctx);
  const ipcWrap = shim.ipcMain;

  registerServer(ipcWrap, ctx);
  registerBackups(ipcWrap, ctx);
  registerPlayers(ipcWrap, ctx);
  registerMarketplace(ipcWrap, ctx);
  registerModpacks(ipcWrap, ctx);
  registerWizard(ipcWrap, ctx);
  registerSettings(ipcWrap, ctx);
  registerContent(ipcWrap, ctx);
  registerTunnel(ipcWrap, ctx);
  registerPinggy(ipcWrap, ctx);
  registerDoctor(ipcWrap, ctx);
  registerUpgrade(ipcWrap, ctx);

  // B4 (v3.0.0): explicit confirm policy. Headless has no dialog, so write/destroy are DENIED by
  // default (deliberate, audited) instead of relying on ctx.onMcpConfirm being undefined. Override
  // with OBSERVER_CONFIRM_MODE=allowlist + OBSERVER_CONFIRM_ALLOW=tool_a,tool_b for automation.
  const VALID_MODES = ['gui', 'auto-deny', 'allowlist'];
  const envMode = String(process.env.OBSERVER_CONFIRM_MODE || '').trim();
  ctx.confirmMode = VALID_MODES.includes(envMode) ? envMode : 'auto-deny';
  ctx.confirmAllow = String(process.env.OBSERVER_CONFIRM_ALLOW || '')
    .split(',').map(s => s.trim()).filter(Boolean);

  // Wire the MCP toggle the same way main.js does, so settings:save can start/stop it.
  ctx.startMcpServer = () => startMcpServer(ctx);
  ctx.stopMcpServer = () => stopMcpServer(ctx);
  // 3.3.0 remote management (headless is the natural host: a VPS with no window). Same hooks.
  const remote = require('./main/remote.js');
  ctx.startRemoteServer = async () => { try { await remote.startRemote(ctx); } catch (e) { try { ctx.appendLog('Remote start failed: ' + (e?.message || e), 'error'); } catch {} } };
  ctx.stopRemoteServer = () => { try { remote.stopRemote(ctx); } catch {} };
  // v6.0.0 F4: Prometheus endpoint lifecycle.
  const prom = require('./main/prometheus.js');
  ctx.startPrometheus = async () => { try { await prom.startPrometheus(ctx); } catch (e) { try { ctx.appendLog('Prometheus start failed: ' + (e?.message || e), 'error'); } catch {} } };
  ctx.stopPrometheus = () => { try { prom.stopPrometheus(ctx); } catch {} };

  return { ctx, shim, ipcWrap };
}

// Backend-only init mirroring app-lifecycle.initApp() minus the GUI pieces.
async function initHeadless(ctx) {
  // Remove any .tmp-* orphan left by a crash mid-atomic-write (settings.json etc.).
  try { cleanOrphanTmp(dataDir()); } catch {}
  try { ctx.seedInstances(); } catch {}
  try { ctx.currentServerPath = loadSettings().serverPath || ''; } catch {}
  // Bug 2 fix (v3.1.0): in a container the server folder is a volume (/server) but a fresh data dir
  // has an empty serverPath, so the launcher reported "no folder" and nothing could start — and the
  // CLI had no way to set it (MCP forbids serverPath by design). Auto-adopt the mounted folder when
  // settings is empty: OBSERVER_SERVER_DIR env, else /server if it exists as a directory.
  try {
    if (!ctx.currentServerPath) {
      const candidate = process.env.OBSERVER_SERVER_DIR || '/server';
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        ctx.currentServerPath = candidate;
        ctx.appendLog(`Adopted server folder ${candidate} (no serverPath configured).`, 'system');
      }
    }
  } catch {}
  // Persist the adopted path so the CLI/`observer status` see it too (no-op when already set).
  try {
    const s = loadSettings();
    if (ctx.currentServerPath && s.serverPath !== ctx.currentServerPath) { s.serverPath = ctx.currentServerPath; require('./main/settings.js').saveSettings(s); }
  } catch {}
  try { ctx.watchServerFolder(); } catch {}
  try { ctx.javaInfo = await detectJava(loadSettings().javaPath || 'java'); } catch {}
  try { startMetrics(ctx); } catch {}
  try { startAutoBackupWatcher(ctx); } catch {}
  try { startScheduler(ctx); } catch {}
}

// Full boot: init backend then start the MCP server if the user enabled it. Returns the runtime.
async function start() {
  const rt = createHeadless();
  await initHeadless(rt.ctx);
  try {
    const mcpOn = !!loadSettings().mcpEnabled;
    rt.ctx.currentMcpEnabled = mcpOn;
    if (mcpOn) startMcpServer(rt.ctx);
    const rOn = !!loadSettings().remoteEnabled;
    rt.ctx.currentRemoteEnabled = rOn;
    if (rOn) await rt.ctx.startRemoteServer();
    const pOn = !!loadSettings().prometheusEnabled;
    rt.ctx.currentPrometheusEnabled = pOn;
    if (pOn) await rt.ctx.startPrometheus();
  } catch {}
  return rt;
}

// Graceful shutdown: stop a running server, the tunnel and the MCP server. Safe to call when none
// are running. Returns a promise (callers that do not await it still work — the work is best-effort).
//
// D3 (v3.1.0): in a container the launcher is PID 1, so Docker's SIGTERM arrives HERE — if we just
// exited, the JVM child would be orphaned (and, as PID 1, this process is also the one that must
// reap it). So we send the server a graceful `stop`, wait for it to exit, and only then resolve.
async function stop(ctx) {
  // v13.2.1: Stop EVERY running instance (not only the active one) so background servers never orphan on shutdown.
  const stopOneInstance = async () => {
    if (!ctx.serverProcess || ctx.serverStatus === 'stopped' || ctx.serverStatus === 'stopping') return;
    ctx.manualStop = true;
    try { clearTimeout(ctx.restartTimer); } catch {}
    try { const { sendConsoleCommand } = require('./main/server-lifecycle.js'); await sendConsoleCommand(ctx, 'stop'); }
    catch { try { if (ctx.serverProcess?.stdin?.writable) ctx.serverProcess.stdin.write('stop\r\n'); } catch {} }
    const deadline = Date.now() + 15000;
    while (ctx.serverProcess && Date.now() < deadline) await new Promise(r => setTimeout(r, 300));
    // Still alive after 15s -> force-kill the tree so the container can exit.
    if (ctx.serverProcess) { try { require('./main/kill.js').killTree(ctx.serverProcess.pid); } catch {} await new Promise(r => setTimeout(r, 500)); }
  };
  try {
    const ids = ctx.instances && typeof ctx.instances.keys === 'function' ? [...ctx.instances.keys()] : [];
    const runningIds = ids.filter(id => {
      try { return ctx.runInInstance(id, () => !!(ctx.serverProcess && ctx.serverStatus !== 'stopped' && ctx.serverStatus !== 'stopping')); }
      catch { return false; }
    });
    if (runningIds.length) {
      await Promise.all(runningIds.map(id => Promise.resolve().then(() => ctx.runInInstance(id, stopOneInstance)).catch(() => {})));
    } else if (ctx.serverProcess && ctx.serverStatus !== 'stopped' && ctx.serverStatus !== 'stopping') {
      await stopOneInstance();
    }
  } catch {}
  try { stopTunnel(ctx); } catch {}
  try { const { stopAllPinggy } = require('./main/pinggy-tunnel.js'); stopAllPinggy(ctx); } catch {}
  try { if (typeof ctx.stopMcpServer === 'function') ctx.stopMcpServer(); } catch {}
  try { if (typeof ctx.stopRemoteServer === 'function') ctx.stopRemoteServer(); } catch {}
  try { if (typeof ctx.stopPrometheus === 'function') ctx.stopPrometheus(); } catch {}
  // Clear background timers and file watchers so short-lived CLI commands and headless shutdowns
  // exit cleanly with zero leaked handles.
  const clearInstHandles = () => {
    for (const k of ['sampleTimer', 'autoPollTimer', 'autoBackupTimer', 'schedulerTimer', 'restartTimer', 'shutdownTimer', 'adoptWatchTimer', 'stabilityTimer']) {
      if (ctx[k]) { try { clearInterval(ctx[k]); clearTimeout(ctx[k]); } catch {} ctx[k] = null; }
    }
    for (const wk of ['contentWatcher', 'edWatcher']) {
      if (ctx[wk] && typeof ctx[wk].close === 'function') { try { ctx[wk].close(); } catch {} ctx[wk] = null; }
    }
  };
  try {
    for (const id of [...ctx.instances.keys()]) {
      try { ctx.runInInstance(id, clearInstHandles); } catch {}
    }
  } catch {}
  try { clearInstHandles(); } catch {}
}

// Only auto-boot when run as a program (`node src/headless.js`), NOT when required by a test.
if (require.main === module) {
  process.on('uncaughtException', err => { try { console.error('[headless] uncaughtException:', err); } catch {} });
  process.on('unhandledRejection', reason => { try { console.error('[headless] unhandledRejection:', reason); } catch {} });
  // Container/PID-1 aware: await the graceful stop (server -> tunnel -> MCP) before exiting so the
  // JVM is shut down cleanly and reaped, not orphaned. A second signal forces an immediate exit.
  let shuttingDown = false;
  const shutdown = async (sig) => {
    if (shuttingDown) { try { console.error('[headless] second signal — exiting now'); } catch {} process.exit(1); }
    shuttingDown = true;
    try { console.error(`[headless] received ${sig}, shutting down…`); } catch {}
    try { if (module.exports.__ctx) await stop(module.exports.__ctx); } catch {}
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  start().then(rt => {
    module.exports.__ctx = rt.ctx;
    try { console.error(`[headless] ready — dataDir=${dataDir()} — MCP ${rt.ctx.mcpPort ? 'on :' + rt.ctx.mcpPort : 'off'}`); } catch {}
  }).catch(err => { try { console.error('[headless] boot failed:', err); } catch {} process.exit(1); });
}

module.exports = { createHeadless, initHeadless, start, stop };
