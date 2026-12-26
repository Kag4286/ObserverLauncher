// MCP Server Doctor diagnostics, crash analysis, performance metrics, and autonomous repair handlers.
const fs = require('fs');
const path = require('path');
const { serverFiles, readEula } = require('../main/server-files.js');
const { loadSettings, loadSettingsFor } = require('../main/settings.js');
const { javaMajor } = require('../main/java.js');
const { requiredJavaForServer } = require('../main/server-java.js');
const { detectServerTarget } = require('../main/server-compat.js');
const { findMarketProject } = require('../main/marketplace.js');
const doctor = require('./doctor.js');
const repair = require('./repair.js');
const { needPath } = require('./tools-common.js');
const { tSetProperty } = require('./tools-status.js');
const { tRestoreBackup } = require('./tools-files.js');
const { tCheckModCompat, tInstallFromMarket } = require('./tools-content.js');

async function tReadCrashReport(ctx, a) {
  const root = needPath(ctx);
  const name = String((a && a.name) || '');
  let pick = name ? doctor.resolveCrashReport(root, name) : null;
  if (name && !pick) return { ok: false, error: 'Crash report not found: ' + name };
  if (!pick) { const latest = doctor.latestCrashReport(root); if (!latest) return { ok: true, result: { found: false } }; pick = latest.file; }
  let text = '';
  try { text = doctor.maskSecrets(require('../main/logger.js').scrubSecrets(fs.readFileSync(pick, 'utf8'))); } catch (e) { return { ok: false, error: 'Could not read: ' + (e.code || e.message) }; }
  const summary = doctor.scrubCrashSummary(doctor.summarizeCrashText(text));
  let classification = doctor.classifyCrash(text);
  let fromLog = { missingDeps: [], skippedJars: [] };
  try { const tail = doctor.tailLogFile(root, { lines: 500 }); if (tail.ok) fromLog = doctor.scanLogForMissingDeps((tail.lines || []).join('\n')); } catch {}
  if (fromLog.missingDeps.length || fromLog.skippedJars.length) {
    classification = { category: fromLog.missingDeps.length ? 'mod-dependency' : 'loader-mismatch', confidence: 'high', hints: fromLog.missingDeps.length ? ['Install the missing dependency mod(s) listed in missingDeps, then restart.'] : ['Remove the listed jars that are for a different loader.'] };
  }
  const missing = fromLog.missingDeps.map(d => d.modId);
  return { ok: true, result: { found: true, file: path.basename(pick), classification, missing, fromLog, ...summary } };
}

async function tDiagnoseServer(ctx) {
  const root = ctx.currentServerPath || '';
  const s = loadSettingsFor ? loadSettingsFor(ctx.inst ? ctx.inst() : undefined) : loadSettings();
  let files = {}; try { files = serverFiles(root); } catch {}
  const javaRequired = requiredJavaForServer(root, serverFiles) || null;
  let eulaAccepted = false; try { eulaAccepted = readEula(root); } catch {}
  const port = Number(files.properties?.['server-port']) || 25565;
  let portFree = null;
  if (ctx.serverStatus === 'stopped') { try { portFree = (await doctor.checkPortFree(port)).free; } catch {} }
  const lastCrash = doctor.latestCrashReport(root);
  const isHorizon = files.target?.software === 'horizon' || !!files.hasHorizonConfig || /horizon/i.test(files.nativeBinary || '');
  const isPumpkin = !isHorizon && (files.target?.software === 'pumpkin' || !!files.hasPumpkinConfig || /pumpkin/i.test(files.nativeBinary || ''));
  const isNative = files.engineType === 'native' || !!files.nativeBinary || isPumpkin || isHorizon;
  const isEnabledSpark = m => /spark/i.test(String(m || '')) && !/\.(disabled|deactivated)$/i.test(String(m || ''));
  const hasSpark = (files.mods || []).some(isEnabledSpark) || (files.plugins || []).some(isEnabledSpark);
  const result = doctor.diagnoseFromData({
    serverPath: root, hasJar: !!files.jar, isNative, hasNativeBinary: !!files.nativeBinary, nativeBinary: files.nativeBinary,
    horizonPrepared: !!files.horizonPrepared,
    software: files.target?.software || (isHorizon ? 'horizon' : (isPumpkin || isNative ? 'pumpkin' : undefined)),
    loader: files.target?.loader || undefined,
    engineType: files.engineType, jar: files.jar,
    hasLaunchScript: !!files.launchScript, launchScript: files.launchScript,
    java: ctx.javaInfo, javaMajor: javaMajor(ctx.javaInfo?.version), javaRequired, eulaAccepted, port, portFree,
    worlds: files.worlds, backups: files.backups, memoryMax: s.memoryMax, jvmArgs: s.jvmArgs || '',
    modsCount: files.mods?.length || 0, pluginsCount: files.plugins?.length || 0, hasSpark,
    lastCrash: lastCrash ? lastCrash.name : null,
  });
  try {
    const cfgChecks = doctor.validateServerConfigs(root);
    if (cfgChecks.length) {
      result.checks.push(...cfgChecks);
      result.healthy = !result.checks.some(c => c.level === 'error');
    }
  } catch {}
  return { ok: true, result };
}

async function tAnalyzeConsole(ctx, a) {
  const n = Math.min(Math.max(1, Number(a.lines) || 500), 2000);
  const { scrubSecrets } = require('../main/logger.js');
  const buf = (ctx.consoleBuffer || []).slice(-n).map(l => ({ text: doctor.scrubPII(scrubSecrets(l.text)), type: l.type }));
  const analysis = doctor.analyzeConsoleLines(buf);
  return { ok: true, result: { scanned: buf.length, errors: analysis.errors, warns: analysis.warns, issues: analysis.issues } };
}

async function tExplainCrash(ctx, a) {
  const root = needPath(ctx);
  let pick = null;
  if (a && a.name) {
    const p = doctor.resolveCrashReport(root, a.name);
    if (!p) return { ok: false, error: 'Crash report not found: ' + a.name };
    let mtime = 0; try { mtime = fs.statSync(p).mtimeMs; } catch {}
    pick = { file: p, name: a.name, mtime };
  } else {
    pick = doctor.latestCrashReport(root);
  }
  if (!pick) return { ok: true, result: { found: false, message: 'No crash reports found in crash-reports/.' } };
  let text = '';
  try { text = doctor.maskSecrets(require('../main/logger.js').scrubSecrets(fs.readFileSync(pick.file, 'utf8'))); } catch (e) { return { ok: false, error: 'Could not read the crash report: ' + (e.code || e.message) }; }
  const classification = doctor.classifyCrash(text);
  let fromLog = { missingDeps: [], skippedJars: [] };
  try {
    const tail = doctor.tailLogFile(root, { lines: 400 });
    if (tail.ok) fromLog = doctor.scanLogForMissingDeps((tail.lines || []).join('\n'));
  } catch {}
  let finalClass = classification;
  if (fromLog.missingDeps.length || fromLog.skippedJars.length) {
    finalClass = { category: fromLog.missingDeps.length ? 'mod-dependency' : 'loader-mismatch', confidence: 'high', hints: fromLog.missingDeps.length ? ['Install the missing dependency mod(s) listed in missingDeps, then restart.'] : ['Remove the listed jars that are for a different loader.'] };
  }
  return { ok: true, result: { found: true, file: pick.name, mtime: pick.mtime, classification: finalClass, fromLog, ...doctor.scrubCrashSummary(doctor.summarizeCrashText(text)) } };
}

async function tListCrashReports(ctx) {
  const root = needPath(ctx);
  const reports = doctor.listCrashReports(root);
  return { ok: true, result: { count: reports.length, reports } };
}

async function tReadServerLog(ctx, a) {
  const root = needPath(ctx);
  const r = doctor.tailLogFile(root, { file: a.file, lines: a.lines, maxBytes: a.maxBytes });
  if (!r.ok) return { ok: false, error: r.error };
  const { scrubSecrets } = require('../main/logger.js');
  return { ok: true, result: { ...r, lines: (r.lines || []).map(l => doctor.scrubPII(scrubSecrets(l))) } };
}

async function tCheckPerformance(ctx) {
  const live = ctx.live || {};
  const tps = live.tps ?? null, mspt = live.mspt ?? null, players = (live.players || []).length;
  const notes = [];
  const push = (level, detail, fix) => notes.push({ level, detail, fix: fix || null });
  if (ctx.serverStatus !== 'running') push('info', 'Server is not running - live metrics are unavailable.');
  else if (tps == null) { const secs = Math.round((Date.now() - (ctx.startedAt || Date.now())) / 1000); push('info', `Metrics are still warming up (server has been up ~${Math.max(0, secs)}s) - retry in a few seconds.`); }
  if (tps != null) { if (tps < 15) push('error', `TPS ${tps} - the server is struggling.`, 'Reduce view-distance, remove heavy plugins, or allocate more RAM.'); else if (tps < 19) push('warn', `TPS ${tps} - mild lag.`, 'Consider lowering view-distance or plugin load.'); else push('ok', `TPS ${tps} - healthy.`); }
  if (mspt != null) { if (mspt > 50) push('error', `MSPT ${mspt}ms - above the 50ms tick budget.`, 'The main thread cannot keep up; reduce load.'); else if (mspt > 40) push('warn', `MSPT ${mspt}ms - close to the 50ms budget.`); else push('ok', `MSPT ${mspt}ms - healthy.`); }
  const hist = ctx.metricsHistory || [];
  const lastSample = hist[hist.length - 1] || null;
  const cpu = lastSample ? (lastSample.cpu ?? null) : null;
  const ram = lastSample ? (lastSample.ram ?? null) : null;
  if (ram != null) {
    const s = loadSettingsFor ? loadSettingsFor(ctx.inst ? ctx.inst() : undefined) : loadSettings();
    const maxRamMb = (Number(s.memoryMax) || 6) * 1024;
    if (ram > maxRamMb * 0.9) {
      push('warn', `RAM usage (${ram}MB) is near limit (${maxRamMb}MB).`, 'Consider allocating more RAM or finding memory leaks.');
    }
  }
  return { ok: true, result: { running: ctx.serverStatus === 'running', tps, mspt, cpu, ram, players, notes } };
}

async function tGetMetricsHistory(ctx, a) {
  const { queryHistory } = require('../main/server-metrics.js');
  const minutes = Math.min(Math.max(1, Number(a?.minutes) || 30), 180);
  const maxSamples = Math.min(Math.max(1, Number(a?.max_samples) || 60), 1000);
  const hist = ctx.metricsHistory || [];
  const q = queryHistory(hist, { minutes, maxSamples });
  return { ok: true, result: { minutes, ...q } };
}

async function tValidateConfig(ctx) {
  const root = needPath(ctx);
  const files = serverFiles(root);
  let worldDirs = [];
  try { worldDirs = fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch {}
  return { ok: true, result: { checks: doctor.validateProperties(files.properties || {}, worldDirs) } };
}

async function tCheckPort(ctx, a) {
  let port = Number(a.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    let props = {}; try { props = serverFiles(ctx.currentServerPath || '').properties || {}; } catch {}
    port = Number(props['server-port']) || 25565;
  }
  const r = await doctor.checkPortFree(port);
  let holder = null;
  if (r.free === false) {
    try {
      const instList = ctx.instances ? (ctx.instances instanceof Map ? Array.from(ctx.instances.entries()) : Array.isArray(ctx.instances) ? ctx.instances : Object.entries(ctx.instances)) : [];
      for (const [id, st] of instList) {
        if (!st || id === ctx.inst()) continue;
        const root = st.currentServerPath || st.serverPath;
        if (!root) continue;
        let p = 0; try { p = Number(serverFiles(root).properties?.['server-port']) || 0; } catch {}
        if (p === port) { holder = { type: 'instance', id, name: st.name || null }; break; }
      }
    } catch {}
    if (!holder) holder = { type: 'unknown' };
    let suggestion = null;
    for (let cand = port + 1; cand <= Math.min(65535, port + 20); cand++) {
      const c = await doctor.checkPortFree(cand);
      if (c.free === true) { suggestion = cand; break; }
    }
    r.holder = holder;
    r.suggestedPort = suggestion;
    r.hint = holder.type === 'instance'
      ? `Another ObserverLauncher instance (${holder.name || holder.id}) uses port ${port}. Stop it or change this instance's server-port.`
      : `Another process holds port ${port}.` + (suggestion ? ` Try server-port ${suggestion}.` : '');
  }
  return { ok: true, result: { port, ...r } };
}

async function tDoctorReport(ctx) {
  const diag = await tDiagnoseServer(ctx);
  const cons = await tAnalyzeConsole(ctx, { lines: 500 });
  const perf = await tCheckPerformance(ctx);
  let config = { checks: [] }; try { config = (await tValidateConfig(ctx)).result; } catch {}
  let crash = { found: false }; try { crash = (await tExplainCrash(ctx)).result; } catch {}
  let mods = null;
  try {
    const compat = (await tCheckModCompat(ctx)).result;
    if (compat && compat.modsScanned > 0) {
      mods = {
        totalMods: compat.modsScanned,
        issues: (compat.issues && compat.issues.length) || 0,
        missingDeps: (compat.missingDeps && compat.missingDeps.length) || 0,
        conflicts: (compat.conflicts && compat.conflicts.length) || 0,
        ok: compat.ok,
      };
    }
  } catch {}
  return { ok: true, result: { healthy: diag.result?.healthy ?? null, checks: diag.result?.checks || [], console: cons.result, performance: perf.result, config: config.checks, crash, ...(mods ? { mods } : {}) } };
}

async function tProposeFix(ctx) {
  const root = needPath(ctx);
  let diag = {}; try { diag = (await tDiagnoseServer(ctx)).result || {}; } catch {}
  let port = {}; try { port = (await tCheckPort(ctx, {})).result || {}; } catch {}
  let compat = {}; try { compat = (await tCheckModCompat(ctx)).result || {}; } catch {}
  let reports = []; try { reports = doctor.listCrashReports(root) || []; } catch {}
  let newestBackup = null; try { const b = serverFiles(root).backups || []; newestBackup = b[0] ? b[0].name : null; } catch {}
  let ram = {}; try { const s = loadSettingsFor(ctx.inst()); ram = repair.detectRamPressure(ctx.metricsHistory || [], (Number(s.memoryMax) || 6) * 1024, {}); } catch {}
  const crashLoop = repair.detectCrashLoop(reports, {});
  const facts = { issues: diag.checks || [], port, missingDeps: compat.missingDeps || [], crashLoop, ram, newestBackup };
  const r = repair.proposeRepair(facts);
  return { ok: true, result: { server: { mc: compat.server?.mc ?? null, loader: compat.server?.loader ?? null }, healthy: diag.healthy ?? null, diagnosis: { port, missingDeps: facts.missingDeps, crashLoop, ram }, plan: r.plan, summary: r.summary, note: 'Show this plan to the user. Call apply_fix with the same actions (confirmed) to run them. Nothing has changed yet.' } };
}

async function tApplyFix(ctx, a) {
  const items = Array.isArray(a && a.actions) ? a.actions : [];
  if (!items.length) return { ok: false, error: 'actions is required: pass the plan[] entries from propose_fix.' };
  const results = [];
  for (const it of items) {
    const action = it && it.action;
    const args = (it && it.args) || {};
    try {
      if (action === repair.ACTION.CHANGE_PORT) {
        const portKey = String(args.key || 'server-port').trim();
        if (!['server-port', 'rcon.port', 'query.port'].includes(portKey)) {
          results.push({ action, ok: false, error: `Refused: "${portKey}" is not an allowed port key.` });
          continue;
        }
        const r = await tSetProperty(ctx, { key: portKey, value: String(args.value) });
        results.push({ action, ok: r.ok !== false, result: r });
      } else if (action === repair.ACTION.INSTALL_DEPENDENCY) {
        let loader = '';
        try { const t = detectServerTarget(needPath(ctx), serverFiles(needPath(ctx))); loader = ['neoforge', 'forge', 'fabric', 'quilt'].includes(t.loader) ? t.loader : ''; } catch {}
        const found = await findMarketProject(String(args.query || ''), { loader });
        if (!found.ok || !found.item) {
          results.push({ action, ok: false, error: found.error || `No mod found matching "${args.query}".`, candidates: found.candidates || [] });
          continue;
        }
        const hit = found.item;
        const r = await tInstallFromMarket(ctx, { id: hit.id, kind: 'mod', source: 'modrinth', loader });
        results.push({ action, ok: r.ok !== false, name: hit.title, loader: loader || 'any', result: r });
      } else if (action === repair.ACTION.TUNE_PERFORMANCE) {
        let cur = 10; try { cur = Number(serverFiles(needPath(ctx)).properties['view-distance']) || 10; } catch {}
        const next = Math.max(4, cur - 2);
        const r = await tSetProperty(ctx, { key: 'view-distance', value: String(next) });
        results.push({ action, ok: r.ok !== false, detail: `view-distance ${cur} -> ${next}`, suggestMemoryIncrease: !!args.suggestMemoryIncrease, result: r });
      } else if (action === repair.ACTION.RESTORE_BACKUP) {
        const name = args.name || (() => { try { const b = serverFiles(needPath(ctx)).backups || []; return b[0] ? b[0].name : null; } catch { return null; } })();
        if (!name) { results.push({ action, ok: false, error: 'No backup available to restore.' }); continue; }
        const r = await tRestoreBackup(ctx, { name });
        results.push({ action, ok: r.ok !== false, name, result: r });
      } else {
        results.push({ action, ok: false, error: 'Unknown action: ' + action });
      }
    } catch (e) { results.push({ action, ok: false, error: e?.message || String(e) }); }
  }
  const okCount = results.filter(r => r.ok).length;
  return { ok: true, result: { applied: okCount, total: items.length, results, note: okCount < items.length ? 'Some fixes failed - see results. A restart may be needed for port/view-distance changes.' : 'All fixes applied. Restart the server if a port or view-distance changed.' } };
}

module.exports = {
  tReadCrashReport,
  tDiagnoseServer,
  tAnalyzeConsole,
  tExplainCrash,
  tListCrashReports,
  tReadServerLog,
  tCheckPerformance,
  tGetMetricsHistory,
  tValidateConfig,
  tCheckPort,
  tDoctorReport,
  tProposeFix,
  tApplyFix,
};
