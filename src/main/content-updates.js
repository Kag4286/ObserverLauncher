// content-updates.js (v3.3.0, CB4): report which installed plugins/mods have a newer build.
//
// Uses the observerlauncher-manifest.json identity (projectId/versionId/gameVersion written at
// install since CB2) + the SAME marketplace resolver as install, so a reported update is exactly
// what install_from_market would fetch. READ-ONLY: it never changes a file.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readJsonList } = require('./fs-utils.js');

function resolveUpdateServerCtx(root) {
  let sFiles = { properties: {}, plugins: [], mods: [], datapacks: [] };
  let target = { mc: null, loader: 'unknown', software: 'unknown' };
  try {
    sFiles = require('./server-files.js').serverFiles(root);
    target = require('./server-compat.js').detectServerTarget(root, sFiles) || target;
  } catch {}
  const levelName = (sFiles.properties && sFiles.properties['level-name']) || 'world';
  const modLoader = ['fabric', 'quilt', 'forge', 'neoforge'].includes(target.loader) ? target.loader : undefined;
  const pluginLoader = target.loader === 'proxy' ? 'velocity' : (target.loader === 'paper' ? 'paper' : undefined);
  return { sFiles, target, levelName, modLoader, pluginLoader };
}

function loaderForContentKind(kind, srvCtx) {
  if (kind === 'datapack') return 'datapack';
  if (['fabric', 'quilt', 'forge', 'neoforge'].includes(kind)) return kind;
  if (kind === 'mod') return srvCtx.modLoader;
  if (kind === 'plugin') return srvCtx.pluginLoader;
  return undefined;
}

function sha1File(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0 || st.size > 64 * 1024 * 1024) return null;
    return crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex');
  } catch { return null; }
}

function projectUrlFor(source, projectId) {
  if (!projectId) return null;
  const id = encodeURIComponent(String(projectId));
  if (source === 'modrinth') return `https://modrinth.com/project/${id}`;
  if (source === 'hangar') return `https://hangar.papermc.io/${String(projectId)}`;
  if (source === 'pumpkin') return `https://market.pumpkinmc.org/plugin/${id}`;
  if (source === 'curseforge') return `https://www.curseforge.com/projects/${id}`;
  return null;
}

async function lookupModrinthByHashes(itemsWithPaths, opts = {}) {
  if (typeof opts.lookupHashes === 'function') return opts.lookupHashes(itemsWithPaths);
  // Keep offline unit tests injecting `opts.resolve` completely offline unless `lookupHashes` is provided.
  if (opts.resolve) return {};
  const out = {};
  const { json } = require('./http.js');
  if (typeof json !== 'function') return out;
  const CHUNK_SIZE = 64;
  for (let start = 0; start < itemsWithPaths.length; start += CHUNK_SIZE) {
    const slice = itemsWithPaths.slice(start, start + CHUNK_SIZE);
    const hashToItem = new Map();
    for (const it of slice) {
      const h = sha1File(it.absPath);
      if (h) hashToItem.set(h, it);
    }
    if (!hashToItem.size) continue;
    try {
      const res = await json(
        'https://api.modrinth.com/v2/version_files',
        { 'Content-Type': 'application/json' },
        'POST',
        JSON.stringify({ hashes: [...hashToItem.keys()], algorithm: 'sha1' })
      );
      for (const [h, ver] of Object.entries(res || {})) {
        const it = hashToItem.get(h);
        if (it && ver && ver.project_id && ver.id) {
          out[it.fileName] = {
            projectId: String(ver.project_id),
            versionId: String(ver.id),
            versionNumber: ver.version_number || null,
            source: 'modrinth',
          };
        }
      }
    } catch {
      // Continue with remaining batches best-effort
    }
  }
  return out;
}

// Keep a bounded set of content backups so repeated updates do not litter plugins/ with .bak files.
// Backups live in <folder>/observerlauncher-content-backups/ and the newest MAX are kept.
const CONTENT_BACKUP_DIR = 'observerlauncher-content-backups';
const CONTENT_BACKUP_MAX = 10;
function writeContentBackup(folderAbs, srcFile, originalName) {
  const dir = path.join(folderAbs, CONTENT_BACKUP_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRel = path.join(CONTENT_BACKUP_DIR, `${stamp}-${originalName}`);
  fs.copyFileSync(srcFile, path.join(folderAbs, backupRel));
  // Prune: name sort == chronological (timestamp prefix), keep the newest MAX.
  try {
    const files = fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isFile()).sort();
    for (const f of files.slice(0, Math.max(0, files.length - CONTENT_BACKUP_MAX))) fs.rmSync(path.join(dir, f), { force: true });
  } catch {}
  return backupRel;
}

// PURE: an entry can be update-checked only when it recorded a projectId + source (CB2). Old
// entries (pre-3.3.0) have neither -> reported as 'unknown' instead of a false 'current'.
function updatable(entry) {
  if (!entry || !entry.fileName || !entry.projectId || !entry.source) return null;
  return { kind: entry.kind || 'plugin', projectId: entry.projectId, versionId: entry.versionId || null, gameVersion: entry.gameVersion || null, source: entry.source };
}

function isZipArchiveFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4);
    const n = fs.readSync(fd, buf, 0, 4, 0);
    if (n < 4) return false;
    return buf[0] === 0x50 && buf[1] === 0x4b && (
      (buf[2] === 0x03 && buf[3] === 0x04) ||
      (buf[2] === 0x05 && buf[3] === 0x06) ||
      (buf[2] === 0x07 && buf[3] === 0x08)
    );
  } catch {
    return false;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
  }
}

async function mapWithConcurrency(list, limit, worker) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const results = new Array(list.length);
  let idx = 0;
  const workers = Math.max(1, Math.min(limit, list.length));
  async function runner() {
    while (true) {
      const i = idx++;
      if (i >= list.length) break;
      results[i] = await worker(list[i], i);
    }
  }
  await Promise.all(Array.from({ length: workers }, () => runner()));
  return results;
}

function manifestEntryExistsOnDisk(root, levelName, entry) {
  if (!entry || !entry.fileName) return false;
  try {
    const { contentFolder } = require('./content-ops.js');
    const dir = contentFolder(entry.kind || 'plugin', levelName);
    return fs.existsSync(path.join(root, dir, entry.fileName));
  } catch { return false; }
}

function collectLooseContentFiles(root, srvCtx, manifestFiles) {
  const { sFiles, levelName } = srvCtx;
  const { contentFolder } = require('./content-ops.js');
  const loose = [];
  for (const f of sFiles.plugins || []) {
    if (!manifestFiles.has(String(f).toLowerCase())) loose.push({ fileName: f, kind: 'plugin', absPath: path.join(root, contentFolder('plugin', levelName), f) });
  }
  for (const f of sFiles.mods || []) {
    if (!manifestFiles.has(String(f).toLowerCase())) loose.push({ fileName: f, kind: 'mod', absPath: path.join(root, contentFolder('mod', levelName), f) });
  }
  for (const f of sFiles.datapacks || []) {
    if (/\.(zip|jar)(\.disabled)?$/i.test(String(f)) && !manifestFiles.has(String(f).toLowerCase())) {
      loose.push({ fileName: f, kind: 'datapack', absPath: path.join(root, contentFolder('datapack', levelName), f) });
    }
  }
  return loose;
}

function inspectJarVersion(folder, fileName) {
  if (/\.(?:wasm|dll|so|dylib)(?:\.(?:disabled|deactivated))?$/i.test(String(fileName || ''))) return null;
  try {
    const { safeClassify } = require('./content-conflicts.js');
    const cls = safeClassify(folder, fileName);
    return (cls && cls.version) ? cls.version : null;
  } catch {
    return null;
  }
}

// opts.resolve is injectable so tests run offline. Returns { ok, checked, updates, items:[...] }.
async function checkUpdates(root, opts) {
  const o = opts || {};
  const resolve = o.resolve || require('./marketplace.js').resolveMarketDownload;
  const concurrency = Number(o.concurrency) > 0 ? Math.min(10, Number(o.concurrency)) : 5;
  const entries = (readJsonList(root, 'observerlauncher-manifest.json') || []).filter(e => e && e.fileName);
  const srvCtx = resolveUpdateServerCtx(root);
  const { levelName, target } = srvCtx;
  const { contentFolder } = require('./content-ops.js');
  const present = entries.filter(e => manifestEntryExistsOnDisk(root, levelName, e));

  const manifestItems = await mapWithConcurrency(present, concurrency, async (e) => {
    const u = updatable(e);
    if (!u) {
      const folder = contentFolder(e.kind || 'plugin', levelName);
      const version = e.version || inspectJarVersion(path.join(root, folder), e.fileName);
      return { fileName: e.fileName, source: e.source || null, status: 'unknown', version, reason: 'installed before update tracking (no project id)' };
    }
    if (u.source === 'spigot') {
      return { fileName: e.fileName, source: 'spigot', status: 'manual', reason: 'Spigot has no version API - check the resource page manually.' };
    }
    try {
      const loader = loaderForContentKind(u.kind, srvCtx);
      const dl = await resolve({ id: u.projectId, source: u.source, kind: u.kind, loader, version: u.gameVersion || target.mc || undefined });
      if (!dl || dl.versionId == null) return { fileName: e.fileName, source: u.source, status: 'unknown', current: u.versionId };
      const newer = String(dl.versionId) !== String(u.versionId || '');
      return {
        fileName: e.fileName, kind: u.kind, source: u.source, status: newer ? 'update' : 'current',
        current: u.versionId, latest: String(dl.versionId),
        version: e.version || null, latestNumber: dl.versionNumber || null,
        latestFileName: dl.filename || null,
        projectId: u.projectId, projectUrl: projectUrlFor(u.source, u.projectId),
      };
    } catch (err) {
      return { fileName: e.fileName, source: u.source, status: 'error', error: err?.message || String(err) };
    }
  });

  // v6.1.0 C1 / v11.0.0 / v11.0.1: inspect loose jars & datapack zips on disk with Modrinth SHA-1 matching (parallelized)
  const manifestFiles = new Set(present.map(e => String(e.fileName).toLowerCase()));
  const loose = collectLooseContentFiles(root, srvCtx, manifestFiles);
  const hashMatches = loose.length ? await lookupModrinthByHashes(loose, o) : {};
  let hashCheckedCount = 0;
  const looseItems = await mapWithConcurrency(loose, concurrency, async (it) => {
    const matched = hashMatches[it.fileName];
    if (matched) {
      hashCheckedCount++;
      try {
        const loader = loaderForContentKind(it.kind, srvCtx);
        const dl = await resolve({ id: matched.projectId, source: 'modrinth', kind: it.kind, loader, version: target.mc || undefined });
        if (dl && dl.versionId != null) {
          const newer = String(dl.versionId) !== String(matched.versionId);
          return {
            fileName: it.fileName, kind: it.kind, source: 'modrinth', status: newer ? 'update' : 'current',
            current: matched.versionId, latest: String(dl.versionId),
            version: matched.versionNumber || inspectJarVersion(path.dirname(it.absPath), it.fileName),
            latestNumber: dl.versionNumber || null, latestFileName: dl.filename || null,
            projectId: matched.projectId, projectUrl: projectUrlFor('modrinth', matched.projectId), matchedByHash: true,
          };
        }
      } catch (err) {
        return { fileName: it.fileName, source: 'modrinth', status: 'error', error: err?.message || String(err) };
      }
    }
    const folder = contentFolder(it.kind, levelName);
    const version = it.kind === 'datapack' ? null : inspectJarVersion(path.join(root, folder), it.fileName);
    return {
      fileName: it.fileName,
      source: null,
      status: 'unknown',
      version,
      reason: it.kind === 'datapack' ? 'manually installed datapack (no project id)' : 'manually installed jar (no project id)'
    };
  });

  const items = manifestItems.concat(looseItems);
  return { ok: true, checked: present.length + hashCheckedCount, updates: items.filter(i => i.status === 'update').length, items };
}

// Apply the updates checkUpdates found: download the newer build over the old, backing up the old
// file to <name>.bak first (inert — the server never loads a .bak). Injectable download/resolve/verify
// so tests run offline. ONE call handles a whole batch (like assemble_modpack). opts.names limits to
// specific fileNames; omit to update every item that has a newer build.
const UPDATE_SESSIONS_FILE = 'observerlauncher-update-sessions.json';
const MAX_SESSIONS = 10;

function recordUpdateSession(root, session) {
  const { readJsonList, writeJsonList } = require('./fs-utils.js');
  try {
    const list = readJsonList(root, UPDATE_SESSIONS_FILE) || [];
    list.push(session);
    const pruned = list.slice(-MAX_SESSIONS);
    writeJsonList(root, UPDATE_SESSIONS_FILE, pruned);
  } catch {}
}

function getLastUpdateSession(root) {
  const { readJsonList } = require('./fs-utils.js');
  try {
    const list = readJsonList(root, UPDATE_SESSIONS_FILE) || [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i].status !== 'rolled_back') return list[i];
    }
  } catch {}
  return null;
}

function confirmUpdateSession(root, sessionId) {
  const { readJsonList, writeJsonList } = require('./fs-utils.js');
  try {
    const list = readJsonList(root, UPDATE_SESSIONS_FILE) || [];
    let updated = false;
    for (const s of list) {
      if (s && s.status === 'pending' && (!sessionId || s.id === sessionId)) {
        s.status = 'confirmed';
        s.confirmedAt = new Date().toISOString();
        updated = true;
      }
    }
    if (updated) writeJsonList(root, UPDATE_SESSIONS_FILE, list);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

function rollbackLastUpdate(root, sessionId) {
  const { safeTarget, readJsonList, writeJsonList } = require('./fs-utils.js');
  const list = readJsonList(root, UPDATE_SESSIONS_FILE) || [];
  let targetSession = null;
  if (sessionId) {
    targetSession = list.find(s => s && s.id === sessionId && s.status !== 'rolled_back');
  } else {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i].status !== 'rolled_back') { targetSession = list[i]; break; }
    }
  }
  if (!targetSession || !Array.isArray(targetSession.items) || !targetSession.items.length) {
    return { ok: false, error: 'No update session available to roll back.' };
  }

  const rolledBack = [];
  const errors = [];
  let manifest = readJsonList(root, 'observerlauncher-manifest.json') || [];

  for (const item of targetSession.items) {
    try {
      const folderAbs = safeTarget(root, item.folder || 'plugins');
      if (!folderAbs) {
        errors.push({ fileName: item.from, error: 'Unsafe folder path.' });
        continue;
      }
      const isPlainName = n => typeof n === 'string' && n.length > 0 && path.basename(n) === n && !n.includes('/') && !n.includes('\\');
      if (!isPlainName(item.to) || !isPlainName(item.from)) {
        errors.push({ fileName: item.from, error: 'Unsafe file name in update session.' });
        continue;
      }
      const newPath = safeTarget(folderAbs, item.to);
      const oldPath = safeTarget(folderAbs, item.from);
      const backupPath = item.backupRel ? safeTarget(folderAbs, item.backupRel) : null;

      if (!backupPath || !fs.existsSync(backupPath)) {
        errors.push({ fileName: item.from, error: `Backup file not found for ${item.from}.` });
        continue;
      }

      if (newPath && fs.existsSync(newPath)) {
        try { fs.rmSync(newPath, { force: true }); } catch {}
      }

      if (oldPath) {
        fs.copyFileSync(backupPath, oldPath);
      }

      manifest = manifest.filter(e => e && e.fileName !== item.to && e.fileName !== item.from);
      if (item.previousManifestEntry) {
        manifest.push(item.previousManifestEntry);
      }

      rolledBack.push({ from: item.to, to: item.from });
    } catch (err) {
      errors.push({ fileName: item.from, error: err?.message || String(err) });
    }
  }

  try { writeJsonList(root, 'observerlauncher-manifest.json', manifest); } catch {}
  targetSession.status = 'rolled_back';
  targetSession.rolledBackAt = new Date().toISOString();
  try { writeJsonList(root, UPDATE_SESSIONS_FILE, list); } catch {}

  return { ok: true, rolledBackCount: rolledBack.length, rolledBack, errors };
}

// Apply the updates checkUpdates found: download the newer build over the old, backing up the old
// file first. Injectable download/resolve/verify so tests run offline. ONE call handles a whole batch.
// opts.names limits to specific fileNames; omit to update every item that has a newer build.
async function applyUpdates(root, opts) {
  const o = opts || {};
  const resolve = o.resolve || require('./marketplace.js').resolveMarketDownload;
  const download = o.download || require('./http.js').download;
  const verify = o.verify || require('./fs-utils.js').verifyFileHash;
  const { safeTarget, readJsonList, writeJsonList, recordManifestEntry } = require('./fs-utils.js');
  const { contentFolder } = require('./content-ops.js');
  const fs = require('fs'), path = require('path');
  const srvCtx = resolveUpdateServerCtx(root);
  const { levelName, target } = srvCtx;
  const targets = Array.isArray(o.names) && o.names.length ? o.names : null;
  // (5) optional MC-version override: resolving with a NEW game version lets an update also move the
  // pack to a different Minecraft version (a mod that has a build for the newer MC is picked).
  const gameVersion = String(o.version || '').trim() || null;
  const manifest = readJsonList(root, 'observerlauncher-manifest.json') || [];
  const presentManifest = manifest.filter(e => manifestEntryExistsOnDisk(root, levelName, e));
  const manifestFiles = new Set(presentManifest.map(e => String(e.fileName).toLowerCase()));
  const candidates = presentManifest.map(e => ({ entry: e, fromManifest: true }));

  // v11.0.1: also allow updating manually installed mods/plugins/datapacks matched by Modrinth SHA-1 hash
  const looseAll = collectLooseContentFiles(root, srvCtx, manifestFiles);
  const looseToCheck = targets ? looseAll.filter(it => targets.includes(it.fileName)) : looseAll;
  if (looseToCheck.length) {
    const hashMatches = await lookupModrinthByHashes(looseToCheck, o);
    for (const it of looseToCheck) {
      const matched = hashMatches[it.fileName];
      if (!matched || !matched.projectId) continue;
      candidates.push({
        fromManifest: false,
        entry: {
          fileName: it.fileName,
          kind: it.kind,
          source: matched.source || 'modrinth',
          projectId: matched.projectId,
          versionId: matched.versionId || null,
          version: matched.versionNumber || null,
          matchedByHash: true,
        },
      });
    }
  }

  const out = { ok: true, updated: [], skipped: [], errors: [] };
  const sessionItems = [];
  const enforceArchiveMagic = !o.download || o.verifyMagic === true;

  for (const cand of candidates) {
    const e = cand.entry;
    if (!e || !e.fileName) continue;
    if (targets && !targets.includes(e.fileName)) continue;
    const u = updatable(e);
    if (!u) { out.skipped.push({ fileName: e.fileName, reason: 'no project id' }); continue; }
    let tmpPath = null;
    try {
      const loader = loaderForContentKind(u.kind, srvCtx);
      const dl = await resolve({ id: u.projectId, source: u.source, kind: u.kind, loader, version: gameVersion || u.gameVersion || target.mc || undefined });
      if (!dl || dl.versionId == null) { out.skipped.push({ fileName: e.fileName, reason: 'no version' }); continue; }
      if (String(dl.versionId) === String(u.versionId || '')) { out.skipped.push({ fileName: e.fileName, reason: 'current' }); continue; }
      if (!o.download) {
        const { isSafeDownloadUrl } = require('./validate.js');
        if (!isSafeDownloadUrl(dl.url)) { out.errors.push({ fileName: e.fileName, error: 'Refused: download URL is not on an allowlisted public host.' }); continue; }
      }
      const isPlainName = n => typeof n === 'string' && n.length > 0 && path.basename(n) === n && !n.includes('/') && !n.includes('\\');
      if (!isPlainName(e.fileName)) { out.errors.push({ fileName: e.fileName, error: 'Unsafe file name in manifest.' }); continue; }
      const folder = contentFolder(u.kind, levelName);
      const newName = path.basename(dl.filename || e.fileName);
      const destNew = safeTarget(root, path.join(folder, newName));
      const oldPath = safeTarget(root, path.join(folder, e.fileName));
      if (!destNew) { out.errors.push({ fileName: e.fileName, error: 'Unsafe destination path.' }); continue; }
      fs.mkdirSync(path.dirname(destNew), { recursive: true });
      tmpPath = `${destNew}.oltmp-${process.pid}-${Date.now()}`;
      await download(dl.url, tmpPath, null, null, { maxBytes: 512 * 1024 * 1024 });
      const vh = verify(tmpPath, dl.hashes);
      if (!vh.ok) { try { fs.rmSync(tmpPath, { force: true }); } catch {} out.errors.push({ fileName: e.fileName, error: vh.error }); continue; }
      if ((u.source === 'pumpkin' || /\.wasm$/i.test(newName)) && !require('./pumpkin-market.js').isWasmFile(tmpPath)) {
        try { fs.rmSync(tmpPath, { force: true }); } catch {}
        out.errors.push({ fileName: e.fileName, error: 'Downloaded file is not a valid WebAssembly (.wasm) plugin.' });
        continue;
      }
      if (enforceArchiveMagic && /\.(?:jar|zip)$/i.test(newName) && !isZipArchiveFile(tmpPath)) {
        try { fs.rmSync(tmpPath, { force: true }); } catch {}
        out.errors.push({ fileName: e.fileName, error: 'Downloaded file is not a valid ZIP/JAR archive.' });
        continue;
      }
      // Write backup only after the replacement download has been verified so failed downloads
      // never churn or prune valid older backups.
      let backupRel = null;
      if (oldPath && fs.existsSync(oldPath)) {
        try { backupRel = writeContentBackup(path.dirname(oldPath), oldPath, e.fileName); } catch {}
      }
      try {
        fs.renameSync(tmpPath, destNew);
      } catch {
        fs.copyFileSync(tmpPath, destNew);
        try { fs.rmSync(tmpPath, { force: true }); } catch {}
      }
      tmpPath = null;
      const renamedDiffFile = process.platform === 'win32'
        ? newName.toLowerCase() !== e.fileName.toLowerCase()
        : newName !== e.fileName;
      if (renamedDiffFile && oldPath && fs.existsSync(oldPath)) { try { fs.rmSync(oldPath, { force: true }); } catch {} }
      recordManifestEntry(root, { kind: u.kind, fileName: newName, sourceUrl: dl.url, source: u.source, title: e.title, env: e.env, projectId: u.projectId, versionId: String(dl.versionId), gameVersion: gameVersion || u.gameVersion, version: dl.versionNumber || undefined, installedAt: new Date().toISOString() });
      if (cand.fromManifest && newName !== e.fileName) {
        try {
          const list = (readJsonList(root, 'observerlauncher-manifest.json') || []).filter(x => x && x.fileName !== e.fileName);
          writeJsonList(root, 'observerlauncher-manifest.json', list);
        } catch {}
      }
      out.updated.push({ from: e.fileName, to: newName, promoted: !cand.fromManifest });
      sessionItems.push({
        kind: u.kind,
        folder,
        from: e.fileName,
        to: newName,
        backupRel,
        previousManifestEntry: cand.fromManifest ? { ...e } : null
      });
    } catch (err) {
      if (tmpPath) { try { fs.rmSync(tmpPath, { force: true }); } catch {} }
      out.errors.push({ fileName: e.fileName, error: err?.message || String(err) });
    }
  }

  if (sessionItems.length > 0) {
    const sessionId = 'upd-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const session = {
      id: sessionId,
      timestamp: Date.now(),
      iso: new Date().toISOString(),
      status: 'pending',
      items: sessionItems
    };
    recordUpdateSession(root, session);
    out.sessionId = sessionId;
  }

  return out;
}

module.exports = {
  updatable,
  isZipArchiveFile,
  checkUpdates,
  applyUpdates,
  writeContentBackup,
  CONTENT_BACKUP_DIR,
  rollbackLastUpdate,
  getLastUpdateSession,
  confirmUpdateSession,
  recordUpdateSession
};

