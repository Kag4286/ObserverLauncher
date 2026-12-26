// src/main/pumpkin-config.js — Parser, serializer, and property synchronizer for Pumpkin's pumpkin.toml
// Powered by smol-toml (TOML v1.1.0) with comment-preserving line updates.
const fs = require('fs');
const path = require('path');
const { stringify: stringifyToml } = require('smol-toml');
const { parseIntSafe, parseFloatSafe, parseSimpleToml, upsertTomlSections } = require('./toml-utils.js');

// Real properties supported by PumpkinMC 0.3.0+ (26.4 / 26.4.1, verified 2026-12-21).
const PUMPKIN_DEFAULT_PROPERTIES = {
  'motd': 'A blazingly fast Pumpkin server!',
  'max-players': '1000',
  'difficulty': 'normal',
  'gamemode': 'survival',
  'hardcore': 'false',
  'pvp': 'true',
  'force-gamemode': 'false',
  'allow-nether': 'true',
  'allow-end': 'true',
  'level-name': 'world',
  'level-seed': '',
  'spawn-protection': '16',
  'view-distance': '16',
  'simulation-distance': '16',
  'server-port': '25565',
  'server-ip': '',
  'network-compression-threshold': '256',
  'prevent-proxy-connections': 'false',
  'online-mode': 'true',
  'white-list': 'false',
  'enforce-whitelist': 'false',
  'op-permission-level': '4',
  'broadcast-console-to-ops': 'true',
  'enable-query': 'false',
  'query.port': '25565',
  'resource-pack': '',
  'resource-pack-sha1': '',
  'resource-pack-prompt': '',
  'require-resource-pack': 'false',
  // Native PumpkinMC settings (v0.3.0+: pump 1.1 default, NetherNet Bedrock, MSMP management)
  'pumpkin.tps': '20',
  'pumpkin.autosave-ticks': '6000',
  'pumpkin.chunk-format': 'pump',
  'pumpkin.encryption': 'true',
  'pumpkin.compression-enabled': 'true',
  'pumpkin.bedrock-enabled': 'false',
  'pumpkin.bedrock-port': '19132',
  'pumpkin.management-enabled': 'false',
  'pumpkin.management-port': '25585',
  'pumpkin.plugin-confirm': 'true',
  'pumpkin.update-checker': 'true',
  'pumpkin.telemetry': 'true',
};

function normalizePumpkinChunkFormat(val) {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'anvil' || s === 'mca') return 'anvil';
  if (s === 'linear') return 'linear';
  return 'pump';
}

function clampPumpkinViewDistance(val, fallback = 16) {
  // PumpkinMC 0.2.0+ panics if view_distance < 2 or > 64 (#3035).
  const n = parseIntSafe(val, fallback);
  return Math.max(2, Math.min(64, n));
}

function capitalize(s) {
  if (!s) return '';
  const str = String(s);
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

function resolvePumpkinTomlPath(serverPath) {
  if (!serverPath) return null;
  const lower = path.join(serverPath, 'pumpkin.toml');
  const upper = path.join(serverPath, 'Pumpkin.toml');
  if (fs.existsSync(lower)) return { path: lower, fileName: 'pumpkin.toml', exists: true };
  if (fs.existsSync(upper)) return { path: upper, fileName: 'Pumpkin.toml', exists: true };
  return { path: lower, fileName: 'pumpkin.toml', exists: false };
}

function getDefaultPumpkinToml(opts = {}) {
  const p = opts.properties || {};
  const port = parseIntSafe(p['server-port'], 25565);
  const host = String(p['server-ip'] || '').trim() || '0.0.0.0';
  const maxPlayers = parseIntSafe(p['max-players'], 1000);
  const onlineMode = p['online-mode'] === 'false' ? false : true;
  const encryption = onlineMode ? true : (p['pumpkin.encryption'] === 'false' ? false : true);
  const motd = p['motd'] ?? 'A blazingly fast Pumpkin server!';
  const seed = p['level-seed'] ?? '';
  const diff = capitalize(p['difficulty'] || 'Normal');
  const gm = capitalize(p['gamemode'] || 'Survival');
  const vDist = clampPumpkinViewDistance(p['view-distance'], 16);
  const simDist = Math.max(2, Math.min(64, parseIntSafe(p['simulation-distance'], 16)));
  const hc = p['hardcore'] === 'true';
  const levelName = p['level-name'] || 'world';
  const spawnProt = parseIntSafe(p['spawn-protection'], 16);
  const opLevel = parseIntSafe(p['op-permission-level'], 4);
  const tps = Math.max(1, Math.min(1000, parseFloatSafe(p['pumpkin.tps'], 20.0)));
  const autosave = parseIntSafe(p['pumpkin.autosave-ticks'], 6000);
  const chunkFmt = normalizePumpkinChunkFormat(p['pumpkin.chunk-format']);
  const compEnabled = p['pumpkin.compression-enabled'] === 'false' ? false : true;
  const compThresh = parseIntSafe(p['network-compression-threshold'], 256);
  const addrHost = (host.includes(':') && !host.startsWith('[')) ? `[${host}]` : host;

  return `# Pumpkin Minecraft Server Configuration (managed by ObserverLauncher)
default_level_name = ${JSON.stringify(String(levelName))}
seed = ${JSON.stringify(String(seed))}
default_difficulty = ${JSON.stringify(diff)}
default_gamemode = ${JSON.stringify(gm)}
force_gamemode = ${p['force-gamemode'] === 'true' ? 'true' : 'false'}
allow_nether = ${p['allow-nether'] === 'false' ? 'false' : 'true'}
allow_end = ${p['allow-end'] === 'false' ? 'false' : 'true'}
hardcore = ${hc ? 'true' : 'false'}
white_list = ${p['white-list'] === 'true' ? 'true' : 'false'}
enforce_whitelist = ${p['enforce-whitelist'] === 'true' ? 'true' : 'false'}
spawn_protection = ${spawnProt}
op_permission_level = ${opLevel}
tps = ${Number.isInteger(tps) ? `${tps}.0` : tps}

[pvp]
enabled = ${p['pvp'] === 'false' ? 'false' : 'true'}

[world]
autosave_ticks = ${autosave}

[world.chunk]
type = ${JSON.stringify(chunkFmt)}

[networking.java]
enabled = true
address = ${JSON.stringify(`${addrHost}:${port}`)}
encryption = ${encryption ? 'true' : 'false'}
online_mode = ${onlineMode ? 'true' : 'false'}
max_players = ${maxPlayers}
view_distance = ${vDist}
simulation_distance = ${simDist}
motd = ${JSON.stringify(String(motd))}

[networking.java.compression]
enabled = ${compEnabled ? 'true' : 'false'}
threshold = ${compThresh}

[networking.java.authentication]
prevent_proxy_connections = ${p['prevent-proxy-connections'] === 'true' ? 'true' : 'false'}

[commands]
broadcast_console_to_ops = ${p['broadcast-console-to-ops'] === 'false' ? 'false' : 'true'}
`;
}

function syncPumpkinTomlToProperties(tomlText) {
  const parsed = parseSimpleToml(tomlText);
  const props = Object.assign({}, PUMPKIN_DEFAULT_PROPERTIES);

  if (parsed.default_level_name !== undefined) props['level-name'] = String(parsed.default_level_name);
  if (parsed.seed !== undefined) props['level-seed'] = String(parsed.seed);
  if (parsed.default_difficulty !== undefined) props['difficulty'] = String(parsed.default_difficulty).toLowerCase();
  if (parsed.default_gamemode !== undefined) props['gamemode'] = String(parsed.default_gamemode).toLowerCase();
  if (parsed.force_gamemode !== undefined) props['force-gamemode'] = String(parsed.force_gamemode);
  if (parsed.allow_nether !== undefined) props['allow-nether'] = String(parsed.allow_nether);
  if (parsed.allow_end !== undefined) props['allow-end'] = String(parsed.allow_end);
  if (parsed.hardcore !== undefined) props['hardcore'] = String(parsed.hardcore);
  if (parsed.white_list !== undefined) props['white-list'] = String(parsed.white_list);
  if (parsed.enforce_whitelist !== undefined) props['enforce-whitelist'] = String(parsed.enforce_whitelist);
  if (parsed.spawn_protection !== undefined) props['spawn-protection'] = String(parsed.spawn_protection);
  if (parsed.op_permission_level !== undefined) props['op-permission-level'] = String(parsed.op_permission_level);
  if (parsed.tps !== undefined) props['pumpkin.tps'] = String(parsed.tps);

  const pvp = parsed.pvp || {};
  if (pvp.enabled !== undefined) props['pvp'] = String(pvp.enabled);

  const world = parsed.world || {};
  if (world.autosave_ticks !== undefined) props['pumpkin.autosave-ticks'] = String(world.autosave_ticks);

  const chunk = parsed['world.chunk'] || {};
  if (chunk.type !== undefined) props['pumpkin.chunk-format'] = normalizePumpkinChunkFormat(chunk.type);

  const net = parsed['networking.java'] || parsed;
  if (net.address !== undefined) {
    const s = String(net.address);
    const m = s.match(/:(\d+)$/);
    if (m) props['server-port'] = m[1];
    const host = s.slice(0, m ? m.index : s.length);
    props['server-ip'] = (host && host !== '0.0.0.0') ? host : '';
  }
  if (net.max_players !== undefined) props['max-players'] = String(net.max_players);
  if (net.online_mode !== undefined) props['online-mode'] = String(net.online_mode);
  if (net.encryption !== undefined) props['pumpkin.encryption'] = String(net.encryption);
  if (net.motd !== undefined) props['motd'] = String(net.motd);
  if (net.view_distance !== undefined) props['view-distance'] = String(net.view_distance);
  if (net.simulation_distance !== undefined) props['simulation-distance'] = String(net.simulation_distance);

  const comp = parsed['networking.java.compression'] || {};
  if (comp.enabled !== undefined) props['pumpkin.compression-enabled'] = String(comp.enabled);
  if (comp.threshold !== undefined) props['network-compression-threshold'] = String(comp.threshold);

  const auth = parsed['networking.java.authentication'] || {};
  if (auth.prevent_proxy_connections !== undefined) props['prevent-proxy-connections'] = String(auth.prevent_proxy_connections);

  const bedrock = parsed['networking.bedrock'] || {};
  const nethernet = parsed['networking.bedrock.nethernet'] || {};
  if (bedrock.enabled !== undefined) props['pumpkin.bedrock-enabled'] = String(bedrock.enabled);
  const bedrockAddr = nethernet.address !== undefined ? nethernet.address : bedrock.address;
  if (bedrockAddr !== undefined) {
    const m = String(bedrockAddr).match(/:(\d+)$/);
    if (m) props['pumpkin.bedrock-port'] = m[1];
  }

  // MSMP ([networking.management] — replaces legacy RCON since Pumpkin 0.2.1).
  // Never copy `secret` into plain properties so it cannot leak to the renderer.
  const mgmt = parsed['networking.management'] || {};
  if (mgmt.enabled !== undefined) props['pumpkin.management-enabled'] = String(mgmt.enabled);
  if (mgmt.address !== undefined) {
    const m = String(mgmt.address).match(/:(\d+)$/);
    if (m) props['pumpkin.management-port'] = m[1];
  }

  const plugins = parsed.plugins || {};
  if (plugins.ask_permission_confirmation !== undefined) props['pumpkin.plugin-confirm'] = String(plugins.ask_permission_confirmation);
  const updChk = parsed.update_checker || {};
  if (updChk.enabled !== undefined) props['pumpkin.update-checker'] = String(updChk.enabled);
  const telem = parsed.telemetry || {};
  if (telem.enabled !== undefined) props['pumpkin.telemetry'] = String(telem.enabled);

  const query = parsed['networking.query'] || {};
  if (query.enabled !== undefined) props['enable-query'] = String(query.enabled);
  if (query.address !== undefined) {
    const m = String(query.address).match(/:(\d+)$/);
    if (m) props['query.port'] = m[1];
  }

  const rp = parsed['resource_pack.java'] || {};
  if (rp.url !== undefined) props['resource-pack'] = String(rp.url);
  if (rp.sha1 !== undefined) props['resource-pack-sha1'] = String(rp.sha1);
  if (rp.prompt_message !== undefined) props['resource-pack-prompt'] = String(rp.prompt_message);
  if (rp.force !== undefined) props['require-resource-pack'] = String(rp.force);

  const cmd = parsed.commands || {};
  if (cmd.broadcast_console_to_ops !== undefined) props['broadcast-console-to-ops'] = String(cmd.broadcast_console_to_ops);

  return props;
}

// Compute the canonical TOML line for each (section, tomlKey) driven by `props`.
function buildPumpkinDesiredMap(props) {
  const p = props || {};
  const desired = new Map();
  const set = (sec, tomlKey, valStr) => {
    const id = `${sec || ''}::${tomlKey}`;
    desired.set(id, { sec, tomlKey, line: `${tomlKey} = ${valStr}` });
  };

  // Root keys
  if (p['level-name'] !== undefined) set(null, 'default_level_name', JSON.stringify(String(p['level-name'])));
  if (p['level-seed'] !== undefined) set(null, 'seed', JSON.stringify(String(p['level-seed'])));
  if (p['difficulty'] !== undefined) set(null, 'default_difficulty', JSON.stringify(capitalize(p['difficulty'])));
  if (p['gamemode'] !== undefined) set(null, 'default_gamemode', JSON.stringify(capitalize(p['gamemode'])));
  if (p['force-gamemode'] !== undefined) set(null, 'force_gamemode', p['force-gamemode'] === 'true' ? 'true' : 'false');
  if (p['allow-nether'] !== undefined) set(null, 'allow_nether', p['allow-nether'] === 'false' ? 'false' : 'true');
  if (p['allow-end'] !== undefined) set(null, 'allow_end', p['allow-end'] === 'false' ? 'false' : 'true');
  if (p['hardcore'] !== undefined) set(null, 'hardcore', p['hardcore'] === 'true' ? 'true' : 'false');
  if (p['white-list'] !== undefined) set(null, 'white_list', p['white-list'] === 'true' ? 'true' : 'false');
  if (p['enforce-whitelist'] !== undefined) set(null, 'enforce_whitelist', p['enforce-whitelist'] === 'true' ? 'true' : 'false');
  if (p['spawn-protection'] !== undefined) set(null, 'spawn_protection', String(parseIntSafe(p['spawn-protection'], 16)));
  if (p['op-permission-level'] !== undefined) set(null, 'op_permission_level', String(parseIntSafe(p['op-permission-level'], 4)));
  if (p['pumpkin.tps'] !== undefined) {
    const tps = Math.max(1, Math.min(1000, parseFloatSafe(p['pumpkin.tps'], 20.0)));
    set(null, 'tps', Number.isInteger(tps) ? `${tps}.0` : String(tps));
  }

  // [pvp]
  if (p['pvp'] !== undefined) set('pvp', 'enabled', p['pvp'] === 'false' ? 'false' : 'true');

  // [world] & [world.chunk]
  if (p['pumpkin.autosave-ticks'] !== undefined) set('world', 'autosave_ticks', String(parseIntSafe(p['pumpkin.autosave-ticks'], 6000)));
  if (p['pumpkin.chunk-format'] !== undefined) {
    const fmt = normalizePumpkinChunkFormat(p['pumpkin.chunk-format']);
    set('world.chunk', 'type', JSON.stringify(fmt));
  }

  // [networking.java]
  if (p['server-port'] !== undefined || p['server-ip'] !== undefined) {
    const host = String(p['server-ip'] || '').trim() || '0.0.0.0';
    const addrHost = (host.includes(':') && !host.startsWith('[')) ? `[${host}]` : host;
    const port = parseIntSafe(p['server-port'], 25565);
    set('networking.java', 'address', JSON.stringify(`${addrHost}:${port}`));
  }
  if (p['max-players'] !== undefined) set('networking.java', 'max_players', String(parseIntSafe(p['max-players'], 1000)));
  if (p['online-mode'] !== undefined) set('networking.java', 'online_mode', p['online-mode'] === 'false' ? 'false' : 'true');
  // PumpkinConfig::validate() panics on startup if online_mode=true while encryption=false.
  if (p['online-mode'] !== undefined && p['online-mode'] !== 'false') {
    set('networking.java', 'encryption', 'true');
  } else if (p['pumpkin.encryption'] !== undefined) {
    set('networking.java', 'encryption', p['pumpkin.encryption'] === 'false' ? 'false' : 'true');
  }
  if (p['motd'] !== undefined) set('networking.java', 'motd', JSON.stringify(String(p['motd'])));
  if (p['view-distance'] !== undefined) set('networking.java', 'view_distance', String(clampPumpkinViewDistance(p['view-distance'], 16)));
  if (p['simulation-distance'] !== undefined) set('networking.java', 'simulation_distance', String(Math.max(2, Math.min(64, parseIntSafe(p['simulation-distance'], 16)))));

  // [networking.java.compression]
  if (p['pumpkin.compression-enabled'] !== undefined) set('networking.java.compression', 'enabled', p['pumpkin.compression-enabled'] === 'false' ? 'false' : 'true');
  if (p['network-compression-threshold'] !== undefined) set('networking.java.compression', 'threshold', String(parseIntSafe(p['network-compression-threshold'], 256)));

  // [networking.java.authentication]
  if (p['prevent-proxy-connections'] !== undefined) set('networking.java.authentication', 'prevent_proxy_connections', p['prevent-proxy-connections'] === 'true' ? 'true' : 'false');

  // [commands]
  if (p['broadcast-console-to-ops'] !== undefined) set('commands', 'broadcast_console_to_ops', p['broadcast-console-to-ops'] === 'false' ? 'false' : 'true');

  return desired;
}

function syncPropertiesToPumpkinToml(tomlText, props) {
  if (typeof tomlText !== 'string' || !tomlText.trim()) {
    return getDefaultPumpkinToml({ properties: props });
  }

  const p = props || {};
  const desired = buildPumpkinDesiredMap(p);
  const lines = tomlText.split(/\r?\n/);
  const eol = tomlText.includes('\r\n') ? '\r\n' : '\n';
  const existingSections = new Set();
  for (const l of lines) {
    const m = l.trim().match(/^\[([A-Za-z0-9_.-]+)\]$/);
    if (m) existingSections.add(m[1]);
  }

  // Optional sections: always update if section already exists, or upsert when user activates/configures them.
  // PumpkinMC 0.2.2+ replaced Bedrock RakNet with NetherNet under [networking.bedrock.nethernet].
  const wantBedrock = existingSections.has('networking.bedrock')
    || existingSections.has('networking.bedrock.nethernet')
    || p['pumpkin.bedrock-enabled'] === 'true'
    || (p['pumpkin.bedrock-port'] !== undefined && String(p['pumpkin.bedrock-port']) !== '19132');
  if (wantBedrock) {
    if (p['pumpkin.bedrock-enabled'] !== undefined) {
      const enabledStr = p['pumpkin.bedrock-enabled'] === 'true' ? 'true' : 'false';
      desired.set('networking.bedrock::enabled', { sec: 'networking.bedrock', tomlKey: 'enabled', line: `enabled = ${enabledStr}` });
      desired.set('networking.bedrock.nethernet::enabled', { sec: 'networking.bedrock.nethernet', tomlKey: 'enabled', line: `enabled = ${enabledStr}` });
    }
    if (p['pumpkin.bedrock-port'] !== undefined) {
      desired.set('networking.bedrock.nethernet::address', { sec: 'networking.bedrock.nethernet', tomlKey: 'address', line: `address = "0.0.0.0:${parseIntSafe(p['pumpkin.bedrock-port'], 19132)}"` });
    }
  }

  const wantMgmt = existingSections.has('networking.management')
    || p['pumpkin.management-enabled'] === 'true'
    || (p['pumpkin.management-port'] !== undefined && String(p['pumpkin.management-port']) !== '25585');
  if (wantMgmt) {
    if (p['pumpkin.management-enabled'] !== undefined) {
      desired.set('networking.management::enabled', { sec: 'networking.management', tomlKey: 'enabled', line: `enabled = ${p['pumpkin.management-enabled'] === 'true' ? 'true' : 'false'}` });
    }
    if (p['pumpkin.management-port'] !== undefined) {
      desired.set('networking.management::address', { sec: 'networking.management', tomlKey: 'address', line: `address = "127.0.0.1:${parseIntSafe(p['pumpkin.management-port'], 25585)}"` });
    }
  }

  if (existingSections.has('plugins') || p['pumpkin.plugin-confirm'] === 'false') {
    if (p['pumpkin.plugin-confirm'] !== undefined) {
      desired.set('plugins::ask_permission_confirmation', { sec: 'plugins', tomlKey: 'ask_permission_confirmation', line: `ask_permission_confirmation = ${p['pumpkin.plugin-confirm'] === 'false' ? 'false' : 'true'}` });
    }
  }
  if (existingSections.has('update_checker') || p['pumpkin.update-checker'] === 'false') {
    if (p['pumpkin.update-checker'] !== undefined) {
      desired.set('update_checker::enabled', { sec: 'update_checker', tomlKey: 'enabled', line: `enabled = ${p['pumpkin.update-checker'] === 'false' ? 'false' : 'true'}` });
    }
  }
  if (existingSections.has('telemetry') || p['pumpkin.telemetry'] === 'false') {
    if (p['pumpkin.telemetry'] !== undefined) {
      desired.set('telemetry::enabled', { sec: 'telemetry', tomlKey: 'enabled', line: `enabled = ${p['pumpkin.telemetry'] === 'false' ? 'false' : 'true'}` });
    }
  }

  const wantQuery = existingSections.has('networking.query')
    || p['enable-query'] === 'true'
    || (p['query.port'] !== undefined && String(p['query.port']) !== '25565');
  if (wantQuery) {
    if (p['enable-query'] !== undefined) desired.set('networking.query::enabled', { sec: 'networking.query', tomlKey: 'enabled', line: `enabled = ${p['enable-query'] === 'true' ? 'true' : 'false'}` });
    if (p['query.port'] !== undefined || p['server-port'] !== undefined) {
      const qPort = parseIntSafe(p['query.port'], parseIntSafe(p['server-port'], 25565));
      desired.set('networking.query::address', { sec: 'networking.query', tomlKey: 'address', line: `address = "0.0.0.0:${qPort}"` });
    }
  }

  const rpUrl = String(p['resource-pack'] || '').trim();
  const wantRp = existingSections.has('resource_pack.java')
    || !!rpUrl
    || !!String(p['resource-pack-sha1'] || '').trim()
    || !!String(p['resource-pack-prompt'] || '').trim()
    || p['require-resource-pack'] === 'true';
  if (wantRp) {
    if (p['resource-pack'] !== undefined) {
      desired.set('resource_pack.java::enabled', { sec: 'resource_pack.java', tomlKey: 'enabled', line: `enabled = ${Boolean(rpUrl)}` });
      desired.set('resource_pack.java::url', { sec: 'resource_pack.java', tomlKey: 'url', line: `url = ${JSON.stringify(String(p['resource-pack']))}` });
    }
    if (p['resource-pack-sha1'] !== undefined) desired.set('resource_pack.java::sha1', { sec: 'resource_pack.java', tomlKey: 'sha1', line: `sha1 = ${JSON.stringify(String(p['resource-pack-sha1']))}` });
    if (p['resource-pack-prompt'] !== undefined) desired.set('resource_pack.java::prompt_message', { sec: 'resource_pack.java', tomlKey: 'prompt_message', line: `prompt_message = ${JSON.stringify(String(p['resource-pack-prompt']))}` });
    if (p['require-resource-pack'] !== undefined) desired.set('resource_pack.java::force', { sec: 'resource_pack.java', tomlKey: 'force', line: `force = ${p['require-resource-pack'] === 'true' ? 'true' : 'false'}` });
  }

  const outLines = [];
  let currentSection = null;
  const written = new Set();

  for (const line of lines) {
    const trimmed = line.trim();
    const secMatch = trimmed.match(/^\[([A-Za-z0-9_.-]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1];
      outLines.push(line);
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx !== -1 && !trimmed.startsWith('#')) {
      const key = line.slice(0, eqIdx).trim();
      const id = `${currentSection || ''}::${key}`;
      if (desired.has(id)) {
        outLines.push(desired.get(id).line);
        written.add(id);
        continue;
      }
    }

    outLines.push(line);
  }

  // Upsert any desired keys that did not already exist in the TOML file.
  const pendingBySection = new Map();
  for (const [id, entry] of desired.entries()) {
    if (written.has(id)) continue;
    if (!pendingBySection.has(entry.sec)) pendingBySection.set(entry.sec, []);
    pendingBySection.get(entry.sec).push(entry.line);
  }
  upsertTomlSections(outLines, pendingBySection);

  let res = outLines.join(eol);
  if (!/^\[world\.chunk\]\s*$/m.test(res)) {
    res += `${eol}${eol}[world.chunk]${eol}type = "pump"${eol}`;
  }
  return res;
}

module.exports = {
  PUMPKIN_DEFAULT_PROPERTIES,
  DEFAULT_MINECRAFT_PROPERTIES: PUMPKIN_DEFAULT_PROPERTIES,
  normalizePumpkinChunkFormat,
  clampPumpkinViewDistance,
  resolvePumpkinTomlPath,
  getDefaultPumpkinToml,
  syncPumpkinTomlToProperties,
  syncPropertiesToPumpkinToml,
  parseSimpleToml,
  parsePumpkinToml: parseSimpleToml,
};
