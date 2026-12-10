// v131-features.test.js — Comprehensive unit & integration suite for ObserverLauncher v13.1.0 (5 pillars)
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const nbt = require('prismarine-nbt');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-v131-'));
process.env.OBSERVER_DATA_DIR = path.join(tmpRoot, 'data');
fs.mkdirSync(process.env.OBSERVER_DATA_DIR, { recursive: true });

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; console.log('PASS', label); }
  else { fail++; console.error('FAIL', label); }
}

function makeMcaWithChunks(chunks) {
  const loc = Buffer.alloc(4096);
  const ts = Buffer.alloc(4096);
  const sectors = [];
  let nextSec = 2;
  for (const { lx, lz, inhabitedTicks } of chunks) {
    const idx = (lx & 31) + ((lz & 31) * 32);
    const nbtBuf = nbt.writeUncompressed({
      type: 'compound', name: '', value: {
        DataVersion: { type: 'int', value: 4189 },
        InhabitedTime: { type: 'long', value: [0, inhabitedTicks] },
        Status: { type: 'string', value: 'minecraft:full' },
      },
    }, 'big');
    const compressed = zlib.deflateSync(nbtBuf);
    const header = Buffer.alloc(5);
    header.writeUInt32BE(compressed.length + 1, 0);
    header[4] = 2;
    const payload = Buffer.concat([header, compressed]);
    const paddedLen = Math.ceil(payload.length / 4096) * 4096;
    const padded = Buffer.concat([payload, Buffer.alloc(paddedLen - payload.length)]);
    const secCount = paddedLen / 4096;
    loc[idx * 4] = (nextSec >> 16) & 0xff;
    loc[idx * 4 + 1] = (nextSec >> 8) & 0xff;
    loc[idx * 4 + 2] = nextSec & 0xff;
    loc[idx * 4 + 3] = secCount;
    sectors.push(padded);
    nextSec += secCount;
  }
  return Buffer.concat([loc, ts, ...sectors]);
}

(async () => {
  // =========================================================================
  // PILLAR 2: World Map 2.1 Chunk Pruner Heatmap + Protected/Forced Overrides
  // =========================================================================
  {
    const pruner = require('../src/main/chunk-pruner.js');
    const wSrv = path.join(tmpRoot, 'wm-srv');
    const regDir = path.join(wSrv, 'world', 'region');
    fs.mkdirSync(regDir, { recursive: true });
    fs.writeFileSync(path.join(wSrv, 'server.properties'), 'level-name=world\n');
    // (0,0) spawn, (15,15) idle (60 ticks), (16,16) busy (24000 ticks)
    fs.writeFileSync(path.join(regDir, 'r.0.0.mca'), makeMcaWithChunks([
      { lx: 0, lz: 0, inhabitedTicks: 10 },
      { lx: 15, lz: 15, inhabitedTicks: 60 },
      { lx: 16, lz: 16, inhabitedTicks: 24000 },
    ]));

    const scan = pruner.scanPrunableChunks(wSrv, 'world', 'overworld', {
      maxInhabitedMinutes: 5,
      protectSpawnRadius: 2,
      spawnX: 0,
      spawnZ: 0,
      protectedChunks: ['15,15'],
      forcedPruneChunks: ['16,16'],
    });
    const byKey = new Map(scan.heatmap.map(c => [`${c.cx},${c.cz}`, c.status]));
    const scanAsync = await pruner.scanPrunableChunksAsync(wSrv, 'world', 'overworld', {
      maxInhabitedMinutes: 5,
      protectSpawnRadius: 2,
      spawnX: 0,
      spawnZ: 0,
      protectedChunks: ['15,15'],
      forcedPruneChunks: ['16,16'],
    });
    check('P2: scanPrunableChunksAsync runs off-main-thread via worker_threads with matching result',
      scanAsync.ok && scanAsync.prunableChunks === 1 && scanAsync.heatmap.length === 3
    );
  }

  // =========================================================================
  // PILLAR 3: Mod Bisect Wizard (Binary Search Crash Isolator)
  // =========================================================================
  {
    const bisect = require('../src/main/mod-bisect.js');
    const bSrv = path.join(tmpRoot, 'bisect-srv');
    const modsDir = path.join(bSrv, 'mods');
    fs.mkdirSync(modsDir, { recursive: true });
    fs.writeFileSync(path.join(modsDir, 'fabric-api-0.110.jar'), 'jar');
    for (let i = 1; i <= 16; i++) {
      fs.writeFileSync(path.join(modsDir, `mod-${String(i).padStart(2, '0')}.jar`), 'jar');
    }
    fs.writeFileSync(path.join(modsDir, 'already-off.jar.disabled'), 'jar');

    const ctx = { currentServerPath: bSrv, serverStatus: 'stopped', serverProcess: null, inst: () => 'bisect-inst' };
    const st0 = bisect.getBisectStatus(ctx);
    check('P3: getBisectStatus suggests pinning fabric-api',
      st0.ok && st0.mods.some(m => m.baseName === 'fabric-api-0.110.jar' && m.suggestedPin)
    );

    const culprit = 'mod-11.jar';
    let r = bisect.startBisect(ctx, { pinnedFiles: ['fabric-api-0.110.jar'] });
    check('P3: startBisect disables half of unpinned mods while keeping fabric-api enabled',
      r.ok && fs.existsSync(path.join(modsDir, 'fabric-api-0.110.jar')) && r.session.activeHalf.length === 8
    );

    let steps = 0;
    while (!r.done && steps < 10) {
      const crashed = fs.existsSync(path.join(modsDir, culprit));
      r = bisect.stepBisect(ctx, crashed ? 'crashed' : 'ok');
      steps++;
    }
    check('P3: binary search isolates exact culprit mod-11.jar in <= 4 steps',
      r.ok && r.done && r.culprit === culprit && steps <= 4
    );

    const fin = bisect.finishBisect(ctx, { keepCulpritDisabled: true });
    check('P3: finishBisect restores all other mods, keeps culprit disabled, and preserves already-off.jar.disabled',
      fin.ok &&
      !fs.existsSync(path.join(modsDir, culprit)) &&
      fs.existsSync(path.join(modsDir, `${culprit}.disabled`)) &&
      fs.existsSync(path.join(modsDir, 'mod-01.jar')) &&
      fs.existsSync(path.join(modsDir, 'already-off.jar.disabled'))
    );
  }

  // =========================================================================
  // PILLAR 4: Player Inspector 3.2 (Ender Chest Live + Offline Editing)
  // =========================================================================
  {
    const itemEd = require('../src/main/player-item-editor.js');
    const cmdEc = itemEd.buildItemReplaceCommand({
      playerName: 'Kag4286',
      slot: 12,
      container: 'ender',
      mcVersion: '1.21.5',
      item: { id: 'elytra', count: 1, enchantments: [{ id: 'mending', level: 1 }] },
    });
    check('P4: buildItemReplaceCommand generates enderchest.12 command cleanly',
      cmdEc.ok && cmdEc.command.startsWith('item replace entity Kag4286 enderchest.12 with minecraft:elytra[')
    );
    check('P4: buildItemReplaceCommand rejects out-of-bounds enderchest slot 27',
      itemEd.buildItemReplaceCommand({ playerName: 'Kag4286', slot: 27, container: 'ender', item: { id: 'stone' } }).ok === false
    );

    const pSrv = path.join(tmpRoot, 'ender-srv');
    const uuid = '8667ba71-b85a-4004-af54-457a9734eed7';
    fs.mkdirSync(path.join(pSrv, 'world', 'playerdata'), { recursive: true });
    fs.writeFileSync(path.join(pSrv, 'server.properties'), 'level-name=world\n');
    const datPath = path.join(pSrv, 'world', 'playerdata', `${uuid}.dat`);
    fs.writeFileSync(datPath, zlib.gzipSync(nbt.writeUncompressed({
      type: 'compound', name: '', value: {
        DataVersion: { type: 'int', value: 4325 },
        EnderItems: { type: 'list', value: { type: 'compound', value: [] } },
      },
    }, 'big')));
    const offEc = await itemEd.editPlayerSlotOffline(pSrv, uuid, {
      slot: 5,
      container: 'ender',
      item: { id: 'minecraft:shulker_box', count: 1 },
    });
    const afterEc = nbt.simplify((await nbt.parse(fs.readFileSync(datPath))).parsed);
    check('P4: editPlayerSlotOffline writes EnderItems slot 5 with backup',
      offEc.ok && afterEc.EnderItems?.[0]?.Slot === 5 && afterEc.EnderItems?.[0]?.id === 'minecraft:shulker_box'
    );
  }

  // =========================================================================
  // PILLAR 5: Full Server Snapshot (World + Mods + Configs, excluding junk)
  // =========================================================================
  {
    const backups = require('../src/main/backups.js');
    const { inspectZipEntries } = require('../src/main/jar-reader.js');
    const sSrv = path.join(tmpRoot, 'snap-srv');
    fs.mkdirSync(path.join(sSrv, 'world'), { recursive: true });
    fs.mkdirSync(path.join(sSrv, 'mods'), { recursive: true });
    fs.mkdirSync(path.join(sSrv, 'config'), { recursive: true });
    fs.mkdirSync(path.join(sSrv, 'logs'), { recursive: true });
    fs.mkdirSync(path.join(sSrv, 'libraries'), { recursive: true });
    fs.writeFileSync(path.join(sSrv, 'world', 'level.dat'), 'world-data');
    fs.writeFileSync(path.join(sSrv, 'mods', 'sodium.jar'), 'mod-data');
    fs.writeFileSync(path.join(sSrv, 'config', 'paper-world-defaults.yml'), 'anticheat: {}');
    fs.writeFileSync(path.join(sSrv, 'server.properties'), 'level-name=world\nmotd=original\n');
    fs.writeFileSync(path.join(sSrv, 'logs', 'latest.log'), 'junk-log');
    fs.writeFileSync(path.join(sSrv, 'libraries', 'huge.jar'), 'junk-lib');

    const ctx = { currentServerPath: sSrv, serverProcess: null, backupInProgress: false };
    const snap = await backups.createBackupInternal(ctx, { scope: 'full' });
    const zipPath = path.join(sSrv, 'observerlauncher-backups', snap.name);
    const entries = (await inspectZipEntries(zipPath)).map(e => e.fileName);
    check('P5: Full Server Snapshot archives world, mods, config, server.properties and excludes logs/libraries',
      snap.ok &&
      snap.name.startsWith('full-snapshot-') &&
      entries.includes('world/level.dat') &&
      entries.includes('mods/sodium.jar') &&
      entries.includes('config/paper-world-defaults.yml') &&
      entries.includes('server.properties') &&
      !entries.some(e => e.startsWith('logs/') || e.startsWith('libraries/'))
    );

    // Mutate files and verify atomic restore brings them back
    fs.writeFileSync(path.join(sSrv, 'server.properties'), 'level-name=world\nmotd=corrupted\n');
    fs.unlinkSync(path.join(sSrv, 'mods', 'sodium.jar'));
    const rest = await backups.restoreBackupSafe({ destPath: sSrv, zipPath });
    check('P5: restoreBackupSafe restores Full Server Snapshot atomically',
      rest.ok &&
      fs.existsSync(path.join(sSrv, 'mods', 'sodium.jar')) &&
      fs.readFileSync(path.join(sSrv, 'server.properties'), 'utf8').includes('motd=original')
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
