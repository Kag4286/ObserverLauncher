// MCP multi-instance management handlers.
const path = require('path');
const { serverFiles } = require('../main/server-files.js');
const { listInstances, resolveInstanceId, switchInstance, loadSettingsFor, addInstance } = require('../main/settings.js');
const { startServerInternal } = require('../main/server-lifecycle.js');
const { ok, requestGracefulStop } = require('./tools-common.js');

async function tListInstances(ctx) {
  const { instances, activeInstanceId } = listInstances();
  const enriched = instances.map(i => {
    const st = ctx.instances && ctx.instances.get(i.id);
    return { id: i.id, name: i.name, serverPath: i.serverPath, status: (st && st.serverStatus) || 'stopped', active: i.id === activeInstanceId };
  });
  return { ok: true, result: { instances: enriched, activeInstanceId } };
}

async function tGetInstanceSnapshot(ctx, a) {
  const id = resolveInstanceId(String(a.instance || a.id || '').trim() || null);
  if (!id) return { ok: false, error: 'Unknown instance id. Call list_instances for valid ids.' };
  const st = ctx.instances && ctx.instances.get(id);
  if (!st) return { ok: false, error: 'Unknown instance.' };
  const root = st.currentServerPath || st.serverPath || '';
  let files = {}; try { files = serverFiles(root); } catch {}
  const n = Math.min(Math.max(1, Number(a.lines) || 100), 2000);
  const { scrubPII } = require('./doctor.js');
  const logs = (Array.isArray(st.consoleBuffer) ? st.consoleBuffer.slice(-n) : []).map(l => `[${l.time}] ${scrubPII(l.text)}`);
  const hist = Array.isArray(st.metricsHistory) ? st.metricsHistory : [];
  return {
    ok: true,
    result: {
      id, name: st.name || null, serverPath: root || null,
      status: st.serverStatus || 'stopped', running: st.serverStatus === 'running',
      active: id === ctx.activeInstanceId,
      logs, live: st.live || { tps: null, mspt: null, players: [] },
      metricsSamples: hist.length, java: st.javaInfo || null, files,
    },
  };
}

async function tSelectInstance(ctx, a) {
  const id = String(a.instance || a.id || '').trim();
  if (!id) return { ok: false, error: 'instance id is required.' };
  const r = switchInstance(id);
  if (!r.ok) return r;
  try { ctx.seedInstances(); } catch {}
  return { ok: true, result: { activeInstanceId: ctx.activeInstanceId } };
}

async function tStartInstance(ctx, a) {
  const id = resolveInstanceId(String(a.instance || a.id || '').trim() || null);
  if (!id) return { ok: false, error: 'Unknown instance id.' };
  return await ctx.runInInstance(id, async () => {
    const s = loadSettingsFor(id);
    ctx.currentServerPath = s.serverPath || ctx.currentServerPath;
    return ok(await startServerInternal(ctx, s));
  });
}

async function tStopInstance(ctx, a) {
  const id = resolveInstanceId(String(a.instance || a.id || '').trim() || null);
  if (!id) return { ok: false, error: 'Unknown instance id.' };
  return await ctx.runInInstance(id, async () => requestGracefulStop(ctx, 'Instance'));
}

async function tCreateInstance(ctx, a) {
  const software = String((a && a.software) || 'vanilla').toLowerCase();
  const version = (a && a.version) ? String(a.version).trim() : '';
  const name = (a && a.name) ? String(a.name).trim() : '';
  let folder = '';
  try {
    const electron = require('electron');
    const dialog = electron.dialog, app = electron.app;
    if (!dialog || !app || !ctx.win) return { ok: false, error: 'Creating an instance needs the app window open (it opens a folder picker). Do this in the GUI, or open the app first.' };
    const suggested = path.join(app.getPath('documents'), 'ObserverLauncher Servers');
    const r = await dialog.showOpenDialog(ctx.win, { title: 'Choose an empty folder for the new server', defaultPath: suggested, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !(r.filePaths && r.filePaths.length)) return { ok: false, cancelled: true, error: 'No folder was chosen.' };
    folder = r.filePaths[0];
  } catch (e) { return { ok: false, error: 'Could not open the folder picker: ' + ((e && e.message) || e) }; }
  const add = addInstance({ name: name || undefined, serverPath: folder });
  if (!add.ok) return add;
  const id = add.id;
  switchInstance(id);
  try { ctx.seedInstances(); } catch {}
  return await ctx.runInInstance(id, async () => {
    const s = loadSettingsFor(id);
    ctx.currentServerPath = (s && s.serverPath) || folder;
    const { createServerFiles } = require('../main/wizard.js');
    const r = await createServerFiles(ctx, { software, version });
    return { ok: r.ok !== false, instanceId: id, name: (s && s.name) || null, ...r };
  });
}

module.exports = {
  tListInstances,
  tGetInstanceSnapshot,
  tSelectInstance,
  tStartInstance,
  tStopInstance,
  tCreateInstance,
};
