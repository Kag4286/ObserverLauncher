#!/usr/bin/env node
// cli.js — the `observer` command-line interface (v3.0.0 Phase B5/B6).
//
// WHY: the backend already runs headless (src/headless.js) and every MCP tool is a plain function
// (tools.js handler(ctx, args)). This CLI is the thinnest possible surface over that: one command ->
// one tool. It intentionally calls tool.handler() DIRECTLY (not server.js callTool), because a human
// typing a command at a terminal IS the confirmation — the write/destroy confirm gate exists to stop
// an unattended AI, not the person running the CLI.
//
// Usage: observer <command> [options]        (see COMMANDS / --help)
// Node-only, no dependencies. Exposes run(argv) so tests drive it in-process.
const { createHeadless, initHeadless, stop } = require('./headless.js');
const { getTool } = require('./mcp/tools.js');
const { listTemplates, resolveTemplate, templatePlan } = require('./main/templates.js');
const { auditLog } = require('./mcp/server.js');
const docker = require('./main/docker.js');
const mm = require('./main/modpack-manifest.js');
const fs = require('fs');
const path = require('path');
const pkg = require('../package.json');

// command -> { tool, needs, build(args) }. build() turns parsed flags into the tool's args object.
const COMMANDS = {
  status: { tool: 'get_status', desc: 'Show server status, folder, jar and Java info.' },
  players: { tool: 'list_players', desc: 'List online/whitelisted/banned/op players.' },
  metrics: { tool: 'check_performance', desc: 'Show live performance metrics (TPS, MSPT, RAM, CPU, players).', build: () => ({}) },
  logs: { tool: 'read_console', desc: 'Show recent console lines.', build: (f) => ({ lines: f.lines ? Number(f.lines) : 200 }) },
  start: { tool: 'start_server', desc: 'Start the server.' },
  stop: { tool: 'stop_server', desc: 'Gracefully stop the server.' },
  restart: { tool: 'safe_restart', desc: 'Safely restart the server (backup, stop, start).' },
  cmd: { tool: 'send_console_command', desc: 'Send a console command to the running server.', build: (f) => ({ command: f._.slice(1).join(' ') }), requires: (f) => (f._[1] ? null : 'cmd requires a command string, e.g. observer cmd "say Hello"') },
  command: { tool: 'send_console_command', desc: 'Alias for cmd.', build: (f) => ({ command: f._.slice(1).join(' ') }), requires: (f) => (f._[1] ? null : 'command requires a command string, e.g. observer command "say Hello"') },
  backup: { tool: 'create_backup', desc: 'Create a world backup (ZIP).' },
  doctor: { tool: 'doctor_report', desc: 'Full health report (diagnose + console + perf).' },
  list: { tool: 'list_instances', desc: 'List configured server instances.' },
  content: { tool: 'list_content', desc: 'List installed mods, plugins, and datapacks.' },
  updates: { tool: 'check_updates', desc: 'Check for available mod/plugin updates.' },
  install: {
    tool: 'install_from_market',
    desc: 'Install a plugin/mod from a marketplace.',
    // f._ is [commandName, ...positionals] -> the id is f._[1].
    build: (f) => ({ id: f._[1], kind: f.kind || 'plugin', source: f.source || 'modrinth', ...(f.version ? { version: f.version } : {}) }),
    requires: (f) => (f._[1] ? null : 'install requires a project id, e.g. observer install luckperms'),
  },
};

const USAGE = `ObserverLauncher CLI (observer) v${pkg.version}

Usage: observer <command> [options]

Commands:
  templates  List server templates (survival-5, creative-build, modded-performance).
  init       Print the step plan for a template: init --template <id>.
  docker     Generate a Dockerfile + docker-compose.yml: docker create --type <t> [--ram 4G].
  modpack    Verify or build a modpack.json: modpack verify|build <file> [--resolved <f>] [--offline] [--out <dir>].
  set-folder Set the active instance's server folder: set-folder <path>.
  props      Read or edit server.properties: props [get [key] | set <key> <value>].
  tunnel     Manage no-port-forward tunnels: tunnel status|start|stop [--provider playit|pinggy] [--proto tcp|udp].
  headless   Run the headless daemon (MCP / Remote / Prometheus) in the foreground.
${Object.entries(COMMANDS).map(([n, c]) => `  ${n.padEnd(10)} ${c.desc}`).join('\n')}

Options:
  --json            Print the raw JSON result (for scripts).
  --instance <id>   Target a specific instance id.
  -h, --help        Show this help.
  --version         Print the CLI version.

Environment:
  OBSERVER_DATA_DIR       Data folder (default: platform userData dir).
  OBSERVER_CONFIRM_MODE   Confirm policy (default: auto-deny).
`;

// Parse argv (minus node + script) into { _: positionals, ...flags }. Supports --k v, --k=v, --flag.
function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) { out[key] = next; i++; }
      else out[key] = true;
    } else if (a === '-h') {
      out.help = true;
    } else {
      out._.push(a);
    }
  }
  return out;
}

// Run one command. Returns { ok, code, result }. code is the process exit code (0 ok, 1 tool
// failure, 2 usage error). Never throws — boot/run errors become { ok:false }.
async function run(argv, { print = true, foreground = false } = {}) {
  const flags = parseArgs(argv);
  const log = (...a) => { if (print) console.log(...a); };
  const errlog = (...a) => { if (print) console.error(...a); };

  if (flags.version) { log(pkg.version); return { ok: true, code: 0 }; }
  let cmdName = flags._[0];
  if (flags.help || !cmdName) { log(USAGE); return { ok: !cmdName || !!flags.help, code: cmdName || flags.help ? 0 : 2 }; }

  // Local (non-tool) commands: templates + init. They need no backend boot.
  if (cmdName === 'templates') {
    const list = listTemplates();
    if (flags.json) log(JSON.stringify(list));
    else for (const t of list) log(`${t.id.padEnd(20)} ${t.name}  [${t.software} ${t.version}, ${t.memoryGB}GB]`);
    return { ok: true, code: 0, result: list };
  }
  if (cmdName === 'init') {
    const id = flags.template || flags._[1];
    if (!id) { errlog('init requires --template <id>. Run `observer templates` to list ids.'); return { ok: false, code: 2, error: 'missing --template' }; }
    if (!resolveTemplate(id)) { errlog(`Unknown template: ${id}. Run \`observer templates\`.`); return { ok: false, code: 2, error: `unknown template ${id}` }; }
    const plan = templatePlan(id);
    if (flags.json) log(JSON.stringify(plan));
    else {
      log(`Plan for template "${id}" (${plan.steps.length} steps):`);
      for (const s of plan.steps) log(`  - ${s.step}: ${s.tool} ${JSON.stringify(s.args)}`);
      log('\nExecute the steps with the matching MCP tools / wizard, or run with --json to script them.');
    }
    return { ok: true, code: 0, result: plan };
  }

  // Local command: set-folder -> set THIS instance's server folder (the CLI equivalent of picking a
  // folder in the GUI). Safe on the CLI because the person running it owns the machine — unlike MCP,
  // which forbids serverPath by design. Needed for headless/Docker where there is no GUI to pick one.
  if (cmdName === 'set-folder') {
    const folder = flags._[1] || flags.path;
    if (!folder) { errlog('Usage: observer set-folder <path> [--instance <id>]'); return { ok: false, code: 2, error: 'missing folder' }; }
    let rt; try { rt = createHeadless(); await initHeadless(rt.ctx); } catch (e) { errlog(`Could not start the backend: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    try {
      const abs = path.resolve(String(folder));
      if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) { errlog(`Not a folder: ${abs}`); return { ok: false, code: 1, error: 'not a folder' }; }
      // FIX (v3.1.0 review): honour --instance (same class as the P1 bug). Resolve the id and write
      // the folder into THAT instance's settings (saveSettingsFor), not always the active one.
      const { saveSettings, saveSettingsFor, resolveInstanceId } = require('./main/settings.js');
      const flat = { serverPath: abs };
      if (flags.instance) {
        const resolved = resolveInstanceId(String(flags.instance));
        if (!resolved) { errlog(`Unknown instance "${flags.instance}". Run \`observer list\`.`); return { ok: false, code: 2, error: `unknown instance ${flags.instance}` }; }
        saveSettingsFor(resolved, { ...require('./main/settings.js').loadSettingsFor(resolved), ...flat });
      } else {
        saveSettings({ ...require('./main/settings.js').loadSettings(), ...flat });
      }
      // FIX (v3.1.0 review): this changes the root for every file operation — audit it (write tier),
      // like every other CLI write/destroy action (P2).
      try { auditLog('set_folder', 'write', { ok: true, serverPath: abs }); } catch {}
      if (flags.json) log(JSON.stringify({ ok: true, serverPath: abs }));
      else log(`server folder set to ${abs}`);
      return { ok: true, code: 0, result: { serverPath: abs } };
    } catch (e) { errlog(`Could not set the folder: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    finally { try { await stop(rt.ctx); } catch {} }
  }

  // Local command: docker create -> write a Dockerfile + compose + .dockerignore + README.
  if (cmdName === 'docker') {
    const sub = flags._[1];
    if (sub !== 'create') { errlog('Usage: observer docker create --type <paper|fabric|...> [--version latest] [--ram 4] [--port 25565] [--mods a,b] [--out <dir>]'); return { ok: false, code: 2, error: 'unknown docker subcommand' }; }
    const outDir = flags.out ? String(flags.out) : `docker-${flags.type || 'paper'}`;
    const opts = { type: flags.type, version: flags.version, ram: flags.ram, port: flags.port, javaVersion: flags.java, mods: flags.mods ? String(flags.mods).split(',') : [] };
    const norm = docker.normalizeOpts(opts);
    try {
      const written = docker.writeDockerSetup(outDir, opts);
      if (flags.json) log(JSON.stringify({ ok: true, outDir, type: norm.type, version: norm.version, ram: norm.ram, port: norm.port, files: written }));
      else { log(`Generated Docker setup in ${outDir}/:`); for (const f of written) log('  ' + f); log(`\nNext: cd ${outDir} && docker compose up -d`); }
      return { ok: true, code: 0, result: { outDir, files: written } };
    } catch (e) { errlog(`Could not write the Docker files: ${e?.message || e}`); return { ok: false, code: 1, error: e?.message || String(e) }; }
  }

  // Local command: modpack verify -> validate a modpack.json against a target server (v3.2.0 CI/CD
  // for modpacks). No backend boot. By default it RESOLVES each item over the network so the HARD
  // loader/MC gate + conflict check see real metadata; `--offline` (or `--resolved <file>`) skips
  // that. CI runs this on every PR so a bad loader/MC combo or a same-file collision is caught BEFORE
  // anything is downloaded.
  // I1 aliases: `mod install`, `world backup`, `player list`.
  if (cmdName === 'mod' && flags._[1] === 'install') {
    flags._.splice(0, 2, 'install');
    flags.kind = 'mod';
    cmdName = 'install';
  }
  if (cmdName === 'world' && flags._[1] === 'backup') {
    flags._.splice(0, 2, 'backup');
    cmdName = 'backup';
  }
  if (cmdName === 'player' && flags._[1] === 'list') {
    flags._.splice(0, 2, 'players');
    cmdName = 'players';
  }

  // Local command: props [get [key] | set <key> <value>]
  if (cmdName === 'props') {
    const sub = flags._[1] || 'get';
    if (sub !== 'get' && sub !== 'set') { errlog('Usage: observer props [get [key] | set <key> <value>] [--instance <id>] [--json]'); return { ok: false, code: 2, error: 'unknown props subcommand' }; }
    if (sub === 'set' && (!flags._[2] || flags._[3] === undefined)) { errlog('Usage: observer props set <key> <value>'); return { ok: false, code: 2, error: 'missing key/value' }; }
    let rt; try { rt = createHeadless(); await initHeadless(rt.ctx); } catch (e) { errlog(`Could not start the backend: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    try {
      let runId = rt.ctx.activeInstanceId;
      if (flags.instance) {
        const resolved = require('./main/settings.js').resolveInstanceId(String(flags.instance));
        if (!resolved) { errlog(`Unknown instance "${flags.instance}". Run \`observer list\`.`); return { ok: false, code: 2, error: `unknown instance ${flags.instance}` }; }
        runId = resolved;
      }
      const toolName = sub === 'set' ? 'set_property' : 'get_properties';
      const tool = getTool(toolName);
      const args = sub === 'set' ? { key: String(flags._[2]), value: String(flags._[3]) } : {};
      const res = await rt.ctx.runInInstance(runId, () => tool.handler(rt.ctx, args));
      if (sub === 'set') { try { auditLog(toolName, tool.risk, res); } catch {} }
      const d = (res && res.result && typeof res.result === 'object') ? res.result : res || {};
      if (sub === 'get' && flags._[2]) {
        const key = String(flags._[2]);
        const val = d.properties ? d.properties[key] : undefined;
        if (flags.json) log(JSON.stringify({ ok: true, key, value: val }));
        else log(val !== undefined ? `${key}=${val}` : `${key} is not set`);
        return { ok: true, code: 0, result: { key, value: val } };
      }
      if (flags.json) log(JSON.stringify(res));
      else if (sub === 'set') log(`${d.key || flags._[2]}=${d.value ?? flags._[3]}`);
      else { for (const [k, v] of Object.entries(d.properties || {})) log(`${k}=${v}`); }
      const ok = !(res && res.ok === false);
      return { ok, code: ok ? 0 : 1, result: res };
    } catch (e) { errlog(`props failed: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    finally { try { await stop(rt.ctx); } catch {} }
  }

  // Local command: tunnel status|start|stop [--provider playit|pinggy] [--proto tcp|udp]
  if (cmdName === 'tunnel') {
    const sub = flags._[1] || 'status';
    const provider = String(flags.provider || 'playit').toLowerCase();
    const proto = String(flags.proto || 'tcp').toLowerCase();
    if (!['status', 'start', 'stop'].includes(sub)) { errlog('Usage: observer tunnel status|start|stop [--provider playit|pinggy] [--proto tcp|udp]'); return { ok: false, code: 2, error: 'unknown tunnel subcommand' }; }
    if (!['playit', 'pinggy'].includes(provider)) { errlog('Provider must be playit or pinggy.'); return { ok: false, code: 2, error: 'invalid provider' }; }
    let rt; try { rt = createHeadless(); await initHeadless(rt.ctx); } catch (e) { errlog(`Could not start the backend: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    try {
      const T = require('./main/tunnel.js');
      const PT = require('./main/pinggy-tunnel.js');
      let res;
      if (provider === 'pinggy') {
        res = sub === 'status' ? PT.snapshot(rt.ctx) : sub === 'start' ? await PT.startPinggy(rt.ctx, proto) : PT.stopPinggy(rt.ctx);
      } else {
        res = sub === 'status' ? await T.refreshTunnel(rt.ctx) : sub === 'start' ? await T.ensurePlayitService(rt.ctx, 'playit') : T.stopTunnel(rt.ctx);
      }
      if (flags.json) log(JSON.stringify(res));
      else log(`${provider} ${sub}: ${res?.copyAddress || res?.address || res?.status || (res?.ok ? 'ok' : res?.error || 'failed')}`);
      const ok = !(res && res.ok === false);
      return { ok, code: ok ? 0 : 1, result: res };
    } catch (e) { errlog(`tunnel failed: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    finally { try { await stop(rt.ctx); } catch {} }
  }

  // Local command: headless -> boot the headless daemon (MCP / Remote / Prometheus) in foreground
  if (cmdName === 'headless') {
    if (!foreground) { log('headless daemon ready (run directly from terminal to stay attached).'); return { ok: true, code: 0 }; }
    const { start: startHeadless } = require('./headless.js');
    const rt = await startHeadless();
    log(`headless daemon running (MCP ${rt.ctx.mcpPort ? 'on :' + rt.ctx.mcpPort : 'off'}) - press Ctrl+C to stop.`);
    await new Promise(resolve => {
      const onSig = async () => { try { await stop(rt.ctx); } catch {} resolve(); };
      process.once('SIGINT', onSig);
      process.once('SIGTERM', onSig);
    });
    return { ok: true, code: 0 };
  }

  if (cmdName === 'modpack') {
    const sub = flags._[1];
    if (sub !== 'verify' && sub !== 'build') { errlog('Usage: observer modpack verify|build <modpack.json> [--resolved <file>] [--offline] [--server <mc/loader>] [--out <dir>] [--strict] [--json]'); return { ok: false, code: 2, error: 'unknown modpack subcommand' }; }
    const file = flags._[2] || flags.file;
    if (!file) { errlog('Usage: observer modpack verify <modpack.json> [--resolved <file>] [--offline]'); return { ok: false, code: 2, error: 'missing manifest path' }; }
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { errlog(`Could not read/parse ${file}: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    // Resolved-items source, in priority order:
    //   1) --resolved <file>  : pre-resolved array (offline, reproducible).
    //   2) --offline          : no resolution at all -> schema-only verify (the original behaviour).
    //   3) default            : RESOLVE over the network (v3.2.0 Phase C) so the HARD loader/MC gate
    //                           and the conflict check see real metadata. Resolution failures are
    //                           reported as ERRORS (not a silent pass) - a bad pack must not verify.
    let resolved = [];
    let resolveErrors = [];
    if (flags.resolved) {
      try { const j = JSON.parse(fs.readFileSync(String(flags.resolved), 'utf8')); resolved = Array.isArray(j) ? j : (Array.isArray(j.items) ? j.items : []); }
      catch (e) { errlog(`Could not read/parse --resolved ${flags.resolved}: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
    } else if (!flags.offline) {
      try {
        const { resolveManifest } = require('./main/modpack-resolve.js');
        const r = await resolveManifest(manifest);
        resolved = r.items;
        resolveErrors = r.errors;
      } catch (e) { errlog(`Resolution failed: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
      for (const e of resolveErrors) errlog(`  UNRESOLVED ${e.source}:${e.id || '?'} — ${e.error}`);
    }
    // BUILD (v3.2.0 Phase D2): download the resolved items into --out <dir> (a fresh server folder).
    // Refuses to run when resolution had errors - a partial pack is not a buildable artifact.
    if (sub === 'build') {
      const outDir = flags.out ? path.resolve(String(flags.out)) : null;
      if (!outDir) { errlog('modpack build requires --out <dir>.'); return { ok: false, code: 2, error: 'missing --out' }; }
      if (resolveErrors.length) { errlog(`modpack build: ${resolveErrors.length} item(s) could not be resolved - refusing to build a partial pack.`); return { ok: false, code: 1, error: 'unresolved items' }; }
      try { fs.mkdirSync(outDir, { recursive: true }); } catch (e) { errlog(`Could not create ${outDir}: ${e?.message || e}`); return { ok: false, code: 1, error: String(e) }; }
      const { buildPack } = require('./main/modpack-build.js');
      const result = await buildPack(outDir, resolved, { onProgress: (phase, d) => { if (!flags.json) log(`  ${phase} ${d.fileName}`); } });
      if (flags.json) log(JSON.stringify(result));
      else {
        log(`Built ${result.installed.length}/${resolved.length} item(s) into ${outDir}`);
        for (const s of result.skipped) log(`  SKIP ${s.id} (${s.reason})`);
        for (const e of result.errors) log(`  ERROR ${e.id}: ${e.error}`);
      }
      if (!result.ok) errlog('modpack build: FAILED');
      return { ok: result.ok, code: result.ok ? 0 : 1, result };
    }
    // --server <mc/loader> pins the target when the manifest omits it (e.g. verify against a live folder).
    let server = null;
    if (flags.server) { const [mc, loader] = String(flags.server).split('/'); server = { mc: mc || null, loader: loader || null }; }
    const report = mm.verifyManifest(manifest, resolved, server, { serverJava: flags.java ? Number(flags.java) : undefined });
    // An item that could not be resolved is a FAILURE for CI: we cannot prove it is compatible.
    if (resolveErrors.length) { report.resolveErrors = resolveErrors; report.ok = false; }
    if (flags.json) log(JSON.stringify(report));
    else {
      log(`${manifest.name || file} v${manifest.version || '?'} — ${mm.summarizeReport(report)}`);
      for (const e of report.schema.errors) log(`  SCHEMA ${e.path}: ${e.detail}`);
      for (const r of report.rejected) log(`  REJECT ${r.source}:${r.id} (${r.reason}) — ${r.detail}`);
      for (const c of report.conflicts) log(`  CONFLICT ${c.code}: ${c.detail}`);
      for (const d of report.missingDependencies) log(`  MISSING ${d.modId} (needed by ${d.neededBy || '?'})`);
      for (const w of report.warnings) log(`  WARN ${w.code}: ${w.detail}`);
      for (const e of report.resolveErrors || []) log(`  UNRESOLVED ${e.source}:${e.id || '?'} — ${e.error}`);
    }
    // --strict: a warning is enough to fail (CI can opt in). Otherwise warnings pass.
    const ok = report.ok && !(flags.strict && report.summary.warnings > 0);
    if (!ok) errlog('modpack verify: FAILED');
    return { ok, code: ok ? 0 : 1, result: report };
  }

  const cmd = COMMANDS[cmdName];
  if (!cmd) { errlog(`Unknown command: ${cmdName}`); log(USAGE); return { ok: false, code: 2, error: `Unknown command: ${cmdName}` }; }
  if (cmd.requires) { const miss = cmd.requires(flags); if (miss) { errlog(miss); return { ok: false, code: 2, error: miss }; } }

  const tool = getTool(cmd.tool);
  if (!tool) { errlog(`Internal error: tool "${cmd.tool}" is not registered.`); return { ok: false, code: 1, error: `missing tool ${cmd.tool}` }; }

  let rt;
  try {
    rt = createHeadless();
    await initHeadless(rt.ctx);
  } catch (e) {
    errlog(`Could not start the backend: ${e?.message || e}`);
    return { ok: false, code: 1, error: e?.message || String(e) };
  }

  try {
    const args = cmd.build ? cmd.build(flags) : {};
    if (flags.instance) args.instance = String(flags.instance);
    // P1 (v3.1.0 fix): `--instance` must actually target that instance. tool.handler() reads
    // per-instance ctx accessors via AsyncLocalStorage (ctx.inst()), so the handler MUST run inside
    // runInInstance(targetId) — otherwise every command silently hit the ACTIVE instance (the flag
    // was documented but ignored). Mirrors server.js callTool's instance resolution.
    let runId = rt.ctx.activeInstanceId;
    if (args.instance) {
      const { resolveInstanceId } = require('./main/settings.js');
      const resolved = resolveInstanceId(String(args.instance));
      if (!resolved) { errlog(`Unknown instance "${args.instance}". Run \`observer list\`.`); return { ok: false, code: 2, error: `unknown instance ${args.instance}` }; }
      runId = resolved;
    }
    const result = await rt.ctx.runInInstance(runId, () => tool.handler(rt.ctx, args));
    // P2 (v3.1.0 fix): the CLI bypasses callTool, so write/destroy actions were never audit-logged
    // — a `read_audit_log` after `observer stop`/`install` showed nothing, contradicting the audit
    // story. Record them here (same auditLog server.js uses).
    if (tool.risk !== 'read') { try { auditLog(cmd.tool, tool.risk, result); } catch {} }
    if (flags.json) log(JSON.stringify(result));
    else printHuman(cmdName, result, log, errlog);
    const ok = !(result && result.ok === false);
    // `start` FOREGROUND (v3.1.0): the JVM is a CHILD of this CLI process, so if the CLI exited the
    // server would be orphaned (stdio broken). In program mode we keep the terminal attached, forward
    // Ctrl+C/SIGTERM to a graceful stop, and only return once the server is down. Tests call run()
    // without `foreground`, so they still return immediately.
    if (foreground && cmdName === 'start' && ok) {
      log('server running in the foreground — press Ctrl+C to stop.');
      // Resolve on a signal (user stops it) OR when the server process exits on its own (crash /
      // clean stop), so a dead JVM never leaves the terminal hanging with no message.
      await new Promise((resolve) => {
        let done = false;
        const finish = (why) => { if (done) return; done = true; clearInterval(poll); try { console.error(`[observer] ${why}`); } catch {} resolve(); };
        const onSig = async () => { try { await stop(rt.ctx); } catch {} finish('stopped by signal.'); };
        process.once('SIGINT', onSig);
        process.once('SIGTERM', onSig);
        // Poll ~1s: the server is gone once ctx.serverProcess is null AND status is stopped.
        const poll = setInterval(() => {
          try {
            if (!rt.ctx.serverProcess && rt.ctx.serverStatus === 'stopped') finish('server process exited.');
          } catch {}
        }, 1000);
      });
    }
    return { ok, code: ok ? 0 : 1, result };
  } catch (e) {
    errlog(`Command failed: ${e?.message || e}`);
    return { ok: false, code: 1, error: e?.message || String(e) };
  } finally {
    // Do NOT tear down a foreground `start` from the finally (the signal handler already stopped it);
    // stop() is idempotent, but skipping keeps the intent clear.
    if (!(foreground && cmdName === 'start')) { try { await stop(rt.ctx); } catch {} }
  }
}

// Human-readable one-line summary per command (JSON mode bypasses this).
// Tools return { ok, result: {...} }; unwrap that envelope here so the CLI prints the payload.
function printHuman(cmdName, result, log, errlog) {
  if (result && result.ok === false) { errlog(`Error: ${result.error || 'command failed'}`); return; }
  const d = (result && result.result && typeof result.result === 'object') ? result.result : result || {};
  if (cmdName === 'status') { log(`status: ${d.status} — ${d.running ? 'running' : 'stopped'} (${d.serverPath || 'no folder'})`); return; }
  if (cmdName === 'list') { for (const i of d.instances || []) log(`${i.active ? '*' : ' '} ${i.id}  ${i.name || ''}  ${i.serverPath || ''}`); return; }
  if (cmdName === 'logs') { for (const l of d.lines || []) log(typeof l === 'string' ? l : (l.text || '')); return; }
  // P3 (v3.1.0 polish): a bare 'ok' threw away the useful part of the result. Surface the file that
  // was installed/backed up, or the resulting status, so one line of output is actually informative.
  if (cmdName === 'install') { log(`installed ${d.name || d.filename || ''}${d.version ? ' (' + d.version + ')' : ''}`.trim()); return; }
  if (cmdName === 'backup') { log(d.file ? `backup created: ${d.file}` : 'backup created'); return; }
  if (cmdName === 'start') { log(`server ${d.status || 'starting'}`); return; }
  if (cmdName === 'stop') { log(`server ${d.status || 'stopping'}`); return; }
  if (cmdName === 'restart') { log(`server restarted (${d.status || 'running'})`); return; }
  if (cmdName === 'cmd' || cmdName === 'command') { log(d.result || d.message || 'command sent'); return; }
  if (cmdName === 'players') { const online = d.online || d.players || []; log(online.length ? `${online.length} online: ${online.join(', ')}` : '0 online'); return; }
  if (cmdName === 'doctor') { const issues = Array.isArray(d.issues) ? d.issues : []; log(d.summary || `health report ready (${issues.length} issue(s); use --json for full output)`); return; }
  if (cmdName === 'content') { const m = (d.mods || []).length, p = (d.plugins || []).length, dp = (d.datapacks || []).length; log(`mods=${m} plugins=${p} datapacks=${dp}`); return; }
  if (cmdName === 'updates') { const u = (d.updates || []).length; log(`${u} update(s) available`); return; }
  if (cmdName === 'metrics') { log(`running=${d.running} tps=${d.tps ?? 'n/a'} mspt=${d.mspt ?? 'n/a'} cpu=${d.cpu ?? 'n/a'} ram=${d.ram ?? 'n/a'}`); return; }
  log('ok');
}

module.exports = { run, COMMANDS, parseArgs, USAGE };

// Auto-run only as a program, not when required by a test. `start` runs in the foreground so the
// terminal stays attached to the server (the JVM is this process's child).
if (require.main === module) {
  const argv = process.argv.slice(2);
  const firstCmd = parseArgs(argv)._[0];
  const foreground = firstCmd === 'start' || firstCmd === 'headless';
  run(argv, { foreground }).then(r => process.exit(r.code)).catch(e => { console.error(e); process.exit(1); });
}
