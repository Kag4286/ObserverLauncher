// Auxiliary integration IPC handlers: Network/Firewall, Geyser, Webhooks, Discord RPC,
// Docker export, Long Metrics, Onboarding, and Console Export.
// Extracted from settings-handlers.js for modularity; registered by registerSettings().
const { loadSettings, saveSettings } = require('./settings.js');
const { serverFiles, detectSoftware } = require('./server-files.js');
const { localIPv4s } = require('./network.js');
const { withTimeout } = require('./http.js');
const { writeFileAtomic } = require('./fs-utils.js');
const platform = require('./platform');

function registerIntegrationHandlers(ipcMain, ctx) {
  const { dialog } = require('electron');

  ipcMain.handle('metrics:long', async (_, range) => {
    try {
      const store = require('./metrics-store.js');
      const map = { '7d': store.RETENTION_MINUTE_MS, '30d': store.RETENTION_HOUR_MS };
      const age = map[String(range || '')] || store.RETENTION_MS;
      const id = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
      return { ok: true, samples: store.loadSamples(id, age) };
    } catch (e) { return { ok: false, error: e?.message || 'Could not read metrics history.' }; }
  });

  ipcMain.handle('docker:export', async () => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const r = await dialog.showOpenDialog(ctx.win, { title: 'Export Docker setup to folder', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelled: true };
    const outDir = r.filePaths[0];
    const docker = require('./docker.js');
    const files = serverFiles(ctx.currentServerPath);
    const settings = loadSettings();
    const software = detectSoftware(files.jar) || 'paper';
    const port = Number((files.properties || {})['server-port']) || 25565;
    const opts = { type: software, version: 'latest', ram: settings.memoryMax || 4, port };
    try {
      const written = docker.writeDockerSetup(outDir, opts);
      return { ok: true, outDir, written };
    } catch (e) { return { ok: false, error: e?.message || 'Could not write the Docker files.' }; }
  });

  ipcMain.handle('geyser:test', async () => {
    try {
      if (ctx.serverStatus !== 'running' || !ctx.serverProcess) return { ok: false, error: 'Start the server first — Geyser needs to be loaded to run the test.' };
      const files = serverFiles(ctx.currentServerPath);
      const hasFloodgate = [...(files.plugins || []), ...(files.mods || [])].some(x => /floodgate/i.test(x));
      const { inspectGeyser } = require('./geyser.js');
      const info = inspectGeyser(ctx.currentServerPath, { floodgate: hasFloodgate });
      const bedrock = (info.config && info.config.bedrock && typeof info.config.bedrock === 'object') ? info.config.bedrock : {};
      const port = String(bedrock.port || '').trim() || '19132';
      const { sendConsoleCommand } = require('./server-lifecycle.js');
      const before = (ctx.consoleBuffer || []).length;
      const r = await sendConsoleCommand(ctx, `geyser connectiontest 127.0.0.1 ${port}`);
      if (!r || r.ok === false) return { ok: false, error: (r && r.error) || 'Could not send the test command.' };
      await new Promise(res => setTimeout(res, 1500));
      const tail = (ctx.consoleBuffer || []).slice(before).map(l => String((l && l.text) || '')).filter(Boolean);
      const reply = tail.find(t => /connection|success|fail|refused|timeout|geyser/i.test(t)) || tail[tail.length - 1] || '';
      return { ok: true, reply: String(reply || '').trim() || 'Test sent — check the Console tab for the result.' };
    } catch (e) { return { ok: false, error: e?.message || 'Could not run the Geyser test.' }; }
  });

  ipcMain.handle('geyser:apply-fix', async (_, opts) => {
    try {
      if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
      const files = serverFiles(ctx.currentServerPath);
      if (!files.geyser) return { ok: false, error: 'This server has no Geyser or Floodgate jar.' };
      const { inspectGeyser, planGeyserFix, applyGeyserFix } = require('./geyser.js');
      const hasFloodgate = [...(files.plugins || []), ...(files.mods || [])].some(x => /floodgate/i.test(x));
      const info = inspectGeyser(ctx.currentServerPath, { floodgate: hasFloodgate });
      if (!info.configPath) return { ok: false, error: 'Geyser config.yml was not found. Start the server once so Geyser creates it.' };
      const plan = planGeyserFix(info, { includeBedrockPort: !!(opts && opts.includeBedrockPort) });
      if (plan.length === 0) return { ok: true, changed: [], skipped: [], backup: null };
      const res = applyGeyserFix(ctx.currentServerPath, info.configPath, plan);
      if (res.ok && res.changed && res.changed.length) ctx.appendLog(`Geyser config repaired (${res.changed.length} change(s)); backup: ${res.backup}`, 'system');
      return res;
    } catch (e) { return { ok: false, error: e?.message || 'Could not repair the Geyser config.' }; }
  });

  ipcMain.handle('webhook:test', async () => {
    try {
      const s = loadSettings();
      if (!s.webhookUrl) return { ok: false, error: 'Set a webhook URL first.' };
      const wh = require('./webhook.js');
      if (!wh.isSafeWebhookUrl(s.webhookUrl)) return { ok: false, error: 'That URL is not a public http(s) address.' };
      const r = await wh.fire(
        { ...s, webhookEvents: wh.EVENTS },
        { type: 'start', instance: 'ObserverLauncher test', software: 'Fabric', mc: '1.21.1', playersOnline: 2, maxPlayers: 20 },
        { spacingMs: 0 }
      );
      if (!r.sent) return { ok: false, error: r.reason || 'The webhook did not accept the message.' };
      return { ok: true, status: r.status };
    } catch (e) { return { ok: false, error: e?.message || 'Could not send the test.' }; }
  });

  ipcMain.handle('discord-rpc:status', async () => {
    try {
      if (!ctx.discordRpc) return { ok: true, status: { enabled: false, state: 'disabled', user: null, hasClientId: false, lastError: null } };
      return { ok: true, status: ctx.discordRpc.getStatus() };
    } catch (e) { return { ok: false, error: e?.message || 'Could not read Discord Rich Presence status.' }; }
  });

  ipcMain.handle('discord-rpc:reconnect', async () => {
    try {
      if (!ctx.discordRpc) return { ok: false, error: 'Discord Rich Presence controller is unavailable.' };
      const status = ctx.discordRpc.reconnect();
      ctx.discordRpc.updateFromContext(ctx);
      return { ok: true, status };
    } catch (e) { return { ok: false, error: e?.message || 'Could not reconnect Discord Rich Presence.' }; }
  });

  ipcMain.handle('discord-rpc:open-portal', async () => {
    try {
      const { shell } = require('electron');
      await shell.openExternal('https://discord.com/developers/applications');
      return { ok: true };
    } catch (e) { return { ok: false, error: e?.message || 'Could not open Discord Developer Portal.' }; }
  });

  ipcMain.handle('onboarding:complete', async () => {
    const s = loadSettings();
    s.onboarded = true;
    saveSettings(s);
    return { ok: true };
  });

  ipcMain.handle('network:info', async () => {
    const info = serverFiles(ctx.currentServerPath);
    const isProxy = detectSoftware(info) === 'proxy';
    const port = Number(info.properties['server-port']) || (isProxy ? 25577 : 25565);
    return { ok: true, localIps: localIPv4s(), port, platform: process.platform };
  });

  ipcMain.handle('network:public-ip', async () => {
    try {
      const { signal, cancel } = withTimeout(10000);
      const r = await fetch('https://api.ipify.org?format=json', { signal }).finally(cancel);
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      const d = await r.json();
      return { ok: true, ip: d.ip };
    } catch {
      return { ok: false, error: 'Could not reach the internet to look up your public IP. Check your connection.' };
    }
  });

  ipcMain.handle('network:allow-firewall', async (_, port) => {
    const p = Number(port);
    if (!Number.isFinite(p) || p < 1 || p > 65535) return { ok: false, error: 'Invalid port.' };
    return platform.allowFirewall(p);
  });

  ipcMain.handle('console:clear', async () => {
    try {
      if (Array.isArray(ctx.consoleBuffer)) ctx.consoleBuffer.length = 0;
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error?.message || 'Could not clear the console buffer.' };
    }
  });

  ipcMain.handle('console:export', async () => {
    try {
      const lines = Array.isArray(ctx.consoleBuffer) ? ctx.consoleBuffer : [];
      if (!lines.length) return { ok: false, error: 'Nothing to export yet.' };
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const saveDialog = await dialog.showSaveDialog(ctx.win, {
        title: 'Export console log',
        defaultPath: `server-console-${stamp}.txt`,
        filters: [{ name: 'Text file', extensions: ['txt'] }],
      });
      if (saveDialog.canceled || !saveDialog.filePath) return { ok: false, cancelled: true };
      const { scrubPII } = require('../mcp/doctor.js');
      const { stripLogColors } = require('./server-lifecycle.js');
      const body = lines.map(l => `[${l.time}] ${scrubPII(stripLogColors(l.text))}`).join('\n') + '\n';
      writeFileAtomic(saveDialog.filePath, body);
      return { ok: true, path: saveDialog.filePath, count: lines.length };
    } catch (error) {
      return { ok: false, error: error?.message || 'Could not export the console log.' };
    }
  });
}

module.exports = { registerIntegrationHandlers };
