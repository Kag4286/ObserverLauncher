// Shared input validators for IPC handlers (defense in depth).
//
// Every value here arrives from the renderer (or a remote API) and must be
// treated as untrusted — even though settings-handlers.js already validates
// some of them, the lower layers (platform/*, players, backups) re-validate
// so a forgotten check at one call site can't become an injection.
const path = require('path');
const crypto = require('crypto');
const dns = require('dns');

function isValidPort(port) {
  const p = Number(port);
  return Number.isInteger(p) && p >= 1 && p <= 65535 ? p : null;
}

// Java-edition usernames: 3-16 chars, alphanumerics + underscore.
// Rejects newlines/spaces/semicolons so `whitelist add ${name}` / `ban` /
// `op` / `kick` can never smuggle a second console command via stdin.
function isSafePlayerName(name) {
  return typeof name === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(name);
}

// Ban reasons are free text shown in banned-players.json and appended to the
// `ban <name> <reason>` console command — allow spaces/punctuation but never
// a line break (which would split into two commands on stdin).
function isSafeReason(reason) {
  if (reason === undefined || reason === null || reason === '') return true;
  return typeof reason === 'string' && reason.length <= 200 && !/[\r\n]/.test(reason);
}

// Console commands come from the Console tab input (single line). A `\n` or
// `\r` inside would be executed as an extra command after the intended one
// (e.g. a crafted player name `Notch\nstop` smuggled through `kick ${name}`).
function isSafeConsoleCommand(cmd) {
  return typeof cmd === 'string' && cmd.trim().length > 0 && cmd.length <= 2000 && !/[\r\n]/.test(cmd);
}

// Backup file names must be plain basenames ending in .zip — no directories,
// no traversal, no absolute paths. Without this, `../world/x.zip` still
// passes safeTarget (it stays inside the server folder) but points OUTSIDE
// observerlauncher-backups, letting restore/delete touch arbitrary zips.
function isSafeBackupName(name) {
  if (typeof name !== 'string' || !name || name.length > 255) return false;
  if (!/\.zip$/i.test(name)) return false;
  if (name.includes('/') || name.includes('\\')) return false;
  if (name === '.' || name === '..') return false;
  if (path.basename(name) !== name) return false;
  return true;
}

// Archive entries (zip/tar) must never escape the destination on restore.
// Rejects absolute paths (C:\..., /etc/...), drive-relative paths (C:foo), control chars, and any `..` segment.
function isSafeArchiveEntry(entry) {
  if (typeof entry !== 'string' || !entry || /[\x00-\x1f]/.test(entry)) return false;
  const e = entry.replace(/\\/g, '/');
  if (!e || e === '/' || e === '.') return false;
  if (path.posix.isAbsolute(e) || /^[A-Za-z]:/.test(e)) return false;
  if (e.split('/').includes('..')) return false;
  return true;
}

// World folder names passed to zip/tar must be plain relative dir names —
// a name starting with `-` would otherwise be parsed as a CLI flag, and a
// name with `/` or `..` would archive/restore outside the server folder.
function isSafeWorldName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 255
    && !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..'
    && !name.startsWith('-') && path.basename(name) === name;
}

// True when `rawIp` is an IPv4 or IPv6 loopback, private, link-local, CGNAT, multicast,
// NAT64, discard, or reserved non-public address.
function isPrivateIp(rawIp) {
  const host = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === '::1' || host === '::') return true;
  if (host.includes(':')) {
    // Strip IPv6 zone identifier if present (e.g. fe80::1%eth0)
    const ip6 = host.split('%')[0];
    if (ip6 === '::1' || ip6 === '::') return true;
    // IPv4-mapped IPv6 (::ffff:a.b.c.d or ::ffff:xxxx:xxxx) and NAT64 (64:ff9b:: / 64:ff9b:1::)
    if (ip6.startsWith('::ffff:') || ip6.startsWith('64:ff9b:')) return true;
    // Link-local (fe80::/10) & deprecated site-local (fec0::/10)
    if (/^fe[89abcf][0-9a-f]?:/i.test(ip6)) return true;
    // Unique-local (fc00::/7)
    if (/^f[cd][0-9a-f]{0,2}:/i.test(ip6)) return true;
    // Multicast (ff00::/8) — require ':' so public hostnames starting with 'ff' are not matched
    if (/^ff[0-9a-f]{0,2}:/i.test(ip6)) return true;
    // Discard-Only (100::/64) and expanded unspecified/loopback (0:0:...:0 / 0:0:...:1)
    if (/^0*100::/i.test(ip6)) return true;
    if (/^(?:0+:)+0*1?$/.test(ip6)) return true;
    return false;
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

// SECURITY: download URLs inside a .mrpack come from an untrusted file the user
// opens, and were fetched verbatim — a crafted pack could point at file:// (local
// read) or a private/loopback host (SSRF to the user's router/cloud metadata).
// Only allow http(s) to a public host; reject file:, localhost, and private ranges.
function isSafeDownloadUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false;
  // CurseForge CDN (used for the download URLs its API returns) is a legitimate public host.
  if (host === 'forgecdn.net' || host.endsWith('.forgecdn.net')) return true;
  if (isPrivateIp(host)) return false;
  return true;
}

// SECURITY (v9.0.3 DNS-rebinding SSRF defense): resolve hostname via DNS and verify EVERY
// returned A/AAAA record is a public IP. Blocks domains like 127.0.0.1.nip.io or attacker DNS
// pointing at 169.254.169.254 / LAN / loopback. Injectable `lookupFn` for offline unit tests.
async function assertPublicHost(url, opts = {}) {
  if (!isSafeDownloadUrl(url)) return { ok: false, error: 'Refused: URL is not a safe public http(s) host.' };
  let host;
  try { host = new URL(String(url)).hostname.toLowerCase().replace(/^\[|\]$/g, ''); }
  catch { return { ok: false, error: 'Invalid URL.' }; }
  if (isPrivateIp(host)) return { ok: false, error: 'Refused: target IP is private or loopback.' };
  // Literal public IP needs no DNS lookup.
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':')) return { ok: true };
  const lookup = typeof opts.lookupFn === 'function'
    ? opts.lookupFn
    : (h => dns.promises.lookup(h, { all: true, verbatim: true }));
  let records;
  try {
    records = await lookup(host);
  } catch (e) {
    if (opts.strict) return { ok: false, error: `Could not resolve host "${host}".` };
    return { ok: true, lookupSkipped: true };
  }
  const list = Array.isArray(records) ? records : (records ? [records] : []);
  for (const rec of list) {
    const addr = typeof rec === 'string' ? rec : (rec && rec.address);
    if (addr && isPrivateIp(addr)) {
      return { ok: false, error: `Refused: host "${host}" resolved to non-public address (${addr}).` };
    }
  }
  return { ok: true };
}

// SECURITY: player UUIDs from the renderer are joined into a file path
// (<world>/playerdata/<uuid>.dat). A value with `/`, `\` or `..` could point outside the
// world folder, so require a plain UUID (with or without dashes).
function isSafeUuid(uuid) {
  return typeof uuid === 'string' && /^[0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12}$/.test(uuid.trim());
}

// SECURITY: IP bans interpolate the address into a console command (`ban-ip ${ip}`). Accept only
// a plain IPv4/IPv6 (hex, dots, colons) with no spaces/newlines that could smuggle a second command.
function isSafeIp(ip) {
  if (typeof ip !== 'string') return false;
  const s = ip.trim();
  if (!s || s.length > 45) return false;
  // IPv4: 4 dotted octets.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.split('.').every(o => Number(o) >= 0 && Number(o) <= 255);
  // IPv6: hex groups + colons (allow ::). No newlines/spaces (already excluded by the class).
  if (/^[0-9a-fA-F:]+$/.test(s) && s.includes(':')) {
    if (!/[0-9a-fA-F]/.test(s)) return false;              // reject ':::' (only colons)
    if ((s.match(/::/g) || []).length > 1) return false;   // at most one '::'
    return true;
  }
  return false;
}

// Extract the hostname from an HTTP Host header WITHOUT the naive split(':')[0] trap: an IPv6
// literal arrives as '[::1]:8080', where split(':')[0] yields '[' (wrong). Strip the port first,
// then the surrounding brackets for IPv6. Returns '' when absent.
function hostFromHeader(hostHeader) {
  let h = String(hostHeader || '').trim();
  if (!h) return '';
  if (h.startsWith('[')) { const end = h.indexOf(']'); return end >= 0 ? h.slice(1, end) : h.slice(1); }
  const colon = h.indexOf(':');
  return colon >= 0 ? h.slice(0, colon) : h;
}

// SECURITY (4.4.0): constant-time bearer-token comparison. A naive `a === b` leaks length and (in
// theory) prefix via timing. Hash both sides to a fixed 32-byte digest, then timingSafeEqual — the
// hash also hides the length difference, and timingSafeEqual never throws on equal-length buffers.
function tokenEquals(provided, expected) {
  const a = crypto.createHash('sha256').update(String(provided == null ? '' : provided)).digest();
  const b = crypto.createHash('sha256').update(String(expected == null ? '' : expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

// Extract the token from an Authorization header ('Bearer <token>'), or '' when absent/malformed.
function bearerToken(header) {
  const h = String(header || '');
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

// True ONLY for explicit loopback http(s) URLs (used solely when opts.allowLocalhost is set in tests).
function isLoopbackUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

// Shared JVM arguments validator.
// - strict: true (MCP): blocks argfile (@path), crash-command hooks, native/Java agents, debug/JDWP,
//   and security-manager overrides.
// - strict: false (GUI settings:save): blocks control chars, shell redirections, argfile (@path),
//   and crash-command RCE hooks (-XX:OnError / -XX:OnOutOfMemoryError) while allowing local admins
//   to pass legitimate profilers/agents (-javaagent/-agentlib) from the desktop UI.
const DANGEROUS_JVM_BASE_RE = /(?:^|\s)(?:@|-XX:OnError\b|-XX:OnOutOfMemoryError\b)/i;
const DANGEROUS_JVM_MCP_RE = /(?:^|\s)(?:-javaagent\b|-agentlib\b|-agentpath\b|-Xrunjdwp\b|-Xdebug\b|-Djava\.security\.manager\b)/i;
function isSafeJvmArgs(v, opts = {}) {
  if (typeof v !== 'string' || v.length > 2000) return false;
  if (/[\x00-\x1f\x7f"'<>|]/.test(v)) return false;
  if (DANGEROUS_JVM_BASE_RE.test(v)) return false;
  if (opts.strict !== false) {
    if (DANGEROUS_JVM_MCP_RE.test(v) || /jdwp/i.test(v)) return false;
  }
  return true;
}
function isSafeMcpJvmArgs(v) { return isSafeJvmArgs(v, { strict: true }); }

// Validate executable or user-selected file paths stored in settings (no NUL/control chars).
function isSafeExecPath(p) {
  if (p === '' || p === null || p === undefined) return true;
  return typeof p === 'string' && p.length <= 1024 && !/[\x00-\x1f\x7f]/.test(p);
}

module.exports = {
  isValidPort,
  tokenEquals,
  bearerToken,
  isSafeIp,
  hostFromHeader,
  isSafePlayerName,
  isSafeReason,
  isSafeConsoleCommand,
  isSafeBackupName,
  isSafeArchiveEntry,
  isSafeWorldName,
  isPrivateIp,
  isSafeDownloadUrl,
  isLoopbackUrl,
  assertPublicHost,
  isSafeUuid,
  isSafeJvmArgs,
  isSafeMcpJvmArgs,
  isSafeExecPath,
};
