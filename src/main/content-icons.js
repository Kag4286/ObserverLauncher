// src/main/content-icons.js — v13.2.0 offline icon extractor for Mods, Plugins, and Datapacks.
// Extracts embedded PNG/JPG/WebP icons from .jar/.zip archives and datapack folders without
// extracting archives or making network calls. Results are magic-byte verified and LRU-cached.
const fs = require('fs');
const path = require('path');
const { listEntries, readEntryBuffer } = require('./jar-read.js');
const { detectImageType } = require('./theme-wallpaper.js');
const { safeTarget } = require('./fs-utils.js');
const { contentFolder } = require('./content-ops.js');
const { serverFiles } = require('./server-files.js');

const MAX_ICON_BYTES = 512 * 1024;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 600;
const iconCache = new Map();

function cacheGet(key) {
  if (!iconCache.has(key)) return undefined;
  const val = iconCache.get(key);
  iconCache.delete(key);
  iconCache.set(key, val);
  return val;
}

function cacheSet(key, val) {
  if (iconCache.has(key)) iconCache.delete(key);
  iconCache.set(key, val);
  if (iconCache.size > MAX_CACHE_ENTRIES) {
    const oldest = iconCache.keys().next().value;
    if (oldest !== undefined) iconCache.delete(oldest);
  }
}

function clearIconCache() {
  iconCache.clear();
}

function bufferToDataUri(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16 || buf.length > MAX_ICON_BYTES) return '';
  const info = detectImageType(buf);
  if (!info) return '';
  return `data:${info.mime};base64,${buf.toString('base64')}`;
}

function normalizeEntryPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
}

function findEntryCI(entries, wantPath, allowSingleNest = false) {
  const want = normalizeEntryPath(wantPath).toLowerCase();
  if (!want) return null;
  const exact = entries.find(e => e.name.toLowerCase() === want);
  if (exact) return exact;
  if (allowSingleNest) {
    return entries.find(e => {
      const n = e.name.toLowerCase();
      return n.endsWith('/' + want) && n.split('/').length === 2;
    }) || null;
  }
  return null;
}

function pickFabricIconPath(iconField) {
  if (!iconField) return '';
  if (typeof iconField === 'string') return normalizeEntryPath(iconField);
  if (typeof iconField === 'object') {
    const sizes = Object.keys(iconField)
      .map(k => ({ k, n: parseInt(k, 10) || 0 }))
      .sort((a, b) => Math.abs(a.n - 64) - Math.abs(b.n - 64));
    for (const s of sizes) {
      if (typeof iconField[s.k] === 'string' && iconField[s.k].trim()) {
        return normalizeEntryPath(iconField[s.k]);
      }
    }
  }
  return '';
}

function extractIconCandidatesFromArchive(buf, entries, kind) {
  const candidates = [];
  if (kind === 'datapack') {
    candidates.push({ path: 'pack.png', nest: true });
    candidates.push({ path: 'icon.png', nest: true });
    return candidates;
  }

  // 1. Fabric (fabric.mod.json)
  const fabricEntry = findEntryCI(entries, 'fabric.mod.json');
  if (fabricEntry) {
    const raw = readEntryBuffer(buf, fabricEntry);
    if (raw) {
      try {
        const json = JSON.parse(raw.toString('utf8'));
        const p = pickFabricIconPath(json && json.icon);
        if (p) candidates.push({ path: p, nest: false });
      } catch {}
    }
  }

  // 2. Quilt (quilt.mod.json)
  const quiltEntry = findEntryCI(entries, 'quilt.mod.json');
  if (quiltEntry) {
    const raw = readEntryBuffer(buf, quiltEntry);
    if (raw) {
      try {
        const json = JSON.parse(raw.toString('utf8'));
        const p = pickFabricIconPath(json && json.quilt_loader && json.quilt_loader.metadata && json.quilt_loader.metadata.icon);
        if (p) candidates.push({ path: p, nest: false });
      } catch {}
    }
  }

  // 3. NeoForge / Forge (META-INF/neoforge.mods.toml or META-INF/mods.toml)
  for (const tomlName of ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']) {
    const tomlEntry = findEntryCI(entries, tomlName);
    if (!tomlEntry) continue;
    const raw = readEntryBuffer(buf, tomlEntry);
    if (!raw) continue;
    const m = raw.toString('utf8').match(/^\s*logoFile\s*=\s*["']([^"'\r\n]+)["']/m);
    if (m && m[1]) candidates.push({ path: m[1], nest: false });
  }

  // 4. Legacy Forge (mcmod.info)
  const mcmodEntry = findEntryCI(entries, 'mcmod.info');
  if (mcmodEntry) {
    const raw = readEntryBuffer(buf, mcmodEntry);
    if (raw) {
      try {
        const parsed = JSON.parse(raw.toString('utf8'));
        const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.modList) ? parsed.modList : []);
        for (const item of list) {
          if (item && typeof item.logoFile === 'string' && item.logoFile.trim()) {
            candidates.push({ path: item.logoFile, nest: false });
            break;
          }
        }
      } catch {}
    }
  }

  // 5. Common root and asset fallbacks (covers plugins & mods without explicit metadata icon)
  candidates.push({ path: 'icon.png', nest: false });
  candidates.push({ path: 'logo.png', nest: false });
  candidates.push({ path: 'pack.png', nest: false });
  const assetIcon = entries.find(e => /^assets\/[^/]+\/(?:icon|logo)\.png$/i.test(e.name));
  if (assetIcon) candidates.push({ path: assetIcon.name, nest: false });

  return candidates;
}

function extractIconFromArchive(filePath, kind) {
  let st;
  try { st = fs.statSync(filePath); } catch { return ''; }
  if (!st.isFile() || st.size <= 0 || st.size > MAX_ARCHIVE_BYTES) return '';
  let buf;
  try { buf = fs.readFileSync(filePath); } catch { return ''; }
  const entries = listEntries(buf);
  if (!entries || !entries.length) return '';

  const candidates = extractIconCandidatesFromArchive(buf, entries, kind);
  const seen = new Set();
  for (const c of candidates) {
    const norm = normalizeEntryPath(c.path).toLowerCase();
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    const entry = findEntryCI(entries, c.path, !!c.nest);
    if (!entry || entry.uncompSize > MAX_ICON_BYTES) continue;
    const raw = readEntryBuffer(buf, entry);
    const uri = bufferToDataUri(raw);
    if (uri) return uri;
  }
  return '';
}

function extractIconFromFolder(dirPath) {
  for (const name of ['pack.png', 'icon.png']) {
    const p = path.join(dirPath, name);
    try {
      if (!fs.existsSync(p)) continue;
      const st = fs.statSync(p);
      if (!st.isFile() || st.size <= 0 || st.size > MAX_ICON_BYTES) continue;
      const uri = bufferToDataUri(fs.readFileSync(p));
      if (uri) return uri;
    } catch {}
  }
  return '';
}

function extractContentIcon(filePath, kind) {
  if (typeof filePath !== 'string' || !filePath) return '';
  let st;
  try { st = fs.statSync(filePath); } catch { return ''; }
  const key = `${filePath}|${st.mtimeMs}|${st.size}|${kind}`;
  const cached = cacheGet(key);
  if (cached !== undefined) return cached;

  let uri = '';
  if (st.isDirectory()) {
    uri = extractIconFromFolder(filePath);
  } else if (st.isFile() && /\.(?:jar|zip)(?:\.(?:disabled|deactivated))?$/i.test(filePath)) {
    uri = extractIconFromArchive(filePath, kind);
  }
  cacheSet(key, uri);
  return uri;
}

function resolveContentBaseDir(serverPath, kind) {
  if (!serverPath) return '';
  let levelName = 'world';
  if (kind === 'datapack') {
    try { levelName = serverFiles(serverPath).properties['level-name'] || 'world'; } catch {}
  }
  const rel = contentFolder(kind, levelName);
  return rel ? path.join(serverPath, rel) : '';
}

function getContentIcons(serverPath, kind, fileNames) {
  const icons = {};
  if (!serverPath || !Array.isArray(fileNames) || !fileNames.length) return icons;
  const baseDir = resolveContentBaseDir(serverPath, kind);
  if (!baseDir || !fs.existsSync(baseDir)) return icons;
  const limited = fileNames.slice(0, 200);
  for (const rawName of limited) {
    const name = path.basename(String(rawName || '').trim());
    if (!name) continue;
    const full = safeTarget(baseDir, name);
    if (!full) continue;
    const uri = extractContentIcon(full, kind);
    if (uri) icons[name] = uri;
  }
  return icons;
}

module.exports = {
  extractContentIcon,
  getContentIcons,
  clearIconCache,
  MAX_ICON_BYTES,
};
