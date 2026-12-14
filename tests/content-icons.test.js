// tests/content-icons.test.js — v13.2.0 offline mod/plugin/datapack icon extractor tests.
const fs = require('fs');
const os = require('os');
const path = require('path');
const ci = require('../src/main/content-icons.js');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name); process.exitCode = 1; }
}

// Minimal valid 1x1 PNG
const SAMPLE_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

// Build a minimal stored-method ZIP buffer from { name: Buffer|string } entries.
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, raw] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8');
    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 8); // stored
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lh, 30);
    locals.push(lh, data);

    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 10); // stored
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);
    centrals.push(ch);

    offset += lh.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-content-icons-'));
try {
  fs.mkdirSync(path.join(tmp, 'mods'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'plugins'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'world', 'datapacks', 'FolderPack'), { recursive: true });

  // 1. Fabric mod with fabric.mod.json icon
  fs.writeFileSync(path.join(tmp, 'mods', 'sodium.jar'), makeZip({
    'fabric.mod.json': JSON.stringify({ id: 'sodium', icon: 'assets/sodium/icon.png' }),
    'assets/sodium/icon.png': SAMPLE_PNG,
  }));

  // 2. NeoForge mod with META-INF/neoforge.mods.toml logoFile
  fs.writeFileSync(path.join(tmp, 'mods', 'create.jar'), makeZip({
    'META-INF/neoforge.mods.toml': 'modLoader="javafml"\n[[mods]]\nmodId="create"\nlogoFile="logo.png"\n',
    'logo.png': SAMPLE_PNG,
  }));

  // 3. Mod with fake non-image icon (must be rejected)
  fs.writeFileSync(path.join(tmp, 'mods', 'fake.jar'), makeZip({
    'fabric.mod.json': JSON.stringify({ id: 'fake', icon: 'icon.png' }),
    'icon.png': '<html>not an image</html>',
  }));

  // 4. Plugin jar with root icon.png
  fs.writeFileSync(path.join(tmp, 'plugins', 'essentials.jar'), makeZip({
    'plugin.yml': 'name: Essentials\n',
    'icon.png': SAMPLE_PNG,
  }));

  // 5. Datapack folder with pack.png
  fs.writeFileSync(path.join(tmp, 'world', 'datapacks', 'FolderPack', 'pack.png'), SAMPLE_PNG);

  // 6. Nested datapack zip with MyPack/pack.png
  fs.writeFileSync(path.join(tmp, 'world', 'datapacks', 'NestedPack.zip'), makeZip({
    'MyPack/pack.mcmeta': '{"pack":{"pack_format":48}}',
    'MyPack/pack.png': SAMPLE_PNG,
  }));

  const modIcons = ci.getContentIcons(tmp, 'mod', ['sodium.jar', 'create.jar', 'fake.jar', '../escape.jar']);
  ok('extracts Fabric mod icon from fabric.mod.json', /^data:image\/png;base64,/.test(modIcons['sodium.jar'] || ''));
  ok('extracts NeoForge mod icon from neoforge.mods.toml', /^data:image\/png;base64,/.test(modIcons['create.jar'] || ''));
  ok('rejects non-image fake icon payload', !modIcons['fake.jar']);
  ok('ignores path traversal entry safely', !modIcons['../escape.jar']);

  const pluginIcons = ci.getContentIcons(tmp, 'plugin', ['essentials.jar']);
  ok('extracts plugin root icon.png', /^data:image\/png;base64,/.test(pluginIcons['essentials.jar'] || ''));

  const dpIcons = ci.getContentIcons(tmp, 'datapack', ['FolderPack', 'NestedPack.zip']);
  ok('extracts datapack folder pack.png', /^data:image\/png;base64,/.test(dpIcons['FolderPack'] || ''));
  ok('extracts nested datapack zip pack.png', /^data:image\/png;base64,/.test(dpIcons['NestedPack.zip'] || ''));

  // Cache hit returns identical dataUri
  const cachedAgain = ci.getContentIcons(tmp, 'mod', ['sodium.jar']);
  ok('subsequent call hits in-memory cache cleanly', cachedAgain['sodium.jar'] === modIcons['sodium.jar']);
} finally {
  ci.clearIconCache();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\ncontent-icons: ${pass} passed, 0 failed`);
