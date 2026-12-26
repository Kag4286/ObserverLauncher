const assert = require('assert');
const {
  getDefaultHorizonToml,
  parseSimpleToml,
  cleanHorizonToml,
  syncTomlToProperties,
  syncPropertiesToToml,
} = require('../src/main/horizon-config.js');

let pass = 0;
function ck(name, cond) {
  assert(cond, name);
  pass++;
  console.log(`PASS ${name}`);
}

// 1. Default server.toml schema (verified against horizon-rust/horizon 2026-12)
const def = getDefaultHorizonToml();
ck('default server.toml has [properties]', def.includes('[properties]'));
ck('default server.toml has [server]', def.includes('[server]'));
ck('default server.toml has [world]', def.includes('[world]'));
ck('default server.toml has [engine]', def.includes('[engine]'));
ck('default server.toml has [backups]', def.includes('[backups]'));
ck('default server.toml has [panel] loopback bind', def.includes('bind = "127.0.0.1:8130"'));

const parsed = parseSimpleToml(def);
ck('parseSimpleToml parses server.port', parsed.server.port === 25565);
ck('parseSimpleToml parses engine.parallel_tick', parsed.engine.parallel_tick === false);
ck('parseSimpleToml parses server.accept_older_clients', parsed.server.accept_older_clients === false);

// 2. Sync TOML -> properties map
const props = syncTomlToProperties(def);
ck('syncTomlToProperties extracts server-port', props['server-port'] === '25565');
ck('syncTomlToProperties extracts max-players', props['max-players'] === '20');
ck('syncTomlToProperties extracts horizon.parallel-tick', props['horizon.parallel-tick'] === 'false');
ck('syncTomlToProperties extracts horizon.accept-older-clients', props['horizon.accept-older-clients'] === 'false');

// 3. Round-trip properties -> TOML
const updated = syncPropertiesToToml(def, {
  'server-port': '25599',
  'max-players': '64',
  motd: 'Horizon Rust Server',
  'online-mode': 'false',
  'horizon.parallel-tick': 'auto',
  'horizon.accept-older-clients': 'true',
  'horizon.low-memory': 'true',
});
const reparsed = parseSimpleToml(updated);
ck('syncPropertiesToToml updates server.port', reparsed.server.port === 25599);
ck('syncPropertiesToToml updates server.max_players', reparsed.server.max_players === 64);
ck('syncPropertiesToToml updates server.motd', reparsed.server.motd === 'Horizon Rust Server');
ck('syncPropertiesToToml updates server.online_mode', reparsed.server.online_mode === false);
ck('syncPropertiesToToml updates engine.parallel_tick auto', reparsed.engine.parallel_tick === 'auto');
ck('syncPropertiesToToml updates server.accept_older_clients', reparsed.server.accept_older_clients === true);
ck('syncPropertiesToToml updates engine.low_memory', reparsed.engine.low_memory === true);

// 4. Clean conflicting RCON keys
const dirty = def + '\nenable-rcon = true\nrcon.port = 25575\nrcon.password = "secret"\n';
const cleaned = cleanHorizonToml(dirty);
ck('cleanHorizonToml removes enable-rcon and rcon.* lines', !/enable-rcon|rcon\.port|rcon\.password/.test(cleaned));
ck('cleaned TOML still parses cleanly', parseSimpleToml(cleaned).server.port === 25565);

console.log(`\n${pass} passed, 0 failed`);
