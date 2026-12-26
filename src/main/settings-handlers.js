// Settings / Dialogs / Remote IPC handlers + facade wiring for Instances, Java, and Integrations.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { dataDir } = require('./data-dir.js');
const { loadSettings, saveSettings, listInstances, redactSettingsForRenderer } = require('./settings.js');
const { detectJava } = require('./java.js');
const { requiredJavaForServer } = require('./server-java.js');
const { serverFiles, emptyServerFiles, readEula } = require('./server-files.js');
const { isSafeIp, isSafeJvmArgs, isSafeExecPath } = require('./validate.js');
const { registerInstanceHandlers, safeServerFolderToDelete } = require('./instances-handlers.js');
const { registerJavaHandlers, autoInstallJava, resolveAdoptiumAsset } = require('./java-installer.js');
const { registerIntegrationHandlers } = require('./integrations-handlers.js');

function registerSettings(ipcMain, ctx) {
  const { dialog, app } = require('electron');

  // Very first IPC the renderer calls at boot; must never reject and never expose raw backend secrets.
  ipcMain.handle('settings:get', async () => {
    const settings = loadSettings();
    const inst = listInstances();
    let files = emptyServerFiles(), eulaAccepted = false, javaRequired = null;
    try {
      files = serverFiles(ctx.currentServerPath);
      eulaAccepted = readEula(ctx.currentServerPath);
      javaRequired = requiredJavaForServer(ctx.currentServerPath, serverFiles) || null;
    } catch {}
    let geyser = null;
    try {
      if (files.geyser) {
        const { inspectGeyser } = require('./geyser.js');
        const { javaMajor } = require('./java.js');
        const hasFloodgate = [...(files.plugins || []), ...(files.mods || [])].some(x => /floodgate/i.test(x));
        geyser = inspectGeyser(ctx.currentServerPath, { floodgate: hasFloodgate, javaMajor: javaMajor(ctx.javaInfo && ctx.javaInfo.version) });
      }
    } catch { geyser = null; }
    return {
      settings: redactSettingsForRenderer(settings),
      instances: inst.instances,
      activeInstanceId: inst.activeInstanceId,
      java: ctx.javaInfo,
      files,
      geyser,
      eulaAccepted,
      status: ctx.serverStatus,
      running: ctx.serverStatus === 'running',
      logs: ctx.consoleBuffer,
      live: ctx.live,
      metricsHistory: ctx.metricsHistory,
      metricsLong: ctx.metricsLong,
      systemMemoryGB: Math.round(os.totalmem() / (1024 ** 3)),
      javaRequired,
      prometheus: { enabled: !!settings.prometheusEnabled, running: !!ctx.prometheusPort, port: ctx.prometheusPort || null },
      mcp: (() => {
        const running = !!ctx.mcpPort;
        let config = null;
        try {
          if (ctx.mcpLauncher && ctx.mcpLauncher.bridgeDst) {
            config = { command: ctx.mcpLauncher.command || process.execPath, args: [ctx.mcpLauncher.bridgeDst], env: { ELECTRON_RUN_AS_NODE: '1', OBSERVER_MCP_USERDATA: dataDir() } };
          } else {
            const { bridgeScriptPath } = require('../mcp/server.js');
            config = { command: process.execPath, args: [bridgeScriptPath()], env: { ELECTRON_RUN_AS_NODE: '1', OBSERVER_MCP_USERDATA: dataDir() } };
          }
        } catch {}
        return { enabled: !!ctx.mcpServer, running, port: ctx.mcpPort || null, autoAllowWrite: !!settings.mcpAutoAllowWrite, config };
      })(),
      remote: (() => {
        const { remoteSnapshot, remoteAddresses, remoteAddressesLabeled } = require('./remote.js');
        const snap = remoteSnapshot(settings);
        const port = ctx.remotePort || snap.port || 0;
        return {
          ...snap,
          running: !!ctx.remotePort,
          port: port || null,
          clients: ctx.remoteServer && typeof ctx.remoteServer.clientCount === 'function' ? ctx.remoteServer.clientCount() : 0,
          addresses: remoteAddresses(port),
          labeledAddresses: remoteAddressesLabeled(port),
        };
      })(),
      discordRpc: ctx.discordRpc ? ctx.discordRpc.getStatus() : undefined,
    };
  });

  ipcMain.handle('dialog:server-folder', async (_, opts) => {
    const suggested = path.join(app.getPath('documents'), 'ObserverLauncher Servers');
    if (opts?.suggestNew) { try { fs.mkdirSync(suggested, { recursive: true }); } catch {} }
    const r = await dialog.showOpenDialog(ctx.win, {
      properties: ['openDirectory', ...(opts?.suggestNew ? ['createDirectory'] : [])],
      title: opts?.title || 'Select Minecraft server folder',
      defaultPath: opts?.suggestNew ? suggested : undefined,
    });
    return r.canceled ? null : r.filePaths[0];
  });

  const pickExecutable = async (title) => {
    const r = await dialog.showOpenDialog(ctx.win, {
      title,
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'Executable', extensions: ['exe'] }] : [],
    });
    return r.canceled ? null : r.filePaths[0];
  };
  ipcMain.handle('dialog:playit-file', () => pickExecutable('Select the Playit agent executable'));
  ipcMain.handle('dialog:ssh-file', () => pickExecutable('Select the SSH executable'));

  // v13.2.0: Personal Theme custom wallpaper IPCs (safe local copy into dataDir)
  const themeWp = require('./theme-wallpaper.js');
  ipcMain.handle('theme:wallpaper-pick', async () => {
    try {
      const r = await dialog.showOpenDialog(ctx.win, {
        title: 'Choose background wallpaper',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      });
      if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
      return themeWp.saveWallpaperFromFile(r.filePaths[0]);
    } catch (e) { return { ok: false, error: e?.message || 'Could not load wallpaper image.' }; }
  });
  ipcMain.handle('theme:wallpaper-get', async () => {
    try {
      const s = loadSettings();
      return themeWp.readWallpaperDataUri(s.themeWallpaper || '');
    } catch { return { ok: true, fileName: '', dataUri: '' }; }
  });
  ipcMain.handle('theme:wallpaper-clear', async () => {
    try { return themeWp.clearWallpaper(); }
    catch (e) { return { ok: false, error: e?.message || 'Could not clear wallpaper.' }; }
  });

  ipcMain.handle('settings:save', async (_, settings) => {
    const prev = loadSettings();
    const incoming = { ...(settings || {}) };
    // Never let renderer overwrite backend-managed secrets directly; rotation uses rotateRemoteToken / rotateRemoteViewerToken.
    delete incoming.remoteToken;
    delete incoming.remoteViewerToken;
    delete incoming.rconPassword;
    delete incoming.hasRemoteToken;
    delete incoming.hasRemoteViewerToken;
    themeWp.sanitizeThemeSettings(incoming);
    const merged = { ...prev, ...incoming };
    const rotateRemoteToken = !!(settings && settings.rotateRemoteToken === true);
    const rotateRemoteViewerToken = !!(settings && settings.rotateRemoteViewerToken === true);
    const clearRemoteViewerToken = !!(settings && settings.clearRemoteViewerToken === true);
    delete merged.rotateRemoteToken;
    delete merged.rotateRemoteViewerToken;
    delete merged.clearRemoteViewerToken;
    if (rotateRemoteToken) merged.remoteToken = '';
    if (rotateRemoteViewerToken) merged.remoteViewerToken = require('./remote.js').newRemoteToken();
    if (clearRemoteViewerToken) merged.remoteViewerToken = '';

    // Validate JVM args (GUI policy: block control chars, shell redirections, @argfile, OnError RCE)
    // and executable paths (block control chars / NUL bytes).
    if (merged.jvmArgs !== undefined && merged.jvmArgs !== '') {
      if (!isSafeJvmArgs(merged.jvmArgs, { strict: false })) {
        return { ok: false, error: 'JVM arguments contain unsafe flags or control characters (e.g. @argfile, -XX:OnError, quotes/redirects).' };
      }
    }
    for (const key of ['javaPath', 'playitPath', 'pinggyPath', 'serverPath']) {
      if (!isSafeExecPath(merged[key])) {
        return { ok: false, error: `Invalid characters in ${key}.` };
      }
    }

    const clampMem = v => { const n = Number(v); if (!Number.isFinite(n)) return null; const clamped = Math.min(64, Math.max(0.5, n)); return Math.round(clamped * 1024) / 1024; };
    if (merged.memoryMin !== undefined) { const m = clampMem(merged.memoryMin); if (m !== null) merged.memoryMin = m; }
    if (merged.memoryMax !== undefined) { const m = clampMem(merged.memoryMax); if (m !== null) merged.memoryMax = m; }
    if (Number(merged.memoryMax) < Number(merged.memoryMin)) merged.memoryMax = merged.memoryMin;
    if (!['full', 'lite'].includes(merged.motionLevel)) merged.motionLevel = 'full';
    if (merged.curseforgeApiKey !== undefined) merged.curseforgeApiKey = String(merged.curseforgeApiKey || '').trim().slice(0, 64);

    if (merged.remoteBind !== undefined) {
      const b = String(merged.remoteBind || '').trim();
      if (b && b !== 'localhost' && !isSafeIp(b)) return { ok: false, error: 'Remote bind address must be a valid IP address (or blank to use 127.0.0.1).' };
      merged.remoteBind = b;
    }
    if (merged.remotePort !== undefined) {
      const p = Math.trunc(Number(merged.remotePort));
      merged.remotePort = (Number.isFinite(p) && p >= 0 && p <= 65535) ? p : 0;
    }
    if (merged.remoteAllowedHosts !== undefined) {
      const { parseAllowedHosts } = require('./remote.js');
      const rawHosts = String(merged.remoteAllowedHosts || '').trim().slice(0, 500);
      if (rawHosts.split(/[\s,]+/).includes('*')) {
        return { ok: false, error: 'Allowed proxy hosts cannot contain a bare "*" wildcard — use a specific domain like *.ts.net.' };
      }
      merged.remoteAllowedHosts = parseAllowedHosts(rawHosts).join(', ');
    }
    if (merged.webhookUsername !== undefined) {
      merged.webhookUsername = String(merged.webhookUsername || '').trim().slice(0, 80);
    }
    if (merged.webhookCrashMention !== undefined) {
      const wm = String(merged.webhookCrashMention || '').trim().slice(0, 32);
      if (wm && !/^(@?here|@?everyone|(<@&)?\d{17,21}>?)$/i.test(wm)) {
        return { ok: false, error: 'Crash mention must be a 17-21 digit Role ID, "here", "everyone", or blank.' };
      }
      merged.webhookCrashMention = wm;
    }
    if (merged.webhookPlayerAvatars !== undefined) merged.webhookPlayerAvatars = !!merged.webhookPlayerAvatars;
    if (merged.discordRpcClientId !== undefined) {
      const cid = String(merged.discordRpcClientId || '').trim().slice(0, 32);
      if (cid && !/^\d{17,21}$/.test(cid)) {
        return { ok: false, error: 'Discord Application ID must be a 17-21 digit numeric ID (or blank).' };
      }
      merged.discordRpcClientId = cid;
    }
    if (merged.discordRpcEnabled !== undefined) merged.discordRpcEnabled = !!merged.discordRpcEnabled;
    if (merged.discordRpcShowIdle !== undefined) merged.discordRpcShowIdle = !!merged.discordRpcShowIdle;
    if (merged.discordRpcShowServerName !== undefined) merged.discordRpcShowServerName = !!merged.discordRpcShowServerName;
    if (merged.discordRpcShowPlayers !== undefined) merged.discordRpcShowPlayers = !!merged.discordRpcShowPlayers;

    if (merged.scheduleDays !== undefined) {
      const NAME_TO_NUM = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
      const arr = Array.isArray(merged.scheduleDays) ? merged.scheduleDays : [];
      merged.scheduleDays = [...new Set(arr.map(d => typeof d === 'string' ? NAME_TO_NUM[d.toLowerCase().slice(0, 3)] : Number(d)).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))];
    }
    {
      const { parseTime, sanitizeScheduleRules } = require('./scheduler.js');
      if (merged.scheduleRestartTime !== undefined) {
        const rt = String(merged.scheduleRestartTime || '').trim();
        merged.scheduleRestartTime = (rt && parseTime(rt)) ? rt : '';
      }
      if (merged.scheduleCountdownSec !== undefined) {
        const n = Math.trunc(Number(merged.scheduleCountdownSec));
        merged.scheduleCountdownSec = Number.isFinite(n) ? Math.min(600, Math.max(0, n)) : 60;
      }
      if (merged.scheduleSkipCountdownIfEmpty !== undefined) {
        merged.scheduleSkipCountdownIfEmpty = !!merged.scheduleSkipCountdownIfEmpty;
      }
      if (merged.scheduleRules !== undefined) {
        merged.scheduleRules = sanitizeScheduleRules(merged.scheduleRules);
      }
    }

    if (merged.serverPath) {
      let ok = false;
      try { ok = fs.statSync(merged.serverPath).isDirectory(); } catch { ok = false; }
      if (!ok) return { ok: false, error: 'That server folder does not exist or is not a folder.' };
    }
    if (merged.serverPath !== ctx.currentServerPath && ctx.serverStatus !== 'stopped') {
      return { ok: false, error: 'Stop the server before changing the server folder.' };
    }

    const wasMcp = !!ctx.currentMcpEnabled;
    const nowMcp = !!merged.mcpEnabled;
    if (nowMcp && !wasMcp && typeof ctx.startMcpServer === 'function') { try { ctx.startMcpServer(); } catch {} }
    else if (!nowMcp && wasMcp && typeof ctx.stopMcpServer === 'function') { try { ctx.stopMcpServer(); } catch {} }
    ctx.currentMcpEnabled = nowMcp;

    saveSettings(merged);

    const wasRemote = !!ctx.currentRemoteEnabled;
    const nowRemote = !!merged.remoteEnabled;
    const remoteCfgChanged = prev.remoteBind !== merged.remoteBind
      || prev.remoteAllow !== merged.remoteAllow
      || (prev.remoteAllowedHosts || '') !== (merged.remoteAllowedHosts || '')
      || (prev.remoteReadOnly !== false) !== (merged.remoteReadOnly !== false)
      || Number(prev.remotePort || 0) !== Number(merged.remotePort || 0);
    if (nowRemote && !wasRemote && typeof ctx.startRemoteServer === 'function') { try { await ctx.startRemoteServer(); } catch {} }
    else if (!nowRemote && wasRemote && typeof ctx.stopRemoteServer === 'function') { try { ctx.stopRemoteServer(); } catch {} }
    else if (nowRemote && wasRemote && (remoteCfgChanged || rotateRemoteToken || rotateRemoteViewerToken || clearRemoteViewerToken)) {
      try { if (typeof ctx.stopRemoteServer === 'function') ctx.stopRemoteServer(); } catch {}
      try { if (typeof ctx.startRemoteServer === 'function') await ctx.startRemoteServer(); } catch {}
    }
    ctx.currentRemoteEnabled = nowRemote;

    const wasProm = !!ctx.currentPrometheusEnabled;
    const nowProm = !!merged.prometheusEnabled;
    const promCfgChanged = Number(prev.prometheusPort || 0) !== Number(merged.prometheusPort || 0);
    if (nowProm && !wasProm && typeof ctx.startPrometheus === 'function') { try { await ctx.startPrometheus(); } catch {} }
    else if (!nowProm && wasProm && typeof ctx.stopPrometheus === 'function') { try { ctx.stopPrometheus(); } catch {} }
    else if (nowProm && wasProm && promCfgChanged) {
      try { if (typeof ctx.stopPrometheus === 'function') ctx.stopPrometheus(); } catch {}
      try { if (typeof ctx.startPrometheus === 'function') await ctx.startPrometheus(); } catch {}
    }
    ctx.currentPrometheusEnabled = nowProm;

    if (nowMcp) { for (let i = 0; i < 50 && !ctx.mcpPort; i++) await new Promise(r => setTimeout(r, 20)); }
    ctx.currentServerPath = merged.serverPath;
    ctx.watchServerFolder();
    ctx.javaInfo = await detectJava(merged.javaPath || 'java');
    if (ctx.discordRpc) {
      try { ctx.discordRpc.configure(merged); ctx.discordRpc.updateFromContext(ctx); } catch {}
    }
    const mcpStatus = { enabled: !!ctx.mcpServer, running: !!ctx.mcpPort, port: ctx.mcpPort || null, autoAllowWrite: !!merged.mcpAutoAllowWrite };
    const instList = listInstances();
    return {
      ok: true,
      settings: redactSettingsForRenderer(loadSettings()),
      instances: instList.instances,
      activeInstanceId: instList.activeInstanceId,
      java: ctx.javaInfo,
      files: serverFiles(ctx.currentServerPath),
      eulaAccepted: readEula(ctx.currentServerPath),
      javaRequired: requiredJavaForServer(ctx.currentServerPath, serverFiles) || null,
      mcp: mcpStatus,
      remote: (() => {
        try {
          const { remoteSnapshot, remoteAddresses, remoteAddressesLabeled } = require('./remote.js');
          const p = ctx.remotePort || 0;
          return {
            ...remoteSnapshot(merged),
            running: !!ctx.remotePort,
            port: p || null,
            clients: ctx.remoteServer && typeof ctx.remoteServer.clientCount === 'function' ? ctx.remoteServer.clientCount() : 0,
            addresses: remoteAddresses(p),
            labeledAddresses: remoteAddressesLabeled(p),
          };
        } catch { return undefined; }
      })(),
      prometheus: { enabled: !!merged.prometheusEnabled, running: !!ctx.prometheusPort, port: ctx.prometheusPort || null },
      discordRpc: ctx.discordRpc ? ctx.discordRpc.getStatus() : undefined,
    };
  });

  ipcMain.handle('remote:token', async (_, opts) => {
    try {
      const s = loadSettings();
      const role = opts && opts.role === 'viewer' ? 'viewer' : 'admin';
      const token = role === 'viewer' ? String(s.remoteViewerToken || '') : String(s.remoteToken || '');
      return { ok: true, role, token };
    } catch (e) { return { ok: false, error: e?.message || String(e) }; }
  });

  ipcMain.handle('remote:qr', async (_, opts) => {
    try {
      const rawUrl = String((opts && opts.url) || '').trim();
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || rawUrl.length > 200) {
        return { ok: false, error: 'Invalid remote URL.' };
      }
      const includeToken = !!(opts && opts.includeToken);
      const role = opts && opts.role === 'viewer' ? 'viewer' : 'admin';
      let payload = rawUrl;
      let tokenIncluded = false;
      if (includeToken) {
        const s = loadSettings();
        const tok = role === 'viewer' ? String(s.remoteViewerToken || '') : String(s.remoteToken || '');
        if (tok) {
          payload = `${rawUrl.replace(/#.*$/, '')}#token=${encodeURIComponent(tok)}`;
          tokenIncluded = true;
        }
      }
      const dataUri = require('./qr-svg.js').qrToDataUri(payload);
      if (!dataUri) return { ok: false, error: 'URL too long to encode as QR.' };
      return { ok: true, dataUri, includesToken: tokenIncluded };
    } catch (e) { return { ok: false, error: e?.message || 'Could not generate QR code.' }; }
  });

  ipcMain.handle('remote:open-dashboard', async () => {
    const port = Number(ctx.remotePort || 0);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      return { ok: false, error: 'Remote server is not running' };
    }
    let host = '127.0.0.1';
    try {
      const bind = String((loadSettings() || {}).remoteBind || '').trim();
      if (bind === '::' || bind === '::1') host = '[::1]';
      else if (bind && bind !== '0.0.0.0' && bind !== '127.0.0.1' && bind !== 'localhost' && isSafeIp(bind)) {
        host = bind.includes(':') ? `[${bind}]` : bind;
      }
    } catch {}
    const { shell } = require('electron');
    await shell.openExternal(`http://${host}:${port}/`);
    return { ok: true };
  });

  // Register split domain modules (preserving all IPC channels registered by registerSettings).
  registerInstanceHandlers(ipcMain, ctx);
  registerJavaHandlers(ipcMain, ctx);
  registerIntegrationHandlers(ipcMain, ctx);
}

module.exports = { registerSettings, autoInstallJava, resolveAdoptiumAsset, safeServerFolderToDelete };
