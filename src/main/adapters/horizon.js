// src/main/adapters/horizon.js — Adapter for Horizon Dedicated Server (Rust Native, LGPL-3.0-or-later)
// Verified live against github.com/horizon-rust/horizon & dl.playhorizon.dev/dist/releases.json (2026-12-21).
const { getDefaultHorizonToml } = require('../horizon-config.js');
const { json } = require('../http.js');
const {
  fetchGitHubReleases, fetchGitHubReleaseByTag, getCachedGitHubReleases,
  resolveChecksumFromRelease, compareSemverDesc,
} = require('./github-releases.js');

const HORIZON_REPO = 'horizon-rust/horizon';
const HORIZON_RELEASES_INDEX_URL = 'https://dl.playhorizon.dev/dist/releases.json';
const HORIZON_CDN_BASE = 'https://dl.playhorizon.dev';
const HORIZON_VERSION = '26.3';

// SECURITY (docs/security.md): only trust official Horizon / GitHub / Mojang hosts.
// Explicitly refuses impersonator/malware domains such as horizonlauncher.net.
const OFFICIAL_HORIZON_HOSTS = new Set([
  'dl.playhorizon.dev',
  'playhorizon.dev',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'raw.githubusercontent.com',
  'piston-meta.mojang.com',
  'piston-data.mojang.com',
  'libraries.minecraft.net',
]);

function isOfficialHorizonUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return OFFICIAL_HORIZON_HOSTS.has(h);
  } catch {
    return false;
  }
}

function getHorizonPlatform(override = {}) {
  const platform = override.platform || process.platform;
  const arch = override.arch || process.arch;

  if (platform === 'win32') {
    const isArm = arch === 'arm64';
    return {
      os: 'windows',
      arch: isArm ? 'arm64' : 'x86_64',
      supported: true,
      binaryName: 'horizon-server.exe',
      assetName: isArm ? 'horizon-windows-arm64.zip' : 'horizon-windows-x64.zip',
      fallbackAssets: isArm ? ['horizon-windows-x64.zip'] : [],
    };
  }
  if (platform === 'darwin') {
    const isArm = arch === 'arm64';
    return {
      os: 'macos',
      arch: isArm ? 'arm64' : 'x86_64',
      supported: true,
      binaryName: 'horizon-server',
      assetName: isArm ? 'horizon-macos-arm64.zip' : 'horizon-macos-x64.zip',
      fallbackAssets: isArm ? ['horizon-macos-x64.zip'] : ['horizon-macos-arm64.zip'],
    };
  }
  if (arch === 'arm64') {
    return {
      os: 'linux',
      arch: 'arm64',
      supported: false,
      unsupportedReason: 'Horizon does not publish prebuilt Linux ARM64 release archives yet (build from source at github.com/horizon-rust/horizon).',
      binaryName: 'horizon-server',
      assetName: null,
      fallbackAssets: [],
    };
  }
  return {
    os: 'linux',
    arch: 'x86_64',
    supported: true,
    binaryName: 'horizon-server',
    assetName: 'horizon-server-linux-x86_64.tar.gz',
    fallbackAssets: ['horizon-linux-x86_64.tar.gz', 'horizon-linux-musl-x86_64.tar.gz'],
  };
}

/**
 * Horizon shares its GitHub releases feed between desktop app (`launcher@*`), SDK (`sdk-*`),
 * and game/server builds (`nightly`, `nightly-*`, historical `v0.2.*`).
 * Accept only releases containing Horizon server/game archives (never `horizon-launcher-*`).
 */
function isHorizonServerRelease(rel) {
  const tag = String(rel?.tag_name || '').trim();
  if (!tag || tag.startsWith('launcher@') || tag.startsWith('sdk-')) return false;
  const assets = Array.isArray(rel?.assets) ? rel.assets : [];
  return assets.some(a => /^horizon-(?:server-)?(?:windows|linux|macos)-/i.test(String(a?.name || '')));
}

function pickPlatformAsset(rel, plat) {
  if (!plat || !plat.supported || !plat.assetName) return null;
  const assets = Array.isArray(rel?.assets) ? rel.assets : [];
  const exact = assets.find(a => String(a?.name || '').toLowerCase() === plat.assetName.toLowerCase());
  if (exact) return exact;
  for (const fb of (plat.fallbackAssets || [])) {
    const m = assets.find(a => String(a?.name || '').toLowerCase() === fb.toLowerCase());
    if (m) return m;
  }
  return assets.find(a => {
    const n = String(a?.name || '').toLowerCase();
    return (n.startsWith(`horizon-${plat.os}-`) || n.startsWith(`horizon-server-${plat.os}-`)) && !n.includes('launcher');
  }) || null;
}

// Parse Horizon's signed format-2 releases index (dl.playhorizon.dev/dist/releases.json).
// Accepts either direct payload or Ed25519 envelope `{ payload: ... }` / `{ releases: [...] }`.
function parseSignedReleasesIndex(raw) {
  let doc = raw;
  if (doc && typeof doc.payload === 'string') {
    try { doc = JSON.parse(doc.payload); } catch { return []; }
  } else if (doc && doc.payload && typeof doc.payload === 'object') {
    doc = doc.payload;
  }
  const list = Array.isArray(doc?.releases) ? doc.releases : (Array.isArray(doc) ? doc : []);
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const tag = String(item.tag || item.version || item.tag_name || '').trim();
    if (!tag || tag.startsWith('launcher@') || tag.startsWith('sdk-')) continue;
    const filesObj = item.files || item.assets;
    const assets = [];
    if (Array.isArray(filesObj)) {
      for (const f of filesObj) {
        const name = String(f?.name || f?.file || '').trim();
        if (!name) continue;
        const url = f.url || `${HORIZON_CDN_BASE}/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
        if (!isOfficialHorizonUrl(url)) continue;
        assets.push({ name, browser_download_url: url, sha256: f.sha256 || null });
      }
    } else if (filesObj && typeof filesObj === 'object') {
      for (const [k, v] of Object.entries(filesObj)) {
        const name = String((v && v.name) || (v && v.file) || k).trim();
        if (!name || !/\.(zip|tar\.gz)$/i.test(name)) continue;
        const url = (v && v.url) || `${HORIZON_CDN_BASE}/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
        if (!isOfficialHorizonUrl(url)) continue;
        assets.push({ name, browser_download_url: url, sha256: (v && v.sha256) || null });
      }
    }
    if (assets.some(a => /^horizon-(?:server-)?(?:windows|linux|macos)-/i.test(a.name))) {
      out.push({ tag_name: tag, prerelease: /^nightly/i.test(tag), assets, fromIndex: true });
    }
  }
  return out;
}

let _indexCache = { at: 0, releases: [] };
async function fetchSignedReleasesIndex(opts = {}) {
  const ttl = Number(opts.ttlMs) > 0 ? Number(opts.ttlMs) : 5 * 60 * 1000;
  if (!opts.force && _indexCache.releases.length && Date.now() - _indexCache.at < ttl) {
    return _indexCache.releases;
  }
  try {
    const fetcher = typeof opts.jsonFn === 'function' ? opts.jsonFn : json;
    const data = await fetcher(HORIZON_RELEASES_INDEX_URL);
    const parsed = parseSignedReleasesIndex(data);
    if (parsed.length) _indexCache = { at: Date.now(), releases: parsed };
    return parsed;
  } catch {
    return _indexCache.releases || [];
  }
}

function extractVersionsFromReleases(releases) {
  const serverRels = (releases || []).filter(isHorizonServerRelease);
  const nightlies = [];
  const legacyStable = [];
  let hasRollingNightly = false;

  for (const rel of serverRels) {
    const tag = String(rel.tag_name || '').trim();
    if (!tag) continue;
    if (tag === 'nightly') {
      hasRollingNightly = true;
    } else if (/^nightly-/i.test(tag)) {
      if (!nightlies.includes(tag)) nightlies.push(tag);
    } else if (!rel.prerelease && !legacyStable.includes(tag)) {
      legacyStable.push(tag);
    }
  }

  // Immutable nightly-YYYY-MM-DD-sha tags sort newest first lexically.
  nightlies.sort((a, b) => b.localeCompare(a));
  legacyStable.sort(compareSemverDesc);

  const out = [];
  if (hasRollingNightly || nightlies.length > 0) out.push('nightly');
  for (const n of nightlies) out.push(n);
  for (const s of legacyStable) out.push(s);
  return out;
}

function listVersions() {
  const combined = [...(_indexCache.releases || []), ...(getCachedGitHubReleases(HORIZON_REPO, 100) || [])];
  if (combined.length > 0) {
    const versions = extractVersionsFromReleases(combined);
    if (versions.length > 0) return versions;
  }
  return ['nightly', 'v0.2.97'];
}

async function fetchVersions(opts = {}) {
  const [idxRels, ghRels] = await Promise.all([
    fetchSignedReleasesIndex(opts).catch(() => []),
    fetchGitHubReleases(HORIZON_REPO, { perPage: 100 }).catch(() => []),
  ]);
  const merged = [...(Array.isArray(idxRels) ? idxRels : []), ...(Array.isArray(ghRels) ? ghRels : [])];
  if (merged.length > 0) {
    const versions = extractVersionsFromReleases(merged);
    if (versions.length > 0) return versions;
  }
  return listVersions();
}

async function findServerRelease(target, releases, plat) {
  const serverRels = (releases || []).filter(isHorizonServerRelease);
  const isLatestOrBlank = !target || target === 'latest' || target === HORIZON_VERSION || target === 'nightly';

  if (serverRels.length > 0) {
    if (isLatestOrBlank) {
      // Upstream switched game/server builds to Nightly-only after v0.2.97 (2026-10-28).
      // Prefer the newest immutable nightly-<date>-<sha> or rolling `nightly` with a matching platform asset.
      const nightlies = serverRels.filter(r => r.tag_name === 'nightly' || /^nightly-/i.test(r.tag_name || ''));
      const exactNightly = nightlies.find(r =>
        (r.assets || []).some(a => String(a?.name || '').toLowerCase() === String(plat.assetName || '').toLowerCase())
      );
      if (exactNightly) return exactNightly;
      const anyNightly = nightlies.find(r => pickPlatformAsset(r, plat)) || nightlies[0];
      if (anyNightly) return anyNightly;

      const stableList = serverRels.filter(r => !r.prerelease);
      stableList.sort((a, b) => compareSemverDesc(a.tag_name, b.tag_name));
      return stableList.find(r => pickPlatformAsset(r, plat)) || stableList[0] || serverRels[0];
    }

    const match = serverRels.find(r => {
      const tag = String(r.tag_name || '');
      return tag === target || tag.replace(/^v/i, '') === target.replace(/^v/i, '');
    });
    if (match) return match;
  }

  const tagFallback = (!isLatestOrBlank && target) ? target : 'nightly';
  const direct = await fetchGitHubReleaseByTag(HORIZON_REPO, tagFallback);
  return (direct && isHorizonServerRelease(direct)) ? direct : null;
}

async function resolve(version, opts = {}) {
  const plat = getHorizonPlatform(opts.platformOverride);
  if (!plat.supported) {
    throw new Error(plat.unsupportedReason || `Unsupported platform for Horizon (${plat.os}/${plat.arch}).`);
  }
  const raw = String(version || '').trim();
  const [idxRels, ghRels] = await Promise.all([
    fetchSignedReleasesIndex(opts).catch(() => []),
    fetchGitHubReleases(HORIZON_REPO, { perPage: 100 }).catch(() => []),
  ]);
  const combined = [...(Array.isArray(idxRels) ? idxRels : []), ...(Array.isArray(ghRels) ? ghRels : [])];
  const rel = await findServerRelease(raw, combined, plat);

  const match = rel ? pickPlatformAsset(rel, plat) : null;
  const resolvedTag = rel?.tag_name || (raw && raw !== 'latest' && raw !== HORIZON_VERSION ? raw : 'nightly');
  const assetName = match?.name || plat.assetName;
  const encodedAsset = encodeURIComponent(assetName);
  const encodedTag = encodeURIComponent(resolvedTag);
  // Keep immutable nightly-<date>-<sha> tags pinned; never fall back silently to rolling `nightly`.
  const ghFallbackUrl = `https://github.com/${HORIZON_REPO}/releases/download/${encodedTag}/${encodedAsset}`;
  const cdnUrl = `${HORIZON_CDN_BASE}/${encodedTag}/${encodedAsset}`;
  const primaryUrl = (match?.browser_download_url && isOfficialHorizonUrl(match.browser_download_url))
    ? match.browser_download_url
    : (rel?.fromIndex ? cdnUrl : ghFallbackUrl);
  const urls = [...new Set([primaryUrl, cdnUrl, ghFallbackUrl].filter(isOfficialHorizonUrl))];

  let sha256 = match?.sha256 ? String(match.sha256).toLowerCase() : null;
  if (!sha256 && rel && !rel.fromIndex) {
    sha256 = await resolveChecksumFromRelease(rel, assetName, ['SHA256SUMS']);
  }
  if (!sha256 && rel && rel.fromIndex) {
    const ghRel = await fetchGitHubReleaseByTag(HORIZON_REPO, resolvedTag).catch(() => null);
    if (ghRel) sha256 = await resolveChecksumFromRelease(ghRel, assetName, ['SHA256SUMS']);
  }

  return {
    url: urls[0],
    urls,
    name: plat.binaryName,
    archiveName: assetName,
    version: resolvedTag,
    platform: plat,
    sha256,
    upstreamAvailable: !!rel,
  };
}

module.exports = {
  resolve,
  listVersions,
  fetchVersions,
  getHorizonPlatform,
  isHorizonServerRelease,
  isOfficialHorizonUrl,
  parseSignedReleasesIndex,
  extractVersionsFromReleases,
  HORIZON_REPO,
  HORIZON_VERSION,
  HORIZON_RELEASES_INDEX_URL,
  OFFICIAL_HORIZON_HOSTS,
  getDefaultHorizonToml,
};
