// player-snapshots.js — Inventory Snapshot & 1-Click Diff/Restore for Player Inspector 3.0 (v12.0.0)
// Stores lightweight JSON snapshots under <dataDir>/player-snapshots/<instanceId>/<uuid>/ (max 20 kept).
// Supports visual Added/Removed/Changed diff and 1-Click Restore (live RCON /item replace OR offline .dat NBT write).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const nbt = require('prismarine-nbt');
const { dataDir } = require('./data-dir.js');
const { writeFileAtomic } = require('./fs-utils.js');
const { isSafeUuid, isSafePlayerName } = require('./validate.js');
const { serverFiles, readPlayerData, findPlayerDataFile } = require('./server-files.js');
const { sendConsoleCommand } = require('./server-lifecycle.js');

const MAX_SNAPSHOTS_PER_PLAYER = 20;
const SAFE_SNAP_ID_RE = /^[0-9A-Za-z._-]{4,80}$/;

function safeInstDir(instId) {
  return String(instId || 'default').replace(/[^a-zA-Z0-9._-]/g, '_') || 'default';
}

function snapshotDirFor(instId, uuid) {
  const cleanUuid = String(uuid || '').trim().toLowerCase();
  if (!isSafeUuid(cleanUuid)) return null;
  return path.join(dataDir(), 'player-snapshots', safeInstDir(instId), cleanUuid);
}

function normalizeItem(it) {
  if (!it || !it.id) return null;
  return {
    slot: it.slot !== undefined && it.slot !== null ? Number(it.slot) : null,
    id: String(it.id),
    count: Math.max(1, Number(it.count || 1)),
    enchantments: Array.isArray(it.enchantments) ? it.enchantments : undefined,
    customName: it.customName || undefined,
    damage: it.damage !== undefined ? Number(it.damage) : undefined,
  };
}

function normalizeEquipmentMap(armor = [], offhand = null) {
  const map = { helmet: null, chestplate: null, leggings: null, boots: null, offhand: normalizeItem(offhand) };
  for (const piece of Array.isArray(armor) ? armor : []) {
    if (!piece || !piece.id) continue;
    const s = Number(piece.slot);
    if (s === 103 || piece.slotName === 'head' || piece.slotName === 'helmet') map.helmet = normalizeItem(piece);
    else if (s === 102 || piece.slotName === 'chest' || piece.slotName === 'chestplate') map.chestplate = normalizeItem(piece);
    else if (s === 101 || piece.slotName === 'legs' || piece.slotName === 'leggings') map.leggings = normalizeItem(piece);
    else if (s === 100 || piece.slotName === 'feet' || piece.slotName === 'boots') map.boots = normalizeItem(piece);
  }
  return map;
}

function buildSnapshotPayload(data, { uuid, name, label } = {}) {
  const d = data || {};
  const inv = (Array.isArray(d.inventory) ? d.inventory : []).map(normalizeItem).filter(Boolean);
  const armor = (Array.isArray(d.armor) ? d.armor : []).map(normalizeItem).filter(Boolean);
  const enderChest = (Array.isArray(d.enderChest) ? d.enderChest : []).map(normalizeItem).filter(Boolean);
  const offhand = normalizeItem(d.offhand);
  const now = new Date();
  const id = `snap-${now.toISOString().replace(/[:.]/g, '-')}`;
  return {
    id,
    createdAt: now.toISOString(),
    label: String(label || 'Manual snapshot').slice(0, 80),
    uuid: String(uuid || d.uuid || '').toLowerCase(),
    playerName: String(name || d.name || ''),
    dimension: d.dimension || 'minecraft:overworld',
    gamemode: d.gameType ?? 0,
    health: d.health ?? 20,
    food: d.food ?? 20,
    xpLevel: d.xpLevel ?? 0,
    inventory: inv,
    armor,
    offhand,
    enderChest,
    itemCount: inv.length + armor.length + (offhand ? 1 : 0),
  };
}

/**
 * Pure diff between a saved snapshot (`base`) and a current state (`current`).
 * Returns { added, removed, changed, summary: { added, removed, changed } }.
 * Meaning: relative to `base`, what was gained (`added`), lost (`removed`), or altered in count (`changed`).
 */
function diffSnapshots(base, current) {
  const indexOf = (snap) => {
    const map = new Map(); // slotKey -> { slotKey, id, count }
    for (const it of (snap?.inventory || [])) {
      if (!it || !it.id) continue;
      const key = `inv:${it.slot ?? '?'}`;
      map.set(key, { slotKey: key, slot: it.slot, id: it.id, count: Number(it.count || 1) });
    }
    for (const it of (snap?.armor || [])) {
      if (!it || !it.id) continue;
      const key = `armor:${it.slot ?? it.slotName ?? '?'}`;
      map.set(key, { slotKey: key, slot: it.slot, id: it.id, count: Number(it.count || 1) });
    }
    if (snap?.offhand && snap.offhand.id) {
      map.set('offhand', { slotKey: 'offhand', slot: -106, id: snap.offhand.id, count: Number(snap.offhand.count || 1) });
    }
    return map;
  };

  const a = indexOf(base);
  const b = indexOf(current);
  const added = [];
  const removed = [];
  const changed = [];

  for (const [k, itemA] of a.entries()) {
    const itemB = b.get(k);
    if (!itemB) {
      removed.push(itemA);
    } else if (itemA.id !== itemB.id) {
      removed.push(itemA);
      added.push(itemB);
    } else if (itemA.count !== itemB.count) {
      changed.push({ slotKey: k, slot: itemA.slot, id: itemA.id, beforeCount: itemA.count, afterCount: itemB.count });
    }
  }
  for (const [k, itemB] of b.entries()) {
    if (!a.has(k)) added.push(itemB);
  }

  return {
    added,
    removed,
    changed,
    summary: { added: added.length, removed: removed.length, changed: changed.length },
  };
}

function prunePlayerSnapshots(dir) {
  try {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
    while (files.length > MAX_SNAPSHOTS_PER_PLAYER) {
      const oldest = files.shift();
      try { fs.unlinkSync(path.join(dir, oldest)); } catch {}
    }
  } catch {}
}

function listPlayerSnapshots(instId, uuid) {
  const dir = snapshotDirFor(instId, uuid);
  if (!dir || !fs.existsSync(dir)) return { ok: true, snapshots: [] };
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      out.push({
        id: parsed.id || path.basename(f, '.json'),
        createdAt: parsed.createdAt || null,
        label: parsed.label || 'Snapshot',
        itemCount: parsed.itemCount ?? ((parsed.inventory?.length || 0) + (parsed.armor?.length || 0)),
        dimension: parsed.dimension || null,
        xpLevel: parsed.xpLevel ?? null,
      });
    } catch {}
  }
  out.sort((a, b) => String(b.createdAt || b.id).localeCompare(String(a.createdAt || a.id)));
  return { ok: true, snapshots: out };
}

function resolveSnapshotFile(instId, uuid, snapId) {
  const dir = snapshotDirFor(instId, uuid);
  if (!dir || !SAFE_SNAP_ID_RE.test(String(snapId || ''))) return { ok: false, error: 'Invalid snapshot id.' };
  const fp = path.join(dir, `${snapId}.json`);
  if (!fs.existsSync(fp)) return { ok: false, error: 'Snapshot not found.' };
  return { ok: true, fp };
}

function getPlayerSnapshot(instId, uuid, snapId) {
  const res = resolveSnapshotFile(instId, uuid, snapId);
  if (!res.ok) return res;
  try {
    return { ok: true, snapshot: JSON.parse(fs.readFileSync(res.fp, 'utf8')) };
  } catch (e) {
    return { ok: false, error: e?.message || 'Corrupted snapshot file.' };
  }
}

function deletePlayerSnapshot(instId, uuid, snapId) {
  const res = resolveSnapshotFile(instId, uuid, snapId);
  if (!res.ok) return res;
  try {
    fs.unlinkSync(res.fp);
    return { ok: true, deleted: snapId };
  } catch (e) {
    return { ok: false, error: e?.message || 'Could not delete snapshot.' };
  }
}

async function extractRawInventoryNbt(datFile) {
  try {
    if (!datFile || !fs.existsSync(datFile)) return null;
    const parsed = await nbt.parse(fs.readFileSync(datFile));
    const rv = parsed.parsed?.value || {};
    const bundle = {};
    if (rv.Inventory) bundle.Inventory = rv.Inventory;
    if (rv.equipment) bundle.equipment = rv.equipment;
    if (rv.EnderItems) bundle.EnderItems = rv.EnderItems;
    if (!Object.keys(bundle).length) return null;
    const raw = nbt.writeUncompressed({ type: 'compound', name: '', value: bundle });
    return zlib.gzipSync(raw).toString('base64');
  } catch {
    return null;
  }
}

async function capturePlayerSnapshot(ctx, { uuid, name, label } = {}) {
  if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  const res = await readPlayerData(ctx.currentServerPath, isSafeUuid(uuid) ? uuid : null, name || undefined);
  if (!res || !res.data) return { ok: false, error: 'Could not read player data.' };
  const resolvedUuid = isSafeUuid(uuid) ? uuid : res.uuid;
  const dir = snapshotDirFor(typeof ctx.inst === 'function' ? ctx.inst() : 'default', resolvedUuid);
  if (!dir) return { ok: false, error: 'Valid player UUID is required to save a snapshot.' };
  fs.mkdirSync(dir, { recursive: true });
  const payload = buildSnapshotPayload(res.data, { uuid: resolvedUuid, name, label });
  // v13.2.1: preserve full raw NBT tags (Inventory, equipment, EnderItems) so offline restore
  // keeps enchants, custom names, trims, shulker box contents, and MC 1.21.5+/26.x equipment.
  try {
    const files = serverFiles(ctx.currentServerPath);
    const datFile = findPlayerDataFile(ctx.currentServerPath, files.properties, resolvedUuid, name);
    const rawNbtBase64 = await extractRawInventoryNbt(datFile);
    if (rawNbtBase64) payload.rawNbtBase64 = rawNbtBase64;
  } catch {}
  writeFileAtomic(path.join(dir, `${payload.id}.json`), JSON.stringify(payload, null, 2));
  prunePlayerSnapshots(dir);
  return { ok: true, snapshot: payload };
}

// Convert Minecraft player slot number to /item replace slot selector string.
function mcSlotSelector(slot) {
  const s = Number(slot);
  if (s >= 0 && s <= 8) return `hotbar.${s}`;
  if (s >= 9 && s <= 35) return `inventory.${s - 9}`;
  if (s === 103) return 'armor.head';
  if (s === 102) return 'armor.chest';
  if (s === 101) return 'armor.legs';
  if (s === 100) return 'armor.feet';
  if (s === -106) return 'weapon.offhand';
  return null;
}

const SAFE_ITEM_ID_RE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/i;

async function clearOnlinePlayerSlot(ctx, { name, slot } = {}) {
  if (!ctx.serverProcess) return { ok: false, error: 'Server must be running for live slot actions.' };
  const playerName = String(name || '').trim();
  if (!isSafePlayerName(playerName)) return { ok: false, error: 'Invalid player name.' };
  const selector = typeof slot === 'string' && /^(?:hotbar\.\d|inventory\.\d{1,2}|armor\.(?:head|chest|legs|feet)|weapon\.(?:mainhand|offhand))$/.test(slot)
    ? slot
    : mcSlotSelector(slot);
  if (!selector) return { ok: false, error: 'Unsupported inventory slot.' };
  const r = await sendConsoleCommand(ctx, `item replace entity ${playerName} ${selector} with minecraft:air`);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Could not clear slot.' };
  return { ok: true, selector };
}

/**
 * Restore a saved inventory snapshot:
 * - Online (server running): runs `/item replace entity <name> <slot> with <id> <count>` via RCON/console.
 * - Offline (server stopped): writes Inventory tags directly into `<uuid>.dat` (creating a .dat backup first).
 */
async function restorePlayerSnapshot(ctx, { uuid, name, snapId } = {}) {
  if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
  const snapRes = getPlayerSnapshot(instId, uuid, snapId);
  if (!snapRes.ok) return snapRes;
  const snap = snapRes.snapshot;

  // Auto-capture safety snapshot before restoring so rollback is always 1 click away.
  try { await capturePlayerSnapshot(ctx, { uuid, name, label: 'Auto pre-restore backup' }); } catch {}

  if (ctx.serverProcess) {
    const playerName = String(name || snap.playerName || '').trim();
    if (!isSafePlayerName(playerName)) return { ok: false, error: 'Valid online player name required for live restore.' };
    const clearRes = await sendConsoleCommand(ctx, `clear ${playerName}`);
    if (!clearRes || !clearRes.ok) return { ok: false, error: (clearRes && clearRes.error) || 'Failed to clear player inventory.' };

    let restored = 0;
    const allItems = [
      ...(snap.inventory || []),
      ...(snap.armor || []),
      ...(snap.offhand ? [{ ...snap.offhand, slot: -106 }] : []),
    ];
    for (const it of allItems) {
      if (!it || !SAFE_ITEM_ID_RE.test(String(it.id || ''))) continue;
      const sel = mcSlotSelector(it.slot);
      if (!sel) continue;
      const cnt = Math.max(1, Math.min(64, Number(it.count || 1)));
      const r = await sendConsoleCommand(ctx, `item replace entity ${playerName} ${sel} with ${it.id} ${cnt}`);
      if (r && r.ok) restored++;
    }
    return { ok: true, mode: 'online', restored, snapId };
  }

  // Offline .dat NBT restore
  const files = serverFiles(ctx.currentServerPath);
  const datFile = findPlayerDataFile(ctx.currentServerPath, files.properties, uuid, name);
  if (!datFile || !fs.existsSync(datFile)) return { ok: false, error: 'Player .dat file not found.' };

  const rawBuf = fs.readFileSync(datFile);
  const parsed = await nbt.parse(rawBuf);
  const rootVal = parsed.parsed?.value || {};
  let restoredCount = 0;

  // v13.2.1: Prefer lossless raw NBT restoration when captured (preserves enchants, trims, shulkers, 1.21.5+ equipment).
  let appliedRaw = false;
  if (typeof snap.rawNbtBase64 === 'string' && snap.rawNbtBase64.length > 0) {
    try {
      const rawTagBuf = zlib.gunzipSync(Buffer.from(snap.rawNbtBase64, 'base64'));
      const rawParsed = await nbt.parse(rawTagBuf);
      const bv = rawParsed.parsed?.value || {};
      if (bv.Inventory) {
        rootVal.Inventory = bv.Inventory;
        restoredCount += Array.isArray(bv.Inventory?.value?.value) ? bv.Inventory.value.value.length : 0;
      } else {
        rootVal.Inventory = { type: 'list', value: { type: 'compound', value: [] } };
      }
      if (bv.equipment) {
        rootVal.equipment = bv.equipment;
        restoredCount += Object.keys(bv.equipment?.value || {}).length;
      } else if (rootVal.equipment) {
        rootVal.equipment = { type: 'compound', value: {} };
      }
      if (bv.EnderItems) {
        rootVal.EnderItems = bv.EnderItems;
      }
      appliedRaw = true;
    } catch {}
  }

  if (!appliedRaw) {
    // Fallback for legacy snapshots without rawNbtBase64; honor MC 1.21.5+/26.x equipment compound.
    const dataVer = Number(rootVal.DataVersion?.value || 0);
    const usesEquipment = dataVer >= 4325 || !!rootVal.equipment;
    const EQUIP_KEY = { 100: 'feet', 101: 'legs', 102: 'chest', 103: 'head', '-106': 'offhand' };
    const nbtItems = [];
    const equipMap = {};
    for (const it of [...(snap.inventory || []), ...(snap.armor || []), ...(snap.offhand ? [{ ...snap.offhand, slot: -106 }] : [])]) {
      if (!it || !it.id || it.slot === null || it.slot === undefined) continue;
      const sNum = Number(it.slot);
      const cnt = Math.max(1, Number(it.count || 1));
      if (usesEquipment && EQUIP_KEY[sNum]) {
        equipMap[EQUIP_KEY[sNum]] = {
          type: 'compound',
          value: {
            id: { type: 'string', value: String(it.id) },
            count: { type: 'int', value: cnt },
          },
        };
      } else {
        nbtItems.push({
          Slot: { type: 'byte', value: sNum },
          id: { type: 'string', value: String(it.id) },
          count: { type: 'int', value: cnt },
          Count: { type: 'byte', value: Math.max(1, Math.min(127, cnt)) },
        });
      }
      restoredCount++;
    }
    rootVal.Inventory = { type: 'list', value: { type: 'compound', value: nbtItems } };
    if (usesEquipment) {
      rootVal.equipment = { type: 'compound', value: equipMap };
    }
    if (Array.isArray(snap.enderChest)) {
      rootVal.EnderItems = {
        type: 'list',
        value: {
          type: 'compound',
          value: snap.enderChest.filter(it => it && it.id && it.slot !== null && it.slot !== undefined).map(it => ({
            Slot: { type: 'byte', value: Number(it.slot) },
            id: { type: 'string', value: String(it.id) },
            count: { type: 'int', value: Math.max(1, Number(it.count || 1)) },
            Count: { type: 'byte', value: Math.max(1, Math.min(127, Number(it.count || 1))) },
          })),
        },
      };
    }
  }

  const outNbt = nbt.writeUncompressed(parsed.parsed);
  const outGz = zlib.gzipSync(outNbt);
  const backupDir = path.join(ctx.currentServerPath, 'observerlauncher-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const bakName = `playerdata-${uuid}-${new Date().toISOString().replace(/[:.]/g, '-')}.dat`;
  fs.copyFileSync(datFile, path.join(backupDir, bakName));
  writeFileAtomic(datFile, outGz);

  return { ok: true, mode: 'offline', restored: restoredCount, lossless: appliedRaw, backup: bakName, snapId };
}

module.exports = {
  MAX_SNAPSHOTS_PER_PLAYER,
  buildSnapshotPayload,
  diffSnapshots,
  listPlayerSnapshots,
  getPlayerSnapshot,
  deletePlayerSnapshot,
  capturePlayerSnapshot,
  restorePlayerSnapshot,
  clearOnlinePlayerSlot,
  mcSlotSelector,
};
