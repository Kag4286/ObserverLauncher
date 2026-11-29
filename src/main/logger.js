// Structured, rotating JSONL diagnostic logger with automatic secret scrubbing.
// Fail-safe by design: disk errors are silently ignored so logging never crashes the app.
// Uses appendFileSync (never writeFileSync) so arch-hardening atomic-write guards stay clean.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./data-dir.js');

const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2 MB per file, keeps .log + .log.1 + .log.2
const MAX_ROTATIONS = 2;

function scrubSecrets(input) {
  let s = String(input == null ? '' : input);
  if (!s) return s;
  // Authorization Bearer tokens
  s = s.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1[REDACTED]');
  // Discord & Slack webhook URLs
  s = s.replace(/https?:\/\/(?:[\w.-]+\.)?(?:discord(?:app)?\.com)\/api\/webhooks\/\d+\/[^\s"'<>]+/gi, '[REDACTED_WEBHOOK]');
  s = s.replace(/https?:\/\/hooks\.slack\.com\/services\/[^\s"'<>]+/gi, '[REDACTED_WEBHOOK]');
  // Encrypted safeStorage blobs
  s = s.replace(/\bsafe:[A-Za-z0-9+/=]{12,}/g, 'safe:[REDACTED]');
  // Key-value secret fields (JSON, properties, query strings, headers)
  s = s.replace(
    /((?:remoteToken|rconPassword|rcon\.password|curseforgeApiKey|x-api-key|api[_-]?key|secret|password|token)["']?\s*[:=]\s*["']?)([^\s"',;}\r\n]{4,})/gi,
    '$1[REDACTED]'
  );
  return s;
}

function logFilePath(customDir) {
  const base = customDir || path.join(dataDir(), 'logs');
  return path.join(base, 'launcher.log');
}

function rotateIfNeeded(file) {
  try {
    const st = fs.statSync(file);
    if (st.size < MAX_LOG_BYTES) return false;
    for (let i = MAX_ROTATIONS; i >= 1; i--) {
      const older = `${file}.${i}`;
      if (i === MAX_ROTATIONS) {
        try { fs.rmSync(older, { force: true }); } catch {}
      }
      const prev = i === 1 ? file : `${file}.${i - 1}`;
      if (fs.existsSync(prev)) {
        try { fs.renameSync(prev, older); } catch {}
      }
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeMeta(meta) {
  if (meta == null) return undefined;
  if (meta instanceof Error) {
    return {
      name: meta.name || 'Error',
      message: scrubSecrets(meta.message || String(meta)),
      code: meta.code || undefined,
      stack: meta.stack ? scrubSecrets(String(meta.stack).split('\n').slice(0, 6).join('\n')) : undefined,
    };
  }
  if (typeof meta === 'string') return scrubSecrets(meta);
  if (typeof meta === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(meta)) {
      if (/(token|password|secret|apikey|api_key|webhookurl|authorization)/i.test(k)) {
        out[k] = '[REDACTED]';
      } else if (v instanceof Error) {
        out[k] = scrubSecrets(v.message || String(v));
      } else if (typeof v === 'string') {
        out[k] = scrubSecrets(v.slice(0, 500));
      } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
        out[k] = v;
      } else {
        try { out[k] = scrubSecrets(JSON.stringify(v).slice(0, 500)); } catch { out[k] = '[Unserializable]'; }
      }
    }
    return out;
  }
  return scrubSecrets(String(meta));
}

function log(level, scope, message, meta, opts) {
  try {
    const file = logFilePath(opts && opts.logDir);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    rotateIfNeeded(file);
    const entry = {
      ts: new Date().toISOString(),
      level: String(level || 'info'),
      scope: String(scope || 'main'),
      msg: scrubSecrets(message),
    };
    const cleaned = sanitizeMeta(meta);
    if (cleaned !== undefined) entry.meta = cleaned;
    fs.appendFileSync(file, JSON.stringify(entry) + '\n', { encoding: 'utf8', mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

function info(scope, message, meta, opts) { return log('info', scope, message, meta, opts); }
function warn(scope, message, meta, opts) { return log('warn', scope, message, meta, opts); }
function error(scope, message, meta, opts) { return log('error', scope, message, meta, opts); }

module.exports = {
  log,
  info,
  warn,
  error,
  scrubSecrets,
  logFilePath,
  rotateIfNeeded,
  MAX_LOG_BYTES,
};
