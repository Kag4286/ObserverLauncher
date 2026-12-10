// Multi-instance CRUD, bulk start/stop, snapshots, and safe recursive folder deletion.
// Extracted from settings-handlers.js for modularity; registered by registerSettings().
const fs = require('fs');
const path = require('path');
const {
  loadSettings, listInstances, addInstance, switchInstance, renameInstance,
  setInstanceStyle, setInstanceGroup, removeInstance, relinkInstance,
  loadSettingsFor, loadSettingsStore, isSamePath,
} = require('./settings.js');
const { detectJava } = require('./java.js');
const { requiredJavaForServer } = require('./server-java.js');
const { serverFiles, emptyServerFiles, readEula } = require('./server-files.js');
const { planStartAll, planStopAll } = require('./bulk-instances.js');

// Fail-closed gate before recursive deletion of a server folder.
// Blocks symlinks/junctions, drive roots, top-level dirs, home dir, Windows/Unix/macOS
// system directories, and folders lacking any recognizable Minecraft server marker.
const SYSTEM_TOP_DIRS = [
  'windows', 'program files', 'program files (x86)', 'programdata',
  'etc', 'usr', 'bin', 'sbin', 'var', 'lib', 'lib64', 'boot', 'root', 'home',
  'proc', 'sys', 'dev', 'system', 'applications', 'library',
];

function safeServerFolderToDelete(folder) {
  const raw = String(folder || '').trim();
  if (!raw) return { ok: false, error: 'This profile has no folder to delete.' };
  let resolved;
  try { resolved = path.resolve(raw); } catch { return { ok: false, error: 'The folder path is invalid.' }; }
  let lstat;
  try { lstat = fs.lstatSync(resolved); } catch { return { ok: false, error: 'The folder no longer exists on disk.' }; }
  if (lstat.isSymbolicLink()) return { ok: false, error: 'Refusing to delete a symbolic link or junction.' };
  if (!lstat.isDirectory()) return { ok: false, error: 'The server path is not a folder.' };
  const parsed = path.parse(resolved);
  if (parsed.root === resolved + path.sep || parsed.root === resolved) return { ok: false, error: 'Refusing to delete a drive root.' };
  const segs = resolved.split(/[\\/]+/).filter(Boolean);
  if (segs.length < 2) return { ok: false, error: 'Refusing to delete a top-level folder.' };
  const home = String(process.env.USERPROFILE || process.env.HOME || '');
  if (home && isSamePath(home, resolved)) return { ok: false, error: 'Refusing to delete your home folder.' };
  const lower = resolved.toLowerCase();
  for (const sys of SYSTEM_TOP_DIRS) {
    const sysPath = path.resolve(parsed.root, sys).toLowerCase();
    if (lower === sysPath || lower === parsed.root.toLowerCase()) {
      return { ok: false, error: 'Refusing to delete a system folder.' };
    }
  }
  const markers = ['server.properties', 'eula.txt', 'world', 'world_nether', 'world_the_end', 'mods', 'plugins', 'logs'];
  let hasMarker = false;
  for (const m of markers) { try { if (fs.existsSync(path.join(resolved, m))) { hasMarker = true; break; } } catch {} }
  if (!hasMarker) {
    try { if (fs.readdirSync(resolved).some(f => /\.jar$|^run\.(bat|sh)$/i.test(f))) hasMarker = true; } catch {}
  }
  if (!hasMarker) return { ok: false, error: 'This folder does not look like a Minecraft server, so its files were not deleted.' };
  return { ok: true };
}

// v12.0.0 (Issue #2): pre-flight check before moving/relinking a server folder across drives.
// Detects cross-drive (EXDEV) changes, write permissions, and available disk space.
function checkFolderMoveSafety(srcPath, destPath) {
  const src = String(srcPath || '').trim();
  const dest = String(destPath || '').trim();
  if (!dest) return { ok: false, error: 'Destination folder path is required.' };
  let srcRoot = null, destRoot = null, crossDrive = false;
  try { destRoot = path.parse(path.resolve(dest)).root.toLowerCase(); } catch {}
  if (src) {
    try { srcRoot = path.parse(path.resolve(src)).root.toLowerCase(); } catch {}
  }
  if (process.platform === 'win32') {
    crossDrive = !!(srcRoot && destRoot && srcRoot !== destRoot);
  } else if (src && fs.existsSync(src)) {
    try {
      const sDev = fs.statSync(src).dev;
      const dProbe = fs.existsSync(dest) ? dest : path.dirname(path.resolve(dest));
      if (fs.existsSync(dProbe)) crossDrive = sDev !== fs.statSync(dProbe).dev;
    } catch {}
  }

  let writable = true;
  let freeBytes = null;
  const probe = fs.existsSync(dest) ? dest : path.dirname(path.resolve(dest));
  if (fs.existsSync(probe)) {
    try { fs.accessSync(probe, fs.constants.W_OK); } catch { writable = false; }
    try {
      if (typeof fs.statfsSync === 'function') {
        const st = fs.statfsSync(probe);
        freeBytes = Number(st.bavail || 0) * Number(st.bsize || 0);
      }
    } catch {}
  }

  const warnings = [];
  if (crossDrive) {
    warnings.push(`Cross-drive path change detected (${srcRoot || 'source'} → ${destRoot || 'destination'}). Moving large worlds across drives copies all files instead of an instant rename (EXDEV).`);
  }
  if (!writable) {
    warnings.push('Destination folder does not appear writable by the current user.');
  }
  if (freeBytes !== null && freeBytes < 512 * 1024 * 1024) {
    warnings.push(`Low free disk space on destination drive (${Math.round(freeBytes / (1024 * 1024))} MB free).`);
  }

  return { ok: true, crossDrive, writable, freeBytes, warnings };
}

  // Register check-move IPC inside registerInstanceHandlers below.
function registerMoveCheckIpc(ipcMain) {
  ipcMain.handle('instances:check-move', async (_, { srcPath, destPath } = {}) => {
    try { return checkFolderMoveSafety(srcPath, destPath); }
    catch (e) { return { ok: false, error: e?.message || 'Could not inspect folder move.' }; }
  });
}

function registerInstanceHandlers(ipcMain, ctx) {
  registerMoveCheckIpc(ipcMain);
  ipcMain.handle('instances:list', async () => listInstances());

  function statusOf(id) {
    const st = ctx.instances && ctx.instances.get(id);
    return (st && st.serverStatus) || 'stopped';
  }

  ipcMain.handle('instances:start-all', async () => {
    const { startServerInternal } = require('./server-lifecycle.js');
    const plan = planStartAll(listInstances().instances, statusOf);
    const failed = [];
    let started = 0;
    for (const id of plan.start) {
      try {
        const r = await ctx.runInInstance(id, async () => {
          let s; try { s = loadSettingsFor(id); } catch { s = null; }
          if (!s) return { ok: false, error: 'Could not read this instance\u2019s settings.' };
          try { ctx.currentServerPath = s.serverPath || ''; } catch {}
          try { ctx.javaInfo = await detectJava(s.javaPath || 'java'); } catch { ctx.javaInfo = { ok: false }; }
          return startServerInternal(ctx, s);
        });
        if (r && r.ok === false) failed.push({ id, error: r.error || 'start failed' });
        else started++;
      } catch (e) { failed.push({ id, error: e?.message || String(e) }); }
    }
    return { ok: true, started, failed, skipped: plan.skip };
  });

  ipcMain.handle('instances:stop-all', async () => {
    const { requestStop } = require('./server-lifecycle.js');
    const plan = planStopAll(listInstances().instances, statusOf);
    const failed = [];
    let stopped = 0;
    for (const id of plan.stop) {
      try {
        const r = await ctx.runInInstance(id, () => requestStop(ctx));
        if (r && r.ok === false) failed.push({ id, error: r.error || 'stop failed' });
        else stopped++;
      } catch (e) { failed.push({ id, error: e?.message || String(e) }); }
    }
    return { ok: true, stopped, failed, skipped: plan.skip };
  });

  ipcMain.handle('instances:set-group', async (_, { id, group } = {}) => {
    const r = setInstanceGroup(String(id || ''), group);
    if (!r.ok) return r;
    try { ctx.seedInstances(); } catch {}
    return r;
  });

  ipcMain.handle('instances:snapshots', async () => {
    try {
      const { buildSnapshots } = require('./instances-snapshot.js');
      const list = listInstances().instances;
      return { ok: true, rows: buildSnapshots(list, (id) => (ctx.instances ? ctx.instances.get(id) : null)) };
    } catch (e) { return { ok: false, error: e?.message || String(e) }; }
  });

  ipcMain.handle('instances:probe', async (_, folder) => {
    const root = String(folder || '');
    if (!root) return { ok: false };
    try {
      const info = serverFiles(root);
      return { ok: true, looksLikeServer: !!(info.jar || info.launchScript), jar: info.jar || null, launchScript: info.launchScript || null };
    } catch { return { ok: false }; }
  });

  ipcMain.handle('instances:snapshot', async (_, id) => {
    const key = String(id || '');
    const st = ctx.instances && ctx.instances.get(key);
    if (!st) return { ok: false, error: 'Unknown instance.' };
    const root = st.currentServerPath || st.serverPath || '';
    let files = emptyServerFiles(), eulaAccepted = false, javaRequired = null;
    try {
      files = serverFiles(root);
      eulaAccepted = readEula(root);
      javaRequired = requiredJavaForServer(root, serverFiles) || null;
    } catch {}
    return {
      ok: true,
      id: key,
      status: st.serverStatus || 'stopped',
      running: st.serverStatus === 'running',
      logs: Array.isArray(st.consoleBuffer) ? st.consoleBuffer : [],
      live: st.live || { tps: null, mspt: null, players: [] },
      metricsHistory: Array.isArray(st.metricsHistory) ? st.metricsHistory : [],
      metricsLong: Array.isArray(st.metricsLong) ? st.metricsLong : [],
      java: st.javaInfo || null,
      files, eulaAccepted, javaRequired,
      active: key === ctx.activeInstanceId,
    };
  });

  ipcMain.handle('instances:add', async (_, payload) => {
    const r = addInstance(payload || {});
    if (!r.ok) return r;
    try { ctx.seedInstances(); } catch {}
    return { ok: true, id: r.id };
  });

  ipcMain.handle('instances:switch', async (_, id) => {
    const r = switchInstance(String(id || ''));
    if (!r.ok) return r;
    try { ctx.seedInstances(); } catch {}
    const targetId = r.activeInstanceId;
    return await ctx.runInInstance(targetId, async () => {
      let merged = {};
      try { merged = loadSettings(); ctx.currentServerPath = merged.serverPath || ''; } catch {}
      try { ctx.watchServerFolder(); } catch {}
      try { ctx.javaInfo = await detectJava(merged.javaPath || 'java'); } catch {}
      return { ok: true, activeInstanceId: ctx.activeInstanceId, java: ctx.javaInfo };
    });
  });

  ipcMain.handle('instances:relink', async (_, { id, serverPath } = {}) => {
    const target = String(id || '');
    const r = relinkInstance(target, serverPath);
    if (!r.ok) return r;
    try { ctx.seedInstances(); } catch {}
    if (ctx.activeInstanceId === target) {
      return await ctx.runInInstance(target, async () => {
        try { ctx.currentServerPath = loadSettings().serverPath || ''; } catch {}
        try { ctx.watchServerFolder(); } catch {}
        return { ok: true, instances: r.instances };
      });
    }
    return { ok: true, instances: r.instances };
  });

  ipcMain.handle('instances:rename', async (_, { id, name } = {}) => {
    const r = renameInstance(String(id || ''), name);
    if (r.ok) { try { ctx.seedInstances(); } catch {} }
    return r;
  });

  ipcMain.handle('instances:style', async (_, { id, accent, artSeed } = {}) => {
    return setInstanceStyle(String(id || ''), { accent, artSeed });
  });

  // v13.0.0 Pillar 1: Compare two registered instances (Test vs Live diff)
  ipcMain.handle('instances:diff', async (_, { idA, idB } = {}) => {
    try {
      const store = loadSettingsStore();
      const instA = (store.instances || []).find(i => i.id === String(idA || ''));
      const instB = (store.instances || []).find(i => i.id === String(idB || ''));
      if (!instA || !instB) return { ok: false, error: 'Select two valid server instances to compare.' };
      if (!instA.serverPath || !instB.serverPath) return { ok: false, error: 'Both instances must have a configured server folder.' };
      const { diffInstances } = require('./instance-diff.js');
      return diffInstances(instA.serverPath, instB.serverPath, {
        labelA: instA.name || instA.id,
        labelB: instB.name || instB.id,
      });
    } catch (e) {
      return { ok: false, error: e?.message || 'Could not compare instances.' };
    }
  });

  ipcMain.handle('instances:remove', async (_, id, opts) => {
    const target = String(id || '');
    const st = ctx.instances && ctx.instances.get(target);
    if (st && st.serverStatus && st.serverStatus !== 'stopped') {
      return { ok: false, error: 'Stop this instance\u2019s server before removing it.' };
    }
    const deleteFiles = !!(opts && opts.deleteFiles === true);
    const instBefore = (() => { try { return loadSettingsFor(target); } catch { return null; } })();
    const folder = instBefore && instBefore.serverPath ? String(instBefore.serverPath) : '';
    if (deleteFiles) {
      const guard = safeServerFolderToDelete(folder);
      if (!guard.ok) return guard;
      try {
        const others = loadSettingsStore().instances.filter(i => i.id !== target && i.serverPath && isSamePath(i.serverPath, folder));
        if (others.length) return { ok: false, error: 'Another server still uses this folder. Remove that one first.' };
      } catch {}
    }
    const r = removeInstance(target);
    if (!r.ok) return r;
    if (deleteFiles) {
      try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 }); }
      catch (e) { return { ok: false, error: 'The profile was removed, but its folder could not be deleted: ' + (e?.message || e) }; }
    }
    try { ctx.seedInstances(); } catch {}
    try { require('./metrics-store.js').deleteStore(target); } catch {}
    try { require('./properties-history.js').deleteHistory(target); } catch {}
    const targetId = ctx.activeInstanceId || 'default';
    return await ctx.runInInstance(targetId, async () => {
      try { ctx.currentServerPath = loadSettings().serverPath || ''; } catch {}
      try { ctx.watchServerFolder(); } catch {}
      return { ok: true, activeInstanceId: ctx.activeInstanceId, instances: r.instances };
    });
  });
}

module.exports = { registerInstanceHandlers, safeServerFolderToDelete, checkFolderMoveSafety };
