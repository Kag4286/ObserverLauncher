// MCP server lifecycle, console command, Java installer, Geyser repair, and safe-restart handlers.
const { serverFiles } = require('../main/server-files.js');
const { loadSettings, loadSettingsFor } = require('../main/settings.js');
const { startServerInternal, forceStopServer, sendConsoleCommand } = require('../main/server-lifecycle.js');
const { createBackupInternal } = require('../main/backups.js');
const { isSafeConsoleCommand } = require('../main/validate.js');
const { ok, needPath, requestGracefulStop } = require('./tools-common.js');

async function tStartServer(ctx) {
  const s = loadSettingsFor ? loadSettingsFor(ctx.inst()) : loadSettings();
  return ok(await startServerInternal(ctx, s));
}

async function tStopServer(ctx) { return requestGracefulStop(ctx, 'Server'); }

async function tForceStopServer(ctx) { return ok(await forceStopServer(ctx)); }

async function tSendCommand(ctx, a) {
  const cmd = String(a.command || '').trim();
  if (!cmd) return { ok: false, error: 'command is required.' };
  if (!isSafeConsoleCommand(cmd)) return { ok: false, error: 'Command must be single-line, max 2000 characters.' };
  return await sendConsoleCommand(ctx, cmd);
}

async function tInstallJava(ctx) {
  const { autoInstallJava } = require('../main/java-installer.js');
  return ok(await autoInstallJava(ctx));
}

async function tApplyGeyserFix(ctx, a) {
  const root = needPath(ctx);
  const files = serverFiles(root);
  if (!files.geyser) return { ok: false, error: 'This server has no Geyser or Floodgate jar.' };
  const { inspectGeyser, planGeyserFix, applyGeyserFix } = require('../main/geyser.js');
  const hasFloodgate = [...(files.plugins || []), ...(files.mods || [])].some(x => /floodgate/i.test(x));
  const info = inspectGeyser(root, { floodgate: hasFloodgate });
  if (!info.configPath) return { ok: false, error: 'Geyser config.yml was not found. Start the server once so Geyser creates it.' };
  const plan = planGeyserFix(info, { includeBedrockPort: a && a.includeBedrockPort === true });
  if (plan.length === 0) return { ok: true, result: { changed: [], skipped: [], backup: null } };
  const res = applyGeyserFix(root, info.configPath, plan);
  return { ok: !!res.ok, result: res, ...(res.ok ? {} : { error: res.error }) };
}

async function tPrepareAndStart(ctx) {
  const { tDiagnoseServer } = require('./tools-diagnostics.js');
  const diag = await tDiagnoseServer(ctx);
  const errors = (diag.result?.checks || []).filter(c => c.level === 'error');
  if (errors.length) return { ok: false, error: 'Cannot start - fix these first: ' + errors.map(e => e.detail).join(' ') };
  let backup = null;
  try { const b = await createBackupInternal(ctx, { auto: true }); if (b.ok) backup = b.name; } catch {}
  const s = loadSettingsFor ? loadSettingsFor(ctx.inst ? ctx.inst() : undefined) : loadSettings();
  const r = await startServerInternal(ctx, s);
  return r.ok ? { ok: true, result: { backup, start: r } } : { ok: false, error: r.error, result: { backup } };
}

async function tSafeRestart(ctx) {
  if (ctx.serverStatus === 'stopped') return { ok: false, error: 'Server is not running - use start_server instead.' };
  let backup = null;
  try { const b = await createBackupInternal(ctx, { auto: true }); if (b.ok) backup = b.name; } catch {}
  ctx.manualStop = true;
  clearTimeout(ctx.restartTimer);
  if (ctx.setServerStatus) ctx.setServerStatus('stopping');
  try { await sendConsoleCommand(ctx, 'stop'); } catch {}
  const deadline = Date.now() + 30000;
  while (ctx.serverProcess && Date.now() < deadline) await new Promise(r => setTimeout(r, 500));
  if (ctx.serverProcess) return { ok: false, error: 'Server did not stop within 30s - force_stop_server may be needed.', result: { backup } };
  const s = loadSettingsFor ? loadSettingsFor(ctx.inst ? ctx.inst() : undefined) : loadSettings();
  const r = await startServerInternal(ctx, s);
  return r.ok ? { ok: true, result: { backup, start: r } } : { ok: false, error: r.error, result: { backup } };
}

module.exports = {
  tStartServer,
  tStopServer,
  tForceStopServer,
  tSendCommand,
  tInstallJava,
  tApplyGeyserFix,
  tPrepareAndStart,
  tSafeRestart,
};
