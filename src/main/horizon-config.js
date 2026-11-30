// src/main/horizon-config.js — Parser, serializer, and property synchronizer for Horizon's server.toml
// Supports native Horizon dedicated server configuration without external dependencies.

function parseIntSafe(val, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function parseFloatSafe(val, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function formatTomlValue(val) {
  if (val === 'true' || val === true) return 'true';
  if (val === 'false' || val === false) return 'false';
  if (/^-?\d+$/.test(String(val))) return String(val);
  return JSON.stringify(String(val));
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Extract a double-quoted TOML string token cleanly without swallowing trailing # comments
// that themselves contain quotes.
function extractQuotedTomlValue(rawVal) {
  let escaped = false;
  for (let i = 1; i < rawVal.length; i++) {
    const ch = rawVal[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === '"') return rawVal.slice(0, i + 1);
  }
  return rawVal;
}

/**
 * Parse a simple TOML string into a nested JavaScript object.
 * Supports [sections], [nested.sections], string values ("..."), numbers, booleans, and comments (# ...).
 * Guards against prototype pollution from untrusted TOML content.
 */
function parseSimpleToml(text) {
  if (typeof text !== 'string') return {};
  const lines = text.split(/\r?\n/);
  const result = {};
  let currentSection = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Section header: [section] or [section.sub]
    const sectionMatch = trimmed.match(/^\[([A-Za-z0-9_.-]+)\]$/);
    if (sectionMatch) {
      const sec = sectionMatch[1];
      if (DANGEROUS_KEYS.has(sec)) {
        currentSection = null;
        continue;
      }
      currentSection = sec;
      if (!Object.prototype.hasOwnProperty.call(result, currentSection)) {
        result[currentSection] = {};
      }
      continue;
    }

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      if (DANGEROUS_KEYS.has(key)) continue;

      let rawVal = trimmed.slice(eqIdx + 1).trim();
      if (rawVal.startsWith('"')) {
        rawVal = extractQuotedTomlValue(rawVal);
      } else {
        const commentIdx = rawVal.indexOf('#');
        if (commentIdx >= 0) rawVal = rawVal.slice(0, commentIdx).trim();
      }

      let parsedVal = rawVal;
      if (rawVal === 'true') parsedVal = true;
      else if (rawVal === 'false') parsedVal = false;
      else if (/^-?\d+$/.test(rawVal)) parsedVal = parseInt(rawVal, 10);
      else if (/^-?\d+\.\d+$/.test(rawVal)) parsedVal = parseFloat(rawVal);
      else if (rawVal.startsWith('"') && rawVal.endsWith('"')) {
        try { parsedVal = JSON.parse(rawVal); }
        catch { parsedVal = rawVal.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\'); }
      }

      if (currentSection) {
        if (!Object.prototype.hasOwnProperty.call(result, currentSection)) result[currentSection] = {};
        result[currentSection][key] = parsedVal;
      } else {
        result[key] = parsedVal;
      }
    }
  }

  return result;
}

/**
 * Shared TOML section upsert helper: inserts missing `key = value` lines into their target
 * section (or before the first section for root keys), creating missing `[section]` blocks at EOF.
 */
function upsertTomlSections(outLines, pendingBySection) {
  if (!pendingBySection || !pendingBySection.size) return outLines;

  // 1. Root-level keys (section === null) go right before the first [section] header.
  const rootEntries = pendingBySection.get(null);
  if (rootEntries && rootEntries.length) {
    let firstSecIdx = outLines.findIndex(l => /^\[[A-Za-z0-9_.-]+\]$/.test(l.trim()));
    if (firstSecIdx === -1) {
      outLines.push(...rootEntries);
    } else {
      let ins = firstSecIdx;
      while (ins > 0 && outLines[ins - 1].trim() === '') ins--;
      outLines.splice(ins, 0, ...rootEntries);
    }
  }

  // 2. Named sections: splice at the end of an existing section, or append a new [section] block.
  for (const [sec, entries] of pendingBySection.entries()) {
    if (sec === null || !entries || !entries.length) continue;
    const header = `[${sec}]`;
    const secIdx = outLines.findIndex(l => l.trim() === header);
    if (secIdx >= 0) {
      let endIdx = secIdx + 1;
      while (endIdx < outLines.length && !/^\[[A-Za-z0-9_.-]+\]$/.test(outLines[endIdx].trim())) {
        endIdx++;
      }
      while (endIdx > secIdx + 1 && outLines[endIdx - 1].trim() === '') endIdx--;
      outLines.splice(endIdx, 0, ...entries);
    } else {
      if (outLines.length && outLines[outLines.length - 1].trim() !== '') outLines.push('');
      outLines.push(header, ...entries);
    }
  }
  return outLines;
}

const HORIZON_SECTION_FIELDS = [
  // [server]
  { section: 'server', tomlKey: 'motd', propKey: 'motd', format: v => JSON.stringify(String(v)) },
  { section: 'server', tomlKey: 'port', propKey: 'server-port', format: v => String(parseIntSafe(v, 25565)) },
  { section: 'server', tomlKey: 'bind', propKey: 'server-ip', format: v => JSON.stringify(String(v)) },
  { section: 'server', tomlKey: 'max_players', propKey: 'max-players', format: v => String(parseIntSafe(v, 20)) },
  { section: 'server', tomlKey: 'online_mode', propKey: 'online-mode', format: v => (v === 'false' || v === false ? 'false' : 'true') },
  { section: 'server', tomlKey: 'whitelist', propKey: 'white-list', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  { section: 'server', tomlKey: 'enforce_whitelist', propKey: 'enforce-whitelist', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  { section: 'server', tomlKey: 'view_distance', propKey: 'view-distance', format: v => String(parseIntSafe(v, 10)) },
  { section: 'server', tomlKey: 'simulation_distance', propKey: 'simulation-distance', format: v => String(parseIntSafe(v, 10)) },
  // [world]
  { section: 'world', tomlKey: 'name', propKey: 'level-name', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'seed', propKey: 'level-seed', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'game_mode', propKey: 'gamemode', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'difficulty', propKey: 'difficulty', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'hardcore', propKey: 'hardcore', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  // Horizon native engine/backup/panel settings
  { section: 'engine', tomlKey: 'restart_on_crash', propKey: 'horizon.restart-on-crash', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  { section: 'backups', tomlKey: 'every', propKey: 'horizon.backups-every', format: v => JSON.stringify(String(v)) },
  { section: 'backups', tomlKey: 'keep', propKey: 'horizon.backups-keep', format: v => String(parseIntSafe(v, 5)) },
  { section: 'panel', tomlKey: 'allow_public', propKey: 'horizon.panel-allow-public', format: v => (v === 'true' || v === true ? 'true' : 'false') },
];

/**
 * Convert server.toml contents into a flat properties map compatible with the Properties UI.
 */
function syncTomlToProperties(tomlText) {
  const parsed = parseSimpleToml(tomlText);
  const props = {};

  if (parsed.properties && typeof parsed.properties === 'object') {
    for (const [k, v] of Object.entries(parsed.properties)) {
      props[k] = String(v);
    }
  }

  for (const field of HORIZON_SECTION_FIELDS) {
    const secObj = parsed[field.section];
    if (secObj && typeof secObj === 'object' && secObj[field.tomlKey] !== undefined) {
      props[field.propKey] = String(secObj[field.tomlKey]);
    }
  }

  return props;
}

const RESERVED_TOML_KEYS = new Set([
  ...HORIZON_SECTION_FIELDS.map(f => f.propKey),
  'enable-rcon', 'rcon', 'rcon.port', 'rcon.password', 'rcon.ip',
]);

/**
 * Sanitizes server.toml content to strip any broken or conflicting RCON entries.
 * Horizon is pure Rust native and uses its own IPC control socket (engine.json).
 * In TOML, defining an `rcon` string and a dotted `rcon.port` key causes a fatal parse error.
 */
function cleanHorizonToml(tomlText) {
  if (typeof tomlText !== 'string') return '';
  return tomlText
    .split(/\r?\n/)
    .filter(line => !/^\s*(rcon|enable-rcon)(\.|=|\s)/.test(line))
    .join('\n');
}

/**
 * Update an existing server.toml string with values from a properties object while preserving
 * comments and layout, and upserting any missing mapped or custom keys into their proper sections.
 */
function syncPropertiesToToml(tomlText, props) {
  if (typeof tomlText !== 'string' || !tomlText.trim()) {
    return getDefaultHorizonToml({ properties: props });
  }

  const p = props || {};
  const cleaned = cleanHorizonToml(tomlText);
  const lines = cleaned.split(/\r?\n/);
  const eol = tomlText.includes('\r\n') ? '\r\n' : '\n';
  const outLines = [];
  let currentSection = null;
  const handledKeys = new Set();

  const lookupField = (sec, key) => HORIZON_SECTION_FIELDS.find(f => f.section === sec && f.tomlKey === key);

  for (const line of lines) {
    const trimmed = line.trim();
    const sectionMatch = trimmed.match(/^\[([A-Za-z0-9_.-]+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1];
      outLines.push(line);
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx > 0 && !trimmed.startsWith('#')) {
      const key = line.slice(0, eqIdx).trim();
      const mapped = currentSection ? lookupField(currentSection, key) : null;
      if (mapped && p[mapped.propKey] !== undefined) {
        outLines.push(`${key} = ${mapped.format(p[mapped.propKey])}`);
        handledKeys.add(mapped.propKey);
        continue;
      }
      if (currentSection === 'properties' && p[key] !== undefined && !/^(rcon|enable-rcon)(\.|$)/.test(key)) {
        outLines.push(`${key} = ${formatTomlValue(p[key])}`);
        handledKeys.add(key);
        continue;
      }
    }

    outLines.push(line);
  }

  const pendingBySection = new Map();
  const addPending = (sec, entry) => {
    if (!pendingBySection.has(sec)) pendingBySection.set(sec, []);
    pendingBySection.get(sec).push(entry);
  };

  // Upsert any mapped section key that was supplied in `props` but did not yet exist in server.toml.
  for (const field of HORIZON_SECTION_FIELDS) {
    if (p[field.propKey] !== undefined && !handledKeys.has(field.propKey)) {
      addPending(field.section, `${field.tomlKey} = ${field.format(p[field.propKey])}`);
      handledKeys.add(field.propKey);
    }
  }

  // Upsert remaining custom/non-reserved properties into [properties].
  for (const k of Object.keys(p)) {
    if (handledKeys.has(k) || RESERVED_TOML_KEYS.has(k)) continue;
    if (!/^[A-Za-z0-9._-]+$/.test(k)) continue;
    if (/^(rcon|enable-rcon)(\.|$)/.test(k)) continue;
    addPending('properties', `${k} = ${formatTomlValue(p[k])}`);
  }

  upsertTomlSections(outLines, pendingBySection);
  return outLines.join(eol);
}

/**
 * Return default server.toml text for fresh Horizon instances.
 */
function getDefaultHorizonToml(opts = {}) {
  const p = opts.properties || {};
  const motd = p['motd'] || 'A Minecraft Server (Horizon Native)';
  const port = parseIntSafe(p['server-port'], parseIntSafe(opts.port, 25565));
  const bind = p['server-ip'] || '';

  return `# Horizon Dedicated Server Configuration (server.toml)
# Native Minecraft 26.3 server written in Rust

[server]
motd = ${JSON.stringify(motd)}
port = ${port}
bind = ${JSON.stringify(bind)}
max_players = ${parseIntSafe(p['max-players'], 20)}
online_mode = ${p['online-mode'] === 'false' ? 'false' : 'true'}
whitelist = ${p['white-list'] === 'true' ? 'true' : 'false'}
enforce_whitelist = ${p['enforce-whitelist'] === 'true' ? 'true' : 'false'}
view_distance = ${parseIntSafe(p['view-distance'], 10)}
simulation_distance = ${parseIntSafe(p['simulation-distance'], 10)}

[world]
name = ${JSON.stringify(p['level-name'] || 'world')}
seed = ${JSON.stringify(p['level-seed'] || '')}
game_mode = ${JSON.stringify(p['gamemode'] || 'survival')}
difficulty = ${JSON.stringify(p['difficulty'] || 'easy')}
hardcore = ${p['hardcore'] === 'true' ? 'true' : 'false'}

[properties]
# Additional Minecraft server.properties supported by Horizon

[engine]
path = ""
resources = ""
restart_on_crash = ${p['horizon.restart-on-crash'] === 'true' ? 'true' : 'false'}

[backups]
every = ${JSON.stringify(String(p['horizon.backups-every'] ?? '0'))}
keep = ${parseIntSafe(p['horizon.backups-keep'], 5)}

[updates]
keep = 1

[panel]
bind = "127.0.0.1:8130"
allow_public = ${p['horizon.panel-allow-public'] === 'true' ? 'true' : 'false'}
`;
}

module.exports = {
  parseIntSafe,
  parseFloatSafe,
  formatTomlValue,
  parseSimpleToml,
  upsertTomlSections,
  cleanHorizonToml,
  syncTomlToProperties,
  syncPropertiesToToml,
  getDefaultHorizonToml,
  HORIZON_SECTION_FIELDS,
};
