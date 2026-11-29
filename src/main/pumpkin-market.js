// Pumpkin Market (https://market.pumpkinmc.org) API adapter.
// Verified live against market.pumpkinmc.org (/api/plugins, /api/plugins/:id,
// /api/v1/rest/plugins/:id/download) and Pumpkin-MC/ppm.
const { hasFileMagic } = require('./fs-utils.js');
const { json } = require('./http.js');

const PUMPKIN_MARKET_BASE = 'https://market.pumpkinmc.org';

const PUMPKIN_CATEGORIES = [
  'Admin Tools', 'Economy', 'Fun', 'World Management', 'Utilities', 'Chat', 'Other',
];

// Map ObserverLauncher's marketplace quick category chips onto Pumpkin Market's exact categories.
const PUMPKIN_CATEGORY_MAP = {
  admin: 'Admin Tools',
  security: 'Admin Tools',
  economy: 'Economy',
  worldgen: 'World Management',
  qol: 'Utilities',
  perf: 'Utilities',
  optimization: 'Utilities',
  library: 'Utilities',
};

// Check WebAssembly binary magic header ("\x00asm" = 0x00 0x61 0x73 0x6d) without loading the whole file.
function isWasmFile(file) {
  return hasFileMagic(file, [0x00, 0x61, 0x73, 0x6d]);
}

function stripMarkdownPreview(raw) {
  const s = String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > 220 ? s.slice(0, 217) + '…' : s;
}

function pickPumpkinDescription(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const td = obj.translated_descriptions;
  if (td && typeof td === 'object') {
    const raw = td['en-US'] || td.en || Object.values(td).find(v => typeof v === 'string' && v.trim());
    if (raw) return stripMarkdownPreview(raw);
  }
  if (obj.wasm_capabilities && obj.wasm_capabilities.description) {
    return stripMarkdownPreview(obj.wasm_capabilities.description);
  }
  return '';
}

function sanitizeWasmFilename(name, fallbackId) {
  const base = String(name || fallbackId || 'pumpkin_plugin')
    .replace(/\.wasm$/i, '')
    .trim()
    .replace(/[^\w.-]+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 80);
  return `${base || String(fallbackId || 'pumpkin_plugin').replace(/[^\w.-]+/g, '_')}.wasm`;
}

function mapPumpkinItem(x) {
  const id = String(x.public_id || x.id || '');
  const type = String(x.type || 'free').toLowerCase();
  const isFree = type === 'free';
  const cents = Number(x.price_cents) || Math.round((Number(x.price) || 0) * 100);
  const priceLabel = type === 'paid' && cents > 0
    ? `$${(cents / 100).toFixed(2)}`
    : (type === 'adwall' ? 'Adwall' : null);
  return {
    source: 'pumpkin',
    id,
    slug: id,
    title: String(x.name || id || 'Pumpkin Plugin'),
    author: x.dev_name || 'Pumpkin Market',
    description: pickPumpkinDescription(x),
    icon: x.preview_path || x.preview_url || null,
    downloads: Number(x.downloads) || 0,
    version: x.version ? String(x.version) : '',
    apiVersion: x.api_version ? String(x.api_version) : null,
    category: x.category || null,
    kind: 'plugin',
    loaders: ['pumpkin'],
    gameVersions: [],
    blocked: !isFree,
    paid: type === 'paid',
    adwall: type === 'adwall',
    priceLabel,
    projectUrl: `${PUMPKIN_MARKET_BASE}/plugin/${encodeURIComponent(id)}`,
  };
}

function resolvePumpkinCategory(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (PUMPKIN_CATEGORIES.includes(s)) return s;
  return PUMPKIN_CATEGORY_MAP[s.toLowerCase()] || '';
}

async function searchPumpkinMarket(opts, jsonFn = json) {
  const { query = '', category = '', sort = 'downloads', offset = 0, limit = 20 } = opts || {};
  const skip = Math.max(0, Number(offset) || 0);
  const pageSize = Math.min(25, Math.max(1, Number(limit) || 20));
  const sortParam = sort === 'downloads' ? 'downloads' : sort === 'latest' ? 'newest' : '';
  const mappedCat = resolvePumpkinCategory(category);

  const run = async (catVal) => {
    const params = new URLSearchParams({
      paginated: 'true',
      limit: String(pageSize),
      offset: String(skip),
    });
    if (query) params.set('q', String(query).trim());
    if (sortParam) params.set('sort', sortParam);
    if (catVal) params.set('category', catVal);
    const data = await jsonFn(`${PUMPKIN_MARKET_BASE}/api/plugins?${params.toString()}`);
    const rows = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
    const hasMore = Array.isArray(data) ? rows.length >= pageSize : Boolean(data?.has_more);
    return { rows, hasMore };
  };

  let relaxed = null;
  let { rows, hasMore } = await run(mappedCat);
  if (!rows.length && skip === 0 && mappedCat) {
    const retry = await run('');
    if (retry.rows.length) {
      rows = retry.rows;
      hasMore = retry.hasMore;
      relaxed = 'category';
    }
  }
  const items = rows.map(mapPumpkinItem);
  const total = hasMore ? null : skip + items.length;
  return { ok: true, relaxed, total, hasMore, items };
}

function mapPumpkinVersions(detail) {
  const list = Array.isArray(detail?.versions) ? detail.versions : [];
  const fileSize = Number(detail?.file_size) || 0;
  if (list.length) {
    return list.map(v => ({
      id: String(v.version || v.id),
      number: String(v.version || v.id),
      apiVersion: v.api_version ? String(v.api_version) : (detail?.api_version ? String(detail.api_version) : null),
      gameVersions: [],
      loaders: ['pumpkin'],
      versionType: String(v.track || 'stable').toLowerCase(),
      date: v.created_at || null,
      size: fileSize,
      releaseNotes: v.release_notes || '',
      dependencies: [],
    }));
  }
  if (detail?.version) {
    return [{
      id: String(detail.version),
      number: String(detail.version),
      apiVersion: detail.api_version ? String(detail.api_version) : null,
      gameVersions: [],
      loaders: ['pumpkin'],
      versionType: 'stable',
      date: detail.updated_at || detail.created_at || null,
      size: fileSize,
      releaseNotes: '',
      dependencies: [],
    }];
  }
  return [];
}

async function fetchPumpkinDetail(item, jsonFn = json) {
  const id = typeof item === 'string' ? item : String((item && item.id) || '');
  if (!id) return null;
  const d = await jsonFn(`${PUMPKIN_MARKET_BASE}/api/plugins/${encodeURIComponent(id)}`);
  const publicId = String(d.public_id || id);
  const type = String(d.type || 'free').toLowerCase();
  const isFree = type === 'free';
  const versions = mapPumpkinVersions(d);
  const rawBody = (d.translated_descriptions && (d.translated_descriptions['en-US'] || Object.values(d.translated_descriptions)[0])) || '';
  return {
    ok: true,
    title: d.name || (item && item.title) || publicId,
    description: pickPumpkinDescription(d) || (item && item.description) || '',
    body: String(rawBody || '').slice(0, 1500),
    icon: d.preview_path || (item && item.icon) || '',
    author: d.dev_name || (item && item.author) || 'Pumpkin Market',
    apiVersion: d.api_version ? String(d.api_version) : null,
    env: { client: 'unsupported', server: 'required', normalized: 'server-only' },
    loaders: ['pumpkin'],
    versions,
    // Pumpkin Market always downloads the latest signed WASM build from /download.
    versionPickable: false,
    blocked: !isFree,
    paid: type === 'paid',
    adwall: type === 'adwall',
    sourceUrl: d.source_link || null,
    projectUrl: `${PUMPKIN_MARKET_BASE}/plugin/${encodeURIComponent(publicId)}`,
    wasmCapabilities: d.wasm_capabilities || null,
    wasmSecurity: d.wasm_security || null,
  };
}

async function resolvePumpkinDownload(item, jsonFn = json) {
  const id = String((item && item.id) || '');
  if (!id) throw new Error('Pumpkin Market plugin id is required.');
  const d = await jsonFn(`${PUMPKIN_MARKET_BASE}/api/plugins/${encodeURIComponent(id)}`);
  const publicId = String(d.public_id || id);
  const type = String(d.type || 'free').toLowerCase();
  if (type !== 'free') {
    const err = new Error('blocked');
    err.code = 'blocked';
    err.projectUrl = `${PUMPKIN_MARKET_BASE}/plugin/${encodeURIComponent(publicId)}`;
    err.marketType = type;
    throw err;
  }
  const url = `${PUMPKIN_MARKET_BASE}/api/v1/rest/plugins/${encodeURIComponent(publicId)}/download`;
  const filename = sanitizeWasmFilename(d.name || (item && item.title), publicId);
  return {
    url,
    filename,
    source: 'pumpkin',
    size: Number(d.file_size) || 0,
    // NOTE: Pumpkin Market dynamically appends Ed25519 signature custom sections on download,
    // so the served binary differs from the pre-signing `wasm_capabilities.sha256`. Leave hashes
    // null and validate the WebAssembly binary header (`isWasmFile`) after download instead.
    hashes: null,
    projectId: publicId,
    canonicalProjectId: publicId,
    versionId: d.version ? String(d.version) : null,
    gameVersion: d.api_version ? `API ${d.api_version}` : null,
    versionNumber: d.version ? String(d.version) : null,
    gameVersions: [],
    loaders: ['pumpkin'],
    dependencies: [],
    isWasm: true,
    latestBuild: true,
  };
}

module.exports = {
  PUMPKIN_MARKET_BASE,
  PUMPKIN_CATEGORIES,
  isWasmFile,
  sanitizeWasmFilename,
  mapPumpkinItem,
  searchPumpkinMarket,
  fetchPumpkinDetail,
  resolvePumpkinDownload,
};
