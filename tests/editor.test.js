// Editor backend tests: open/save/list with all safety rails.
const fs = require('fs'), os = require('os'), path = require('path');
const ed = require('../src/main/editor.js');
let pass = 0, fail = 0;
const ck = (n, c) => c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-ed-'));
fs.mkdirSync(path.join(root, 'config', 'essentials'), { recursive: true });
fs.mkdirSync(path.join(root, 'plugins'), { recursive: true });
fs.mkdirSync(path.join(root, 'world'), { recursive: true });
fs.writeFileSync(path.join(root, 'server.properties'), 'motd=hello\nmax-players=20\n');
fs.writeFileSync(path.join(root, 'config', 'essentials', 'config.yml'), 'spawn:\n  x: 0\n');
fs.writeFileSync(path.join(root, 'plugins', 'plugin.jar'), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 1, 1]));
fs.writeFileSync(path.join(root, 'world', 'level.dat'), Buffer.from([0x10, 0, 0, 0, 0, 1, 0, 0, 2]));
fs.writeFileSync(path.join(root, 'huge.log'), 'x'.repeat(9 * 1024 * 1024));
fs.mkdirSync(path.join(root, 'libraries', 'com'), { recursive: true });
fs.writeFileSync(path.join(root, 'libraries', 'com', 'guava.yml'), 'a: 1');
fs.writeFileSync(path.join(root, 'notes.txt'), 'hello');

// open
const o1 = ed.openFile(root, 'server.properties');
ck('open text ok', o1.ok && o1.content.includes('motd=hello') && !o1.readOnly);
ck('open returns slash path', o1.rel === 'server.properties');
const o2 = ed.openFile(root, 'config/essentials/config.yml');
ck('open nested ok', o2.ok && o2.rel === 'config/essentials/config.yml');
// 1.3.0: openFile/saveFile now enforce the extension allowlist FIRST (the IPC editor path used
// to skip it, letting .jar/.dat be read or overwritten as text). So a disallowed extension is
// refused with 'notAllowed' before any binary sniff / size / traversal check runs.
const o3 = ed.openFile(root, 'plugins/plugin.jar');
ck('jar rejected (not allowlisted)', !o3.ok && o3.error === 'notAllowed');
const o4 = ed.openFile(root, 'world/level.dat');
ck('dat rejected (not allowlisted)', !o4.ok && o4.error === 'notAllowed');
// size cap: use an ALLOWLISTED extension (.txt) so we actually reach the size check.
fs.writeFileSync(path.join(root, 'huge.txt'), 'x'.repeat(9 * 1024 * 1024));
const o5 = ed.openFile(root, 'huge.txt');
ck('>8MB refused', !o5.ok && o5.error === 'tooBig' && o5.size > ed.MAX_VIEW);
// binary sniff on an allowlisted extension: a .txt with null bytes is refused as binary.
fs.writeFileSync(path.join(root, 'bin.txt'), Buffer.from([0x68, 0x69, 0, 0, 1]));
const o5b = ed.openFile(root, 'bin.txt');
ck('null-byte txt refused as binary', !o5b.ok && o5b.error === 'binary');
// traversal: path is allowlisted (.yml) so it reaches safeTarget, which rejects it.
const o6 = ed.openFile(root, '../../etc/passwd.yml');
ck('traversal rejected', !o6.ok && o6.error === 'notFound');
const o7 = ed.openFile(root, 'nope.yml');
ck('missing -> notFound', !o7.ok && o7.error === 'notFound');

// save: normal, conflict, force, tooBig
const s1 = ed.saveFile(root, 'server.properties', 'motd=edited\n', o1.mtime, false);
ck('save ok + new mtime', s1.ok && s1.mtime > o1.mtime);
ck('atomic write applied', fs.readFileSync(path.join(root, 'server.properties'), 'utf8') === 'motd=edited\n');
// 1.3.0: saveFile also rejects disallowed extensions before writing.
const sBad = ed.saveFile(root, 'plugins/plugin.jar', 'not a jar', o1.mtime, true);
ck('save disallowed ext rejected', !sBad.ok && sBad.error === 'notAllowed');
const s2 = ed.saveFile(root, 'server.properties', 'motd=other\n', o1.mtime, false);
ck('stale mtime -> conflict', !s2.ok && s2.conflict && !!s2.mtime);
const s3 = ed.saveFile(root, 'server.properties', 'motd=forced\n', o1.mtime, true);
ck('force overwrite ok', s3.ok);
const s4 = ed.saveFile(root, 'server.properties', 'y'.repeat(3 * 1024 * 1024), s3.mtime, false);
ck('>2MB save rejected', !s4.ok && s4.error === 'tooBigSave');
ck('rejected save left file intact', fs.readFileSync(path.join(root, 'server.properties'), 'utf8') === 'motd=forced\n');

// list: allowlist, skip dirs, sizes
const l1 = ed.listFiles(root);
const paths = l1.files.map(f => f.path);
ck('lists properties', paths.includes('server.properties'));
ck('lists nested yml', paths.includes('config/essentials/config.yml'));
ck('lists txt', paths.includes('notes.txt'));
ck('skips libraries/', !paths.some(p => p.startsWith('libraries/')));
ck('skips huge.log (>8MB)', !paths.includes('huge.log'));
ck('skips jars/dats (allowlist)', !paths.some(p => p.endsWith('.jar') || p.endsWith('.dat')));
ck('sorted by path', JSON.stringify(paths) === JSON.stringify([...paths].sort((a, b) => a.localeCompare(b))));

// v13.1.1: deep datapack nesting (depth 8+), createFile, deleteFile, .mcfunction validator
const deepRel = 'world/datapacks/true_ending/data/true_ending/function/boss/singularity/phase.mcfunction';
const c1 = ed.createFile(root, deepRel, '# Phase 1\nexecute as @a at @s run particle minecraft:soul ~ ~1 ~\n');
ck('createFile deep nested .mcfunction ok', c1.ok && c1.rel === deepRel);
const cDup = ed.createFile(root, deepRel, 'dup');
ck('createFile rejects existing file', !cDup.ok && cDup.error === 'exists');
const cBadExt = ed.createFile(root, 'plugins/evil.jar', 'x');
ck('createFile rejects disallowed ext', !cBadExt.ok && cBadExt.error === 'notAllowed');
const l2 = ed.listFiles(root);
ck('listFiles discovers depth-8 datapack .mcfunction', l2.files.some(f => f.path === deepRel));
const vOk = ed.validateConfigContent(deepRel, '# comment\nexecute as @a[distance=..10] run say "hi"\n$say $(msg)\n');
ck('validateMcfunction passes valid commands & macros', vOk.ok && vOk.errors.length === 0);
const vSlash = ed.validateConfigContent(deepRel, '/say hello\n');
ck('validateMcfunction flags leading slash', !vSlash.ok && vSlash.errors[0].line === 1);
const vBrace = ed.validateConfigContent(deepRel, 'data merge entity @s {CustomName:"test"\n');
ck('validateMcfunction flags unclosed brace', !vBrace.ok && vBrace.errors[0].line === 1);
const vWarn = ed.validateConfigContent(deepRel, 'execute as @x run say hi\n$say no_var\n');
ck('validateMcfunction warns unknown selector & empty macro', vWarn.ok && vWarn.warnings.length === 2);
const d1 = ed.deleteFile(root, deepRel);
ck('deleteFile removes created .mcfunction', d1.ok && !fs.existsSync(path.join(root, deepRel)));

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
