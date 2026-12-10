// config-schemas.js — Curated Visual/Raw schemas for major server YAML configs (v13.0.0 Pillar 3)
// Verified against official Paper 1.21+, Purpur 1.21+, Spigot, Bukkit, and Geyser documentation.
// Visual edits apply through yaml-config.js (YAML.parseDocument) so user comments survive intact.
const { getYamlValue, setYamlValue, validateYaml } = require('./yaml-config.js');

const SCHEMAS = [
  {
    id: 'paper-world-defaults',
    title: 'Paper World Defaults',
    match: (rel) => /(^|\/)paper-world-defaults\.yml$/i.test(rel),
    fields: [
      { path: 'anticheat.anti-xray.enabled', label: 'Anti-Xray Enabled', type: 'boolean', group: 'Anti-Cheat', hint: 'Obfuscates hidden ores from X-Ray clients.' },
      { path: 'anticheat.anti-xray.engine-mode', label: 'Anti-Xray Engine Mode', type: 'select', options: [1, 2, 3], group: 'Anti-Cheat', hint: '1 = replace hidden ores with stone; 2 = add fake ores.' },
      { path: 'chunks.auto-save-interval', label: 'Chunk Auto-Save Interval', type: 'string', group: 'Chunks', hint: 'Ticks between chunk saves (default uses bukkit.yml).' },
      { path: 'chunks.delay-chunk-unloads-by', label: 'Delay Chunk Unloads By', type: 'string', group: 'Chunks', hint: 'Duration to keep chunks loaded after players leave (e.g. 10s).' },
      { path: 'chunks.prevent-moving-into-unloaded-chunks', label: 'Prevent Moving Into Unloaded Chunks', type: 'boolean', group: 'Chunks', hint: 'Stops players from entering chunks not yet loaded.' },
      { path: 'chunks.max-auto-save-chunks-per-tick', label: 'Max Auto-Save Chunks / Tick', type: 'number', group: 'Chunks', hint: 'Lower values (e.g. 8-12) smooth out save lag spikes.' },
      { path: 'entities.spawning.per-player-mob-spawns', label: 'Per-Player Mob Spawns', type: 'boolean', group: 'Entities', hint: 'Distributes mob caps fairly per player.' },
      { path: 'entities.spawning.alt-item-despawn-rate.enabled', label: 'Alt Item Despawn Rate', type: 'boolean', group: 'Entities', hint: 'Despawns junk items like cobblestone faster.' },
      { path: 'entities.behavior.pillager-patrols.disable', label: 'Disable Pillager Patrols', type: 'boolean', group: 'Entities', hint: 'Stops Pillager patrol groups from spawning.' },
      { path: 'entities.behavior.zombie-villager-infection-chance', label: 'Zombie Villager Infection Chance', type: 'string', group: 'Entities', hint: 'default (difficulty-based), or 0.0 to 100.0.' },
      { path: 'entities.behavior.disable-creeper-lingering-effect', label: 'Disable Creeper Lingering Cloud', type: 'boolean', group: 'Entities', hint: 'Prevents potion clouds when buffed creepers explode.' },
      { path: 'hopper.disable-move-event', label: 'Hopper Disable Move Event', type: 'boolean', group: 'Performance', hint: 'Huge TPS gain if no plugins listen to InventoryMoveItemEvent.' },
      { path: 'hopper.cooldown-when-full', label: 'Hopper Cooldown When Full', type: 'boolean', group: 'Performance', hint: 'Reduces tick work on full hoppers.' },
      { path: 'misc.redstone-implementation', label: 'Redstone Engine', type: 'select', options: ['VANILLA', 'EIGENCRAFT', 'ALTERNATE_CURRENT'], group: 'Performance', hint: 'ALTERNATE_CURRENT drastically reduces redstone lag.' },
      { path: 'environment.optimize-explosions', label: 'Optimize Explosions', type: 'boolean', group: 'Performance', hint: 'Uses faster Paper explosion raycasting.' },
      { path: 'environment.treasure-maps.enabled', label: 'Treasure Maps Enabled', type: 'boolean', group: 'World', hint: 'Disable if explorer maps cause chunk-search freezes.' },
    ],
  },
  {
    id: 'purpur',
    title: 'Purpur Configuration',
    match: (rel) => /(^|\/)purpur\.yml$/i.test(rel),
    fields: [
      { path: 'settings.use-alternate-keepalive', label: 'Use Alternate Keepalive', type: 'boolean', group: 'Network', hint: 'Prevents players with flaky connections from timing out.' },
      { path: 'settings.lagging-threshold', label: 'Lagging TPS Threshold', type: 'number', group: 'Performance', hint: 'TPS below this value marks the server as lagging (default 19.0).' },
      { path: 'world-settings.default.gameplay-mechanics.silk-touch.enabled', label: 'Silk Touch Spawners', type: 'boolean', group: 'Gameplay', hint: 'Allows mining mob spawners with Silk Touch.' },
      { path: 'world-settings.default.gameplay-mechanics.player.teleport-if-outside-border', label: 'Teleport If Outside Border', type: 'boolean', group: 'Gameplay', hint: 'Teleports players back to spawn if outside world border.' },
      { path: 'world-settings.default.gameplay-mechanics.player.idle-timeout.kick-if-idle', label: 'Kick Idle Players', type: 'boolean', group: 'Gameplay', hint: 'Controls AFK player kick behavior.' },
      { path: 'world-settings.default.gameplay-mechanics.use-better-mending', label: 'Better Mending', type: 'boolean', group: 'Gameplay', hint: 'Mending repairs the most damaged equipped item first.' },
      { path: 'world-settings.default.mobs.villager.lobotomize.enabled', label: 'Lobotomize Trapped Villagers', type: 'boolean', group: 'Performance', hint: 'Disables pathfinding AI for boxed-in trading villagers.' },
      { path: 'world-settings.default.mobs.villager.follow-emerald-block', label: 'Villagers Follow Emerald Block', type: 'boolean', group: 'Mobs', hint: 'Makes moving villagers much easier.' },
      { path: 'world-settings.default.mobs.creeper.allow-griefing', label: 'Creeper Griefing', type: 'boolean', group: 'Mobs', hint: 'False stops creepers from destroying blocks.' },
      { path: 'world-settings.default.mobs.enderman.allow-griefing', label: 'Enderman Griefing', type: 'boolean', group: 'Mobs', hint: 'False stops endermen from picking up blocks.' },
      { path: 'world-settings.default.blocks.anvil.allow-colors', label: 'Anvil Color Codes', type: 'boolean', group: 'Blocks', hint: 'Allows color formatting when renaming items on anvils.' },
      { path: 'world-settings.default.blocks.sign.allow-colors', label: 'Sign Color Codes', type: 'boolean', group: 'Blocks', hint: 'Allows color codes on signs.' },
    ],
  },
  {
    id: 'spigot',
    title: 'Spigot Configuration',
    match: (rel) => /(^|\/)spigot\.yml$/i.test(rel),
    fields: [
      { path: 'settings.bungeecord', label: 'BungeeCord Mode', type: 'boolean', group: 'Network', hint: 'Enable only behind a BungeeCord/Waterfall proxy.' },
      { path: 'settings.timeout-time', label: 'Watchdog Timeout (sec)', type: 'number', group: 'Stability', hint: 'Seconds before Spigot watchdog dumps threads on hang (default 60).' },
      { path: 'settings.restart-on-crash', label: 'Restart On Crash', type: 'boolean', group: 'Stability', hint: 'Usually false when ObserverLauncher manages restarts.' },
      { path: 'world-settings.default.view-distance', label: 'World View Distance', type: 'string', group: 'Chunks', hint: 'default inherits server.properties.' },
      { path: 'world-settings.default.simulation-distance', label: 'World Simulation Distance', type: 'string', group: 'Chunks', hint: 'default inherits server.properties.' },
      { path: 'world-settings.default.mob-spawn-range', label: 'Mob Spawn Range (chunks)', type: 'number', group: 'Entities', hint: 'Recommended 6-8 for SMP servers.' },
      { path: 'world-settings.default.entity-activation-range.animals', label: 'Activation Range: Animals', type: 'number', group: 'Performance', hint: 'Blocks away before animals slow down AI (default 32).' },
      { path: 'world-settings.default.entity-activation-range.monsters', label: 'Activation Range: Monsters', type: 'number', group: 'Performance', hint: 'Blocks away before monsters slow down AI (default 32).' },
      { path: 'world-settings.default.entity-activation-range.villagers', label: 'Activation Range: Villagers', type: 'number', group: 'Performance', hint: 'Blocks away before villagers slow down AI (default 32).' },
      { path: 'world-settings.default.merge-radius.item', label: 'Item Merge Radius', type: 'number', group: 'Performance', hint: 'Higher values (e.g. 3.5-4.0) reduce dropped item entity lag.' },
      { path: 'world-settings.default.merge-radius.exp', label: 'XP Orb Merge Radius', type: 'number', group: 'Performance', hint: 'Higher values (e.g. 4.0-6.0) merge XP orbs cleanly.' },
      { path: 'world-settings.default.ticks-per.hopper-transfer', label: 'Hopper Transfer Ticks', type: 'number', group: 'Performance', hint: 'Default 8 ticks per item.' },
      { path: 'world-settings.default.nerf-spawner-mobs', label: 'Nerf Spawner Mobs', type: 'boolean', group: 'Performance', hint: 'Removes AI from spawner-farmed mobs.' },
    ],
  },
  {
    id: 'bukkit',
    title: 'Bukkit Configuration',
    match: (rel) => /(^|\/)bukkit\.yml$/i.test(rel),
    fields: [
      { path: 'settings.allow-end', label: 'Allow The End', type: 'boolean', group: 'World', hint: 'Enables or disables The End dimension.' },
      { path: 'settings.connection-throttle', label: 'Connection Throttle (ms)', type: 'number', group: 'Network', hint: 'Set -1 behind a proxy; default 4000ms.' },
      { path: 'spawn-limits.monsters', label: 'Spawn Limit: Monsters', type: 'number', group: 'Mob Caps', hint: 'Default 70; lower to 40-50 to reduce mob lag.' },
      { path: 'spawn-limits.animals', label: 'Spawn Limit: Animals', type: 'number', group: 'Mob Caps', hint: 'Default 10.' },
      { path: 'spawn-limits.water-animals', label: 'Spawn Limit: Water Animals', type: 'number', group: 'Mob Caps', hint: 'Default 5.' },
      { path: 'spawn-limits.water-ambient', label: 'Spawn Limit: Water Ambient', type: 'number', group: 'Mob Caps', hint: 'Default 20.' },
      { path: 'spawn-limits.ambient', label: 'Spawn Limit: Ambient (Bats)', type: 'number', group: 'Mob Caps', hint: 'Default 15; lowering to 1-5 saves ticks.' },
      { path: 'ticks-per.animal-spawns', label: 'Ticks Per Animal Spawn', type: 'number', group: 'Tick Rates', hint: 'Default 400.' },
      { path: 'ticks-per.monster-spawns', label: 'Ticks Per Monster Spawn', type: 'number', group: 'Tick Rates', hint: 'Default 1; 2-5 reduces spawn checks.' },
      { path: 'ticks-per.autosave', label: 'Autosave Interval (ticks)', type: 'number', group: 'Tick Rates', hint: 'Default 6000 (5 minutes).' },
    ],
  },
  {
    id: 'geyser',
    title: 'Geyser Crossplay Config',
    match: (rel) => /(^|\/)geyser[^/]*\/config\.yml$/i.test(rel),
    fields: [
      { path: 'bedrock.address', label: 'Bedrock Bind Address', type: 'string', group: 'Bedrock', hint: 'Usually 0.0.0.0 to accept LAN/tunnel traffic.' },
      { path: 'bedrock.port', label: 'Bedrock UDP Port', type: 'number', group: 'Bedrock', hint: 'Default 19132.' },
      { path: 'bedrock.clone-remote-port', label: 'Clone Remote Port', type: 'boolean', group: 'Bedrock', hint: 'Keep false if using standard 19132 UDP.' },
      { path: 'bedrock.motd1', label: 'Bedrock MOTD Line 1', type: 'string', group: 'Bedrock', hint: 'First line shown in Bedrock server list.' },
      { path: 'bedrock.motd2', label: 'Bedrock MOTD Line 2', type: 'string', group: 'Bedrock', hint: 'Second line shown in Bedrock server list.' },
      { path: 'remote.address', label: 'Java Server Address', type: 'string', group: 'Java Target', hint: 'auto or 127.0.0.1 for local server.' },
      { path: 'remote.port', label: 'Java Server Port', type: 'number', group: 'Java Target', hint: 'Usually 25565.' },
      { path: 'remote.auth-type', label: 'Authentication Type', type: 'select', options: ['online', 'offline', 'floodgate'], group: 'Java Target', hint: 'Use floodgate when Floodgate plugin/mod is installed.' },
      { path: 'bedrock.use-haproxy-protocol', label: 'Use HAProxy Protocol', type: 'boolean', group: 'Advanced', hint: 'Keep false unless behind HAProxy.' },
      { path: 'max-players', label: 'Max Bedrock Players', type: 'number', group: 'General', hint: 'Maximum concurrent Bedrock clients.' },
      { path: 'show-cooldown', label: 'Show Attack Cooldown', type: 'select', options: ['title', 'actionbar', 'false'], group: 'General', hint: 'Displays Java 1.9+ attack recharge indicator to Bedrock.' },
    ],
  },
];

function findConfigSchema(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/');
  return SCHEMAS.find(s => s.match(norm)) || null;
}

/**
 * Return schema definition + current values parsed from YAML content.
 */
const MAX_SCHEMA_YAML_BYTES = 2 * 1024 * 1024;

function readVisualConfig(relPath, yamlContent) {
  const schema = findConfigSchema(relPath);
  if (!schema) return { ok: false, supported: false };
  if (Buffer.byteLength(String(yamlContent ?? ''), 'utf8') > MAX_SCHEMA_YAML_BYTES) {
    return { ok: false, supported: true, schemaId: schema.id, title: schema.title, errors: [{ message: 'Config exceeds 2 MB limit.' }] };
  }
  const val = validateYaml(yamlContent);
  if (!val.ok) {
    return { ok: false, supported: true, schemaId: schema.id, title: schema.title, errors: val.errors };
  }
  const fields = schema.fields.map(f => ({
    ...f,
    value: getYamlValue(yamlContent, f.path),
  }));
  return { ok: true, supported: true, schemaId: schema.id, title: schema.title, fields };
}

/**
 * Apply visual form updates ({ [dotPath]: newValue }) to YAML text while preserving all comments.
 */
function applyVisualConfig(relPath, yamlContent, updates = {}) {
  const schema = findConfigSchema(relPath);
  if (!schema) return { ok: false, error: 'No visual schema available for this file.' };
  const fieldByPath = new Map(schema.fields.map(f => [f.path, f]));
  let text = String(yamlContent ?? '');
  if (Buffer.byteLength(text, 'utf8') > MAX_SCHEMA_YAML_BYTES) {
    return { ok: false, error: 'Config exceeds 2 MB limit.' };
  }

  for (const [dotPath, rawVal] of Object.entries(updates || {})) {
    const def = fieldByPath.get(dotPath);
    if (!def) continue;
    let typed = rawVal;
    if (def.type === 'boolean') typed = Boolean(rawVal);
    else if (def.type === 'number') {
      const n = Number(rawVal);
      if (!Number.isFinite(n)) continue;
      typed = n;
    } else if (def.type === 'select' && def.options && def.options.every(o => typeof o === 'number')) {
      const n = Number(rawVal);
      if (Number.isFinite(n)) typed = n;
    } else {
      typed = String(rawVal ?? '');
    }
    const r = setYamlValue(text, dotPath, typed);
    if (!r.ok) return r;
    text = r.content;
  }
  return { ok: true, content: text };
}

module.exports = { SCHEMAS, findConfigSchema, readVisualConfig, applyVisualConfig };
