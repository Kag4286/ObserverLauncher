// tests/modpack-yazl-export.test.js — verifies server .mrpack export uses pure-JS yazl (zero OS zip dependency).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeMrpackArchive } = require('../src/main/modpacks.js');
const { readJarEntry } = require('../src/main/jar-read.js');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name); process.exitCode = 1; }
}

async function run() {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/modpacks.js'), 'utf8');
  ok('modpacks.js has zero remaining platform.createArchive calls', !src.includes('platform.createArchive'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-mrpack-yazl-'));
  try {
    const dest = path.join(tmp, 'server-pack.mrpack');
    const index = {
      formatVersion: 1,
      game: 'minecraft',
      versionId: 'test-1',
      name: 'Test Server',
      summary: 'Test export',
      files: [{ path: 'mods/lithium.jar', downloads: ['https://cdn.modrinth.com/data/gvQqBUqZ/versions/1/lithium.jar'] }],
      dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.10' },
    };
    const props = 'motd=Hello World\nserver-port=25565\n';
    const res = await writeMrpackArchive(dest, index, props);
    ok('writeMrpackArchive returns ok:true', res && res.ok === true && fs.existsSync(dest));

    const magic = fs.readFileSync(dest).subarray(0, 4);
    ok('archive starts with ZIP magic bytes (PK\\x03\\x04)', magic.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])));

    const idxRead = readJarEntry(dest, 'modrinth.index.json');
    ok('modrinth.index.json readable inside archive', idxRead.ok && JSON.parse(idxRead.content).name === 'Test Server');

    const propsRead = readJarEntry(dest, 'overrides/server.properties');
    ok('overrides/server.properties readable inside archive', propsRead.ok && propsRead.content.includes('motd=Hello World'));

    // Also works without server.properties
    const dest2 = path.join(tmp, 'no-props.mrpack');
    await writeMrpackArchive(dest2, index, '');
    ok('archive without props omits overrides/server.properties cleanly', !readJarEntry(dest2, 'overrides/server.properties').ok);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\nmodpack-yazl-export: ${pass} passed, ${fail} failed`);
}

run().catch(e => { console.error(e); process.exit(1); });
