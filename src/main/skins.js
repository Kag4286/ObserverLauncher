// skins.js — resolve and cache Minecraft player skins (v6.0.0 Track B1).
//
// WHY: The Player Inspector needs the 2D skin texture to render the 3D model. A user's
// UUID is usually available from the server's usercache.json (or a .dat file), but the
// actual PNG lives on Mojang's servers. This module resolves the UUID to the skin URL,
// downloads it, and caches it locally so we only fetch once.

const fs = require('fs');
const path = require('path');
const { dataDir } = require('./data-dir.js');
const { writeFileAtomic } = require('./fs-utils.js');
const { loadDefaultPlayerTextures } = require('./client-skins.js');

// Fallback default skin from the same public PrismarineJS mirror the tex:// protocol already uses
// for item and armor icons. Nothing Mojang-owned is bundled in this repository; the PNG is fetched
// to the user's machine at runtime and cached there, exactly like the item icons.
const MIRROR_BASE = 'https://raw.githubusercontent.com/PrismarineJS/minecraft-assets/master/data';
const MIRROR_VERSION = '1.21.4'; // a stable version whose player textures are known present

// PURE: parse the Base64 textures property from a Mojang session profile.
// Returns the raw skin URL, or null.
function parseSkinUrl(profileJson) {
  try {
    const prop = (profileJson.properties || []).find(p => p.name === 'textures');
    if (!prop) return null;
    const decoded = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8'));
    return decoded.textures?.SKIN?.url || null;
  } catch { return null; }
}

// PURE: detect a version-3 UUID (offline-mode, name-derived). These never exist on Mojang.
// The 13th hex digit is the version; a 3 means name-based MD5, which is how an offline server
// derives a UUID from the player name.
function isOfflineUuid(input) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(input || ''));
}

// Resolve a username or UUID to a Mojang profile.
// If given a 32-char hex string (with or without dashes), treat it as a UUID.
// Otherwise, fetch the UUID from the username first.
async function fetchMojangProfile(input) {
  if (isOfflineUuid(input)) {
    throw new Error('Offline-mode UUID (version 3): no Mojang skin.');
  }
  const isUuid = /^[0-9a-f]{32}$/i.test(String(input).replace(/-/g, ''));
  let uuid = input;
  
  if (!isUuid) {
    const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(input)}`);
    if (res.status === 404) throw new Error(`Player "${input}" not found on Mojang.`);
    if (!res.ok) throw new Error(`Mojang API error: ${res.status}`);
    const data = await res.json();
    uuid = data.id;
  }

  const cleanUuid = String(uuid).replace(/-/g, '');
  const profRes = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${cleanUuid}`);
  if (profRes.status === 204 || profRes.status === 404) {
    throw new Error('Player has no Mojang skin (likely an offline-mode server).');
  }
  if (!profRes.ok) throw new Error(`Session server error: ${profRes.status}`);
  const text = await profRes.text();
  if (!text) throw new Error('Player has no Mojang skin (empty response).');
  return JSON.parse(text);
}

// PURE (v8.0.1): verify the 8-byte PNG signature so a captive portal / error HTML page is never
// cached as steve.png.
function isValidPngBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 100 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
}

// SECURITY (v9.0.3): shared SSRF-safe, size-capped, PNG-verified skin image downloader used by
// both skins.js and skinsrestorer.js. Rejects private/loopback/metadata URLs (including redirects
// and DNS rebinding), caps body size at 512 KB, and enforces valid PNG magic bytes.
const MAX_SKIN_BYTES = 512 * 1024;
async function fetchSafePngBuffer(url, opts = {}) {
  const { isSafeDownloadUrl, assertPublicHost } = require('./validate.js');
  const doFetch = opts.fetchFn || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return null;
  let curUrl = String(url || '').trim();
  for (let hop = 0; hop <= 3; hop++) {
    if (!isSafeDownloadUrl(curUrl)) return null;
    if (!opts.fetchFn || typeof opts.lookupFn === 'function') {
      const dnsOk = await assertPublicHost(curUrl, { lookupFn: opts.lookupFn });
      if (!dnsOk.ok) return null;
    }
    const res = await doFetch(curUrl, { redirect: 'manual' });
    if (res && res.status >= 300 && res.status < 400) {
      try { if (res.body && typeof res.body.cancel === 'function') res.body.cancel(); } catch {}
      const loc = res.headers && (typeof res.headers.get === 'function' ? res.headers.get('location') : res.headers.location);
      if (!loc || hop === 3) return null;
      try { curUrl = new URL(loc, curUrl).href; } catch { return null; }
      continue;
    }
    if (!res || !res.ok) return null;
    const cl = res.headers && (typeof res.headers.get === 'function' ? res.headers.get('content-length') : res.headers['content-length']);
    if (cl != null && Number.isFinite(Number(cl)) && Number(cl) > MAX_SKIN_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_SKIN_BYTES || !isValidPngBuffer(buf)) return null;
    return buf;
  }
  return null;
}

// Fetch the default Steve texture from the PrismarineJS mirror, cache it under dataDir, and
// return a data URI. Returns null on any failure (offline, mirror down) so the caller can fall
// through to its last resort.
async function fetchDefaultFromMirror() {
  const cacheDir = path.join(dataDir(), 'textures', 'skins', 'defaults');
  const cacheFile = path.join(cacheDir, 'steve.png');
  if (fs.existsSync(cacheFile)) {
    const buf = fs.readFileSync(cacheFile);
    if (isValidPngBuffer(buf)) return 'data:image/png;base64,' + buf.toString('base64');
  }
  const url = `${MIRROR_BASE}/${MIRROR_VERSION}/entity/player/wide/steve.png`;
  const r = await fetch(url);
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (!isValidPngBuffer(buf)) return null;
  fs.mkdirSync(cacheDir, { recursive: true });
  writeFileAtomic(cacheFile, buf);
  return 'data:image/png;base64,' + buf.toString('base64');
}

// Main entry: get the local path to a player's skin PNG.
// Returns { ok: true, file: '/path/to/skin.png', uuid, model: 'classic'|'slim' } or { ok: false, error }.
async function getSkin(input) {
  try {
    const profile = await fetchMojangProfile(input);
    const uuid = String(profile.id || '').replace(/-/g, '').toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(uuid)) throw new Error('Invalid player UUID returned by Mojang.');
    const skinUrl = parseSkinUrl(profile);
    if (!skinUrl) throw new Error('This player has no custom skin (using default).');

    const cacheDir = path.join(dataDir(), 'textures', 'skins');
    const cacheFile = path.join(cacheDir, `${uuid}.png`);
    
    // We also need to know if the model is slim (Alex) or classic (Steve) + optional Cape URL.
    let model = 'classic';
    let capeUrl = null;
    try {
      const prop = profile.properties.find(p => p.name === 'textures');
      const decoded = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8'));
      if (decoded.textures?.SKIN?.metadata?.model === 'slim') model = 'slim';
      if (decoded.textures?.CAPE?.url) capeUrl = String(decoded.textures.CAPE.url);
    } catch {}

    let buf;
    if (fs.existsSync(cacheFile)) {
      buf = fs.readFileSync(cacheFile);
      if (!isValidPngBuffer(buf)) buf = null;
    }
    if (!buf) {
      // Download and cache (SSRF-guarded, size-capped, PNG-verified)
      fs.mkdirSync(cacheDir, { recursive: true });
      buf = await fetchSafePngBuffer(skinUrl);
      if (!buf) throw new Error('Skin download failed or returned invalid image data.');
      writeFileAtomic(cacheFile, buf);
    }

    let capeDataUri = null;
    if (capeUrl) {
      try {
        const capeFile = path.join(cacheDir, `${uuid}-cape.png`);
        let cbuf = fs.existsSync(capeFile) ? fs.readFileSync(capeFile) : null;
        if (cbuf && !isValidPngBuffer(cbuf)) cbuf = null;
        if (!cbuf) {
          cbuf = await fetchSafePngBuffer(capeUrl);
          if (cbuf) writeFileAtomic(capeFile, cbuf);
        }
        if (cbuf) capeDataUri = `data:image/png;base64,${cbuf.toString('base64')}`;
      } catch {}
    }

    // Renderer cần dataUri để nạp thẳng vào WebGL Texture mà không bị CSP file:// chặn.
    const dataUri = `data:image/png;base64,${buf.toString('base64')}`;
    return { ok: true, file: cacheFile, dataUri, capeDataUri, uuid, model, source: 'mojang' };
  } catch (e) {
    // Legal-safe fallback: read Steve/Alex from the user's OWN client jar (never bundled). Offline
    // UUIDs and transient fetch failures both land here, so the renderer can still show a real
    // Minecraft face instead of a flat placeholder. When no client is installed, the original
    // error is returned and the renderer falls back to its initials avatar.
    try {
      const defaults = loadDefaultPlayerTextures();
      if (defaults && (defaults.wide || defaults.slim)) {
        const useSlim = !defaults.wide && defaults.slim;
        return {
          ok: true,
          dataUri: useSlim ? defaults.slim : defaults.wide,
          model: useSlim ? 'slim' : 'classic',
          fallback: true,
          error: e.message,
        };
      }
    } catch { /* fall through to the mirror */ }
    // Second fallback: fetch the default Steve texture from the public PrismarineJS mirror and
    // cache it on disk. Still no Mojang asset is redistributed by this project.
    try {
      const mirror = await fetchDefaultFromMirror();
      if (mirror) return { ok: true, dataUri: mirror, model: 'classic', fallback: true, error: e.message };
    } catch { /* fall through to the original error */ }
    return { ok: false, error: e.message };
  }
}

module.exports = { parseSkinUrl, getSkin, isOfflineUuid, isValidPngBuffer, fetchSafePngBuffer, MAX_SKIN_BYTES };
