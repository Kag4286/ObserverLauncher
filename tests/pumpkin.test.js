const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { listVersions, fetchVersions, getPumpkinPlatform, resolve } = require('../src/main/adapters/pumpkin.js');
const {
  getDefaultPumpkinToml,
  parsePumpkinToml,
  syncPumpkinTomlToProperties,
  syncPropertiesToPumpkinToml,
} = require('../src/main/pumpkin-config.js');
const { serverFiles, detectSoftware } = require('../src/main/server-files.js');
const { detectServerTarget } = require('../src/main/server-compat.js');
const { RESOLVERS } = require('../src/main/wizard.js');

let pass = 0;
function ck(name, condition) {
  assert(condition, name);
  pass++;
  console.log(`PASS ${name}`);
}

(async () => {
  // 1. Adapter & Platform Resolution
  const versions = listVersions();
  ck('listVersions returns array of versions', Array.isArray(versions) && versions.length > 0);
  ck('latest version is latest or semver', versions[0] === 'latest' || /^v?\d+/.test(versions[0]));

  const winPlatform = getPumpkinPlatform({ platform: 'win32', arch: 'x64' });
  ck('win32 x64 resolves to pumpkin-X64-Windows.exe', winPlatform.assetName === 'pumpkin-X64-Windows.exe');

  const linuxPlatform = getPumpkinPlatform({ platform: 'linux', arch: 'x64' });
  ck('linux x64 resolves to pumpkin-X64-Linux', linuxPlatform.assetName === 'pumpkin-X64-Linux');

  const macArmPlatform = getPumpkinPlatform({ platform: 'darwin', arch: 'arm64' });
  ck('darwin arm64 resolves to pumpkin-ARM64-macOS', macArmPlatform.supported && macArmPlatform.assetName === 'pumpkin-ARM64-macOS');

  const macIntelPlatform = getPumpkinPlatform({ platform: 'darwin', arch: 'x64' });
  ck('darwin x64 (Intel macOS) explicitly unsupported in Pumpkin 0.3.0+', macIntelPlatform.supported === false && /Intel macOS/i.test(macIntelPlatform.unsupportedReason || ''));

  const resolvedCurrent = await resolve();
  ck('resolve() returns url, name, version', resolvedCurrent.url && resolvedCurrent.name && resolvedCurrent.version);
  ck('resolve() returns urls array restricted to official GitHub (no ghfast.top)', Array.isArray(resolvedCurrent.urls) && resolvedCurrent.urls.length >= 1 && resolvedCurrent.urls.every(u => u.startsWith('https://github.com/')));
  ck('resolve() name matches platform binary', process.platform === 'win32' ? resolvedCurrent.name.endsWith('.exe') : !resolvedCurrent.name.endsWith('.exe'));

  const resolved021 = await resolve('0.2.1');
  ck('resolve("0.2.1") maps to tag 0.2.1+26.3-26.51', resolved021.version.includes('0.2.1'));
  ck('resolve("0.2.1") excludes untrusted ghfast.top mirror', resolved021.urls.every(u => !u.includes('ghfast.top')));

  const resolved022 = await resolve('0.2.2');
  ck('resolve("0.2.2") maps to 0.2.2 release', resolved022.version.includes('0.2.2'));
  const fetched = await fetchVersions();
  ck('fetchVersions returns 0.2.2 or newer first', fetched[0] === '0.2.2' || fetched.includes('0.2.2'));

  // RESOLVERS integration check
  ck('RESOLVERS.pumpkin is a function', typeof RESOLVERS.pumpkin === 'function');
  const wizardResolved = await RESOLVERS.pumpkin('0.2.1');
  ck('RESOLVERS.pumpkin returns url and name', Boolean(wizardResolved.url && wizardResolved.name));

  // 2. TOML Generation & Parsing (Pumpkin 0.3.0+26.4-26.70 defaults)
  const defaultToml = getDefaultPumpkinToml();
  ck('default Pumpkin.toml contains [networking.java]', defaultToml.includes('[networking.java]'));
  ck('default Pumpkin.toml sets port 25565', defaultToml.includes('0.0.0.0:25565'));
  ck('default Pumpkin.toml sets chunk type to pump', defaultToml.includes('type = "pump"'));
  ck('default Pumpkin.toml contains default_level_name', defaultToml.includes('default_level_name = "world"'));

  const bedrockToml = syncPropertiesToPumpkinToml(defaultToml, { 'pumpkin.bedrock-enabled': 'true', 'pumpkin.bedrock-port': '19132' });
  ck('syncPropertiesToPumpkinToml writes [networking.bedrock.nethernet]', bedrockToml.includes('[networking.bedrock.nethernet]') && bedrockToml.includes('0.0.0.0:19132'));

  const parsed = parsePumpkinToml(defaultToml);
  ck('parsePumpkinToml reads address', (parsed.address || parsed['networking.java']?.address) === '0.0.0.0:25565');
  ck('parsePumpkinToml reads max_players', (parsed.max_players || parsed['networking.java']?.max_players) === 1000);
  ck('parsePumpkinToml reads online_mode', (parsed.online_mode ?? parsed['networking.java']?.online_mode) === true);

  // 3. TOML <-> Properties Synchronization
  const props = syncPumpkinTomlToProperties(defaultToml);
  ck('syncPumpkinTomlToProperties extracts server-port', props['server-port'] === '25565');
  ck('syncPumpkinTomlToProperties extracts max-players', props['max-players'] === '1000');
  ck('syncPumpkinTomlToProperties extracts online-mode', props['online-mode'] === 'true');
  ck('syncPumpkinTomlToProperties extracts level-name', props['level-name'] === 'world');
  ck('syncPumpkinTomlToProperties populates pvp', props['pvp'] === 'true');
  ck('syncPumpkinTomlToProperties populates gamemode', props['gamemode'] === 'survival');
  ck('syncPumpkinTomlToProperties populates difficulty', props['difficulty'] === 'normal');
  ck('syncPumpkinTomlToProperties populates allow-nether', props['allow-nether'] === 'true');
  ck('syncPumpkinTomlToProperties populates spawn-protection', props['spawn-protection'] === '16');

  const updatedToml = syncPropertiesToPumpkinToml(defaultToml, {
    'server-port': '25577',
    'max-players': '50',
    'online-mode': 'false',
    motd: 'A Pumpkin Server in Rust',
    difficulty: 'hard',
    gamemode: 'creative',
    pvp: 'false',
    'allow-nether': 'false',
    'white-list': 'true',
    'spawn-protection': '32',
    'view-distance': '16',
    'level-name': 'myworld',
  });
  ck('syncPropertiesToPumpkinToml updates port to 25577', updatedToml.includes('0.0.0.0:25577'));
  ck('syncPropertiesToPumpkinToml updates max_players to 50', updatedToml.includes('max_players = 50'));
  ck('syncPropertiesToPumpkinToml updates online_mode to false', updatedToml.includes('online_mode = false'));
  ck('syncPropertiesToPumpkinToml updates motd', updatedToml.includes('A Pumpkin Server in Rust'));
  ck('syncPropertiesToPumpkinToml updates view_distance', updatedToml.includes('view_distance = 16'));
  ck('syncPropertiesToPumpkinToml updates default_level_name', updatedToml.includes('default_level_name = "myworld"'));
  ck('syncPropertiesToPumpkinToml updates default_difficulty', updatedToml.includes('default_difficulty = "Hard"'));
  ck('syncPropertiesToPumpkinToml updates default_gamemode', updatedToml.includes('default_gamemode = "Creative"'));
  ck('syncPropertiesToPumpkinToml updates pvp.enabled to false', updatedToml.includes('enabled = false'));
  ck('syncPropertiesToPumpkinToml updates allow_nether to false', updatedToml.includes('allow_nether = false'));
  ck('syncPropertiesToPumpkinToml updates white_list to true', updatedToml.includes('white_list = true'));
  ck('syncPropertiesToPumpkinToml updates spawn_protection to 32', updatedToml.includes('spawn_protection = 32'));

  // 4. Server files detection
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-test-'));
  try {
    const binName = process.platform === 'win32' ? 'pumpkin.exe' : 'pumpkin';
    fs.writeFileSync(path.join(tmpDir, binName), 'binary-dummy');
    fs.writeFileSync(path.join(tmpDir, 'Pumpkin.toml'), defaultToml);

    const sf = serverFiles(tmpDir);
    ck('serverFiles detects nativeBinary', sf.nativeBinary === binName);
    ck('serverFiles marks engineType as native', sf.engineType === 'native');
    ck('serverFiles marks target.software as pumpkin', sf.target.software === 'pumpkin');
    ck('serverFiles populates properties from Pumpkin.toml', sf.properties['server-port'] === '25565');
    ck('detectSoftware returns pumpkin', detectSoftware(sf) === 'pumpkin');
    const dt = detectServerTarget(tmpDir, sf);
    ck('detectServerTarget detects loader as pumpkin', dt.loader === 'pumpkin');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 5. Pumpkin World Map & LZ4 chunk decoding
  const { decompressLz4, readBiomes } = require('../src/main/worldmap.js');
  const dummyStr = 'Hello Pumpkin World Map!';
  const dummyBuf = Buffer.from(dummyStr, 'utf8');
  const lz4Header = Buffer.alloc(21);
  lz4Header.write('LZ4Block', 0, 8, 'ascii');
  lz4Header.writeUInt8(0x10, 8); // raw uncompressed
  lz4Header.writeUInt32LE(dummyBuf.length, 9);
  lz4Header.writeUInt32LE(dummyBuf.length, 13);
  lz4Header.writeUInt32LE(0, 17);
  const syntheticStream = Buffer.concat([lz4Header, dummyBuf]);
  const decompressedRaw = decompressLz4(syntheticStream);
  ck('decompressLz4 extracts uncompressed block', decompressedRaw.toString('utf8') === dummyStr);

  const livePumpkin = 'C:\\Users\\PC\\Downloads\\PumpkinMC';
  if (fs.existsSync(path.join(livePumpkin, 'world', 'dimensions', 'minecraft', 'overworld', 'region'))) {
    const liveBiomes = await readBiomes(livePumpkin, 'world', 'overworld', { cx0: -5, cz0: 100, cx1: 5, cz1: 110 });
    ck('readBiomes successfully parses live Pumpkin LZ4 chunks', Array.isArray(liveBiomes.biomes) && liveBiomes.biomes.length > 0);
  }

  // 6. Pumpkin data/ Subdirectory & Player Resolution
  const pumpkinPlayerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-player-test-'));
  try {
    fs.mkdirSync(path.join(pumpkinPlayerDir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(pumpkinPlayerDir, 'world', 'players', 'data'), { recursive: true });
    fs.writeFileSync(path.join(pumpkinPlayerDir, 'Pumpkin.toml'), defaultToml);
    fs.writeFileSync(path.join(pumpkinPlayerDir, 'data', 'usercache.json'), JSON.stringify([
      { name: 'PumpkinPlayer', uuid: '11111111-2222-3333-4444-555555555555' }
    ]));
    fs.writeFileSync(path.join(pumpkinPlayerDir, 'data', 'ops.json'), JSON.stringify([
      { name: 'PumpkinPlayer', uuid: '11111111-2222-3333-4444-555555555555', level: 4 }
    ]));
    const { writeJsonList, readJsonList } = require('../src/main/fs-utils.js');
    writeJsonList(pumpkinPlayerDir, 'whitelist.json', [{ name: 'PumpkinPlayer', uuid: '11111111-2222-3333-4444-555555555555' }]);
    ck('writeJsonList writes to data/ for Pumpkin server', fs.existsSync(path.join(pumpkinPlayerDir, 'data', 'whitelist.json')));

    const sf = serverFiles(pumpkinPlayerDir);
    ck('serverFiles resolves usercache from data/usercache.json', sf.knownPlayers.length === 1 && sf.knownPlayers[0].name === 'PumpkinPlayer');
    ck('serverFiles resolves ops from data/ops.json', sf.ops.length === 1 && sf.ops[0].name === 'PumpkinPlayer');
    ck('serverFiles resolves whitelist from data/whitelist.json', sf.whitelist.length === 1 && sf.whitelist[0].name === 'PumpkinPlayer');

    const { readPlayers } = require('../src/main/worldmap.js');
    // Offline player fallback when .dat file exists
    fs.writeFileSync(path.join(pumpkinPlayerDir, 'world', 'players', 'data', '99999999-8888-7777-6666-555555555555.dat'), 'dummy');
    const sfFallback = serverFiles(pumpkinPlayerDir);
    ck('serverFiles fallback lists un-cached players from players/data/', sfFallback.knownPlayers.some(p => p.uuid === '99999999-8888-7777-6666-555555555555'));
  } finally {
    fs.rmSync(pumpkinPlayerDir, { recursive: true, force: true });
  }

  // 7. Pumpkin TPS and MSPT Parsing
  {
    const { parseServerLine } = require('../src/main/server-files.js');
    const live = { tps: null, mspt: null, players: [] };
    let sent = false;
    parseServerLine('18:01:16 INFO TPS: 20.00 MSPT: 0.15ms', live, () => { sent = true; });
    ck('parseServerLine parses Pumpkin TPS', live.tps === 20);
    ck('parseServerLine parses Pumpkin MSPT', live.mspt === 0.15);
  }

  // 8. Pumpkin WASM plugins & encryption invariant (upstream 0.2.2+ / master maintenance)
  {
    const wasmDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-wasm-test-'));
    try {
      fs.mkdirSync(path.join(wasmDir, 'plugins'), { recursive: true });
      fs.writeFileSync(path.join(wasmDir, 'pumpkin.toml'), defaultToml);
      fs.writeFileSync(path.join(wasmDir, 'plugins', 'my-plugin.wasm'), Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
      const { scanContentConflicts } = require('../src/main/content-conflicts.js');
      const scan = await scanContentConflicts(wasmDir);
      ck('scanContentConflicts does not misflag Pumpkin .wasm plugins as corrupt-jar', !scan.issues.some(i => i.type === 'corrupt-jar'));

      const encBroken = defaultToml.replace('encryption = true', 'encryption = false');
      const fixedToml = syncPropertiesToPumpkinToml(encBroken, { 'online-mode': 'true' });
      ck('syncPropertiesToPumpkinToml enforces encryption=true when online-mode=true', /encryption\s*=\s*true/.test(fixedToml));
    } finally {
      fs.rmSync(wasmDir, { recursive: true, force: true });
    }
  }

  console.log(`\n${pass} passed, 0 failed`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
