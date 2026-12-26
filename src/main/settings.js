const fs = require('fs');
const path = require('path');
const os = require('os');
const { writeFileAtomic } = require('./fs-utils.js');
// B1 (v3.0.0): route data paths through dataDir() instead of requiring electron at the top
// level — `const { app } = require('electron')` throws at require-time in plain Node, blocking
// the headless entry point. dataDir() honours OBSERVER_DATA_DIR, then Electron userData.
const { dataDir } = require('./data-dir.js');

const settingsPath = () => path.join(dataDir(), 'settings.json');
// One-time safety copy written before the v3->v4 migration. loadSettings() must backup
// BEFORE migrating: a failed migration returns defaults on throw (legacy behaviour),
// so without a backup a migration bug would silently wipe the user's config.
const backupPathV3 = () => path.join(dataDir(), 'settings.v3.bak.json');

function defaultMemoryGB() {
  const totalGB = os.totalmem() / (1024 ** 3);
  const max = Math.max(2, Math.min(8, Math.floor(totalGB / 2)));
  const min = Math.max(1, Math.min(2, Math.floor(max / 2)));
  return { min, max };
}
const { migrate, latestVersion, PER_INSTANCE_KEYS } = require('./migrations.js');
const { wrapStore, unwrapStore } = require('./secrets.js');

// B1 (v2.1.0): Electron safeStorage for secrets at rest. Lazily required so tests (which mock
// 'electron' without safeStorage) get null and values stay plaintext, unchanged from before.
function getSafeStorage() {
  try { const { safeStorage } = require('electron'); return safeStorage || null; } catch { return null; }
}

// Per-instance defaults for the FLAT view. Used when there is no instance at all
// (fresh install / last instance deleted) so callers still read a usable memoryMax
// instead of undefined.
function defaultInstanceFields() {
  const { min, max } = defaultMemoryGB();
  return {
    serverPath: '', javaPath: '', memoryMin: min, memoryMax: max, jvmArgs: '',
    autoEula: true, autoRestart: false, autoRestartMaxAttempts: 3, autoRestartDelaySeconds: 5,
    autoBackupMinutes: 0, backupRetention: 10,
    scheduleEnabled: false, scheduleStartTime: '', scheduleStopTime: '', scheduleRestartTime: '', scheduleDays: [],
    scheduleCountdownSec: 60, scheduleSkipCountdownIfEmpty: true, scheduleRules: [],
    autoTunnel: false, tunnelAddress: '',
    rconPort: 0, rconPassword: '',
    // 4.5.0 appearance: accent palette key ('' = --brand default) + avatar art seed (0 = derive
    // from the name hash in the renderer). Both are per-instance, persisted in the nested store.
    accent: '', artSeed: 0,
    // v6.0.0 E3: rail group label ('' = ungrouped). Free-form, sanitised by sanitizeGroup.
    group: '',
    resourcePackPath: '',
  };
}

// Global (non-instance) defaults. This is the shape of a fresh settings store.
function defaultGlobal() {
  return {
    version: latestVersion,
    onboarded: false, locale: 'en',
    // 5.2.0: Beginner mode — a gentler UI (fewer tabs, no RAM/JVM panel). Set by the onboarding
    // choice, changeable in Settings. GLOBAL, not per-instance. Default false (advanced).
    beginnerMode: false,
    worldmapCheatMode: false,
    mcpEnabled: false, mcpAutoAllowWrite: false, mcpReadOnly: false,
    // 3.3.0 remote management (Track A): OFF by default, read-only by default, no IP restriction by
    // default (empty allow = any). remoteToken is a secret (see secrets.js GLOBAL_SECRET_KEYS).
    remoteEnabled: false, remoteReadOnly: true, remoteAllow: '', remoteAllowedHosts: '', remotePort: 0, remoteBind: '', remoteViewerToken: '',
    playitPath: '', pinggyPath: '', motionLevel: 'full', curseforgeApiKey: '',
    // v13.2.0: Personal Theme adjustment (global across the app).
    themePreset: 'obsidian', themeAccent: '', themeTint: false,
    themeWallpaper: '', themeWallpaperBlur: 8, themeWallpaperDim: 72,
    // v6.0.0 F1 / v9.0.2: webhook notifications + rich embeds. Empty URL = off.
    webhookUrl: '', webhookEvents: ['start', 'stop', 'crash'], webhookFormat: 'discord',
    webhookUsername: '', webhookCrashMention: '', webhookPlayerAvatars: true,
    // v9.0.2: local Discord Rich Presence ("Playing ObserverLauncher" via local IPC pipe/socket).
    discordRpcEnabled: false, discordRpcClientId: '',
    discordRpcShowIdle: true, discordRpcShowServerName: true, discordRpcShowPlayers: true,
    // v6.0.0 F4: Prometheus /metrics endpoint. Off by default; binds 127.0.0.1 only when on.
    prometheusEnabled: false, prometheusPort: 0,
    // 4.0.0: auto-check for app updates on startup (global). v6.0.0 H4: replaced the boolean with a
    // 3-way policy read by setupAutoUpdater:
    //   'auto' = check on startup AND download automatically, then prompt to install
    //   'ask'  = check on startup, ask before downloading (default)
    //   'off'  = never check automatically (the manual button still works)
    // `autoCheckUpdates` is kept only so an old profile can be read once (see updatePolicyOf).
    updatePolicy: 'ask',
    autoCheckUpdates: true,
  };
}

// The flat shape every existing caller expects: GLOBAL keys + the ACTIVE instance's
// per-instance keys, all at the top level. Does NOT expose `instances`/`activeInstanceId`
// (that keeps saveSettings unambiguous: a flat object has no instances array).
function flattenActive(s) {
  const inst = (Array.isArray(s.instances) && s.instances.length)
    ? (s.instances.find(i => i.id === s.activeInstanceId) || s.instances[0])
    : null;
  const out = { ...defaultGlobal(), ...defaultInstanceFields(), ...s, ...(inst || {}) };
  delete out.instances;
  delete out.activeInstanceId;
  return out;
}

// Removes the per-instance keys AND the nested-store keys from a flat settings object, leaving
// only global keys. Shared by nestInstances + saveSettingsFor so the two paths cannot drift
// (gotcha #20). Mutates and returns `out` for convenience.
function stripInstanceKeys(out) {
  for (const k of PER_INSTANCE_KEYS) delete out[k];
  delete out.instances;
  delete out.activeInstanceId;
  return out;
}

// Inverse of flattenActive: take the flat object a caller passed, write its per-instance
// keys into the ACTIVE instance (or materialise a first one), and return the NESTED store.
function nestInstances(flat) {
  const raw = loadSettingsRaw();
  const s = { ...flattenActive(raw), ...flat }; // caller's values win
  const inst = {};
  for (const k of PER_INSTANCE_KEYS) if (k in s) inst[k] = s[k];
  let instances = Array.isArray(raw.instances) ? raw.instances.map(i => ({ ...i })) : [];
  let activeInstanceId = raw.activeInstanceId;
  if (!instances.length) {
    inst.id = 'default';
    inst.name = inst.name || (inst.serverPath ? path.basename(String(inst.serverPath)) : '') || 'Server 1';
    instances = [inst];
    activeInstanceId = 'default';
  } else {
    if (!activeInstanceId || !instances.some(i => i.id === activeInstanceId)) activeInstanceId = instances[0].id;
    instances = instances.map(i => i.id === activeInstanceId ? { ...i, ...inst } : i);
    const active = instances.find(i => i.id === activeInstanceId);
    if (active && !active.name) active.name = inst.serverPath ? path.basename(String(inst.serverPath)) : 'Server 1';
  }
  const out = stripInstanceKeys({ ...defaultGlobal(), ...s });
  out.instances = instances;
  out.activeInstanceId = activeInstanceId;
  return { ...out, version: latestVersion };
}

// Raw read (no migration, no flatten) — internal use only.
function loadSettingsRaw() {
  try { return unwrapStore(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')), getSafeStorage()); } catch { return {}; }
}

// The id of the ACTIVE instance (v4+ stores). flattenActive() strips
// activeInstanceId from the flat view, so runtime code that needs to key
// persistent state (pid/startedAt) by instance uses this accessor. Falls back to
// 'default' (single-instance / pre-v4 callers).
function getActiveInstanceId() {
  const raw = loadSettingsRaw();
  if (Array.isArray(raw.instances) && raw.instances.length) {
    return raw.activeInstanceId || raw.instances[0].id || 'default';
  }
  return 'default';
}

// The full NESTED store (global keys + instances[] + activeInstanceId), migrated
// and backed up. Context seeding (ctx.seedInstances) needs the instances array,
// which flattenActive() deliberately hides, so this is the accessor for it.
function loadSettingsStore() {
  let raw;
  try {
    raw = unwrapStore(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')), getSafeStorage());
  } catch {
    // No file yet (first run) or unreadable JSON -> defaults. Nothing to lose here.
    return defaultGlobal();
  }
  const rawVersion = Number(raw.version) || 1;
  try {
    // VERSION GATE (one-way door): a store written by a NEWER app must not be
    // downgraded. Keep the raw values and warn.
    if (rawVersion > latestVersion) {
      try { console.warn(`[settings] settings.json is version ${rawVersion} (this build supports ${latestVersion}); some settings may be ignored.`); } catch {}
      return raw;
    }
    // BACKUP BEFORE MIGRATING v3 -> v4 (never overwrite an earlier backup).
    if (rawVersion === 3 && !fs.existsSync(backupPathV3())) {
      try { writeFileAtomic(backupPathV3(), JSON.stringify(raw, null, 2), { mode: 0o600 }); } catch {}
    }
    const migrated = migrate(raw);
    const healed = sanitizeStoreInstances(migrated);
    if (migrated.version !== rawVersion || healed) {
      try { saveSettings(migrated); } catch {}
    }
    return { ...defaultGlobal(), ...migrated };
  } catch (error) {
    // MIGRATION FAILURE: prefer the ORIGINAL settings over defaults. Legacy code
    // returned defaults here, which would silently wipe a user's config on a bug.
    try { console.warn('[settings] migration failed; keeping the original settings:', error?.message || error); } catch {}
    return raw;
  }
}

function loadSettings() {
  return flattenActive(loadSettingsStore());
}

// M11: flatten a SPECIFIC instance (not the active one) into the flat view, so an MCP tool can
// target an instance by id. Unknown id -> the active instance. Never throws.
function loadSettingsFor(instanceId) {
  const store = loadSettingsStore();
  if (!instanceId || !Array.isArray(store.instances)) return flattenActive(store);
  const inst = store.instances.find(i => i.id === instanceId);
  if (!inst) return flattenActive(store);
  const out = { ...defaultInstanceFields(), ...store, ...inst };
  delete out.instances;
  delete out.activeInstanceId;
  return out;
}

// M11: resolve an optional instance param to a real id. Unknown -> null (caller errors).
function resolveInstanceId(instanceId) {
  const store = loadSettingsStore();
  const insts = Array.isArray(store.instances) ? store.instances : [];
  const ids = insts.map(i => i.id);
  if (!instanceId) return store.activeInstanceId || ids[0] || 'default';
  const target = String(instanceId).trim();
  if (ids.includes(target)) return target;
  const byName = insts.find(i => i.name && i.name.toLowerCase() === target.toLowerCase());
  if (byName) return byName.id;
  const byPrefix = insts.filter(i => i.id && i.id.startsWith(target));
  if (byPrefix.length === 1) return byPrefix[0].id;
  const byPath = insts.find(i => i.serverPath && isSamePath(i.serverPath, target));
  if (byPath) return byPath.id;
  return null;
}

// Compare two filesystem paths with platform-specific casing and slash normalization.
function isSamePath(a, b) {
  if (!a || !b) return false;
  try {
    const pa = path.resolve(String(a)).replace(/[/\\]+$/, '');
    const pb = path.resolve(String(b)).replace(/[/\\]+$/, '');
    return process.platform === 'win32' ? pa.toLowerCase() === pb.toLowerCase() : pa === pb;
  } catch {
    return String(a) === String(b);
  }
}

// Auto-heal legacy or corrupted instance definitions in settings store:
// 1. Normalizes legacy `path` -> `serverPath`
// 2. Generates unique `id` if missing
// 3. Deduplicates instances sharing the same physical path
function sanitizeStoreInstances(store) {
  if (!store || typeof store !== 'object') return false;
  let changed = false;
  const rawList = Array.isArray(store.instances) ? store.instances : [];

  const normalized = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const inst = { ...item };
    if (inst.path && !inst.serverPath) {
      inst.serverPath = String(inst.path).replace(/\\\\+/g, '\\');
      delete inst.path;
      changed = true;
    }
    if (!inst.id || typeof inst.id !== 'string') {
      inst.id = newInstanceId();
      changed = true;
    }
    normalized.push(inst);
  }

  const deduped = [];
  for (const inst of normalized) {
    const sp = String(inst.serverPath || '').trim();
    if (!sp) {
      deduped.push(inst);
      continue;
    }
    const existingIndex = deduped.findIndex(other => isSamePath(other.serverPath, sp));
    if (existingIndex >= 0) {
      changed = true;
      const existing = deduped[existingIndex];
      const isExistingActive = store.activeInstanceId === existing.id;
      const isInstActive = store.activeInstanceId === inst.id;

      let preferredName = existing.name;
      if (/\s*\(\d+\)$/.test(preferredName) && inst.name && !/\s*\(\d+\)$/.test(inst.name)) {
        preferredName = inst.name;
      }

      const merged = { ...defaultInstanceFields(), ...existing, ...inst };
      merged.name = preferredName || existing.name || inst.name;
      if (isInstActive && !isExistingActive) {
        merged.id = inst.id;
      } else {
        merged.id = existing.id;
      }
      deduped[existingIndex] = merged;
    } else {
      deduped.push(inst);
    }
  }

  if (deduped.length > 0) {
    if (!store.activeInstanceId || !deduped.some(i => i.id === store.activeInstanceId)) {
      store.activeInstanceId = deduped[0].id;
      changed = true;
    }
  } else if (store.activeInstanceId) {
    store.activeInstanceId = null;
    changed = true;
  }

  if (changed || deduped.length !== rawList.length) {
    store.instances = deduped;
    return true;
  }
  return false;
}

// --- v2.0.0 multi-instance CRUD (Phase B) ---
// These operate on the NESTED store directly (saveSettings accepts a nested object when it
// has instances[]). id = 4 random bytes hex, stable across rename; name is display-only.
function newInstanceId() {
  return require('crypto').randomBytes(4).toString('hex');
}

// 5.4.0: instance display names are capped and cleaned in ONE place so both addInstance (a folder
// basename, or a name from the MCP create_instance tool) and renameInstance agree. Control chars
// are collapsed to spaces: a `name` coming from an AI client could carry a newline that would break
// the rail/toast layout. Kept short enough to stay readable in the rail and the narrow dropdown.
// Shared sanitiser: drop control chars, collapse whitespace, trim, cap. Both the instance name and
// the group label use exactly these rules, so they go through the same helper (no-dup guard).
function trimCollapse(raw, max) {
  return String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
const INSTANCE_NAME_MAX = 60;
function sanitizeInstanceName(raw) { return trimCollapse(raw, INSTANCE_NAME_MAX); }

// v6.0.0 E3: sanitise a free-form instance group. Same rules as the name, capped shorter because
// it also has to fit inside the rail as a badge. '' means ungrouped. Free-form (not an enum)
// because the user's own naming is more useful than a fixed list here.
const INSTANCE_GROUP_MAX = 32;
function sanitizeGroup(raw) { return trimCollapse(raw, INSTANCE_GROUP_MAX); }

// Lightweight list for the rail + Q2 tunnel overview: id/name/serverPath + the two
// per-instance tunnel fields the overview table needs. No secrets, no big fields
// (tunnelAddress/autoTunnel are not sensitive — the address is meant to be shared).
// 5.4.0: `missing` flags an instance whose folder is gone (deleted, or on an unplugged drive).
// The renderer greys the row, disables Start, and offers a relink. We do NOT auto-remove: the
// folder may only be temporarily unavailable (removable media, network share).
function listInstances() {
  const store = loadSettingsStore();
  const instances = (Array.isArray(store.instances) ? store.instances : [])
    .map(i => {
      const serverPath = i.serverPath || '';
      let missing = false;
      if (!serverPath) missing = true;
      else { try { missing = !fs.existsSync(serverPath); } catch { missing = true; } }
      return { id: i.id, name: i.name || '', serverPath, missing, tunnelAddress: i.tunnelAddress || '', autoTunnel: !!i.autoTunnel, accent: i.accent || '', artSeed: Number.isFinite(Number(i.artSeed)) ? Number(i.artSeed) : 0, group: typeof i.group === 'string' ? i.group : '' };
    });
  return { instances, activeInstanceId: store.activeInstanceId || (instances[0] && instances[0].id) || null };
}

// Add an instance with fresh per-instance defaults. Refuses a folder already owned by another
// instance: two processes on one serverPath corrupt the world.
function addInstance({ name, serverPath } = {}) {
  const store = loadSettingsStore();
  const instances = Array.isArray(store.instances) ? store.instances.map(i => ({ ...i })) : [];
  const sp = String(serverPath || '').trim();
  if (sp && instances.some(i => isSamePath(i.serverPath, sp))) {
    return { ok: false, error: 'That folder is already used by another instance.' };
  }
  const id = newInstanceId();
  // F3: names are display-only (the id is the key), but two identical names are confusing in the
  // rail/dropdown. Auto-suffix a duplicate instead of rejecting: 'Survival' -> 'Survival (2)'.
  let baseName = sanitizeInstanceName(name) || sanitizeInstanceName(sp ? path.basename(sp) : '') || `Server ${instances.length + 1}`;
  const taken = new Set(instances.map(i => String(i.name || '')));
  if (taken.has(baseName)) {
    let n = 2;
    while (taken.has(`${baseName} (${n})`)) n++;
    baseName = `${baseName} (${n})`;
  }
  const inst = {
    ...defaultInstanceFields(), id,
    name: baseName,
    serverPath: sp,
  };
  instances.push(inst);
  saveSettings({ ...store, instances, activeInstanceId: store.activeInstanceId || id });
  return { ok: true, id, instance: inst };
}

// Make an instance active. The caller re-seeds ctx (seedInstances merges runtime state).
function switchInstance(id) {
  const store = loadSettingsStore();
  const instances = Array.isArray(store.instances) ? store.instances : [];
  if (!instances.some(i => i.id === id)) return { ok: false, error: 'No such instance.' };
  saveSettings({ ...store, activeInstanceId: id });
  return { ok: true, activeInstanceId: id };
}

// Shared loader for the per-instance editors (renameInstance / setInstanceStyle): load the nested
// store + a mutable copy of the instances array and find the target. Returns { store, instances, inst }
// (inst null when the id is unknown). Extracted so the two editors cannot drift (no-dup guard).
function findInstanceForEdit(id) {
  const store = loadSettingsStore();
  const instances = Array.isArray(store.instances) ? store.instances.map(i => ({ ...i })) : [];
  const inst = instances.find(i => i.id === id) || null;
  return { store, instances, inst };
}

function renameInstance(id, name) {
  const { store, instances, inst } = findInstanceForEdit(id);
  if (!inst) return { ok: false, error: 'No such instance.' };
  inst.name = sanitizeInstanceName(name) || inst.name || 'Server';
  saveSettings({ ...store, instances });
  return { ok: true, id, name: inst.name };
}

// 4.5.0 appearance: the fixed accent palette (DESIGN.md 3.5). Anything else falls back to ''
// (brand). artSeed is a non-negative int < 100000; the renderer derives the avatar art from it.
const INSTANCE_ACCENTS = ['lime', 'violet', 'orange', 'pink', 'blue'];
function setInstanceStyle(id, { accent, artSeed } = {}) {
  const { store, instances, inst } = findInstanceForEdit(id);
  if (!inst) return { ok: false, error: 'No such instance.' };
  if (accent !== undefined) {
    const a = String(accent || '');
    inst.accent = INSTANCE_ACCENTS.includes(a) ? a : '';
  }
  if (artSeed !== undefined) {
    const n = Number(artSeed);
    inst.artSeed = Number.isFinite(n) ? (Math.abs(Math.floor(n)) % 100000) : 0;
  }
  saveSettings({ ...store, instances });
  return { ok: true, id, accent: inst.accent || '', artSeed: inst.artSeed || 0 };
}

// v6.0.0 E3: set (or clear) an instance's rail group label. Free-form; sanitised here so the
// renderer can pass anything. Returns { ok, group }.
function setInstanceGroup(id, group) {
  const { store, instances, inst } = findInstanceForEdit(id);
  if (!inst) return { ok: false, error: 'No such instance.' };
  inst.group = sanitizeGroup(group);
  saveSettings({ ...store, instances });
  return { ok: true, id, group: inst.group };
}

// Remove an instance from the list ONLY — never touches the folder on disk. If it was active,
// falls back to the first remaining instance (or null -> first-run UI).
function removeInstance(id) {
  const store = loadSettingsStore();
  const before = Array.isArray(store.instances) ? store.instances : [];
  const targetId = resolveInstanceId(id) || id;
  const target = before.find(i => i.id === targetId || i.id === id || (id && (i.name === id || (i.serverPath && isSamePath(i.serverPath, id)))));
  if (!target) return { ok: false, error: 'No such instance.' };
  const realId = target.id;
  const instances = before.filter(i => i !== target).map(i => ({ ...i }));
  let activeInstanceId = store.activeInstanceId;
  if (activeInstanceId === realId) activeInstanceId = (instances[0] && instances[0].id) || null;
  saveSettings({ ...store, instances, activeInstanceId });
  return { ok: true, instances: instances.map(i => ({ id: i.id, name: i.name || '', serverPath: i.serverPath || '', tunnelAddress: i.tunnelAddress || '', autoTunnel: !!i.autoTunnel, accent: i.accent || '', artSeed: Number(i.artSeed) || 0, group: typeof i.group === 'string' ? i.group : '' })), activeInstanceId };
}

// 5.4.0: point an instance at a NEW folder (after its old one was deleted or moved). Refuses a
// folder already owned by ANOTHER instance (two processes on one serverPath corrupt the world),
// same rule addInstance enforces. Returns the updated instance list for the caller to re-seed.
function relinkInstance(id, serverPath) {
  const store = loadSettingsStore();
  const instances = Array.isArray(store.instances) ? store.instances.map(i => ({ ...i })) : [];
  const target = instances.find(i => i.id === id);
  if (!target) return { ok: false, error: 'No such instance.' };
  const sp = String(serverPath || '').trim();
  if (!sp) return { ok: false, error: 'Choose a folder.' };
  if (instances.some(i => i.id !== id && isSamePath(i.serverPath, sp))) return { ok: false, error: 'That folder is already used by another instance.' };
  const next = instances.map(i => i.id === id ? { ...i, serverPath: sp } : i);
  saveSettings({ ...store, instances: next });
  return { ok: true, instances: next.map(i => ({ id: i.id, name: i.name || '', serverPath: i.serverPath || '', tunnelAddress: i.tunnelAddress || '', autoTunnel: !!i.autoTunnel, accent: i.accent || '', artSeed: Number(i.artSeed) || 0, group: typeof i.group === 'string' ? i.group : '' })) };
}

function saveSettings(settings) {
  // Accept either a fully nested store (has instances[]) or the flat view (normal
  // callers). flattenActive strips instances, so a flat object is unambiguous.
  const nested = Array.isArray(settings.instances)
    ? { ...settings, version: latestVersion }
    : nestInstances(settings);
  const encrypted = wrapStore({ ...nested, version: latestVersion }, getSafeStorage());
  writeFileAtomic(settingsPath(), JSON.stringify(encrypted, null, 2), { mode: 0o600 });
}

// M12 (MCP fix): write the flat per-instance view into a SPECIFIC instance, not the active one.
// MCP tools run inside runInInstance(target) but loadSettings/saveSettings always resolve the
// ACTIVE instance, so get_settings/set_setting with an `instance` arg used to read/write the wrong
// server. This generalises nestInstances() to a chosen id. Global (non-instance) keys still land
// at the top level. Unknown id / no instances -> falls back to the active behaviour (never throws).
function saveSettingsFor(instanceId, flat) {
  const raw = loadSettingsRaw();
  const instances = Array.isArray(raw.instances) ? raw.instances.map(i => ({ ...i })) : [];
  const target = instanceId ? instances.find(i => i.id === instanceId) : null;
  if (!target) return saveSettings(flat);
  const s = { ...flattenActive(raw), ...flat }; // caller's values win
  const inst = {};
  for (const k of PER_INSTANCE_KEYS) if (k in s) inst[k] = s[k];
  const next = instances.map(i => i.id === target.id ? { ...i, ...inst } : i);
  const out = stripInstanceKeys({ ...defaultGlobal(), ...s });
  out.instances = next;
  out.activeInstanceId = raw.activeInstanceId || next[0].id;
  const encrypted = wrapStore({ ...out, version: latestVersion }, getSafeStorage());
  writeFileAtomic(settingsPath(), JSON.stringify(encrypted, null, 2), { mode: 0o600 });
}

// Strip backend-only secrets before sending settings over IPC to the renderer.
// `remoteToken` & `remoteViewerToken` are fetched on demand via `remote:token`; `rconPassword` is main-process-only.
function redactSettingsForRenderer(settings) {
  const out = { ...(settings || {}) };
  out.hasRemoteToken = Boolean(out.remoteToken);
  out.hasRemoteViewerToken = Boolean(out.remoteViewerToken);
  delete out.remoteToken;
  delete out.remoteViewerToken;
  delete out.rconPassword;
  return out;
}

module.exports = { settingsPath, backupPathV3, defaultMemoryGB, defaultGlobal, loadSettings, loadSettingsFor, loadSettingsStore, saveSettings, saveSettingsFor, flattenActive, nestInstances, getActiveInstanceId, resolveInstanceId, listInstances, addInstance, switchInstance, renameInstance, setInstanceStyle, setInstanceGroup, INSTANCE_ACCENTS, removeInstance, relinkInstance, sanitizeInstanceName, sanitizeGroup, INSTANCE_NAME_MAX, INSTANCE_GROUP_MAX, isSamePath, sanitizeStoreInstances, redactSettingsForRenderer };
