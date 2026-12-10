// Player management handlers (extracted from main.js — behaviour unchanged).
//
// Owns: player:read/save, whitelist/ban/op toggles (online via console
// command, offline via direct JSON edit on disk).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const nbt = require('prismarine-nbt');
const { serverFiles, readPlayerData, findPlayerDataFile, offlineUUID } = require('./server-files.js');
const { readJsonList, writeJsonList, safeTarget, writeFileAtomic } = require('./fs-utils.js');
const { marketplaceError } = require('./http.js');
const { isSafePlayerName, isSafeReason, isSafeUuid, isSafeIp } = require('./validate.js');
const { sendConsoleCommand } = require('./server-lifecycle.js');

const PLAYER_BACKUP_RE = /^playerdata-([0-9a-f-]+)-(\d{4}-\d{2}-\d{2}T[\d-]+Z)\.dat$/i;
const SAFE_DIMENSION_RE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/i;

// Route online player commands through sendConsoleCommand (RCON-first, stdin fallback)
// so op/whitelist/ban/save-all flush work on adopted servers and RCON-attached servers alike.
async function writeCmd(ctx, cmd) {
  try {
    const r = await sendConsoleCommand(ctx, cmd);
    return !!(r && r.ok);
  } catch { return false; }
}
function checkPlayerInput({ name, reason, uuid }) {
  // SECURITY (console injection): names are interpolated into stdin commands
  // (`whitelist add ${name}`, `ban ${name} ...`). A name like `Notch\nstop`
  // would execute a second command. Enforce Java-username shape up front.
  if (!isSafePlayerName(name)) return 'Invalid player name — use 3-16 letters, numbers or underscores.';
  if (reason !== undefined && !isSafeReason(reason)) return 'Invalid reason — must be under 200 characters with no line breaks.';
  // SECURITY (path traversal): uuid is joined into <world>/playerdata/<uuid>.dat. Manual
  // actions send null (no known uuid yet); any real uuid must be a plain UUID.
  if (uuid !== null && uuid !== undefined && !isSafeUuid(uuid)) return 'Invalid player UUID.';
  return null;
}

// ---- Pure player actions (shared by the IPC handlers AND the MCP tools) ----
// Extracted so src/mcp/tools.js reuses the exact same validated logic.

// A running server only flushes player .dat files on autosave or logout, so reading one right
// after the player picked something up shows stale data (the inventory misses what they just
// picked up). `save-all` forces the write. Throttled: the inspector polls, and save-all on a big
// world is not free, so at most one per 5s and never more than one in flight.
let _lastSaveAll = 0, _saveAllBusy = false;
async function ensurePlayerDataFresh(ctx) {
  if (_saveAllBusy || !ctx.serverProcess) return;
  // Skip save-all flush for native engines (Pumpkin) which don't support it
  if (ctx.isNative || ctx.currentSoftware === 'pumpkin') return;
  if (Date.now() - _lastSaveAll < 5000) return;
  _lastSaveAll = Date.now();
  _saveAllBusy = true;
  try {
    await writeCmd(ctx, 'save-all flush');
    await new Promise(r => setTimeout(r, 500));
  } finally { _saveAllBusy = false; }
}

async function readPlayer(ctx, uuid, name) {
  if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  // Accept a UUID, or a name (resolved to the offline UUID on disk). Need at least one.
  const hasUuid = isSafeUuid(uuid);
  const hasName = typeof name === 'string' && name.length >= 1 && name.length <= 16;
  if (!hasUuid && !hasName) return { ok: false, error: 'Provide a valid player UUID or a name.' };
  if (uuid && !hasUuid) return { ok: false, error: 'Invalid player UUID.' };
  try {
    await ensurePlayerDataFresh(ctx);
    return { ok: true, ...(await readPlayerData(ctx.currentServerPath, hasUuid ? uuid : null, hasName ? name : undefined)) };
  }
  catch (error) { return { ok: false, error: error?.message || `Unknown error reading player data.` }; }
}
function matchPlayerEntry(x, uuid, name) {
  const n = String(name || '').toLowerCase();
  if (uuid && x && x.uuid && String(x.uuid).toLowerCase() === String(uuid).toLowerCase()) return true;
  if (n && x && x.name && String(x.name).toLowerCase() === n) return true;
  return false;
}
async function whitelistToggle(ctx, { uuid, name, add }) {
  if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  const bad = checkPlayerInput({ name, uuid });
  if (bad) return { ok: false, error: bad };
  if (ctx.serverProcess) {
    if (!(await writeCmd(ctx, `whitelist ${add ? 'add' : 'remove'} ${name}`))) return { ok: false, error: 'The server just stopped — could not send the command.' };
  } else {
    const resolvedUuid = uuid || offlineUUID(name);
    let list = readJsonList(ctx.currentServerPath, 'whitelist.json').filter(x => !matchPlayerEntry(x, resolvedUuid, name));
    if (add) list.push({ uuid: resolvedUuid, name });
    writeJsonList(ctx.currentServerPath, 'whitelist.json', list);
  }
  return { ok: true, files: serverFiles(ctx.currentServerPath) };
}
async function banToggle(ctx, { uuid, name, ban, reason, ip }) {
  if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  const byIp = !!(ip && String(ip).trim());
  // SECURITY: an IP is interpolated into `ban-ip ${ip}` — validate it (name path is validated too).
  if (byIp && !isSafeIp(String(ip).trim())) return { ok: false, error: 'Invalid IP address.' };
  // IP ban: name is just a label (often blank), so only validate the reason + the IP (done above).
  const bad = byIp ? (isSafeReason(reason) ? null : 'Invalid reason — must be under 200 characters with no line breaks.') : checkPlayerInput({ name, reason, uuid });
  if (bad) return { ok: false, error: bad };
  if (ctx.serverProcess) {
    let cmd;
    if (byIp) cmd = ban ? `ban-ip ${String(ip).trim()}${reason ? ' ' + reason : ''}` : `pardon-ip ${String(ip).trim()}`;
    else cmd = ban ? `ban ${name} ${reason || ''}`.trim() : `pardon ${name}`;
    if (!(await writeCmd(ctx, cmd))) return { ok: false, error: 'The server just stopped — could not send the command.' };
  } else if (byIp) {
    // Offline IP ban: edit banned-ips.json directly (same shape the server writes).
    let list = readJsonList(ctx.currentServerPath, 'banned-ips.json').filter(x => x.ip !== String(ip).trim());
    if (ban) list.push({ ip: String(ip).trim(), created: new Date().toISOString(), source: 'ObserverLauncher', expires: 'forever', reason: reason || 'Banned by an operator.' });
    writeJsonList(ctx.currentServerPath, 'banned-ips.json', list);
  } else {
    const resolvedUuid = uuid || offlineUUID(name);
    let list = readJsonList(ctx.currentServerPath, 'banned-players.json').filter(x => !matchPlayerEntry(x, resolvedUuid, name));
    if (ban) list.push({ uuid: resolvedUuid, name, created: new Date().toISOString(), source: 'ObserverLauncher', expires: 'forever', reason: reason || 'Banned by an operator.' });
    writeJsonList(ctx.currentServerPath, 'banned-players.json', list);
  }
  return { ok: true, files: serverFiles(ctx.currentServerPath) };
}
async function opToggle(ctx, { uuid, name, op, level }) {
  if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  const bad = checkPlayerInput({ name, uuid });
  if (bad) return { ok: false, error: bad };
  // Permission level 1-4 (4 = full op). Default 4 for backward compatibility.
  const lvl = (level === undefined || level === null) ? 4 : Number(level);
  if (op && (!Number.isInteger(lvl) || lvl < 1 || lvl > 4)) return { ok: false, error: 'Operator level must be 1-4.' };
  if (ctx.serverProcess) {
    // NOTE: vanilla `/op <name>` always grants level 4 — the server has no level argument online.
    const cmd = op ? `op ${name}` : `deop ${name}`;
    if (!(await writeCmd(ctx, cmd))) return { ok: false, error: 'The server just stopped — could not send the command.' };
  } else {
    const resolvedUuid = uuid || offlineUUID(name);
    let list = readJsonList(ctx.currentServerPath, 'ops.json').filter(x => !matchPlayerEntry(x, resolvedUuid, name));
    if (op) list.push({ uuid: resolvedUuid, name, level: lvl, bypassesPlayerLimit: false });
    writeJsonList(ctx.currentServerPath, 'ops.json', list);
  }
  return { ok: true, files: serverFiles(ctx.currentServerPath) };
}

function registerPlayers(ipcMain, ctx) {
  ipcMain.handle('player:read', async (_, uuid, name) => readPlayer(ctx, uuid, name));
  ipcMain.handle('player:whitelist-toggle', async (_, args) => whitelistToggle(ctx, args));
  ipcMain.handle('player:ban-toggle', async (_, args) => banToggle(ctx, args));
  ipcMain.handle('player:op-toggle', async (_, args) => opToggle(ctx, args));

  ipcMain.handle('player:save', async (_, args) => savePlayer(ctx, args));
  ipcMain.handle('player:backups', async (_, args) => listPlayerBackups(ctx, args || {}));
  ipcMain.handle('player:restore-backup', async (_, args) => restorePlayerBackup(ctx, args || {}));

  // v12.0.0 Player Inspector 3.0: Inventory Snapshots & Live RCON Slot Clear
  const snapshots = require('./player-snapshots.js');
  ipcMain.handle('player:snapshots:list', async (_, { uuid } = {}) => {
    const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
    return snapshots.listPlayerSnapshots(instId, uuid);
  });
  ipcMain.handle('player:snapshots:capture', async (_, payload) => snapshots.capturePlayerSnapshot(ctx, payload || {}));
  ipcMain.handle('player:snapshots:diff', async (_, { uuid, name, snapId, targetSnapId } = {}) => {
    const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
    const snapRes = snapshots.getPlayerSnapshot(instId, uuid, snapId);
    if (!snapRes.ok) return snapRes;
    let compareTo = null;
    if (targetSnapId) {
      const targetRes = snapshots.getPlayerSnapshot(instId, uuid, targetSnapId);
      if (!targetRes.ok) return targetRes;
      compareTo = targetRes.snapshot;
    } else {
      const liveRes = await readPlayer(ctx, uuid, name);
      if (!liveRes.ok) return liveRes;
      compareTo = snapshots.buildSnapshotPayload(liveRes.data, { uuid, name });
    }
    return { ok: true, snapshot: snapRes.snapshot, targetSnapshot: targetSnapId ? compareTo : null, diff: snapshots.diffSnapshots(snapRes.snapshot, compareTo) };
  });
  ipcMain.handle('player:snapshots:restore', async (_, payload) => snapshots.restorePlayerSnapshot(ctx, payload || {}));
  ipcMain.handle('player:snapshots:delete', async (_, { uuid, snapId } = {}) => {
    const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
    return snapshots.deletePlayerSnapshot(instId, uuid, snapId);
  });
  ipcMain.handle('player:live:clear-slot', async (_, payload) => snapshots.clearOnlinePlayerSlot(ctx, payload || {}));
  ipcMain.handle('player:edit-slot', async (_, payload) => require('./player-item-editor.js').editPlayerSlot(ctx, payload || {}));
}

// Pure: apply validated edits to a player's .dat (backup first). Shared by IPC + MCP.
async function savePlayer(ctx, { uuid, name, changes, clearInventory }) {
    try {
      if (ctx.serverProcess) return { ok: false, error: 'Stop the server before editing player data.' };
      if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
      // SECURITY: uuid is joined into the player .dat path — reject non-UUID input up front.
      const hasUuid = isSafeUuid(uuid);
      const hasName = typeof name === 'string' && name.length >= 1 && name.length <= 16;
      if (uuid && !hasUuid) return { ok: false, error: 'Invalid player UUID.' };
      if (!hasUuid && !hasName) return { ok: false, error: 'Invalid player UUID.' };
      const ch = changes && typeof changes === 'object' ? changes : {};
      const clampedFields = [['health', 0, 20], ['food', 0, 20], ['saturation', 0, 20], ['xpLevel', 0, 2000000000], ['xpTotal', 0, 2000000000]];
      const v = {};
      for (const [key, min, max] of clampedFields) {
        const raw = ch[key];
        if (raw === undefined || raw === null || raw === '') continue;
        const n = Number(raw);
        if (!Number.isFinite(n)) return { ok: false, error: `"${raw}" is not a valid number for ${key}.` };
        if (n < min || n > max) return { ok: false, error: `${key} must be between ${min} and ${max} (got ${n}).` };
        v[key] = n;
      }
      if (ch.gameType !== undefined && ch.gameType !== null && ch.gameType !== '') {
        const gt = Number(ch.gameType);
        if (!Number.isInteger(gt) || gt < 0 || gt > 3) return { ok: false, error: 'Game mode must be 0 (Survival), 1 (Creative), 2 (Adventure), or 3 (Spectator).' };
        v.gameType = gt;
      }
      // Offline Position (X/Y/Z) rescue — rescues players trapped in corrupt chunks or void loops.
      let newPos = null;
      if (ch.pos !== undefined && ch.pos !== null) {
        const coords = Array.isArray(ch.pos) ? ch.pos : [ch.pos.x, ch.pos.y, ch.pos.z];
        const allEmpty = coords.every(c => c === undefined || c === null || c === '');
        if (!allEmpty) {
          const nums = coords.map(Number);
          if (nums.length !== 3 || nums.some(n => !Number.isFinite(n))) {
            return { ok: false, error: 'Position requires three valid numbers (X, Y, Z).' };
          }
          if (Math.abs(nums[0]) > 30000000 || Math.abs(nums[2]) > 30000000 || nums[1] < -2048 || nums[1] > 4096) {
            return { ok: false, error: 'Position is outside valid world bounds (|X|,|Z| <= 30,000,000; Y between -2048 and 4096).' };
          }
          newPos = nums;
        }
      }
      // Offline Dimension rescue.
      let newDim = null;
      if (ch.dimension !== undefined && ch.dimension !== null && String(ch.dimension).trim() !== '') {
        const dim = String(ch.dimension).trim();
        if (dim.length > 128 || !SAFE_DIMENSION_RE.test(dim)) {
          return { ok: false, error: 'Invalid dimension identifier (expected e.g. minecraft:overworld).' };
        }
        newDim = dim;
      }
      const player = await readPlayerData(ctx.currentServerPath, hasUuid ? uuid : null, hasName ? name : undefined);
      const root = player.parsed.parsed.value;
      const set = (key, type, value) => { if (value !== undefined) root[key] = { type, value }; };
      set('Health', 'float', v.health);
      set('foodLevel', 'int', v.food);
      set('foodSaturationLevel', 'float', v.saturation);
      set('XpLevel', 'int', v.xpLevel);
      set('XpTotal', 'int', v.xpTotal);
      set('playerGameType', 'int', v.gameType);
      if (newPos) {
        root.Pos = { type: 'list', value: { type: 'double', value: newPos } };
        // Zero motion & fall distance so a player rescued from the void does not die on join.
        root.Motion = { type: 'list', value: { type: 'double', value: [0, 0, 0] } };
        root.FallDistance = { type: 'float', value: 0 };
      }
      if (newDim) {
        root.Dimension = { type: 'string', value: newDim };
      }
      // BUGFIX: on 1.21.5+/26.x servers the worn armor and off-hand item live in the
      // top-level `equipment` compound, NOT in Inventory — so clearing only Inventory
      // left armor + offhand untouched (the button's label promised otherwise).
      // Clear `equipment` too when it exists; legacy files simply don't have the tag.
      if (clearInventory) {
        root.Inventory = { type: 'list', value: { type: 'compound', value: [] } };
        if (root.equipment) root.equipment = { type: 'compound', value: {} };
      }
      const backupDir = safeTarget(ctx.currentServerPath, 'observerlauncher-backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const backupId = hasUuid ? uuid : path.basename(player.file, '.dat');
      const backup = path.join(backupDir, `playerdata-${backupId}-${new Date().toISOString().replace(/[:.]/g, '-')}.dat`);
      fs.copyFileSync(player.file, backup);
      // ATOMIC: a plain writeFileSync can leave a truncated .dat if the app is killed mid-write —
      // the file being written is the one that breaks. writeFileAtomic writes a temp then renames.
      writeFileAtomic(player.file, zlib.gzipSync(nbt.writeUncompressed(player.parsed.parsed, player.type)));
      return { ok: true, backup: path.basename(backup), data: (await readPlayerData(ctx.currentServerPath, hasUuid ? uuid : null, hasName ? name : undefined)).data };
    } catch (error) { return marketplaceError(error); }
}

function collectPlayerBackupIds(root, uuid, name) {
  const ids = new Set();
  const addId = val => {
    if (!val) return;
    const low = String(val).toLowerCase();
    ids.add(low);
    ids.add(low.replace(/-/g, ''));
  };
  if (isSafeUuid(uuid)) addId(uuid);
  if (typeof name === 'string' && name.length >= 1 && name.length <= 16) addId(offlineUUID(name));
  try {
    const files = serverFiles(root);
    const liveFile = findPlayerDataFile(root, files.properties, isSafeUuid(uuid) ? uuid : null, name);
    if (liveFile) addId(path.basename(liveFile, '.dat'));
  } catch {}
  return ids;
}

async function listPlayerBackups(ctx, { uuid, name } = {}) {
  try {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (uuid && !isSafeUuid(uuid)) return { ok: false, error: 'Invalid player UUID.' };
    const ids = collectPlayerBackupIds(ctx.currentServerPath, uuid, name);
    if (!ids.size) return { ok: false, error: 'Provide a valid player UUID or name.' };
    const backupDir = safeTarget(ctx.currentServerPath, 'observerlauncher-backups');
    if (!backupDir || !fs.existsSync(backupDir)) return { ok: true, backups: [] };
    const entries = fs.readdirSync(backupDir, { withFileTypes: true });
    const out = [];
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const m = ent.name.match(PLAYER_BACKUP_RE);
      if (!m) continue;
      const fileUuid = m[1].toLowerCase();
      if (!ids.has(fileUuid) && !ids.has(fileUuid.replace(/-/g, ''))) continue;
      const full = path.join(backupDir, ent.name);
      try {
        const st = fs.statSync(full);
        // Convert filename stamp `2026-11-28T14-05-12-123Z` back to ISO timestamp for display.
        const tsIso = m[2].replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
        out.push({ name: ent.name, size: st.size, mtime: st.mtimeMs, createdAt: tsIso });
      } catch {}
    }
    out.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || b.name.localeCompare(a.name));
    return { ok: true, backups: out };
  } catch (error) { return marketplaceError(error); }
}

async function restorePlayerBackup(ctx, { uuid, name, backupName } = {}) {
  try {
    if (ctx.serverProcess) return { ok: false, error: 'Stop the server before restoring player data.' };
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (uuid && !isSafeUuid(uuid)) return { ok: false, error: 'Invalid player UUID.' };
    const rawName = String(backupName || '').trim();
    const m = rawName.match(PLAYER_BACKUP_RE);
    if (!m || rawName.includes('/') || rawName.includes('\\') || rawName.includes('..')) {
      return { ok: false, error: 'Invalid player backup file name.' };
    }
    const backupDir = safeTarget(ctx.currentServerPath, 'observerlauncher-backups');
    const src = safeTarget(backupDir, rawName);
    if (!src || !fs.existsSync(src)) return { ok: false, error: 'Backup file not found.' };

    // Verify ownership: the backup UUID must belong to this player (prevents cross-player overwrite).
    const allowedIds = collectPlayerBackupIds(ctx.currentServerPath, uuid, name);
    const backupUuid = m[1].toLowerCase();
    if (allowedIds.size && !allowedIds.has(backupUuid) && !allowedIds.has(backupUuid.replace(/-/g, ''))) {
      return { ok: false, error: 'Selected backup does not belong to this player.' };
    }

    // Validate the backup file is actually readable NBT before touching the live player .dat.
    const buf = fs.readFileSync(src);
    try { await nbt.parse(buf); } catch {
      return { ok: false, error: 'Backup file is corrupted or not valid NBT.' };
    }

    const files = serverFiles(ctx.currentServerPath);
    const target = findPlayerDataFile(ctx.currentServerPath, files.properties, isSafeUuid(uuid) ? uuid : backupUuid, name);
    if (!target) return { ok: false, error: 'Target player data file not found in world folder.' };

    // Take a safety snapshot of the current .dat before overwriting so restore is always reversible.
    const safetyId = isSafeUuid(uuid) ? uuid : path.basename(target, '.dat');
    const safetyName = `playerdata-${safetyId}-${new Date().toISOString().replace(/[:.]/g, '-')}.dat`;
    const safetyPath = path.join(backupDir, safetyName);
    if (fs.existsSync(target) && path.resolve(safetyPath) !== path.resolve(src)) {
      fs.copyFileSync(target, safetyPath);
    }

    writeFileAtomic(target, buf);
    const refreshed = await readPlayerData(ctx.currentServerPath, isSafeUuid(uuid) ? uuid : backupUuid, name);
    return { ok: true, restored: rawName, safetyBackup: safetyName, data: refreshed.data };
  } catch (error) { return marketplaceError(error); }
}

module.exports = { registerPlayers, readPlayer, whitelistToggle, banToggle, opToggle, savePlayer, listPlayerBackups, restorePlayerBackup, checkPlayerInput };
