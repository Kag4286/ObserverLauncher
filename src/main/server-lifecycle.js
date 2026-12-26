// Server process lifecycle (extracted from main.js — behaviour unchanged).
//
// Owns: the 4-state machine (stopped/starting/running/stopping), spawn via
// java -jar or run.bat/run.sh, stdout/stderr parsing, auto-poll (list/tps),
// resource metrics, auto-restart. This is the most stateful module — every
// transition goes through ctx.setServerStatus so the UI choke point is kept.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadSettings, loadSettingsFor, saveSettingsFor, getActiveInstanceId } = require('./settings.js');
const { setInstanceProcess, setInstanceStatus, clearInstanceProcess } = require('./runtime-state.js');
const { validateStart } = require('./java.js');
const { requiredJavaForServer } = require('./server-java.js');
const { serverFiles, detectSoftware, readEula, writeEula, parseServerLine, buildPropertiesContent } = require('./server-files.js');
const { RconClient, desiredRconProps } = require('./rcon.js');
const platform = require('./platform');
const { killTree } = require('./kill.js');
const webhook = require('./webhook.js');

// v6.0.0 F1 / v9.0.2: fire a user-configured webhook for a server event via shared enrichment helper.
function fireWebhook(ctx, ev) {
  webhook.fireForContext(ctx, ev);
}
// Metrics sampling and auto-poll were split into their own modules (behaviour unchanged).
// Re-exported below so existing callers (app-lifecycle.js, tests) keep working.
const { parseMetricValue, startMetrics } = require('./server-metrics.js');
const { startAutoPoll } = require('./server-poll.js');

// Format GB (including fractional GB / MB values like 0.5, 1.5, 3.5) into a valid JVM memory flag.
function formatJvmRamFlag(prefix, gbVal, fallbackGb) {
  const n = Number(gbVal);
  const val = (Number.isFinite(n) && n > 0) ? n : fallbackGb;
  if (Number.isInteger(val) && val >= 1) return `${prefix}${val}G`;
  const mb = Math.max(128, Math.round(val * 1024));
  return `${prefix}${mb}M`;
}

// Build the JVM argument list. Custom jvmArgs win over the memory sliders; both are split on
// whitespace with quote support. `jar` is a parameter so this stays a pure, testable function.
function buildLaunchArgs(settings, isProxy, jar) {
  const customArgs = String(settings.jvmArgs || '').trim()
    ? String(settings.jvmArgs).trim().match(/(?:[^\s"]+|"[^"]*")+/g).map(x => x.replace(/^"|"$/g, ''))
    : [formatJvmRamFlag('-Xms', settings.memoryMin, 2), formatJvmRamFlag('-Xmx', settings.memoryMax, 6)];
  const args = isProxy ? [...customArgs, '-jar', jar] : [...customArgs, '-jar', jar, 'nogui'];
  return { customArgs, args };
}

// Spawn the server process (java -jar … or cmd/bash run.bat/run.sh) and store it on ctx.
function spawnServerProcess(ctx, serverPath, info, customArgs, args) {
  if (info.launchScript) {
    // SECURITY (v9.0.3): defense in depth — only ever invoke exact run.bat / run.sh basenames.
    const scriptName = String(info.launchScript);
    if (!/^run\.(bat|sh)$/i.test(scriptName)) {
      throw new Error(`Refused to spawn unexpected launch script: "${scriptName}".`);
    }
    const env = { ...process.env };
    if (customArgs.length) env.JAVA_TOOL_OPTIONS = customArgs.join(' ');
    if (scriptName.toLowerCase().endsWith('.sh')) {
      ctx.serverProcess = spawn('bash', [scriptName, 'nogui'], { cwd: serverPath, stdio: ['pipe', 'pipe', 'pipe'], env });
    } else if (process.platform === 'win32') {
      ctx.serverProcess = spawn('cmd.exe', ['/d', '/c', scriptName, 'nogui'], { cwd: serverPath, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: false, env });
    } else {
      ctx.serverProcess = spawn('bash', [scriptName, 'nogui'], { cwd: serverPath, stdio: ['pipe', 'pipe', 'pipe'], env });
    }
  } else {
    ctx.serverProcess = spawn(ctx.javaInfo.path, args, { cwd: serverPath, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: false });
  }
  recordSpawnedProcess(ctx, serverPath);
}

function spawnNativeServerProcess(ctx, serverPath, binPath, args) {
  if (process.platform !== 'win32') {
    try { fs.chmodSync(binPath, 0o755); } catch {}
  }
  ctx.serverProcess = spawn(binPath, args || [], { cwd: serverPath, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: false });
  recordSpawnedProcess(ctx, serverPath);
}

// v2.0.0 (M3): persist the spawned process identity so orphan cleanup can find a
// server left behind after an app crash. The child pid's REAL creation time is the
// PID-reuse guard (M1 platform.getProcessInfo). Recorded immediately with an
// approximate start, then refined with the OS-reported creation time once known.
function recordSpawnedProcess(ctx, serverPath) {
  const proc = ctx.serverProcess;
  if (!proc || !proc.pid) return;
  const instanceId = ctx.inst();
  ctx.runtimeInstanceId = instanceId;
  setInstanceProcess(instanceId, { pid: proc.pid, processStartedAt: Date.now(), serverPath });
  // v3.2.0 D4: record a persistent run-start so a crash that takes the launcher down with it can
  // still be classified on the next boot. Guarded - stability tracking must never break a spawn.
  try { require('./stability.js').noteStart(instanceId); } catch {}
  // v6.1.0 C2: Check if there is a pending content update session to monitor for stability.
  try {
    const { getLastUpdateSession, confirmUpdateSession } = require('./content-updates.js');
    const sess = getLastUpdateSession(serverPath);
    if (sess && sess.status === 'pending') {
      ctx.pendingUpdateSession = sess.id;
      clearTimeout(ctx.stabilityTimer);
      ctx.stabilityTimer = setTimeout(() => {
        try {
          if (ctx.serverProcess && ctx.pendingUpdateSession === sess.id) {
            confirmUpdateSession(serverPath, sess.id);
            ctx.pendingUpdateSession = null;
          }
        } catch {}
      }, 120000);
    }
  } catch {}
  Promise.resolve(platform.getProcessInfo(proc.pid)).then(info => {
    if (info && info.startTimeMs && ctx.serverProcess === proc) {
      setInstanceProcess(instanceId, { pid: proc.pid, processStartedAt: info.startTimeMs, serverPath });
    }
  }).catch(() => {});
}

// Auto-restart after an unexpected exit (skipped for manual stops; a clean exit resets the counter).
// Reads settings for THIS instance (ctx.inst()), never the UI-active instance, and preserves ALS scope
// inside the delayed timer so a background instance never restarts with another instance's serverPath.
function handleAutoRestart(ctx, wasManual, code, opts) {
  const instId = typeof ctx.inst === 'function' ? ctx.inst() : (ctx.activeInstanceId || 'default');
  const current = (opts && typeof opts.loadSettingsFor === 'function')
    ? opts.loadSettingsFor(instId)
    : loadSettingsFor(instId);
  if (wasManual || !current.autoRestart) return;
  if (code === 0) { ctx.restartAttempts = 0; return; }
  const maxAttempts = Math.max(1, Number(current.autoRestartMaxAttempts) || 3);
  const delaySeconds = Math.max(1, Number(current.autoRestartDelaySeconds) || 5);
  if (ctx.restartAttempts >= maxAttempts) {
    ctx.appendLog(`Auto-restart stopped after ${maxAttempts} failed attempts in a row — check Console above for the real error before starting again.`, 'error');
    ctx.restartAttempts = 0;
    return;
  }
  ctx.restartAttempts++;
  ctx.appendLog(`Auto-restart is on — restarting server in ${delaySeconds}s… (attempt ${ctx.restartAttempts}/${maxAttempts})`, 'system');
  clearTimeout(ctx.restartTimer);
  const launcher = (opts && typeof opts.startServer === 'function') ? opts.startServer : startServerInternal;
  ctx.restartTimer = setTimeout(() => {
    const runRestart = () => Promise.resolve(launcher(ctx, current)).catch(err => {
      try { require('./logger.js').error('server', `Auto-restart failed (${instId})`, err); } catch {}
    });
    if (typeof ctx.runInInstance === 'function') ctx.runInInstance(instId, runRestart);
    else runRestart();
  }, delaySeconds * 1000);
}

// A7 (Phase A): port lease. Each instance owns a server-port (from its server.properties).
// Refuse to start if ANOTHER currently-running instance uses the same port — two servers on one
// port would make the second fail to bind, confusingly. A different port already taken by a
// NON-instance process is surfaced by the OS bind failure + doctor.checkPortFree, not here.
function checkPortLease(ctx, instId, settings) {
  try {
    const { serverFiles } = require('./server-files.js');
    const portsOf = root => {
      const props = (serverFiles(root).properties) || {};
      const game = Number(props['server-port']) || 25565;
      const rcon = Number(props['rcon.port']) || 0;
      return { game, rcon };
    };
    const mine = portsOf(settings && settings.serverPath);
    const clash = [];
    for (const [id, st] of ctx.instances) {
      if (id === instId) continue;
      if (!st || !(st.serverStatus === 'running' || st.serverStatus === 'starting' || st.serverStatus === 'stopping')) continue;
      const root = st.serverPath || (st.currentServerPath) || '';
      if (!root) continue;
      const other = portsOf(root);
      // M6: both the game port AND the RCON port must be unique across running instances.
      if (other.game === mine.game || (mine.rcon > 0 && other.rcon === mine.rcon)) clash.push(id);
    }
    if (clash.length) {
      return { block: true, message: `A port used by this server is already used by another running instance (${clash.join(', ')}). Change server-port or rcon.port in one of them, or stop it first.` };
    }
    return { block: false, message: '' };
  } catch { return { block: false, message: '' }; }
}

// B5: sum requested memoryMax (GB) of running instances + this one vs total system RAM.
function checkRamBudget(ctx, instId, settings) {
  try {
    const totalMB = platform.getTotalMemoryMB ? platform.getTotalMemoryMB() : 0;
    if (!totalMB) return { block: false, warn: false };
    const thisGB = Number(settings.memoryMax) || 0;
    let otherGB = 0;
    for (const [id, st] of ctx.instances) {
      if (id === instId) continue;
      if (st && (st.serverStatus === 'running' || st.serverStatus === 'starting' || st.serverStatus === 'stopping')) {
        if (st.tpsUnsupported || st.currentSoftware === 'pumpkin' || st.currentSoftware === 'horizon' || st.currentSoftware === 'native') continue;
        otherGB += Number(st.memoryMax) || 0;
      }
    }
    const totalGB = totalMB / 1024;
    const wanted = thisGB + otherGB;
    if (wanted > totalGB) {
      return { block: true, warn: false, message: `Not enough RAM: this instance needs ${thisGB} GB and ${otherGB} GB is already allocated to running instances, but the system only has ~${Math.round(totalGB)} GB. Lower the memory on one of them or stop a server first.` };
    }
    if (wanted > totalGB * 0.8) {
      return { block: false, warn: true, message: `RAM warning: ${wanted} GB requested across running instances, ~${Math.round(totalGB)} GB total — the system may start swapping.` };
    }
    return { block: false, warn: false };
  } catch { return { block: false, warn: false }; }
}

// M6: ensure server.properties enables RCON with a per-instance port + password, and persist the
// chosen values into settings so the same port is reused next start. Preserves any RCON config the
// user already set. Returns {port,password} or null when the folder/properties are unusable.
function ensureRconInProperties(ctx, settings) {
  const root = settings && settings.serverPath;
  if (!root) return null;
  const info = serverFiles(root);
  const props = info.properties || {};
  const desired = desiredRconProps(props, settings.rconPort, settings.rconPassword);
  // Only write when something actually needs to change, to avoid needless file churn.
  const needsWrite = props['enable-rcon'] !== 'true'
    || String(props['rcon.port'] || '') !== String(desired.port)
    || String(props['rcon.password'] || '') !== String(desired.password);
  if (needsWrite) {
    const content = buildPropertiesContent(root, { 'enable-rcon': 'true', 'rcon.port': String(desired.port), 'rcon.password': desired.password });
    require('./fs-utils.js').writeFileAtomic(path.join(root, 'server.properties'), content);
  }
  // Persist the credentials on THIS instance so the next start reuses the same port/password.
  // M12 pattern (mirror saveSettingsFor's caller): loadSettings/saveSettings always resolve the
  // ACTIVE instance, so a background start-all would write this server's RCON creds onto whichever
  // instance the user is looking at. Target ctx.inst() explicitly.
  try {
    const ownId = ctx.inst ? ctx.inst() : null;
    const cur = ownId ? loadSettingsFor(ownId) : loadSettings();
    if (String(cur.rconPort) !== String(desired.port) || cur.rconPassword !== desired.password) {
      const next = { ...cur, rconPort: desired.port, rconPassword: desired.password };
      if (ownId) saveSettingsFor(ownId, next); else require('./settings.js').saveSettings(next);
    }
  } catch {}
  return { port: desired.port, password: desired.password };
}

// M6: attach an RCON client once the server is up. Runs in the spawn's instance via the caller.
function connectRcon(ctx, cfg, instId) {
  if (!cfg || !cfg.port) return;
  closeRcon(ctx);
  const client = new RconClient({ host: '127.0.0.1', port: cfg.port, password: cfg.password, timeoutMs: 5000 });
  ctx.rcon = client;
  client.connect().then(() => {
    if (ctx.rcon === client) ctx.appendLog(`RCON connected on 127.0.0.1:${cfg.port}.`, 'system');
  }).catch(err => {
    if (ctx.rcon === client) ctx.rcon = null;
    ctx.appendLog(`RCON unavailable (${err?.message || err}); using stdin for console commands.`, 'system');
  });
}

function closeRcon(ctx) {
  try { if (ctx.rcon) ctx.rcon.close(); } catch {}
  ctx.rcon = null;
}

function stripLogColors(s) {
  return String(s || '').replace(/\u00a7./g, '').replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
}

function normalizeConsoleCommand(command) {
  return String(command || '').trim().replace(/^\/(?!\/)/, '');
}

function isCommandErrorReply(line) {
  const clean = stripLogColors(line).trim();
  if (!clean) return false;
  return /Unknown or incomplete command|Incorrect argument|Unknown command|No player was found|No entity was found|Expected whitespace|Invalid\b|Cannot\b|Failed to\b|You do not have permission|<--\[HERE\]|Usage:\s*\//i.test(clean);
}

// Reassemble stream chunks into complete lines so long stack traces / ANSI lines are never split mid-line.
function createLineSplitter(onLine) {
  let buf = '';
  return {
    push(chunk) {
      buf += String(chunk || '');
      const parts = buf.split(/\r?\n/);
      buf = parts.pop() || '';
      for (const line of parts) {
        if (line) onLine(line);
      }
    },
    flush() {
      if (buf) {
        const rem = buf;
        buf = '';
        onLine(rem);
      }
    },
  };
}

// M6: route a console command. Prefer RCON when connected; fall back to stdin (early boot, or when
// RCON failed). Always echoes the command to the console AND forwards RCON replies/errors back to
// the console log (Minecraft does not print RCON errors or query outputs to stdout).
async function sendConsoleCommand(ctx, command) {
  // SECURITY (v9.0.3): defense-in-depth newline guard so no internal/MCP/IPC caller can ever
  // smuggle a second console command via stdin.
  if (typeof command !== 'string' || /[\r\n]/.test(command)) {
    return { ok: false, error: 'Command must be a single line.' };
  }
  const normalized = normalizeConsoleCommand(command);
  if (!normalized) {
    return { ok: false, error: 'Command cannot be empty.' };
  }
  ctx.lastManualCommandAt = Date.now();
  if (typeof ctx.appendLog === 'function') ctx.appendLog(`> ${normalized}`, 'command');
  const client = ctx.rcon;
  if (client && client.connected) {
    try {
      const resp = await client.exec(normalized);
      const text = typeof resp === 'string' ? resp : '';
      if (text.trim()) {
        for (const rawLine of text.split(/\r?\n/)) {
          const trimmed = rawLine.replace(/\r$/, '');
          if (!trimmed.trim()) continue;
          const level = isCommandErrorReply(trimmed) ? 'error' : 'server';
          if (typeof ctx.appendLog === 'function') ctx.appendLog(trimmed, level);
          if (ctx.live && typeof parseServerLine === 'function') {
            try { parseServerLine(trimmed, ctx.live, ctx.send || (() => {})); } catch {}
          }
        }
      }
      return { ok: true, via: 'rcon', output: text };
    } catch (e) {
      try { ctx.appendLog(`RCON command failed (${e?.message || e}); falling back to stdin.`, 'system'); } catch {}
    }
  }
  if (ctx.serverProcess && ctx.serverProcess.stdin && ctx.serverProcess.stdin.writable) {
    try { ctx.serverProcess.stdin.write(normalized + '\r\n'); return { ok: true, via: 'stdin' }; }
    catch (e) { return { ok: false, error: e?.message || 'Could not send the command.' }; }
  }
  return { ok: false, error: 'Server is not running.' };
}

// v2.0.0 (M8 full re-attach): adopt a server we did NOT spawn this session (a tier-2 orphan the
// user chose to Reconnect to). We cannot recover stdin/stdout of a foreign process, so:
//   - ctx.serverProcess becomes a lightweight stub { pid, adopted:true, stdin:null, ... }
//   - console commands go through RCON (routes by port, lifecycle-independent)
//   - metrics resume automatically (metricsTick uses ctx.serverProcess.pid)
//   - a liveness poll replaces the missing 'exit' event
// Guards: pid must be alive, java, and match the recorded start time (PID-reuse). Never throws.
async function adoptProcess(ctx, stored, deps) {
  deps = deps || {};
  const getInfo = deps.getInfo || (p => platform.getProcessInfo(p));
  const pid = Number(stored && stored.pid);
  if (!Number.isFinite(pid) || pid <= 0) return { ok: false, error: 'No pid to adopt.' };
  let info = null;
  try { info = await getInfo(pid); } catch { info = null; }
  if (!info || info.alive !== true) return { ok: false, error: 'The server process has already exited.' };
  const recorded = Number(stored.processStartedAt), actual = Number(info.startTimeMs);
  if (Number.isFinite(recorded) && recorded > 0 && Number.isFinite(actual) && actual > 0 && Math.abs(recorded - actual) > 2000) {
    return { ok: false, error: 'That pid was reused by another process — refusing to adopt it.' };
  }
  if (!/java|pumpkin/i.test(String(info.name || ''))) return { ok: false, error: `That pid is "${info.name || 'unknown'}", not a java server.` };

  const instId = ctx.inst();
  ctx.currentServerPath = stored.serverPath || ctx.currentServerPath;
  ctx.runtimeInstanceId = instId;
  ctx.serverProcess = { pid, adopted: true, killed: false, stdin: null, stdout: null, stderr: null };
  ctx.monitoredPid = null;
  ctx.previousCpu = null;
  ctx.manualStop = false;
  ctx.waitingForDone = false;
  ctx.live = { tps: null, mspt: null, players: [] };
  ctx.setServerStatus('running');
  setInstanceStatus(instId, 'running');

  // Attach RCON so console commands work on the adopted process.
  try {
    const sf = serverFiles(stored.serverPath);
    const props = sf.properties || {};
    const isEnabledSpark = f => /^spark[\W_]/i.test(String(f)) && !/\.disabled$/i.test(String(f));
    ctx.sparkAvailable = (sf.mods || []).some(isEnabledSpark) || (sf.plugins || []).some(isEnabledSpark);
    // Read the ADOPTED instance's own settings (not the active one) for its RCON port/password.
    const s = require('./settings.js').loadSettingsFor(instId);
    const port = Number(s.rconPort) || Number(props['rcon.port']);
    const password = String(s.rconPassword || props['rcon.password'] || '');
    if (port && password) connectRcon(ctx, { port, password }, instId);
    else ctx.appendLog('Adopted server has no RCON configured — console commands may be unavailable.', 'system');
  } catch {}

  ctx.appendLog(`Reconnected to a running server (pid ${pid}). Console uses RCON; the process log is not available for an adopted server.`, 'system');
  ctx.pushFiles();
  startAdoptedWatch(ctx, instId, pid, deps);
  return { ok: true, pid };
}

// Shared "server is now stopped" tail: clear the live readout, flip status, repaint live + files.
// Called by the spawn teardown and the adopted-process watch so the two cannot drift (gotcha #20).
function resetLiveToStopped(ctx) {
  ctx.live = { tps: null, mspt: null, players: [] };
  ctx.setServerStatus('stopped');
  ctx.send('server:live', ctx.live);
  ctx.pushFiles();
}

// Liveness poll for an adopted process (no 'exit' event is available for a foreign pid). When the
// pid disappears, run the same cleanup the spawn exit handler would: stop status, clear the runtime
// record, close RCON. Auto-restart is NOT applied to an adopted server (we did not start it).
function startAdoptedWatch(ctx, instId, pid, deps) {
  deps = deps || {};
  const getInfo = deps.getInfo || (p => platform.getProcessInfo(p));
  clearInterval(ctx.adoptWatchTimer);
  ctx.adoptWatchTimer = setInterval(() => {
    ctx.runInInstance(instId, async () => {
      const proc = ctx.serverProcess;
      if (!proc || !proc.adopted || proc.pid !== pid) { clearInterval(ctx.adoptWatchTimer); ctx.adoptWatchTimer = null; return; }
      let info = null;
      try { info = await getInfo(pid); } catch { info = null; }
      if (info && info.alive === true) return;
      clearInterval(ctx.adoptWatchTimer); ctx.adoptWatchTimer = null;
      clearInstanceProcess(ctx.runtimeInstanceId || instId);
      closeRcon(ctx);
      ctx.appendLog('The adopted server process has exited.', 'system');
      ctx.serverProcess = null;
      ctx.monitoredPid = null;
      ctx.previousCpu = null;
      resetLiveToStopped(ctx);
    }).catch(() => {});
  }, 5000);
}

async function startServerInternal(ctx, settings) {
  if (ctx.serverStatus !== 'stopped') return { ok: false, error: ctx.serverStatus === 'starting' ? 'Server is already starting.' : ctx.serverStatus === 'stopping' ? 'Server is still stopping — wait for it to finish.' : 'Server is already running.' };
  if (ctx.buildProcess) return { ok: false, error: 'A build (BuildTools) is still running in this folder — wait for it to finish, check the Console tab.' };
  // B5a: pin THIS spawn to the instance the caller targeted. IPC handlers already run inside
  // runInInstance(activeInstanceId); callbacks below are wrapped in runInInstance(instId) so an
  // instance switch mid-start can never write this server's status/process onto another instance.
  const instId = ctx.inst();
  const info = serverFiles(settings.serverPath);
  const isNative = info.engineType === 'native' || info.software === 'pumpkin' || info.software === 'horizon' || !!info.nativeBinary || ((info.hasPumpkinConfig || info.hasHorizonConfig) && !info.jar && !info.launchScript);
  // B5: RAM budget across running instances (Java/JVM only; native Pumpkin bypasses heap budgeting).
  if (!isNative) {
    // v13.2.1: secondary instances started via Remote UI / MCP / bulk start may not have javaInfo populated yet.
    if (!ctx.javaInfo || !ctx.javaInfo.ok) {
      try { ctx.javaInfo = await require('./java.js').detectJava((settings && settings.javaPath) || 'java'); } catch {}
    }
    const ramCheck = checkRamBudget(ctx, instId, settings);
    if (ramCheck.block) return { ok: false, error: ramCheck.message };
    if (ramCheck.warn) { try { ctx.appendLog(ramCheck.message, 'system'); } catch {} }
  }
  // A7: refuse a port already leased by another running instance.
  const portCheck = checkPortLease(ctx, instId, settings);
  if (portCheck.block) return { ok: false, error: portCheck.message };
  if (!isNative) {
    const error = validateStart(settings, ctx.javaInfo, serverFiles, requiredJavaForServer);
    if (error) return { ok: false, error };
  } else {
    const binName = info.nativeBinary || (process.platform === 'win32' ? 'pumpkin.exe' : 'pumpkin');
    const fullBin = path.join(settings.serverPath, binName);
    if (!fs.existsSync(fullBin)) {
      return { ok: false, error: `Native server executable "${binName}" was not found in the server folder.` };
    }
  }
  if (!readEula(settings.serverPath)) {
    if (!settings.autoEula) return { ok: false, error: 'Accept the Minecraft EULA in Settings before starting.' };
    writeEula(settings.serverPath);
  }
  const software = detectSoftware(info);
  ctx.currentSoftware = software;
  // PumpkinMC natively supports `tps` via stdin (`TPS: 20.0 MSPT: 1.25ms`).
  const isPumpkinEngine = software === 'pumpkin';
  ctx.tpsUnsupported = isNative && !isPumpkinEngine;
  if (ctx.tpsUnsupported && ctx.live) {
    ctx.live.tps = null;
    ctx.live.mspt = null;
  }
  // 2.4.0 / v11.0.0: detect enabled Spark (mod or plugin) so Fabric/Forge/NeoForge/Vanilla
  // servers report live TPS & MSPT via `spark tps`. Ignore `.disabled`/`.deactivated` jars.
  const isEnabledSpark = m => /spark/i.test(String(m || '')) && !/\.(disabled|deactivated)$/i.test(String(m || ''));
  try { ctx.sparkAvailable = (info.mods || []).some(isEnabledSpark) || (info.plugins || []).some(isEnabledSpark); } catch { ctx.sparkAvailable = false; }
  const isProxy = software === 'proxy';
  // M6: make sure RCON is enabled in server.properties with a per-instance port + password BEFORE
  // the server reads the file. Existing user RCON config is preserved (see desiredRconProps).
  let rconCfg = null;
  if (!isNative) {
    try { rconCfg = ensureRconInProperties(ctx, settings); } catch (e) { try { ctx.appendLog(`RCON setup skipped: ${e?.message || e}`, 'system'); } catch {} }
  }
  if (isNative) {
    const isHorizonEngine = software === 'horizon';
    if (isHorizonEngine) {
      try {
        const { hasHorizonResources, prepareHorizonServer } = require('./horizon-prepare.js');
        if (!hasHorizonResources(settings.serverPath)) {
          ctx.appendLog('Horizon resources not prepared yet — running horizon-prepare automatically…', 'system');
          const prep = await prepareHorizonServer(settings.serverPath, msg => {
            if (typeof msg === 'string') ctx.appendLog(msg, 'system');
          }, ctx);
          if (!prep.ok) {
            return { ok: false, error: prep.error || 'Horizon resources are not prepared yet.' };
          }
        }
      } catch (e) {
        return { ok: false, error: `Horizon prepare failed: ${e?.message || e}` };
      }
      try {
        const { syncPropertiesToToml } = require('./horizon-config.js');
        const tomlPath = path.join(settings.serverPath, 'server.toml');
        const existingToml = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, 'utf8') : '';
        const updated = syncPropertiesToToml(existingToml, info.properties || {});
        if (updated !== existingToml) require('./fs-utils.js').writeFileAtomic(tomlPath, updated);
      } catch {}
      const binName = info.nativeBinary || (process.platform === 'win32' ? 'horizon-server.exe' : 'horizon-server');
      const binPath = path.isAbsolute(binName) ? binName : path.join(settings.serverPath, binName);
      ctx.appendLog(`Starting native Horizon server (${binName} run)…`, 'system');
      ctx.manualStop = false;
      ctx.horizonForceStopSupported = false;
      spawnNativeServerProcess(ctx, settings.serverPath, binPath, ['--dir', settings.serverPath, 'run']);
    } else {
      try {
        const { resolvePumpkinTomlPath, syncPropertiesToPumpkinToml } = require('./pumpkin-config.js');
        const pInfo = resolvePumpkinTomlPath(settings.serverPath);
        if (pInfo) {
          const existingToml = pInfo.exists ? fs.readFileSync(pInfo.path, 'utf8') : '';
          const updated = syncPropertiesToPumpkinToml(existingToml, info.properties || {});
          if (updated !== existingToml) require('./fs-utils.js').writeFileAtomic(pInfo.path, updated);
        }
      } catch {}
      const binName = info.nativeBinary || (process.platform === 'win32' ? 'pumpkin.exe' : 'pumpkin');
      const binPath = path.isAbsolute(binName) ? binName : path.join(settings.serverPath, binName);
      ctx.appendLog(`Starting native Pumpkin server (${binName})…`, 'system');
      ctx.manualStop = false;
      spawnNativeServerProcess(ctx, settings.serverPath, binPath, []);
    }
  } else {
    const { customArgs, args } = buildLaunchArgs(settings, isProxy, info.jar);
    ctx.appendLog(`Starting ${info.launchScript || info.jar} with ${ctx.javaInfo.path}…`, 'system');
    ctx.manualStop = false;
    spawnServerProcess(ctx, settings.serverPath, info, customArgs, args);
  }

  try { if (!fs.existsSync(path.join(settings.serverPath, 'server.properties'))) ctx.appendLog('First start: server.properties does not exist yet — the "Failed to load properties" ERROR below is expected; the server creates the file on its own and continues.', 'system'); } catch {}

  ctx.monitoredPid = null;
  ctx.previousCpu = null;
  // v12.0.0 (Issue #2): reset live metrics ring buffers cleanly on start/restart so stale
  // pre-restart TPS/RAM/CPU samples never bleed into the new session chart.
  ctx.metricsHistory = [];
  ctx.metricsLong = [];
  ctx.live = { tps: null, mspt: null, players: [] };
  ctx.send('server:metrics-reset', { startedAt: Date.now() });
  ctx.send('server:live', ctx.live);
  ctx.waitingForDone = !isProxy;
  const startedProcess = ctx.serverProcess;
  // B5a: process events fire OUTSIDE the IPC handler's async context. Re-enter the spawn's
  // instance for every callback so a background server's stdout/exit can never read or write the
  // ACTIVE instance's serverStatus/process fields. setTimeout/setInterval created inside a
  // wrapped callback inherit the AsyncLocalStorage context, so nested timers stay pinned too.
  const inInst = (fn) => (...a) => ctx.runInInstance(instId, () => fn(...a));
  let doneWatchdog = null; // re-armed on every boot output line; fires when the server goes quiet

  // Shared teardown for the error + exit handlers: clears every per-instance runtime field and
  // repaints. Extracted so the two copies cannot drift out of sync (was an 11-line copy-paste).
  const teardown = () => {
    ctx.serverProcess = null;
    ctx.monitoredPid = null;
    ctx.previousCpu = null;
    ctx.waitingForDone = false;
    ctx.restartAfterStop = null;
    ctx.currentSoftware = null;
    clearInterval(ctx.autoPollTimer);
    clearInterval(ctx.shutdownTimer); ctx.shutdownTimer = null;
    clearTimeout(ctx.stabilityTimer); ctx.stabilityTimer = null;
    clearTimeout(doneWatchdog);
    try { if (startedProcess.stdout) startedProcess.stdout.removeAllListeners(); } catch {}
    try { if (startedProcess.stderr) startedProcess.stderr.removeAllListeners(); } catch {}
    try { startedProcess.removeAllListeners(); } catch {}
    resetLiveToStopped(ctx);
    releaseIdlePsHost(ctx);
  };

  ctx.serverProcess.on('error', inInst(err => {
    clearInstanceProcess(ctx.runtimeInstanceId || instId);
    closeRcon(ctx);
    ctx.appendLog(`Could not launch the server process: ${err.message}`, 'error');
    if (ctx.serverProcess !== startedProcess) return;
    teardown();
  }));

  // Status watchdog: flip 'starting' -> 'running' when the server goes QUIET, not on a fixed clock.
  // A big modpack can boot for minutes while still printing output; a hard 15s timer flipped the
  // status to 'running' mid-boot (the "already running while still loading" bug). Re-armed on every
  // output line (see the stdout handler below) and cleared the moment a real "Done (…)" is seen.
  const armDoneWatchdog = () => {
    clearTimeout(doneWatchdog);
    doneWatchdog = setTimeout(inInst(() => {
      if (ctx.waitingForDone && ctx.serverProcess === startedProcess) {
        ctx.waitingForDone = false;
        startAutoPoll(ctx, software);
        ctx.setServerStatus('running');
        try { require('./tunnel.js').autoStartTunnel(ctx).catch(() => {}); } catch {}
      }
    }), 15000);
  };
  armDoneWatchdog();
  setTimeout(inInst(() => { if (ctx.serverProcess === startedProcess) ctx.restartAttempts = 0; }), 30000);

  const handleStdoutLine = x => {
      // Strip ANSI / Minecraft color codes upfront so readiness detection, auto-poll suppression
      // (PumpkinMC colors its `TPS: 20.0 MSPT: 1.25ms` output with ANSI escapes), and webhooks
      // all inspect clean text.
      const cleanLine = stripLogColors(x);
      if (software === 'horizon' && cleanLine.includes('[horizon] force-stop-v1')) {
        ctx.horizonForceStopSupported = true;
      }
      if (software === 'pumpkin' && /No interactive console to confirm permissions for plugin/i.test(cleanLine)) {
        ctx.appendLog('Tip: Pumpkin requires pre-approving plugin permissions in pumpkin.toml ([plugins.overrides."<name>"] allowed_permissions = [...] or [plugins] ask_permission_confirmation = false) when running non-interactively.', 'system');
      }
      // Any output while we are still waiting means boot is still in progress -> push the quiet
      // watchdog out, so a slow modpack is never flipped to 'running' mid-load.
      if (ctx.waitingForDone) armDoneWatchdog();
      if (ctx.waitingForDone && (/\bDone \([^)]*\)!/i.test(cleanLine) || (isNative && /listening on|server started|started server|server is now running/i.test(cleanLine)))) {
        ctx.waitingForDone = false;
        clearTimeout(doneWatchdog);
        startAutoPoll(ctx, software);
        ctx.restartAttempts = 0;
        ctx.setServerStatus('running');
        ctx.pushFiles();
        // v6.0.0 F1: notify the user's webhook that the server is up (fail-silent).
        fireWebhook(ctx, { type: 'start' });
        // M6: the server is now accepting RCON connections — attach (stdin stays as fallback).
        try { connectRcon(ctx, rconCfg, instId); } catch {}
        try { require('./tunnel.js').autoStartTunnel(ctx).catch(() => {}); } catch {}
      }
      // Suppress the echo of our OWN auto-poll commands + any "unknown command" reply they cause.
      // Give manual commands a 3s grace window so slow/erroneous user commands are never swallowed.
      const duringPoll = Date.now() < ctx.suppressStatusUntil && Date.now() - ctx.lastManualCommandAt > 3000;
      if (duringPoll && /Unknown or incomplete command|see below for error|<--\[HERE\]/i.test(cleanLine)) {
        ctx.tpsUnsupported = true;
      }
      const cleanBody = cleanLine.replace(/^((?:\[[^\]]*\]|⚡)\s*:?\s*)+/, '').trim();
      const isAutoPollStatus = duringPoll
        && (/(spark-worker-pool|\[⚡\]|players online|TPS from last|Tick durations|CPU usage from last|The game is running|Target tick rate:|Average time per tick:|Percentiles:|Mean tick time|Mean TPS|Dim \d+\s*:|Overall:|\bTPS:\s*[\d.]+\s*MSPT:|\(system\)|\(process\)|Unknown or incomplete command|see below for error|<--\[HERE\]|^forge tps$|^tps$|^tick query$|^spark tps$|^list$)/i.test(cleanLine)
          || /^\*?[\d.]+(?:[,;/\s]+\*?[\d.]+){2,}$/.test(cleanBody));
      if (!isAutoPollStatus) ctx.appendLog(x);
      // v6.0.0 F1 / v9.0.2: fire player_join & player_leave webhooks (and refresh Discord RPC) on live player changes.
      try {
        const j = cleanLine.match(/(?:^|[:\]\s])\s*([\w.-]{1,16})\s+joined the game/i);
        if (j && !ctx.live.players.includes(j[1])) {
          fireWebhook(ctx, { type: 'player_join', player: j[1], playersOnline: ctx.live.players.length + 1 });
        }
        const l = cleanLine.match(/(?:^|[:\]\s])\s*([\w.-]{1,16})\s+left the game/i);
        if (l && ctx.live.players.includes(l[1])) {
          fireWebhook(ctx, { type: 'player_leave', player: l[1], playersOnline: Math.max(0, ctx.live.players.length - 1) });
        }
      } catch {}
      const prevPlayersLen = Array.isArray(ctx.live.players) ? ctx.live.players.length : 0;
      const prevTps = ctx.live.tps;
      parseServerLine(x, ctx.live, ctx.send);
      try { require('./lag-spikes.js').observeConsoleForSpark(ctx, x); } catch {}
      if (ctx.discordRpc && (prevPlayersLen !== (ctx.live.players || []).length || prevTps !== ctx.live.tps)) {
        try { ctx.discordRpc.updateFromContext(ctx); } catch {}
      }
  };
  const stdoutSplitter = createLineSplitter(handleStdoutLine);
  ctx.serverProcess.stdout.on('data', inInst(d => stdoutSplitter.push(d)));
  ctx.serverProcess.stdout.on('end', inInst(() => stdoutSplitter.flush()));

  const stderrSplitter = createLineSplitter(x => {
      ctx.appendLog(x, 'error');
      parseServerLine(x, ctx.live, ctx.send);
      const unrec = x.match(/Unrecognized VM option '([^']+)'/i);
      if (unrec) {
        ctx.hasJvmOptionError = true;
        ctx.appendLog(`JVM startup failure: The option '${unrec[1]}' is not recognized by this Java runtime. Open Settings > Memory & JVM and switch to Aikar's flags or G1 tuned.`, 'error');
      }
  });
  ctx.serverProcess.stderr.on('data', inInst(d => stderrSplitter.push(d)));
  ctx.serverProcess.stderr.on('end', inInst(() => stderrSplitter.flush()));
  ctx.serverProcess.on('exit', inInst((code, signal) => {
    if (!ctx.serverProcess) return;
    clearInstanceProcess(ctx.runtimeInstanceId || instId);
    closeRcon(ctx);
    ctx.appendLog(`Server stopped (code ${code ?? 'none'}, ${signal || 'normal'}).`, 'system');
    const wasManual = ctx.manualStop;
    ctx.manualStop = false;
    // Horizon uses exit code 75 (RESTART_EXIT_CODE) for supervised /restart requests; treat as clean restart, not crash.
    // Guard with a bounded rapid-restart counter + delay so a crash loop returning 75 cannot spin forever.
    const isHorizonSupervisedRestart = software === 'horizon' && code === 75 && !wasManual;
    if (isHorizonSupervisedRestart) {
      const now = Date.now();
      const lastAt = ctx._horizonLastRestart75At || 0;
      if (now - lastAt > 30000) ctx._horizonRestart75Count = 0;
      ctx._horizonRestart75Count = (ctx._horizonRestart75Count || 0) + 1;
      ctx._horizonLastRestart75At = now;
      if (ctx._horizonRestart75Count > 3) {
        ctx.appendLog('Horizon exited with restart code 75 more than 3 times in 30s — stopping auto-restart loop.', 'error');
        ctx._horizonRestart75Count = 0;
        teardown();
        return;
      }
      const delayMs = Math.min(5000, 1000 * ctx._horizonRestart75Count);
      ctx.appendLog(`Horizon requested a supervised restart (exit code 75) — relaunching in ${Math.round(delayMs / 1000)}s…`, 'system');
      teardown();
      setTimeout(() => {
        if (!ctx.serverProcess && !ctx.manualStop) {
          startServerInternal(ctx, settings).catch(() => {});
        }
      }, delayMs);
      return;
    }
    // v3.2.0 D4: classify the run (stable if it survived long enough) and surface a rollback
    // recommendation. Guarded - stability tracking must never break teardown. Acting on the decision
    // (an actual deploy rollback) is deliberately left to the caller; this only persists + logs.
    try {
      const st = require('./stability.js');
      // 4.4.0: a user-requested Stop is 'manual' — it must not count as an unstable run, and it
      // must not re-log the rollback warning (the streak is preserved on disk for a later real crash).
      const rec = st.noteExit(ctx.runtimeInstanceId || instId, { code, manual: wasManual });
      if (!wasManual && !ctx.hasJvmOptionError) {
        const d = st.decideRollback(rec);
        if (d.rollback) ctx.appendLog(`Stability: ${d.reason} - rollback recommended.`, 'error');
      }
    } catch {}
    // v6.1.0 C2 / v13.2.1: Automatic rollback ONLY on abnormal crash exit (code !== 0) shortly after a content update.
    // A clean exit (code === 0, e.g. in-game /stop or scheduled stop) must NOT roll back updated mods.
    try {
      clearTimeout(ctx.stabilityTimer);
      if (ctx.pendingUpdateSession) {
        const isCrashExit = !wasManual && code !== 0;
        if (isCrashExit) {
          const { rollbackLastUpdate } = require('./content-updates.js');
          const rb = rollbackLastUpdate(ctx.currentServerPath, ctx.pendingUpdateSession);
          if (rb && rb.ok && rb.rolledBackCount > 0) {
            ctx.appendLog(`Stability guard: Server crashed after content update. Rolled back ${rb.rolledBackCount} item(s) to restore stability.`, 'error');
            if (typeof ctx.send === 'function') ctx.send('content:update-rolled-back', { sessionId: ctx.pendingUpdateSession, rolledBack: rb.rolledBack });
          }
        } else {
          try { require('./content-updates.js').confirmUpdateSession(ctx.currentServerPath, ctx.pendingUpdateSession); } catch {}
        }
        ctx.pendingUpdateSession = null;
      }
    } catch {}
    // v6.0.0 D2: on an UNEXPECTED exit, analyse the newest crash report (if any) and push a summary to
    // the renderer so the console can show a plain-language cause + fixes without leaving the app.
    // F1: also fire the crash (or manual stop) webhook here.
    if (!wasManual) {
      let crashCat = null;
      let crashHint = null;
      try {
        const doctor = require('./mcp/doctor.js');
        const latest = doctor.latestCrashReport(ctx.currentServerPath);
        if (latest) {
          const text = fs.readFileSync(latest.file, 'utf8');
          const cls = doctor.classifyCrash(text);
          crashCat = cls.category;
          const sum = doctor.summarizeCrashText(text);
          crashHint = sum.cause || sum.description || (Array.isArray(cls.hints) && cls.hints[0]) || null;
          ctx.send('crash:analysis', { name: latest.name, category: cls.category, confidence: cls.confidence, hints: cls.hints, description: sum.description, version: sum.version, cause: sum.cause });
          ctx.appendLog(`Crash report analysed: ${cls.category} (${cls.confidence}). Open the crash panel for details.`, 'error');
        }
      } catch {}
      fireWebhook(ctx, { type: 'crash', detail: crashCat || `exit code ${code ?? 'none'}`, hint: crashHint, uptimeMs: ctx.startedAt ? Date.now() - ctx.startedAt : 0 });
    } else {
      fireWebhook(ctx, { type: 'stop', uptimeMs: ctx.startedAt ? Date.now() - ctx.startedAt : 0 });
    }
    // A user-requested restart: relaunch with the settings captured at request time. teardown()
    // (just below) clears the flag, so read it first.
    const restartWith = ctx.restartAfterStop;
    teardown();
    // SECURITY: never leave public tunnels up once the server is down.
    try { require('./tunnel.js').stopTunnel(ctx); } catch {}
    try { require('./pinggy-tunnel.js').stopPinggy(ctx); } catch {}
    if (restartWith) {
      ctx.appendLog('Restarting server…', 'system');
      startServerInternal(ctx, restartWith).catch(() => {});
      return;
    }
    handleAutoRestart(ctx, wasManual, code);
  }));

  ctx.setServerStatus(isProxy ? 'running' : 'starting');
  ctx.pushFiles();
  return { ok: true };
}

// Shared graceful stop for server:stop and server:restart. `restartSettings` (restart only) is
// stashed so the process 'exit' handler relaunches instead of just going idle. Escalates if the
// server hangs (stop -> 15s -> SIGTERM/taskkill -> 5s -> force kill), logging the instance.
async function requestStop(ctx, restartSettings) {
  if (ctx.serverStatus === 'stopped' || ctx.serverStatus === 'stopping') return { ok: false, error: ctx.serverStatus === 'stopping' ? 'Server is already stopping.' : 'Server is not running.' };
  if (!ctx.serverProcess) return { ok: false, error: 'Server is not running.' };
  ctx.restartAfterStop = restartSettings || null;
  ctx.manualStop = true;
  clearTimeout(ctx.restartTimer);
  ctx.setServerStatus('stopping');
  // An ADOPTED process (re-attached after a crash) has no stdin — send the stop via RCON instead.
  if (ctx.serverProcess.adopted) {
    try { await sendConsoleCommand(ctx, 'stop'); } catch {}
  } else {
    try { ctx.serverProcess.stdin.write('stop\r\n'); } catch {}
  }
  scheduleGracefulEscalation(ctx, ctx.inst(), ctx.serverProcess);
  return { ok: true };
}

function releaseIdlePsHost(ctx) {
  try {
    const anyAlive = ctx && ctx.instances && [...ctx.instances.values()].some(st => st && (st.serverProcess || st.serverStatus !== 'stopped'));
    if (!anyAlive) require('./platform/ps-host.js').idleStop();
  } catch {}
}

function registerServer(ipcMain, ctx) {
  // BUGFIX: an unexpected throw inside startServerInternal (bad folder perms,
  // corrupt files, spawn edge cases) used to reject the invoke — the renderer
  // await then threw with NO toast, so Start looked completely dead. Always
  // resolve with {ok:false} so the user sees the reason.
  ipcMain.handle('server:start', async (_, settings) => {
    ctx.restartAttempts = 0;
    try {
      return await startServerInternal(ctx, settings);
    } catch (error) {
      try { ctx.appendLog(`Start failed: ${error?.message || error}`, 'error'); } catch {}
      return { ok: false, error: error?.message || 'Could not start the server for an unknown reason.' };
    }
  });
  ipcMain.handle('server:command', async (_, command) => {
    if (!ctx.serverProcess) return { ok: false, error: 'Server is not running.' };
    // SECURITY: stdin.write appends \r\n — an embedded newline would execute
    // as a SECOND console command (e.g. `kick Notch\nstop` from a crafted
    // player name). Console input is single-line by design; reject multi-line.
    const { isSafeConsoleCommand } = require('./validate.js');
    if (!isSafeConsoleCommand(command)) return { ok: false, error: 'Invalid command — single line only, max 2000 characters.' };
    // M6: prefer RCON; stdin fallback keeps early-boot commands working.
    return await sendConsoleCommand(ctx, command.trim());
  });
  ipcMain.handle('server:stop', async () => requestStop(ctx));
  ipcMain.handle('server:restart', async (_, settings) => {
    if (ctx.serverStatus === 'stopped' || !ctx.serverProcess) return { ok: false, error: 'Server is not running.' };
    return requestStop(ctx, settings || loadSettings());
  });
  // FEATURE: force-stop (kill) — graceful "stop" goes through the game's own
  // save+shutdown, which hangs when the server is frozen mid-start or stuck
  // (heavy mod, deadlock, runaway GC). This terminates the process tree
  // immediately instead of erroring like server:stop does while 'stopping'.
  // Allowed from starting/running/stopping — only a fully stopped server is
  // rejected. Unsaved progress may be lost; the renderer confirms first.
  ipcMain.handle('server:force-stop', async () => {
    try {
      return await forceStopServer(ctx);
    } catch (error) {
      return { ok: false, error: error?.message || 'Could not force-stop the server.' };
    }
  });

  // v13.0.0 Pillar 5: Lag Spike Timeline & Spark Profiler Diagnostics
  ipcMain.handle('perf:lag-spikes-list', async () => {
    try {
      const ls = require('./lag-spikes.js');
      const id = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
      return { ok: true, spikes: ls.listSpikes(id), sparkReports: ls.listSparkReports(id) };
    } catch (e) { return { ok: false, error: e?.message || 'Could not load lag spikes.' }; }
  });
  ipcMain.handle('perf:lag-spikes-clear', async () => {
    try {
      const id = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
      return require('./lag-spikes.js').clearSpikes(id);
    } catch (e) { return { ok: false, error: e?.message || 'Could not clear lag spikes.' }; }
  });
  ipcMain.handle('perf:spark-run', async (_, { action } = {}) => {
    try {
      if (!ctx.serverProcess || ctx.serverStatus === 'stopped') {
        return { ok: false, error: 'Start the server before running Spark diagnostics.' };
      }
      const cmd = require('./lag-spikes.js').getSparkCommand(action);
      if (!cmd) return { ok: false, error: 'Unknown Spark action.' };
      const r = await sendConsoleCommand(ctx, cmd);
      if (r && r.reply) {
        try { require('./lag-spikes.js').observeConsoleForSpark(ctx, r.reply); } catch {}
      }
      return r && r.ok ? { ok: true, command: cmd, reply: r.reply || '' } : { ok: false, error: (r && r.error) || 'Failed to run Spark command.' };
    } catch (e) { return { ok: false, error: e?.message || 'Failed to run Spark command.' }; }
  });
}

// Phase C (item 16): watch a stopping server and escalate if it does not exit. Each tick runs
// inside runInInstance(instId) so ctx.serverProcess/monitoredPid resolve to THIS instance.
function scheduleGracefulEscalation(ctx, instId, proc) {
  clearInterval(ctx.shutdownTimer);
  const t0 = Date.now();
  const termAt = t0 + 15000; // after the game's own stop had 15s to save + exit
  const killAt = termAt + 5000; // after SIGTERM/taskkill had 5s
  let phase = 'graceful';
  const tick = () => {
    if (ctx.serverProcess !== proc) { clearInterval(ctx.shutdownTimer); ctx.shutdownTimer = null; return; }
    const now = Date.now();
    if (phase === 'graceful' && now >= termAt) {
      phase = 'term';
      ctx.appendLog('Server did not stop within 15s — terminating the process…', 'system');
      try { killTree(proc.pid); } catch {}
    } else if (phase === 'term' && now >= killAt) {
      phase = 'kill';
      clearInterval(ctx.shutdownTimer); ctx.shutdownTimer = null;
      ctx.appendLog(`Instance "${instId}" ignored a graceful stop and did not exit — FORCE killing it. The world may not be fully saved.`, 'error');
      try { process.kill(proc.pid, 'SIGKILL'); } catch {}
      try { if (ctx.monitoredPid) process.kill(ctx.monitoredPid, 'SIGKILL'); } catch {}
    }
  };
  ctx.shutdownTimer = setInterval(() => ctx.runInInstance(instId, tick), 500);
}

async function forceStopServer(ctx) {
  const proc = ctx.serverProcess;
  if (!proc || ctx.serverStatus === 'stopped') return { ok: false, error: 'Server is not running.' };
  const rootPid = proc.pid;
  const trackedPid = ctx.monitoredPid;
  ctx.manualStop = true; // the exit handler must not auto-restart our own kill
  ctx.restartAfterStop = null; // force stop cancels any queued restart
  clearTimeout(ctx.restartTimer);
  clearInterval(ctx.autoPollTimer);
  clearInterval(ctx.shutdownTimer); ctx.shutdownTimer = null;
  try {
    if (proc.stdin?.writable) {
      proc.stdin.write(ctx.currentSoftware === 'horizon' && ctx.horizonForceStopSupported ? 'horizon:force-stop\r\n' : 'stop\r\n');
    }
  } catch {}
  ctx.appendLog('Force stop requested — terminating the server process…', 'system');
  ctx.setServerStatus('stopping');
  killTree(rootPid);
  // v6.0.0 FIX (real process leak): kill the TRACKED java pid on EVERY platform. On Windows a
  // server launched via run.bat often detaches java (`start /b java ...`), so killing the cmd.exe
  // tree alone (taskkill /T) leaves java.exe running as an orphan that never exits. On POSIX the
  // java process is a grandchild of the bash we spawned. ctx.monitoredPid is the real java pid the
  // metrics sampler resolved, so kill it directly even when no ancestor walk would find it.
  if (trackedPid && trackedPid !== rootPid) { try { killTree(trackedPid); } catch {} }
  // Best effort: when monitoredPid was never resolved (a fast force-stop), hunt a descendant once.
  try {
    const javaPid = await Promise.race([
      ((ctx.tpsUnsupported || ctx.currentSoftware === 'pumpkin' || ctx.currentSoftware === 'horizon' || ctx.currentSoftware === 'native') && typeof platform.findServerDescendant === 'function')
        ? platform.findServerDescendant(rootPid)
        : platform.findJavaDescendant(rootPid),
      new Promise(resolve => setTimeout(() => resolve(null), 4000))
    ]).catch(() => null);
    if (javaPid && javaPid !== rootPid && javaPid !== trackedPid) killTree(javaPid);
  } catch {}
  // Whatever is still alive after 3s gets force-killed on both the parent and the java pid.
  const t = setTimeout(() => {
    if (ctx.serverProcess === proc) {
      try { killTree(rootPid); } catch {}
      try { if (trackedPid) killTree(trackedPid); } catch {}
    }
    releaseIdlePsHost(ctx);
  }, 3000);
  if (t.unref) t.unref();
  releaseIdlePsHost(ctx);
  return { ok: true };
}

module.exports = { startServerInternal, forceStopServer, startAutoPoll, startMetrics, registerServer, parseMetricValue, checkRamBudget, checkPortLease, scheduleGracefulEscalation, sendConsoleCommand, connectRcon, closeRcon, ensureRconInProperties, adoptProcess, startAdoptedWatch, requestStop, handleAutoRestart, createLineSplitter, isCommandErrorReply, normalizeConsoleCommand, stripLogColors, formatJvmRamFlag, buildLaunchArgs };
