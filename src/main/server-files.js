const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const nbt = require('prismarine-nbt');
const { readJsonList } = require('./fs-utils.js');

// Per-`live` state for the spark two-line (header -> values) parsing. WeakMap so it never leaks
// and is scoped to each instance's live object.
const _sparkPending = new WeakMap();

// FEATURE: servers running online-mode=false (very common for local/test hosting) save playerdata
// under an "offline" UUID derived from the player's name — NOT the online UUID stored in
// usercache.json. This reproduces Minecraft's own algorithm (UUID v3, name-based, MD5 of
// "OfflinePlayer:<name>") so the inspector can still find the .dat file in that case.
function offlineUUID(name) {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30; hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function findPlayerDataFile(root, properties, uuid, name) {
  const ids = [String(uuid), String(uuid).replace(/-/g, '')];
  if (name) { const off = offlineUUID(name); ids.push(off, off.replace(/-/g, '')); }
  let worldDirs = [];
  try { worldDirs = fs.readdirSync(root, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch {}
  const names = [properties?.['level-name'] || 'world', 'world', ...worldDirs];
  const uniqueWorlds = [...new Set(names)];
  // BUGFIX (confirmed against a real Minecraft 26.2 server): newer Minecraft versions (1.21.5+/26.x)
  // moved playerdata to <world>/players/data/<uuid>.dat. Check the modern layout FIRST so a migrated
  // world that still has a legacy <world>/playerdata/ folder reads the authoritative modern file.
  const subpaths = [['players', 'data'], ['playerdata']];
  for (const world of uniqueWorlds) for (const sub of subpaths) for (const id of ids) {
    const file = path.join(root, world, ...sub, `${id}.dat`);
    if (fs.existsSync(file)) return file;
  }
  findPlayerDataFile.lastSearch = { worlds: uniqueWorlds, ids, subpaths: subpaths.map(s => s.join('/')) };
  return null;
}
function emptyServerFiles() {
  return { jar: null, launchScript: null, nativeBinary: null, hasPumpkinConfig: false, hasHorizonConfig: false, horizonPrepared: false, configFile: 'server.properties', engineType: 'java', target: { mc: null, loader: 'unknown', software: 'unknown', engineType: 'java' }, plugins: [], mods: [], datapacks: [], datapackFolder: null, worlds: [], worldDimensions: [], worldContainer: '', backups: [], knownPlayers: [], whitelist: [], banned: [], ops: [], hasSpigotConfig: false, properties: {}, geyser: false };
}
// server.properties is read by Java's java.util.Properties, which decodes a backslash escape
// before the game ever sees the value. The most common one by far is \uXXXX, used for the
// section sign that carries the MOTD's colour codes: the file holds the six ASCII characters
// "\u00a7" and the server shows a coloured "§".
//
// The launcher used to read the file line by line, so it showed the raw escape text in the
// properties grid and the MOTD preview rendered the literal "\u00a7" instead of the colours the
// player actually sees. These two helpers are the exact inverse of each other and follow Java's
// rules, so a value read, edited and written back keeps its meaning.
//
// PURE (no I/O) so they are unit-tested directly.
const PROPS_ESCAPES = { n: '\n', r: '\r', t: '\t', f: '\f' };
function decodePropertiesValue(raw) {
  const s = String(raw == null ? '' : raw);
  if (s.indexOf('\\') < 0) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') { out += c; continue; }
    const n = s[++i];
    if (n === undefined) break;               // a trailing backslash: Java drops it
    if (n === 'u') {
      // \uXXXX, exactly four hex digits. Java reads a malformed one as a literal 'u'.
      const hex = s.slice(i + 1, i + 5);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 4; continue; }
      out += 'u';
      continue;
    }
    if (n in PROPS_ESCAPES) { out += PROPS_ESCAPES[n]; continue; }
    out += n;                                  // \\ \= \: \# \! and \x -> x
  }
  return out;
}
function encodePropertiesValue(value) {
  const s = String(value == null ? '' : value);
  let out = '';
  for (const c of s) {
    if (c === '\\') { out += '\\\\'; continue; }
    if (c === '\n') { out += '\\n'; continue; }
    if (c === '\r') { out += '\\r'; continue; }
    if (c === '\t') { out += '\\t'; continue; }
    if (c === '\f') { out += '\\f'; continue; }
    // Anything above printable ASCII goes out as \uXXXX. server.properties is read as
    // ISO-8859-1, so a raw UTF-8 byte would be read as two garbage characters.
    if (c.charCodeAt(0) > 0x7e) { out += '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'); continue; }
    out += c;
  }
  return out;
}

function serverFiles(root) {
  if (!root || !fs.existsSync(root)) return emptyServerFiles();
  const list = p => fs.existsSync(p) ? fs.readdirSync(p, { withFileTypes: true }) : [];
  const names = list(root).filter(x => x.isFile() && /\.jar$/i.test(x.name)).map(x => x.name);
  const runnable = names.filter(x => !/(installer|universal|shim|buildtools)/i.test(x)); const launchScript = list(root).find(x => x.isFile() && /^run\.(bat|sh)$/i.test(x.name))?.name || null;
  const jar = runnable.find(x => /spigot/i.test(x))
    || runnable.find(x => /(purpur|paper|leaf|folia|velocity|craftbukkit|neoforge|forge|fabric|quilt)/i.test(x))
    || runnable.find(x => /server/i.test(x))
    || runnable[0] || null;
  const pumpkinBin = list(root).find(x => x.isFile() && /^pumpkin(\.exe)?$/i.test(x.name))?.name || null;
  const horizonBin = list(root).find(x => x.isFile() && /^horizon-server(\.exe)?$/i.test(x.name))?.name || null;
  const nativeBinary = horizonBin || pumpkinBin || null;
  const hasPumpkinConfig = fs.existsSync(path.join(root, 'Pumpkin.toml')) || fs.existsSync(path.join(root, 'pumpkin.toml'));
  const hasHorizonConfig = fs.existsSync(path.join(root, 'server.toml')) && (!!horizonBin || fs.existsSync(path.join(root, '.horizon')) || fs.existsSync(path.join(root, 'research-lock.json')) || fs.existsSync(path.join(root, 'horizon-prepare.exe')) || fs.existsSync(path.join(root, 'horizon-prepare')));
  let horizonPrepared = false;
  if (hasHorizonConfig || !!horizonBin) {
    try { horizonPrepared = require('./horizon-prepare.js').hasHorizonResources(root); } catch {}
  }
  const fileNames = folder => list(path.join(root, folder)).filter(x => x.isFile()).map(x => x.name);
  const dirNames = folder => list(path.join(root, folder)).filter(x => x.isDirectory()).map(x => x.name);
  const isHorizonNative = hasHorizonConfig || !!(nativeBinary && /horizon/i.test(nativeBinary));
  const isPumpkinNative = !isHorizonNative && (hasPumpkinConfig || !!(nativeBinary && /pumpkin/i.test(nativeBinary)));
  const isVelocityProxy = !isPumpkinNative && !isHorizonNative && /velocity|bungee|waterfall/i.test(String(jar || ''));
  let configFile = 'server.properties';
  let properties = {};

  if (isHorizonNative) {
    try {
      const { syncTomlToProperties } = require('./horizon-config.js');
      configFile = 'server.toml';
      const tomlPath = path.join(root, 'server.toml');
      const tomlText = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, 'utf8') : '';
      properties = syncTomlToProperties(tomlText);
    } catch {}
  } else if (isPumpkinNative) {
    try {
      const { resolvePumpkinTomlPath, syncPumpkinTomlToProperties } = require('./pumpkin-config.js');
      const pInfo = resolvePumpkinTomlPath(root);
      configFile = pInfo.fileName;
      const tomlText = pInfo.exists ? fs.readFileSync(pInfo.path, 'utf8') : '';
      properties = syncPumpkinTomlToProperties(tomlText);
    } catch {}
  } else {
    if (isVelocityProxy) configFile = 'velocity.toml';
    // The values are decoded the way Java's Properties would, so the grid and the MOTD preview
    // show what the server actually gets (a colour-coded MOTD, not the escape text).
    try {
      for (const line of fs.readFileSync(path.join(root, 'server.properties'), 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
        const i = line.indexOf('=');
        if (i > 0) {
          const k = line.slice(0, i).trim();
          if (k) properties[k] = decodePropertiesValue(line.slice(i + 1).replace(/^\s+/, ''));
        }
      }
    } catch {}
  }
  // FEATURE: read whitelist/banned-players/ops BEFORE scanning playerdata so any .dat UUID
  // missing from usercache.json still resolves to its real username instead of an 8-char hex stub.
  const whitelist = readJsonList(root, 'whitelist.json');
  const banned = readJsonList(root, 'banned-players.json');
  const ops = readJsonList(root, 'ops.json');
  const uuidNameHint = new Map();
  for (const srcList of [ops, whitelist, banned]) {
    for (const entry of srcList) {
      if (entry && entry.uuid && entry.name && typeof entry.name === 'string') {
        const uKey = String(entry.uuid).toLowerCase();
        if (!uuidNameHint.has(uKey)) uuidNameHint.set(uKey, entry.name.trim());
      }
    }
  }
  let knownPlayers = [];
  try {
    const cache = readJsonList(root, 'usercache.json');
    // Deduplicate usercache entries by UUID (preferring the most recent expiresOn timestamp)
    const byUuid = new Map();
    const noUuid = [];
    for (const x of cache) {
      if (!x || !x.name || typeof x.name !== 'string') continue;
      const cleanName = x.name.trim();
      if (!cleanName) continue;
      if (x.uuid) {
        const uKey = String(x.uuid).toLowerCase();
        const exp = x.expiresOn ? Date.parse(String(x.expiresOn)) || 0 : 0;
        const prev = byUuid.get(uKey);
        if (!prev || exp >= prev._exp) {
          byUuid.set(uKey, { name: cleanName, uuid: String(x.uuid), _exp: exp });
        }
      } else {
        noUuid.push({ name: cleanName, uuid: null });
      }
    }
    for (const entry of [...byUuid.values(), ...noUuid]) {
      knownPlayers.push({ name: entry.name, uuid: entry.uuid, hasData: !!findPlayerDataFile(root, properties, entry.uuid, entry.name) });
    }
  } catch {}
  // Fallback: if usercache is missing or incomplete, scan playerdata folders so offline players always show up
  try {
    const knownUuids = new Set(knownPlayers.filter(p => p.uuid).map(p => String(p.uuid).toLowerCase()));
    const lvl = properties['level-name'] || 'world';
    const scanDirs = [
      path.join(root, lvl, 'players', 'data'),
      path.join(root, lvl, 'playerdata'),
      path.join(root, 'world', 'players', 'data'),
      path.join(root, 'world', 'playerdata'),
      path.join(root, 'playerdata')
    ];
    for (const dir of scanDirs) {
      if (fs.existsSync(dir)) {
        for (const f of fs.readdirSync(dir)) {
          if (f.endsWith('.dat')) {
            const u = path.basename(f, '.dat');
            const uLow = u.toLowerCase();
            if (u && !knownUuids.has(uLow)) {
              knownUuids.add(uLow);
              const resolvedName = uuidNameHint.get(uLow) || u.slice(0, 8);
              knownPlayers.push({ name: resolvedName, uuid: u, hasData: true });
            }
          }
        }
      }
    }
  } catch {}
  const hasSpigotConfig = fs.existsSync(path.join(root, 'spigot.yml')) || fs.existsSync(path.join(root, 'bukkit.yml'));
  const rawLevelName = String(properties['level-name'] || 'world').trim() || 'world';
  const safeLevelRel = (!path.isAbsolute(rawLevelName) && !rawLevelName.split(/[\\/]/).includes('..')) ? rawLevelName : 'world';
  const worldLayout = require('./world-layout.js').detectWorldDimensions(root, safeLevelRel);
  const worlds = worldLayout.worlds;
  const worldDimensions = worldLayout.dimensions;
  const worldContainer = worldLayout.container || '';
  const datapackFolder = path.join(worldContainer ? path.join(worldContainer, safeLevelRel) : safeLevelRel, 'datapacks');
  const backupNames = fileNames('observerlauncher-backups').filter(x => /\.zip$/i.test(x)).sort().reverse();
  const backups = backupNames.map(name => { try { const st = fs.statSync(path.join(root, 'observerlauncher-backups', name)); return { name, size: st.size, mtime: st.mtimeMs }; } catch { return { name, size: 0, mtime: 0 }; } });
  // v15.0.0: exclude internal observerlauncher-content-backups and hidden dot-directories so
  // content update backups inside world/datapacks/ never leak into datapack counts or lists.
  const datapackEntries = [
    ...fileNames(datapackFolder).filter(x => /\.(zip|jar)(\.disabled)?$/i.test(x)),
    ...dirNames(datapackFolder).filter(x => x !== 'observerlauncher-content-backups' && !x.startsWith('.')),
  ];
  const isPumpkinFolder = isPumpkinNative;
  const plugins = fileNames('plugins').filter(x =>
    isPumpkinFolder
      ? /\.(wasm|dll|so|dylib|jar)(\.(deactivated|disabled))?$/i.test(x)
      : isHorizonNative
        ? /\.(hmod|wasm|jar)(\.(deactivated|disabled))?$/i.test(x)
        : /\.jar(\.disabled)?$/i.test(x)
  );
  const mods = fileNames('mods').filter(x =>
    isHorizonNative
      ? /\.(hmod|jar)(\.(deactivated|disabled))?$/i.test(x)
      : /\.jar(\.disabled)?$/i.test(x)
  );
  const geyser = [...plugins, ...mods].some(x => /(^|\/)geyser|floodgate/i.test(x));
  let target = { mc: null, loader: 'unknown', software: 'unknown' };
  try {
    const { detectServerTarget } = require('./server-compat.js');
    const dt = detectServerTarget(root, { jar, launchScript, nativeBinary, hasPumpkinConfig, hasHorizonConfig, hasSpigotConfig });
    let soft = dt.loader;
    const name = String(jar || launchScript || nativeBinary || '').toLowerCase();
    if (/horizon/.test(name) || (hasHorizonConfig && !jar && !launchScript)) soft = 'horizon';
    else if (/pumpkin/.test(name) || (hasPumpkinConfig && !jar && !launchScript)) soft = 'pumpkin';
    if (/purpur/.test(name)) soft = 'purpur';
    else if (/leaf/.test(name)) soft = 'leaf';
    else if (/folia/.test(name)) soft = 'folia';
    else if (/paper/.test(name)) soft = 'paper';
    else if (/spigot/.test(name) || (hasSpigotConfig && (dt.loader === 'paper' || dt.loader === 'vanilla'))) soft = 'spigot';
    else if (/velocity|bungee|waterfall/.test(name)) soft = 'velocity';
    const isNatTarget = soft === 'pumpkin' || soft === 'horizon' || !!nativeBinary;
    target = { mc: dt.mc || (soft === 'pumpkin' ? 'latest' : null), loader: dt.loader || (isNatTarget ? soft : 'unknown'), software: soft || dt.loader || 'unknown', engineType: isNatTarget ? 'native' : (dt.engineType || 'java') };
  } catch {}
  const isNative = (target.software === 'pumpkin' || target.software === 'horizon' || !!nativeBinary || ((hasPumpkinConfig || hasHorizonConfig) && !jar && !launchScript));
  const engineType = isNative ? 'native' : 'java';
  return { jar: isNative ? null : jar, launchScript: isNative ? null : launchScript, nativeBinary, hasPumpkinConfig, hasHorizonConfig, horizonPrepared, configFile, engineType, target, plugins, mods, datapacks: datapackEntries, datapackFolder, worlds, worldDimensions, worldContainer, backups, knownPlayers, whitelist, banned, ops, hasSpigotConfig, properties, geyser };
}
function detectSoftware(info) {
  const name = String(info.jar || info.launchScript || info.nativeBinary || '');
  if (/horizon/i.test(name) || (info.hasHorizonConfig && !info.jar && !info.launchScript)) return 'horizon';
  if (/pumpkin/i.test(name) || (info.hasPumpkinConfig && !info.jar && !info.launchScript)) return 'pumpkin';
  if (/velocity|bungee|waterfall/i.test(name)) return 'proxy';
  if (/paper|purpur|leaf|folia|spigot|bukkit|craftbukkit/i.test(name)) return 'paper-like';
  if (info.hasSpigotConfig) return 'paper-like';
  if (/forge|neoforge/i.test(name) || info.launchScript) return 'forge';
  if (/fabric|quilt/i.test(name)) return 'fabric';
  return 'vanilla';
}
function readEula(root) { try { return /eula\s*=\s*true/i.test(fs.readFileSync(path.join(root, 'eula.txt'), 'utf8')); } catch { return false; } }
function writeEula(root) { fs.writeFileSync(path.join(root, 'eula.txt'), '# Accepted by ObserverLauncher\neula=true\n'); }
// BUGFIX: properties:save used to rebuild server.properties from scratch using ONLY the keys the UI
// grid knows about (Object.entries(props).map(([k,v]) => `${k}=${v}`).join(...)) — any property NOT
// in that fixed list (a value added by a plugin, a custom line, comments, blank-line formatting) was
// silently dropped on every save. This edits the ORIGINAL file text in place: known keys get their
// value swapped, every other line (comments, unrecognized keys, blank lines, ordering) is left
// untouched, and only keys that don't exist in the file yet are appended at the end. Returns just the
// new text — writing it out (atomically) is the caller's job.
function buildPropertiesContent(root, props) {
  let original = ''; try { original = fs.readFileSync(path.join(root, 'server.properties'), 'utf8'); } catch {}
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const lines = original.length ? original.split(/\r?\n/) : [];
  // SECURITY: server.properties is line-based, so a key or value containing a newline would inject
  // extra config lines, and a __proto__/constructor key is a prototype-pollution vector. Drop any
  // such entry here (the one choke point shared by the IPC grid AND the MCP set_property tool).
  const safeProps = {};
  for (const [k, v] of Object.entries(props || {})) {
    const key = String(k), val = String(v == null ? '' : v);
    if (!/^[A-Za-z0-9._-]+$/.test(key)) continue;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (/[\r\n]/.test(val)) continue;
    safeProps[key] = val;
  }
  const remaining = new Map(Object.entries(safeProps));
  const outLines = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) return line;
    const i = line.indexOf('=');
    const key = i > 0 ? line.slice(0, i).trim() : '';
    if (key && remaining.has(key)) {
      const value = remaining.get(key); remaining.delete(key);
      // The value arrives DECODED (the grid showed the real character), so it has to be encoded
      // back on the way out. Otherwise a MOTD the user edited with a real "§" would be written
      // as UTF-8 and read back as two garbage characters by the server.
      return `${key}=${encodePropertiesValue(value)}`;
    }
    return line;
  });
  if (outLines.length && outLines[outLines.length - 1] === '') outLines.pop(); // avoid a growing blank tail from the trailing-newline split
  for (const [key, value] of remaining) outLines.push(`${key}=${encodePropertiesValue(value)}`);
  return outLines.join(eol) + eol;
}
// BUGFIX (item count showing as undefined): 1.21.5+ / 26.x item stacks use
// lowercase `count`; pre-1.20.5 files used `Count`. Normalize both here.
//
// 1.20.5 moved item NBT into a `components` compound; older files keep it under `tag`. Both are
// read so durability / enchantments / the anvil name show up on every server version.
// Vanilla max durability. Only OVERRIDDEN values are stored in the item itself, so a plain
// undamaged sword has no `damage` field and the bar must be derived from the id.
// Armor and tools are deliberately SEPARATE tables: one shared `diamond` key collides (528 for a
// chestplate vs 1561 for a sword) and the later literal would silently win, showing every
// diamond chestplate as a 1561-durability bar.
const ARMOR_MAX = {
  // index order: helmet, chestplate, leggings, boots
  leather: [55, 80, 75, 65], chainmail: [165, 240, 225, 195], iron: [165, 240, 225, 195],
  golden: [77, 112, 105, 91], diamond: [363, 528, 495, 429], netherite: [407, 592, 555, 481],
  copper: [121, 176, 165, 143],
};
const TOOL_MAX = {
  // every sword / pickaxe / axe / shovel / hoe / spear of a material shares one value
  wooden: 59, stone: 131, copper: 190, iron: 250, golden: 32, diamond: 1561, netherite: 2031,
};
const MISC_MAX = {
  bow: 384, crossbow: 465, trident: 250, elytra: 432, shield: 336, fishing_rod: 64, shears: 238,
  flint_and_steel: 64, mace: 500, carrot_on_a_stick: 25, warped_fungus_on_a_stick: 100,
  brush: 64, wolf_armor: 64, turtle_helmet: 275,
};
const ARMOR_ORDER = ['helmet', 'chestplate', 'leggings', 'boots'];
const TOOL_ORDER = ['sword', 'pickaxe', 'axe', 'shovel', 'hoe', 'spear'];
function maxDamageFor(id) {
  const path = String(id || '').split(':').pop();
  if (MISC_MAX[path] !== undefined) return MISC_MAX[path];
  const [mat, kind] = path.split('_');
  if (!kind) return undefined;
  if (TOOL_ORDER.includes(kind) && TOOL_MAX[mat] !== undefined) return TOOL_MAX[mat];
  if (ARMOR_ORDER.includes(kind) && ARMOR_MAX[mat]) return ARMOR_MAX[mat][ARMOR_ORDER.indexOf(kind)];
  return undefined;
}
// A text component is either a plain string or a {text, extra[], translate} tree. Some writers
// serialize the whole component as a JSON string, so parse that first. The inspector shows the
// rendered name, so walk the tree rather than dumping raw JSON at the user.
function textOf(value) {
  if (value == null) return undefined;
  if (typeof value === 'string') {
    const s = value.trim();
    if (s.startsWith('{') || s.startsWith('[')) { try { return textOf(JSON.parse(s)); } catch { /* plain text */ } }
    return s || undefined;
  }
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join('') || undefined;
  if (typeof value !== 'object') return String(value);
  let out = typeof value.text === 'string' ? value.text : (typeof value.translate === 'string' ? value.translate : '');
  if (Array.isArray(value.extra)) out += value.extra.map(textOf).filter(Boolean).join('');
  return out || undefined;
}
const LEGACY_ENCHANT_IDS = {
  0: 'protection', 1: 'fire_protection', 2: 'feather_falling', 3: 'blast_protection', 4: 'projectile_protection',
  5: 'respiration', 6: 'aqua_affinity', 7: 'thorns', 8: 'depth_strider', 9: 'frost_walker', 10: 'binding_curse',
  16: 'sharpness', 17: 'smite', 18: 'bane_of_arthropods', 19: 'knockback', 20: 'fire_aspect', 21: 'looting', 22: 'sweeping',
  32: 'efficiency', 33: 'silk_touch', 34: 'unbreaking', 35: 'fortune',
  48: 'power', 49: 'punch', 50: 'flame', 51: 'infinity',
  61: 'luck_of_the_sea', 62: 'lure', 65: 'loyalty', 66: 'impaling', 67: 'riptide', 68: 'channeling',
  70: 'mending', 71: 'vanishing_curse',
  52: 'multishot', 53: 'quick_charge', 54: 'piercing',
};
const LEGACY_ITEM_IDS = {
  1: 'stone', 2: 'grass_block', 3: 'dirt', 4: 'cobblestone', 5: 'oak_planks', 7: 'bedrock', 12: 'sand', 13: 'gravel',
  14: 'gold_ore', 15: 'iron_ore', 16: 'coal_ore', 17: 'oak_log', 18: 'oak_leaves', 19: 'sponge', 20: 'glass',
  35: 'white_wool', 41: 'gold_block', 42: 'iron_block', 46: 'tnt', 47: 'bookshelf', 48: 'mossy_cobblestone',
  49: 'obsidian', 50: 'torch', 54: 'chest', 56: 'diamond_ore', 57: 'diamond_block', 58: 'crafting_table', 61: 'furnace',
  256: 'iron_shovel', 257: 'iron_pickaxe', 258: 'iron_axe', 259: 'flint_and_steel', 260: 'apple', 261: 'bow', 262: 'arrow',
  263: 'coal', 264: 'diamond', 265: 'iron_ingot', 266: 'gold_ingot', 267: 'iron_sword', 268: 'wooden_sword', 269: 'wooden_shovel',
  270: 'wooden_pickaxe', 271: 'wooden_axe', 272: 'stone_sword', 273: 'stone_shovel', 274: 'stone_pickaxe', 275: 'stone_axe',
  276: 'diamond_sword', 277: 'diamond_shovel', 278: 'diamond_pickaxe', 279: 'diamond_axe', 280: 'stick', 281: 'bowl',
  282: 'mushroom_stew', 283: 'golden_sword', 284: 'golden_shovel', 285: 'golden_pickaxe', 286: 'golden_axe', 287: 'string',
  288: 'feather', 289: 'gunpowder', 290: 'wooden_hoe', 291: 'stone_hoe', 292: 'iron_hoe', 293: 'diamond_hoe', 294: 'golden_hoe',
  295: 'wheat_seeds', 296: 'wheat', 297: 'bread', 298: 'leather_helmet', 299: 'leather_chestplate', 300: 'leather_leggings',
  301: 'leather_boots', 302: 'chainmail_helmet', 303: 'chainmail_chestplate', 304: 'chainmail_leggings', 305: 'chainmail_boots',
  306: 'iron_helmet', 307: 'iron_chestplate', 308: 'iron_leggings', 309: 'iron_boots', 310: 'diamond_helmet', 311: 'diamond_chestplate',
  312: 'diamond_leggings', 313: 'diamond_boots', 314: 'golden_helmet', 315: 'golden_chestplate', 316: 'golden_leggings', 317: 'golden_boots',
  318: 'flint', 319: 'porkchop', 320: 'cooked_porkchop', 322: 'golden_apple', 325: 'bucket', 326: 'water_bucket', 327: 'lava_bucket',
  331: 'redstone', 332: 'snowball', 339: 'paper', 340: 'book', 341: 'slime_ball', 344: 'egg', 345: 'compass', 346: 'fishing_rod',
  347: 'clock', 348: 'glowstone_dust', 349: 'cod', 350: 'cooked_cod', 351: 'dye', 352: 'bone', 353: 'sugar', 357: 'cookie',
  364: 'cooked_beef', 365: 'chicken', 366: 'cooked_chicken', 367: 'rotten_flesh', 368: 'ender_pearl', 369: 'blaze_rod',
  370: 'ghast_tear', 371: 'gold_nugget', 372: 'nether_wart', 373: 'potion', 374: 'glass_bottle', 375: 'spider_eye',
  376: 'fermented_spider_eye', 377: 'blaze_powder', 378: 'magma_cream', 381: 'ender_eye', 382: 'glistering_melon_slice',
  384: 'experience_bottle', 385: 'fire_charge', 388: 'emerald', 391: 'carrot', 392: 'potato', 393: 'baked_potato',
  394: 'poisonous_potato', 395: 'map', 396: 'golden_carrot', 397: 'skeleton_skull', 398: 'carrot_on_a_stick', 399: 'nether_star',
  400: 'pumpkin_pie', 401: 'firework_rocket', 402: 'firework_star', 403: 'enchanted_book', 420: 'lead', 421: 'name_tag',
  442: 'shield', 443: 'elytra', 449: 'totem_of_undying', 450: 'shulker_shell', 452: 'iron_nugget', 453: 'knowledge_book',
};
function enchantmentsOf(components, tag, newKey, oldKey) {
  const out = [];
  const push = (id, lvl) => {
    if (id === undefined || id === null) return;
    let sId = String(id);
    if (typeof id === 'number' || /^\d+$/.test(sId)) {
      const mapped = LEGACY_ENCHANT_IDS[Number(id)];
      sId = mapped ? `minecraft:${mapped}` : `minecraft:enchantment_${id}`;
    } else if (!sId.includes(':')) {
      sId = `minecraft:${sId}`;
    }
    out.push({ id: sId, level: Number(lvl) || 1 });
  };
  const modern = components && components[newKey];
  if (modern && typeof modern === 'object') {
    const levels = modern.levels && typeof modern.levels === 'object' ? modern.levels : modern;
    for (const [id, lvl] of Object.entries(levels)) if (typeof lvl === 'number') push(id, lvl);
  }
  const legacyList = (tag && (tag[oldKey] || (oldKey === 'Enchantments' ? (tag.ench || tag.enchantments) : (oldKey === 'StoredEnchantments' ? tag.stored_enchantments : null)))) || [];
  for (const e of legacyList) {
    if (e && (e.id !== undefined || e.Id !== undefined)) {
      push(e.id ?? e.Id, e.lvl ?? e.level ?? e.Lvl ?? 1);
    }
  }
  return out;
}
function stackOf(item, depth = 0) {
  if (!item || typeof item !== 'object') return { id: item?.id, count: item?.count ?? item?.Count ?? 1 };
  let rawId = item.id;
  if (typeof rawId === 'number' || (typeof rawId === 'string' && /^\d+$/.test(rawId))) {
    rawId = LEGACY_ITEM_IDS[Number(rawId)] ? `minecraft:${LEGACY_ITEM_IDS[Number(rawId)]}` : `minecraft:item_${rawId}`;
  }
  const out = { id: rawId, count: item.count ?? item.Count ?? 1 };
  const components = item.components || {};
  const tag = item.tag || {};
  const max = components['minecraft:max_damage'] ?? tag.MaxDamage ?? tag.maxDamage ?? maxDamageFor(out.id);
  const damage = components['minecraft:damage'] ?? tag.Damage ?? tag.damage;
  if (typeof damage === 'number' && damage > 0 && typeof max === 'number' && max > 0) {
    out.durability = { remaining: Math.max(0, max - damage), max };
  }
  const enchants = enchantmentsOf(components, tag, 'minecraft:enchantments', 'Enchantments');
  if (enchants.length) out.enchantments = enchants;
  const stored = enchantmentsOf(components, tag, 'minecraft:stored_enchantments', 'StoredEnchantments');
  if (stored.length) out.storedEnchantments = stored;
  const custom = textOf(components['minecraft:custom_name']) ?? textOf(components['minecraft:item_name']) ?? textOf(tag.display && tag.display.Name);
  if (custom) out.customName = custom;
  const rawLore = Array.isArray(components['minecraft:lore']) ? components['minecraft:lore'] : (Array.isArray(tag.display && tag.display.Lore) ? tag.display.Lore : null);
  if (rawLore && rawLore.length) {
    const lore = rawLore.map(textOf).filter(Boolean);
    if (lore.length) out.lore = lore;
  }
  const eqAsset = components['minecraft:equippable']?.asset_id;
  if (eqAsset) out.equippableAsset = String(eqAsset);
  const itemModel = components['minecraft:item_model'];
  if (itemModel) out.itemModel = String(itemModel);
  const rawDye = components['minecraft:dyed_color'] ?? (tag.display && tag.display.color);
  const dyedColor = typeof rawDye === 'number' ? rawDye : (rawDye && typeof rawDye.rgb === 'number' ? rawDye.rgb : null);
  if (dyedColor !== null) out.dyedColor = dyedColor;
  const trimComp = components['minecraft:trim'] || tag.Trim;
  if (trimComp && typeof trimComp === 'object' && (trimComp.pattern || trimComp.material)) {
    out.trim = { pattern: String(trimComp.pattern || ''), material: String(trimComp.material || '') };
  }
  // Shulker Box / Bundle / Container nested contents (modern 1.20.5+ components & legacy BlockEntityTag/Items).
  if (depth < 3) {
    let rawContents = null;
    let isBundle = false;
    if (Array.isArray(components['minecraft:container']) && components['minecraft:container'].length) {
      rawContents = components['minecraft:container'].map((entry, idx) => {
        const inner = (entry && typeof entry.item === 'object' && entry.item) ? entry.item : entry;
        const slot = typeof entry?.slot === 'number' ? entry.slot : (typeof entry?.Slot === 'number' ? entry.Slot : idx);
        return { slot, item: inner };
      });
    } else if (Array.isArray(components['minecraft:bundle_contents']) && components['minecraft:bundle_contents'].length) {
      isBundle = true;
      rawContents = components['minecraft:bundle_contents'].map((entry, idx) => ({ slot: idx, item: entry }));
    } else if (Array.isArray(tag.BlockEntityTag && tag.BlockEntityTag.Items) && tag.BlockEntityTag.Items.length) {
      rawContents = tag.BlockEntityTag.Items.map((entry, idx) => ({
        slot: typeof entry?.Slot === 'number' ? entry.Slot : idx,
        item: entry,
      }));
    } else if (Array.isArray(tag.Items) && tag.Items.length) {
      isBundle = /bundle/i.test(String(out.id || ''));
      rawContents = tag.Items.map((entry, idx) => ({
        slot: typeof entry?.Slot === 'number' ? entry.Slot : idx,
        item: entry,
      }));
    }
    if (rawContents) {
      const contents = rawContents
        .filter(e => e.item && e.item.id && e.item.id !== 'minecraft:air')
        .map(e => ({ slot: e.slot, ...stackOf(e.item, depth + 1) }))
        .sort((a, b) => a.slot - b.slot);
      if (contents.length) {
        out.contents = contents;
        out.containerType = isBundle ? 'bundle' : 'container';
      }
    }
  }
  return out;
}
function normalizeDimension(raw, fallback = null) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (raw === 0 || raw === '0') return 'minecraft:overworld';
  if (raw === -1 || raw === '-1') return 'minecraft:the_nether';
  if (raw === 1 || raw === '1') return 'minecraft:the_end';
  return String(raw).trim() || fallback;
}
function extractBlockCoords(src) {
  if (!src || typeof src !== 'object') return null;
  let x = null, y = null, z = null;
  if (Array.isArray(src.pos) && src.pos.length >= 3) {
    [x, y, z] = src.pos.map(Number);
  } else if (src.x !== undefined && src.y !== undefined && src.z !== undefined) {
    x = Number(src.x); y = Number(src.y); z = Number(src.z);
  }
  if (![x, y, z].every(Number.isFinite)) return null;
  return { x: Math.round(x), y: Math.round(y), z: Math.round(z) };
}
function extractSpawnPoint(simple) {
  if (!simple || typeof simple !== 'object') return null;
  // MC 1.21.5+ / 26.x moved player respawn point into `respawn` compound (or `respawn.data` in 1.21.9+).
  if (simple.respawn && typeof simple.respawn === 'object') {
    const r = simple.respawn;
    const src = (r.data && typeof r.data === 'object') ? r.data : r;
    const coords = extractBlockCoords(src);
    if (coords) {
      return {
        ...coords,
        dimension: normalizeDimension(src.dimension ?? r.dimension, 'minecraft:overworld'),
        forced: Boolean(r.forced ?? src.forced),
      };
    }
  }
  // Classic MC (1.16–1.21.4): SpawnX / SpawnY / SpawnZ / SpawnDimension / SpawnForced.
  if (simple.SpawnX !== undefined && simple.SpawnY !== undefined && simple.SpawnZ !== undefined) {
    const coords = extractBlockCoords({ x: simple.SpawnX, y: simple.SpawnY, z: simple.SpawnZ });
    if (coords) {
      return {
        ...coords,
        dimension: normalizeDimension(simple.SpawnDimension, 'minecraft:overworld'),
        forced: Boolean(simple.SpawnForced),
      };
    }
  }
  return null;
}
function extractLastDeath(simple) {
  if (!simple || typeof simple !== 'object') return null;
  const ld = simple.LastDeathLocation || simple.last_death_location;
  const coords = extractBlockCoords(ld);
  if (!coords) return null;
  return {
    ...coords,
    dimension: normalizeDimension(ld.dimension, 'minecraft:overworld'),
  };
}
function classifyAdvancementCategory(id) {
  const s = String(id || '').toLowerCase();
  if (s.startsWith('minecraft:story/')) return 'story';
  if (s.startsWith('minecraft:nether/')) return 'nether';
  if (s.startsWith('minecraft:end/')) return 'end';
  if (s.startsWith('minecraft:adventure/')) return 'adventure';
  if (s.startsWith('minecraft:husbandry/')) return 'husbandry';
  return 'modded';
}
function findPlayerWorldJson(root, properties, playerFile, subdir, uuid, name) {
  if (!playerFile) return null;
  const statId = path.basename(playerFile, '.dat');
  const ids = [];
  const addId = v => {
    if (!v) return;
    const s = String(v).trim();
    if (!s) return;
    if (!ids.includes(s)) ids.push(s);
    const nodash = s.replace(/-/g, '');
    if (nodash && !ids.includes(nodash)) ids.push(nodash);
    if (nodash.length === 32) {
      const dashed = `${nodash.slice(0, 8)}-${nodash.slice(8, 12)}-${nodash.slice(12, 16)}-${nodash.slice(16, 20)}-${nodash.slice(20)}`;
      if (!ids.includes(dashed)) ids.push(dashed);
    }
  };
  addId(statId);
  addId(uuid);
  if (name) addId(offlineUUID(name));

  const dir = path.dirname(playerFile);
  const base = path.basename(dir).toLowerCase();
  const parentDir = path.dirname(dir);
  const worldDir = (base === 'data' && path.basename(parentDir).toLowerCase() === 'players')
    ? path.dirname(parentDir)
    : parentDir;

  const dirs = [];
  const addDir = d => { if (d && !dirs.includes(d)) dirs.push(d); };
  // Modern 1.21.5+/26.x layout first, then classic <world>/<subdir> layout.
  addDir(path.join(worldDir, 'players', subdir));
  addDir(path.join(worldDir, subdir));
  addDir(path.join(parentDir, subdir));
  addDir(path.join(dir, subdir));
  if (root) {
    const preferred = properties?.['level-name'] || 'world';
    let rootDirs = [];
    try { rootDirs = fs.readdirSync(root, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch {}
    const worlds = [...new Set([preferred, 'world', ...rootDirs.filter(d => !/_(nether|the_end)$/i.test(d))])];
    for (const w of worlds) {
      addDir(path.join(root, w, 'players', subdir));
      addDir(path.join(root, w, subdir));
    }
  }
  for (const d of dirs) {
    for (const id of ids) {
      const candidate = path.join(d, `${id}.json`);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}
// Minecraft custom_stat registry tables (used by PumpkinMC which stores Statistics as "<catId>:<statId>" in player .dat).
const CUSTOM_STAT_HEAD = [
  'leave_game', 'play_time', 'total_world_time', 'time_since_death', 'time_since_rest', 'sneak_time',
  'walk_one_cm', 'crouch_one_cm', 'sprint_one_cm', 'walk_on_water_one_cm', 'fall_one_cm', 'climb_one_cm',
  'fly_one_cm', 'walk_under_water_one_cm', 'minecart_one_cm', 'boat_one_cm', 'pig_one_cm',
];
const CUSTOM_STAT_TAIL = [
  'jump', 'drop', 'damage_dealt', 'damage_dealt_absorbed', 'damage_dealt_resisted', 'damage_taken',
  'damage_blocked_by_shield', 'damage_absorbed', 'damage_resisted', 'deaths', 'mob_kills', 'animals_bred',
  'player_kills', 'fish_caught', 'talked_to_villager', 'traded_with_villager', 'eat_cake_slice',
  'fill_cauldron', 'use_cauldron', 'clean_armor', 'clean_banner', 'clean_shulker_box',
  'interact_with_brewingstand', 'interact_with_beacon', 'inspect_dropper', 'inspect_hopper',
  'inspect_dispenser', 'play_noteblock', 'tune_noteblock', 'pot_flower', 'trigger_trapped_chest',
  'open_enderchest', 'enchant_item', 'play_record', 'interact_with_furnace', 'interact_with_crafting_table',
  'open_chest', 'sleep_in_bed', 'open_shulker_box', 'open_barrel', 'interact_with_blast_furnace',
  'interact_with_smoker', 'interact_with_lectern', 'interact_with_campfire', 'interact_with_cartography_table',
  'interact_with_loom', 'interact_with_stonecutter', 'bell_ring', 'raid_trigger', 'raid_win',
  'interact_with_anvil', 'interact_with_grindstone', 'target_hit', 'interact_with_smithing_table',
];
const CUSTOM_STAT_IDS_LEGACY = [...CUSTOM_STAT_HEAD, 'horse_one_cm', 'aviate_one_cm', 'swim_one_cm', 'strider_one_cm', ...CUSTOM_STAT_TAIL];
// MC 1.21.6+ / 26.x (DataVersion >= 4400) added happy_ghast_one_cm & nautilus_one_cm (+2 offset).
const CUSTOM_STAT_IDS_MODERN = [...CUSTOM_STAT_HEAD, 'happy_ghast_one_cm', 'horse_one_cm', 'aviate_one_cm', 'swim_one_cm', 'strider_one_cm', 'nautilus_one_cm', ...CUSTOM_STAT_TAIL];
const STAT_TYPE_CATS = ['mined', 'crafted', 'used', 'broken', 'picked_up', 'dropped', 'killed', 'killed_by', 'custom'];

function extractNbtStatistics(simple) {
  const raw = simple && (simple.Statistics || simple.statistics);
  if (!raw || typeof raw !== 'object') return null;
  const dv = Number(simple.DataVersion || 0);
  const customIds = dv >= 4400 ? CUSTOM_STAT_IDS_MODERN : CUSTOM_STAT_IDS_LEGACY;
  const stats = {};
  for (const [k, v] of Object.entries(raw)) {
    const num = Number(v);
    if (!Number.isFinite(num)) continue;
    const m = String(k).match(/^(\d+):(\d+)$/);
    if (!m) continue;
    const catId = Number(m[1]), statId = Number(m[2]);
    const catName = STAT_TYPE_CATS[catId];
    if (!catName) continue;
    const catKey = `minecraft:${catName}`;
    if (!stats[catKey]) stats[catKey] = {};
    if (catName === 'custom') {
      const name = customIds[statId] || `custom_stat_${statId}`;
      stats[catKey][`minecraft:${name}`] = num;
    } else {
      stats[catKey][`minecraft:id_${statId}`] = num;
    }
  }
  return Object.keys(stats).length ? { stats, DataVersion: dv || undefined } : null;
}

function readPlayerAdvancements(playerFile, uuid, opts) {
  const empty = { total: 0, done: 0, entries: [] };
  if (!playerFile) return empty;
  try {
    const advFile = findPlayerWorldJson(opts?.root, opts?.properties, playerFile, 'advancements', uuid, opts?.name);
    if (!advFile) return empty;
    const raw = JSON.parse(fs.readFileSync(advFile, 'utf8'));
    if (!raw || typeof raw !== 'object') return empty;
    const entries = [];
    for (const [id, val] of Object.entries(raw)) {
      if (id === 'DataVersion' || !val || typeof val !== 'object') continue;
      if (/(^|:)recipes\//i.test(id)) continue;
      let done = false;
      let criteriaDone = 0;
      let completedAt = null;
      if ('done' in val || (val.criteria && typeof val.criteria === 'object')) {
        // Standard Java Edition format: { criteria: { k: "YYYY-MM-DD ..." }, done: true|false }
        const criteria = (val.criteria && typeof val.criteria === 'object') ? val.criteria : {};
        const timestamps = Object.values(criteria).filter(v => typeof v === 'string' && v.length >= 10).sort();
        completedAt = timestamps.length ? timestamps[timestamps.length - 1] : null;
        done = Boolean(val.done);
        criteriaDone = Object.keys(criteria).length;
      } else {
        // PumpkinMC (Rust) format: { criterionKey: { secs_since_epoch, nanos_since_epoch } | null }
        const vals = Object.values(val);
        let maxEpochMs = 0;
        for (const cv of vals) {
          if (cv && typeof cv === 'object' && typeof cv.secs_since_epoch === 'number') {
            criteriaDone++;
            const ms = cv.secs_since_epoch * 1000;
            if (ms > maxEpochMs) maxEpochMs = ms;
          } else if (typeof cv === 'string' && cv.length >= 10) {
            criteriaDone++;
            const parsedMs = Date.parse(cv);
            if (Number.isFinite(parsedMs) && parsedMs > maxEpochMs) maxEpochMs = parsedMs;
          }
        }
        done = vals.length > 0 && criteriaDone === vals.length;
        if (maxEpochMs > 0) {
          try { completedAt = new Date(maxEpochMs).toISOString(); } catch {}
        }
      }
      entries.push({
        id,
        category: classifyAdvancementCategory(id),
        done,
        criteriaDone,
        completedAt,
      });
    }
    entries.sort((a, b) => {
      if (a.done !== b.done) return a.done ? -1 : 1;
      if (a.completedAt && b.completedAt && a.completedAt !== b.completedAt) return b.completedAt.localeCompare(a.completedAt);
      if (a.criteriaDone !== b.criteriaDone) return b.criteriaDone - a.criteriaDone;
      return a.id.localeCompare(b.id);
    });
    return {
      total: entries.length,
      done: entries.filter(e => e.done).length,
      entries,
    };
  } catch {
    return empty;
  }
}
async function readPlayerData(root, uuid, name) {
  if (!root) throw new Error('No server folder is selected.');
  const files = serverFiles(root);
  // Name can be supplied directly (lookup by name) or resolved from usercache when we have a uuid.
  const knownName = name || files?.knownPlayers?.find(p => String(p.uuid) === String(uuid))?.name;
  const file = findPlayerDataFile(root, files.properties, uuid, knownName);
  if (!file) {
    // FEATURE: online and offline (name-derived) UUIDs are both tried above via offlineUUID() —
    // this only fires when neither matched a .dat file on disk. Shows exactly what was searched
    // so a "not found" is diagnosable at a glance instead of a generic dead end.
    const onlineMode = files.properties['online-mode'];
    const search = findPlayerDataFile.lastSearch;
    throw new Error(
      `No player data file found for ${knownName || 'this player'}. Checked world folder(s) ` +
      `[${search?.worlds?.join(', ') || '?'}] under [${search?.subpaths?.join(', ') || 'playerdata'}] for UUID(s) [${search?.ids?.join(', ') || uuid}]. ` +
      `Common causes: this player has never joined this world yet (no data saved), the data is in ` +
      `a different server folder, or online-mode was switched` +
      `${onlineMode !== undefined ? ` (currently online-mode=${onlineMode})` : ''} since they last played.`
    );
  }
  const parsed = await nbt.parse(fs.readFileSync(file)); const simple = nbt.simplify(parsed.parsed);
  // FEATURE: previously only read the combined "Inventory" tag (36 main slots + armor + offhand all
  // mixed together) — there was no way to separate worn armor, the offhand slot, or the Ender Chest
  // (which lives in its own NBT tag, "EnderItems").
  //
  // BUGFIX (armor + offhand always showed empty on 1.21.5+/26.x servers): Minecraft 1.21.5 moved
  // players' worn armor and off-hand item OUT of Inventory and into a top-level `equipment`
  // compound keyed by slot name (head/chest/legs/feet/offhand). The old code only looked at the
  // legacy Inventory slots (100-103 armor, -106 offhand), which those versions no longer write, so
  // armor came back empty and offhand null. Read the modern `equipment` tag first, and keep the
  // legacy slot scan as a fallback for older servers. Item stacks also moved from `Count` to
  // lowercase `count` — stackOf() normalizes both.
  const raw = simple.Inventory || [];
  const armorNames = { 100: 'Boots', 101: 'Leggings', 102: 'Chestplate', 103: 'Helmet' };
  const mainInventory = raw.filter(x => x.Slot >= 0 && x.Slot <= 35).map(x => ({ slot: x.Slot, ...stackOf(x) }));
  let armor, offhand;
  if (simple.equipment) {
    const eq = simple.equipment;
    const equipNames = { feet: 'Boots', legs: 'Leggings', chest: 'Chestplate', head: 'Helmet' };
    armor = Object.entries(equipNames)
      .filter(([k]) => eq[k])
      .map(([k, label]) => ({ slot: label, ...stackOf(eq[k]) }))
      .sort((a, b) => Object.values(armorNames).indexOf(a.slot) - Object.values(armorNames).indexOf(b.slot));
    offhand = eq.offhand ? stackOf(eq.offhand) : null;
  } else {
    armor = raw.filter(x => x.Slot in armorNames).map(x => ({ slot: armorNames[x.Slot], ...stackOf(x) })).sort((a, b) => Object.values(armorNames).indexOf(a.slot) - Object.values(armorNames).indexOf(b.slot));
    const offhandItem = raw.find(x => x.Slot === -106 || x.Slot === 150 || x.Slot === 40);
    offhand = offhandItem ? stackOf(offhandItem) : null;
  }
  const enderChest = (simple.EnderItems || simple.ender_items || []).map(x => ({ slot: x.Slot, ...stackOf(x) }));
  // v4.0.0: active potion/status effects live in the NBT `active_effects` list (Id / Amplifier / Duration).
  const effects = (simple.active_effects || simple.ActiveEffects || []).map(e => ({
    name: e.Id ?? e.id ?? e.Name ?? 'unknown',
    amplifier: e.Amplifier ?? e.amplifier ?? 0,
    duration: e.Duration ?? e.duration ?? 0,
  }));
  // Per-player statistics live in <world>/players/stats/<uuid>.json (1.21.5+/26.x) or
  // <world>/stats/<uuid>.json (classic). PumpkinMC (Rust) embeds them inside the .dat NBT `Statistics` tag.
  let stats = {};
  const statId = path.basename(file, '.dat');
  try {
    const statsFile = findPlayerWorldJson(root, files.properties, file, 'stats', uuid, knownName);
    if (statsFile) stats = JSON.parse(fs.readFileSync(statsFile, 'utf8')) || {};
  } catch { stats = {}; }
  if (!Object.keys(stats).length) {
    const nbtStats = extractNbtStatistics(simple);
    if (nbtStats) stats = nbtStats;
  }
  const advancements = readPlayerAdvancements(file, uuid, { root, properties: files.properties, name: knownName });
  const dim = normalizeDimension(simple.Dimension, 'minecraft:overworld');
  const spawnPoint = extractSpawnPoint(simple);
  const lastDeathLocation = extractLastDeath(simple);
  const health = simple.Health ?? simple.health ?? null;
  const food = simple.foodLevel ?? simple.FoodLevel ?? simple.food_level ?? simple.food ?? null;
  const saturation = simple.foodSaturationLevel ?? simple.FoodSaturationLevel ?? simple.food_saturation_level ?? simple.saturation ?? null;
  const xpLevel = simple.XpLevel ?? simple.xpLevel ?? simple.xp_level ?? 0;
  const xpTotal = simple.XpTotal ?? simple.xpTotal ?? simple.xp_total ?? 0;
  const gameType = simple.playerGameType ?? simple.PlayerGameType ?? simple.player_game_type ?? simple.gameType ?? 0;
  return { file, parsed, type: parsed.type, data: { fileUuid: statId, health, food, saturation, xpLevel, xpTotal, gameType, dimension: dim, pos: simple.Pos || simple.pos || [], spawnPoint, lastDeathLocation, inventory: mainInventory, armor, offhand, selectedItemSlot: simple.SelectedItemSlot ?? simple.selectedItemSlot ?? 0, enderChest, effects, stats, advancements } };
}
// Normalize a player name token emitted by `/list` (strips rank prefixes like `[Admin] `,
// `<Owner> `, trailing `(AFK)` / `[AFK]`, and validates Java/Bedrock username shape).
function cleanPlayerToken(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  // Strip repeated leading bracketed tags: [Admin] [VIP] <Owner> (Helper)
  let prev;
  do {
    prev = s;
    s = s.replace(/^(?:\[[^\]]*\]|\([^)]*\)|<[^>]*>)\s*/, '').trim();
  } while (s !== prev);
  // Strip trailing status tags like (AFK), [AFK], (uuid)
  s = s.replace(/\s*(?:\[[^\]]*\]|\([^)]*\))\s*$/g, '').trim();
  // If a prefix like "Admin | Steve" or "VIP Steve" remains, take the last valid username token
  if (s.includes(' ')) {
    const parts = s.split(/\s+/).filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
      if (/^[A-Za-z0-9_.-]{1,16}$/.test(parts[i])) { s = parts[i]; break; }
    }
  }
  return /^[A-Za-z0-9_.-]{1,16}$/.test(s) ? s : null;
}

function parseServerLine(text, live, send) {
  // Strip Minecraft color codes (§a) AND ANSI escape codes (\u001b[31m etc.) that servers/plugins inject.
  const clean = String(text).replace(/§./g, '').replace(/\u001b\[[0-9;]*m/g, '');
  // Strip Log4j/Fabric/Paper/Spark prefixes: [HH:MM:SS], [Thread/INFO], (Minecraft), [⚡], ⚡, :
  const body = clean.replace(/^(?:(?:\[[^\]]*\]|\([^)]*\)|⚡|[:>])\s*)+/, '').trim();
  let changed = false;
  const list = clean.match(/There are (\d+) of a max of \d+ players online(?::\s*(.*))?/i);
  if (list) {
    const reportedCount = Number(list[1]);
    const rawNames = (list[2] || '').trim();
    if (reportedCount === 0) {
      if (!Array.isArray(live.players) || live.players.length !== 0) { live.players = []; changed = true; }
    } else if (rawNames) {
      const seen = new Set();
      const parsed = [];
      for (const tok of rawNames.split(',')) {
        const nm = cleanPlayerToken(tok);
        if (nm && !seen.has(nm.toLowerCase())) {
          seen.add(nm.toLowerCase());
          parsed.push(nm);
        }
      }
      if (parsed.length > 0) {
        live.players = parsed;
        changed = true;
      }
    }
    // NOTE: if reportedCount > 0 but rawNames is empty (e.g. plugin wrapped the names onto a
    // following line), preserve existing live.players instead of falsely marking everyone offline.
  }
  // Ignore player chat lines (`<Player> Steve joined the game` or `[Not Secure] <Player> ...`)
  const isChatLine = /^(?:\[Not Secure\]\s*)?<[^>]+>/.test(body);
  if (!isChatLine) {
    const joined = body.match(/^([A-Za-z0-9_.-]{1,16})(?:\s+\(formerly known as [^)]+\))?\s+joined the game\b/i);
    if (joined) {
      const nm = joined[1];
      if (!live.players.some(x => String(x).toLowerCase() === nm.toLowerCase())) {
        live.players.push(nm);
        changed = true;
      }
    }
    const left = body.match(/^([A-Za-z0-9_.-]{1,16})\s+left the game\b/i);
    if (left) {
      const nmLow = left[1].toLowerCase();
      const before = live.players.length;
      live.players = live.players.filter(x => String(x).toLowerCase() !== nmLow);
      if (live.players.length !== before) changed = true;
    }
  }
  // --- spark (`spark tps`) splits a HEADER and its VALUES across two lines: ---
  //   [..] TPS from last 5s, 10s, 1m, 5m, 15m:
  //   [..] 20.0, *20.0, *20.0, *20.0, *20.0
  //   [..] Tick durations (min/med/95%ile/max ms) from last 10s, 1m:
  //   [..]  3.5/5.9/29.3/146.3;  3.5/5.9/29.3/146.3
  // The single-line patterns below cannot see those, so remember the header and consume the NEXT
  // line. State is keyed per `live` (WeakMap) so multiple instances never cross-contaminate.
  const pend = _sparkPending.get(live) || {};
  const now = Date.now();
  if (pend.tps && (now - (pend.tpsAt || 0)) < 4000) {
    if (/^\*?\d+(?:\.\d+)?(?:\s*,\s*\*?\d+(?:\.\d+)?)+/.test(body)) {
      const nums = body.match(/\d+(?:\.\d+)?/g);
      if (nums && nums.length) {
        const v = Number(nums[0]);
        if (Number.isFinite(v) && v >= 0 && v <= 25 && v !== live.tps) { live.tps = v; changed = true; }
      }
      pend.tps = false; _sparkPending.set(live, pend);
      if (changed && typeof send === 'function') send('server:live', live);
      return;
    }
  } else if (pend.tps) {
    pend.tps = false;
  }
  if (pend.mspt && (now - (pend.msptAt || 0)) < 4000) {
    const m = body.match(/([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+)/);
    if (m) {
      const v = Number(m[2]);
      if (Number.isFinite(v) && v >= 0 && v < 10000 && v !== live.mspt) { live.mspt = v; changed = true; }
      pend.mspt = false; _sparkPending.set(live, pend);
      if (changed && typeof send === 'function') send('server:live', live);
      return;
    }
  } else if (pend.mspt) {
    pend.mspt = false;
  }
  // A spark header ends with a colon and has NO numbers after it; flag it with a 4s TTL so
  // blank [⚡] separators or interleaved chat/join logs never wipe the pending state.
  if (/(?:^|\s)TPS from last[^:]*:\s*$/i.test(body)) { pend.tps = true; pend.tpsAt = now; _sparkPending.set(live, pend); return; }
  if (/(?:^|\s)Tick durations[^:]*:\s*$/i.test(body)) { pend.mspt = true; pend.msptAt = now; _sparkPending.set(live, pend); return; }
  // Paper/Purpur/Leaf/Folia panel can emit:
  //   TPS from last 5s, 10s, 1m, 5m, 15m: *20.0, 20.0, 20.0, 20.0, 20.0
  //   TPS from last 1m, 5m, 15m: *20.0, 20.0, 20.0
  // Forge/NeoForge "/forge tps" emits:
  //   Dim 0 : Mean tick time: 12.345 ms. Mean TPS: 20.0
  //   Overall: Mean tick time: 12.345 ms. Mean TPS: 20.0
  //   TPS: 20.0 MSPT: 12.3   (combined line on newer Forge)
  const combined = clean.match(/TPS:\s*\*?([\d.]+).*?MSPT:\s*([\d.]+)/i);
  if (combined) {
    const t = Number(combined[1]), m = Number(combined[2]);
    if (Number.isFinite(t) && t !== live.tps) { live.tps = t; changed = true; }
    if (Number.isFinite(m) && m !== live.mspt) { live.mspt = m; changed = true; }
  }
  // Dedicated TPS patterns (skipped if combined already matched to avoid double-fire on same line)
  const tps = combined ? null : (
    clean.match(/Current TPS[^:]*:\s*\*?([\d.]+)/i) ||
    clean.match(/Server TPS[^:]*:\s*\*?([\d.]+)/i) ||
    clean.match(/Mean TPS[^:]*:\s*\*?([\d.]+)/i) ||
    clean.match(/Overall[^:]*Mean TPS[^:]*:\s*\*?([\d.]+)/i) ||
    clean.match(/TPS from last[^:]*:\s*\*?([\d.]+)/i) ||
    clean.match(/TPS[:\s]+\*?([\d.]+)/i) ||
    clean.match(/tps[=:]\s*([\d.]+)/i) ||
    clean.match(/\b(\d{1,2}\.\d{1,2})\s*TPS\b/i)
  );
  if (tps) {
    const v = Number(tps[1]);
    if (Number.isFinite(v) && v >= 0 && v <= 25 && v !== live.tps) { live.tps = v; changed = true; }
  }
  // MSPT patterns — Paper 1.20.2+ "tick query" uses "Average time per tick: Xms (Target: 50.00ms)"
  // Must capture the FIRST ms value (actual), not the Target in parentheses.
  const mspt = combined ? null : (
    clean.match(/Average time per tick:\s*([\d.]+)\s*ms/i) ||
    clean.match(/Actual MSPT[^:]*:\s*([\d.]+)\s*ms/i) ||
    clean.match(/Mean tick time:\s*([\d.]+)\s*ms/i) ||
    clean.match(/Overall[^:]*Mean tick time[^:]*:\s*([\d.]+)\s*ms/i) ||
    clean.match(/MSPT:\s*([\d.]+)\s*ms/i) ||
    clean.match(/tick times?[^:]*:\s*([\d.]+)\s*ms/i) ||
    clean.match(/MSPT[:\s]+\*?([\d.]+)/i) ||
    clean.match(/([\d.]+)\s*ms\/tick/i) ||
    clean.match(/tick:\s*([\d.]+)/i) ||
    clean.match(/Tick durations[^:]*:\s*[\d.]+\/([\d.]+)/i)
  );
  if (mspt) {
    const v = Number(mspt[1]);
    if (Number.isFinite(v) && v >= 0 && v < 10000 && v !== live.mspt) {
      live.mspt = v;
      changed = true;
      // On Fabric/Vanilla 1.20.3+ `/tick query` reports MSPT synchronously without a TPS line;
      // derive estimated TPS when TPS hasn't been reported by Spark or Paper yet.
      if (live.tps == null && v > 0) {
        live.tps = Math.min(20, +(1000 / v).toFixed(2));
      }
    }
  }
  if (changed && typeof send === 'function') send('server:live', live);
}
module.exports = { serverFiles, emptyServerFiles, detectSoftware, readEula, writeEula, buildPropertiesContent, findPlayerDataFile, readPlayerData, readPlayerAdvancements, extractSpawnPoint, extractLastDeath, normalizeDimension, parseServerLine, cleanPlayerToken, stackOf, maxDamageFor, decodePropertiesValue, encodePropertiesValue, offlineUUID };
