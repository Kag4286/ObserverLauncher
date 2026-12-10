// v13-features.test.js — Comprehensive unit & integration suite for all 5 ObserverLauncher v13.0.0 pillars.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const nbt = require('prismarine-nbt');
const yazl = require('yazl');
const yauzl = require('yauzl');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-v13-'));
process.env.OBSERVER_DATA_DIR = path.join(tmpRoot, 'data');
fs.mkdirSync(process.env.OBSERVER_DATA_DIR, { recursive: true });

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; console.log('PASS', label); }
  else { fail++; console.error('FAIL', label); }
}

function makeZip(destPath, entries) {
  return new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    for (const [k, v] of Object.entries(entries)) {
      zip.addBuffer(Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8'), k);
    }
    const out = fs.createWriteStream(destPath);
    zip.outputStream.pipe(out);
    out.on('close', resolve);
    out.on('error', reject);
    zip.end();
  });
}

function listZipEntries(zipPath) {
  return new Promise((resolve, reject) => {
    const names = [];
    yauzl.open(zipPath, { lazyEntries: true }, (err, zf) => {
      if (err) return reject(err);
      zf.readEntry();
      zf.on('entry', (e) => { names.push(e.fileName); zf.readEntry(); });
      zf.on('end', () => resolve(names));
      zf.on('error', reject);
    });
  });
}

function buildTestMca(chunksBySlot) {
  // chunksBySlot: { [slotIndex 0..1023]: nbtValueObj }
  const loc = Buffer.alloc(4096);
  const ts = Buffer.alloc(4096);
  const sectors = [];
  let nextSec = 2;
  for (const [slotStr, val] of Object.entries(chunksBySlot)) {
    const slot = Number(slotStr);
    const raw = nbt.writeUncompressed({ type: 'compound', name: '', value: val }, 'big');
    const comp = zlib.deflateSync(raw);
    const payload = Buffer.alloc(5 + comp.length);
    payload.writeUInt32BE(comp.length + 1, 0);
    payload[4] = 2; // zlib
    comp.copy(payload, 5);
    const paddedLen = Math.ceil(payload.length / 4096) * 4096;
    const padded = Buffer.concat([payload, Buffer.alloc(paddedLen - payload.length)]);
    const count = paddedLen / 4096;
    loc[slot * 4] = (nextSec >> 16) & 0xff;
    loc[slot * 4 + 1] = (nextSec >> 8) & 0xff;
    loc[slot * 4 + 2] = nextSec & 0xff;
    loc[slot * 4 + 3] = count & 0xff;
    ts.writeUInt32BE(1700000000, slot * 4);
    sectors.push(padded);
    nextSec += count;
  }
  return Buffer.concat([loc, ts, ...sectors]);
}

(async () => {
  // =========================================================================
  // PILLAR 1: Client Modpack Sync (.mrpack) & Instance Diff
  // =========================================================================
  {
    const clientSync = require('../src/main/client-sync.js');
    const instDiff = require('../src/main/instance-diff.js');

    // 1a. servers.dat NBT roundtrip
    const sdatBuf = clientSync.buildServersDatBuffer({ name: 'KagSMP', ip: 'play.kagsmp.gg:25565', acceptTextures: 1 });
    check('P1: buildServersDatBuffer returns uncompressed NBT buffer', Buffer.isBuffer(sdatBuf) && sdatBuf.length > 20 && sdatBuf[0] === 10);
    const parsedSdat = nbt.simplify((await nbt.parse(sdatBuf)).parsed);
    check('P1: servers.dat roundtrip preserves name, ip, acceptTextures',
      parsedSdat.servers?.[0]?.name === 'KagSMP' &&
      parsedSdat.servers?.[0]?.ip === 'play.kagsmp.gg:25565' &&
      parsedSdat.servers?.[0]?.acceptTextures === 1
    );

    // 1b. Hybrid Client .mrpack export
    const srvA = path.join(tmpRoot, 'srv-a');
    fs.mkdirSync(path.join(srvA, 'mods'), { recursive: true });
    fs.mkdirSync(path.join(srvA, 'world', 'datapacks', 'dp-one'), { recursive: true });
    fs.writeFileSync(path.join(srvA, 'server.properties'), 'motd=TestA\nrcon.password=topsecret123\nserver-port=25565\n');
    fs.writeFileSync(path.join(srvA, 'world', 'datapacks', 'dp-one', 'pack.mcmeta'), '{"pack":{"pack_format":61}}');
    await makeZip(path.join(srvA, 'mods', 'sodium-like-1.0.jar'), {
      'fabric.mod.json': JSON.stringify({ schemaVersion: 1, id: 'coolmod', version: '1.0.0', environment: '*' }),
    });
    await makeZip(path.join(srvA, 'mods', 'server-only-1.0.jar'), {
      'fabric.mod.json': JSON.stringify({ schemaVersion: 1, id: 'myservertool', version: '1.0.0', environment: 'server' }),
    });
    await makeZip(path.join(srvA, 'mods', 'custom-local-1.0.jar'), {
      'fabric.mod.json': JSON.stringify({ schemaVersion: 1, id: 'customhud', version: '1.0.0', environment: 'client' }),
    });
    fs.writeFileSync(path.join(srvA, 'observerlauncher-manifest.json'), JSON.stringify([
      { fileName: 'sodium-like-1.0.jar', slug: 'coolmod', title: 'CoolMod', url: 'https://cdn.modrinth.com/data/abc/versions/1/sodium-like-1.0.jar' },
    ]));
    await makeZip(path.join(srvA, 'observerlauncher-resource-pack.zip'), { 'pack.mcmeta': '{"pack":{"pack_format":46}}' });

    const plan = clientSync.planClientMrpack(srvA, { settings: { name: 'KagSMP', playitAddress: 'kag.playit.gg' } });
    check('P1: planClientMrpack separates Modrinth, local, and server-only mods',
      plan.ok && plan.modrinthMods.length === 1 && plan.localMods.length === 1 && plan.excludedMods.length === 1
    );
    check('P1: planClientMrpack detects active resource pack', plan.resourcePack?.name === 'observerlauncher-resource-pack.zip');

    const mrpackOut = path.join(tmpRoot, 'kagsmp-client.mrpack');
    const expRes = await clientSync.exportClientMrpack(srvA, mrpackOut, { settings: { name: 'KagSMP', playitAddress: 'kag.playit.gg' } });
    const zipEntries = await listZipEntries(mrpackOut);
    check('P1: exportClientMrpack writes index, servers.dat, local mod override, resourcepack, and excludes server-only',
      expRes.ok &&
      zipEntries.includes('modrinth.index.json') &&
      zipEntries.includes('client-overrides/servers.dat') &&
      zipEntries.includes('client-overrides/mods/custom-local-1.0.jar') &&
      zipEntries.includes('client-overrides/resourcepacks/observerlauncher-resource-pack.zip') &&
      !zipEntries.some(e => e.includes('server-only-1.0.jar'))
    );

    // 1c. Instance Diff (Test vs Live)
    const srvB = path.join(tmpRoot, 'srv-b');
    fs.mkdirSync(path.join(srvB, 'mods'), { recursive: true });
    fs.writeFileSync(path.join(srvB, 'server.properties'), 'motd=LiveB\nrcon.password=othersecret\nserver-port=25565\n');
    await makeZip(path.join(srvB, 'mods', 'sodium-like-2.0.jar'), {
      'fabric.mod.json': JSON.stringify({ schemaVersion: 1, id: 'coolmod', version: '2.0.0', environment: '*' }),
    });
    const diff = instDiff.diffInstances(srvA, srvB, { labelA: 'Test', labelB: 'Live' });
    check('P1: diffInstances detects mod version change & unique mods',
      diff.ok && diff.mods.changed.length === 1 && diff.mods.onlyInA.length === 2
    );
    const propsDiff = diff.configs.find(c => c.rel === 'server.properties');
    check('P1: diffInstances redacts rcon.password in config diffs',
      propsDiff && !propsDiff.lines.some(l => l.text.includes('topsecret123') || l.text.includes('othersecret'))
    );
  }

  // =========================================================================
  // PILLAR 2: World Map 2.0 — Chunk Pruner (InhabitedTime + region/entities/poi)
  // =========================================================================
  {
    const pruner = require('../src/main/chunk-pruner.js');

    check('P2: readChunkInhabitedTime parses 1.18+ root long tuple',
      pruner.readChunkInhabitedTime({ InhabitedTime: [0, 7200] }) === 7200
    );
    check('P2: readChunkInhabitedTime parses pre-1.18 Level.InhabitedTime',
      pruner.readChunkInhabitedTime({ Level: { InhabitedTime: 3600 } }) === 3600
    );

    const wRoot = path.join(tmpRoot, 'prune-srv');
    const regDir = path.join(wRoot, 'world', 'region');
    const entDir = path.join(wRoot, 'world', 'entities');
    const poiDir = path.join(wRoot, 'world', 'poi');
    fs.mkdirSync(regDir, { recursive: true });
    fs.mkdirSync(entDir, { recursive: true });
    fs.mkdirSync(poiDir, { recursive: true });
    fs.writeFileSync(path.join(wRoot, 'server.properties'), 'level-name=world\n');

    // Slot 0 = (0,0) in Spawn protection radius; Slot 10 = (10,0) low inhabited (prunable); Slot 11 = (11,0) high inhabited (kept)
    const mcaBuf = buildTestMca({
      0:  { InhabitedTime: { type: 'long', value: [0, 10] } },
      10: { InhabitedTime: { type: 'long', value: [0, 100] } },
      11: { InhabitedTime: { type: 'long', value: [0, 20000] } },
    });
    fs.writeFileSync(path.join(regDir, 'r.0.0.mca'), mcaBuf);
    fs.writeFileSync(path.join(entDir, 'r.0.0.mca'), mcaBuf);
    fs.writeFileSync(path.join(poiDir, 'r.0.0.mca'), mcaBuf);

    const scan = pruner.scanPrunableChunks(wRoot, 'world', 'overworld', {
      maxInhabitedMinutes: 5, // 6000 ticks
      protectSpawnRadius: 2,
      spawnX: 0,
      spawnZ: 0,
    });
    check('P2: scanPrunableChunks protects spawn chunk, keeps busy chunk, flags idle chunk',
      scan.ok && scan.totalChunks === 3 && scan.protectedSpawnChunks === 1 && scan.prunableChunks === 1
    );

    // Must refuse when server is running
    const runningRefuse = await pruner.pruneWorldChunks({ currentServerPath: wRoot, serverStatus: 'running' }, { dim: 'overworld' });
    check('P2: pruneWorldChunks refuses while server is running', runningRefuse.ok === false && /stop the server/i.test(runningRefuse.error));

    // Execute prune with mock backup handler
    let backedUp = false;
    const beforeSize = fs.statSync(path.join(regDir, 'r.0.0.mca')).size;
    const res = await pruner.pruneWorldChunks(
      { currentServerPath: wRoot, serverStatus: 'stopped' },
      { dim: 'overworld', maxInhabitedMinutes: 5, protectSpawnRadius: 2, createBackupFn: async () => { backedUp = true; return { ok: true, file: 'bak.zip' }; } }
    );
    const afterSize = fs.statSync(path.join(regDir, 'r.0.0.mca')).size;
    const afterEntSize = fs.statSync(path.join(entDir, 'r.0.0.mca')).size;
    const afterPoiSize = fs.statSync(path.join(poiDir, 'r.0.0.mca')).size;
    check('P2: pruneWorldChunks runs pre-prune backup, deletes 1 chunk, and compacts region+entities+poi',
      res.ok && backedUp && res.deletedChunks === 1 && afterSize < beforeSize && afterEntSize < beforeSize && afterPoiSize < beforeSize
    );
  }

  // =========================================================================
  // PILLAR 3: Config Editor 2.0 (Validation, History, Curated Visual Schemas)
  // =========================================================================
  {
    const editor = require('../src/main/editor.js');
    const cfgHist = require('../src/main/config-history.js');
    const schemas = require('../src/main/config-schemas.js');

    const edRoot = path.join(tmpRoot, 'ed-srv');
    fs.mkdirSync(path.join(edRoot, 'config'), { recursive: true });
    const paperPath = path.join(edRoot, 'config', 'paper-world-defaults.yml');
    const initialYaml = '# My Paper Comment\nanticheat:\n  anti-xray:\n    enabled: false\n    engine-mode: 1\nmisc:\n  redstone-implementation: VANILLA\n';
    fs.writeFileSync(paperPath, initialYaml);

    const opened = editor.openFile(edRoot, 'config/paper-world-defaults.yml');
    const badSave = editor.saveFile(edRoot, 'config/paper-world-defaults.yml', 'anticheat:\n  anti-xray: [\nbroken', opened.mtime, false, false);
    check('P3: editor.saveFile blocks broken YAML by default with syntaxError:true', badSave.ok === false && badSave.syntaxError === true);

    const forceSave = editor.saveFile(edRoot, 'config/paper-world-defaults.yml', 'anticheat:\n  anti-xray: [\nbroken', opened.mtime, false, true);
    check('P3: editor.saveFile allows power-user Save anyway (allowInvalid:true)', forceSave.ok === true);

    // Visual schema apply preserves user comments
    const vis = schemas.readVisualConfig('config/paper-world-defaults.yml', initialYaml);
    check('P3: readVisualConfig matches paper-world-defaults.yml schema', vis.ok && vis.schemaId === 'paper-world-defaults');
    const applied = schemas.applyVisualConfig('config/paper-world-defaults.yml', initialYaml, {
      'anticheat.anti-xray.enabled': true,
      'misc.redstone-implementation': 'ALTERNATE_CURRENT',
    });
    check('P3: applyVisualConfig updates values while preserving comments',
      applied.ok &&
      applied.content.includes('# My Paper Comment') &&
      applied.content.includes('enabled: true') &&
      applied.content.includes('ALTERNATE_CURRENT')
    );

    // Purpur verified global + silk-touch paths
    const purpurYaml = 'settings:\n  use-alternate-keepalive: false\nworld-settings:\n  default:\n    gameplay-mechanics:\n      silk-touch:\n        enabled: false\n';
    const purpApplied = schemas.applyVisualConfig('purpur.yml', purpurYaml, {
      'settings.use-alternate-keepalive': true,
      'world-settings.default.gameplay-mechanics.silk-touch.enabled': true,
    });
    check('P3: Purpur schema updates verified settings.use-alternate-keepalive and gameplay-mechanics.silk-touch.enabled',
      purpApplied.ok && purpApplied.content.includes('use-alternate-keepalive: true') && purpApplied.content.includes('enabled: true')
    );

    // Config history snapshot + LCS diff
    cfgHist.recordConfigSnapshot('inst1', 'config/paper-world-defaults.yml', initialYaml);
    const list = cfgHist.listConfigSnapshots('inst1', 'config/paper-world-defaults.yml');
    const hDiff = cfgHist.diffConfigSnapshot('inst1', 'config/paper-world-defaults.yml', list[0].t, applied.content);
    check('P3: config-history records snapshots and computes LCS line diff',
      list.length === 1 && hDiff.ok && hDiff.diff.added >= 2 && hDiff.diff.removed >= 2
    );
  }

  // =========================================================================
  // PILLAR 4: Player Inspector 3.1 (Version-Aware Slot Editor + 2-Point Diff)
  // =========================================================================
  {
    const itemEd = require('../src/main/player-item-editor.js');
    const snaps = require('../src/main/player-snapshots.js');

    const cmd1215 = itemEd.buildItemReplaceCommand({
      playerName: 'Kag4286',
      slot: 103,
      mcVersion: '1.21.5',
      item: {
        id: 'minecraft:netherite_helmet',
        count: 1,
        damage: 12,
        customName: 'Crown',
        enchantments: [{ id: 'protection', level: 4 }],
        trim: { pattern: 'spire', material: 'amethyst' },
      },
    });
    check('P4: buildItemReplaceCommand 1.21.5+ uses SNBT custom_name, flattened enchantments, trim, damage',
      cmd1215.ok &&
      cmd1215.command.includes('armor.head with minecraft:netherite_helmet[') &&
      cmd1215.command.includes('enchantments={"minecraft:protection":4}') &&
      cmd1215.command.includes('trim={pattern:"minecraft:spire",material:"minecraft:amethyst"}') &&
      cmd1215.command.includes('damage=12') &&
      cmd1215.command.includes('custom_name={text:"Crown"}')
    );

    const cmd1214 = itemEd.buildItemReplaceCommand({
      playerName: 'Kag4286',
      slot: 0,
      mcVersion: '1.21.4',
      item: { id: 'diamond_sword', count: 1, customName: 'Blade' },
    });
    check('P4: buildItemReplaceCommand 1.20.5-1.21.4 uses JSON-string custom_name',
      cmd1214.ok && cmd1214.command.includes('custom_name=\'{"text":"Blade"}\'')
    );

    const cmd1201 = itemEd.buildItemReplaceCommand({
      playerName: 'Kag4286',
      slot: 0,
      mcVersion: '1.20.1',
      item: { id: 'diamond_sword', count: 1, enchantments: [{ id: 'sharpness', level: 5 }] },
    });
    check('P4: buildItemReplaceCommand <1.20.5 uses legacy NBT syntax',
      cmd1201.ok && cmd1201.command.includes('Enchantments:[{id:"minecraft:sharpness",lvl:5s}]')
    );

    const cmdClear = itemEd.buildItemReplaceCommand({ playerName: 'Kag4286', slot: -106, item: null });
    check('P4: buildItemReplaceCommand clears slot with minecraft:air',
      cmdClear.ok && cmdClear.command === 'item replace entity Kag4286 weapon.offhand with minecraft:air'
    );

    // Offline .dat slot write + backup
    const pSrv = path.join(tmpRoot, 'ply-srv');
    const uuid = '8667ba71-b85a-4004-af54-457a9734eed7';
    fs.mkdirSync(path.join(pSrv, 'world', 'playerdata'), { recursive: true });
    fs.writeFileSync(path.join(pSrv, 'server.properties'), 'level-name=world\n');
    const datPath = path.join(pSrv, 'world', 'playerdata', `${uuid}.dat`);
    const baseDat = zlib.gzipSync(nbt.writeUncompressed({
      type: 'compound', name: '', value: {
        DataVersion: { type: 'int', value: 4189 },
        Inventory: { type: 'list', value: { type: 'compound', value: [] } },
      },
    }, 'big'));
    fs.writeFileSync(datPath, baseDat);

    const offRes = await itemEd.editPlayerSlotOffline(pSrv, uuid, {
      slot: 103,
      item: { id: 'minecraft:netherite_helmet', count: 1, enchantments: [{ id: 'mending', level: 1 }], trim: { pattern: 'silence', material: 'gold' } },
    });
    const afterDat = nbt.simplify((await nbt.parse(fs.readFileSync(datPath))).parsed);
    check('P4: editPlayerSlotOffline writes enchanted + trimmed item into .dat with backup',
      offRes.ok &&
      fs.existsSync(path.join(pSrv, 'observerlauncher-backups', offRes.backup)) &&
      afterDat.Inventory?.[0]?.id === 'minecraft:netherite_helmet' &&
      afterDat.Inventory?.[0]?.components?.['minecraft:trim']?.pattern === 'minecraft:silence'
    );

    // 2-point snapshot diff
    const snapA = snaps.buildSnapshotPayload({ inventory: [{ slot: 0, id: 'minecraft:diamond', count: 10 }, { slot: 1, id: 'minecraft:torch', count: 32 }] });
    const snapB = snaps.buildSnapshotPayload({ inventory: [{ slot: 0, id: 'minecraft:diamond', count: 4 }, { slot: 2, id: 'minecraft:emerald', count: 8 }] });
    const tDiff = snaps.diffSnapshots(snapA, snapB);
    check('P4: 2-point diffSnapshots detects lost, added, and changed counts',
      tDiff.removed.length === 1 && tDiff.added.length === 1 && tDiff.changed.length === 1
    );
  }

  // =========================================================================
  // PILLAR 5: Lag Spike Timeline & Spark Hotspot Diagnostics
  // =========================================================================
  {
    const ls = require('../src/main/lag-spikes.js');
    const now = Date.now();

    check('P5: shouldCaptureSpike ignores healthy metrics', !ls.shouldCaptureSpike({ tps: 20, mspt: 15 }, 0, now));
    check('P5: shouldCaptureSpike triggers on TPS < 16', ls.shouldCaptureSpike({ tps: 14.2, mspt: 40 }, 0, now));
    check('P5: shouldCaptureSpike triggers on MSPT > 65', ls.shouldCaptureSpike({ tps: 18, mspt: 78 }, 0, now));
    check('P5: shouldCaptureSpike respects 60s cooldown', !ls.shouldCaptureSpike({ tps: 12, mspt: 90 }, now - 30000, now));

    const emitted = [];
    const fakeCtx = {
      inst: () => 'lag-inst',
      live: { players: ['Kag4286', 'Steve'] },
      consoleBuffer: ['[INFO] Player joined', '[WARN] Can\'t keep up!'],
      send: (ch, d) => emitted.push({ ch, d }),
    };
    const inc = ls.evaluateAndCapture(fakeCtx, { t: now, tps: 13.5, mspt: 82, cpu: 88, ram: 2048 });
    check('P5: evaluateAndCapture persists incident with players & logs and emits server:lag-spike',
      inc && inc.playerCount === 2 && inc.logs.length === 2 && emitted.some(e => e.ch === 'server:lag-spike')
    );

    const url = ls.extractSparkReportUrl('[19:00:01] [spark] Profiler results: https://spark.lucko.me/XyZ987AbC');
    check('P5: extractSparkReportUrl parses spark.lucko.me links', url === 'https://spark.lucko.me/XyZ987AbC');
    check('P5: getSparkCommand resolves allowlisted Spark actions',
      ls.getSparkCommand('cpu30') === 'spark profiler start --timeout 30' &&
      ls.getSparkCommand('alloc30') === 'spark profiler start --alloc --timeout 30' &&
      ls.getSparkCommand('unknown') === null
    );
  }

  // =========================================================================
  // PRE-RELEASE POLISH: Fabric Spark TPS/MSPT, mc-assets Priority, Modal UX
  // =========================================================================
  {
    const { parseServerLine } = require('../src/main/server-files.js');
    const { pollCommandsFor } = require('../src/main/server-poll.js');
    const textures = require('../src/main/textures.js');

    // 1. Fabric Log4j Spark output with (Minecraft) prefix, blank [⚡] separator, and interleaved player chat
    const live = { tps: null, mspt: null, players: [] };
    parseServerLine('[14:10:01] [spark-worker-pool-1-thread-1/INFO] (Minecraft) [⚡] TPS from last 5s, 10s, 1m, 5m, 15m:', live);
    parseServerLine('[14:10:01] [Server thread/INFO] (Minecraft) <Steve> hello world', live);
    parseServerLine('[14:10:01] [spark-worker-pool-1-thread-1/INFO] (Minecraft) [⚡]  *20.0, *19.8, 19.5, 19.2, 19.0', live);
    parseServerLine('[14:10:01] [spark-worker-pool-1-thread-1/INFO] (Minecraft) [⚡] ', live);
    parseServerLine('[14:10:01] [spark-worker-pool-1-thread-1/INFO] (Minecraft) [⚡] Tick durations (min/med/95%ile/max ms) from last 10s, 1m:', live);
    parseServerLine('[14:10:01] [spark-worker-pool-1-thread-1/INFO] (Minecraft) [⚡]  4.1/5.2/8.9/12.3;  3.8/5.0/9.1/15.2', live);
    check('Polish: Fabric (Minecraft) [⚡] Spark TPS & MSPT parse cleanly despite interleaved logs',
      live.tps === 20 && live.mspt === 5.2
    );

    // 2. Vanilla/Fabric /tick query derives TPS from MSPT when TPS has not been reported yet
    const liveTick = { tps: null, mspt: null, players: [] };
    parseServerLine('[14:11:00] [Server thread/INFO]: Average time per tick: 62.5ms', liveTick);
    check('Polish: /tick query derives TPS from MSPT when TPS is missing',
      liveTick.mspt === 62.5 && liveTick.tps === 16
    );

    // 3. pollCommandsFor polls both spark tps and tick query on Fabric with Spark
    const fabCmds = pollCommandsFor({ live: {}, sparkAvailable: true }, 'fabric', 1);
    check('Polish: Fabric+Spark polls both spark tps and tick query',
      fabCmds.includes('spark tps') && fabCmds.includes('tick query')
    );

    // 4. textures.js prefers cached mc-assets-v1 256x256 renders over local JAR textures
    const mcAssetDir = path.join(process.env.OBSERVER_DATA_DIR, 'textures', 'mc-assets-v1', 'item');
    fs.mkdirSync(mcAssetDir, { recursive: true });
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(64, 0x42)]);
    fs.writeFileSync(path.join(mcAssetDir, 'diamond_sword.png'), fakePng);
    const hit = await textures.handle({ url: 'observer-tex://auto/item/diamond_sword.png' });
    const hitBuf = hit ? Buffer.from(await hit.arrayBuffer()) : null;
    check('Polish: textures.js serves cached mc-assets-v1 render for vanilla item',
      hit && hit.status === 200 && hitBuf && hitBuf.equals(fakePng)
    );

    // 5. Renderer partials & scripts expose the 3 redesigned UX flows
    const modalsHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'partials', 'modals.html'), 'utf8');
    const contentHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'partials', 'tab-content.html'), 'utf8');
    check('Polish: Upgrade modal has 3-step stepper, compatibility buckets, and 4-stage progress',
      modalsHtml.includes('id="upgStepper"') &&
      modalsHtml.includes('id="upgCompatWrap"') &&
      modalsHtml.includes('id="upgProgressWrap"') &&
      modalsHtml.includes('id="upgStageBackup"')
    );
    check('Polish: Content tab & modal expose Updates button + Updates Review Modal',
      contentHtml.includes('id="contentUpdatesOpenBtn"') &&
      modalsHtml.includes('id="contentUpdatesModal"') &&
      modalsHtml.includes('id="cuApplyBtn"') &&
      modalsHtml.includes('id="cuRollbackBtn"')
    );

    // 6. Security & Bug Audit Regression Tests
    const modpacksSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'modpacks.js'), 'utf8');
    check('Security: modpack:export-client never bypasses Save Dialog via opts.destPath',
      !/let\s+destPath\s*=\s*opts\.destPath/.test(modpacksSrc)
    );

    const itemEd = require('../src/main/player-item-editor.js');
    check('Security/Bug: buildItemReplaceCommand rejects out-of-bounds hotbar.9 & inventory.27',
      itemEd.buildItemReplaceCommand({ playerName: 'Steve', slot: 'hotbar.9', item: { id: 'stone' } }).ok === false &&
      itemEd.buildItemReplaceCommand({ playerName: 'Steve', slot: 'inventory.27', item: { id: 'stone' } }).ok === false
    );

    const ls = require('../src/main/lag-spikes.js');
    const safeSpike = ls.evaluateAndCapture(
      { inst: () => 'sec-inst', live: { players: [] }, consoleBuffer: [], send: () => {} },
      { t: Date.now(), tps: 0, mspt: 85.4 }
    );
    check('Bug: lag-spikes evaluateAndCapture handles tps=0 + high MSPT safely',
      safeSpike && safeSpike.reason === 'High MSPT (85.4ms)'
    );

    const editor = require('../src/main/editor.js');
    const bigRes = editor.validateConfigContent('config/paper-world-defaults.yml', 'a: 1\n'.repeat(500000));
    check('Security: editor.validateConfigContent rejects >2MB payloads cleanly',
      bigRes.ok === false && /2 MB/i.test(bigRes.errors?.[0]?.message || '')
    );

    const { extractReleaseNotes } = require('../scripts/extract-release-notes.js');
    const clText = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
    const notes13 = extractReleaseNotes(clText, 'v13.0.0');
    check('Release: extract-release-notes extracts v13.0.0 section from CHANGELOG.md cleanly',
      Boolean(notes13) && notes13.includes('1-Click Client Modpack Sync') && !notes13.includes('## [12.1.0]')
    );
  }

  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  console.error('FAIL:', e);
  process.exit(1);
});
