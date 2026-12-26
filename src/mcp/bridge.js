#!/usr/bin/env node
// MCP bridge — a tiny stdio MCP server that forwards tool calls to a running
// ObserverLauncher instance over loopback HTTP.
//
// Why not @modelcontextprotocol/sdk? The MCP stdio surface we need is three JSON-RPC
// methods (initialize, tools/list, tools/call) plus one notification. Implementing them
// directly keeps the bridge dependency-free, so it runs from the packaged app without a
// node_modules bundle and never breaks on an SDK release.
//
// Flow:
//   MCP client (Claude Desktop, Cursor, …) --stdio--> this script --HTTP--> Electron app
//
// The app writes userData/mcp-bridge.json = { port, token } on launch and removes it on quit.
// We read that file to discover the app. If it's missing, the app isn't running (or MCP is off).
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

// A per-bridge-process id so the app can rate-limit PER CLIENT rather than globally per tool: two
// MCP clients (two bridge processes) get their own 60/min buckets instead of sharing one.
const CLIENT_ID = require('crypto').randomBytes(8).toString('hex');

// Resolve the bridge config. The app passes its userData dir in OBSERVER_MCP_USERDATA when it
// generates the launcher script; otherwise fall back to the usual per-OS location.
function bridgeConfigPath() {
  const ud = process.env.OBSERVER_MCP_USERDATA;
  if (ud) return path.join(ud, 'mcp-bridge.json');
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'ObserverLauncher', 'mcp-bridge.json');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'ObserverLauncher', 'mcp-bridge.json');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'ObserverLauncher', 'mcp-bridge.json');
}

function readConfig() {
  try {
    const cfgPath = bridgeConfigPath();
    const stat = fs.statSync(cfgPath);
    if (!stat.isFile() || stat.size > 4096) return null;
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const cfg = JSON.parse(raw);
    if (!cfg || typeof cfg.port !== 'number' || cfg.port <= 0 || cfg.port >= 65536) return null;
    if (typeof cfg.token !== 'string' || !cfg.token || cfg.token.length > 256) return null;
    if (cfg.pid && typeof cfg.pid === 'number') {
      try {
        process.kill(cfg.pid, 0);
      } catch (e) {
        if (e && e.code === 'ESRCH') {
          try { fs.rmSync(cfgPath, { force: true }); } catch {}
          return null;
        }
      }
    }
    return cfg;
  } catch { return null; }
}

// Guidance sent to the MCP client at initialize time. This is how the AI learns it is talking to a
// Minecraft server MANAGER: what it can read freely, that write/destroy need GUI approval, and the
// doctor workflow to follow when something is wrong.
const INSTRUCTIONS = [
  'You are connected to ObserverLauncher, a desktop launcher that manages one or MORE local Minecraft server instances on the user\'s PC.',
  'MULTI-INSTANCE: call list_instances FIRST to see every instance (id, name, serverPath, status). Most tools act on the ACTIVE instance; pass an optional "instance" id to target a specific one. get_instance_snapshot reads any instance\'s state (status/console/metrics/java/files) WITHOUT switching - prefer it over select_instance when you only need to inspect a background server.',
  'SETTINGS/SCHEDULE tools (get_settings, set_setting, get_schedule, set_schedule) also honour the "instance" arg: they read/write that instance\'s per-instance keys.',
  'READ tools are free: use them to inspect status, console, players, files, world and performance before acting.',
  'RESOURCES: prefer resources/list + resources/read for polling-free context (observer://server/status, /properties, /console, /diagnosis, observer://metrics/history, /console/tail, /world/players, /instances, observer://guides/mod-stacks). RESOURCE TEMPLATES (resources/templates/list): build observer://instance/{id}/status|console|metrics for ONE instance, and observer://file/{path} to read a server file. SUBSCRIBE with resources/subscribe to get notifications/resources/updated when a resource changes, instead of polling with tools.',
  'PROMPTS: prompts/list exposes ready-made workflows (diagnose_server, optimize_for_ram, explain_last_crash, set_up_paper_for_players, audit_mods, safe_modpack_install, design_modpack). When the user picks one, prompts/get returns the exact message list to follow.',
  'MOD & MODPACK CURATION: read observer://guides/mod-stacks (or use design_modpack) before recommending mods. search_marketplace inherits the active server MC version, loader and default kind (mod vs plugin) when omitted. Pass excludeClientOnly:true when filtering server mods, install approved items with install_from_market, and run doctor_report afterwards to verify compatibility.',
  'WRITE tools change the server and require GUI approval unless the user enabled auto-allow-write; DESTROY tools always ask.',
  'WORKFLOW when something is wrong: call doctor_report (one-shot) or diagnose_server + analyze_console; each check returns a level (ok/warn/error) and a concrete fix.',
  'SAFE CHANGE: prefer safe_restart (backs up, stops, and restarts with confirmation) or create_backup before destructive edits.',
  'You cannot set the server folder over MCP - that is GUI-only. Add/remove instances in the GUI.',
].join('\n');

// 5.1.0: per-tool timeout so a WEDGED app can never hang an MCP client forever (callApp had NO
// timeout). Three buckets by how long the work legitimately takes:
//   READ  30s  - cheap state reads (status, console, lists, diagnosis)
//   WRITE 120s - file/config writes, backups, player edits, single installs
//   BUILD 600s - things that spawn a JVM / compile / download a modpack or runtime (can run minutes)
const BUILD_TOOLS = new Set([
  'install_from_market', 'update_content', 'apply_fix',
  'start_server', 'safe_restart', 'create_instance', 'create_backup', 'restore_backup',
]);
function timeoutForTool(tool) {
  const n = String(tool || '');
  if (BUILD_TOOLS.has(n)) return 600000;
  if (/^(get_|list_|read_|search_|check_|diagnose_|analyze_)/.test(n) || n === 'doctor_report' || n === 'propose_fix' || n === 'validate_datapack') return 30000;
  return 120000;
}

// Forward one tool call to the app. Resolves a tool result object {ok,result|error}.
function callApp(tool, args) {
  return new Promise(resolve => {
    const cfg = readConfig();
    if (!cfg || !cfg.port || !cfg.token) {
      return resolve({ ok: false, error: 'ObserverLauncher is not running, or the MCP integration is turned off in its Settings.' });
    }
    const body = JSON.stringify({ tool, args: args || {} });
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const req = http.request({
      host: '127.0.0.1', port: cfg.port, path: '/rpc', method: 'POST',
      headers: { 'content-type': 'application/json', 'authorization': 'Bearer ' + cfg.token, 'x-ob-client': CLIENT_ID, 'content-length': Buffer.byteLength(body) },
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { done(JSON.parse(data || '{}')); }
        catch { done({ ok: false, error: 'Bad response from the app.' }); }
      });
    });
    // 5.1.0: a hard ceiling per tool. On timeout, destroy the socket and return a clean error instead
    // of hanging the client. (The tool may still be running in the app; the caller can retry/inspect.)
    req.setTimeout(timeoutForTool(tool), () => { try { req.destroy(); } catch {} done({ ok: false, error: 'Timed out waiting for ObserverLauncher (the operation may still be running in the app - check the Console tab).' }); });
    req.on('error', e => done({ ok: false, error: 'Could not reach ObserverLauncher: ' + (e?.message || e) }));
    req.write(body); req.end();
  });
}

// GET a resource body from the app (resources/read). Returns {text} or null on any failure.
const MAX_RESOURCE_BYTES = 4 * 1024 * 1024;
function fetchResource(uri) {
  return new Promise(resolve => {
    const cfg = readConfig();
    if (!cfg || !cfg.port || !cfg.token) return resolve(null);
    const req = http.request({ host: '127.0.0.1', port: cfg.port, path: '/resource?uri=' + encodeURIComponent(uri), method: 'GET', headers: { authorization: 'Bearer ' + cfg.token, 'x-ob-client': CLIENT_ID } }, res => {
      let data = '';
      let overflow = false;
      res.on('data', c => {
        if (overflow) return;
        data += c;
        if (Buffer.byteLength(data, 'utf8') > MAX_RESOURCE_BYTES) {
          overflow = true;
          try { req.destroy(); } catch {}
          resolve(null);
        }
      });
      res.on('end', () => { if (!overflow) { try { resolve(JSON.parse(data)); } catch { resolve(null); } } });
    });
    req.setTimeout(5000, () => { try { req.destroy(); } catch {} resolve(null); });
    req.on('error', () => resolve(null));
    req.end();
  });
}
// Resource list is owned by the app (src/mcp/resources.js) and fetched over HTTP, so the bridge
// does not carry a duplicate copy that could drift (the no-dup guard rejects the duplication).

const RESOURCE_POLL_MS = 5000;
const MAX_SUBSCRIPTIONS = 20;
const MAX_SUB_CONSECUTIVE_FAILS = 5;
const ALLOWED_SUB_PREFIX = /^(?:observer:\/\/|ui:\/\/observerlauncher\/)/;
const subscriptions = new Map(); // uri -> { hash, fails }
let subTimer = null;
function hashStr(s) { const crypto = require('crypto'); return crypto.createHash('sha1').update(String(s)).digest('hex'); }
async function pollSubscriptions() {
  for (const [uri, rec] of [...subscriptions.entries()]) {
    let body;
    try { body = await fetchResource(uri); } catch { body = null; }
    if (!body || !body.ok) {
      rec.fails = (rec.fails || 0) + 1;
      if (rec.fails >= MAX_SUB_CONSECUTIVE_FAILS) subscriptions.delete(uri);
      continue;
    }
    rec.fails = 0;
    const text = typeof body.text === 'string' ? body.text : JSON.stringify(body.data ?? body);
    const h = hashStr(text);
    if (rec.hash && rec.hash !== h) write({ jsonrpc: '2.0', method: 'notifications/resources/updated', params: { uri } });
    rec.hash = h;
  }
  if (subscriptions.size === 0 && subTimer) { clearInterval(subTimer); subTimer = null; }
}
function startSubPolling() {
  if (subTimer) return;
  subTimer = setInterval(() => { pollSubscriptions().catch(() => {}); }, RESOURCE_POLL_MS);
  if (subTimer.unref) subTimer.unref();
}

// GET the real tool list (with full inputSchema) from the app. Falls back to the static
// name/description list if the app isn't reachable, so tools/list still answers — the actual
// call will then explain that the app is off.
function fetchToolsFromApp() {
  return new Promise(resolve => {
    const cfg = readConfig();
    if (!cfg || !cfg.port || !cfg.token) return resolve(null);
    const req = http.request({ host: '127.0.0.1', port: cfg.port, path: '/tools', method: 'GET', headers: { authorization: 'Bearer ' + cfg.token, 'x-ob-client': CLIENT_ID } }, res => {
      let data = ''; res.on('data', c => data += c);
      res.on('end', () => { try { const j = JSON.parse(data); resolve(Array.isArray(j.tools) ? j.tools : null); } catch { resolve(null); } });
    });
    // TIMEOUT: if the app is wedged, do not hang tools/list forever — fall back to the static list.
    req.setTimeout(4000, () => { try { req.destroy(); } catch {} resolve(null); });
    req.on('error', () => resolve(null));
    req.end();
  });
}
// v5.0.0: fetch the prompt list / a built prompt / the resource templates from the app. The bridge
// is extracted standalone (no require of app modules), so it always talks to the app over HTTP.
function fetchJsonPath(pathQ, timeoutMs) {
  return new Promise(resolve => {
    const cfg = readConfig();
    if (!cfg || !cfg.port || !cfg.token) return resolve(null);
    const req = http.request({ host: '127.0.0.1', port: cfg.port, path: pathQ, method: 'GET', headers: { authorization: 'Bearer ' + cfg.token, 'x-ob-client': CLIENT_ID } }, res => {
      let data = ''; res.on('data', c => data += c);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve(null); } });
    });
    req.setTimeout(timeoutMs || 4000, () => { try { req.destroy(); } catch {} resolve(null); });
    req.on('error', () => resolve(null));
    req.end();
  });
}

let cachedTools = null;
let cachedAt = 0;
async function fetchTools() {
  if (cachedTools && Date.now() - cachedAt < 5000) return cachedTools;
  const fromApp = await fetchToolsFromApp();
  cachedTools = fromApp || STATIC_TOOLS;
  cachedAt = Date.now();
  return cachedTools;
}

// Offline fallback tool list (name + description only). Used ONLY when the app is unreachable —
// at that point every call fails with "app not running", so a full inputSchema would be
// misleading anyway. When the app IS running, fetchTools() pulls the real schemas via GET /tools.
// Kept in sync with src/mcp/tools.js by hand (names + descriptions only).
// IMPORTANT: this list must stay complete and in sync with src/mcp/tools.js. A previous version
// drifted (missing settings/schedule/java/player/audit tools), so an offline tools/list lied.
// Order matches tools.js. Names + descriptions only (no schema needed offline).
const STATIC_TOOLS = [
  ['get_status', 'Server status, folder, jar, software and Java info.'],
  ['start_server', 'Start the server.'],
  ['stop_server', 'Gracefully stop the server.'],
  ['safe_restart', 'Back up, gracefully stop, then start again.'],
  ['send_console_command', 'Send one single-line command to the running server.'],
  ['read_console', 'Read recent console/log lines.'],
  ['list_instances', 'List all configured server instances (id, name, serverPath, status, active).'],
  ['select_instance', 'Make an instance the active one in the launcher.'],
  ['create_instance', 'Create a new server instance and download its server software.'],
  ['get_instance_snapshot', 'Read one instance\'s full state without switching the active instance.'],
  ['diagnose_server', 'Full server health check with per-check level + fixes.'],
  ['doctor_report', 'One-shot combined health report.'],
  ['propose_fix', 'Autonomous Doctor: return a structured repair plan (changes nothing).'],
  ['apply_fix', 'Autonomous Doctor: execute approved actions from a propose_fix plan.'],
  ['analyze_console', 'Scan the console for errors/warnings, grouped and ranked.'],
  ['check_performance', 'TPS/MSPT/CPU/RAM/players snapshot with threshold warnings.'],
  ['list_content', 'List installed plugins, mods, and datapacks with loader flags.'],
  ['search_marketplace', 'Search Modrinth, Hangar, Spigot, CurseForge, or Pumpkin Market.'],
  ['install_from_market', 'Install a plugin/mod/datapack/modpack with loader/MC validation.'],
  ['check_updates', 'Check installed plugins/mods/datapacks for newer builds.'],
  ['update_content', 'Install newer builds over installed plugins/mods.'],
  ['validate_datapack', 'Check a datapack pack.mcmeta pack_format against the server MC version.'],
  ['read_file', 'Read a text file inside the server folder.'],
  ['write_file', 'Write a text file inside the server folder.'],
  ['create_backup', 'Create a streaming ZIP world backup.'],
  ['restore_backup', 'Safely restore a backup ZIP (atomic staging, overwrites worlds).'],
  ['get_properties', 'Read parsed active server configuration (server.properties or pumpkin.toml).'],
  ['set_property', 'Set one server configuration key in server.properties or pumpkin.toml.'],
  ['list_players', 'List online, whitelisted, banned, op, and known players.'],
  ['player_action', 'Moderate a player: op, deop, kick, ban, unban, whitelist_add, or whitelist_remove.'],
].map(([name, description]) => ({ name, description, inputSchema: { type: 'object', properties: {} } }));

// ---- JSON-RPC over stdio ----
function write(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
function reply(id, result) { write({ jsonrpc: '2.0', id, result }); }
function replyError(id, code, message) { write({ jsonrpc: '2.0', id, error: { code, message } }); }

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    // Protocol negotiation: echo the client's version ONLY if we support it; otherwise answer with
    // the newest version we actually implement. (Was: echoed ANY string verbatim, even one we do not
    // speak.) Supported set is the revisions whose features this bridge implements.
    const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];
    const want = params && params.protocolVersion;
    const protocolVersion = SUPPORTED.includes(want) ? want : SUPPORTED[0];
    return reply(id, {
      protocolVersion,
      // capabilities: only advertise what we implement. `subscriptions/listen` was removed (it was
      // advertised but never handled). resources.subscribe is real (bridge polls + notifies).
      // v5.0.0: prompts are now exposed (workflow templates for host management).
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false, subscribe: true },
        prompts: { listChanged: false },
      },
      serverInfo: { name: 'observerlauncher', version: (readConfig() || {}).appVersion || 'dev' },
      instructions: INSTRUCTIONS,
    });
  }
  if (method === 'notifications/initialized') return; // no response
  if (method === 'notifications/cancelled') return; // no response
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') {
    const tools = await fetchTools();
    return reply(id, { tools });
  }
  if (method === 'resources/list') {
    const r = await fetchJsonPath('/resources');
    return reply(id, { resources: (r && r.resources) || [] });
  }
  if (method === 'resources/templates/list') {
    const r = await fetchJsonPath('/resource-templates');
    return reply(id, { resourceTemplates: (r && r.resourceTemplates) || [] });
  }
  if (method === 'prompts/list') {
    const r = await fetchJsonPath('/prompts');
    let prompts = (r && r.prompts) || [];
    if (!prompts.length) {
      try { prompts = require('./prompts.js').promptList(); } catch {}
    }
    return reply(id, { prompts });
  }
  if (method === 'prompts/get') {
    const name = params && params.name;
    if (!name) return replyError(id, -32602, 'prompt name is required');
    const args = (params && params.arguments) || {};
    const b64 = Buffer.from(JSON.stringify(args)).toString('base64');
    let r = await fetchJsonPath('/prompt?name=' + encodeURIComponent(name) + '&args=' + encodeURIComponent(b64));
    if (!r || !r.ok) {
      try {
        const { getPrompt } = require('./prompts.js');
        const p = getPrompt(name);
        if (p) r = { ok: true, description: p.description, messages: p.build(args) };
      } catch {}
    }
    if (!r || !r.ok) return replyError(id, -32602, (r && r.error) || 'Prompt not available (is ObserverLauncher running?).');
    return reply(id, { description: r.description, messages: r.messages });
  }
  if (method === 'resources/subscribe') {
    const uri = String((params && params.uri) || '').trim();
    if (!uri || !ALLOWED_SUB_PREFIX.test(uri) || uri.length > 512) {
      return replyError(id, -32602, 'Invalid or unknown resource URI: ' + uri);
    }
    if (!subscriptions.has(uri) && subscriptions.size >= MAX_SUBSCRIPTIONS) {
      return replyError(id, -32602, `Maximum concurrent resource subscriptions (${MAX_SUBSCRIPTIONS}) reached.`);
    }
    subscriptions.set(uri, { hash: null, fails: 0 });
    startSubPolling();
    pollSubscriptions().catch(() => {});
    return reply(id, {});
  }
  if (method === 'resources/unsubscribe') {
    const uri = params && params.uri;
    if (uri) subscriptions.delete(uri);
    return reply(id, {});
  }
  if (method === 'resources/read') {
    const uri = params && params.uri;
    const r = uri ? await fetchResource(uri) : null;
    if (!r || !r.ok) return replyError(id, -32602, (r && r.error) || 'Resource not available (is ObserverLauncher running?).');
    const text = typeof r.text === 'string' ? r.text : JSON.stringify(r.data ?? r, null, 2);
    return reply(id, { contents: [{ uri, mimeType: r.mimeType || 'application/json', text }] });
  }
  if (method === 'tools/call') {
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    const r = await callApp(name, args);
    const payload = r.ok ? (r.result !== undefined ? r.result : (() => { const { ok, ...rest } = r; return Object.keys(rest).length ? rest : { ok: true }; })()) : { ok: false, error: r.error || 'unknown' };
    const text = r.ok ? JSON.stringify(payload, null, 2) : ('Error: ' + (r.error || 'unknown'));
    // structuredContent (MCP 2025-06-18): the machine-readable form, so a client can act on fields
    // (e.g. doctor checks[].level/fix) without re-parsing the text blob.
    return reply(id, { content: [{ type: 'text', text }], structuredContent: payload, isError: !r.ok });
  }
  if (id !== undefined && id !== null) replyError(id, -32601, 'Method not found: ' + method);
}

if (require.main === module) {
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      handle(msg).catch(e => { if (msg && msg.id != null) replyError(msg.id, -32603, e?.message || String(e)); });
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

module.exports = { callApp, bridgeConfigPath, readConfig, STATIC_TOOLS, timeoutForTool };
