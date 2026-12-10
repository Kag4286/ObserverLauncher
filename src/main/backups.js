// Backup handlers (extracted from main.js — behaviour unchanged).
//
// Owns: manual + auto backup creation (createBackupInternal shared by both),
// restore, delete. Guards: backupInProgress flag, save-off/save-all/save-on
// around the zip so worlds are never archived mid-write.
const fs = require('fs');
const path = require('path');
const { serverFiles } = require('./server-files.js');
const { safeTarget } = require('./fs-utils.js');
const { isSafeBackupName, isSafeArchiveEntry } = require('./validate.js');
const { inspectZipEntries, extractZipSafe, createZipFromDirs } = require('./jar-reader.js');

function validateBackupEntries(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: 'Backup archive is empty or unreadable.' };
  const topLevelSet = new Set();
  for (const item of list) {
    if (!isSafeArchiveEntry(item.name)) {
      return { ok: false, error: `Backup archive contains an unsafe path ("${item.name}") — restore refused for safety.` };
    }
    if (item.isSymlink) {
      return { ok: false, error: `Backup archive contains a symbolic link ("${item.name}") — restore refused for safety.` };
    }
    const seg = String(item.name).replace(/\\/g, '/').split('/').find(Boolean);
    if (seg) topLevelSet.add(seg);
  }
  return { ok: true, entryCount: list.length, topLevel: [...topLevelSet] };
}

// SECURITY (v11.0.0 / v12.0.0): inspect backup ZIP central directory before restoring so a
// corrupted, zip-slip (../, drive letters, NUL bytes), or symlink archive is rejected before
// touching world folders. Also returns validated top-level entries for atomic staging.
function verifyBackupZipSafety(zipPath) {
  try {
    const { openJar } = require('./jar-reader.js');
    const handle = openJar(zipPath);
    const items = handle.list().map(name => ({
      name,
      isSymlink: !!(handle.entries && handle.entries.get(name)?.isSymlink),
    }));
    return validateBackupEntries(items);
  } catch (e) {
    return { ok: false, error: `Backup archive appears corrupted: ${e?.message || 'invalid zip'}` };
  }
}

// Streaming async variant powered by yauzl@3.4.0 (handles multi-GB & ZIP64 world backups cleanly).
async function verifyBackupZipSafetyAsync(zipPath) {
  try {
    const raw = await inspectZipEntries(zipPath);
    return validateBackupEntries(raw.map(m => ({ name: m.fileName, isSymlink: m.isSymlink })));
  } catch (e) {
    return { ok: false, error: `Backup archive appears corrupted: ${e?.message || 'invalid zip'}` };
  }
}

function moveEntrySync(src, dest) {
  try {
    fs.renameSync(src, dest);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      fs.cpSync(src, dest, { recursive: true });
      fs.rmSync(src, { recursive: true, force: true });
      return;
    }
    throw err;
  }
}

// ATOMIC RESTORE (v11.0.1): verify archive safety, stage existing matching top-level world dirs
// out of the way before extraction so stale newer chunks cannot linger, and roll back cleanly if
// extraction fails.
async function restoreBackupSafe({ destPath, zipPath, extractFn } = {}) {
  if (!destPath || !fs.existsSync(destPath)) return { ok: false, error: 'Server folder not found.' };
  const safe = await verifyBackupZipSafetyAsync(zipPath);
  if (!safe.ok) return { ok: false, error: safe.error };

  const root = path.resolve(destPath);
  const targets = [];
  for (const name of safe.topLevel || []) {
    if (name === 'observerlauncher-backups' || name.startsWith('.observer-restore-stage-')) {
      return { ok: false, error: `Backup archive targets protected path ("${name}") — restore refused.` };
    }
    const targetPath = safeTarget(root, name);
    if (!targetPath || path.dirname(targetPath) !== root) {
      return { ok: false, error: `Backup archive resolves outside server folder ("${name}").` };
    }
    if (fs.existsSync(targetPath)) {
      const lst = fs.lstatSync(targetPath);
      if (lst.isSymbolicLink()) {
        return { ok: false, error: `Destination "${name}" is a symbolic link — restore refused for safety.` };
      }
    }
    targets.push({ name, targetPath });
  }

  const stageDir = path.join(root, `.observer-restore-stage-${process.pid}-${Date.now()}`);
  const staged = [];

  const rollbackStaged = () => {
    for (const item of targets) {
      try { if (fs.existsSync(item.targetPath)) fs.rmSync(item.targetPath, { recursive: true, force: true }); } catch {}
    }
    for (const item of staged) {
      try {
        if (fs.existsSync(item.stagePath)) moveEntrySync(item.stagePath, item.targetPath);
      } catch {}
    }
    try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
  };

  try {
    const existing = targets.filter(item => fs.existsSync(item.targetPath));
    if (existing.length) {
      fs.mkdirSync(stageDir, { recursive: true });
      for (const item of existing) {
        const stagePath = path.join(stageDir, item.name);
        moveEntrySync(item.targetPath, stagePath);
        staged.push({ ...item, stagePath });
      }
    }
  } catch (err) {
    rollbackStaged();
    return { ok: false, error: `Could not stage existing world data before restore: ${err?.message || err}`, rolledBack: true };
  }

  const doExtract = typeof extractFn === 'function'
    ? extractFn
    : ({ destPath: d, zipPath: z }) => extractZipSafe(z, d);
  try {
    const r = await doExtract({ destPath: root, zipPath });
    if (r && r.ok) {
      try { if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
      return { ok: true, stagedCount: staged.length, topLevel: safe.topLevel };
    }
    rollbackStaged();
    return { ok: false, error: (r && r.error) || 'Restore failed.', rolledBack: true };
  } catch (err) {
    rollbackStaged();
    return { ok: false, error: err?.message || 'Restore failed.', rolledBack: true };
  }
}

function resolveBackupFile(ctx, name) {
  // SECURITY: `name` used to go straight into path.join() with only a .zip
  // suffix check — `../world/x.zip` stays inside the server folder (so
  // safeTarget passes) but points OUTSIDE observerlauncher-backups, letting
  // restore/delete touch arbitrary zips. Require a plain basename AND verify
  // the resolved parent is exactly the backups dir.
  if (!ctx.currentServerPath || !isSafeBackupName(name)) return null;
  const backupsDir = safeTarget(ctx.currentServerPath, 'observerlauncher-backups');
  if (!backupsDir) return null;
  const backup = safeTarget(ctx.currentServerPath, path.join('observerlauncher-backups', name));
  if (!backup || path.dirname(backup) !== backupsDir) return null;
  return backup;
}

// Route save-off/save-all/save-on through sendConsoleCommand for adopted/RCON servers so
// world chunks still flush cleanly even when ctx.serverProcess.stdin is null.
async function sendBackupCommand(ctx, cmd) {
  if (!ctx || !ctx.serverProcess) return;
  if (ctx.serverProcess.adopted || (ctx.rcon && ctx.rcon.connected)) {
    try {
      const { sendConsoleCommand } = require('./server-lifecycle.js');
      await sendConsoleCommand(ctx, cmd);
      return;
    } catch {}
  }
  try {
    if (ctx.serverProcess.stdin && ctx.serverProcess.stdin.writable !== false) {
      ctx.serverProcess.stdin.write(`${cmd}\r\n`);
    }
  } catch {}
}

const FULL_SNAPSHOT_DIRS = ['mods', 'plugins', 'config', 'defaultconfigs'];
const FULL_SNAPSHOT_EXCLUDES = [
  'logs', 'cache', 'libraries', 'versions', '.git', 'crash-reports',
  'observerlauncher-backups', 'observerlauncher-content-backups',
];
const FULL_SNAPSHOT_ROOT_FILES = [
  'server.properties', 'bukkit.yml', 'spigot.yml', 'purpur.yml',
  'paper-global.yml', 'paper-world-defaults.yml', 'velocity.toml', 'pumpkin.toml',
  'ops.json', 'whitelist.json', 'banned-players.json', 'banned-ips.json',
  'observerlauncher-manifest.json', 'eula.txt',
];

function collectFullSnapshotEntries(root, info) {
  const entries = new Set(Array.isArray(info?.worlds) ? info.worlds : []);
  for (const d of FULL_SNAPSHOT_DIRS) {
    const abs = safeTarget(root, d);
    if (abs && fs.existsSync(abs)) {
      try { if (!fs.lstatSync(abs).isSymbolicLink() && fs.statSync(abs).isDirectory()) entries.add(d); } catch {}
    }
  }
  for (const f of FULL_SNAPSHOT_ROOT_FILES) {
    const abs = safeTarget(root, f);
    if (abs && fs.existsSync(abs)) {
      try { if (!fs.lstatSync(abs).isSymbolicLink() && fs.statSync(abs).isFile()) entries.add(f); } catch {}
    }
  }
  return [...entries];
}

async function createBackupInternal(ctx, opts = {}) {
  if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  // Snapshot the root once — the renderer can change ctx.currentServerPath (settings:save)
  // while this async runs, which would otherwise mix two folders in one backup.
  const root = ctx.currentServerPath;
  const info = serverFiles(root);
  const isFull = opts.scope === 'full';
  const targets = isFull ? collectFullSnapshotEntries(root, info) : info.worlds;
  if (!targets.length) return { ok: false, error: isFull ? 'No worlds, mods, or configs found to snapshot.' : 'No world folders found.' };
  if (ctx.backupInProgress) return { ok: false, error: 'A backup is already in progress — wait for it to finish.' };
  ctx.backupInProgress = true;
  try {
    if (ctx.serverProcess) {
      await sendBackupCommand(ctx, 'save-off');
      await sendBackupCommand(ctx, 'save-all');
    }
    const dir = safeTarget(root, 'observerlauncher-backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    // Auto backups get their own prefix so retention can prune ONLY them — a manual backup or
    // full server snapshot is a deliberate user action and must never be deleted by rotation.
    const prefix = isFull ? 'full-snapshot-' : (opts.auto ? 'world-backup-auto-' : 'world-backup-');
    const out = path.join(dir, `${prefix}${stamp}.zip`);
    const r = await createZipFromDirs(root, targets, out, isFull ? { excludeNames: FULL_SNAPSHOT_EXCLUDES } : {});
    if (r.ok) {
      let sizeBytes = 0;
      try { sizeBytes = fs.statSync(out).size; } catch {}
      try { require('./webhook.js').fireForContext(ctx, { type: 'backup', detail: path.basename(out), auto: !!opts.auto, sizeBytes }); } catch {}
      return { ok: true, files: serverFiles(root), name: path.basename(out), scope: isFull ? 'full' : 'world' };
    }
    try { if (fs.existsSync(out)) fs.rmSync(out, { force: true }); } catch {}
    return { ok: false, error: r.error };
  } finally {
    try { if (ctx.serverProcess) await sendBackupCommand(ctx, 'save-on'); } catch {}
    ctx.backupInProgress = false;
  }
}

// Keep the newest `keep` auto-backups, delete older ones. ISO timestamps sort lexically, so a
// plain name sort is chronological. Never touches manual backups. Best-effort (never throws).
function pruneBackups(ctx, keep) {
  keep = Math.max(1, Number(keep) || 10);
  try {
    const dir = safeTarget(ctx.currentServerPath, 'observerlauncher-backups');
    if (!dir || !fs.existsSync(dir)) return;
    const autos = fs.readdirSync(dir).filter(n => /^world-backup-auto-.*\.zip$/i.test(n)).sort();
    for (let i = 0; i < autos.length - keep; i++) {
      try { fs.unlinkSync(path.join(dir, autos[i])); } catch {}
    }
  } catch {}
}

// v2.0.0: run auto-backups for EVERY instance, not just the active one — autoBackupMinutes is a
// per-instance setting, so each instance keeps its own cadence. Each tick runs inside
// ctx.runInInstance(id) so createBackupInternal's ctx.currentServerPath / lastAutoBackupAt resolve
// to the right instance. One interval, N instances (mirrors startMetrics / startScheduler).
function startAutoBackupWatcher(ctx) {
  clearInterval(ctx.autoBackupTimer);
  const { loadSettingsFor } = require('./settings.js');
  ctx.autoBackupTimer = setInterval(async () => {
    const ids = ctx.instances ? [...ctx.instances.keys()] : [];
    if (!ids.length) ids.push(ctx.inst());
    for (const id of ids) {
      await ctx.runInInstance(id, async () => {
        let settings;
        try { settings = loadSettingsFor(id); } catch { return; }
        const minutes = Number(settings.autoBackupMinutes) || 0;
        if (minutes <= 0 || !ctx.currentServerPath) return;
        if (Date.now() - ctx.lastAutoBackupAt < minutes * 60 * 1000) return;
        const result = await createBackupInternal(ctx, { auto: true });
        if (result.ok) {
          ctx.lastAutoBackupAt = Date.now();
          ctx.appendLog(`Auto-backup: ${result.name}`, 'system');
          pruneBackups(ctx, settings.backupRetention);
        }
      }).catch(() => {});
    }
  }, 60 * 1000);
}

function registerBackups(ipcMain, ctx) {
  ipcMain.handle('backup:create', async (_, opts) => {
    const scope = (opts && opts.scope === 'full') ? 'full' : 'world';
    const r = await createBackupInternal(ctx, { scope });
    if (r.ok && scope === 'world') ctx.lastAutoBackupAt = Date.now();
    return r;
  });
  ipcMain.handle('backup:restore', async (_, name) => {
    if (ctx.serverProcess) return { ok: false, error: 'Stop the server before restoring a backup.' };
    if (ctx.backupInProgress) return { ok: false, error: 'A backup is currently being created — wait for it to finish before restoring.' };
    const backup = resolveBackupFile(ctx, name);
    if (!backup || !fs.existsSync(backup)) return { ok: false, error: 'Backup not found.' };
    const r = await restoreBackupSafe({ destPath: ctx.currentServerPath, zipPath: backup });
    return r.ok ? { ok: true, files: serverFiles(ctx.currentServerPath) } : { ok: false, error: r.error };
  });
  ipcMain.handle('backup:delete', async (_, name) => {
    const backup = resolveBackupFile(ctx, name);
    if (!backup || !fs.existsSync(backup)) return { ok: false, error: 'Backup not found.' };
    try { fs.unlinkSync(backup); return { ok: true, files: serverFiles(ctx.currentServerPath) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { createBackupInternal, collectFullSnapshotEntries, FULL_SNAPSHOT_EXCLUDES, startAutoBackupWatcher, registerBackups, resolveBackupFile, pruneBackups, verifyBackupZipSafety, verifyBackupZipSafetyAsync, restoreBackupSafe };
