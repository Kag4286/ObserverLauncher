// MCP Server Doctor — diagnostics that turn an AI client into a real server manager.
//
// Design: the ANALYSIS is pure (no Electron, no I/O) so every check is unit-testable; thin
// wrappers read the actual ctx/files and feed the pure functions. All output is English, using
// a fixed {id, level: 'ok'|'warn'|'error'|'info', detail, fix?} shape the AI can act on.
const fs = require('fs');
const path = require('path');
const net = require('net');

// ---- Console log analysis ----
// Minecraft logs are noisy; a naive "contains ERROR" scan is useless (every startup prints some).
// We classify by severity, then GROUP by a normalised signature (numbers/hex/timestamps stripped)
// so 400 identical stack-trace lines collapse to one entry with a count.
const CONSOLE_RULES = [
  { re: /OutOfMemoryError|Java heap space|GC overhead limit/i, level: 'error', id: 'oom', label: 'Out of memory', fix: 'Lower view-distance/simulation-distance or raise Maximum memory (RAM) in Settings; a memory leak from a plugin is also possible.' },
  { re: /Could not reserve enough space|unable to create .*thread|unable to allocate/i, level: 'error', id: 'alloc', label: 'JVM could not allocate memory', fix: 'Close other apps or lower the RAM allocation - the machine is out of free memory.' },
  { re: /Address already in use|bind.*failed|Failed to bind/i, level: 'error', id: 'port-busy', label: 'Server port already in use', fix: 'Another process is using the port. Stop the other server or change server-port in server.properties.' },
  { re: /UnsupportedClassVersionError|class file version/i, level: 'error', id: 'java-version', label: 'Wrong Java version', fix: 'Install the Java version the server jar needs (Settings shows the requirement) and point Settings > Java at it.' },
  { re: /NoClassDefFoundError|ClassNotFoundException/i, level: 'error', id: 'missing-class', label: 'Missing class', fix: 'A plugin/mod is missing a dependency or is corrupt. Check the plugin/mod list and its required dependencies.' },
  { re: /Exception|Caused by:|at [\w.$]+\(/i, level: 'error', id: 'exception', label: 'Java exception', fix: 'Read the full stack trace in the Console tab; usually caused by a plugin/mod.' },
  { re: /Failed to load|Failed to start|Cannot load|Error loading/i, level: 'error', id: 'load-fail', label: 'Load failure', fix: 'A plugin/mod/world failed to load. Check the Console tab and recently changed files.' },
  { re: /Can't keep up|running \d+ms behind|overloaded/i, level: 'warn', id: 'lag', label: 'Server cannot keep up (lag)', fix: 'Reduce view-distance, remove heavy plugins, or allocate more RAM.' },
  { re: /\[WARN\]|WARNING/i, level: 'warn', id: 'warn', label: 'Warning', fix: null },
];
// Item 13 (Phase C): regex timeout guard. JS regex cannot be interrupted mid-call, so one
// catastrophic-backtracking pattern on a long line can freeze the main process. We bound the WORK
// instead: cap each line's length and stop a scan once the time budget is exceeded, returning
// partial results rather than hanging. Analysis is best-effort, so partial output is acceptable.
const REGEX_MAX_LINE = 4000;
const ANALYZE_BUDGET_MS = 250;

// Item 17 (Phase C): PII scrub. Before console/log text goes to an AI client (MCP) or an exported
// file it may be shared publicly, strip IPv4 + IPv6 addresses and e-mail addresses. Best-effort: a
// plain textual substitution, no attempt to keep loopback/private addresses (goal is 'share safely').
const PII_EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
// Octets are range-checked (0-255), so 999.1.1.1 is NOT scrubbed as an IP - it is not one.
const PII_IPV4 = /\b(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}\b/g;
// IPv6: full form needs >=3 colons, so a log timestamp (12:34:56, two colons) is NOT matched.
// Compressed forms (with ::) need at least one hex group, so a bare '::' is left alone.
// Lookarounds (not \b) on the edges: ':' is a non-word char, so \b fails around '::1'. The
// negative lookbehind also stops a match starting mid-address, and the lookahead stops it ending
// mid-hex.
const PII_IPV6 = /(?<![\w:])(?:[A-Fa-f0-9]{1,4}:){3,7}[A-Fa-f0-9]{1,4}(?![\w:])|(?<![\w:])(?:[A-Fa-f0-9]{1,4}:){1,7}:(?:[A-Fa-f0-9]{1,4}(?::[A-Fa-f0-9]{1,4})*)?(?![\w:])|(?<![\w:.])::(?:[A-Fa-f0-9]{1,4}(?::[A-Fa-f0-9]{1,4})*)(?![\w:])/g;
function scrubPII(text) {
  return String(text == null ? '' : text)
    .replace(PII_EMAIL, '[email]')
    .replace(PII_IPV6, '[ip]')
    .replace(PII_IPV4, '[ip]');
}

// A key whose VALUE must never leave the machine: config secrets an AI client has no need for
// (velocity forwarding-secret, rcon.password, any *token* / *api-key*). Reused for text masking
// (velocity.toml) and object masking (server.properties) so the pattern lives in one place.
const SECRET_KEY_RE = /(?:secret|token|password|api[-_]?key)/i;
// Mask the value of any `key = value` / `key: value` line whose KEY looks secret, keeping the key
// visible so the reader can still see the file shape. Used on velocity.toml before it goes to MCP.
function maskSecrets(text) {
  const lineRe = new RegExp('^([ \\t]*["\']?[\\w.-]*' + SECRET_KEY_RE.source + '[\\w.-]*["\']?[ \\t]*[=:][ \\t]*)(.+)$', 'gim');
  const jsonRe = new RegExp('(["\'][\\w.-]*' + SECRET_KEY_RE.source + '[\\w.-]*["\'][ \\t]*:[ \\t]*)(?:"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|[^,\\r\\n}]+)', 'gi');
  return String(text == null ? '' : text).replace(lineRe, (m, pre) => pre + '[redacted]').replace(jsonRe, (m, pre) => pre + '"[redacted]"');
}
// Scrub PII out of a summarizeCrashText() result (crash reports can carry system info / user paths /
// an IP). Applied at the MCP boundary so the pure helper keeps returning raw data for tests.
function scrubCrashSummary(summary) {
  const s = summary || {};
  return {
    ...s,
    description: s.description ? scrubPII(s.description) : s.description,
    cause: Array.isArray(s.cause) ? s.cause.map(scrubPII) : (s.cause || []),
  };
}
// Sanity-check ONE server.properties value before write. Numeric keys must parse and be in range;
// enum keys must be one of the known values. Returns an error string, or null when fine. Keys not
// listed here pass through (the writer already blocks newline injection + prototype keys).
const PROP_NUMERIC = { 'server-port': [0, 65535], 'rcon.port': [0, 65535], 'query.port': [0, 65535], 'max-players': [1, 10000], 'view-distance': [3, 32], 'simulation-distance': [3, 32], 'player-idle-timeout': [0, 1440], 'spawn-protection': [0, 1000], 'max-world-size': [1, 29999984], 'op-permission-level': [1, 4], 'function-permission-level': [1, 4], 'entity-broadcast-range-percentage': [10, 1000] };
const PROP_ENUM = { difficulty: ['peaceful', 'easy', 'normal', 'hard'], gamemode: ['survival', 'creative', 'adventure', 'spectator'] };
function propertyValueError(key, value) {
  const k = String(key), v = String(value == null ? '' : value).trim();
  if (PROP_NUMERIC[k]) {
    const [lo, hi] = PROP_NUMERIC[k];
    if (!/^-?\d+$/.test(v)) return `${k} must be an integer.`;
    const n = Number(v);
    if (n < lo || n > hi) return `${k} must be between ${lo} and ${hi}.`;
  } else if (PROP_ENUM[k]) {
    if (!PROP_ENUM[k].includes(v)) return `${k} must be one of: ${PROP_ENUM[k].join(', ')}.`;
  }
  return null;
}

// Strip volatile numbers so 100 stack-trace lines with different line numbers collapse to one key.
function signatureOf(line) {
  return String(line)
    .replace(/§./g, '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/\b\d{2}:\d{2}:\d{2}\b/g, 'T')
    .replace(/\b0x[0-9a-fA-F]+\b/g, 'H')
    .replace(/\b\d+\b/g, 'N')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}
// Pure: scan an array of {text, type} log lines, return ranked issue groups + a severity tally.
function analyzeConsoleLines(lines, opts) {
  const budget = Number(opts && opts.budgetMs);
  const deadline = Date.now() + (Number.isFinite(budget) ? budget : ANALYZE_BUDGET_MS);
  let timedOut = false;
  const groups = new Map();
  let errors = 0, warns = 0;
  for (const l of lines || []) {
    // Timeout guard: stop the whole scan once the budget is spent (partial result, never a hang).
    if (Date.now() > deadline) { timedOut = true; break; }
    const raw = String(l && l.text != null ? l.text : l || '');
    const text = raw.length > REGEX_MAX_LINE ? raw.slice(0, REGEX_MAX_LINE) : raw;
    let hit = null;
    for (const rule of CONSOLE_RULES) { if (rule.re.test(text)) { hit = rule; break; } }
    if (!hit) continue;
    if (hit.level === 'error') errors++; else if (hit.level === 'warn') warns++;
    const key = hit.id + '|' + signatureOf(text);
    const g = groups.get(key) || { id: hit.id, level: hit.level, label: hit.label, fix: hit.fix, sample: text.slice(0, 300), count: 0, last: text.slice(0, 300) };
    g.count++;
    g.last = text.slice(0, 300);
    groups.set(key, g);
  }
  const issues = [...groups.values()].sort((a, b) => (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1) || b.count - a.count);
  return { errors, warns, issues, timedOut };
}

// ---- Crash report summarising ----
// A crash-report has a header then "Description: ..." then a stack trace. We pull the useful bits
// (description, first few Caused by / at lines) instead of returning the whole file.
function summarizeCrashText(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = { description: null, version: null, mods: null, cause: [], size: lines.length };
  for (const line of lines) {
    const d = line.match(/^Description:\s*(.+)$/i); if (d) out.description = d[1].trim();
    const v = line.match(/^Minecraft Version:\s*(.+)$/i); if (v) out.version = v[1].trim();
  }
  // The first few "Caused by" / exception / "at ..." lines = the real cause chain.
  for (const line of lines) {
    const t = line.trim();
    if (/^Caused by:/i.test(t) || /Exception|Error:/.test(t) || /^at [\w.$]+\(/.test(t)) {
      if (out.cause.length < 12) out.cause.push(t.slice(0, 240));
    }
  }
  return out;
}
// C1 (v2.1.0): classify a crash report into a category an AI can act on. Rule-based (no ML), so it
// is deterministic and testable. Returns { category, confidence, hints }. The rules run in priority
// order - the FIRST match wins because e.g. an OutOfMemoryError is more specific than a generic
// 'Exception'. 'unknown' means the text did not match a known signature; the AI should fall back to
// summarizeCrashText + read_server_log.
const CRASH_RULES = [
  { category: 'out-of-memory', re: /OutOfMemoryError|Java heap space|GC overhead limit exceeded|insufficient memory/i,
    hints: ['Lower view-distance / simulation-distance.', 'Remove heavy mods/plugins.', 'Raise memoryMax in the instance settings (if the host has RAM).'] },
  { category: 'java-version', re: /UnsupportedClassVersionError|class file version|requires Java (\d+)|has been compiled by a more recent version/i,
    hints: ['The server jar needs a newer (or older) Java than the instance uses.', 'Check the required Java version for this MC version; set javaPath / install the right JRE.'] },
  { category: 'mixin-conflict', re: /MixinApplyError|MixinTransformerError|mixin.*(conflict|failed to apply)|InvalidMixinException/i,
    hints: ['Two mods patch the same class.', 'Remove or update one of the conflicting mods (check the crash report mod list).'] },
  { category: 'mod-dependency', re: /Missing or unsupported mandatory dependencies|requires (\w[\w-]+) (\d|\(|@)|NoClassDefFoundError|ModResolutionException/i,
    hints: ['A required dependency (or a matching version) is missing.', 'Install the missing mod/dependency, or update the mod that needs it.'] },
  { category: 'port-conflict', re: /Address already in use|BindException|failed to bind|Perhaps a server is already running on that port/i,
    hints: ['Another process holds the server port.', 'Stop the other server, or change server-port in server.properties.'] },
  { category: 'rust-panic', re: /panicked at|fatal runtime error|RUST_BACKTRACE|stack backtrace:/i,
    hints: ['The native Rust server (PumpkinMC / Horizon) encountered a panic.', 'Check server logs for the backtrace and verify configuration in pumpkin.toml or server.toml.'] },
  { category: 'corrupt-jar', re: /invalid LOC header|zip END header not found|error in opening zip file|invalid CEN header|Corrupt/i,
    hints: ['A downloaded jar is truncated/corrupt.', 'Delete the file and re-install it (re-download).'] },
];
function classifyCrash(text) {
  const s = String(text || '');
  for (const rule of CRASH_RULES) {
    const m = s.match(rule.re);
    if (m) {
      // Confidence: a dedicated marker (OOM / mixin / bind) is high; a broad token (NoClassDefFoundError) is medium.
      const strong = ['out-of-memory', 'mixin-conflict', 'port-conflict', 'corrupt-jar', 'java-version', 'rust-panic'].includes(rule.category);
      let hints = rule.hints;
      let detail = null;
      let action = null;
      let subCategory = null;
      if (rule.category === 'out-of-memory') {
        const isMetaspace = /Metaspace|Compressed class space/i.test(s);
        if (isMetaspace) {
          subCategory = 'metaspace';
          detail = 'JVM ran out of Metaspace (class metadata memory). This typically occurs when loading heavy modpacks with 100+ mods, not from world chunks.';
          hints = [
            detail,
            'Add -XX:MaxMetaspaceSize=512M (or 768M) to JVM arguments in Settings.',
            'Do not merely increase Heap memory (-Xmx); Metaspace is allocated outside the Java heap.',
            'Check for mods with classloader leaks or duplicate library jars.'
          ];
          action = { type: 'jvm_args', append: '-XX:MaxMetaspaceSize=512M', subCategory: 'metaspace' };
        } else {
          subCategory = 'heap';
          detail = 'Java Heap space exhausted. The server exceeded its maximum allocated RAM.';
          hints = [
            detail,
            'Raise Maximum memory (memoryMax) in Settings if system RAM permits.',
            'Lower view-distance or simulation-distance in server.properties.',
            "Consider using Aikar's optimized GC flags."
          ];
          action = { type: 'open_settings_memory', subCategory: 'heap' };
        }
      }
      if (rule.category === 'java-version') {
        const classVerMatch = s.match(/class file version (\d+(?:\.\d+)?)/i);
        const upToMatch = s.match(/only recognizes class file versions up to (\d+(?:\.\d+)?)/i);
        const reqJavaMatch = s.match(/requires Java (\d+)/i);
        if (classVerMatch) {
          const major = Math.floor(parseFloat(classVerMatch[1]));
          const reqJava = major >= 45 ? (major - 44) : null;
          let curJava = null;
          if (upToMatch) {
            const upMajor = Math.floor(parseFloat(upToMatch[1]));
            curJava = upMajor >= 45 ? (upMajor - 44) : null;
          }
          if (reqJava) {
            const mcHint = reqJava === 25 ? 'Minecraft 26.x requires Java 25.' : (reqJava === 21 ? 'Minecraft 1.20.5+ / 1.21.x requires Java 21.' : (reqJava === 17 ? 'Minecraft 1.18 - 1.20.4 requires Java 17.' : ''));
            detail = `Requires Java ${reqJava}${curJava ? ` (detected Java ${curJava})` : ''}.${mcHint ? ` ${mcHint}` : ''}`;
            hints = [
              detail,
              `Open Settings > Java and select or install Java ${reqJava}.`,
            ];
            action = { type: 'open_settings_java', javaRequired: reqJava };
          }
        } else if (reqJavaMatch) {
          const req = reqJavaMatch[1];
          hints = [
            `The server explicitly requires Java ${req}+.`,
            `Open Settings > Java and select or install Java ${req}.`,
          ];
          action = { type: 'open_settings_java', javaRequired: Number(req) };
        }
      }
      return { category: rule.category, ...(subCategory ? { subCategory } : {}), confidence: strong ? 'high' : 'medium', hints, ...(detail ? { description: detail } : {}), ...(action ? { action } : {}) };
    }
  }
  return { category: 'unknown', confidence: 'low', hints: ['No known crash signature matched. Read the crash report and the server log for the first real cause.'] };
}
// Pick the newest crash report file in <root>/crash-reports (or null).
function latestCrashReport(root) {
  if (!root) return null;
  const dir = path.join(root, 'crash-reports');
  let files;
  try { files = fs.readdirSync(dir).filter(f => /crash-.*\.txt$/i.test(f)); } catch { return null; }
  if (!files.length) return null;
  const withTime = files.map(f => { let m = 0; try { m = fs.statSync(path.join(dir, f)).mtimeMs; } catch {} return { f, m }; }).sort((a, b) => b.m - a.m);
  return { file: path.join(dir, withTime[0].f), name: withTime[0].f, mtime: withTime[0].m };
}
// List ALL crash reports (newest first) with name/mtime/size so an AI can pick an older one.
function listCrashReports(root) {
  if (!root) return [];
  const dir = path.join(root, 'crash-reports');
  let files;
  try { files = fs.readdirSync(dir).filter(f => /crash-.*\.txt$/i.test(f)); } catch { return []; }
  return files.map(f => {
    let m = 0, size = 0;
    try { const st = fs.statSync(path.join(dir, f)); m = st.mtimeMs; size = st.size; } catch {}
    return { name: f, mtime: m, size };
  }).sort((a, b) => b.mtime - a.mtime);
}
// Resolve ONE crash report by name (basename only, inside crash-reports/). Returns the path or null.
function resolveCrashReport(root, name) {
  if (!root || !name) return null;
  const sName = String(name).trim();
  if (sName === 'latest' || sName === 'latest.txt' || sName === 'newest') {
    const lat = latestCrashReport(root);
    return lat ? lat.file : null;
  }
  if (sName !== path.basename(sName)) return null;
  if (!/crash-.*\.txt$/i.test(sName)) return null;
  const p = path.join(root, 'crash-reports', sName);
  try {
    const lst = fs.lstatSync(p);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    const { safeTarget } = require('../main/fs-utils.js');
    return safeTarget(root, path.join('crash-reports', sName));
  } catch { return null; }
}
// Tail the SERVER log (logs/latest.log by default) without loading the whole file. Logs can be
// hundreds of MB, so we read only the last `maxBytes` and split into the last N lines. Path is
// confined to <root>/logs/ — this is read-only tail, NOT the general editor allowlist.
function tailLogFile(root, opts = {}) {
  if (!root) return { ok: false, error: 'No server folder.' };
  const maxLines = Math.min(Math.max(1, Number(opts.lines) || 200), 2000);
  const maxBytes = Math.min(Math.max(64 * 1024, Number(opts.maxBytes) || 512 * 1024), 4 * 1024 * 1024);
  const rel = String(opts.file || 'latest.log');
  if (rel !== path.basename(rel)) return { ok: false, error: 'Invalid log file name.' };
  const target = path.join(root, 'logs', rel);
  let st;
  try {
    const lst = fs.lstatSync(target);
    if (lst.isSymbolicLink() || !lst.isFile()) return { ok: false, error: `Refused: invalid log file logs/${rel}` };
    const { safeTarget } = require('../main/fs-utils.js');
    if (!safeTarget(root, path.join('logs', rel))) return { ok: false, error: `Invalid log file path: logs/${rel}` };
    st = lst;
  } catch { return { ok: false, error: `Log file not found: logs/${rel}` }; }
  const start = Math.max(0, st.size - maxBytes);
  let chunk = '';
  try {
    const fd = fs.openSync(target, 'r');
    try {
      const len = st.size - start;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      chunk = buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch (e) { return { ok: false, error: e?.message || 'Could not read the log.' }; }
  const rawLines = chunk.split(/\r?\n/);
  if (start > 0) rawLines.shift(); // drop the partial first line when we started mid-file
  const lines = rawLines.filter(l => l.length).slice(-maxLines);
  return { ok: true, file: `logs/${rel}`, size: st.size, truncatedFrom: start > 0, lines, count: lines.length };
}

// ---- server.properties validation ----
// Pure: takes the parsed properties object, returns check entries. `worldDirs` = existing top-level
// folder names, used to confirm level-name points at a real world.
function validateProperties(props, worldDirs) {
  props = props || {};
  const checks = [];
  const add = (id, ok, detail, fix) => checks.push({ id, level: ok ? 'ok' : 'warn', detail, fix: ok ? null : fix });
  const port = Number(props['server-port']);
  add('port', Number.isInteger(port) && port >= 1 && port <= 65535, `server-port = ${props['server-port'] ?? '(unset, default 25565)'}`, 'server-port must be 1-65535.');
  const lvl = props['level-name'] || 'world';
  const hasWorld = !worldDirs || worldDirs.includes(lvl);
  add('level-name', hasWorld, `level-name = ${lvl}`, `No folder named "${lvl}" exists - the server will generate a new world on start.`);
  const vd = Number(props['view-distance']);
  add('view-distance', !Number.isFinite(vd) || (vd >= 3 && vd <= 32), `view-distance = ${props['view-distance'] ?? '(unset, default 10)'}`, 'view-distance above 32 is a common lag cause; keep it 6-12 for multiplayer.');
  const mp = Number(props['max-players']);
  add('max-players', !Number.isFinite(mp) || mp >= 1, `max-players = ${props['max-players'] ?? '(unset, default 20)'}`, 'max-players should be at least 1.');
  const sim = Number(props['simulation-distance']);
  add('simulation-distance', !Number.isFinite(sim) || (sim >= 3 && sim <= 32), `simulation-distance = ${props['simulation-distance'] ?? '(unset, default 10)'}`, 'simulation-distance above 32 is very heavy; keep it <= view-distance.');
  return checks;
}

// ---- Port availability ----
// Bind-test on 127.0.0.1: if WE can bind it, nothing else holds it. Never binds 0.0.0.0 (would
// briefly expose a port) and always releases immediately.
function checkPortFree(port) {
  return new Promise(resolve => {
    const p = Number(port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) return resolve({ ok: false, free: null, error: 'Invalid port.' });
    const srv = net.createServer();
    let settled = false;
    const done = r => { if (settled) return; settled = true; try { srv.close(); } catch {} resolve(r); };
    srv.once('error', e => done({ ok: true, free: false, detail: `Port ${p} is in use (${e.code || e.message}).` }));
    srv.once('listening', () => done({ ok: true, free: true, detail: `Port ${p} is free.` }));
    try { srv.listen(p, '127.0.0.1'); } catch (e) { done({ ok: false, free: null, error: e?.message || String(e) }); }
    setTimeout(() => done({ ok: false, free: null, error: 'Port check timed out.' }), 3000);
  });
}

// ---- Composite health check ----
// Pure-ish: receives everything already gathered so it is testable without Electron. Each check
// has a level; `healthy` = no 'error' checks.
function diagnoseFromData(d) {
  d = d || {};
  const checks = [];
  const push = (id, level, detail, fix) => checks.push({ id, level, detail, fix: fix || null });
  const isHorizon = d.software === 'horizon' || /horizon/i.test(String(d.nativeBinary || ''));
  const isPumpkin = !isHorizon && (d.software === 'pumpkin' || /pumpkin/i.test(String(d.nativeBinary || '')));
  const isNative = !!(d.isNative || d.hasNativeBinary || isPumpkin || isHorizon || d.engineType === 'native');
  // folder / jar
  if (!d.serverPath) push('server-folder', 'error', 'No server folder selected.', 'Choose a server folder in Settings.');
  else if (isNative) {
    if (d.hasNativeBinary || d.nativeBinary) push('server-jar', 'ok', `Runnable native binary: ${d.nativeBinary || (isHorizon ? 'horizon-server' : 'pumpkin')}.`);
    else push('server-jar', 'error', 'No runnable native server binary found.', isHorizon ? 'Ensure horizon-server is present in the server folder.' : 'Ensure the Pumpkin native executable is present in the server folder.');
  }
  else if (!d.hasJar && !d.hasLaunchScript) push('server-jar', 'error', 'No runnable server jar or run.bat/run.sh found.', 'Use the Create server wizard to download a server jar.');
  else push('server-jar', 'ok', `Runnable: ${d.jar || d.launchScript}.`);
  // horizon prepared resources
  if (isHorizon) {
    if (d.horizonPrepared) push('horizon-resources', 'ok', 'Horizon prepared game resources verified.');
    else push('horizon-resources', 'warn', 'Horizon game resources are not prepared yet (horizon-resources.json missing).', 'Start the server with Java 25 available to auto-prepare, or import a prepared resources/ directory.');
  }
  // java
  if (isNative) {
    push('java', 'ok', 'Native engine (No Java runtime required).');
  } else if (!d.java || !d.java.ok) push('java', 'error', 'Java was not detected.', 'Set a valid Java path in Settings, or use Install Java automatically.');
  else {
    if (d.javaRequired && d.javaMajor != null && d.javaMajor < d.javaRequired) push('java-version', 'error', `Server jar needs Java ${d.javaRequired}+ but detected Java ${d.javaMajor}.`, 'Install the required Java version and point Settings > Java at it.');
    else push('java', 'ok', `Java ${d.java.version} (${d.java.arch || 'unknown arch'}).`);
    if (d.java.arch === '32-bit' && Number(d.memoryMax) > 2) push('java-arch', 'warn', '32-bit Java cannot reliably use more than ~2GB of RAM.', 'Install 64-bit Java, or lower Maximum memory to 2GB or less.');
    if (d.javaMajor != null && d.javaMajor >= 24 && /-XX:\+ZGenerational\b/i.test(String(d.jvmArgs || ''))) {
      push('jvm-flags', 'warn', 'Obsolete JVM flag -XX:+ZGenerational detected on Java 24+.', 'Remove -XX:+ZGenerational; Generational ZGC is already the default with -XX:+UseZGC on Java 24+.');
    }
  }
  // modpack memory sizing
  if (!isNative && d.modsCount != null && Number(d.modsCount) > 50 && Number(d.memoryMax) < 4) {
    push('modpack-memory', 'warn', `Large modpack detected (${d.modsCount} mods) with only ${d.memoryMax}GB RAM allocated.`, 'Modpacks with 50+ mods typically require at least 4GB-6GB of RAM to prevent OutOfMemory errors.');
  }
  // content vs loader sanity
  if (['fabric', 'quilt', 'forge', 'neoforge'].includes(d.loader) && Number(d.pluginsCount) > 0) {
    push('content-mismatch', 'warn', `${d.pluginsCount} file(s) found in plugins/ on a ${d.loader} server.`, 'Bukkit/Paper plugins do not run on modded loaders; remove them or use a Fabric/Forge equivalent mod.');
  } else if (['paper', 'vanilla'].includes(d.loader) && Number(d.modsCount) > 0) {
    push('content-mismatch', 'warn', `${d.modsCount} file(s) found in mods/ on a ${d.loader} server.`, 'Mods require Fabric, Quilt, Forge, or NeoForge and will be ignored by this server.');
  }
  if (!isNative && ['fabric', 'quilt', 'forge', 'neoforge', 'vanilla'].includes(d.loader) && d.hasSpark === false) {
    push('spark-tip', 'info', `Spark is not installed on this ${d.loader} server.`, 'Install Spark from the Marketplace to enable live TPS & MSPT metrics.');
  }
  // eula
  if (isNative) {
    push('eula', 'ok', 'Native engine (EULA not required).');
  } else {
    push('eula', d.eulaAccepted ? 'ok' : 'warn', d.eulaAccepted ? 'EULA accepted.' : 'EULA not accepted yet.', d.eulaAccepted ? null : 'Accept the Minecraft EULA (Settings) or the server will refuse to start.');
  }
  // port
  if (d.portFree === false) push('port', 'error', `Server port ${d.port} is already in use.`, 'Stop the other server or change server-port in server.properties.');
  else if (d.portFree === true) push('port', 'ok', `Server port ${d.port} is free.`);
  // world
  if (Array.isArray(d.worlds) && d.worlds.length) push('world', 'ok', `${d.worlds.length} world folder(s) found.`);
  else push('world', 'warn', 'No world folder found yet.', 'The server will generate a new world on first start.');
  // backups
  if (Array.isArray(d.backups) && d.backups.length) push('backup', 'ok', `${d.backups.length} backup(s) available.`);
  else push('backup', 'warn', 'No backups yet.', 'Create a backup before big changes; enable auto-backups in Settings.');
  // crash reports
  if (d.lastCrash) push('crash', 'warn', `Recent crash report: ${d.lastCrash}.`, 'Run explain_crash to see the cause.');
  const healthy = !checks.some(c => c.level === 'error');
  return { healthy, checks };
}

// 2.3.0: scan a server log (latest.log) for the SPECIFIC dependency / loader-skip lines a
// crash-report header often omits. Fabric/NeoForge log e.g.
//   "Missing or unsupported mandatory dependencies:"
//   "\tMod ID: 'fzzy_config', Requested by: 'particle_core'"
//   "Skipping jar ... because it is for Minecraft Forge"
// Pure: takes the log text, returns { missingDeps:[{modId, requestedBy}], skippedJars:[...] }.
function scanLogForMissingDeps(text) {
  const s = String(text || '');
  const boundedText = s.length > 256 * 1024 ? s.slice(-256 * 1024) : s;
  const lines = boundedText.split(/\r?\n/);
  const missingDeps = [];
  const skippedJars = [];
  let inBlock = false;
  const deadline = Date.now() + ANALYZE_BUDGET_MS;
  for (let i = 0; i < lines.length; i++) {
    if ((i & 31) === 31 && Date.now() > deadline) break;
    const raw = lines[i].length > REGEX_MAX_LINE ? lines[i].slice(0, REGEX_MAX_LINE) : lines[i];
    const line = raw.replace(/§./g, '').replace(/\u001b\[[0-9;]*m/g, '').trim();
    if (/Missing or unsupported mandatory dependencies|Incompatible mods found/i.test(line)) { inBlock = true; continue; }
    if (inBlock) {
      // "Mod ID: 'x', Requested by: 'y'" (NeoForge/Forge)
      const m = line.match(/Mod ID:\s*['"]([^'"]+)['"]\s*,\s*Requested by:\s*['"]([^'"]+)['"]/i);
      if (m) { missingDeps.push({ modId: m[1], requestedBy: m[2] }); continue; }
      // Fabric: "- Mod 'A' (a) 1.0 requires any version of b, which is missing!" / "- Install b, any version."
      const fabReq = line.match(/Mod\s+['"][^'"]+['"]\s*\(([\w.-]+)\)[^,\r\n]*requires [^\r\n]{1,120}? of ([\w.-]+)/i);
      if (fabReq) { missingDeps.push({ modId: fabReq[2], requestedBy: fabReq[1] }); continue; }
      const fm = line.match(/^[-*]?\s*Install\s+([\w.-]+)\b/i)
        || line.match(/^[-*]?\s*Mod\s+['"]([^'"]+)['"]/i)
        || line.match(/requires [^\r\n]{1,120}? of ([\w.-]+)/i);
      if (fm) { missingDeps.push({ modId: fm[1], requestedBy: null }); continue; }
      // End of the block when a blank line or a non-indented new section starts.
      if (!line || (!/^[-*\t]/.test(raw) && missingDeps.length && !/dependencies?|install/i.test(line))) { inBlock = false; }
    }
    // Loader mismatch: "Skipping jar X because it is for Minecraft Forge" / "is for Fabric".
    const sk = line.match(/Skipping (?:jar )?([^\s]+).*?is for (?:Minecraft )?(Forge|NeoForge|Fabric|Quilt)/i);
    if (sk) skippedJars.push({ jar: sk[1], forLoader: sk[2] });
  }
  return { missingDeps, skippedJars };
}

// v12.0.0: validate core YAML/TOML server configs (paper-global.yml, spigot.yml, bukkit.yml, pumpkin.toml)
// without stripping comments, so Doctor catches broken YAML/TOML indentation before server boot.
function validateServerConfigs(root) {
  const checks = [];
  if (!root || !fs.existsSync(root)) return checks;
  const { validateYaml } = require('../main/yaml-config.js');
  const ymlCandidates = [
    'spigot.yml',
    'bukkit.yml',
    'paper.yml',
    path.join('config', 'paper-global.yml'),
    path.join('config', 'paper-world-defaults.yml'),
    'purpur.yml',
  ];
  for (const rel of ymlCandidates) {
    const fp = path.join(root, rel);
    if (!fs.existsSync(fp)) continue;
    try {
      const res = validateYaml(fs.readFileSync(fp, 'utf8'));
      if (!res.ok) {
        const first = res.errors[0];
        const loc = first?.line ? ` (line ${first.line})` : '';
        checks.push({
          id: `config:${rel.replace(/\\/g, '/')}`,
          level: 'error',
          detail: `Invalid YAML in ${rel.replace(/\\/g, '/')}${loc}: ${first?.message || 'syntax error'}`,
          fix: `Fix the YAML syntax error in ${rel.replace(/\\/g, '/')} before starting the server.`,
        });
      }
    } catch {}
  }
  const tomlCandidates = ['pumpkin.toml', 'Pumpkin.toml', 'server.toml', 'velocity.toml'];
  for (const rel of tomlCandidates) {
    const fp = path.join(root, rel);
    if (!fs.existsSync(fp)) continue;
    try {
      require('smol-toml').parse(fs.readFileSync(fp, 'utf8'));
    } catch (e) {
      checks.push({
        id: `config:${rel}`,
        level: 'error',
        detail: `Invalid TOML in ${rel}: ${e?.message || 'syntax error'}`,
        fix: `Fix the TOML syntax error in ${rel} before starting the server.`,
      });
    }
  }
  return checks;
}

module.exports = {
  CONSOLE_RULES,
  signatureOf,
  scrubPII,
  maskSecrets,
  scrubCrashSummary,
  propertyValueError,
  SECRET_KEY_RE,
  REGEX_MAX_LINE,
  analyzeConsoleLines,
  summarizeCrashText,
  latestCrashReport,
  listCrashReports,
  resolveCrashReport,
  tailLogFile,
  validateProperties,
  validateServerConfigs,
  checkPortFree,
  diagnoseFromData,
  classifyCrash,
  scanLogForMissingDeps,
};
