// content-ops.js (v3.3.0, CB6): content operations shared by the GUI and the MCP tools.
//
// WHY: enable/disable, validate and extract all need the SAME name safety + folder resolution,
// so they live here once and the GUI (content:*) and MCP tools both call them. Without this the
// two paths drift (gotcha #20).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { safeTarget } = require('./fs-utils.js');

// Where a kind's files live, relative to the server root.
function contentFolder(kind, levelName) {
  const k = String(kind || '').toLowerCase();
  if (k === 'datapack') return path.join(levelName || 'world', 'datapacks');
  if (k === 'mod' || k === 'fabric' || k === 'forge' || k === 'neoforge' || k === 'quilt') return 'mods';
  return 'plugins';
}

// Pure: the target name after an action ('enable' | 'disable' | anything else = toggle).
// Supports both `.disabled` (Java/Modrinth convention) and `.deactivated` (PumpkinMC's official
// ignored extension for `.wasm` / `.dll` / `.so` / `.dylib` plugins).
const DISABLED_SUFFIX_RE = /\.(disabled|deactivated)$/i;
const PUMPKIN_PLUGIN_EXT_RE = /\.(wasm|dll|so|dylib)$/i;

function toggledName(name, action, opts) {
  const s = String(name || '');
  const isDisabled = DISABLED_SUFFIX_RE.test(s);
  const enable = action === 'enable' || (action !== 'disable' && isDisabled);
  if (enable) return isDisabled ? s.replace(DISABLED_SUFFIX_RE, '') : null;
  if (isDisabled) return null;
  const useDeactivated = !!(opts && opts.isPumpkin) || PUMPKIN_PLUGIN_EXT_RE.test(s);
  return s + (useDeactivated ? '.deactivated' : '.disabled');
}

// Rename <name> -> its toggled name inside the kind's folder. Refuses a name that is not a plain
// basename (path escape) and reports a locked file clearly (Windows keeps running jars open).
function toggleContent(root, kind, name, action) {
  const raw = String(name || '');
  if (!raw || path.basename(raw) !== raw || raw.includes('/') || raw.includes('\\')) return { ok: false, error: 'Invalid file name.' };
  let levelName = 'world';
  let isPumpkin = false;
  try {
    const sf = require('./server-files.js').serverFiles(root);
    levelName = sf.properties['level-name'] || 'world';
    isPumpkin = sf.target?.software === 'pumpkin' || sf.hasPumpkinConfig || /pumpkin/i.test(sf.nativeBinary || '');
  } catch {}
  const next = toggledName(raw, action, { isPumpkin: isPumpkin && kind === 'plugin' });
  if (!next) return { ok: false, error: (action === 'enable' || DISABLED_SUFFIX_RE.test(raw)) ? 'That file is not disabled.' : 'That file is already disabled.' };
  const folder = contentFolder(kind, levelName);
  const from = safeTarget(root, path.join(folder, raw));
  const to = safeTarget(root, path.join(folder, next));
  if (!from || !to) return { ok: false, error: 'Could not resolve the file inside the server.' };
  if (!fs.existsSync(from)) return { ok: false, error: 'File not found.' };
  try { fs.renameSync(from, to); }
  catch { return { ok: false, error: `Could not ${DISABLED_SUFFIX_RE.test(raw) ? 'enable' : 'disable'} ${raw} — it may be locked by the running server. Stop the server and try again.` }; }
  return { ok: true, from: raw, to: next };
}

// v6.0.0 C5a: validate a datapack's pack_format against the server's Minecraft version. Reads
// pack.mcmeta from a folder OR a .zip (via jar-read) and classifies the result. Read-only.
// The MC version comes from detectServerTarget, which reads the server jar's version; when that
// is unknown the classifier returns 'unknown' rather than a false 'ok' (see datapack.js).
function validateDatapack(root, name) {
  const raw = String(name || '');
  if (!raw || path.basename(raw) !== raw || raw.includes('/') || raw.includes('\\')) return { ok: false, error: 'Invalid file name.' };
  let levelName = 'world';
  try { levelName = require('./server-files.js').serverFiles(root).properties['level-name'] || 'world'; } catch {}
  const target = safeTarget(root, path.join(contentFolder('datapack', levelName), raw));
  if (!target || !fs.existsSync(target)) return { ok: false, error: 'Datapack not found.' };
  const isDir = fs.statSync(target).isDirectory();
  const { readPackMeta, parsePackMeta, classifyFormat } = require('./datapack.js');
  const kind = isDir ? 'folder' : 'zip';
  const metaRaw = readPackMeta(target, isDir);
  if (!metaRaw.ok) return { ok: true, result: { name: raw, kind, level: 'unknown', note: metaRaw.error } };
  const meta = parsePackMeta(metaRaw.text);
  if (meta.error) return { ok: true, result: { name: raw, kind, level: 'warn', note: meta.error } };
  let mc = null;
  try { const { detectServerTarget } = require('./server-compat.js'); mc = (detectServerTarget(root, require('./server-files.js').serverFiles(root)) || {}).mc || null; } catch {}
  return { ok: true, result: { name: raw, kind, mc, ...classifyFormat(meta, mc) } };
}

// v12.0.0: extract a .zip datapack into a sibling folder using pure-JS yauzl streaming (extractZipSafe).
// Flattens single top-level wrapper folders so pack.mcmeta + data/ land directly in the target folder.
async function extractDatapack(root, name, opts) {
  const o = opts || {};
  const raw = String(name || '');
  if (!raw || path.basename(raw) !== raw || raw.includes('/') || raw.includes('\\')) return { ok: false, error: 'Invalid file name.' };
  if (!/\.zip$/i.test(raw)) return { ok: false, error: 'Only a .zip datapack can be extracted.' };
  const destName = raw.replace(/\.zip$/i, '');
  if (!destName) return { ok: false, error: 'Invalid datapack name.' };
  let levelName = 'world';
  try { levelName = require('./server-files.js').serverFiles(root).properties['level-name'] || 'world'; } catch {}
  const folder = contentFolder('datapack', levelName);
  const zipAbs = safeTarget(root, path.join(folder, raw));
  if (!zipAbs || !fs.existsSync(zipAbs)) return { ok: false, error: 'Datapack .zip not found.' };
  const destAbs = safeTarget(root, path.join(folder, destName));
  if (!destAbs) return { ok: false, error: 'Unsafe destination path.' };
  if (fs.existsSync(destAbs)) return { ok: false, error: `A folder named ${destName} already exists.` };
  const { extractZipSafe } = require('./jar-reader.js');
  const tmp = path.join(os.tmpdir(), 'ob-dp-' + Date.now());
  try {
    fs.mkdirSync(tmp, { recursive: true });
    const r = await extractZipSafe(zipAbs, tmp);
    if (!r.ok) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} return { ok: false, error: r.error || 'Could not extract the datapack.' }; }
    let srcRoot = tmp;
    const top = fs.readdirSync(tmp);
    if (top.length === 1 && fs.statSync(path.join(tmp, top[0])).isDirectory()) srcRoot = path.join(tmp, top[0]);
    fs.mkdirSync(destAbs, { recursive: true });
    for (const e of fs.readdirSync(srcRoot)) fs.cpSync(path.join(srcRoot, e), path.join(destAbs, e), { recursive: true });
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    if (o.removeZip) { try { fs.rmSync(zipAbs, { force: true }); } catch {} }
    return { ok: true, folder: destName };
  } catch (e) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    return { ok: false, error: e?.message || 'Could not extract the datapack.' };
  }
}

// v12.0.1: enumerate concrete non-tag data files (`data/<ns>/<path>`) inside an active datapack
// (.zip or extracted folder). Skips `data/*/tags/**` because Minecraft automatically merges tags.
function listDatapackDataFiles(absPath, isDir) {
  const files = new Set();
  const namespaces = new Set();
  const record = (norm) => {
    const clean = String(norm || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const idx = clean.toLowerCase().indexOf('data/');
    if (idx < 0) return;
    // Only accept root `data/...` or single-wrapper `<top>/data/...`
    const prefix = clean.slice(0, idx);
    if (prefix && prefix.replace(/\/+$/, '').includes('/')) return;
    const rel = clean.slice(idx);
    const parts = rel.split('/');
    if (parts.length < 3 || !parts[1] || !parts[parts.length - 1]) return;
    const ns = parts[1].toLowerCase();
    namespaces.add(ns);
    // Tags merge additively in Minecraft — never treat tag files as overwrite collisions.
    if (parts[2].toLowerCase() === 'tags') return;
    files.add(rel.toLowerCase());
  };

  if (isDir) {
    const dataDir = path.join(absPath, 'data');
    if (fs.existsSync(dataDir)) {
      const walk = (dir, relBase) => {
        let items;
        try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const it of items) {
          if (it.name.startsWith('.')) continue;
          const nextAbs = path.join(dir, it.name);
          const nextRel = `${relBase}/${it.name}`;
          if (it.isDirectory()) walk(nextAbs, nextRel);
          else if (it.isFile()) record(nextRel);
        }
      };
      walk(dataDir, 'data');
    }
    return { namespaces: [...namespaces], files };
  }

  try {
    const { openJar } = require('./jar-reader.js');
    const jar = openJar(absPath);
    for (const entry of jar.list()) {
      if (!entry || entry.endsWith('/')) continue;
      record(entry);
    }
  } catch {}
  return { namespaces: [...namespaces], files };
}

function listDatapackNamespaces(absPath, isDir) {
  return listDatapackDataFiles(absPath, isDir).namespaces;
}

// v12.0.1: detect true duplicate datapacks by comparing concrete non-tag data file paths.
// Multi-pack add-on suites (e.g. Dungeons & Taverns + DnT Overhauls sharing `nova_structures`
// with disjoint files or <50% shared utility templates) are NOT flagged.
// A collision is only reported when two active packs overlap on >= 50% of the smaller pack's
// concrete non-tag data files (e.g. an old .zip and its extracted overhaul folder both active).
function scanDatapackDuplicates(root) {
  if (!root || !fs.existsSync(root)) return { ok: true, datapacks: [], duplicates: [] };
  let levelName = 'world';
  try { levelName = require('./server-files.js').serverFiles(root).properties['level-name'] || 'world'; } catch {}
  const dpDir = safeTarget(root, contentFolder('datapack', levelName));
  if (!dpDir || !fs.existsSync(dpDir)) return { ok: true, datapacks: [], duplicates: [] };

  let entries = [];
  try { entries = fs.readdirSync(dpDir, { withFileTypes: true }); } catch { return { ok: true, datapacks: [], duplicates: [] }; }

  const datapacks = [];
  for (const e of entries) {
    if (DISABLED_SUFFIX_RE.test(e.name)) continue;
    const isDir = e.isDirectory();
    const isZip = e.isFile() && /\.(zip|jar)$/i.test(e.name);
    if (!isDir && !isZip) continue;
    const abs = path.join(dpDir, e.name);
    const kind = isDir ? 'folder' : 'zip';
    const scanned = listDatapackDataFiles(abs, isDir);
    datapacks.push({
      name: e.name,
      kind,
      namespaces: scanned.namespaces,
      fileCount: scanned.files.size,
      _files: scanned.files,
    });
  }

  const duplicates = [];
  for (let i = 0; i < datapacks.length; i++) {
    for (let j = i + 1; j < datapacks.length; j++) {
      const a = datapacks[i];
      const b = datapacks[j];
      const minSize = Math.min(a._files.size, b._files.size);
      if (minSize === 0) continue;
      const [small, big] = a._files.size <= b._files.size ? [a, b] : [b, a];
      const sharedFiles = [];
      for (const f of small._files) {
        if (big._files.has(f)) sharedFiles.push(f);
      }
      const overlapRatio = sharedFiles.length / minSize;
      if (overlapRatio < 0.5) continue;

      // Identify the primary shared non-minecraft namespace (if any) for human-readable messaging.
      const sharedNs = [...new Set(sharedFiles.map(f => f.split('/')[1]).filter(Boolean))];
      const primaryNs = sharedNs.find(n => n !== 'minecraft') || sharedNs[0] || 'unknown';
      const pair = [{ name: a.name, kind: a.kind }, { name: b.name, kind: b.kind }];
      const hasFolder = pair.some(x => x.kind === 'folder');
      const zipEntry = pair.find(x => x.kind === 'zip');
      const suggestedDisable = (hasFolder && zipEntry) ? zipEntry.name : (zipEntry ? zipEntry.name : null);
      const pct = Math.round(overlapRatio * 100);

      duplicates.push({
        namespace: primaryNs,
        overlapCount: sharedFiles.length,
        overlapPct: pct,
        entries: pair,
        suggestedDisable,
        detail: `Duplicate datapack files (${sharedFiles.length} shared file(s), ${pct}% overlap in "${primaryNs}"): ${a.name} (${a.kind}) vs ${b.name} (${b.kind}).`,
      });
    }
  }

  return {
    ok: true,
    datapacks: datapacks.map(({ _files, ...rest }) => rest),
    duplicates,
  };
}

module.exports = { contentFolder, toggledName, toggleContent, validateDatapack, extractDatapack, listDatapackDataFiles, listDatapackNamespaces, scanDatapackDuplicates };
