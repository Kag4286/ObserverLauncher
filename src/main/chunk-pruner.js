// chunk-pruner.js — Safe Anvil (.mca) World Trimmer / Mini MCA Selector (v13.0.0 Pillar 2)
// Scans chunks by InhabitedTime (ticks; 20 ticks = 1 sec) with spawn-radius protection,
// requires server stopped, creates an automatic pre-prune backup, and compacts matching
// region/, entities/, and poi/ .mca files atomically so disk space is actually reclaimed.
const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const worldmap = require('./worldmap.js');
const { writeFileAtomic } = require('./fs-utils.js');

const SECTOR_BYTES = 4096;
const HEADER_BYTES = 8192; // 4KB location table + 4KB timestamp table
const TICKS_PER_MINUTE = 20 * 60;
const MCA_RE = /^r\.(-?\d+)\.(-?\d+)\.mca$/i;

function nbtLongToNumber(v) {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (Array.isArray(v) && v.length === 2) {
    // prismarine-nbt big-endian [highInt32, lowUint32]
    const hi = BigInt(v[0]);
    const lo = BigInt(v[1] >>> 0);
    return Number((hi << 32n) | lo);
  }
  return 0;
}

/**
 * Extract chunk InhabitedTime in ticks (supports both 1.18+ root tag and pre-1.18 Level compound).
 */
function readChunkInhabitedTime(nbtObj) {
  if (!nbtObj || typeof nbtObj !== 'object') return 0;
  if (nbtObj.InhabitedTime !== undefined) return Math.max(0, nbtLongToNumber(nbtObj.InhabitedTime));
  if (nbtObj.Level && nbtObj.Level.InhabitedTime !== undefined) {
    return Math.max(0, nbtLongToNumber(nbtObj.Level.InhabitedTime));
  }
  return 0;
}

function companionDirsFor(regionDir) {
  const parent = path.dirname(regionDir);
  return {
    region: regionDir,
    entities: path.join(parent, 'entities'),
    poi: path.join(parent, 'poi'),
  };
}

function findActiveRegionDir(root, levelName, dim) {
  const dirs = worldmap.getRegionDirs(root, levelName, dim);
  for (const d of dirs) {
    try {
      if (fs.existsSync(d) && fs.readdirSync(d).some(f => MCA_RE.test(f))) return d;
    } catch {}
  }
  return null;
}

/**
 * Read a single .mca file's 4KB location header to get sector byte sizes for each slot index 0..1023.
 */
function readSectorSizes(filePath) {
  const sizes = new Int32Array(1024);
  if (!filePath || !fs.existsSync(filePath)) return sizes;
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(SECTOR_BYTES);
    const n = fs.readSync(fd, hdr, 0, SECTOR_BYTES, 0);
    if (n < SECTOR_BYTES) return sizes;
    for (let i = 0; i < 1024; i++) {
      const off = (hdr[i * 4] << 16) | (hdr[i * 4 + 1] << 8) | hdr[i * 4 + 2];
      const cnt = hdr[i * 4 + 3];
      if (off >= 2 && cnt > 0) sizes[i] = cnt * SECTOR_BYTES;
    }
  } catch {} finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
  }
  return sizes;
}

/**
 * Dry-run scan of all chunks in a dimension to preview which chunks fall under `maxInhabitedMinutes`
 * while respecting `protectSpawnRadius` (in chunks around spawn for Overworld).
 */
function scanPrunableChunks(root, levelName, dim = 'overworld', opts = {}) {
  const maxMinutes = Math.max(0, Number(opts.maxInhabitedMinutes ?? 5));
  const maxTicks = Math.round(maxMinutes * TICKS_PER_MINUTE);
  const protectRadius = Math.max(0, Number(opts.protectSpawnRadius ?? 8));
  const spawnCx = Math.floor(Number(opts.spawnX || 0) / 16);
  const spawnCz = Math.floor(Number(opts.spawnZ || 0) / 16);
  const protectSpawn = dim === 'overworld' && protectRadius > 0;
  const userProtected = new Set(Array.isArray(opts.protectedChunks) ? opts.protectedChunks.map(String) : []);
  const userForced = new Set(Array.isArray(opts.forcedPruneChunks) ? opts.forcedPruneChunks.map(String) : []);

  const regionDir = findActiveRegionDir(root, levelName, dim);
  if (!regionDir) {
    return {
      ok: true,
      dim,
      regionDir: null,
      totalChunks: 0,
      prunableChunks: 0,
      protectedSpawnChunks: 0,
      estimatedBytesSaved: 0,
      regionsAffected: 0,
      planByFile: {},
      heatmap: [],
    };
  }

  const dirs = companionDirsFor(regionDir);
  let files = [];
  try { files = fs.readdirSync(regionDir).filter(f => MCA_RE.test(f)).sort(); } catch {}

  let totalChunks = 0;
  let prunableChunks = 0;
  let protectedSpawnChunks = 0;
  let estimatedBytesSaved = 0;
  let regionsAffected = 0;
  const planByFile = {}; // "r.x.z.mca" -> Array<slotIndex 0..1023>
  const heatmap = []; // capped sample of { cx, cz, ticks, prunable }

  for (const file of files) {
    const m = MCA_RE.exec(file);
    if (!m) continue;
    const rx = parseInt(m[1], 10);
    const rz = parseInt(m[2], 10);
    const regPath = path.join(dirs.region, file);
    const entSizes = readSectorSizes(path.join(dirs.entities, file));
    const poiSizes = readSectorSizes(path.join(dirs.poi, file));

    let fd;
    try {
      fd = fs.openSync(regPath, 'r');
      const hdr = Buffer.alloc(SECTOR_BYTES);
      const got = fs.readSync(fd, hdr, 0, SECTOR_BYTES, 0);
      if (got < SECTOR_BYTES) continue;

      const toDelete = [];
      for (let i = 0; i < 1024; i++) {
        const off = (hdr[i * 4] << 16) | (hdr[i * 4 + 1] << 8) | hdr[i * 4 + 2];
        const cnt = hdr[i * 4 + 3];
        if (off < 2 || cnt <= 0) continue;

        totalChunks += 1;
        const lx = i & 31;
        const lz = i >> 5;
        const cx = rx * 32 + lx;
        const cz = rz * 32 + lz;

        const key = `${cx},${cz}`;
        const inSpawn = protectSpawn && Math.max(Math.abs(cx - spawnCx), Math.abs(cz - spawnCz)) <= protectRadius;
        if (inSpawn) {
          protectedSpawnChunks += 1;
          if (heatmap.length < 12000) heatmap.push({ cx, cz, ticks: -1, status: 'spawn', prunable: false });
          continue;
        }

        const chunkNbt = worldmap.readChunkNbtSyncFd(fd, off);
        // SAFETY: never prune a chunk whose NBT could not be read (e.g. external .mcc oversized chunk).
        if (!chunkNbt) continue;
        const ticks = readChunkInhabitedTime(chunkNbt);
        const isUserProtected = userProtected.has(key);
        const isUserForced = !isUserProtected && userForced.has(key);
        const isPrunable = !isUserProtected && (isUserForced || ticks < maxTicks);
        const status = isUserProtected ? 'protected' : isUserForced ? 'forced' : (isPrunable ? 'prune' : 'keep');
        if (isPrunable) {
          prunableChunks += 1;
          toDelete.push(i);
          estimatedBytesSaved += (cnt * SECTOR_BYTES) + entSizes[i] + poiSizes[i];
        }
        if (heatmap.length < 12000) {
          heatmap.push({ cx, cz, ticks, status, prunable: isPrunable });
        }
      }
      if (toDelete.length > 0) {
        regionsAffected += 1;
        planByFile[file] = toDelete;
      }
    } catch {} finally {
      if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
    }
  }

  return {
    ok: true,
    dim,
    regionDir,
    maxInhabitedMinutes: maxMinutes,
    protectSpawnRadius: protectRadius,
    totalChunks,
    prunableChunks,
    protectedSpawnChunks,
    estimatedBytesSaved,
    regionsAffected,
    planByFile,
    heatmap,
  };
}

/**
 * Rewrite an Anvil `.mca` file removing all chunk slots in `deleteIndices` (Set<0..1023>),
 * compacting remaining sectors contiguously from sector 2 so disk space is actually reclaimed.
 * Deletes the file cleanly if 0 chunks remain.
 */
function compactMcaFile(filePath, deleteIndices) {
  if (!filePath || !fs.existsSync(filePath) || !deleteIndices || deleteIndices.size === 0) {
    return { ok: true, deleted: 0, remaining: 0, bytesBefore: 0, bytesAfter: 0, skipped: true };
  }
  const raw = fs.readFileSync(filePath);
  const bytesBefore = raw.length;
  if (bytesBefore < HEADER_BYTES) {
    return { ok: true, deleted: 0, remaining: 0, bytesBefore, bytesAfter: bytesBefore, skipped: true };
  }

  const newLoc = Buffer.alloc(SECTOR_BYTES);
  const newTs = Buffer.alloc(SECTOR_BYTES);
  const survivingChunks = [];
  let deleted = 0;
  let remaining = 0;
  let nextSector = 2;

  for (let i = 0; i < 1024; i++) {
    const off = (raw[i * 4] << 16) | (raw[i * 4 + 1] << 8) | raw[i * 4 + 2];
    const cnt = raw[i * 4 + 3];
    if (off < 2 || cnt <= 0) continue;

    if (deleteIndices.has(i)) {
      deleted += 1;
      continue;
    }

    const byteStart = off * SECTOR_BYTES;
    const byteEnd = Math.min(bytesBefore, byteStart + cnt * SECTOR_BYTES);
    if (byteStart >= bytesBefore || byteEnd <= byteStart) continue;

    const slice = raw.subarray(byteStart, byteEnd);
    const paddedLen = Math.ceil(slice.length / SECTOR_BYTES) * SECTOR_BYTES;
    const padded = paddedLen === slice.length ? slice : Buffer.concat([slice, Buffer.alloc(paddedLen - slice.length)]);
    const sectorCount = paddedLen / SECTOR_BYTES;
    if (sectorCount > 255) {
      return { ok: false, error: `Chunk slot ${i} exceeds 255 Anvil sectors; refusing to compact ${path.basename(filePath)}.` };
    }

    newLoc[i * 4]     = (nextSector >> 16) & 0xff;
    newLoc[i * 4 + 1] = (nextSector >> 8) & 0xff;
    newLoc[i * 4 + 2] = nextSector & 0xff;
    newLoc[i * 4 + 3] = sectorCount & 0xff;
    raw.copy(newTs, i * 4, SECTOR_BYTES + i * 4, SECTOR_BYTES + i * 4 + 4);

    survivingChunks.push(padded);
    nextSector += sectorCount;
    remaining += 1;
  }

  if (deleted === 0) {
    return { ok: true, deleted: 0, remaining, bytesBefore, bytesAfter: bytesBefore, skipped: true };
  }

  if (remaining === 0) {
    fs.unlinkSync(filePath);
    return { ok: true, deleted, remaining: 0, bytesBefore, bytesAfter: 0, removedFile: true };
  }

  const outBuf = Buffer.concat([newLoc, newTs, ...survivingChunks]);
  writeFileAtomic(filePath, outBuf);
  return { ok: true, deleted, remaining, bytesBefore, bytesAfter: outBuf.length };
}

/**
 * Execute safe Chunk Pruning:
 * 1. Refuse unless server is stopped.
 * 2. Create automatic pre-prune world backup.
 * 3. Compact matching (cx, cz) slots across region/, entities/, and poi/ in lockstep.
 */
async function pruneWorldChunks(ctx, opts = {}) {
  if (!ctx || !ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  if (ctx.serverStatus && ctx.serverStatus !== 'stopped') {
    return { ok: false, error: 'Stop the server before pruning world chunks.' };
  }
  const { serverFiles } = require('./server-files.js');
  const info = serverFiles(ctx.currentServerPath);
  const levelName = info.properties?.['level-name'] || 'world';
  const dim = ['overworld', 'nether', 'end'].includes(opts.dim) ? opts.dim : 'overworld';

  let spawnX = 0;
  let spawnZ = 0;
  try {
    const lvl = await worldmap.readLevel(ctx.currentServerPath, levelName);
    if (lvl && lvl.ok && lvl.spawn) {
      spawnX = Number(lvl.spawn.x || 0);
      spawnZ = Number(lvl.spawn.z || 0);
    }
  } catch {}

  const scan = scanPrunableChunks(ctx.currentServerPath, levelName, dim, {
    maxInhabitedMinutes: opts.maxInhabitedMinutes ?? 5,
    protectSpawnRadius: opts.protectSpawnRadius ?? 8,
    protectedChunks: opts.protectedChunks,
    forcedPruneChunks: opts.forcedPruneChunks,
    spawnX,
    spawnZ,
  });
  if (!scan.ok) return scan;
  if (scan.prunableChunks === 0) {
    return { ok: true, deletedChunks: 0, bytesReclaimed: 0, regionsUpdated: 0, backupFile: null, message: 'No chunks matched the pruning filter.' };
  }

  // Mandatory automatic pre-prune backup unless test harness injects custom backup handler
  let backupFile = null;
  if (typeof opts.createBackupFn === 'function') {
    const b = await opts.createBackupFn();
    if (!b || !b.ok) return { ok: false, error: (b && b.error) || 'Pre-prune backup failed; aborted without modifying world.' };
    backupFile = b.file || b.name || null;
  } else if (opts.skipBackupForTest !== true) {
    const { createBackupInternal } = require('./backups.js');
    const b = await createBackupInternal(ctx, { label: `pre-prune-${dim}` });
    if (!b || !b.ok) return { ok: false, error: (b && b.error) || 'Pre-prune backup failed; aborted without modifying world.' };
    backupFile = b.file || b.name || null;
  }

  const dirs = companionDirsFor(scan.regionDir);
  let deletedChunks = 0;
  let bytesReclaimed = 0;
  let regionsUpdated = 0;

  for (const [file, indices] of Object.entries(scan.planByFile)) {
    const delSet = new Set(indices);
    const rRes = compactMcaFile(path.join(dirs.region, file), delSet);
    if (!rRes.skipped) {
      deletedChunks += rRes.deleted;
      bytesReclaimed += Math.max(0, rRes.bytesBefore - rRes.bytesAfter);
      regionsUpdated += 1;
    }
    for (const compDir of [dirs.entities, dirs.poi]) {
      const cPath = path.join(compDir, file);
      if (fs.existsSync(cPath)) {
        const cRes = compactMcaFile(cPath, delSet);
        if (!cRes.skipped) bytesReclaimed += Math.max(0, cRes.bytesBefore - cRes.bytesAfter);
      }
    }
  }

  try { worldmap.clearBiomeCaches(); } catch {}
  return {
    ok: true,
    dim,
    deletedChunks,
    bytesReclaimed,
    regionsUpdated,
    backupFile,
  };
}

/**
 * Off-main-thread async wrapper around scanPrunableChunks using worker_threads.
 * Keeps Electron UI 100% responsive (zero freeze) even on multi-GB SMP worlds.
 */
function scanPrunableChunksAsync(root, levelName, dim = 'overworld', opts = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => { if (!settled) { settled = true; resolve(res); } };
    try {
      const worker = new Worker(__filename, {
        workerData: { __pruneScanWorker: true, root, levelName, dim, opts },
      });
      worker.once('message', (msg) => {
        try { worker.terminate(); } catch {}
        done(msg && typeof msg === 'object' ? msg : { ok: false, error: 'Empty worker response.' });
      });
      worker.once('error', (err) => {
        try { worker.terminate(); } catch {}
        done({ ok: false, error: err?.message || 'Chunk scan worker failed.' });
      });
      worker.once('exit', (code) => {
        if (!settled && code !== 0) done({ ok: false, error: `Chunk scan worker exited (${code}).` });
      });
    } catch {
      // Fallback to synchronous scan if worker_threads is unavailable
      try { done(scanPrunableChunks(root, levelName, dim, opts)); }
      catch (e) { done({ ok: false, error: e?.message || 'Chunk scan failed.' }); }
    }
  });
}

if (!isMainThread && workerData && workerData.__pruneScanWorker && parentPort) {
  try {
    const res = scanPrunableChunks(workerData.root, workerData.levelName, workerData.dim, workerData.opts || {});
    parentPort.postMessage(res);
  } catch (e) {
    parentPort.postMessage({ ok: false, error: e?.message || 'Chunk scan failed.' });
  }
}

module.exports = {
  readChunkInhabitedTime,
  scanPrunableChunks,
  scanPrunableChunksAsync,
  compactMcaFile,
  pruneWorldChunks,
  TICKS_PER_MINUTE,
};
