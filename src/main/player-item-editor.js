// player-item-editor.js — Visual Live & Offline Inventory Slot Editor (v13.0.0 Pillar 4)
// Supports editing/adding/clearing any 9x4 Inventory, Armor (100-103), or Offhand (-106) slot:
// - Live (server running): generates version-aware `/item replace entity <player> <slot> with ...`
//   handling MC <1.20.5 (legacy NBT), 1.20.5-1.21.4 (Data Components + JSON custom_name),
//   and 1.21.5+ / 26.x (Data Components + SNBT custom_name, flattened enchantments).
// - Offline (server stopped): backs up <uuid>.dat and updates Inventory (plus 1.21.5+ `equipment`)
//   atomically via prismarine-nbt.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const nbt = require('prismarine-nbt');
const { writeFileAtomic } = require('./fs-utils.js');
const { isSafePlayerName, isSafeUuid } = require('./validate.js');
const { serverFiles, findPlayerDataFile } = require('./server-files.js');
const { sendConsoleCommand } = require('./server-lifecycle.js');
const { mcSlotSelector } = require('./player-snapshots.js');

const SAFE_ID_RE = /^[a-z0-9_.-]+(?::[a-z0-9_./-]+)?$/i;
const SAFE_MC_VER_1205 = [1, 20, 5];
const SAFE_MC_VER_1215 = [1, 21, 5];
const DATA_VERSION_1205 = 3837;
const DATA_VERSION_1215 = 4325;

const EQUIPMENT_KEY_BY_SLOT = {
  103: 'head',
  102: 'chest',
  101: 'legs',
  100: 'feet',
  [-106]: 'offhand',
};

function parseMcTuple(mcVersion) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(mcVersion || '').trim());
  if (!m) return [1, 21, 4]; // safe modern default
  return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3] || '0', 10)];
}

function versionGte(ver, target) {
  const a = parseMcTuple(ver);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== target[i]) return a[i] > target[i];
  }
  return true;
}

function ensureNamespaced(id) {
  const clean = String(id || '').trim().toLowerCase();
  if (!clean || !SAFE_ID_RE.test(clean)) return null;
  return clean.includes(':') ? clean : `minecraft:${clean}`;
}

function sanitizeCustomName(raw) {
  const s = String(raw || '').replace(/[\r\n\u0000]/g, '').trim().slice(0, 64);
  return s || null;
}

function escapeSnbtStr(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function normalizeEnchants(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const e of list) {
    if (!e) continue;
    const id = ensureNamespaced(e.id);
    const lvl = Math.max(1, Math.min(255, Math.round(Number(e.level ?? e.lvl ?? 1) || 1)));
    if (id) out.push({ id, level: lvl });
  }
  return out;
}

function normalizeTrim(trim) {
  if (!trim || typeof trim !== 'object') return null;
  const pattern = ensureNamespaced(trim.pattern);
  const material = ensureNamespaced(trim.material);
  if (!pattern || !material) return null;
  return { pattern, material };
}

function normalizeSlotPayload(item) {
  const itemId = ensureNamespaced(item.id);
  const count = Math.max(1, Math.min(64, Math.round(Number(item.count || 1) || 1)));
  const damage = Math.max(0, Math.round(Number(item.damage || 0) || 0));
  const enchants = normalizeEnchants(item.enchantments);
  const trim = normalizeTrim(item.trim);
  const customName = sanitizeCustomName(item.customName);
  return { itemId, count, damage, enchants, trim, customName };
}

function makeTrimNbt(trim) {
  return {
    type: 'compound',
    value: {
      pattern: { type: 'string', value: trim.pattern },
      material: { type: 'string', value: trim.material },
    },
  };
}

/**
 * Pure builder for Minecraft `/item replace entity <player> <slot> with ...` command.
 * Tested across <1.20.5, 1.20.5-1.21.4, and 1.21.5+ / 26.x.
 */
function buildItemReplaceCommand({ playerName, slot, item, mcVersion = '1.21.4', container = 'inventory' } = {}) {
  const cleanName = String(playerName || '').trim();
  if (!isSafePlayerName(cleanName)) return { ok: false, error: 'Invalid player name.' };
  let selector = null;
  if (container === 'ender') {
    const n = Number(slot);
    if (Number.isInteger(n) && n >= 0 && n <= 26) selector = `enderchest.${n}`;
    else if (typeof slot === 'string' && /^enderchest\.(?:[0-9]|1[0-9]|2[0-6])$/.test(slot)) selector = slot;
  } else {
    selector = typeof slot === 'string' && /^(?:hotbar\.[0-8]|inventory\.(?:[0-9]|1[0-9]|2[0-6])|enderchest\.(?:[0-9]|1[0-9]|2[0-6])|armor\.(?:head|chest|legs|feet)|weapon\.(?:mainhand|offhand))$/.test(slot)
      ? slot
      : mcSlotSelector(slot);
  }
  if (!selector) return { ok: false, error: 'Invalid or unsupported inventory slot.' };

  if (!item || !item.id || String(item.id).toLowerCase() === 'minecraft:air' || String(item.id).toLowerCase() === 'air') {
    return { ok: true, selector, command: `item replace entity ${cleanName} ${selector} with minecraft:air` };
  }

  const { itemId, count, damage, enchants, trim, customName } = normalizeSlotPayload(item);
  if (!itemId) return { ok: false, error: 'Invalid item ID.' };

  const is1205 = versionGte(mcVersion, SAFE_MC_VER_1205);
  const is1215 = versionGte(mcVersion, SAFE_MC_VER_1215);

  if (is1205) {
    const comps = [];
    if (enchants.length) {
      // Flattened form works across BOTH 1.20.5-1.21.4 and 1.21.5+ / 26.x
      const entries = enchants.map(e => `"${e.id}":${e.level}`).join(',');
      comps.push(`enchantments={${entries}}`);
    }
    if (trim) {
      comps.push(`trim={pattern:"${trim.pattern}",material:"${trim.material}"}`);
    }
    if (damage > 0) {
      comps.push(`damage=${damage}`);
    }
    if (customName) {
      if (is1215) {
        // 1.21.5+ switched custom_name to direct SNBT text component
        comps.push(`custom_name={text:"${escapeSnbtStr(customName)}"}`);
      } else {
        // 1.20.5-1.21.4 expects a JSON-encoded string literal
        const jsonStr = JSON.stringify({ text: customName }).replace(/'/g, "\\'");
        comps.push(`custom_name='${jsonStr}'`);
      }
    }
    const spec = comps.length ? `${itemId}[${comps.join(',')}]` : itemId;
    return { ok: true, selector, command: `item replace entity ${cleanName} ${selector} with ${spec} ${count}` };
  }

  // Legacy <1.20.5 NBT format
  const tags = [];
  if (enchants.length) {
    tags.push(`Enchantments:[${enchants.map(e => `{id:"${e.id}",lvl:${e.level}s}`).join(',')}]`);
  }
  if (trim) {
    tags.push(`Trim:{pattern:"${trim.pattern}",material:"${trim.material}"}`);
  }
  if (damage > 0) {
    tags.push(`Damage:${damage}`);
  }
  if (customName) {
    const jsonStr = JSON.stringify({ text: customName }).replace(/'/g, "\\'");
    tags.push(`display:{Name:'${jsonStr}'}`);
  }
  const spec = tags.length ? `${itemId}{${tags.join(',')}}` : itemId;
  return { ok: true, selector, command: `item replace entity ${cleanName} ${selector} with ${spec} ${count}` };
}

function buildNbtItemCompound(slotNum, item, useModernComponents, useFlattenedEnchants = true) {
  const { itemId, count, damage, enchants, trim, customName } = normalizeSlotPayload(item);

  const comp = {
    id: { type: 'string', value: itemId },
  };
  if (slotNum !== null && slotNum !== undefined) {
    comp.Slot = { type: 'byte', value: Number(slotNum) };
  }
  if (useModernComponents) {
    comp.count = { type: 'int', value: count };
    const components = {};
    if (enchants.length) {
      const enchMap = {};
      for (const e of enchants) enchMap[e.id] = { type: 'int', value: e.level };
      // MC 1.21.5+ (DataVersion >= 4325) flattened minecraft:enchantments; 1.20.5-1.21.4 wrapped them in { levels: {...} }
      components['minecraft:enchantments'] = useFlattenedEnchants
        ? { type: 'compound', value: enchMap }
        : { type: 'compound', value: { levels: { type: 'compound', value: enchMap } } };
    }
    if (trim) components['minecraft:trim'] = makeTrimNbt(trim);
    if (damage > 0) {
      components['minecraft:damage'] = { type: 'int', value: damage };
    }
    if (customName) {
      components['minecraft:custom_name'] = { type: 'string', value: JSON.stringify({ text: customName }) };
    }
    if (Object.keys(components).length) {
      comp.components = { type: 'compound', value: components };
    }
  } else {
    comp.Count = { type: 'byte', value: count };
    const tag = {};
    if (enchants.length) {
      tag.Enchantments = {
        type: 'list',
        value: {
          type: 'compound',
          value: enchants.map(e => ({
            id: { type: 'string', value: e.id },
            lvl: { type: 'short', value: e.level },
          })),
        },
      };
    }
    if (trim) tag.Trim = makeTrimNbt(trim);
    if (damage > 0) tag.Damage = { type: 'int', value: damage };
    if (customName) {
      tag.display = { type: 'compound', value: { Name: { type: 'string', value: JSON.stringify({ text: customName }) } } };
    }
    if (Object.keys(tag).length) comp.tag = { type: 'compound', value: tag };
  }
  return comp;
}

/**
 * Edit or clear a single slot directly inside a player's offline `<uuid>.dat` file
 * (always backs up `.dat` first into `observerlauncher-backups/`).
 */
async function editPlayerSlotOffline(serverRoot, uuid, { name, slot, item, container = 'inventory' } = {}) {
  const cleanUuid = String(uuid || '').trim().toLowerCase();
  if (!isSafeUuid(cleanUuid)) return { ok: false, error: 'Invalid player UUID.' };
  const slotNum = Number(slot);
  const isEnder = container === 'ender';
  if (isEnder) {
    if (!Number.isInteger(slotNum) || slotNum < 0 || slotNum > 26) {
      return { ok: false, error: 'Invalid Ender Chest slot number (0-26).' };
    }
  } else if (!Number.isInteger(slotNum) || mcSlotSelector(slotNum) === null) {
    return { ok: false, error: 'Invalid inventory slot number.' };
  }

  const files = serverFiles(serverRoot);
  const datFile = findPlayerDataFile(serverRoot, files.properties, cleanUuid, name);
  if (!datFile || !fs.existsSync(datFile)) return { ok: false, error: 'Player .dat file not found.' };

  const rawBuf = fs.readFileSync(datFile);
  const parsed = await nbt.parse(rawBuf);
  const rootVal = parsed.parsed?.value || {};
  const dataVersion = Number(rootVal.DataVersion?.value || 0);
  const useModern = dataVersion === 0 || dataVersion >= DATA_VERSION_1205;
  const useFlatEnch = dataVersion === 0 || dataVersion >= DATA_VERSION_1215;

  const isClear = !item || !item.id || String(item.id).toLowerCase() === 'minecraft:air' || String(item.id).toLowerCase() === 'air';
  if (!isClear && !ensureNamespaced(item.id)) {
    return { ok: false, error: 'Invalid item ID.' };
  }

  // Handle Ender Chest (`EnderItems`), 1.21.5+ top-level `equipment`, or standard `Inventory`
  const eqKey = isEnder ? null : EQUIPMENT_KEY_BY_SLOT[slotNum];
  if (isEnder) {
    const existingEnder = (rootVal.EnderItems && rootVal.EnderItems.type === 'list' && Array.isArray(rootVal.EnderItems.value?.value))
      ? rootVal.EnderItems.value.value
      : [];
    const filtered = existingEnder.filter(entry => Number(entry?.Slot?.value) !== slotNum);
    if (!isClear) filtered.push(buildNbtItemCompound(slotNum, item, useModern, useFlatEnch));
    rootVal.EnderItems = { type: 'list', value: { type: 'compound', value: filtered } };
  } else if (eqKey && rootVal.equipment && rootVal.equipment.type === 'compound') {
    if (isClear) {
      delete rootVal.equipment.value[eqKey];
    } else {
      rootVal.equipment.value[eqKey] = {
        type: 'compound',
        value: buildNbtItemCompound(null, item, useModern, useFlatEnch),
      };
    }
  } else {
    const existingList = (rootVal.Inventory && rootVal.Inventory.type === 'list' && Array.isArray(rootVal.Inventory.value?.value))
      ? rootVal.Inventory.value.value
      : [];
    const filtered = existingList.filter(entry => Number(entry?.Slot?.value) !== slotNum);
    if (!isClear) {
      filtered.push(buildNbtItemCompound(slotNum, item, useModern, useFlatEnch));
    }
    rootVal.Inventory = { type: 'list', value: { type: 'compound', value: filtered } };
  }

  const backupDir = path.join(serverRoot, 'observerlauncher-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const bakName = `playerdata-${cleanUuid}-${new Date().toISOString().replace(/[:.]/g, '-')}.dat`;
  fs.copyFileSync(datFile, path.join(backupDir, bakName));

  const outGz = zlib.gzipSync(nbt.writeUncompressed(parsed.parsed));
  writeFileAtomic(datFile, outGz);
  return { ok: true, mode: 'offline', slot: slotNum, cleared: isClear, backup: bakName };
}

/**
 * Unified slot editor: routes to Live `/item replace` when server is running and player is online,
 * or Offline `.dat` NBT edit when server is stopped.
 */
async function editPlayerSlot(ctx, { uuid, name, slot, item, container = 'inventory' } = {}) {
  if (!ctx || !ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
  const files = serverFiles(ctx.currentServerPath);
  const mcVer = files.target?.mc || '1.21.4';

  if (ctx.serverProcess) {
    const built = buildItemReplaceCommand({ playerName: name, slot, item, mcVersion: mcVer, container });
    if (!built.ok) return built;
    const r = await sendConsoleCommand(ctx, built.command);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Failed to run /item replace.' };
    return { ok: true, mode: 'online', selector: built.selector, command: built.command };
  }
  return editPlayerSlotOffline(ctx.currentServerPath, uuid, { name, slot, item, container });
}

module.exports = {
  buildItemReplaceCommand,
  editPlayerSlotOffline,
  editPlayerSlot,
  versionGte,
};
