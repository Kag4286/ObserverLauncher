// src/main/horizon-config.js — Parser, serializer, and property synchronizer for Horizon's server.toml
// Powered by smol-toml with comment-preserving line updates, synced with horizon-rust/horizon (2026-12).
const { parseIntSafe, parseFloatSafe, parseSimpleToml, upsertTomlSections, DANGEROUS_KEYS } = require('./toml-utils.js');

function formatTomlValue(val) {
  if (val === 'true' || val === true) return 'true';
  if (val === 'false' || val === false) return 'false';
  if (/^-?(?:0|[1-9]\d*)$/.test(String(val))) return String(val);
  return JSON.stringify(String(val));
}

function formatParallelTick(val) {
  const s = String(val ?? '').trim().toLowerCase();
  if (s === 'auto') return '"auto"';
  if (s === 'true' || val === true) return 'true';
  return 'false';
}

// Verified against crates/horizon-server-launch/src/config.rs (2026-12-21).
const HORIZON_SECTION_FIELDS = [
  // [server]
  { section: 'server', tomlKey: 'motd', propKey: 'motd', format: v => JSON.stringify(String(v)) },
  { section: 'server', tomlKey: 'port', propKey: 'server-port', format: v => String(parseIntSafe(v, 25565)) },
  { section: 'server', tomlKey: 'bind', propKey: 'server-ip', format: v => JSON.stringify(String(v)) },
  { section: 'server', tomlKey: 'max_players', propKey: 'max-players', format: v => String(parseIntSafe(v, 20)) },
  { section: 'server', tomlKey: 'online_mode', propKey: 'online-mode', format: v => (v === 'false' || v === false ? 'false' : 'true') },
  { section: 'server', tomlKey: 'whitelist', propKey: 'white-list', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  { section: 'server', tomlKey: 'enforce_whitelist', propKey: 'enforce-whitelist', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  { section: 'server', tomlKey: 'view_distance', propKey: 'view-distance', format: v => String(Math.max(2, Math.min(64, parseIntSafe(v, 10)))) },
  { section: 'server', tomlKey: 'simulation_distance', propKey: 'simulation-distance', format: v => String(Math.max(2, Math.min(64, parseIntSafe(v, 10)))) },
  { section: 'server', tomlKey: 'max_view_distance', propKey: 'horizon.max-view-distance', format: v => String(Math.max(0, parseIntSafe(v, 0))) },
  { section: 'server', tomlKey: 'admin_feedback_to_ops', propKey: 'broadcast-console-to-ops', format: v => (v === 'false' || v === false ? 'false' : 'true') },
  { section: 'server', tomlKey: 'accept_older_clients', propKey: 'horizon.accept-older-clients', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  // [world]
  { section: 'world', tomlKey: 'name', propKey: 'level-name', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'seed', propKey: 'level-seed', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'game_mode', propKey: 'gamemode', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'difficulty', propKey: 'difficulty', format: v => JSON.stringify(String(v)) },
  { section: 'world', tomlKey: 'hardcore', propKey: 'hardcore', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  { section: 'world', tomlKey: 'level_type', propKey: 'level-type', format: v => JSON.stringify(String(v || 'minecraft:normal')) },
  { section: 'world', tomlKey: 'generate_structures', propKey: 'generate-structures', format: v => (v === 'false' || v === false ? 'false' : 'true') },
  // [engine]
  { section: 'engine', tomlKey: 'restart_on_crash', propKey: 'horizon.restart-on-crash', format: v => (v === 'false' || v === false ? 'false' : 'true') },
  { section: 'engine', tomlKey: 'low_memory', propKey: 'horizon.low-memory', format: v => (v === 'true' || v === true ? 'true' : 'false') },
  { section: 'engine', tomlKey: 'parallel_tick', propKey: 'horizon.parallel-tick', format: formatParallelTick },
  // [backups]
  { section: 'backups', tomlKey: 'every', propKey: 'horizon.backups-every', format: v => JSON.stringify(String(v)) },
  { section: 'backups', tomlKey: 'keep', propKey: 'horizon.backups-keep', format: v => String(Math.max(0, parseIntSafe(v, 12))) },
];

const HORIZON_DEFAULT_PROPERTIES = {
  'motd': 'A Minecraft Server (Horizon Native)',
  'server-port': '25565',
  'server-ip': '',
  'max-players': '20',
  'online-mode': 'true',
  'white-list': 'false',
  'enforce-whitelist': 'false',
  'view-distance': '10',
  'simulation-distance': '10',
  'broadcast-console-to-ops': 'true',
  'level-name': 'world',
  'level-seed': '',
  'gamemode': 'survival',
  'difficulty': 'easy',
  'hardcore': 'false',
  'level-type': 'minecraft:normal',
  'generate-structures': 'true',
  'horizon.max-view-distance': '0',
  'horizon.accept-older-clients': 'false',
  'horizon.restart-on-crash': 'true',
  'horizon.low-memory': 'false',
  'horizon.parallel-tick': 'false',
  'horizon.backups-every': '0',
  'horizon.backups-keep': '12',
};

function syncTomlToProperties(tomlText) {
  const parsed = parseSimpleToml(tomlText);
  const props = { ...HORIZON_DEFAULT_PROPERTIES };

  if (parsed.properties && typeof parsed.properties === 'object') {
    for (const [k, v] of Object.entries(parsed.properties)) {
      if (DANGEROUS_KEYS.has(k)) continue;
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
  'horizon.panel-allow-public',
]);

/**
 * Strip conflicting dotted RCON keys that break TOML parsing when mixed with `[properties]`.
 */
function cleanHorizonToml(tomlText) {
  if (typeof tomlText !== 'string') return '';
  return tomlText
    .split(/\r?\n/)
    .filter(line => !/^\s*(rcon|enable-rcon)(\.|=|\s)/.test(line))
    .join('\n');
}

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

  for (const field of HORIZON_SECTION_FIELDS) {
    if (p[field.propKey] !== undefined && !handledKeys.has(field.propKey)) {
      addPending(field.section, `${field.tomlKey} = ${field.format(p[field.propKey])}`);
      handledKeys.add(field.propKey);
    }
  }

  for (const k of Object.keys(p)) {
    if (handledKeys.has(k) || RESERVED_TOML_KEYS.has(k)) continue;
    if (!/^[A-Za-z0-9._-]+$/.test(k)) continue;
    if (/^(rcon|enable-rcon)(\.|$)/.test(k)) continue;
    addPending('properties', `${k} = ${formatTomlValue(p[k])}`);
  }

  upsertTomlSections(outLines, pendingBySection);
  return outLines.join(eol);
}

function getDefaultHorizonToml(opts = {}) {
  const p = opts.properties || {};
  const motd = p['motd'] || 'A Minecraft Server (Horizon Native)';
  const port = parseIntSafe(p['server-port'], parseIntSafe(opts.port, 25565));
  const bind = p['server-ip'] || '';

  return `# Horizon Dedicated Server Configuration (server.toml)
# Managed by ObserverLauncher — LGPL-3.0-or-later upstream (github.com/horizon-rust/horizon)

[server]
motd = ${JSON.stringify(motd)}
port = ${port}
bind = ${JSON.stringify(bind)}
max_players = ${parseIntSafe(p['max-players'], 20)}
online_mode = ${p['online-mode'] === 'false' ? 'false' : 'true'}
whitelist = ${p['white-list'] === 'true' ? 'true' : 'false'}
enforce_whitelist = ${p['enforce-whitelist'] === 'true' ? 'true' : 'false'}
view_distance = ${Math.max(2, Math.min(64, parseIntSafe(p['view-distance'], 10)))}
simulation_distance = ${Math.max(2, Math.min(64, parseIntSafe(p['simulation-distance'], 10)))}
max_view_distance = ${Math.max(0, parseIntSafe(p['horizon.max-view-distance'], 0))}
admin_feedback_to_ops = ${p['broadcast-console-to-ops'] === 'false' ? 'false' : 'true'}
accept_older_clients = ${p['horizon.accept-older-clients'] === 'true' ? 'true' : 'false'}

[world]
name = ${JSON.stringify(p['level-name'] || 'world')}
seed = ${JSON.stringify(p['level-seed'] || '')}
game_mode = ${JSON.stringify(p['gamemode'] || 'survival')}
difficulty = ${JSON.stringify(p['difficulty'] || 'easy')}
hardcore = ${p['hardcore'] === 'true' ? 'true' : 'false'}
level_type = ${JSON.stringify(p['level-type'] || 'minecraft:normal')}
generate_structures = ${p['generate-structures'] === 'false' ? 'false' : 'true'}

[properties]
# Additional vanilla or horizon-* server.properties keys

[engine]
path = ""
resources = ""
restart_on_crash = ${p['horizon.restart-on-crash'] === 'false' ? 'false' : 'true'}
low_memory = ${p['horizon.low-memory'] === 'true' ? 'true' : 'false'}
parallel_tick = ${formatParallelTick(p['horizon.parallel-tick'])}

[backups]
every = ${JSON.stringify(String(p['horizon.backups-every'] ?? '0'))}
keep = ${Math.max(0, parseIntSafe(p['horizon.backups-keep'], 12))}

[updates]
keep = 1

[panel]
bind = "127.0.0.1:8130"
`;
}

module.exports = {
  parseIntSafe,
  parseFloatSafe,
  formatTomlValue,
  formatParallelTick,
  parseSimpleToml,
  upsertTomlSections,
  cleanHorizonToml,
  syncTomlToProperties,
  syncPropertiesToToml,
  getDefaultHorizonToml,
  HORIZON_SECTION_FIELDS,
  HORIZON_DEFAULT_PROPERTIES,
};
