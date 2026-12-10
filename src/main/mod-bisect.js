// mod-bisect.js — Binary-Search Crash Mod Isolator (v13.1.0 Pillar 3)
// Finds a crashing mod in O(log2 N) restarts (~6-7 steps for 100 mods) with zero dependencies:
// - Snapshots exact initial enabled/disabled state of every jar in mods/
// - Auto-suggests pinning core library/API mods so half-splits don't false-crash on missing APIs
// - Persists session state atomically under <dataDir>/bisect/<instanceId>.json
// - Restores every mod to its exact original state on finish or abort (optionally keeping culprit disabled)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./data-dir.js');
const { safeTarget, writeFileAtomic } = require('./fs-utils.js');
const { serverFiles } = require('./server-files.js');

const CORE_LIB_RE = /(?:^|[-_+.])(fabric[-_]?api|quilted[-_]?fabric[-_]?api|architectury|cloth[-_]?config|kotlin[-_]?for[-_]?forge|kffmod|puzzles[-_]?lib|geckolib|owo[-_]?lib|yet[-_]?another[-_]?config[-_]?lib|yacl|balm|bookshelf|curios|cardinal[-_]?components|fzzy[-_]?config|moonlight|collective|resourceful[-_]?lib|supermartijn642|placeholder[-_]?api|cobweb|iceberg|citadel|placebo|framework)(?:$|[-_+.0-9])/i;

function safeInstKey(id) {
  const s = String(id == null ? '' : id).trim();
  if (/^[A-Za-z0-9_-]{1,64}$/.test(s)) return s;
  return 'x' + crypto.createHash('sha1').update(s || 'default').digest('hex').slice(0, 16);
}

function sessionFilePath(instId) {
  const dir = path.join(dataDir(), 'bisect');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return path.join(dir, `${safeInstKey(instId)}.json`);
}

function readSession(instId) {
  try {
    const raw = fs.readFileSync(sessionFilePath(instId), 'utf8');
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

function writeSession(instId, session) {
  writeFileAtomic(sessionFilePath(instId), JSON.stringify(session, null, 2));
}

function clearSession(instId) {
  try { fs.rmSync(sessionFilePath(instId), { force: true }); } catch {}
}

function isSuggestedCoreLib(fileName) {
  return CORE_LIB_RE.test(String(fileName || '').replace(/\.jar(\.disabled)?$/i, ''));
}

function setModEnabled(modsDir, baseJarName, enabled) {
  const cleanBase = path.basename(String(baseJarName || '')).replace(/\.disabled$/i, '');
  if (!cleanBase || !/\.jar$/i.test(cleanBase)) return false;
  const enabledPath = safeTarget(modsDir, cleanBase);
  const disabledPath = safeTarget(modsDir, `${cleanBase}.disabled`);
  if (!enabledPath || !disabledPath) return false;
  if (enabled) {
    if (fs.existsSync(enabledPath)) return true;
    if (fs.existsSync(disabledPath)) {
      fs.renameSync(disabledPath, enabledPath);
      return true;
    }
    return false;
  }
  if (fs.existsSync(disabledPath)) return true;
  if (fs.existsSync(enabledPath)) {
    fs.renameSync(enabledPath, disabledPath);
    return true;
  }
  return false;
}

function scanModsFolder(serverRoot) {
  const modsDir = safeTarget(serverRoot, 'mods');
  if (!modsDir || !fs.existsSync(modsDir)) return [];
  let entries = [];
  try { entries = fs.readdirSync(modsDir); } catch { return []; }
  return entries
    .filter(f => /\.jar(\.disabled)?$/i.test(f))
    .sort((a, b) => a.localeCompare(b))
    .map(fileName => {
      const enabled = !/\.disabled$/i.test(fileName);
      const baseName = fileName.replace(/\.disabled$/i, '');
      return {
        fileName,
        baseName,
        enabled,
        suggestedPin: enabled && isSuggestedCoreLib(baseName),
      };
    });
}

function applySplitToDisk(modsDir, session) {
  const pinnedSet = new Set(session.pinned || []);
  const activeSet = new Set(session.activeHalf || []);
  for (const mod of session.initialMods || []) {
    if (!mod.enabled) {
      setModEnabled(modsDir, mod.baseName, false);
      continue;
    }
    const shouldEnable = pinnedSet.has(mod.baseName) || activeSet.has(mod.baseName);
    setModEnabled(modsDir, mod.baseName, shouldEnable);
  }
}

function getBisectStatus(ctx) {
  if (!ctx || !ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
  const session = readSession(instId);
  const mods = scanModsFolder(ctx.currentServerPath);
  return {
    ok: true,
    active: Boolean(session),
    running: Boolean(ctx.serverProcess || (ctx.serverStatus && ctx.serverStatus !== 'stopped')),
    session,
    mods: mods.filter(m => m.enabled),
  };
}

function startBisect(ctx, { pinnedFiles = [] } = {}) {
  if (!ctx || !ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  if (ctx.serverProcess || (ctx.serverStatus && ctx.serverStatus !== 'stopped')) {
    return { ok: false, error: 'Stop the server before starting Mod Bisect.' };
  }
  const root = ctx.currentServerPath;
  const modsDir = safeTarget(root, 'mods');
  if (!modsDir || !fs.existsSync(modsDir)) return { ok: false, error: 'No mods/ folder found in this server.' };

  const initialMods = scanModsFolder(root);
  const pinnedSet = new Set((Array.isArray(pinnedFiles) ? pinnedFiles : []).map(f => path.basename(String(f || '')).replace(/\.disabled$/i, '')));
  const suspects = initialMods.filter(m => m.enabled && !pinnedSet.has(m.baseName)).map(m => m.baseName);
  if (suspects.length < 2) {
    return { ok: false, error: 'Need at least 2 unpinned enabled mods to run binary search bisect.' };
  }

  const mid = Math.ceil(suspects.length / 2);
  const activeHalf = suspects.slice(0, mid);
  const disabledHalf = suspects.slice(mid);
  const session = {
    version: 1,
    serverRoot: root,
    status: 'running',
    step: 1,
    totalStepsEst: Math.ceil(Math.log2(suspects.length)),
    startedAt: Date.now(),
    initialMods,
    pinned: [...pinnedSet],
    suspects,
    activeHalf,
    disabledHalf,
    culprit: null,
    history: [],
  };

  applySplitToDisk(modsDir, session);
  const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
  writeSession(instId, session);
  return { ok: true, session, files: serverFiles(root) };
}

function stepBisect(ctx, outcome) {
  if (!ctx || !ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  if (ctx.serverProcess || (ctx.serverStatus && ctx.serverStatus !== 'stopped')) {
    return { ok: false, error: 'Stop the server before advancing Mod Bisect.' };
  }
  if (outcome !== 'crashed' && outcome !== 'ok') {
    return { ok: false, error: 'Outcome must be "crashed" or "ok".' };
  }
  const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
  const session = readSession(instId);
  if (!session || session.status !== 'running') {
    return { ok: false, error: 'No active Mod Bisect session.' };
  }
  const root = ctx.currentServerPath;
  const modsDir = safeTarget(root, 'mods');
  if (!modsDir || !fs.existsSync(modsDir)) return { ok: false, error: 'mods/ folder missing.' };

  session.history.push({
    step: session.step,
    outcome,
    testedCount: session.activeHalf.length,
    suspectsBefore: session.suspects.length,
  });

  const nextSuspects = outcome === 'crashed' ? session.activeHalf.slice() : session.disabledHalf.slice();
  session.suspects = nextSuspects;

  if (nextSuspects.length <= 1) {
    session.status = 'found';
    session.culprit = nextSuspects[0] || null;
    session.activeHalf = session.culprit ? [session.culprit] : [];
    session.disabledHalf = [];
    writeSession(instId, session);
    return { ok: true, done: true, culprit: session.culprit, session, files: serverFiles(root) };
  }

  session.step += 1;
  const mid = Math.ceil(nextSuspects.length / 2);
  session.activeHalf = nextSuspects.slice(0, mid);
  session.disabledHalf = nextSuspects.slice(mid);
  applySplitToDisk(modsDir, session);
  writeSession(instId, session);
  return { ok: true, done: false, session, files: serverFiles(root) };
}

function finishBisect(ctx, { keepCulpritDisabled = false } = {}) {
  if (!ctx || !ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  if (ctx.serverProcess || (ctx.serverStatus && ctx.serverStatus !== 'stopped')) {
    return { ok: false, error: 'Stop the server before restoring mods.' };
  }
  const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
  const session = readSession(instId);
  const root = ctx.currentServerPath;
  const modsDir = safeTarget(root, 'mods');
  if (!session) return { ok: true, restored: 0, files: serverFiles(root) };

  let restored = 0;
  if (modsDir && fs.existsSync(modsDir)) {
    for (const mod of session.initialMods || []) {
      const wantEnabled = (keepCulpritDisabled && session.culprit && mod.baseName === session.culprit)
        ? false
        : Boolean(mod.enabled);
      if (setModEnabled(modsDir, mod.baseName, wantEnabled)) restored += 1;
    }
  }
  clearSession(instId);
  return {
    ok: true,
    restored,
    culprit: session.culprit || null,
    keptCulpritDisabled: Boolean(keepCulpritDisabled && session.culprit),
    files: serverFiles(root),
  };
}

module.exports = {
  CORE_LIB_RE,
  isSuggestedCoreLib,
  getBisectStatus,
  startBisect,
  stepBisect,
  finishBisect,
};
