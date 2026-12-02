// Regression tests for ObserverLauncher v11.0.1:
// 1. Security: reject embedded credentials in isSafeDownloadUrl()
// 2. Content Updates: bounded concurrency in checkUpdates(), SHA-1 hash-matched loose updates
//    + manifest promotion + rollback, and ZIP/JAR magic verification in applyUpdates()
// 3. Atomic World Restore: verifyBackupZipSafety() symlink rejection + restoreBackupSafe()
//    staging, stale-file cleanup, and rollback on extraction failure
// 4. Docker Export: PumpkinMC native Dockerfile/README + detectSoftware(files) fix
// 5. Player List Filter Chip Counts: i18n-safe DOM structure & count wiring
const fs = require('fs');
const os = require('os');
const path = require('path');

const { isSafeDownloadUrl } = require('../src/main/validate.js');
const { checkUpdates, applyUpdates, rollbackLastUpdate, isZipArchiveFile } = require('../src/main/content-updates.js');
const { contentFolder } = require('../src/main/content-ops.js');
const { readJsonList, writeJsonList } = require('../src/main/fs-utils.js');
const { verifyBackupZipSafety, restoreBackupSafe } = require('../src/main/backups.js');
const { dockerfile, readme, TYPE_TO_SOFTWARE } = require('../src/main/docker.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail ? `— ${detail}` : ''); }
}

// Minimal valid stored-method ZIP builder supporting custom externalFileAttributes (for symlink tests).
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const dataBuf = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data || '', 'utf8');
    const extAttrs = (e.extAttrs >>> 0) || 0;

    const loc = Buffer.alloc(30 + nameBuf.length);
    loc.writeUInt32LE(0x04034b50, 0);
    loc.writeUInt16LE(20, 4);
    loc.writeUInt16LE(0, 6);
    loc.writeUInt16LE(0, 8); // stored
    loc.writeUInt32LE(dataBuf.length, 18);
    loc.writeUInt32LE(dataBuf.length, 22);
    loc.writeUInt16LE(nameBuf.length, 26);
    loc.writeUInt16LE(0, 28);
    nameBuf.copy(loc, 30);

    const cen = Buffer.alloc(46 + nameBuf.length);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(0x0314, 4); // version made by: Unix
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0, 8);
    cen.writeUInt16LE(0, 10); // stored
    cen.writeUInt32LE(dataBuf.length, 20);
    cen.writeUInt32LE(dataBuf.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt16LE(0, 30);
    cen.writeUInt16LE(0, 32);
    cen.writeUInt32LE(extAttrs, 38);
    cen.writeUInt32LE(offset, 42);
    nameBuf.copy(cen, 46);

    localParts.push(loc, dataBuf);
    centralParts.push(cen);
    offset += loc.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

const VALID_ZIP_BYTES = buildZip([{ name: 'META-INF/MANIFEST.MF', data: 'Manifest-Version: 1.0\n' }]);

(async () => {
  // 1. Security: embedded credentials in URLs
  check('isSafeDownloadUrl rejects user:pass@ public host', isSafeDownloadUrl('https://user:pass@cdn.modrinth.com/mod.jar') === false);
  check('isSafeDownloadUrl rejects user@ forgecdn host', isSafeDownloadUrl('https://alice@mediafilez.forgecdn.net/files/1/a.jar') === false);
  check('isSafeDownloadUrl rejects :pass@ github host', isSafeDownloadUrl('https://:secret@github.com/a/b/releases/download/v1/x.jar') === false);
  check('isSafeDownloadUrl allows clean public Modrinth URL', isSafeDownloadUrl('https://cdn.modrinth.com/data/abc/mod.jar') === true);
  check('isSafeDownloadUrl allows clean ForgeCDN URL', isSafeDownloadUrl('https://mediafilez.forgecdn.net/files/123/mod.jar') === true);

  // 2. Content Updates: concurrency + loose hash-matched updates + rollback + ZIP magic check
  const contentRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-v1101-cu-'));
  try {
    fs.writeFileSync(path.join(contentRoot, 'server.properties'), 'level-name=world\n');
    fs.writeFileSync(path.join(contentRoot, 'fabric-server-launch.jar'), VALID_ZIP_BYTES);
    fs.mkdirSync(path.join(contentRoot, 'mods'), { recursive: true });
    fs.mkdirSync(path.join(contentRoot, 'world', 'datapacks'), { recursive: true });

    const manifestSeed = [];
    for (let i = 1; i <= 6; i++) {
      const fn = `mod-${i}.jar`;
      fs.writeFileSync(path.join(contentRoot, 'mods', fn), VALID_ZIP_BYTES);
      manifestSeed.push({ fileName: fn, kind: 'mod', source: 'modrinth', projectId: `proj-${i}`, versionId: 'v1' });
    }
    writeJsonList(contentRoot, 'observerlauncher-manifest.json', manifestSeed);

    let inFlight = 0;
    let maxInFlight = 0;
    const cu = await checkUpdates(contentRoot, {
      concurrency: 4,
      resolve: async (req) => {
        inFlight++;
        if (inFlight > maxInFlight) maxInFlight = inFlight;
        await new Promise(r => setTimeout(r, 25));
        inFlight--;
        return { versionId: 'v2', versionNumber: '2.0.0', filename: `${req.id}-2.0.jar`, url: `https://cdn.modrinth.com/${req.id}.jar` };
      }
    });
    check('checkUpdates parallelizes resolve calls', maxInFlight >= 2 && maxInFlight <= 4, `maxInFlight=${maxInFlight}`);
    check('checkUpdates preserves manifest item ordering', cu.ok && cu.items[0].fileName === 'mod-1.jar' && cu.items[5].fileName === 'mod-6.jar');

    // Add loose mod + loose datapack (not in manifest) and test applyUpdates + promotion + rollback
    fs.writeFileSync(path.join(contentRoot, 'mods', 'lithium-0.12.jar'), VALID_ZIP_BYTES);
    fs.writeFileSync(path.join(contentRoot, 'world', 'datapacks', 'terralith-2.4.zip'), VALID_ZIP_BYTES);

    const fakeHashLookup = async (looseList) => {
      const m = {};
      for (const it of looseList) {
        if (it.fileName === 'lithium-0.12.jar') m[it.fileName] = { projectId: 'lithium', versionId: 'v12', versionNumber: '0.12.0', source: 'modrinth' };
        if (it.fileName === 'terralith-2.4.zip') m[it.fileName] = { projectId: 'terralith', versionId: 'v24', versionNumber: '2.4.0', source: 'modrinth' };
      }
      return m;
    };

    const resolveLoose = async (req) => {
      if (req.id === 'lithium') return { versionId: 'v13', versionNumber: '0.13.0', filename: 'lithium-0.13.jar', url: 'https://cdn.modrinth.com/lithium-0.13.jar' };
      if (req.id === 'terralith') return { versionId: 'v25', versionNumber: '2.5.0', filename: 'terralith-2.5.zip', url: 'https://cdn.modrinth.com/terralith-2.5.zip' };
      return { versionId: 'v1', filename: `${req.id}.jar`, url: 'https://cdn.modrinth.com/same.jar' };
    };

    // First verify ZIP magic rejection leaves existing loose jar intact
    const badMagic = await applyUpdates(contentRoot, {
      names: ['lithium-0.12.jar'],
      lookupHashes: fakeHashLookup,
      resolve: resolveLoose,
      download: async (_url, dest) => { fs.writeFileSync(dest, '<html>not a jar</html>'); },
      verify: () => ({ ok: true }),
      verifyMagic: true,
    });
    check('applyUpdates rejects non-ZIP payload disguised as .jar', badMagic.updated.length === 0 && badMagic.errors.length === 1 && /ZIP\/JAR/i.test(badMagic.errors[0].error));
    check('failed magic check leaves original loose jar untouched', fs.existsSync(path.join(contentRoot, 'mods', 'lithium-0.12.jar')) && isZipArchiveFile(path.join(contentRoot, 'mods', 'lithium-0.12.jar')));

    // Now apply valid updates to both loose mod & loose datapack
    const goodLoose = await applyUpdates(contentRoot, {
      names: ['lithium-0.12.jar', 'terralith-2.4.zip'],
      lookupHashes: fakeHashLookup,
      resolve: resolveLoose,
      download: async (_url, dest) => { fs.writeFileSync(dest, VALID_ZIP_BYTES); },
      verify: () => ({ ok: true }),
      verifyMagic: true,
    });
    check('applyUpdates updates hash-matched loose mod & datapack', goodLoose.ok && goodLoose.updated.length === 2 && goodLoose.errors.length === 0, JSON.stringify(goodLoose));
    check('updated loose mod replaced on disk', fs.existsSync(path.join(contentRoot, 'mods', 'lithium-0.13.jar')) && !fs.existsSync(path.join(contentRoot, 'mods', 'lithium-0.12.jar')));
    check('updated loose datapack replaced on disk', fs.existsSync(path.join(contentRoot, 'world', 'datapacks', 'terralith-2.5.zip')) && !fs.existsSync(path.join(contentRoot, 'world', 'datapacks', 'terralith-2.4.zip')));

    const promotedManifest = readJsonList(contentRoot, 'observerlauncher-manifest.json');
    check('hash-matched loose mod promoted into manifest', !!promotedManifest.find(e => e.fileName === 'lithium-0.13.jar' && e.projectId === 'lithium' && e.versionId === 'v13'));
    check('hash-matched loose datapack promoted into manifest', !!promotedManifest.find(e => e.fileName === 'terralith-2.5.zip' && e.projectId === 'terralith' && e.versionId === 'v25'));

    // Rollback should restore original loose files and remove promoted manifest rows
    const rb = rollbackLastUpdate(contentRoot, goodLoose.sessionId);
    check('rollback restores promoted loose files', rb.ok && rb.rolledBackCount === 2);
    check('original loose mod restored on disk', fs.existsSync(path.join(contentRoot, 'mods', 'lithium-0.12.jar')) && !fs.existsSync(path.join(contentRoot, 'mods', 'lithium-0.13.jar')));
    const postRbManifest = readJsonList(contentRoot, 'observerlauncher-manifest.json');
    check('rollback removes promoted manifest rows', !postRbManifest.find(e => e.fileName === 'lithium-0.13.jar' || e.fileName === 'lithium-0.12.jar'));

    // Regression: Marketplace saves loader-specific kind ('fabric', 'forge', 'neoforge', 'quilt') in manifest.
    // contentFolder() MUST map them to 'mods', NEVER 'plugins' (fixes Fabric API updating into plugins/).
    check('contentFolder maps fabric/forge/neoforge/quilt to mods',
      contentFolder('fabric') === 'mods' &&
      contentFolder('forge') === 'mods' &&
      contentFolder('neoforge') === 'mods' &&
      contentFolder('quilt') === 'mods' &&
      contentFolder('datapack', 'myworld') === path.join('myworld', 'datapacks') &&
      contentFolder('plugin') === 'plugins');

    fs.writeFileSync(path.join(contentRoot, 'mods', 'fabric-api-0.100.jar'), VALID_ZIP_BYTES);
    writeJsonList(contentRoot, 'observerlauncher-manifest.json', [
      { fileName: 'fabric-api-0.100.jar', kind: 'fabric', source: 'modrinth', projectId: 'P7dR8mSH', versionId: 'v100' },
    ]);
    const fabUpd = await applyUpdates(contentRoot, {
      names: ['fabric-api-0.100.jar'],
      resolve: async () => ({ versionId: 'v101', versionNumber: '0.101.0', filename: 'fabric-api-0.101.jar', url: 'https://cdn.modrinth.com/fabric-api-0.101.jar' }),
      download: async (_url, dest) => { fs.writeFileSync(dest, VALID_ZIP_BYTES); },
      verify: () => ({ ok: true }),
      verifyMagic: true,
    });
    check('fabric kind manifest update lands in mods/ and never creates plugins/',
      fabUpd.ok && fabUpd.updated.length === 1 &&
      fs.existsSync(path.join(contentRoot, 'mods', 'fabric-api-0.101.jar')) &&
      !fs.existsSync(path.join(contentRoot, 'mods', 'fabric-api-0.100.jar')) &&
      !fs.existsSync(path.join(contentRoot, 'plugins', 'fabric-api-0.101.jar')));
  } finally {
    fs.rmSync(contentRoot, { recursive: true, force: true });
  }

  // 3. Atomic World Restore + Symlink Rejection
  const bkRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-v1101-bk-'));
  try {
    fs.mkdirSync(path.join(bkRoot, 'world', 'region'), { recursive: true });
    fs.writeFileSync(path.join(bkRoot, 'world', 'level.dat'), 'CURRENT-LEVEL');
    fs.writeFileSync(path.join(bkRoot, 'world', 'region', 'r.99.99.mca'), 'STALE-NEWER-CHUNK');
    fs.mkdirSync(path.join(bkRoot, 'observerlauncher-backups'), { recursive: true });

    // Symlink ZIP must be rejected
    const symlinkZip = path.join(bkRoot, 'observerlauncher-backups', 'world-backup-symlink.zip');
    fs.writeFileSync(symlinkZip, buildZip([
      { name: 'world/level.dat', data: 'OK' },
      { name: 'world/escape-link', data: '/etc/passwd', extAttrs: (0o120777 << 16) },
    ]));
    const symCheck = verifyBackupZipSafety(symlinkZip);
    check('verifyBackupZipSafety rejects ZIP containing Unix symlink', symCheck.ok === false && /symbolic link/i.test(symCheck.error), symCheck.error);

    // Clean backup ZIP
    const cleanZip = path.join(bkRoot, 'observerlauncher-backups', 'world-backup-clean.zip');
    fs.writeFileSync(cleanZip, buildZip([
      { name: 'world/level.dat', data: 'BACKUP-LEVEL' },
    ]));
    const cleanCheck = verifyBackupZipSafety(cleanZip);
    check('verifyBackupZipSafety accepts clean world backup ZIP', cleanCheck.ok === true && cleanCheck.topLevel.includes('world'));

    // Failed extraction must roll back existing world intact
    const failRestore = await restoreBackupSafe({
      destPath: bkRoot,
      zipPath: cleanZip,
      extractFn: async ({ destPath }) => {
        fs.mkdirSync(path.join(destPath, 'world'), { recursive: true });
        fs.writeFileSync(path.join(destPath, 'world', 'corrupt.tmp'), 'HALF-WRITTEN');
        return { ok: false, error: 'simulated disk full' };
      }
    });
    check('restoreBackupSafe rolls back on extraction failure', failRestore.ok === false && failRestore.rolledBack === true);
    check('original world restored intact after failed extraction',
      fs.readFileSync(path.join(bkRoot, 'world', 'level.dat'), 'utf8') === 'CURRENT-LEVEL' &&
      fs.existsSync(path.join(bkRoot, 'world', 'region', 'r.99.99.mca')) &&
      !fs.existsSync(path.join(bkRoot, 'world', 'corrupt.tmp')));

    // Successful extraction removes stale newer chunks and leaves no staging dir behind
    const okRestore = await restoreBackupSafe({
      destPath: bkRoot,
      zipPath: cleanZip,
      extractFn: async ({ destPath }) => {
        fs.mkdirSync(path.join(destPath, 'world'), { recursive: true });
        fs.writeFileSync(path.join(destPath, 'world', 'level.dat'), 'BACKUP-LEVEL');
        return { ok: true };
      }
    });
    check('restoreBackupSafe succeeds cleanly', okRestore.ok === true && okRestore.stagedCount === 1);
    check('atomic restore replaces world cleanly without stale chunks',
      fs.readFileSync(path.join(bkRoot, 'world', 'level.dat'), 'utf8') === 'BACKUP-LEVEL' &&
      !fs.existsSync(path.join(bkRoot, 'world', 'region', 'r.99.99.mca')));
    const leftoverStage = fs.readdirSync(bkRoot).some(n => n.startsWith('.observer-restore-stage-'));
    check('atomic restore cleans up temporary staging directory', !leftoverStage);
  } finally {
    fs.rmSync(bkRoot, { recursive: true, force: true });
  }

  // 4. Docker Export PumpkinMC + detectSoftware(files) bugfix
  check('TYPE_TO_SOFTWARE includes pumpkin', TYPE_TO_SOFTWARE.pumpkin === 'pumpkin');
  const pDf = dockerfile({ type: 'pumpkin', version: 'latest' });
  check('Pumpkin Dockerfile uses node:20-bookworm-slim', pDf.includes('FROM node:20-bookworm-slim'));
  check('Pumpkin Dockerfile has no eclipse-temurin JRE', !pDf.includes('eclipse-temurin'));
  check('Pumpkin Dockerfile installs zip unzip ca-certificates', pDf.includes('zip unzip ca-certificates') && !pDf.includes('nodejs npm'));
  const pReadme = readme({ type: 'pumpkin', version: 'latest' });
  check('Pumpkin Docker README documents PumpkinMC native runtime', pReadme.includes('PumpkinMC (Rust Native)') && pReadme.includes('without any Java runtime'));

  const intSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'integrations-handlers.js'), 'utf8');
  check('docker:export passes files object to detectSoftware(files)', intSrc.includes('detectSoftware(files)') && !intSrc.includes('detectSoftware(files.jar)'));

  // 5. Player Filter Chip Counts (i18n-safe DOM & renderer wiring)
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const filtersLine = html.split('\n').find(l => l.includes('class="player-filters"')) || '';
  const expectedFilters = ['online', 'offline', 'whitelist', 'banned', 'ops', 'all'];
  check('all 6 player filter chips wrap label in data-i18n span + .chip-count span',
    expectedFilters.every(f => filtersLine.includes(`data-player-filter="${f}"`) && filtersLine.includes('class="chip-label" data-i18n=') && filtersLine.includes('class="chip-count"')));
  check('no player filter button puts data-i18n directly on button element',
    !/data-player-filter="[^"]+"[^>]*data-i18n=/.test(filtersLine));

  const playersJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '03-players.js'), 'utf8');
  const countIdx = playersJs.indexOf('const filterCounts = {');
  const sigIdx = playersJs.indexOf('if(sig===lastPlayersSig)return;');
  check('renderPlayers updates filterCounts before lastPlayersSig early return', countIdx > 0 && sigIdx > countIdx);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
