// tests/v12-refactor.test.js — End-to-end unit & regression tests for ObserverLauncher v12.0.0
// Covers: yauzl/yazl streaming ZIP, smol-toml, comment-preserving yaml, Horizon removal,
// curated 30-tool MCP + player_action, Datapack duplicate detection, Resource Pack merge + SHA-1,
// Fabric client-only entrypoint detection, Issue #2 UX/EXDEV/metrics reset, and Player Inspector 3.0 snapshots.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-v12-'));
process.env.OBSERVER_DATA_DIR = path.join(tmpBase, 'data');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}

async function run() {
  // ===== 1. yauzl / yazl STREAMING ZIP & BACKUP RESTORE =====
  {
    const { createZipFromDirs, inspectZipEntries, extractZipSafe, mergeZips } = require('../src/main/jar-reader.js');
    const { verifyBackupZipSafetyAsync, restoreBackupSafe } = require('../src/main/backups.js');
    const srv = path.join(tmpBase, 'srv-zip');
    fs.mkdirSync(path.join(srv, 'world', 'region'), { recursive: true });
    fs.writeFileSync(path.join(srv, 'world', 'level.dat'), 'world-data-v1');
    fs.writeFileSync(path.join(srv, 'world', 'session.lock'), 'locked');
    fs.writeFileSync(path.join(srv, 'world', 'region', 'r.0.0.mca'), 'chunk-bytes');

    const backupZip = path.join(tmpBase, 'backup.zip');
    const cr = await createZipFromDirs(srv, ['world'], backupZip);
    check('yazl createZipFromDirs creates backup zip', cr.ok && fs.existsSync(backupZip) && cr.fileCount === 2, cr);

    const entries = await inspectZipEntries(backupZip);
    check('yauzl inspectZipEntries skips session.lock and reads entries', entries.length === 2 && !entries.some(e => e.fileName.includes('session.lock')), entries);

    const safe = await verifyBackupZipSafetyAsync(backupZip);
    check('verifyBackupZipSafetyAsync accepts clean yazl backup', safe.ok && safe.topLevel.includes('world'), safe);

    // Modify world then restore atomically using pure-JS yauzl extractZipSafe
    fs.writeFileSync(path.join(srv, 'world', 'level.dat'), 'corrupted-v2');
    const res = await restoreBackupSafe({ destPath: srv, zipPath: backupZip });
    check('restoreBackupSafe extracts via pure-JS yauzl and restores world', res.ok && fs.readFileSync(path.join(srv, 'world', 'level.dat'), 'utf8') === 'world-data-v1', res);

    // mergeZips test
    const rpA = path.join(tmpBase, 'rpA-src');
    const rpB = path.join(tmpBase, 'rpB-src');
    fs.mkdirSync(path.join(rpA, 'assets', 'test'), { recursive: true });
    fs.mkdirSync(path.join(rpB, 'assets', 'test'), { recursive: true });
    fs.writeFileSync(path.join(rpA, 'pack.mcmeta'), JSON.stringify({ pack: { pack_format: 46, description: 'Pack A' } }));
    fs.writeFileSync(path.join(rpA, 'assets', 'test', 'a.txt'), 'fromA');
    fs.writeFileSync(path.join(rpB, 'pack.mcmeta'), JSON.stringify({ pack: { pack_format: 64, description: 'Pack B' } }));
    fs.writeFileSync(path.join(rpB, 'assets', 'test', 'b.txt'), 'fromB');

    const zipA = path.join(tmpBase, 'rpA.zip');
    const zipB = path.join(tmpBase, 'rpB.zip');
    await createZipFromDirs(rpA, ['pack.mcmeta', 'assets'], zipA);
    await createZipFromDirs(rpB, ['pack.mcmeta', 'assets'], zipB);

    const merged = path.join(tmpBase, 'merged.zip');
    const mRes = await mergeZips([zipA, zipB], merged, { description: 'Merged Test RP' });
    check('mergeZips combines multiple packs cleanly', mRes.ok && mRes.entryCount === 3, mRes);

    const extDir = path.join(tmpBase, 'merged-out');
    const ex = await extractZipSafe(merged, extDir);
    check('extractZipSafe extracts merged pack with both files', ex.ok && fs.existsSync(path.join(extDir, 'assets', 'test', 'a.txt')) && fs.existsSync(path.join(extDir, 'assets', 'test', 'b.txt')), ex);
  }

  // ===== 2. COMMENT-PRESERVING YAML & DOCTOR CONFIG VALIDATION =====
  {
    const { validateYaml, getYamlValue, setYamlValue } = require('../src/main/yaml-config.js');
    const { validateServerConfigs } = require('../src/mcp/doctor.js');
    const sampleYml = [
      '# Important Paper global config comment',
      'proxies:',
      '  velocity:',
      '    # Keep forwarding secret safe',
      '    enabled: false',
      '    online-mode: true',
    ].join('\n') + '\n';

    check('validateYaml accepts valid YAML', validateYaml(sampleYml).ok === true);
    check('validateYaml rejects broken YAML', validateYaml('proxies:\n  velocity: [\n').ok === false);
    check('getYamlValue reads nested key', getYamlValue(sampleYml, ['proxies', 'velocity', 'enabled']) === false);

    const edited = setYamlValue(sampleYml, ['proxies', 'velocity', 'enabled'], true);
    check('setYamlValue updates nested value and preserves comments',
      edited.ok &&
      edited.content.includes('# Important Paper global config comment') &&
      edited.content.includes('# Keep forwarding secret safe') &&
      getYamlValue(edited.content, ['proxies', 'velocity', 'enabled']) === true,
      edited
    );

    const ymlSrv = path.join(tmpBase, 'srv-yml');
    fs.mkdirSync(path.join(ymlSrv, 'config'), { recursive: true });
    fs.writeFileSync(path.join(ymlSrv, 'config', 'paper-global.yml'), 'proxies:\n  velocity: [unclosed\n');
    const cfgChecks = validateServerConfigs(ymlSrv);
    check('doctor validateServerConfigs catches invalid paper-global.yml', cfgChecks.some(c => c.level === 'error' && c.id.includes('paper-global.yml')), cfgChecks);
  }

  // ===== 3. HORIZON RE-INTEGRATION (v15.0.0) =====
  {
    const root = path.join(__dirname, '..');
    check('horizon adapter present (restored in v15.0.0)', fs.existsSync(path.join(root, 'src', 'main', 'adapters', 'horizon.js')));
    check('horizon-config present (restored in v15.0.0)', fs.existsSync(path.join(root, 'src', 'main', 'horizon-config.js')));
    check('horizon-prepare present (restored in v15.0.0)', fs.existsSync(path.join(root, 'src', 'main', 'horizon-prepare.js')));
    check('horizon.png present (restored in v15.0.0)', fs.existsSync(path.join(root, 'src', 'renderer', 'assets', 'software', 'horizon.png')));
  }

  // ===== 4. CURATED 30-TOOL MCP + UNIFIED player_action =====
  {
    const { TOOLS, getTool } = require('../src/mcp/tools.js');
    check('MCP curated to exactly 30 tools', TOOLS.length === 30, TOOLS.length);
    const pa = getTool('player_action');
    check('player_action registered in MCP', !!pa && pa.risk === 'write');
    const srvP = path.join(tmpBase, 'srv-pa');
    fs.mkdirSync(srvP, { recursive: true });
    const ctxP = { currentServerPath: srvP, serverProcess: null };
    const rAdd = await pa.handler(ctxP, { action: 'whitelist_add', name: 'Steve' });
    const wl = rAdd?.result?.files?.whitelist || rAdd?.files?.whitelist || [];
    check('player_action whitelist_add works offline', rAdd.ok && wl.some(w => w.name === 'Steve'), rAdd);
    const rBad = await pa.handler(ctxP, { action: 'bogus', name: 'Steve' });
    check('player_action rejects unknown action', rBad.ok === false);
  }

  // ===== 5. DATAPACK DUPLICATE NAMESPACE & RESOURCE PACK SHA-1 HELPER =====
  {
    const { createZipFromDirs } = require('../src/main/jar-reader.js');
    const { scanDatapackDuplicates } = require('../src/main/content-ops.js');
    const { buildServerResourcePack } = require('../src/main/resource-pack.js');

    const srvDp = path.join(tmpBase, 'srv-dp');
    const dpDir = path.join(srvDp, 'world', 'datapacks');
    fs.mkdirSync(path.join(dpDir, 'true-ending-overhaul', 'data', 'true_ending', 'function'), { recursive: true });
    fs.writeFileSync(path.join(dpDir, 'true-ending-overhaul', 'data', 'true_ending', 'function', 'tick.mcfunction'), '# tick v2');
    fs.writeFileSync(path.join(dpDir, 'true-ending-overhaul', 'pack.mcmeta'), '{"pack":{"pack_format":61,"description":"Overhaul"}}');

    const zipStage = path.join(tmpBase, 'dp-zip-stage');
    fs.mkdirSync(path.join(zipStage, 'data', 'true_ending', 'function'), { recursive: true });
    fs.writeFileSync(path.join(zipStage, 'data', 'true_ending', 'function', 'tick.mcfunction'), '# tick');
    fs.writeFileSync(path.join(zipStage, 'pack.mcmeta'), '{"pack":{"pack_format":61,"description":"Old Zip"}}');
    await createZipFromDirs(zipStage, ['pack.mcmeta', 'data'], path.join(dpDir, 'true-ending-old.zip'));

    // Add two disjoint add-on datapacks sharing `nova_structures` (like Dungeons & Taverns + DnT Overhaul) -> MUST NOT trigger false positives!
    const dntA = path.join(tmpBase, 'dnt-a');
    fs.mkdirSync(path.join(dntA, 'data', 'nova_structures', 'worldgen', 'structure'), { recursive: true });
    fs.mkdirSync(path.join(dntA, 'data', 'nova_structures', 'tags', 'worldgen'), { recursive: true });
    fs.writeFileSync(path.join(dntA, 'data', 'nova_structures', 'worldgen', 'structure', 'ancient_city.json'), '{}');
    fs.writeFileSync(path.join(dntA, 'data', 'nova_structures', 'worldgen', 'structure', 'extra_a.json'), '{}');
    fs.writeFileSync(path.join(dntA, 'data', 'nova_structures', 'worldgen', 'structure', 'shared_util.json'), '{}');
    fs.writeFileSync(path.join(dntA, 'data', 'nova_structures', 'tags', 'worldgen', 'all.json'), '{"values":[]}');
    await createZipFromDirs(dntA, ['data'], path.join(dpDir, 'DnT-Ancient-City.zip'));

    const dntB = path.join(tmpBase, 'dnt-b');
    fs.mkdirSync(path.join(dntB, 'data', 'nova_structures', 'worldgen', 'structure'), { recursive: true });
    fs.mkdirSync(path.join(dntB, 'data', 'nova_structures', 'tags', 'worldgen'), { recursive: true });
    fs.writeFileSync(path.join(dntB, 'data', 'nova_structures', 'worldgen', 'structure', 'ocean_monument.json'), '{}');
    fs.writeFileSync(path.join(dntB, 'data', 'nova_structures', 'worldgen', 'structure', 'extra_b.json'), '{}');
    fs.writeFileSync(path.join(dntB, 'data', 'nova_structures', 'worldgen', 'structure', 'shared_util.json'), '{}');
    fs.writeFileSync(path.join(dntB, 'data', 'nova_structures', 'tags', 'worldgen', 'all.json'), '{"values":[]}');
    await createZipFromDirs(dntB, ['data'], path.join(dpDir, 'DnT-Ocean-Monument.zip'));

    const dupScan = scanDatapackDuplicates(srvDp);
    check('scanDatapackDuplicates flags true duplicate file overlap (zip vs folder) and ignores disjoint nova_structures add-ons',
      dupScan.ok && dupScan.duplicates.length === 1 && dupScan.duplicates[0].namespace === 'true_ending',
      dupScan.duplicates
    );
    check('scanDatapackDuplicates suggests disabling the .zip over the folder',
      dupScan.duplicates[0]?.suggestedDisable === 'true-ending-old.zip',
      dupScan.duplicates[0]
    );

    // Resource pack merge + SHA-1 + server.properties sync
    fs.writeFileSync(path.join(srvDp, 'server.properties'), 'motd=Test SMP\nserver-port=25565\n');
    const rpRes = await buildServerResourcePack(srvDp, {
      zipPaths: [path.join(tmpBase, 'rpA.zip'), path.join(tmpBase, 'rpB.zip')],
      outputName: 'KagSMP-Combined.zip',
      downloadUrl: 'https://example.com/KagSMP-Combined.zip',
      prompt: 'Custom boss music',
      required: true,
      instId: 'v12-test',
    });
    const expectedSha = crypto.createHash('sha1').update(fs.readFileSync(rpRes.outputPath)).digest('hex');
    check('buildServerResourcePack merges, computes exact SHA-1, and updates server.properties',
      rpRes.ok &&
      rpRes.merged === true &&
      rpRes.sha1 === expectedSha &&
      rpRes.propertiesUpdated === true &&
      rpRes.files.properties['resource-pack'] === 'https://example.com/KagSMP-Combined.zip' &&
      rpRes.files.properties['resource-pack-sha1'] === expectedSha &&
      rpRes.files.properties['require-resource-pack'] === 'true',
      rpRes
    );
  }

  // ===== 6. FABRIC CLIENT-ONLY ENTRYPOINT & 26.3 MANIFEST DETECTION =====
  {
    const { classifyJar, parseManifestMf } = require('../src/main/mod-metadata.js');
    const clientOnlyJson = JSON.stringify({
      schemaVersion: 1,
      id: 'client_hud_mod',
      version: '1.0.0',
      entrypoints: { client: ['com.example.ClientHud'] },
    });
    const cls = classifyJar((p) => p === 'fabric.mod.json' ? { ok: true, content: clientOnlyJson } : { ok: false }, 'client-hud-26.3.jar');
    check('classifyJar flags Fabric mod with only client entrypoint as client-only', cls.env === 'client-only', cls.env);

    const mf = parseManifestMf('Implementation-Title: TestMod\nImplementation-Version: 2.0\nMinecraft-Version: 26.3\n');
    check('parseManifestMf recognizes MC 26.3 calendar version', mf.mcVersionRange === '26.3', mf);
  }

  // ===== 7. ISSUE #2: EXDEV CHECK, INSTANT LOCALE, METRICS RESET =====
  {
    const { checkFolderMoveSafety } = require('../src/main/instances-handlers.js');
    const mvSame = checkFolderMoveSafety(tmpBase, path.join(tmpBase, 'sub'));
    check('checkFolderMoveSafety detects same-drive move as non-EXDEV', mvSame.ok && mvSame.crossDrive === false, mvSame);
    if (process.platform === 'win32') {
      const mvDiff = checkFolderMoveSafety('C:\\Servers\\A', 'D:\\Servers\\A');
      check('checkFolderMoveSafety warns on Windows cross-drive C: -> D:', mvDiff.ok && mvDiff.crossDrive === true && mvDiff.warnings.some(w => /EXDEV/i.test(w)), mvDiff);
    }
    const shellJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '08-shell.js'), 'utf8');
    check('08-shell.js applies #languageSelect immediately on change', /#languageSelect'\)\?\.addEventListener\('change'/.test(shellJs));
    check('08-shell.js listens to onMetricsReset', shellJs.includes('onMetricsReset'));
  }

  // ===== 8. PLAYER INSPECTOR 3.0 SNAPSHOTS & DIFF =====
  {
    const snaps = require('../src/main/player-snapshots.js');
    const before = snaps.buildSnapshotPayload({
      inventory: [
        { slot: 0, id: 'minecraft:netherite_sword', count: 1 },
        { slot: 1, id: 'minecraft:golden_apple', count: 16 },
        { slot: 2, id: 'minecraft:torch', count: 32 },
      ],
      armor: [{ slot: 103, id: 'minecraft:netherite_helmet', count: 1 }],
      offhand: { id: 'minecraft:totem_of_undying', count: 1 },
    }, { uuid: '00000000-0000-0000-0000-000000000001', name: 'Steve', label: 'Before Boss' });

    const after = snaps.buildSnapshotPayload({
      inventory: [
        { slot: 0, id: 'minecraft:netherite_sword', count: 1 },
        { slot: 1, id: 'minecraft:golden_apple', count: 10 },
        { slot: 3, id: 'minecraft:nether_star', count: 1 },
      ],
      armor: [{ slot: 103, id: 'minecraft:netherite_helmet', count: 1 }],
      offhand: null,
    }, { uuid: '00000000-0000-0000-0000-000000000001', name: 'Steve', label: 'After Boss' });

    const diff = snaps.diffSnapshots(before, after);
    check('diffSnapshots detects lost torch + lost offhand totem', diff.removed.length === 2, diff.removed);
    check('diffSnapshots detects gained nether_star', diff.added.length === 1 && diff.added[0].id === 'minecraft:nether_star', diff.added);
    check('diffSnapshots detects golden_apple count change 16 -> 10', diff.changed.length === 1 && diff.changed[0].beforeCount === 16 && diff.changed[0].afterCount === 10, diff.changed);
    check('mcSlotSelector maps hotbar/inv/armor/offhand accurately',
      snaps.mcSlotSelector(0) === 'hotbar.0' &&
      snaps.mcSlotSelector(9) === 'inventory.0' &&
      snaps.mcSlotSelector(103) === 'armor.head' &&
      snaps.mcSlotSelector(-106) === 'weapon.offhand'
    );
  }

  // ===== 9. SKIN MODS (FABRICTAILOR NBT, SKINSRESTORER MOD .urlskin, SUIRANOIL) & 3D ARMOR URLS =====
  {
    const sr = require('../src/main/skinsrestorer.js');
    const zlib = require('zlib');
    const nbt = require('prismarine-nbt');
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(120, 1)]);
    const mockFetch = async () => ({ ok: true, status: 200, headers: { get: () => String(fakePng.length) }, arrayBuffer: async () => fakePng });
    const mockOpts = { fetchFn: mockFetch };

    // 9a. SkinsRestorer Mod (config/skinsrestorer/) with .urlskin + CAPE
    const srModRoot = path.join(tmpBase, 'srv-srmod');
    fs.mkdirSync(path.join(srModRoot, 'config', 'skinsrestorer', 'players'), { recursive: true });
    fs.mkdirSync(path.join(srModRoot, 'config', 'skinsrestorer', 'skins'), { recursive: true });
    const pUuid = '736fc3a2-9149-3f28-aa1b-63ea44324478';
    const axoUrl = 'skinsrestorer-axolotl://v2/testSkinId123';
    const urlHash = crypto.createHash('sha256').update(axoUrl).digest('hex');
    const texJson = Buffer.from(JSON.stringify({
      textures: {
        SKIN: { url: 'https://textures.minecraft.net/texture/abc123', metadata: { model: 'slim' } },
        CAPE: { url: 'https://textures.minecraft.net/texture/cape999' },
      },
    })).toString('base64');
    fs.writeFileSync(path.join(srModRoot, 'config', 'skinsrestorer', 'players', `${pUuid}.player`), JSON.stringify({
      uniqueId: pUuid,
      skinIdentifier: { identifier: axoUrl, skinVariant: 'SLIM', type: 'URL' },
    }));
    fs.writeFileSync(path.join(srModRoot, 'config', 'skinsrestorer', 'skins', `${urlHash}_SLIM.urlskin`), JSON.stringify({
      url: axoUrl,
      value: texJson,
    }));
    const srRes = await sr.resolveServerModSkin(srModRoot, pUuid, 'TestPlayer', mockOpts);
    check('SkinsRestorer Mod (config/skinsrestorer .urlskin) resolves slim skin + cape',
      srRes.ok && srRes.source === 'skinsrestorer' && srRes.model === 'slim' && !!srRes.dataUri && !!srRes.capeDataUri,
      srRes
    );

    // 9b. FabricTailor NBT takes priority over SkinsRestorer when present in player .dat
    const pdDir = path.join(srModRoot, 'world', 'players', 'data');
    fs.mkdirSync(pdDir, { recursive: true });
    const ftTex = Buffer.from(JSON.stringify({
      textures: { SKIN: { url: 'https://textures.minecraft.net/texture/ftSkin777' } },
    })).toString('base64');
    const datTree = {
      type: 'compound',
      name: '',
      value: {
        'fabrictailor:skin_data': {
          type: 'compound',
          value: { value: { type: 'string', value: ftTex } },
        },
      },
    };
    fs.writeFileSync(path.join(pdDir, `${pUuid}.dat`), zlib.gzipSync(nbt.writeUncompressed(datTree)));
    const ftRes = await sr.resolveServerModSkin(srModRoot, pUuid, 'TestPlayer', mockOpts);
    check('FabricTailor NBT (fabrictailor:skin_data) resolves and takes priority',
      ftRes.ok && ftRes.source === 'fabrictailor' && ftRes.model === 'classic' && !!ftRes.dataUri,
      ftRes
    );

    // 9c. Suiranoil SkinRestorer JSON storage
    const suiRoot = path.join(tmpBase, 'srv-sui');
    fs.mkdirSync(path.join(suiRoot, 'world', 'skinrestorer'), { recursive: true });
    fs.writeFileSync(path.join(suiRoot, 'world', 'skinrestorer', 'skin_storage.json'), JSON.stringify({
      [pUuid]: { value: texJson },
    }));
    const suiRes = await sr.resolveServerModSkin(suiRoot, pUuid, 'TestPlayer', mockOpts);
    check('Suiranoil SkinRestorer (world/skinrestorer/skin_storage.json) resolves',
      suiRes.ok && suiRes.source === 'skinrestorer' && suiRes.model === 'slim',
      suiRes
    );

    // 9d. stage3d.entry.js uses exact tex://auto/ armor/item URLs & 3D shield
    const stageSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', 'players', 'stage3d.entry.js'), 'utf8');
    check('stage3d uses tex://auto/ prefix for armor and items',
      stageSrc.includes('tex://auto/${kind}/') &&
      (stageSrc.includes('tex://auto/item/') || stageSrc.includes("rawblock' : 'rawitem'")) &&
      stageSrc.includes('tex://auto/itemmod/') &&
      stageSrc.includes('armormodlegs')
    );
    check('stage3d aligns head armor, eliminates Z-fighting, supports enchant glint, Armor Trims, 3D voxel items, and 3D shield',
      (stageSrc.includes('[0, 4.15, 0]') || stageSrc.includes('[0, 4, 0]')) &&
      stageSrc.includes('buildShieldGroup') &&
      stageSrc.includes('isItemEnchanted') &&
      stageSrc.includes('buildExtrudedItemMesh') &&
      stageSrc.includes('TRIM_PALETTES') &&
      stageSrc.includes('LessEqualDepth')
    );
  }

  try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch {}
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
