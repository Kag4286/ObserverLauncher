// remote.js (v3.3.0, Track A - Remote management).
//
// DESIGN GATE (docs/v3.0.0-plan.md): never expose MCP to the internet. The remote API is a SEPARATE
// loopback server with a long-lived token + an IP allowlist and a READ-ONLY-ish subset; write/destroy
// and install are NEVER reachable remotely. The user brings it online with Tailscale (or a tunnel).
//
// R1 (this file, pure helpers): token generation, allowlist parsing + matching, a UI snapshot, and
// the local addresses to show. No network/Electron -> unit-testable. R2 adds the HTTP server.
const crypto = require('crypto');

// Long-lived token (the MCP token is regenerated every launch; this one is NOT, so a remote client is
// configured once). 24 random bytes -> 48 hex chars.
function newRemoteToken() { return crypto.randomBytes(24).toString('hex'); }

// Parse the allowlist setting (comma/space separated) into a clean array. Empty -> [] (allow any).
function parseAllowList(str) {
  return String(str || '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
}

// 8.1.0: parse trusted reverse-proxy / Tailscale MagicDNS hostnames (empty -> [] = loopback/IP only).
// Rejects bare '*' so DNS-rebinding cannot be accidentally opened to arbitrary origins.
function parseAllowedHosts(str) {
  return String(str || '').split(/[\s,]+/)
    .map(s => s.trim().toLowerCase().replace(/:\d+$/, ''))
    .filter(s => s && s !== '*' && /^[a-z0-9*.-]+$/.test(s));
}

function isHostAllowed(hostHdr, bind, allowedHosts) {
  const h = String(hostHdr || '').trim().toLowerCase();
  if (!h) return false;
  const { isSafeIp } = require('./validate.js');
  const b = String(bind || '127.0.0.1').trim().toLowerCase();
  const wildcardBind = b === '0.0.0.0' || b === '::' || b === '';
  if (h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]' || h === b) return true;
  if (wildcardBind && isSafeIp(h)) return true;
  const list = Array.isArray(allowedHosts) ? allowedHosts : parseAllowedHosts(allowedHosts);
  for (const entry of list) {
    if (h === entry) return true;
    if (entry.startsWith('*.') && h.endsWith(entry.slice(1)) && h.length > entry.length - 1) return true;
  }
  return false;
}

function ipv4ToInt(ip) {
  const p = String(ip).split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

// Is `ip` allowed by the allowlist? Empty allow -> true (no restriction). Entries may be an exact IP,
// a wildcard 'a.b.c.*', or CIDR 'a.b.c.d/n'. IPv6 (incl. '::1') matches exactly.
function isIpAllowed(ip, allow) {
  const list = Array.isArray(allow) ? allow : parseAllowList(allow);
  const target = String(ip || '').replace(/^::ffff:/, '');
  if (!list.length) return true;
  if (!target) return false;
  for (const raw of list) {
    const entry = String(raw).trim();
    if (entry === target) return true;
    if (entry.endsWith('.*')) { if (target.startsWith(entry.slice(0, -1))) return true; continue; }
    const m = entry.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);
    if (m) {
      const base = ipv4ToInt(m[1]), t = ipv4ToInt(target), bits = Number(m[2]);
      if (base == null || t == null || bits < 0 || bits > 32) continue;
      const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
      if ((base & mask) === (t & mask)) return true;
    }
  }
  return false;
}

// Snapshot for the UI (never exposes tokens - only whether they are set).
function remoteSnapshot(settings) {
  const s = settings || {};
  return {
    enabled: !!s.remoteEnabled,
    readOnly: s.remoteReadOnly !== false,
    allow: parseAllowList(s.remoteAllow),
    allowedHosts: parseAllowedHosts(s.remoteAllowedHosts),
    port: Number(s.remotePort) || 0,
    bind: String(s.remoteBind || '').trim() || '127.0.0.1',
    tokenSet: !!s.remoteToken,
    viewerTokenSet: !!s.remoteViewerToken,
  };
}

function isTailscaleIp(ip) {
  const n = ipv4ToInt(String(ip || ''));
  if (n == null) return false;
  // Tailscale uses CGNAT 100.64.0.0/10
  return (n & 0xFFC00000) >>> 0 === 0x64400000;
}

// Local addresses a remote client could use (localhost first, then Tailscale, then LAN IPv4s).
function remoteAddresses(port) {
  const out = [`http://127.0.0.1:${port}`];
  const ts = [];
  const lan = [];
  try {
    const { localIPv4s } = require('./network.js');
    for (const ip of localIPv4s() || []) {
      const url = `http://${ip}:${port}`;
      if (isTailscaleIp(ip)) ts.push(url);
      else lan.push(url);
    }
  } catch {}
  return [...out, ...ts, ...lan];
}

function remoteAddressesLabeled(port) {
  return remoteAddresses(port).map(url => {
    let kind = 'lan';
    if (url.includes('://127.0.0.1:')) kind = 'loopback';
    else {
      const m = url.match(/^http:\/\/([^:]+):/);
      if (m && isTailscaleIp(m[1])) kind = 'tailscale';
    }
    return { url, kind };
  });
}

// R2: the loopback HTTP server. Handlers are INJECTED so this is testable without Electron and so
// the caller decides what each read/safe-action does (it wires them to existing tool handlers).
//   opts: { token, allow, readOnly, handlers:{ status, console, players, command }, version }
// Returns { server, port, close() }. Binds 127.0.0.1 ONLY. Never serves write/destroy/install.
const http = require('http');
const { originOk, ipIsLoopback } = require('./http-guard.js');
const fs = require('fs');
const path = require('path');
function createRemoteServer(opts) {
  const o = opts || {};
  const token = String(o.token || '');
  const viewerToken = String(o.viewerToken || '');
  const readOnly = o.readOnly !== false;
  const allow = Array.isArray(o.allow) ? o.allow : parseAllowList(o.allow);
  const h = o.handlers || {};
  const MAX = 64 * 1024;
  const SEC_HEADERS = {
    'content-type': 'application/json',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  };
  const send = (res, code, obj) => { res.writeHead(code, SEC_HEADERS); res.end(JSON.stringify(obj)); };
  // Read + byte-accurate size-cap + JSON-parse a POST body, then hand the payload to cb.
  const readJson = (req, res, cb) => {
    const chunks = []; let bytes = 0; let aborted = false;
    req.on('error', () => { aborted = true; });
    req.on('data', c => {
      if (aborted) return;
      const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
      bytes += buf.length;
      if (bytes > MAX) {
        aborted = true;
        req.pause();
        res.writeHead(413, { ...SEC_HEADERS, connection: 'close' });
        res.end(JSON.stringify({ ok: false, error: 'Request too large.' }), () => { try { req.destroy(); } catch {} });
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (aborted) return;
      const body = Buffer.concat(chunks).toString('utf8');
      let payload; try { payload = JSON.parse(body || '{}'); } catch { return send(res, 400, { ok: false, error: 'bad json' }); }
      cb(payload || {});
    });
  };
  const { isSafeConsoleCommand, tokenEquals, bearerToken } = require('./validate.js');
  // 4.4.0: the Remote web dashboard — three FIXED files, read once at server creation and served
  // from memory. The path is never built from the request (no traversal possible). If the assets are
  // missing (an unpackaged checkout) the GUI routes 404 but the JSON API still works.
  const UI_DIR = path.join(__dirname, '..', 'remote-ui');
  const uiAssets = {};
  const PWA_ICON_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0C0D0F"/><rect x="10" y="10" width="44" height="44" rx="8" fill="#15171B" stroke="#22C55E" stroke-width="3"/><circle cx="32" cy="32" r="10" fill="#22C55E"/></svg>', 'utf8');
  const PWA_MANIFEST = Buffer.from(JSON.stringify({
    name: 'ObserverLauncher Remote',
    short_name: 'Observer',
    start_url: '/',
    display: 'standalone',
    background_color: '#0C0D0F',
    theme_color: '#0C0D0F',
    icons: [{ src: '/ui/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  }), 'utf8');
  try {
    uiAssets['/'] = { type: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(UI_DIR, 'index.html')) };
    uiAssets['/ui'] = uiAssets['/'];
    uiAssets['/ui/style.css'] = { type: 'text/css; charset=utf-8', body: fs.readFileSync(path.join(UI_DIR, 'style.css')) };
    uiAssets['/ui/app.js'] = { type: 'text/javascript; charset=utf-8', body: fs.readFileSync(path.join(UI_DIR, 'app.js')) };
    uiAssets['/manifest.webmanifest'] = { type: 'application/manifest+json; charset=utf-8', body: PWA_MANIFEST };
    uiAssets['/ui/icon.svg'] = { type: 'image/svg+xml', body: PWA_ICON_SVG };
  } catch { /* GUI not available -> API only */ }
  // RATE LIMIT (4.4.0): per client IP, shared token-bucket. The web dashboard polls a few
  // endpoints every few seconds, so the budget must sit well above that (the old 60/min throttled
  // the GUI itself). 300/min still bounds a leaked-token hammer. The bucket is PER SERVER, so it
  // does not share the MCP server's per-tool budget.
  const rateLimited = require('./rate-limit.js').makeRateLimiter(300, 60000);
  // 8.1.0: dedicated brute-force limiter for failed auth (15 attempts / 5 min per IP).
  const authLimited = require('./rate-limit.js').makeRateLimiter(15, 5 * 60 * 1000);
  const allowedHosts = Array.isArray(o.allowedHosts) ? o.allowedHosts : parseAllowedHosts(o.allowedHosts);
  const sseClients = new Set();
  const MAX_SSE_CLIENTS = 10;
  const MAX_SSE_PER_IP = 3;
  const sseHeartbeat = setInterval(() => {
    for (const c of sseClients) { try { c.res.write(': ping\n\n'); } catch { sseClients.delete(c); } }
  }, 20000);
  if (sseHeartbeat.unref) sseHeartbeat.unref();

  const publish = (type, payload) => {
    if (!sseClients.size) return;
    let outPayload = payload || {};
    if (type === 'log' && outPayload && outPayload.text != null) {
      let cleanText = String(outPayload.text).replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/§./g, '');
      try { cleanText = require('./logger.js').scrubSecrets(cleanText); } catch {}
      try { cleanText = require('../mcp/doctor.js').scrubPII(cleanText); } catch {}
      outPayload = { ...outPayload, text: cleanText };
    }
    const frame = `event: ${type}\ndata: ${JSON.stringify(outPayload)}\n\n`;
    const evInst = outPayload && outPayload.instanceId ? String(outPayload.instanceId) : '';
    for (const c of sseClients) {
      if (c.inst && evInst && c.inst !== evInst) continue;
      try { c.res.write(frame); } catch { sseClients.delete(c); }
    }
  };

  const server = http.createServer((req, res) => {
    // SECURITY: reject browser-shaped cross-origin requests up front (localhost CSRF /
    // DNS-rebinding). Shared with prometheus.js via http-guard.originOk().
    if (!originOk(req)) { res.writeHead(403); return res.end('forbidden'); }
    const hostHdr = require('./validate.js').hostFromHeader(req.headers['host']);
    const bind = String(o.bind || '127.0.0.1');
    if (!isHostAllowed(hostHdr, bind, allowedHosts)) { res.writeHead(403); return res.end('forbidden'); }
    const ip = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
    // SECURITY: the IP allowlist applies to EVERYTHING below this line, including /health and assets.
    if (!isIpAllowed(ip, allow)) return send(res, 403, { ok: false, error: 'IP not allowed.' });
    let url;
    try { url = new URL(req.url || '/', 'http://127.0.0.1'); }
    catch { return send(res, 400, { ok: false, error: 'Bad request.' }); }
    // /health is unauthenticated liveness (strip query string so /health?x=1 works).
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, uptime: Math.round(process.uptime()), version: o.version || 'dev' });
    // Serve the dashboard's fixed assets (query-safe pathname matching).
    if (req.method === 'GET' && uiAssets[url.pathname]) {
      const a = uiAssets[url.pathname];
      res.writeHead(200, {
        'content-type': a.type,
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
        'permissions-policy': 'camera=(), microphone=(), geolocation=()',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
      });
      return res.end(a.body);
    }
    const auth = req.headers['authorization'] || '';
    if (!token && !viewerToken) return send(res, 401, { ok: false, error: 'unauthorized' });
    // SECURITY: enforce lockout BEFORE comparing tokens so brute-force guesses are blocked even if lucky.
    if (authLimited.isLimited(ip)) return send(res, 429, { ok: false, error: 'Too many failed authentication attempts.' });
    const presented = bearerToken(auth);
    const isAdmin = !!(token && tokenEquals(presented, token));
    const isViewer = !isAdmin && !!(viewerToken && tokenEquals(presented, viewerToken));
    if (!isAdmin && !isViewer) {
      if (authLimited(ip)) {
        try { require('./logger.js').warn('remote', `IP ${ip} locked out after repeated failed auth attempts`); } catch {}
        return send(res, 429, { ok: false, error: 'Too many failed authentication attempts.' });
      }
      return send(res, 401, { ok: false, error: 'unauthorized' });
    }
    const role = isAdmin ? 'admin' : 'viewer';
    const effectiveReadOnly = readOnly || role !== 'admin';
    // SECURITY: only an Admin token resets the auth lockout — otherwise a Viewer token holder
    // could interleave 14 wrong Admin guesses with 1 valid Viewer call forever.
    if (isAdmin) authLimited.reset(ip);
    if (rateLimited(ip)) return send(res, 429, { ok: false, error: 'Too many requests.' });
    const inst = url.searchParams.get('instance') || '';
    const run = async fn => {
      try { const r = await fn(); send(res, 200, { ok: true, data: r }); }
      catch (e) {
        try { if (typeof o.onError === 'function') o.onError(e); else require('./logger.js').error('remote', url.pathname, e); } catch {}
        send(res, 500, { ok: false, error: 'Internal error.' });
      }
    };
    if (req.method === 'GET' && url.pathname === '/ui/config') {
      return send(res, 200, {
        ok: true,
        data: {
          readOnly: effectiveReadOnly,
          role,
          features: {
            properties: typeof h.properties === 'function',
            content: typeof h.content === 'function',
            backupsDownload: role === 'admin' && typeof h.backupFile === 'function',
            backupRestore: !effectiveReadOnly,
          },
        },
      });
    }
    if (req.method === 'GET' && url.pathname === '/events') {
      if (sseClients.size >= MAX_SSE_CLIENTS) return send(res, 503, { ok: false, error: 'Too many live stream clients.' });
      let perIp = 0;
      for (const c of sseClients) { if (c.ip === ip) perIp++; }
      if (perIp >= MAX_SSE_PER_IP) return send(res, 429, { ok: false, error: 'Too many live stream connections from this IP.' });
      if (typeof req.setTimeout === 'function') req.setTimeout(0);
      if (typeof res.setTimeout === 'function') res.setTimeout(0);
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-content-type-options': 'nosniff',
        'connection': 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write('retry: 3000\n: connected\n\n');
      const client = { res, inst, ip };
      sseClients.add(client);
      const drop = () => { sseClients.delete(client); };
      req.on('close', drop);
      res.on('close', drop);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/instances') return run(() => h.instances && h.instances());
    if (req.method === 'GET' && url.pathname === '/status') return run(() => h.status && h.status(inst));
    if (req.method === 'GET' && url.pathname === '/metrics') return run(() => h.metrics && h.metrics(inst));
    if (req.method === 'GET' && url.pathname === '/backups') return run(() => h.backups && h.backups(inst));
    if (req.method === 'GET' && url.pathname === '/backups/download') {
      if (role !== 'admin') return send(res, 403, { ok: false, error: 'Admin token required to download backups.' });
      if (!h.backupFile) return send(res, 501, { ok: false, error: 'backup download not supported.' });
      const name = String(url.searchParams.get('name') || '').trim();
      Promise.resolve(h.backupFile(name, inst)).then(info => {
        if (!info || !info.ok || !info.filePath) return send(res, 404, { ok: false, error: (info && info.error) || 'Backup not found.' });
        let lst;
        try { lst = fs.lstatSync(info.filePath); } catch { return send(res, 404, { ok: false, error: 'Backup not found.' }); }
        if (lst.isSymbolicLink() || !lst.isFile()) return send(res, 403, { ok: false, error: 'Refused: invalid backup file.' });
        const safeName = path.basename(info.filePath).replace(/["\r\n\\]/g, '_');
        res.writeHead(200, {
          ...SEC_HEADERS,
          'content-type': 'application/zip',
          'content-length': String(lst.size),
          'content-disposition': `attachment; filename="${safeName}"`,
        });
        const rs = fs.createReadStream(info.filePath);
        rs.on('error', () => { try { res.destroy(); } catch {} });
        rs.pipe(res);
      }).catch(() => send(res, 500, { ok: false, error: 'Could not read backup.' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/console') return run(() => h.console && h.console(Math.max(1, Math.min(1000, Number(url.searchParams.get('lines')) || 200)), inst));
    if (req.method === 'GET' && url.pathname === '/console/download') {
      if (!h.console) return send(res, 501, { ok: false, error: 'console not supported.' });
      Promise.resolve(h.console(2000, inst)).then(r => {
        const lines = (r && r.result && Array.isArray(r.result.lines)) ? r.result.lines : [];
        const body = lines.join('\n') + '\n';
        res.writeHead(200, {
          'content-type': 'text/plain; charset=utf-8',
          'content-disposition': 'attachment; filename="server-console.txt"',
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        });
        res.end(body);
      }).catch(() => send(res, 500, { ok: false, error: 'Could not export console.' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/players') return run(() => h.players && h.players(inst));
    if (req.method === 'GET' && url.pathname === '/properties') return run(() => h.properties && h.properties(inst));
    if (req.method === 'POST' && url.pathname === '/properties') {
      if (effectiveReadOnly) return send(res, 403, { ok: false, error: role === 'viewer' ? 'Viewer token is read-only.' : 'Remote is in read-only mode.' });
      if (!h.setProperties) return send(res, 501, { ok: false, error: 'properties edit not supported.' });
      return readJson(req, res, (payload) => {
        const targetInst = String(payload.instance || url.searchParams.get('instance') || '');
        const changes = (payload && payload.changes && typeof payload.changes === 'object') ? payload.changes : {};
        run(() => h.setProperties(changes, targetInst));
      });
    }
    if (req.method === 'GET' && url.pathname === '/content') return run(() => h.content && h.content(inst));
    if (req.method === 'GET' && url.pathname === '/content/updates') return run(() => h.contentUpdates && h.contentUpdates(inst));
    // Safe server ACTIONS (start/stop/restart/kick/op/deop/gamemode/backup/whitelist/ban/restore/delete). Gated by !effectiveReadOnly.
    if (req.method === 'POST' && url.pathname === '/action') {
      if (effectiveReadOnly) return send(res, 403, { ok: false, error: role === 'viewer' ? 'Viewer token is read-only.' : 'Remote is in read-only mode.' });
      return readJson(req, res, (payload) => {
        const action = String(payload.action || '').trim();
        if (!h.action) return send(res, 501, { ok: false, error: 'action not supported.' });
        const targetInst = String(payload.instance || url.searchParams.get('instance') || '');
        const name = payload.name == null ? '' : String(payload.name);
        const reason = payload.reason == null ? '' : String(payload.reason);
        const mode = payload.mode == null ? '' : String(payload.mode);
        run(() => h.action(action, { instance: targetInst, name, reason, mode }));
      });
    }
    if (req.method === 'POST' && url.pathname === '/command') {
      if (effectiveReadOnly) return send(res, 403, { ok: false, error: role === 'viewer' ? 'Viewer token is read-only.' : 'Remote is in read-only mode.' });
      return readJson(req, res, (payload) => {
        const cmd = String(payload.command == null ? '' : payload.command);
        if (!isSafeConsoleCommand(cmd)) return send(res, 400, { ok: false, error: 'Command must be single-line, max 2000 characters.' });
        const targetInst = String(payload.instance || url.searchParams.get('instance') || '');
        if (!h.command) return send(res, 501, { ok: false, error: 'command not supported.' });
        run(() => h.command(cmd, targetInst));
      });
    }
    return send(res, 404, { ok: false, error: 'not found' });
  });
  server.requestTimeout = 15000;
  return {
    server,
    port: () => (server.address() && server.address().port) || 0,
    publish,
    clientCount: () => sseClients.size,
    listen: () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(Number(o.port) || 0, String(o.bind || '127.0.0.1'), () => resolve(server.address().port)); }),
    close: () => {
      clearInterval(sseHeartbeat);
      for (const c of sseClients) { try { c.res.end(); } catch {} }
      sseClients.clear();
      try { server.close(); } catch {}
      try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch {}
    },
  };
}

// R2 lifecycle: build + start the loopback server from settings, wire handlers to EXISTING tool
// handlers (read-only subset) and gate /command on remoteReadOnly. Stores the server on ctx (a plain
// global property - NOT per-instance). Returns { port } or null when disabled.
async function startRemote(ctx) {
  const { loadSettings, saveSettings } = require('./settings.js');
  let s; try { s = loadSettings(); } catch { s = {}; }
  if (!s.remoteEnabled) return null;
  let token = s.remoteToken;
  if (!token) { token = newRemoteToken(); try { const cur = loadSettings(); cur.remoteToken = token; saveSettings(cur); } catch {} }
  const { getTool } = require('../mcp/tools.js');
  const { resolveInstanceId, listInstances } = require('./settings.js');
  // Resolve an optional remote instance arg to a real id. Empty -> the active instance. An unknown
  // id returns null so the handler reports a clear error instead of silently targeting the wrong one.
  const resolveInst = (instanceId) => {
    const raw = String(instanceId || '').trim();
    if (!raw) return ctx.activeInstanceId;
    return resolveInstanceId(raw);
  };
  const call = async (name, args, instanceId) => {
    const tool = getTool(name);
    if (!tool) return { ok: false, error: 'tool missing: ' + name };
    const runId = resolveInst(instanceId);
    if (!runId) return { ok: false, error: `Unknown instance "${instanceId}".` };
    return await ctx.runInInstance(runId, () => tool.handler(ctx, args || {}));
  };
  const srv = createRemoteServer({
    token,
    viewerToken: String(s.remoteViewerToken || ''),
    allow: parseAllowList(s.remoteAllow),
    allowedHosts: parseAllowedHosts(s.remoteAllowedHosts),
    readOnly: s.remoteReadOnly !== false,
    port: Number(s.remotePort) || 0,
    // Bind 127.0.0.1 by default. A power user may set remoteBind to a Tailscale IP (100.x) or
    // 0.0.0.0 to skip a proxy — that is their explicit choice in Advanced settings.
    bind: String(s.remoteBind || '').trim() || '127.0.0.1',
    version: (() => { try { return require('../../package.json').version; } catch { return 'dev'; } })(),
    // 4.4.0: log handler failures server-side instead of returning the raw message to the client.
    // Throttle repeated identical messages (a polling client could otherwise spam the log).
    onError: (() => {
      const seen = new Map();
      return (e) => {
        let msg = e?.message || String(e);
        try { msg = require('./logger.js').scrubSecrets(msg); } catch {}
        const now = Date.now();
        if ((seen.get(msg) || 0) > now - 30000) return;
        seen.set(msg, now);
        try { ctx.appendLog('Remote handler error: ' + msg, 'error'); } catch {}
      };
    })(),
    handlers: {
      instances: () => listInstances(),
      status: (inst) => call('get_status', {}, inst),
      metrics: async (inst) => {
        const runId = resolveInst(inst);
        if (!runId) return { ok: false, error: `Unknown instance "${inst}".` };
        return await ctx.runInInstance(runId, () => {
          const hist = Array.isArray(ctx.metricsHistory) ? ctx.metricsHistory.slice(-20) : [];
          const last = hist[hist.length - 1] || {};
          const { loadSettingsFor } = require('./settings.js');
          const cfg = loadSettingsFor(runId) || {};
          return {
            ok: true,
            result: {
              status: ctx.serverStatus || 'stopped',
              running: ctx.serverStatus !== 'stopped',
              startedAt: ctx.startedAt || 0,
              tps: ctx.live?.tps ?? last.tps ?? null,
              mspt: ctx.live?.mspt ?? last.mspt ?? null,
              cpu: last.cpu ?? null,
              ram: last.ram ?? null,
              memoryMaxMb: (Number(cfg.memoryMax) || 4) * 1024,
              history: hist,
            },
          };
        });
      },
      backups: async (inst) => {
        const runId = resolveInst(inst);
        if (!runId) return { ok: false, error: `Unknown instance "${inst}".` };
        return await ctx.runInInstance(runId, () => {
          const f = ctx.currentServerPath ? require('./server-files.js').serverFiles(ctx.currentServerPath) : {};
          return { ok: true, result: { worlds: f.worlds || [], dimensions: f.worldDimensions || [], backups: f.backups || [] } };
        });
      },
      backupFile: async (name, inst) => {
        const runId = resolveInst(inst);
        if (!runId) return { ok: false, error: `Unknown instance "${inst}".` };
        return await ctx.runInInstance(runId, () => {
          const { resolveBackupFile } = require('./backups.js');
          const filePath = resolveBackupFile(ctx, name);
          if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'Backup not found.' };
          return { ok: true, filePath };
        });
      },
      console: async (n, inst) => {
        const r = await call('read_console', { lines: n }, inst);
        if (r && r.ok && r.result && Array.isArray(r.result.lines)) {
          r.result.lines = r.result.lines.map(l => String(l).replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/§./g, ''));
        }
        return r;
      },
      players: (inst) => call('list_players', {}, inst),
      properties: (inst) => call('get_properties', {}, inst),
      setProperties: async (changes, inst) => {
        const runId = resolveInst(inst);
        if (!runId) return { ok: false, error: `Unknown instance "${inst}".` };
        const { SECRET_KEY_RE, propertyValueError } = require('../mcp/doctor.js');
        const entries = Object.entries(changes || {}).slice(0, 40);
        if (!entries.length) return { ok: false, error: 'No property changes provided.' };
        for (const [k, v] of entries) {
          if (SECRET_KEY_RE.test(k)) return { ok: false, error: `Refused: "${k}" is a protected secret key.` };
          const bad = propertyValueError(k, String(v ?? ''));
          if (bad) return { ok: false, error: bad };
        }
        return await ctx.runInInstance(runId, async () => {
          const applied = [];
          for (const [k, v] of entries) {
            const r = await call('set_property', { key: k, value: String(v ?? '') }, runId);
            if (!r || r.ok === false) return r || { ok: false, error: `Failed to set ${k}.` };
            applied.push(k);
          }
          return { ok: true, result: { applied } };
        });
      },
      content: async (inst) => {
        const runId = resolveInst(inst);
        if (!runId) return { ok: false, error: `Unknown instance "${inst}".` };
        return await ctx.runInInstance(runId, () => {
          const sf = require('./server-files.js').serverFiles;
          const f = ctx.currentServerPath ? sf(ctx.currentServerPath) : {};
          return { ok: true, result: { target: f.target || {}, plugins: f.plugins || [], mods: f.mods || [], datapacks: f.datapacks || [] } };
        });
      },
      contentUpdates: async (inst) => call('check_updates', {}, inst),
      command: async (c, inst) => {
        const runId = resolveInst(inst);
        if (!runId) return { ok: false, error: `Unknown instance "${inst}".` };
        const { sendConsoleCommand } = require('./server-lifecycle.js');
        return await ctx.runInInstance(runId, () => sendConsoleCommand(ctx, String(c)));
      },
      // Safe server ACTIONS (start/stop/restart/kick/op/deop/gamemode/backup/whitelist/ban/restore/delete).
      action: async (action, opts) => {
        const a = String(action || '').trim().toLowerCase();
        const runId = resolveInst(opts && opts.instance);
        if (!runId) return { ok: false, error: `Unknown instance "${opts && opts.instance}".` };
        const parsePlayerArgs = (input) => {
          const name = String((input && input.name) || '').trim();
          const reason = String((input && input.reason) || '').trim();
          const { isSafePlayerName, isSafeReason } = require('./validate.js');
          if (!isSafePlayerName(name)) return { error: 'Invalid player name.' };
          if (reason && !isSafeReason(reason)) return { error: 'Invalid reason.' };
          return { name, reason };
        };
        if (a === 'kick') {
          const pa = parsePlayerArgs(opts);
          if (pa.error) return { ok: false, error: pa.error };
          const { sendConsoleCommand } = require('./server-lifecycle.js');
          const cmd = pa.reason ? `kick ${pa.name} ${pa.reason}` : `kick ${pa.name}`;
          const r = await ctx.runInInstance(runId, () => sendConsoleCommand(ctx, cmd));
          return { ok: true, result: r && r.ok === false ? r : { kicked: pa.name, reason: pa.reason || null } };
        }
        if (a === 'gamemode') {
          const pa = parsePlayerArgs({ name: opts && opts.name });
          if (pa.error) return { ok: false, error: pa.error };
          const mode = String((opts && opts.mode) || '').trim().toLowerCase();
          if (!['survival', 'creative', 'adventure', 'spectator'].includes(mode)) return { ok: false, error: 'Invalid gamemode.' };
          const { sendConsoleCommand } = require('./server-lifecycle.js');
          const r = await ctx.runInInstance(runId, () => sendConsoleCommand(ctx, `gamemode ${mode} ${pa.name}`));
          return { ok: true, result: r && r.ok === false ? r : { player: pa.name, mode } };
        }
        const redactFilesProps = (res) => {
          if (!res || !res.files || !res.files.properties) return res;
          const { SECRET_KEY_RE } = require('../mcp/doctor.js');
          const cleanProps = { ...res.files.properties };
          for (const k of Object.keys(cleanProps)) {
            if (SECRET_KEY_RE.test(k)) cleanProps[k] = '[redacted]';
          }
          return { ...res, files: { ...res.files, properties: cleanProps } };
        };
        if (a === 'op' || a === 'deop' || a === 'whitelist_add' || a === 'whitelist_remove' || a === 'ban' || a === 'unban') {
          const pa = parsePlayerArgs(opts);
          if (pa.error) return { ok: false, error: pa.error };
          const players = require('./players.js');
          const r = await ctx.runInInstance(runId, () => {
            if (a === 'op' || a === 'deop') return players.opToggle(ctx, { name: pa.name, op: a === 'op' });
            if (a === 'whitelist_add') return players.whitelistToggle(ctx, { name: pa.name, add: true });
            if (a === 'whitelist_remove') return players.whitelistToggle(ctx, { name: pa.name, add: false });
            return players.banToggle(ctx, { name: pa.name, ban: a === 'ban', reason: pa.reason || undefined });
          });
          return redactFilesProps(r);
        }
        if (a === 'backup' || a === 'backup_full') {
          const { createBackupInternal } = require('./backups.js');
          const r = await ctx.runInInstance(runId, () => createBackupInternal(ctx, { reason: 'remote', scope: a === 'backup_full' ? 'full' : 'world' }));
          return redactFilesProps(r);
        }
        if (a === 'backup_restore') {
          const name = String((opts && opts.name) || '').trim();
          const { resolveBackupFile, restoreBackupSafe } = require('./backups.js');
          return await ctx.runInInstance(runId, async () => {
            if (ctx.serverProcess || ctx.serverStatus !== 'stopped') return { ok: false, error: 'Stop the server before restoring a backup.' };
            if (ctx.backupInProgress) return { ok: false, error: 'A backup is currently in progress.' };
            const bp = resolveBackupFile(ctx, name);
            if (!bp || !fs.existsSync(bp)) return { ok: false, error: 'Backup not found.' };
            return await restoreBackupSafe({ destPath: ctx.currentServerPath, zipPath: bp });
          });
        }
        if (a === 'backup_delete') {
          const name = String((opts && opts.name) || '').trim();
          const { resolveBackupFile } = require('./backups.js');
          return await ctx.runInInstance(runId, () => {
            if (ctx.backupInProgress) return { ok: false, error: 'A backup is currently in progress.' };
            const bp = resolveBackupFile(ctx, name);
            if (!bp || !fs.existsSync(bp)) return { ok: false, error: 'Backup not found.' };
            let lst;
            try { lst = fs.lstatSync(bp); } catch { return { ok: false, error: 'Backup not found.' }; }
            if (lst.isSymbolicLink() || !lst.isFile()) return { ok: false, error: 'Refused: invalid backup file.' };
            fs.unlinkSync(bp);
            return { ok: true, deleted: name };
          });
        }
        const { startServerInternal, requestStop, forceStopServer } = require('./server-lifecycle.js');
        const { loadSettingsFor } = require('./settings.js');
        if (a === 'start') {
          return await ctx.runInInstance(runId, () => startServerInternal(ctx, loadSettingsFor(runId)));
        }
        if (a === 'stop') {
          return await ctx.runInInstance(runId, () => requestStop(ctx));
        }
        if (a === 'force_stop') {
          return await ctx.runInInstance(runId, () => forceStopServer(ctx));
        }
        if (a === 'restart') {
          return await ctx.runInInstance(runId, () => requestStop(ctx, loadSettingsFor(runId)));
        }
        return { ok: false, error: 'Unknown action. Allowed: start, stop, force_stop, restart, kick, op, deop, gamemode, backup, backup_full, backup_restore, backup_delete, whitelist_add, whitelist_remove, ban, unban.' };
      },
    },
  });
  stopRemote(ctx);
  const port = await srv.listen();
  if (ctx.remoteListeners instanceof Set) {
    ctx._remoteSseHandler = (type, payload) => srv.publish(type, payload);
    ctx.remoteListeners.add(ctx._remoteSseHandler);
  }
  ctx.remoteServer = srv; ctx.remotePort = port;
  return { port };
}
function stopRemote(ctx) {
  if (ctx.remoteListeners instanceof Set && ctx._remoteSseHandler) {
    ctx.remoteListeners.delete(ctx._remoteSseHandler);
    ctx._remoteSseHandler = null;
  }
  try { if (ctx.remoteServer) ctx.remoteServer.close(); } catch {}
  ctx.remoteServer = null; ctx.remotePort = 0;
}

module.exports = { newRemoteToken, parseAllowList, parseAllowedHosts, isHostAllowed, ipv4ToInt, isIpAllowed, isTailscaleIp, remoteSnapshot, remoteAddresses, remoteAddressesLabeled, createRemoteServer, startRemote, stopRemote };
