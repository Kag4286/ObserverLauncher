// Auto-poll (split from server-lifecycle.js — behaviour unchanged, extended in 2.4.0).
// Every 5s while running, sends `list` (and tps/tick query for paper-like, `forge tps` for Forge /
// `spark tps` when the server has Spark and rejects `forge tps`) into the server stdin and
// suppresses the echoed status lines from the console.
//
// B3 (3.3.0): the TPS command is polled with change-detection instead of every tick. It makes the
// server COMPUTE stats (spark is the expensive case) and its 5s/1m/5m windows barely move within a
// single 5s poll, so the old every-tick send was mostly wasted work. `list` still runs every 5s.
const { parseServerLine } = require('./server-files.js');

const TPS_HEALTHY = 19.5;
const MANUAL_CMD_GRACE_MS = 3000;
const STDIN_SUPPRESS_MS = 1500;
// Pure: send the TPS command this tick? Always while TPS is unknown or lagging (catch a real
// problem fast), otherwise only every 3rd tick (15s). Exported so it is testable without timers.
function shouldPollTps(tick, tps) {
  if (tps == null || tps < TPS_HEALTHY) return true;
  return tick % 3 === 1; // healthy: first tick, then every 3rd (5s, then 15s)
}

function pollCommandsFor(ctx, software, tick) {
  const cmds = ['list'];
  if (!shouldPollTps(tick, ctx.live && ctx.live.tps)) return cmds;
  if (software === 'proxy') return cmds;
  if (ctx.tpsUnsupported) {
    // 2.4.0: the primary tps command failed before. If the server has Spark, use `spark tps`
    // (its output `TPS from last 5s, 10s, 1m...` is already parsed by parseServerLine).
    if (ctx.sparkAvailable) cmds.push('spark tps');
    return cmds;
  }
  if (software === 'paper-like' || software === 'pumpkin') {
    cmds.push('tps');
    if (software === 'paper-like') cmds.push('tick query');
  } else if (software === 'forge') {
    cmds.push(ctx.sparkAvailable ? 'spark tps' : 'forge tps');
  } else if (ctx.sparkAvailable) {
    // Fabric / Quilt / Vanilla servers with Spark installed: poll `spark tps` (async -> stdin
    // fallback) AND synchronous `tick query` (so adopted/RCON-only Fabric 1.20.3+ gets MSPT too).
    cmds.push('spark tps');
    if (software === 'fabric' || software === 'vanilla') cmds.push('tick query');
  } else if (software === 'fabric' || software === 'vanilla') {
    // MC 1.20.3+ supports `/tick query` natively (reports MSPT); rejected safely on older versions.
    cmds.push('tick query');
  }
  return cmds;
}

async function pollTick(ctx, software, tick) {
  // Never collide with a user's recent manual console command.
  if (Date.now() - (ctx.lastManualCommandAt || 0) < MANUAL_CMD_GRACE_MS) return;
  const cmds = pollCommandsFor(ctx, software, tick);
  const client = ctx.rcon;
  // Prefer RCON when connected: responses return directly over the RCON socket without touching
  // stdout or needing console output suppression.
  if (client && client.connected) {
    const stdinFallback = [];
    for (const cmd of cmds) {
      if (!client.connected) break;
      try {
        const resp = await client.exec(cmd);
        const text = String(resp || '');
        if (cmd !== 'list' && /Unknown or incomplete command|Unknown command|see below for error|<--\[HERE\]/i.test(text)) {
          // Only mark tpsUnsupported when the primary TPS command fails (never let an older MC
          // rejecting `tick query` silence `spark tps` or `tps`).
          if (cmd !== 'tick query' || !ctx.sparkAvailable) ctx.tpsUnsupported = true;
          continue;
        }
        // v11.0.0: Spark runs `spark tps` asynchronously on spark-worker-pool, so RCON often
        // receives an empty packet before Spark emits its lines. Fall back to stdin for `spark tps`
        // when RCON returns empty so stdout capture picks up TPS + MSPT cleanly.
        if (cmd === 'spark tps' && !text.trim()) {
          stdinFallback.push(cmd);
          continue;
        }
        if (ctx.live) {
          for (const line of text.split(/\r?\n/)) {
            if (line.trim()) parseServerLine(line, ctx.live, ctx.send || (() => {}));
          }
        }
      } catch {}
    }
    if (stdinFallback.length && ctx.serverProcess && ctx.serverProcess.stdin && ctx.serverProcess.stdin.writable) {
      ctx.suppressStatusUntil = Date.now() + STDIN_SUPPRESS_MS;
      try {
        for (const cmd of stdinFallback) ctx.serverProcess.stdin.write(cmd + '\r\n');
      } catch {}
    }
    return;
  }
  if (!ctx.serverProcess || !ctx.serverProcess.stdin || !ctx.serverProcess.stdin.writable) return;
  ctx.suppressStatusUntil = Date.now() + STDIN_SUPPRESS_MS;
  try {
    for (const cmd of cmds) ctx.serverProcess.stdin.write(cmd + '\r\n');
  } catch {}
}

function startAutoPoll(ctx, software) {
  clearInterval(ctx.autoPollTimer);
  let tick = 0; // per-interval, like the timer itself (fresh on each start)
  let inFlight = false;
  ctx.autoPollTimer = setInterval(() => {
    if (inFlight) return;
    tick++;
    inFlight = true;
    Promise.resolve(pollTick(ctx, software, tick)).finally(() => { inFlight = false; });
  }, 5000);
}

module.exports = { startAutoPoll, shouldPollTps, pollCommandsFor, pollTick };
