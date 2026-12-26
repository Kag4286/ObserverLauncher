// MCP status, console, properties, worlds, settings, schedule, waypoints, prompts, and audit log handlers.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('../main/data-dir.js');
const { serverFiles, buildPropertiesContent } = require('../main/server-files.js');
const { writeFileAtomic } = require('../main/fs-utils.js');
const { loadSettingsFor, saveSettingsFor } = require('../main/settings.js');
const { readLevel, readPlayers, readWaypoints } = require('../main/worldmap.js');
const { localIPv4s } = require('../main/network.js');
const { requiredJavaForServer } = require('../main/server-java.js');
const { detectServerTarget } = require('../main/server-compat.js');
const { isSafeMcpJvmArgs } = require('../main/validate.js');
const { ok, needPath } = require('./tools-common.js');

async function tGetStatus(ctx) {
  let files = {}; try { files = serverFiles(ctx.currentServerPath); } catch {}
  let serverTarget = null;
  if (ctx.currentServerPath) {
    try { serverTarget = detectServerTarget(ctx.currentServerPath, files); } catch {}
  }
  return {
    ok: true,
    result: {
      status: ctx.serverStatus, running: ctx.serverStatus === 'running',
      serverPath: ctx.currentServerPath || null, jar: files.jar || null, launchScript: files.launchScript || null,
      nativeBinary: files.nativeBinary || null, engineType: files.engineType || 'java',
      software: ctx.currentSoftware || files.target?.software || null, mc: serverTarget?.mc || null, loader: serverTarget?.loader || null,
      horizonPrepared: files.hasHorizonConfig ? !!files.horizonPrepared : undefined,
      worldDimensionsCount: Array.isArray(files.worldDimensions) ? files.worldDimensions.length : 0,
      java: ctx.javaInfo || null,
      javaRequired: requiredJavaForServer(ctx.currentServerPath, serverFiles) || null,
    },
  };
}

async function tReadConsole(ctx, a) {
  const n = Math.min(Math.max(1, Number(a?.lines) || 100), 2000);
  const buf = (ctx.consoleBuffer || []).slice(-n);
  const { scrubPII } = require('./doctor.js');
  const { scrubSecrets } = require('../main/logger.js');
  return { ok: true, result: { lines: buf.map(l => `[${l.time}] ${scrubPII(scrubSecrets(l.text))}`), count: buf.length } };
}

async function tListPrompts() {
  const { promptList } = require('./prompts.js');
  return ok({ prompts: promptList() });
}

async function tGetPrompt(ctx, a) {
  const name = String(a?.name || '').trim();
  if (!name) return { ok: false, error: 'name is required.' };
  const { getPrompt } = require('./prompts.js');
  const p = getPrompt(name);
  if (!p) return { ok: false, error: 'Unknown prompt: ' + name };
  try {
    const messages = p.build(a?.arguments || {});
    return ok({ name, description: p.description, messages });
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

async function tGetProperties(ctx) {
  const props = { ...(serverFiles(needPath(ctx)).properties || {}) };
  const { SECRET_KEY_RE } = require('./doctor.js');
  for (const k of Object.keys(props)) if (SECRET_KEY_RE.test(k)) props[k] = '[redacted]';
  return { ok: true, result: props };
}

async function tGetRawProperties(ctx) {
  const root = needPath(ctx);
  const { maskSecrets } = require('./doctor.js');
  const { resolveActiveConfigFile } = require('../main/content-handlers.js');
  const cfg = resolveActiveConfigFile(root);
  try { return { ok: true, result: maskSecrets(fs.readFileSync(cfg.filePath, 'utf8')) }; }
  catch { return { ok: true, result: '' }; }
}

async function tSetProperty(ctx, a) {
  const root = needPath(ctx);
  const key = String(a.key || '').trim(); const val = String(a.value == null ? '' : a.value);
  if (!key) return { ok: false, error: 'key is required.' };
  const { SECRET_KEY_RE, propertyValueError } = require('./doctor.js');
  if (SECRET_KEY_RE.test(key)) return { ok: false, error: `Refused: "${key}" is a protected secret key.` };
  const bad = propertyValueError(key, val);
  if (bad) return { ok: false, error: bad };
  const { resolveActiveConfigFile, syncPumpkinToml, syncHorizonToml } = require('../main/content-handlers.js');
  const cfg = resolveActiveConfigFile(root);
  const f = { ...(serverFiles(root).properties || {}) };
  f[key] = val;
  if (cfg.kind === 'horizon') syncHorizonToml(root, f, true);
  else if (cfg.kind === 'pumpkin') syncPumpkinToml(root, f, true);
  else writeFileAtomic(path.join(root, 'server.properties'), buildPropertiesContent(root, f));
  return { ok: true, result: { key, value: val, fileName: cfg.fileName } };
}

async function tSetRawProperties(ctx, a) {
  const root = needPath(ctx);
  const content = String(a.content || '');
  if (content.length > 1024 * 1024) return { ok: false, error: 'Content too large (max 1 MB).' };
  const { resolveActiveConfigFile } = require('../main/content-handlers.js');
  const cfg = resolveActiveConfigFile(root);
  if (cfg.fileName.toLowerCase().endsWith('.toml')) {
    try { require('smol-toml').parse(content); }
    catch (e) { return { ok: false, error: `Invalid TOML syntax in ${cfg.fileName}: ${e?.message || 'parse error'}` }; }
  }
  try {
    if (fs.existsSync(cfg.filePath)) {
      const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
      require('../main/properties-history.js').recordSnapshot(instId, fs.readFileSync(cfg.filePath, 'utf8'));
    }
  } catch {}
  writeFileAtomic(cfg.filePath, content);
  return { ok: true, result: { fileName: cfg.fileName } };
}

async function tGetWorldInfo(ctx) {
  const root = needPath(ctx);
  const lvl = serverFiles(root).properties['level-name'] || 'world';
  const level = await readLevel(root, lvl);
  const players = await readPlayers(root, lvl);
  const waypoints = readWaypoints(root);
  return { ok: true, result: { level, players, waypoints } };
}

async function tListWorlds(ctx) {
  const info = serverFiles(needPath(ctx));
  return { ok: true, result: info.worlds || [], dimensions: info.worldDimensions || [] };
}

async function tListBackups(ctx) {
  return { ok: true, result: serverFiles(needPath(ctx)).backups || [] };
}

async function tGetNetworkInfo(ctx) {
  const f = serverFiles(ctx.currentServerPath || '');
  const isProxy = f.target?.software === 'velocity' || f.target?.loader === 'proxy' || /velocity|bungee|waterfall/i.test(f.jar || '');
  return {
    ok: true,
    result: {
      localIps: localIPv4s(),
      port: Number(f.properties?.['server-port']) || (isProxy ? 25577 : 25565),
      tunnelAddress: ctx.tunnelAddress || null,
      tunnelStatus: ctx.tunnelStatus || null,
      platform: process.platform,
    },
  };
}

async function tGetJavaInfo(ctx) { return { ok: true, result: ctx.javaInfo || null }; }

async function tGetSettings(ctx) {
  const s = loadSettingsFor(ctx.inst());
  return {
    ok: true,
    result: {
      serverPath: s.serverPath || null, javaPath: s.javaPath || null,
      memoryMin: s.memoryMin, memoryMax: s.memoryMax, jvmArgs: s.jvmArgs || '',
      autoEula: !!s.autoEula, autoRestart: !!s.autoRestart,
      backupRetention: s.backupRetention || 10,
      locale: s.locale || 'en', autoBackupMinutes: s.autoBackupMinutes || 0,
    },
  };
}

const SETTABLE = {
  memoryMin: v => Number.isFinite(Number(v)) && Number(v) >= 0.5 && Number(v) <= 64,
  memoryMax: v => Number.isFinite(Number(v)) && Number(v) >= 0.5 && Number(v) <= 64,
  autoRestart: v => typeof v === 'boolean',
  autoEula: v => typeof v === 'boolean',
  autoBackupMinutes: v => Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1440,
  backupRetention: v => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 100,
  locale: v => typeof v === 'string' && v.length <= 10,
  jvmArgs: isSafeMcpJvmArgs,
};
const NUMERIC_SETTABLE = new Set(['memoryMin', 'memoryMax', 'autoBackupMinutes', 'backupRetention']);

async function tSetSetting(ctx, a) {
  const key = String(a.key || '');
  if (!SETTABLE[key]) return { ok: false, error: 'Key not settable over MCP: ' + key + '. Allowed: ' + Object.keys(SETTABLE).join(', ') };
  if (!SETTABLE[key](a.value)) return { ok: false, error: 'Invalid value for ' + key + '.' };
  const target = ctx.inst();
  const s = loadSettingsFor(target);
  const coerced = NUMERIC_SETTABLE.has(key) ? Number(a.value) : a.value;
  s[key] = coerced;
  if (Number(s.memoryMax) < Number(s.memoryMin)) return { ok: false, error: 'memoryMax must be >= memoryMin.' };
  saveSettingsFor(target, s);
  return { ok: true, result: { key, value: coerced } };
}

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NUM = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const VALID_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

async function tGetSchedule(ctx) {
  const s = loadSettingsFor(ctx.inst());
  const days = s.scheduleDays || [];
  const dayNames = days.map(n => DAY_NAMES[n] || String(n));
  return { ok: true, result: { enabled: !!s.scheduleEnabled, startTime: s.scheduleStartTime || '', stopTime: s.scheduleStopTime || '', days, dayNames } };
}

async function tSetSchedule(ctx, a) {
  const { parseTime } = require('../main/scheduler.js');
  const target = ctx.inst();
  const s = loadSettingsFor(target);
  if (a && a.enabled !== undefined) {
    if (typeof a.enabled !== 'boolean') return { ok: false, error: 'enabled must be a boolean.' };
    s.scheduleEnabled = a.enabled;
  }
  if (a && a.startTime !== undefined) {
    if (a.startTime !== '' && !parseTime(a.startTime)) return { ok: false, error: 'startTime must be HH:MM (24h) or empty.' };
    s.scheduleStartTime = String(a.startTime);
  }
  if (a && a.stopTime !== undefined) {
    if (a.stopTime !== '' && !parseTime(a.stopTime)) return { ok: false, error: 'stopTime must be HH:MM (24h) or empty.' };
    s.scheduleStopTime = String(a.stopTime);
  }
  if (a && a.days !== undefined) {
    if (!Array.isArray(a.days)) return { ok: false, error: 'days must be an array.' };
    const parsedDays = [];
    for (const d of a.days) {
      if (typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6) {
        parsedDays.push(d);
      } else {
        const str = String(d).toLowerCase().slice(0, 3);
        if (DAY_NUM[str] !== undefined) parsedDays.push(DAY_NUM[str]);
        else return { ok: false, error: 'days elements must be 0-6 or ' + VALID_DAYS.join('/') + ' (empty = every day).' };
      }
    }
    s.scheduleDays = [...new Set(parsedDays)];
  }
  saveSettingsFor(target, s);
  const days = s.scheduleDays || [];
  const dayNames = days.map(n => DAY_NAMES[n] || String(n));
  return { ok: true, result: { enabled: !!s.scheduleEnabled, startTime: s.scheduleStartTime || '', stopTime: s.scheduleStopTime || '', days, dayNames } };
}

async function tListWaypoints(ctx) {
  const root = ctx.currentServerPath;
  if (!root) return { ok: false, error: 'Choose and apply a server folder first.' };
  return { ok: true, result: readWaypoints(root) };
}

async function tReadAuditLog(ctx, a) {
  const n = Math.min(Math.max(1, Number(a.lines) || 100), 500);
  try {
    const file = path.join(dataDir(), 'mcp-audit.log');
    const files = [`${file}.3`, `${file}.2`, `${file}.1`, file];
    const entries = [];
    for (const f of files) {
      let raw = '';
      try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; }
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        try {
          const e = JSON.parse(line);
          entries.push(`${e.ts}\t${e.risk}\t${e.tool}\t${e.ok ? 'ok' : 'denied/error: ' + (e.error || '')}`);
        } catch { entries.push(line); }
      }
    }
    const lines = entries.slice(-n);
    return { ok: true, result: { lines, count: lines.length } };
  } catch { return { ok: true, result: { lines: [], count: 0, note: 'No audit log yet - write/destroy tool calls are recorded here.' } }; }
}

module.exports = {
  tGetStatus,
  tReadConsole,
  tListPrompts,
  tGetPrompt,
  tGetProperties,
  tGetRawProperties,
  tSetProperty,
  tSetRawProperties,
  tGetWorldInfo,
  tListWorlds,
  tListBackups,
  tGetNetworkInfo,
  tGetJavaInfo,
  tGetSettings,
  tSetSetting,
  tGetSchedule,
  tSetSchedule,
  tListWaypoints,
  tReadAuditLog,
};
