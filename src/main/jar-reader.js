// jar-reader.js — minimal ZIP reader for Minecraft client and mod jars (v6.0.0, revised).
//
// WHY: the app must not bundle Mojang textures, but it MAY read the user's own jars at runtime. A
// full zip library would add a dependency; the format we need is the stored/deflate subset every
// Minecraft jar uses, so a small reader with zlib.inflateRawSync is enough.
//
// MEMORY (v6.0.0 fix): the first version read the WHOLE jar into a Buffer and kept it for the
// session, one Buffer per jar. A NeoForge pack with 30 jars easily tops 400 MB of resident memory
// the moment the player inspector opened once, and it was never released. This version reads only
// the End of Central Directory + central directory (a few KB), keeps that index in memory, and
// re-opens the file to read ONE entry on demand, then closes it. No resident jar body, no fd held.
//
// Reference: PKWARE APPNOTE 6.3.x, sections 4.3.6 (local header), 4.3.7 (central directory),
// 4.3.16 (end of central directory).

const fs = require('fs');
const zlib = require('zlib');

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const DEFAULT_MAX_ENTRY_BYTES = 256 * 1024 * 1024;
const DEFAULT_MAX_EXTRACT_BYTES = 8 * 1024 * 1024 * 1024;
const DEFAULT_MAX_MERGE_BYTES = 512 * 1024 * 1024;

// PURE: find the End of Central Directory record. The record is at the end of the file but can be
// followed by a variable-length comment, so scan backwards up to 64 KiB (the maximum comment size).
function findEocd(buf) {
  const minPos = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

// PURE: list every entry name in a zip buffer. Returns an array of strings (no directory filter).
// Kept for the buffer-based callers and tests; the file handle below does not use it.
function listEntries(buf) {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('Not a ZIP file (no end-of-central-directory record).');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const names = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== CEN_SIG) throw new Error('Corrupt central directory.');
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    names.push(buf.toString('utf8', p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

// PURE: read one entry's bytes from a fully-loaded zip buffer. Throws when the entry is missing or
// unsupported. Kept for the buffer-based callers and tests; openJar() below uses the file path.
function readEntry(buf, wantName) {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('Not a ZIP file.');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== CEN_SIG) throw new Error('Corrupt central directory.');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (name === wantName) {
      if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOC_SIG) throw new Error('Corrupt local header.');
      const locNameLen = buf.readUInt16LE(localOffset + 26);
      const locExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + locNameLen + locExtraLen;
      if (dataStart + compSize > buf.length) throw new Error('Corrupt zip entry bounds.');
      const data = buf.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        if (data.length > DEFAULT_MAX_ENTRY_BYTES) throw new Error(`Zip entry exceeds ${DEFAULT_MAX_ENTRY_BYTES} byte limit.`);
        return Buffer.from(data);
      }
      if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: DEFAULT_MAX_ENTRY_BYTES });
      throw new Error(`Unsupported zip compression method ${method}.`);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`Entry not found: ${wantName}`);
}

// Read an exact byte range from an open fd into a fresh Buffer.
function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  if (length > 0) fs.readSync(fd, buf, 0, length, position);
  return buf;
}

// Parse the central directory buffer into a Map<entryName, {method, compSize, localOffset}>.
// The local header still has to be read at read() time because its name/extra lengths are not
// stored in the central directory.
function parseCentralDir(cd, count) {
  const entries = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.readUInt32LE(p) !== CEN_SIG) throw new Error('Corrupt central directory.');
    const method = cd.readUInt16LE(p + 10);
    const compSize = cd.readUInt32LE(p + 20);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const extAttrs = cd.readUInt32LE(p + 38);
    const localOffset = cd.readUInt32LE(p + 42);
    const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
    const isSymlink = (((extAttrs >>> 16) & 0o170000) === 0o120000);
    entries.set(name, { method, compSize, localOffset, isSymlink });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// A lightweight handle that holds only the central directory. No fd, no jar body in memory; each
// read() opens the file, seeks to the one entry, and closes it again.
class JarHandle {
  constructor(filePath, entries) {
    this.filePath = filePath;
    this.entries = entries; // Map<name, {method, compSize, localOffset}>
  }
  list() { return [...this.entries.keys()]; }
  read(name) {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`Entry not found: ${name}`);
    const fd = fs.openSync(this.filePath, 'r');
    try {
      const fileSize = fs.fstatSync(fd).size;
      if (entry.localOffset + 30 > fileSize) throw new Error('Corrupt local header offset.');
      const locHeader = readAt(fd, entry.localOffset, 30);
      if (locHeader.readUInt32LE(0) !== LOC_SIG) throw new Error('Corrupt local header.');
      const locNameLen = locHeader.readUInt16LE(26);
      const locExtraLen = locHeader.readUInt16LE(28);
      const dataStart = entry.localOffset + 30 + locNameLen + locExtraLen;
      if (dataStart + entry.compSize > fileSize) throw new Error('Corrupt zip entry bounds.');
      const data = readAt(fd, dataStart, entry.compSize);
      if (entry.method === 0) {
        if (data.length > DEFAULT_MAX_ENTRY_BYTES) throw new Error(`Zip entry exceeds ${DEFAULT_MAX_ENTRY_BYTES} byte limit.`);
        return data;
      }
      if (entry.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: DEFAULT_MAX_ENTRY_BYTES });
      throw new Error(`Unsupported zip compression method ${entry.method}.`);
    } finally {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

// Open a zip file from disk. Reads only the EOCD + central directory; the file body stays on disk.
function openJar(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const fileSize = fs.fstatSync(fd).size;
    const tailSize = Math.min(fileSize, 65557);
    const tail = readAt(fd, fileSize - tailSize, tailSize);
    const eocdInTail = findEocd(tail);
    if (eocdInTail < 0) throw new Error('Not a ZIP file (no end-of-central-directory record).');
    const count = tail.readUInt16LE(eocdInTail + 10);
    const cdSize = tail.readUInt32LE(eocdInTail + 12);
    const cdOffset = tail.readUInt32LE(eocdInTail + 16);
    if (cdOffset + cdSize > fileSize) throw new Error('Corrupt central directory bounds.');
    const cd = readAt(fd, cdOffset, cdSize);
    return new JarHandle(filePath, parseCentralDir(cd, count));
  } finally {
    try { fs.closeSync(fd); } catch {}
  }
}

// ============ v12.0.0 STREAMING ZIP UTILITIES (yauzl + yazl) ============
// Pure-JS streaming ZIP inspection, creation, extraction, and merging.
// Handles multi-GB archives (including ZIP64) without loading bodies into RAM, works identically
// on Windows/Linux/macOS without calling PowerShell Compress-Archive/Expand-Archive or `unzip`.

const path = require('path');
const { pipeline } = require('stream/promises');
const yauzl = require('yauzl');
const yazl = require('yazl');

function isEntrySymlink(entry) {
  const extAttrs = Number(entry?.externalFileAttributes || 0);
  return (((extAttrs >>> 16) & 0o170000) === 0o120000);
}

async function forEachZipEntry(zipPath, openOpts, onEntry) {
  const zipfile = await yauzl.openPromise(zipPath, { lazyEntries: true, autoClose: false, ...openOpts });
  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => { if (!settled) { settled = true; reject(err); } };
      zipfile.on('error', fail);
      zipfile.on('end', () => { if (!settled) { settled = true; resolve(); } });
      zipfile.on('entry', (entry) => {
        Promise.resolve(onEntry(entry, zipfile))
          .then(() => { if (!settled) zipfile.readEntry(); })
          .catch(fail);
      });
      zipfile.readEntry();
    });
  } finally {
    try { zipfile.close(); } catch {}
  }
}

async function finalizeZipToFile(zip, destZip, meta) {
  fs.mkdirSync(path.dirname(destZip), { recursive: true });
  const tmpZip = `${destZip}.tmp-${process.pid}-${Date.now()}`;
  try {
    const outStream = fs.createWriteStream(tmpZip);
    const done = pipeline(zip.outputStream, outStream);
    zip.end();
    await done;
    try { fs.renameSync(tmpZip, destZip); }
    catch { fs.copyFileSync(tmpZip, destZip); fs.rmSync(tmpZip, { force: true }); }
    return { ok: true, ...meta, path: destZip };
  } catch (e) {
    try { if (fs.existsSync(tmpZip)) fs.rmSync(tmpZip, { force: true }); } catch {}
    return { ok: false, error: e?.message || 'Could not write zip archive.' };
  }
}

/**
 * Inspect all entries in a ZIP file via yauzl streaming (no body read, ZIP64-safe).
 * Decodes raw filenames so callers can detect & report unsafe paths with custom messages.
 */
async function inspectZipEntries(zipPath) {
  const entries = [];
  await forEachZipEntry(zipPath, { decodeStrings: false }, (entry) => {
    const fileName = Buffer.isBuffer(entry.fileName)
      ? entry.fileName.toString('utf8')
      : String(entry.fileName || '');
    entries.push({
      fileName,
      isDirectory: fileName.endsWith('/'),
      isSymlink: isEntrySymlink(entry),
      uncompressedSize: entry.uncompressedSize || 0,
    });
  });
  return entries;
}

/**
 * Safely extract a ZIP archive to `destDir` using yauzl streaming.
 * Rejects zip-slip paths and symlinks before writing any file.
 */
async function extractZipSafe(zipPath, destDir, opts = {}) {
  const { isSafeArchiveEntry } = require('./validate.js');
  const { safeTarget } = require('./fs-utils.js');
  const root = path.resolve(destDir);
  const filter = typeof opts.filter === 'function' ? opts.filter : null;

  // Pass 1: validate every entry before touching the destination directory.
  const metaList = await inspectZipEntries(zipPath);
  if (!metaList.length) return { ok: false, error: 'Archive is empty or unreadable.' };
  for (const m of metaList) {
    if (!isSafeArchiveEntry(m.fileName)) {
      return { ok: false, error: `Archive contains an unsafe path ("${m.fileName}") — extraction refused.` };
    }
    if (m.isSymlink) {
      return { ok: false, error: `Archive contains a symbolic link ("${m.fileName}") — extraction refused.` };
    }
  }

  // Pass 2: stream-extract validated entries with cumulative byte cap (zip-bomb defense).
  const maxTotalBytes = Number(opts.maxTotalBytes) > 0 ? Number(opts.maxTotalBytes) : DEFAULT_MAX_EXTRACT_BYTES;
  const maxEntryBytes = Number(opts.maxEntryBytes) > 0 ? Number(opts.maxEntryBytes) : maxTotalBytes;
  fs.mkdirSync(root, { recursive: true });
  let extracted = 0;
  let totalBytes = 0;
  try {
    await forEachZipEntry(zipPath, { decodeStrings: true }, async (entry, zipfile) => {
      const name = String(entry.fileName || '').replace(/\\/g, '/');
      if (filter && !filter(name, entry)) return;
      const target = safeTarget(root, name);
      if (!target) throw new Error(`Unsafe extraction target: ${name}`);
      if (name.endsWith('/')) {
        fs.mkdirSync(target, { recursive: true });
        return;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const readStream = await zipfile.openReadStreamPromise(entry);
      let entryBytes = 0;
      const { Transform } = require('stream');
      const limiter = new Transform({
        transform(chunk, _enc, cb) {
          entryBytes += chunk.length;
          totalBytes += chunk.length;
          if (entryBytes > maxEntryBytes || totalBytes > maxTotalBytes) {
            return cb(new Error(`Archive extraction exceeded size limit (${name}).`));
          }
          cb(null, chunk);
        },
      });
      const writeStream = fs.createWriteStream(target);
      await pipeline(readStream, limiter, writeStream);
      extracted++;
    });
    return { ok: true, extracted };
  } catch (e) {
    return { ok: false, error: e?.message || 'Could not extract archive.' };
  }
}

/**
 * Stream-compress one or more subdirectories of `rootDir` into `destZip` using yazl.
 * Skips symlinks and Minecraft `session.lock` files so live/locked worlds archive cleanly.
 */
async function createZipFromDirs(rootDir, folderNames, destZip, opts = {}) {
  const root = path.resolve(rootDir);
  const dirs = Array.isArray(folderNames) ? folderNames : [];
  const skipLocks = opts.skipSessionLock !== false;
  const excludeNames = new Set((opts.excludeNames || []).map(x => String(x).toLowerCase()));
  const { safeTarget } = require('./fs-utils.js');

  const zip = new yazl.ZipFile();
  let fileCount = 0;

  const walk = (absDir, relPrefix) => {
    let items;
    try { items = fs.readdirSync(absDir, { withFileTypes: true }); } catch { return; }
    if (!items.length) {
      zip.addEmptyDirectory(relPrefix.endsWith('/') ? relPrefix : `${relPrefix}/`);
      return;
    }
    for (const item of items) {
      if (item.isSymbolicLink()) continue;
      if (skipLocks && item.name === 'session.lock') continue;
      if (excludeNames.has(item.name.toLowerCase())) continue;
      const absChild = path.join(absDir, item.name);
      const relChild = `${relPrefix}/${item.name}`.replace(/\\/g, '/');
      if (item.isDirectory()) {
        walk(absChild, relChild);
      } else if (item.isFile()) {
        try {
          // Verify file is readable before enqueueing into yazl stream
          fs.accessSync(absChild, fs.constants.R_OK);
          zip.addFile(absChild, relChild);
          fileCount++;
        } catch {}
      }
    }
  };

  for (const folder of dirs) {
    const abs = safeTarget(root, folder);
    if (!abs || !fs.existsSync(abs)) continue;
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) continue;
    const cleanName = String(folder).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (st.isDirectory()) walk(abs, cleanName);
    else if (st.isFile()) { zip.addFile(abs, cleanName); fileCount++; }
  }

  return await finalizeZipToFile(zip, destZip, { fileCount });
}

/**
 * Merge 1 or more ZIP archives into `destZip` using yauzl + yazl.
 * Later archives override earlier duplicate entries; `pack.mcmeta` is preserved from the highest
 * pack_format (or overridden via `opts.packMcmeta`).
 */
async function mergeZips(zipPaths, destZip, opts = {}) {
  const { isSafeArchiveEntry } = require('./validate.js');
  const list = (Array.isArray(zipPaths) ? zipPaths : []).filter(Boolean);
  if (!list.length) return { ok: false, error: 'No source archives provided.' };

  const entryMap = new Map(); // entryName -> Buffer
  let bestMcmeta = null;
  let bestFormat = -1;

  const maxMergeBytes = Number(opts.maxTotalBytes) > 0 ? Number(opts.maxTotalBytes) : DEFAULT_MAX_MERGE_BYTES;
  let mergedBytes = 0;
  for (const zp of list) {
    await forEachZipEntry(zp, { decodeStrings: true }, async (entry, zipfile) => {
      const name = String(entry.fileName || '').replace(/\\/g, '/');
      if (name.endsWith('/') || !isSafeArchiveEntry(name) || isEntrySymlink(entry)) return;
      const rs = await zipfile.openReadStreamPromise(entry);
      const chunks = [];
      for await (const c of rs) {
        mergedBytes += c.length;
        if (mergedBytes > maxMergeBytes) {
          rs.destroy();
          throw new Error('Merged archive exceeded maximum memory limit.');
        }
        chunks.push(c);
      }
      const buf = Buffer.concat(chunks);
      if (name === 'pack.mcmeta') {
        try {
          const parsed = JSON.parse(buf.toString('utf8'));
          const fmt = Number(parsed?.pack?.pack_format || parsed?.pack?.max_format?.[0] || 0);
          if (fmt >= bestFormat) { bestFormat = fmt; bestMcmeta = parsed; }
        } catch {}
      } else {
        entryMap.set(name, buf);
      }
    });
  }

  const mcmetaObj = opts.packMcmeta || bestMcmeta || { pack: { pack_format: 64, description: 'Merged Resource Pack (ObserverLauncher)' } };
  if (opts.description && mcmetaObj.pack) mcmetaObj.pack.description = opts.description;
  entryMap.set('pack.mcmeta', Buffer.from(JSON.stringify(mcmetaObj, null, 2) + '\n', 'utf8'));

  const zip = new yazl.ZipFile();
  for (const [name, buf] of entryMap.entries()) {
    zip.addBuffer(buf, name);
  }
  return await finalizeZipToFile(zip, destZip, { entryCount: entryMap.size });
}

module.exports = {
  openJar, JarHandle, listEntries, readEntry,
  inspectZipEntries, extractZipSafe, createZipFromDirs, mergeZips,
};
