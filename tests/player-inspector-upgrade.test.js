// Unit & integration tests for Player Inspector deep inspection, bugfixes, and admin tools.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const nbt = require('prismarine-nbt');
const assert = require('assert');

const { readPlayerData, stackOf, extractSpawnPoint, extractLastDeath, offlineUUID } = require('../src/main/server-files.js');
const { readPlayer, whitelistToggle, banToggle, opToggle, savePlayer, listPlayerBackups, restorePlayerBackup } = require('../src/main/players.js');

let pass = 0, fail = 0;
const ck = (name, cond) => {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name); }
};

function writeDat(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = nbt.writeUncompressed({ type: 'compound', name: '', value }, 'big');
  fs.writeFileSync(file, zlib.gzipSync(raw));
}

async function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-player-upgrade-'));
  const UUID = '12345678-1234-4123-8123-123456789abc';
  const OTHER_UUID = 'abcdefab-cdef-4abc-8def-abcdefabcdef';

  try {
    // 1. Bug #1: Adopted server / RCON command routing (stdin === null)
    const rconCmds = [];
    const adoptedCtx = {
      currentServerPath: tmp,
      serverProcess: { pid: 9999, adopted: true, stdin: null },
      rcon: { connected: true, exec: async cmd => { rconCmds.push(cmd); return ''; } },
      appendLog: () => {},
    };
    const rOp = await opToggle(adoptedCtx, { uuid: UUID, name: 'AlexTester', op: true });
    const rWl = await whitelistToggle(adoptedCtx, { uuid: UUID, name: 'AlexTester', add: true });
    const rBan = await banToggle(adoptedCtx, { uuid: UUID, name: 'GrieferOne', ban: true, reason: 'Destroying spawn' });
    ck('adopted/RCON: opToggle routes via RCON when stdin is null', rOp.ok && rconCmds.includes('op AlexTester'));
    ck('adopted/RCON: whitelistToggle routes via RCON when stdin is null', rWl.ok && rconCmds.includes('whitelist add AlexTester'));
    ck('adopted/RCON: banToggle includes custom reason via RCON', rBan.ok && rconCmds.includes('ban GrieferOne Destroying spawn'));

    // Offline ban with custom reason persists reason to banned-players.json
    const offlineCtx = { currentServerPath: tmp, serverProcess: null, appendLog: () => {} };
    const rOffBan = await banToggle(offlineCtx, { uuid: UUID, name: 'OfflineGriefer', ban: true, reason: 'X-raying' });
    const bannedJson = JSON.parse(fs.readFileSync(path.join(tmp, 'banned-players.json'), 'utf8'));
    ck('offline ban stores custom reason in banned-players.json', rOffBan.ok && bannedJson.some(b => b.name === 'OfflineGriefer' && b.reason === 'X-raying'));

    // 2. Shulker Box, Bundle, nested Bundle-in-Shulker, and Lore parsing in stackOf()
    const modernShulker = stackOf({
      id: 'minecraft:purple_shulker_box',
      count: 1,
      components: {
        'minecraft:custom_name': '{"text":"Raid Kit"}',
        'minecraft:lore': ['{"text":"Line 1"}', 'Plain Line 2'],
        'minecraft:container': [
          { slot: 2, item: { id: 'minecraft:diamond', count: 64 } },
          {
            slot: 0,
            item: {
              id: 'minecraft:bundle',
              count: 1,
              components: {
                'minecraft:bundle_contents': [
                  { id: 'minecraft:emerald', count: 12 },
                  { id: 'minecraft:golden_apple', count: 4 },
                ],
              },
            },
          },
        ],
      },
    });
    ck('stackOf: parses modern custom_name and lore', modernShulker.customName === 'Raid Kit' && Array.isArray(modernShulker.lore) && modernShulker.lore.length === 2 && modernShulker.lore[0] === 'Line 1');
    ck('stackOf: parses modern minecraft:container sorted by slot', Array.isArray(modernShulker.contents) && modernShulker.contents.length === 2 && modernShulker.contents[0].slot === 0 && modernShulker.contents[1].id === 'minecraft:diamond');
    ck('stackOf: parses nested bundle_contents inside shulker', Array.isArray(modernShulker.contents[0].contents) && modernShulker.contents[0].contents.length === 2 && modernShulker.contents[0].containerType === 'bundle' && modernShulker.contents[0].contents[0].id === 'minecraft:emerald');

    const legacyShulker = stackOf({
      id: 'minecraft:shulker_box',
      Count: 1,
      tag: {
        display: { Name: '{"text":"Old Box"}', Lore: ['"Legacy lore"'] },
        BlockEntityTag: {
          Items: [
            { Slot: 5, id: 'minecraft:netherite_ingot', Count: 3 },
            { Slot: 1, id: 'minecraft:totem_of_undying', Count: 1 },
          ],
        },
      },
    });
    ck('stackOf: parses legacy BlockEntityTag.Items and legacy lore', legacyShulker.lore?.[0] === '"Legacy lore"' || legacyShulker.lore?.[0] === 'Legacy lore');
    ck('stackOf: legacy shulker items sorted by Slot', legacyShulker.contents?.length === 2 && legacyShulker.contents[0].id === 'minecraft:totem_of_undying' && legacyShulker.contents[1].count === 3);

    // 3. Spawn Point (classic & 1.21.5+ respawn) + Last Death Location
    const classicSpawn = extractSpawnPoint({ SpawnX: 120, SpawnY: 64, SpawnZ: -45, SpawnDimension: 'minecraft:the_nether', SpawnForced: 1 });
    ck('extractSpawnPoint: parses classic SpawnX/Y/Z/Dimension', classicSpawn && classicSpawn.x === 120 && classicSpawn.y === 64 && classicSpawn.z === -45 && classicSpawn.dimension === 'minecraft:the_nether' && classicSpawn.forced === true);
    const modernSpawn = extractSpawnPoint({ respawn: { pos: [-300, 72, 910], dimension: 'minecraft:overworld', forced: 0 } });
    ck('extractSpawnPoint: parses 1.21.5+ respawn compound', modernSpawn && modernSpawn.x === -300 && modernSpawn.y === 72 && modernSpawn.z === 910 && modernSpawn.dimension === 'minecraft:overworld');
    const nestedSpawn = extractSpawnPoint({ respawn: { data: { pos: [10, 80, 20], dimension: 'minecraft:the_end' }, forced: 1 } });
    ck('extractSpawnPoint: parses 1.21.9+ respawn.data compound', nestedSpawn && nestedSpawn.x === 10 && nestedSpawn.dimension === 'minecraft:the_end' && nestedSpawn.forced === true);
    const deathLoc = extractLastDeath({ LastDeathLocation: { dimension: 'minecraft:the_end', pos: [42, 55, -88] } });
    ck('extractLastDeath: parses LastDeathLocation', deathLoc && deathLoc.x === 42 && deathLoc.y === 55 && deathLoc.z === -88 && deathLoc.dimension === 'minecraft:the_end');

    // 4. Full readPlayerData + Advancements + savePlayer rescue + backups + restore
    const worldDir = path.join(tmp, 'world');
    const datPath = path.join(worldDir, 'playerdata', `${UUID}.dat`);
    writeDat(datPath, {
      Health: { type: 'float', value: 18.5 },
      foodLevel: { type: 'int', value: 16 },
      foodSaturationLevel: { type: 'float', value: 4.0 },
      XpLevel: { type: 'int', value: 12 },
      XpTotal: { type: 'int', value: 250 },
      playerGameType: { type: 'int', value: 0 },
      Dimension: { type: 'string', value: 'minecraft:the_nether' },
      Pos: { type: 'list', value: { type: 'double', value: [500, -10, -250] } },
      Motion: { type: 'list', value: { type: 'double', value: [0, -2.5, 0] } },
      FallDistance: { type: 'float', value: 45.0 },
      SpawnX: { type: 'int', value: 0 },
      SpawnY: { type: 'int', value: 70 },
      SpawnZ: { type: 'int', value: 0 },
      SpawnDimension: { type: 'string', value: 'minecraft:overworld' },
      LastDeathLocation: {
        type: 'compound',
        value: {
          dimension: { type: 'string', value: 'minecraft:the_nether' },
          pos: { type: 'intArray', value: [499, 12, -248] },
        },
      },
      Inventory: { type: 'list', value: { type: 'compound', value: [] } },
      EnderItems: { type: 'list', value: { type: 'compound', value: [] } },
    });

    // Write advancements file (including recipe noise that must be filtered out)
    const advDir = path.join(worldDir, 'advancements');
    fs.mkdirSync(advDir, { recursive: true });
    fs.writeFileSync(path.join(advDir, `${UUID}.json`), JSON.stringify({
      DataVersion: 4189,
      'minecraft:recipes/decorations/torch': { criteria: { has_coal: '2026-01-01 10:00:00 +0000' }, done: true },
      'minecraft:story/mine_diamond': { criteria: { diamond: '2026-01-02 12:00:00 +0000' }, done: true },
      'minecraft:nether/find_fortress': { criteria: { fortress: '2026-01-03 14:30:00 +0000' }, done: true },
      'minecraft:end/kill_dragon': { criteria: {}, done: false },
      'custompack:boss/slay_warden': { criteria: { kill: '2026-01-04 09:00:00 +0000' }, done: true },
    }));

    const readRes = await readPlayerData(tmp, UUID, 'RescuePlayer');
    ck('readPlayerData: returns spawnPoint and lastDeathLocation', readRes.data.spawnPoint?.y === 70 && readRes.data.lastDeathLocation?.x === 499);
    ck('readPlayerData: filters recipes and classifies advancements', readRes.data.advancements.total === 4 && readRes.data.advancements.done === 3);
    ck('readPlayerData: classifies modded advancement category', readRes.data.advancements.entries.some(e => e.id === 'custompack:boss/slay_warden' && e.category === 'modded'));

    // Offline Position + Dimension rescue via savePlayer
    const badPos = await savePlayer(offlineCtx, { uuid: UUID, changes: { pos: [99999999, 64, 0] } });
    ck('savePlayer: rejects out-of-bounds rescue coordinates', !badPos.ok);
    const badDim = await savePlayer(offlineCtx, { uuid: UUID, changes: { dimension: 'bad dim!!' } });
    ck('savePlayer: rejects invalid dimension string', !badDim.ok);

    const saved = await savePlayer(offlineCtx, {
      uuid: UUID,
      changes: { health: 20, pos: [10, 75, -20], dimension: 'minecraft:overworld' },
      clearInventory: false,
    });
    ck('savePlayer: updates Pos and Dimension offline', saved.ok && saved.data.dimension === 'minecraft:overworld' && saved.data.pos[0] === 10 && saved.data.pos[1] === 75 && saved.data.pos[2] === -20);
    // Confirm Motion and FallDistance were zeroed for void rescue safety
    const postParsed = (await nbt.parse(fs.readFileSync(datPath))).parsed.value;
    ck('savePlayer: resets Motion and FallDistance on position rescue', postParsed.FallDistance.value === 0 && postParsed.Motion.value.value.every(v => v === 0));

    // List backups
    const listed = await listPlayerBackups(offlineCtx, { uuid: UUID });
    ck('listPlayerBackups: lists created player .dat backup', listed.ok && listed.backups.length === 1 && listed.backups[0].name === saved.backup);

    // Security guards on restorePlayerBackup
    const runningRestore = await restorePlayerBackup(adoptedCtx, { uuid: UUID, backupName: saved.backup });
    ck('restorePlayerBackup: refuses while server is running', !runningRestore.ok);
    const travRestore = await restorePlayerBackup(offlineCtx, { uuid: UUID, backupName: '../server.properties' });
    ck('restorePlayerBackup: rejects path traversal backupName', !travRestore.ok);
    const crossPlayerRestore = await restorePlayerBackup(offlineCtx, { uuid: OTHER_UUID, backupName: saved.backup });
    ck('restorePlayerBackup: blocks cross-player backup restore', !crossPlayerRestore.ok);

    // Corrupt backup guard
    const badBackupName = `playerdata-${UUID}-2026-01-01T00-00-00-000Z.dat`;
    fs.writeFileSync(path.join(tmp, 'observerlauncher-backups', badBackupName), Buffer.from('not-valid-nbt'));
    const corruptRestore = await restorePlayerBackup(offlineCtx, { uuid: UUID, backupName: badBackupName });
    ck('restorePlayerBackup: refuses corrupt non-NBT backup file', !corruptRestore.ok);
    fs.unlinkSync(path.join(tmp, 'observerlauncher-backups', badBackupName));

    // Wait 5ms so safety snapshot timestamp differs from original backup
    await new Promise(r => setTimeout(r, 15));
    const restored = await restorePlayerBackup(offlineCtx, { uuid: UUID, backupName: saved.backup });
    ck('restorePlayerBackup: restores original health/pos/dim and creates safety snapshot', restored.ok && restored.data.health === 18.5 && restored.data.dimension === 'minecraft:the_nether' && restored.data.pos[0] === 500 && Boolean(restored.safetyBackup));

    const listedAfter = await listPlayerBackups(offlineCtx, { uuid: UUID });
    ck('listPlayerBackups: includes pre-restore safety snapshot', listedAfter.ok && listedAfter.backups.length === 2);

    // 5. Migrated 1.21.5+/26.x world: playerdata/ exists alongside players/stats/ and players/advancements/
    const migRoot = path.join(tmp, 'migrated-srv');
    const migWorld = path.join(migRoot, 'world');
    writeDat(path.join(migWorld, 'playerdata', `${UUID}.dat`), {
      Health: { type: 'float', value: 14 },
      Inventory: { type: 'list', value: { type: 'compound', value: [] } },
    });
    fs.mkdirSync(path.join(migWorld, 'players', 'stats'), { recursive: true });
    fs.writeFileSync(path.join(migWorld, 'players', 'stats', `${UUID}.json`), JSON.stringify({
      stats: { 'minecraft:custom': { 'minecraft:play_time': 72000, 'minecraft:mob_kills': 9, 'minecraft:deaths': 2 } },
    }));
    fs.mkdirSync(path.join(migWorld, 'players', 'advancements'), { recursive: true });
    fs.writeFileSync(path.join(migWorld, 'players', 'advancements', `${UUID}.json`), JSON.stringify({
      'minecraft:story/root': { criteria: { crafting_table: '2026-01-05 08:00:00 +0000' }, done: true },
    }));
    const migRead = await readPlayerData(migRoot, UUID, 'MigratedPlayer');
    ck('26.x migrated world: reads players/stats/ even when .dat is in playerdata/', migRead.data.stats?.stats?.['minecraft:custom']?.['minecraft:play_time'] === 72000);
    ck('26.x migrated world: reads players/advancements/ even when .dat is in playerdata/', migRead.data.advancements?.done === 1);

    // When both players/data/ and playerdata/ exist, players/data/ wins (authoritative modern layout)
    writeDat(path.join(migWorld, 'players', 'data', `${UUID}.dat`), {
      Health: { type: 'float', value: 20 },
      Inventory: { type: 'list', value: { type: 'compound', value: [] } },
    });
    const modernWin = await readPlayerData(migRoot, UUID, 'MigratedPlayer');
    ck('26.x migrated world: players/data/ takes precedence over legacy playerdata/', modernWin.data.health === 20);

    // PumpkinMC (Rust) advancement format: direct criterion map with { secs_since_epoch } / null
    fs.writeFileSync(path.join(migWorld, 'players', 'advancements', `${UUID}.json`), JSON.stringify({
      'minecraft:end/elytra': { elytra: { secs_since_epoch: 1793976723, nanos_since_epoch: 9927300 } },
      'minecraft:adventure/adventuring_time': {
        'minecraft:snowy_taiga': { secs_since_epoch: 1793976696, nanos_since_epoch: 0 },
        'minecraft:plains': null,
      },
    }));
    const pumpkinRead = await readPlayerData(migRoot, UUID, 'MigratedPlayer');
    const elytraAdv = pumpkinRead.data.advancements.entries.find(e => e.id === 'minecraft:end/elytra');
    const advTime = pumpkinRead.data.advancements.entries.find(e => e.id === 'minecraft:adventure/adventuring_time');
    ck('PumpkinMC Rust advancements: marks all-criteria-filled entry done with ISO date', pumpkinRead.data.advancements.total === 2 && pumpkinRead.data.advancements.done === 1 && elytraAdv?.done === true && Boolean(elytraAdv?.completedAt));
    ck('PumpkinMC Rust advancements: keeps partial entry in-progress with criteriaDone count', advTime?.done === false && advTime?.criteriaDone === 1);

    // PumpkinMC (Rust) embedded NBT Statistics tag (`<catId>:<statId>`) when no stats/*.json exists
    const pumpkinStatsRoot = path.join(tmp, 'pumpkin-nbt-stats');
    writeDat(path.join(pumpkinStatsRoot, 'world', 'players', 'data', `${UUID}.dat`), {
      DataVersion: { type: 'int', value: 4671 },
      Health: { type: 'float', value: 20 },
      Statistics: {
        type: 'compound',
        value: {
          '8:0': { type: 'int', value: 4 },
          '8:1': { type: 'int', value: 4868 },
          '8:6': { type: 'int', value: 5611 },
          '8:19': { type: 'int', value: 289581 },
          '8:23': { type: 'int', value: 11 },
          '8:25': { type: 'int', value: 680 },
          '8:33': { type: 'int', value: 2 },
        },
      },
      Inventory: { type: 'list', value: { type: 'compound', value: [] } },
    });
    const pStatsRes = await readPlayerData(pumpkinStatsRoot, UUID, 'PumpkinUser');
    const pCustom = pStatsRes.data.stats?.stats?.['minecraft:custom'] || {};
    ck('PumpkinMC NBT Statistics: decodes play_time, walk, aviate, jump, damage_dealt, mob_kills', pCustom['minecraft:play_time'] === 4868 && pCustom['minecraft:walk_one_cm'] === 5611 && pCustom['minecraft:aviate_one_cm'] === 289581 && pCustom['minecraft:jump'] === 11 && pCustom['minecraft:damage_dealt'] === 680 && pCustom['minecraft:mob_kills'] === 2);

    // 6. Renderer static regression checks (Bug #2, Bug #3, DESIGN.md, i18n, OS-default controls)
    const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
    const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '03-players.js'), 'utf8');
    const tokensCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'css', '01-tokens.css'), 'utf8');
    const marketCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'css', '05-market.css'), 'utf8');
    ck('Bug #2 fixed: broken tp @s removed from 03-players.js', !js.includes('tp @s'));
    ck('Bug #3 fixed: inventory click handler separates ender vs inv via data-source', js.includes("cell.dataset.source||(cell.closest('#enderChestList')?'ender':'inv')"));
    ck('i18n fixed: hardcoded English item detail placeholder removed', !js.includes('Select any item slot above to inspect its enchantments, durability, and custom lore.'));
    ck('UI: Advancements sub-view embedded inside pdPanelStats (5 sub-tabs kept)', (html.match(/data-pd-tab="/g) || []).length === 5 && html.includes('id="statsSwitchAdv"') && html.includes('id="pdAdvView"'));
    ck('DESIGN.md: all visible selects in #players carry ol-select class', html.includes('id="liveTpMode" class="ol-select"') && html.includes('id="liveTpPlayer" class="ol-select"') && html.includes('id="liveEffectId" class="ol-select"') && html.includes('id="pdAdvStatus" class="ol-select"'));
    ck('DESIGN.md: zero native OS <datalist> white popups in index.html', !html.includes('<datalist'));
    ck('DESIGN.md: global architectural checkbox & dark color-scheme defined in 01-tokens.css', tokensCss.includes('color-scheme:dark') && tokensCss.includes(':where(input[type="checkbox"])') && tokensCss.includes('::-webkit-search-cancel-button'));
    ck('DESIGN.md: World Map elevation slider uses custom appearance:none instead of OS-default chrome', marketCss.includes('.wm-slice-slider{-webkit-appearance:none;appearance:none'));
    ck('Stats: extractCustomStats normalizes legacy MC 1.12.2 stat.* keys and empty stats show em-dash', js.includes('function extractCustomStats') && js.includes('LEGACY_STAT_MAP') && js.includes('<b class="pd-stat-num">—</b>'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\nPlayer Inspector Upgrade tests: ${pass} passed, ${fail} failed.`);
  if (fail > 0) process.exit(1);
}

run().catch(e => { console.error(e); process.exit(1); });
