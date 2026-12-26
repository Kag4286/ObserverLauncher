const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  REQUIRED_PREPARED_FILES,
  readTargetMcVersion,
  hasHorizonResources,
} = require('../src/main/horizon-prepare.js');
const { getDefaultHorizonToml } = require('../src/main/horizon-config.js');
const { serverFiles, detectSoftware } = require('../src/main/server-files.js');
const { detectServerTarget } = require('../src/main/server-compat.js');
const { RESOLVERS } = require('../src/main/wizard.js');

let pass = 0;
function ck(name, cond) {
  assert(cond, name);
  pass++;
  console.log(`PASS ${name}`);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'horizon-lifecycle-test-'));
try {
  // 1. RESOLVERS registration
  ck('RESOLVERS.horizon is registered', typeof RESOLVERS.horizon === 'function');

  // 2. Dynamic target MC version from research-lock.json
  ck('readTargetMcVersion falls back when no lock file', readTargetMcVersion(tmpDir) === '26.3');
  fs.writeFileSync(path.join(tmpDir, 'research-lock.json'), JSON.stringify({
    minecraft: { version: '26.4.1', manifest_url: 'https://piston-meta.mojang.com/v1/packages/abc/26.4.1.json' },
  }));
  ck('readTargetMcVersion reads dynamic 26.4.1 from research-lock.json', readTargetMcVersion(tmpDir) === '26.4.1');

  // 3. Prepared resource completeness check
  ck('hasHorizonResources returns false before resources exist', !hasHorizonResources(tmpDir));
  const resDir = path.join(tmpDir, 'resources');
  fs.mkdirSync(resDir, { recursive: true });
  fs.writeFileSync(path.join(resDir, 'blocks.json'), '{}');
  ck('hasHorizonResources returns false when only partial files exist', !hasHorizonResources(tmpDir));
  for (const rel of REQUIRED_PREPARED_FILES) {
    const full = path.join(resDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '{}');
  }
  fs.mkdirSync(path.join(resDir, 'assets', 'minecraft', 'font'), { recursive: true });
  fs.writeFileSync(path.join(resDir, 'assets', 'minecraft', 'font', 'default.json'), '{}');
  fs.mkdirSync(path.join(resDir, 'assets', 'minecraft', 'textures'), { recursive: true });
  fs.writeFileSync(path.join(resDir, 'assets', 'minecraft', 'textures', 'atlas.png'), 'x');
  ck('hasHorizonResources returns true when all required prepared files exist', hasHorizonResources(tmpDir));

  // 4. serverFiles + detectSoftware + detectServerTarget for Horizon + .hmod plugins
  const binName = process.platform === 'win32' ? 'horizon-server.exe' : 'horizon-server';
  fs.writeFileSync(path.join(tmpDir, binName), 'dummy-binary');
  fs.writeFileSync(path.join(tmpDir, 'server.toml'), getDefaultHorizonToml());
  fs.mkdirSync(path.join(tmpDir, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'plugins', 'demo.hmod'), 'dummy-hmod');

  const sf = serverFiles(tmpDir);
  ck('serverFiles detects Horizon nativeBinary', sf.nativeBinary === binName);
  ck('serverFiles sets engineType = native', sf.engineType === 'native');
  ck('serverFiles detects target.software = horizon', sf.target.software === 'horizon');
  ck('serverFiles reads properties from server.toml', sf.properties['server-port'] === '25565');
  ck('serverFiles lists .hmod files under plugins', sf.plugins.includes('demo.hmod'));
  ck('detectSoftware returns horizon', detectSoftware(sf) === 'horizon');

  const target = detectServerTarget(tmpDir, sf);
  ck('detectServerTarget detects loader = horizon', target.loader === 'horizon');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`\n${pass} passed, 0 failed`);
