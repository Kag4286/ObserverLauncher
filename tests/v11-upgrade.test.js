// Regression tests for ObserverLauncher v11.0.0:
// Fabric Spark TPS/MSPT, CurseForge Get Key + URL credential guard, Content Updates loader/datapack/SHA-1,
// Server Doctor diagnostics, Backup zip-slip protection, Java 25 JVM presets, Marketplace deps, and Player race guard.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-v11-test-'));
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { getPath: () => path.join(tmpBase, 'userdata') },
      shell: { openExternal: async () => {} },
    };
  }
  return origLoad.apply(this, arguments);
};

const { pollCommandsFor, pollTick } = require('../src/main/server-poll.js');
const { parseServerLine } = require('../src/main/server-files.js');
const { registerMarketplace } = require('../src/main/marketplace.js');
const { checkUpdates, applyUpdates } = require('../src/main/content-updates.js');
const doctor = require('../src/mcp/doctor.js');
const { verifyBackupZipSafety } = require('../src/main/backups.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}

// Minimal uncompressed ZIP builder for testing verifyBackupZipSafety cleanly offline.
function buildZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(content || '', 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, dataBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(dataBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, eocd]);
}

async function run() {
  // ===== 1. FABRIC SPARK TPS & MSPT =====
  {
    const fabricSparkCmds = pollCommandsFor({ sparkAvailable: true, tpsUnsupported: false, live: { tps: null } }, 'fabric', 1);
    check('Fabric with Spark polls spark tps', fabricSparkCmds.includes('spark tps'), fabricSparkCmds);

    const fabricNoSparkCmds = pollCommandsFor({ sparkAvailable: false, tpsUnsupported: false, live: { tps: null } }, 'fabric', 1);
    check('Fabric without Spark polls tick query', fabricNoSparkCmds.includes('tick query'), fabricNoSparkCmds);

    const horizonCmds = pollCommandsFor({ sparkAvailable: true, tpsUnsupported: false, live: { tps: null } }, 'horizon', 1);
    check('Horizon only polls list (never spark tps)', horizonCmds.length === 1 && horizonCmds[0] === 'list', horizonCmds);

    // RCON async empty reply for spark tps triggers stdin fallback
    const stdinWrites = [];
    const ctx = {
      sparkAvailable: true,
      tpsUnsupported: false,
      lastManualCommandAt: 0,
      live: { tps: null, mspt: null, players: [] },
      rcon: {
        connected: true,
        exec: async (cmd) => cmd === 'list' ? 'There are 1 of a max of 20 players online: Steve' : '',
      },
      serverProcess: { stdin: { writable: true, write: s => stdinWrites.push(s) } },
      send: () => {},
    };
    await pollTick(ctx, 'fabric', 1);
    check('pollTick RCON async empty spark tps falls back to stdin', stdinWrites.some(w => /^spark tps\r?\n$/.test(w)), stdinWrites);
    check('pollTick still parses list reply over RCON', ctx.live.players.includes('Steve'), ctx.live.players);

    // Fabric Spark [⚡] output parsing
    const live = { tps: null, mspt: null, players: [] };
    parseServerLine('[16:30:00] [spark-worker-pool-1-thread-1/INFO]: [⚡] TPS from last 5s, 10s, 1m, 5m, 15m:', live, () => {});
    parseServerLine('[16:30:00] [spark-worker-pool-1-thread-1/INFO]: [⚡]  20.0, *20.0, *20.0, *20.0, *20.0', live, () => {});
    parseServerLine('[16:30:00] [spark-worker-pool-1-thread-1/INFO]: [⚡] Tick durations (min/med/95%ile/max ms) from last 10s, 1m:', live, () => {});
    parseServerLine('[16:30:00] [spark-worker-pool-1-thread-1/INFO]: [⚡]  1.8/4.2/9.5/21.0;  1.9/4.5/10.2/24.0', live, () => {});
    check('parseServerLine parses Fabric Spark [⚡] TPS', live.tps === 20, live.tps);
    check('parseServerLine parses Fabric Spark [⚡] MSPT median', live.mspt === 4.2, live.mspt);
  }

  // ===== 2. CURSEFORGE GET KEY BUTTON & URL CREDENTIAL GUARD =====
  {
    const shellSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '08-shell.js'), 'utf8');
    check('08-shell.js wires #cfKeyGet click to CurseForge API keys console',
      shellSrc.includes("$('#cfKeyGet')") && shellSrc.includes('https://console.curseforge.com/#/api-keys'));

    const handlers = {};
    registerMarketplace({ handle: (ch, fn) => { handlers[ch] = fn; } }, { currentServerPath: null, send: () => {} });
    const okRes = await handlers['market:open-external'](null, 'https://console.curseforge.com/#/api-keys');
    check('market:open-external allows console.curseforge.com', okRes.ok === true, okRes);
    const credRes = await handlers['market:open-external'](null, 'https://user:pass@console.curseforge.com/');
    check('market:open-external rejects URLs with embedded credentials', credRes.ok === false, credRes);
  }

  // ===== 3. CONTENT UPDATES: LOADER-AWARE + DATAPACKS + MODRINTH SHA-1 =====
  {
    const srvDir = path.join(tmpBase, 'fabric-upd');
    fs.mkdirSync(path.join(srvDir, 'mods'), { recursive: true });
    fs.mkdirSync(path.join(srvDir, 'world', 'datapacks'), { recursive: true });
    fs.writeFileSync(path.join(srvDir, 'fabric-server-mc.26.3-loader.0.20.1.jar'), 'fake');
    fs.writeFileSync(path.join(srvDir, 'mods', 'lithium.jar'), buildZip([{ name: 'fabric.mod.json', content: '{"id":"lithium","version":"0.26.3"}' }]));
    fs.writeFileSync(path.join(srvDir, 'world', 'datapacks', 'dnt.zip'), buildZip([{ name: 'pack.mcmeta', content: '{"pack":{"pack_format":121}}' }]));
    fs.writeFileSync(path.join(srvDir, 'observerlauncher-manifest.json'), JSON.stringify([
      { kind: 'mod', fileName: 'lithium.jar', source: 'modrinth', projectId: 'gvQqBUqZ', versionId: 'old1', gameVersion: '26.3', version: '0.26.3' },
    ]));

    const seenOpts = [];
    const res = await checkUpdates(srvDir, {
      resolve: async (opts) => {
        seenOpts.push(opts);
        if (opts.id === 'gvQqBUqZ') return { versionId: 'new2', versionNumber: '0.26.4', filename: 'lithium-0.26.4.jar' };
        if (opts.id === 'dpProj') return { versionId: 'dpNew', versionNumber: '6.3.0', filename: 'dnt-6.3.0.zip' };
        return null;
      },
      lookupHashes: async (loose) => {
        const out = {};
        for (const it of loose) {
          if (it.fileName === 'dnt.zip') out['dnt.zip'] = { projectId: 'dpProj', versionId: 'dpOld', versionNumber: '6.2.0', source: 'modrinth' };
        }
        return out;
      },
    });
    const modCall = seenOpts.find(o => o.id === 'gvQqBUqZ');
    const dpCall = seenOpts.find(o => o.id === 'dpProj');
    check('checkUpdates passes fabric loader for Fabric server mod', modCall && modCall.loader === 'fabric', modCall);
    check('checkUpdates discovers loose datapack via SHA-1 hash and flags update',
      dpCall && dpCall.loader === 'datapack' && res.updates === 2 && res.items.some(i => i.fileName === 'dnt.zip' && i.status === 'update' && i.matchedByHash === true),
      res);

    let applyLoader = null;
    await applyUpdates(srvDir, {
      resolve: async (opts) => { applyLoader = opts.loader; return { versionId: 'old1' }; },
    });
    check('applyUpdates passes fabric loader to resolver', applyLoader === 'fabric', applyLoader);
  }

  // ===== 4. SERVER DOCTOR IMPROVEMENTS =====
  {
    const pumpkinMissing = doctor.diagnoseFromData({ serverPath: '/p', isNative: true, software: 'pumpkin', hasNativeBinary: false });
    check('Doctor missing Pumpkin binary mentions Pumpkin (not Horizon)',
      pumpkinMissing.checks.some(c => c.id === 'server-jar' && /Pumpkin/i.test(c.fix || '') && !/Horizon/i.test(c.fix || '')));

    const zgcWarn = doctor.diagnoseFromData({
      serverPath: '/f', hasJar: true, jar: 'fabric-26.3.jar', loader: 'fabric',
      java: { ok: true, version: '25.0.2', arch: '64-bit' }, javaMajor: 25,
      jvmArgs: '-XX:+UseZGC -XX:+ZGenerational',
      pluginsCount: 1, hasSpark: false,
    });
    check('Doctor flags obsolete -XX:+ZGenerational on Java 25', zgcWarn.checks.some(c => c.id === 'jvm-flags' && c.level === 'warn'));
    check('Doctor flags plugins/ inside a Fabric server', zgcWarn.checks.some(c => c.id === 'content-mismatch' && c.level === 'warn'));
    check('Doctor suggests Spark on Fabric without Spark', zgcWarn.checks.some(c => c.id === 'spark-tip' && c.level === 'info'));

    const withSpark = doctor.diagnoseFromData({
      serverPath: '/f', hasJar: true, jar: 'fabric-26.3.jar', loader: 'fabric',
      java: { ok: true, version: '25.0.2', arch: '64-bit' }, javaMajor: 25, hasSpark: true,
    });
    check('Doctor omits spark-tip when Spark is installed', !withSpark.checks.some(c => c.id === 'spark-tip'));

    const fabLog = [
      'Incompatible mods found!',
      "\t- Mod 'Example' (example) 1.0 requires any version of fabric-api, which is missing!",
    ].join('\n');
    const scanned = doctor.scanLogForMissingDeps(fabLog);
    check('scanLogForMissingDeps parses Fabric multi-line missing dep',
      scanned.missingDeps.some(d => d.modId === 'fabric-api' && d.requestedBy === 'example'), scanned);
  }

  // ===== 5. WORLD BACKUP ZIP-SLIP PROTECTION =====
  {
    const goodZip = path.join(tmpBase, 'good-backup.zip');
    fs.writeFileSync(goodZip, buildZip([{ name: 'world/level.dat', content: 'ok' }]));
    check('verifyBackupZipSafety accepts clean world backup zip', verifyBackupZipSafety(goodZip).ok === true);

    const evilZip = path.join(tmpBase, 'evil-backup.zip');
    fs.writeFileSync(evilZip, buildZip([{ name: '../outside.txt', content: 'pwn' }]));
    check('verifyBackupZipSafety rejects zip-slip traversal entry', verifyBackupZipSafety(evilZip).ok === false);
  }

  // ===== 6. JAVA 25 JVM PRESETS + MARKETPLACE & PLAYER INSPECTOR GUARDS =====
  {
    const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '00-core.js'), 'utf8');
    const mAikar = coreSrc.match(/function aikarFlags[\s\S]*?\n\}/);
    const mZgc = coreSrc.match(/function zgcFlags[\s\S]*?\n\}/);
    const sb = {};
    vm.runInNewContext((mAikar ? mAikar[0] : '') + '\n' + (mZgc ? mZgc[0] : ''), sb);
    check('aikarFlags(4, 4, 25) includes -XX:+UseCompactObjectHeaders', sb.aikarFlags(4, 4, 25).includes('-XX:+UseCompactObjectHeaders'));
    check('zgcFlags(4, 4, 25) includes -XX:+UseCompactObjectHeaders and omits -XX:+ZGenerational',
      sb.zgcFlags(4, 4, 25).includes('-XX:+UseCompactObjectHeaders') && !sb.zgcFlags(4, 4, 25).includes('-XX:+ZGenerational'));

    const mktSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '05-marketplace.js'), 'utf8');
    check('05-marketplace.js supports transitive dep resolution and conflict warnings',
      mktSrc.includes('imCollectTransitiveDeps') && mktSrc.includes('im.depConflictActive') && mktSrc.includes('im.depOptional'));

    const plySrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '03-players.js'), 'utf8');
    check('03-players.js guards openPlayerInspector against stale async responses',
      plySrc.includes('_playerInspectSeq') && plySrc.includes('reqSeq !== _playerInspectSeq'));
  }

  try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch {}
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

run().catch(e => { console.error(e); process.exit(1); });
