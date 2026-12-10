// config-history.js — Per-file rolling 20-snapshot edit history & LCS diff (v13.0.0 Pillar 3)
// Stores snapshots under <dataDir>/config-history/<instanceId>/<sha1(relPath)>.jsonl
// so every edited config (.yml, .toml, .json, etc.) can be diffed and rolled back safely.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./data-dir.js');
const { writeFileAtomic } = require('./fs-utils.js');
const { diffLines } = require('./properties-history.js');

const MAX_CONFIG_SNAPSHOTS = 20;

function safeInstKey(id) {
  const s = String(id == null ? '' : id).trim();
  if (/^[A-Za-z0-9_-]{1,64}$/.test(s)) return s;
  return 'x' + crypto.createHash('sha1').update(s || 'default').digest('hex').slice(0, 16);
}

function fileHashKey(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return crypto.createHash('sha1').update(norm || 'unknown').digest('hex').slice(0, 24);
}

function historyFilePath(instanceId, relPath) {
  const dir = path.join(dataDir(), 'config-history', safeInstKey(instanceId));
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return path.join(dir, `${fileHashKey(relPath)}.jsonl`);
}

function readConfigSnapshots(instanceId, relPath) {
  let raw;
  try { raw = fs.readFileSync(historyFilePath(instanceId, relPath), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o && typeof o.content === 'string' && Number.isFinite(Number(o.t))) {
        out.push({ t: Number(o.t), rel: o.rel || relPath, content: o.content });
      }
    } catch {}
  }
  return out;
}

function writeConfigSnapshots(instanceId, relPath, list) {
  const trimmed = list.slice(-MAX_CONFIG_SNAPSHOTS);
  writeFileAtomic(
    historyFilePath(instanceId, relPath),
    trimmed.map(o => JSON.stringify(o)).join('\n') + (trimmed.length ? '\n' : '')
  );
}

function recordConfigSnapshot(instanceId, relPath, content) {
  const text = String(content ?? '');
  const list = readConfigSnapshots(instanceId, relPath);
  if (list.length && list[list.length - 1].content === text) return { ok: true, skipped: true };
  list.push({ t: Date.now(), rel: String(relPath || '').replace(/\\/g, '/'), content: text });
  writeConfigSnapshots(instanceId, relPath, list);
  return { ok: true };
}

function listConfigSnapshots(instanceId, relPath) {
  return readConfigSnapshots(instanceId, relPath)
    .slice()
    .reverse()
    .map(o => ({ t: o.t, rel: o.rel, size: Buffer.byteLength(o.content, 'utf8') }));
}

function getConfigSnapshot(instanceId, relPath, t) {
  const hit = readConfigSnapshots(instanceId, relPath).find(o => o.t === Number(t));
  return hit ? { ok: true, content: hit.content, t: hit.t } : { ok: false, error: 'Snapshot not found.' };
}

function diffConfigSnapshot(instanceId, relPath, t, currentContent) {
  const snap = getConfigSnapshot(instanceId, relPath, t);
  if (!snap.ok) return snap;
  return { ok: true, t: snap.t, diff: diffLines(snap.content, String(currentContent ?? '')) };
}

module.exports = {
  MAX_CONFIG_SNAPSHOTS,
  recordConfigSnapshot,
  listConfigSnapshots,
  getConfigSnapshot,
  diffConfigSnapshot,
};
