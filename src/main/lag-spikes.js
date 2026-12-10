// lag-spikes.js — Auto Lag-Spike Capture & Spark Report URL Detector (v13.0.0 Pillar 5)
// Automatically records lag incidents (TPS < 16 or MSPT > 65ms, 60s cooldown, max 50/instance)
// under <dataDir>/lag-spikes/<instanceId>.jsonl with online players + last 15 console lines,
// and detects https://spark.lucko.me/... links emitted by Spark profiler runs.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./data-dir.js');
const { writeFileAtomic } = require('./fs-utils.js');

const MAX_SPIKES = 50;
const SPIKE_TPS_THRESHOLD = 16;
const SPIKE_MSPT_THRESHOLD = 65;
const SPIKE_COOLDOWN_MS = 60 * 1000;
const SPARK_URL_RE = /https:\/\/spark\.lucko\.me\/[A-Za-z0-9_-]{4,40}/;

const SPARK_COMMANDS = {
  cpu30: 'spark profiler start --timeout 30',
  alloc30: 'spark profiler start --alloc --timeout 30',
  health: 'spark health --memory --network',
  tickmonitor: 'spark tickmonitor --threshold 60',
  stop: 'spark profiler stop',
};

const lastCapturedByInst = new Map(); // instId -> ts
const sparkReportsByInst = new Map(); // instId -> Array<{ url, ts, line }>

function safeInstKey(id) {
  const s = String(id == null ? '' : id).trim();
  if (/^[A-Za-z0-9_-]{1,64}$/.test(s)) return s;
  return 'x' + crypto.createHash('sha1').update(s || 'default').digest('hex').slice(0, 16);
}

function spikesFilePath(instId) {
  const dir = path.join(dataDir(), 'lag-spikes');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return path.join(dir, `${safeInstKey(instId)}.jsonl`);
}

function readSpikes(instId) {
  let raw;
  try { raw = fs.readFileSync(spikesFilePath(instId), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o && Number.isFinite(Number(o.ts))) out.push(o);
    } catch {}
  }
  return out;
}

function writeSpikes(instId, list) {
  const trimmed = list.slice(-MAX_SPIKES);
  writeFileAtomic(
    spikesFilePath(instId),
    trimmed.map(o => JSON.stringify(o)).join('\n') + (trimmed.length ? '\n' : '')
  );
}

/**
 * Pure check deciding whether a metrics sample should trigger a lag-spike capture.
 */
function shouldCaptureSpike(sample, lastTs = 0, now = Date.now()) {
  if (!sample || typeof sample !== 'object') return false;
  const tps = typeof sample.tps === 'number' && Number.isFinite(sample.tps) ? sample.tps : null;
  const mspt = typeof sample.mspt === 'number' && Number.isFinite(sample.mspt) ? sample.mspt : null;
  const isLowTps = tps !== null && tps > 0 && tps < SPIKE_TPS_THRESHOLD;
  const isHighMspt = mspt !== null && mspt > SPIKE_MSPT_THRESHOLD;
  if (!isLowTps && !isHighMspt) return false;
  if (lastTs && (now - lastTs) < SPIKE_COOLDOWN_MS) return false;
  return true;
}

function recordSpike(instId, incident) {
  const list = readSpikes(instId);
  list.push(incident);
  writeSpikes(instId, list);
  return incident;
}

function listSpikes(instId) {
  return readSpikes(instId).slice().reverse();
}

function clearSpikes(instId) {
  lastCapturedByInst.delete(safeInstKey(instId));
  try { fs.rmSync(spikesFilePath(instId), { force: true }); } catch {}
  return { ok: true };
}

/**
 * Evaluate a live metrics sample and capture a full diagnostic snapshot on spike.
 */
function evaluateAndCapture(ctx, sample) {
  if (!ctx || typeof ctx.inst !== 'function') return null;
  const instId = ctx.inst();
  const key = safeInstKey(instId);
  const now = Number(sample?.t) || Date.now();
  const lastTs = lastCapturedByInst.get(key) || 0;
  if (!shouldCaptureSpike(sample, lastTs, now)) return null;

  lastCapturedByInst.set(key, now);
  const players = Array.isArray(ctx.live?.players) ? ctx.live.players.slice(0, 64) : [];
  const rawLogs = Array.isArray(ctx.consoleBuffer) ? ctx.consoleBuffer.slice(-15) : [];
  const logs = rawLogs.map((l) => (typeof l === 'string' ? l : (l && l.text ? String(l.text) : ''))).filter(Boolean);

  const tps = Number.isFinite(sample.tps) ? sample.tps : null;
  const mspt = Number.isFinite(sample.mspt) ? sample.mspt : null;
  const lowTps = tps !== null && tps > 0 && tps < SPIKE_TPS_THRESHOLD;
  const highMspt = mspt !== null && mspt > SPIKE_MSPT_THRESHOLD;
  const reason = (lowTps && highMspt)
    ? `TPS ${tps.toFixed(1)} & MSPT ${mspt.toFixed(1)}ms`
    : lowTps
      ? `Low TPS (${tps.toFixed(1)})`
      : highMspt
        ? `High MSPT (${mspt.toFixed(1)}ms)`
        : 'Lag Spike';

  const incident = recordSpike(instId, {
    id: `spike-${now}`,
    ts: now,
    reason,
    tps: sample.tps ?? null,
    mspt: sample.mspt ?? null,
    cpu: sample.cpu ?? null,
    ram: sample.ram ?? null,
    players: players.map(p => (typeof p === 'string' ? { name: p } : p)),
    playerCount: players.length,
    logs,
  });

  if (typeof ctx.send === 'function') {
    try { ctx.send('server:lag-spike', incident); } catch {}
  }
  return incident;
}

/**
 * Extract a https://spark.lucko.me/... URL from a console output line.
 */
function extractSparkReportUrl(line) {
  const m = SPARK_URL_RE.exec(String(line || ''));
  return m ? m[0] : null;
}

function observeConsoleForSpark(ctx, line) {
  const url = extractSparkReportUrl(line);
  if (!url || !ctx || typeof ctx.inst !== 'function') return null;
  const key = safeInstKey(ctx.inst());
  const list = sparkReportsByInst.get(key) || [];
  if (list.length && list[0].url === url) return null;
  const entry = { url, ts: Date.now() };
  list.unshift(entry);
  if (list.length > 10) list.length = 10;
  sparkReportsByInst.set(key, list);
  if (typeof ctx.send === 'function') {
    try { ctx.send('server:spark-report', entry); } catch {}
  }
  return entry;
}

function listSparkReports(instId) {
  return (sparkReportsByInst.get(safeInstKey(instId)) || []).slice();
}

function getSparkCommand(action) {
  return SPARK_COMMANDS[String(action || '').toLowerCase()] || null;
}

module.exports = {
  MAX_SPIKES,
  SPIKE_TPS_THRESHOLD,
  SPIKE_MSPT_THRESHOLD,
  SPIKE_COOLDOWN_MS,
  SPARK_COMMANDS,
  shouldCaptureSpike,
  recordSpike,
  listSpikes,
  clearSpikes,
  evaluateAndCapture,
  extractSparkReportUrl,
  observeConsoleForSpark,
  listSparkReports,
  getSparkCommand,
};
