// skinsrestorer.js — Multi-mod & plugin player skin resolver (v12.0.1)
//
// Resolves player skins (and capes!) from server-side skin mods & plugins on disk in priority order:
//   1. FabricTailor NBT (`fabrictailor:skin_data` / `skin_data` inside playerdata/<uuid>.dat)
//   2. SkinsRestorer (BOTH Plugin `plugins/SkinsRestorer/` AND Mod `config/skinsrestorer/`,
//      supporting `.playerskin`, `.urlskin`, and `.customskin` v15 storage formats)
//   3. Suiranoil SkinRestorer mod (`world/skinrestorer/`, `config/skinrestorer/` JSON storage)
//
// Downloads the Mojang/MineSkin texture PNG through the SSRF-guarded, PNG-verified cache helper
// in skins.js — no Mojang assets are bundled in this launcher.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const nbt = require('prismarine-nbt');
const { dataDir } = require('./data-dir.js');
const { writeFileAtomic, safeTarget } = require('./fs-utils.js');
const { isValidPngBuffer, fetchSafePngBuffer } = require('./skins.js');
const { serverFiles, findPlayerDataFile } = require('./server-files.js');

// Decode a Mojang base64 `value` textures property into { url, capeUrl, model }.
function decodeTexturesPropertyValue(base64Value) {
  if (!base64Value || typeof base64Value !== 'string') return null;
  try {
    const decoded = JSON.parse(Buffer.from(base64Value, 'base64').toString('utf8'));
    const skin = decoded && decoded.textures && decoded.textures.SKIN;
    if (!skin || !skin.url) return null;
    const cape = decoded && decoded.textures && decoded.textures.CAPE;
    const model = skin.metadata && String(skin.metadata.model || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
    return {
      url: String(skin.url),
      capeUrl: (cape && cape.url) ? String(cape.url) : null,
      model,
    };
  } catch {
    return null;
  }
}

// Find SkinsRestorer data directory — supports BOTH Plugin (Paper/Spigot/Velocity) and Mod (Fabric/NeoForge/Forge).
function srDirOf(serverRoot) {
  if (!serverRoot) return null;
  const candidates = [
    path.join(serverRoot, 'plugins', 'SkinsRestorer'),
    path.join(serverRoot, 'config', 'skinsrestorer'),
    path.join(serverRoot, 'config', 'SkinsRestorer'),
  ];
  for (const dir of candidates) {
    try { if (fs.statSync(dir).isDirectory()) return dir; } catch {}
  }
  return null;
}

// Parse a SkinsRestorer `<uuid>.player` record into { identifier, type, skinVariant }.
function readSrPlayerRecord(srDir, playerUuid) {
  if (!srDir || !playerUuid) return null;
  const clean = String(playerUuid).replace(/-/g, '').toLowerCase();
  let files;
  try { files = fs.readdirSync(path.join(srDir, 'players')); } catch { return null; }
  const match = files.find(f => {
    if (!/\.player$/i.test(f)) return false;
    const base = f.replace(/\.player$/i, '');
    return base.toLowerCase() === String(playerUuid).toLowerCase() || base.replace(/-/g, '').toLowerCase() === clean;
  });
  if (!match) return null;
  let j;
  try { j = JSON.parse(fs.readFileSync(path.join(srDir, 'players', match), 'utf8')); } catch { return null; }
  const si = j && j.skinIdentifier;
  if (!si || !si.identifier) return null;
  return {
    identifier: String(si.identifier),
    type: String(si.type || 'PLAYER').toUpperCase(),
    skinVariant: si.skinVariant ? String(si.skinVariant).toUpperCase() : null,
  };
}

// Backward-compatible helper: returns just the identifier string.
function skinUuidFor(srDir, playerUuid) {
  const rec = readSrPlayerRecord(srDir, playerUuid);
  return rec ? rec.identifier : null;
}

function readJsonValueSkinFile(filePath, skinId, fallbackVariant) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  let j;
  try { j = JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
  if (!j || typeof j.value !== 'string') return null;
  const parsed = decodeTexturesPropertyValue(j.value);
  if (!parsed) return null;
  if (fallbackVariant === 'SLIM') parsed.model = 'slim';
  return { ...parsed, skinUuid: skinId };
}

// Decode a SkinsRestorer `.playerskin`, `.urlskin`, or `.customskin` file into { url, capeUrl, model, skinUuid }.
function readSkinFile(srDir, skinIdOrRec) {
  if (!srDir || !skinIdOrRec) return null;
  const rec = typeof skinIdOrRec === 'object'
    ? skinIdOrRec
    : { identifier: String(skinIdOrRec), type: 'PLAYER', skinVariant: null };
  const rawId = String(rec.identifier || '').trim();
  if (!rawId) return null;
  const skinsDir = path.join(srDir, 'skins');
  if (!fs.existsSync(skinsDir)) return null;

  // 1. URL skins: stored as `<sha256(url)>_<VARIANT>.urlskin` (or scanned by matching `.url` field).
  if (rec.type === 'URL' || /^[a-z0-9+.-]+:\/\//i.test(rawId)) {
    const hash = crypto.createHash('sha256').update(rawId).digest('hex');
    const variants = rec.skinVariant ? [rec.skinVariant, 'SLIM', 'CLASSIC'] : ['CLASSIC', 'SLIM'];
    for (const v of [...new Set(variants)]) {
      const p = safeTarget(skinsDir, `${hash}_${v}.urlskin`);
      const hit = p && path.dirname(p) === path.resolve(skinsDir) ? readJsonValueSkinFile(p, hash, v) : null;
      if (hit) return hit;
    }
    // Fallback: match by `j.url === rawId` across `.urlskin` files (covers custom/v2 URL hashing differences)
    try {
      for (const f of fs.readdirSync(skinsDir)) {
        if (!/\.urlskin$/i.test(f)) continue;
        const p = path.join(skinsDir, f);
        try {
          const j = JSON.parse(fs.readFileSync(p, 'utf8'));
          if (j && j.url === rawId && typeof j.value === 'string') {
            const parsed = decodeTexturesPropertyValue(j.value);
            if (parsed) {
              if (rec.skinVariant === 'SLIM' || /_SLIM\.urlskin$/i.test(f)) parsed.model = 'slim';
              return { ...parsed, skinUuid: path.basename(f, '.urlskin') };
            }
          }
        } catch {}
      }
    } catch {}
    return null;
  }

  // 2. PLAYER / CUSTOM skins: plain basename only (prevents path traversal).
  if (rawId === '.' || rawId === '..' || rawId.includes('/') || rawId.includes('\\') || path.basename(rawId) !== rawId) {
    return null;
  }
  const exts = rec.type === 'CUSTOM' ? ['.customskin', '.playerskin'] : ['.playerskin', '.customskin'];
  for (const ext of exts) {
    const skinPath = safeTarget(skinsDir, `${rawId}${ext}`);
    if (!skinPath || path.dirname(skinPath) !== path.resolve(skinsDir)) continue;
    const hit = readJsonValueSkinFile(skinPath, rawId, rec.skinVariant);
    if (hit) return hit;
  }
  return null;
}

// Download and cache a texture PNG under dataDir/textures/skins/sr/<key>.png.
async function downloadAndCache(url, cacheKey, opts) {
  if (!url) return null;
  const safeKey = String(cacheKey || '').replace(/[^a-zA-Z0-9-]/g, '') || 'unknown';
  const urlHash = crypto.createHash('sha1').update(String(url)).digest('hex').slice(0, 12);
  const dir = path.join(dataDir(), 'textures', 'skins', 'sr');
  const file = path.join(dir, `${safeKey}-${urlHash}.png`);
  if (fs.existsSync(file)) {
    const buf = fs.readFileSync(file);
    if (isValidPngBuffer(buf)) return 'data:image/png;base64,' + buf.toString('base64');
  }
  const buf = await fetchSafePngBuffer(url, opts || {});
  if (!buf) return null;
  try { fs.mkdirSync(dir, { recursive: true }); writeFileAtomic(file, buf); } catch {}
  return 'data:image/png;base64,' + buf.toString('base64');
}

async function resolveTexturesValue(base64Val, cacheKey, source, opts) {
  const info = decodeTexturesPropertyValue(base64Val);
  if (!info) return null;
  const dataUri = await downloadAndCache(info.url, cacheKey, opts);
  if (!dataUri) return null;
  const capeDataUri = info.capeUrl ? await downloadAndCache(info.capeUrl, `${cacheKey}-cape`, opts) : null;
  return { ok: true, dataUri, capeDataUri, model: info.model, source };
}

// 1. FabricTailor NBT reader: inspects playerdata `<uuid>.dat` for `fabrictailor:skin_data` (or legacy `skin_data`).
async function getSkinFromFabricTailor(serverRoot, playerUuid, playerName, opts) {
  if (!serverRoot) return { ok: false, error: 'No server root.' };
  try {
    const sf = serverFiles(serverRoot);
    const datPath = findPlayerDataFile(serverRoot, sf.properties, playerUuid, playerName);
    if (!datPath || !fs.existsSync(datPath)) return { ok: false, error: 'Player .dat not found.' };
    const buf = fs.readFileSync(datPath);
    const parsed = await nbt.parse(buf);
    const simple = nbt.simplify(parsed.parsed) || {};
    const ftTag = simple['fabrictailor:skin_data'] || simple['skin_data'] || simple['FabricTailor'] || null;
    const base64Val = ftTag && (typeof ftTag === 'string' ? ftTag : ftTag.value);
    if (!base64Val) return { ok: false, error: 'No FabricTailor skin data in player .dat.' };
    const resolved = await resolveTexturesValue(base64Val, playerUuid || playerName, 'fabrictailor', opts);
    return resolved || { ok: false, error: 'Could not resolve FabricTailor skin texture.' };
  } catch (e) {
    return { ok: false, error: e?.message || 'Could not read FabricTailor NBT.' };
  }
}

// 2. SkinsRestorer (Plugin + Mod) resolver.
async function getSkinFromSkinsRestorer(serverRoot, playerUuid, opts) {
  const srDir = srDirOf(serverRoot);
  if (!srDir) return { ok: false, error: 'SkinsRestorer is not installed on this server.' };
  const rec = readSrPlayerRecord(srDir, playerUuid);
  if (!rec) return { ok: false, error: 'This player has no SkinsRestorer skin.' };
  const info = readSkinFile(srDir, rec);
  if (!info) return { ok: false, error: 'The SkinsRestorer skin file is missing or malformed.' };
  const dataUri = await downloadAndCache(info.url, playerUuid, opts);
  if (!dataUri) return { ok: false, error: 'Could not download the SkinsRestorer texture.' };
  const capeDataUri = info.capeUrl ? await downloadAndCache(info.capeUrl, `${playerUuid}-cape`, opts) : null;
  return { ok: true, dataUri, capeDataUri, model: info.model, source: 'skinsrestorer' };
}

// 3. Suiranoil SkinRestorer mod (`world/skinrestorer/` or `config/skinrestorer/` JSON storage).
async function getSkinFromSuiranoil(serverRoot, playerUuid, opts) {
  if (!serverRoot || !playerUuid) return { ok: false, error: 'No server root or UUID.' };
  const cleanUuid = String(playerUuid).toLowerCase();
  const nodash = cleanUuid.replace(/-/g, '');
  let levelName = 'world';
  try { levelName = serverFiles(serverRoot).properties['level-name'] || 'world'; } catch {}
  const dirs = [
    path.join(serverRoot, levelName, 'skinrestorer'),
    path.join(serverRoot, 'world', 'skinrestorer'),
    path.join(serverRoot, 'config', 'skinrestorer'),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const candidates = [
      { file: path.join(dir, `${cleanUuid}.json`), pick: j => j },
      { file: path.join(dir, `${nodash}.json`), pick: j => j },
      { file: path.join(dir, 'skin_storage.json'), pick: j => j && (j[cleanUuid] || j[nodash]) },
      { file: path.join(dir, 'skins.json'), pick: j => j && (j[cleanUuid] || j[nodash]) },
    ];
    for (const c of candidates) {
      if (!fs.existsSync(c.file)) continue;
      try {
        const rec = c.pick(JSON.parse(fs.readFileSync(c.file, 'utf8')));
        const val = rec?.skin?.value || rec?.value || rec?.property?.value || null;
        const resolved = await resolveTexturesValue(val, playerUuid, 'skinrestorer', opts);
        if (resolved) return resolved;
      } catch {}
    }
  }
  return { ok: false, error: 'No Suiranoil SkinRestorer record found.' };
}

/**
 * Unified server-side skin mod resolver in priority order:
 *   1. FabricTailor NBT (`fabrictailor:skin_data`)
 *   2. SkinsRestorer (Mod `config/skinsrestorer` + Plugin `plugins/SkinsRestorer`, `.playerskin` / `.urlskin` / `.customskin`)
 *   3. Suiranoil SkinRestorer (`world/skinrestorer` / `config/skinrestorer`)
 */
async function resolveServerModSkin(serverRoot, playerUuid, playerName, opts) {
  const ft = await getSkinFromFabricTailor(serverRoot, playerUuid, playerName, opts);
  if (ft && ft.ok) return ft;
  const sr = await getSkinFromSkinsRestorer(serverRoot, playerUuid, opts);
  if (sr && sr.ok) return sr;
  const sui = await getSkinFromSuiranoil(serverRoot, playerUuid, opts);
  if (sui && sui.ok) return sui;
  return { ok: false, error: 'No server-side skin mod data found.' };
}

module.exports = {
  srDirOf,
  readSrPlayerRecord,
  skinUuidFor,
  readSkinFile,
  decodeTexturesPropertyValue,
  downloadAndCache,
  getSkinFromFabricTailor,
  getSkinFromSkinsRestorer,
  getSkinFromSuiranoil,
  resolveServerModSkin,
};
