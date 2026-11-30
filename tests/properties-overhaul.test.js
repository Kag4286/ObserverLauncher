// Comprehensive regression tests for v10.1 Properties Overhaul:
// PumpkinMC TOML, Horizon TOML, Java server.properties, engine-aware IPC, MCP, and safe search highlight.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

// Mock electron before requiring modules that reference app.getPath
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-prop-overhaul-'));
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return { app: { getPath: () => path.join(tmpBase, 'userdata') } };
  }
  return origLoad.apply(this, arguments);
};

const {
  syncPumpkinTomlToProperties,
  syncPropertiesToPumpkinToml,
  getDefaultPumpkinToml,
  resolvePumpkinTomlPath,
  PUMPKIN_DEFAULT_PROPERTIES,
} = require('../src/main/pumpkin-config.js');
const {
  parseSimpleToml,
  syncTomlToProperties,
  syncPropertiesToToml,
  getDefaultHorizonToml,
} = require('../src/main/horizon-config.js');
const { serverFiles, buildPropertiesContent } = require('../src/main/server-files.js');
const { registerContent, resolveActiveConfigFile } = require('../src/main/content-handlers.js');
const { getTool } = require('../src/mcp/tools.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}

function mkTmp(name) {
  const dir = path.join(tmpBase, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function run() {
  // ===== 1. PUMPKINMC CONFIG SYNC, ZERO VALUES, UPSERTS, NO PHANTOM KEYS =====
  {
    const base = getDefaultPumpkinToml({ port: 25565, maxPlayers: 20, motd: 'Pumpkin Base' });
    const updated = syncPropertiesToPumpkinToml(base, {
      'spawn-protection': '0',
      'op-permission-level': '0',
      'network-compression-threshold': '0',
      'pumpkin.autosave-ticks': '0',
      'allow-end': 'false',
      'pumpkin.tps': '25',
      'pumpkin.chunk-format': 'linear',
      'online-mode': 'false',
      'pumpkin.encryption': 'false',
      'pumpkin.compression-enabled': 'false',
      'pumpkin.bedrock-enabled': 'true',
      'pumpkin.bedrock-port': '19135',
      'enable-query': 'true',
      'query.port': '25568',
      'resource-pack': 'https://example.com/pack.zip',
      'resource-pack-sha1': 'deadbeef',
      'resource-pack-prompt': 'Install pack',
      'require-resource-pack': 'true',
      'enforce-whitelist': 'true',
      'force-gamemode': 'true',
      'simulation-distance': '8',
      'level-seed': '987654321',
      'hardcore': 'true',
    });
    const back = syncPumpkinTomlToProperties(updated);
    check('pumpkin zero: spawn-protection=0 persists', back['spawn-protection'] === '0', back['spawn-protection']);
    check('pumpkin zero: op-permission-level=0 persists', back['op-permission-level'] === '0', back['op-permission-level']);
    check('pumpkin zero: network-compression-threshold=0 persists', back['network-compression-threshold'] === '0', back['network-compression-threshold']);
    check('pumpkin zero: pumpkin.autosave-ticks=0 persists', back['pumpkin.autosave-ticks'] === '0', back['pumpkin.autosave-ticks']);
    check('pumpkin native: allow-end=false round-trips', back['allow-end'] === 'false', back['allow-end']);
    check('pumpkin native: pumpkin.tps=25 round-trips', back['pumpkin.tps'] === '25', back['pumpkin.tps']);
    check('pumpkin native: pumpkin.chunk-format=linear round-trips', back['pumpkin.chunk-format'] === 'linear', back['pumpkin.chunk-format']);
    check('pumpkin native: online-mode=false allows encryption=false', back['pumpkin.encryption'] === 'false', back['pumpkin.encryption']);
    check('pumpkin native: compression-enabled=false round-trips', back['pumpkin.compression-enabled'] === 'false', back['pumpkin.compression-enabled']);
    check('pumpkin native: bedrock enabled+port round-trip', back['pumpkin.bedrock-enabled'] === 'true' && back['pumpkin.bedrock-port'] === '19135', { e: back['pumpkin.bedrock-enabled'], p: back['pumpkin.bedrock-port'] });
    check('pumpkin native: query enabled+port round-trip', back['enable-query'] === 'true' && back['query.port'] === '25568', { e: back['enable-query'], p: back['query.port'] });
    check('pumpkin native: resource pack fields round-trip', back['resource-pack'] === 'https://example.com/pack.zip' && back['resource-pack-sha1'] === 'deadbeef' && back['require-resource-pack'] === 'true');
    check('pumpkin gameplay: enforce-whitelist & force-gamemode round-trip', back['enforce-whitelist'] === 'true' && back['force-gamemode'] === 'true');
    check('pumpkin world: simulation-distance, seed, hardcore round-trip', back['simulation-distance'] === '8' && back['level-seed'] === '987654321' && back['hardcore'] === 'true');

    // Minimal TOML upsert test (missing sections inserted cleanly)
    const minimal = '[networking.java]\nport = 25565\n';
    const upserted = syncPropertiesToPumpkinToml(minimal, {
      'server-port': '25570',
      'pvp': 'false',
      'hardcore': 'true',
      'pumpkin.chunk-format': 'linear',
      'pumpkin.bedrock-enabled': 'true',
      'pumpkin.bedrock-port': '19140',
    });
    const upBack = syncPumpkinTomlToProperties(upserted);
    check('pumpkin upsert from minimal TOML inserts missing sections', upBack['server-port'] === '25570' && upBack['pvp'] === 'false' && upBack['hardcore'] === 'true' && upBack['pumpkin.chunk-format'] === 'linear' && upBack['pumpkin.bedrock-port'] === '19140');

    // No Java-only phantom keys in PUMPKIN_DEFAULT_PROPERTIES
    const phantoms = ['enable-rcon', 'rcon.port', 'rcon.password', 'enable-command-block', 'level-type', 'max-world-size', 'max-tick-time', 'use-native-transport', 'enable-jmx-monitoring'];
    check('pumpkin has zero Java-only phantom keys', phantoms.every(k => !(k in PUMPKIN_DEFAULT_PROPERTIES)));

    // Case resolution on disk
    const dDefault = mkTmp('pumpkin-resolve-default');
    check('resolvePumpkinTomlPath defaults to lowercase pumpkin.toml', resolvePumpkinTomlPath(dDefault).fileName === 'pumpkin.toml');
    const dUpper = mkTmp('pumpkin-resolve-upper');
    fs.writeFileSync(path.join(dUpper, 'Pumpkin.toml'), minimal);
    check('resolvePumpkinTomlPath detects existing Pumpkin.toml', resolvePumpkinTomlPath(dUpper).exists && /pumpkin\.toml$/i.test(resolvePumpkinTomlPath(dUpper).fileName));
  }

  // ===== 2. HORIZON CONFIG SYNC, DROPPED KEYS, DOTTED SECTIONS & QUOTED COMMENTS =====
  {
    const parsedQuotes = parseSimpleToml([
      '[server.custom]',
      'motd = "Hello # world" # "trailing comment"',
      'port = 25566 # inline comment',
    ].join('\n'));
    check('toml parser supports dotted sections', !!parsedQuotes['server.custom']);
    check('toml parser preserves # inside quotes and strips trailing # "comment"', parsedQuotes['server.custom']?.motd === 'Hello # world', parsedQuotes['server.custom']?.motd);
    check('toml parser parses integer with inline comment', parsedQuotes['server.custom']?.port === 25566, parsedQuotes['server.custom']?.port);

    const hDefault = getDefaultHorizonToml({ port: 25565, motd: 'Horizon Test' });
    const hUpdated = syncPropertiesToToml(hDefault, {
      'motd': 'Horizon Updated',
      'server-port': '25599',
      'enforce-whitelist': 'true',
      'view-distance': '14',
      'simulation-distance': '9',
      'level-seed': 'horizon-seed-42',
      'hardcore': 'true',
      'horizon.restart-on-crash': 'false',
      'horizon.backups-every': '2h',
      'horizon.backups-keep': '12',
      'horizon.panel-allow-public': 'true',
      'spawn-protection': '0',
    });
    const hBack = syncTomlToProperties(hUpdated);
    check('horizon previously dropped key: enforce-whitelist persists', hBack['enforce-whitelist'] === 'true', hBack['enforce-whitelist']);
    check('horizon previously dropped key: view-distance persists', hBack['view-distance'] === '14', hBack['view-distance']);
    check('horizon previously dropped key: simulation-distance persists', hBack['simulation-distance'] === '9', hBack['simulation-distance']);
    check('horizon previously dropped key: level-seed persists', hBack['level-seed'] === 'horizon-seed-42', hBack['level-seed']);
    check('horizon previously dropped key: hardcore persists', hBack['hardcore'] === 'true', hBack['hardcore']);
    check('horizon native: restart-on-crash persists', hBack['horizon.restart-on-crash'] === 'false', hBack['horizon.restart-on-crash']);
    check('horizon native: backups-every & backups-keep persist', hBack['horizon.backups-every'] === '2h' && hBack['horizon.backups-keep'] === '12', { e: hBack['horizon.backups-every'], k: hBack['horizon.backups-keep'] });
    check('horizon native: panel-allow-public persists', hBack['horizon.panel-allow-public'] === 'true', hBack['horizon.panel-allow-public']);
    check('horizon zero value: spawn-protection=0 persists', hBack['spawn-protection'] === '0', hBack['spawn-protection']);

    // Minimal server.toml upsert
    const hMinimal = '[server]\nport = 25565\n';
    const hUp = syncPropertiesToToml(hMinimal, {
      'hardcore': 'true',
      'level-seed': 'abc',
      'horizon.backups-every': '45m',
      'horizon.panel-allow-public': 'true',
    });
    const hUpBack = syncTomlToProperties(hUp);
    check('horizon upsert inserts missing [world]/[backups]/[panel] sections', hUpBack['hardcore'] === 'true' && hUpBack['level-seed'] === 'abc' && hUpBack['horizon.backups-every'] === '45m' && hUpBack['horizon.panel-allow-public'] === 'true');
  }

  // ===== 3. JAVA SPACED KEYS & AUTHORITATIVE ENGINE ISOLATION =====
  {
    const javaDir = mkTmp('java-spaced');
    fs.writeFileSync(path.join(javaDir, 'server.properties'), '# header\npvp = false\nmotd = Old Title\nmax-players=20\n');
    const sf1 = serverFiles(javaDir);
    check('java read trims spaced keys', sf1.properties.pvp === 'false' && sf1.properties.motd === 'Old Title', sf1.properties);
    check('java serverFiles reports configFile=server.properties', sf1.configFile === 'server.properties');

    const built = buildPropertiesContent(javaDir, { ...sf1.properties, pvp: 'true', motd: 'New Title' });
    const pvpLines = built.split(/\r?\n/).filter(l => /^\s*pvp\s*=/.test(l));
    check('java buildPropertiesContent updates spaced key in-place without duplication', pvpLines.length === 1 && pvpLines[0] === 'pvp=true', pvpLines);

    // Authoritative Pumpkin isolation: stale server.properties must NOT override pumpkin.toml
    const pDir = mkTmp('pumpkin-isolated');
    fs.writeFileSync(path.join(pDir, 'pumpkin.toml'), getDefaultPumpkinToml({ properties: { 'server-port': '25565', 'max-players': '12', motd: 'Real Pumpkin' } }));
    fs.writeFileSync(path.join(pDir, 'server.properties'), 'max-players=99\nenable-rcon=true\nmotd=Stale Java\n');
    const pSf = serverFiles(pDir);
    check('pumpkin ignores stale server.properties override', pSf.properties['max-players'] === '12' && pSf.properties.motd === 'Real Pumpkin' && !('enable-rcon' in pSf.properties), pSf.properties);
    check('pumpkin serverFiles reports configFile=pumpkin.toml', pSf.configFile === 'pumpkin.toml', pSf.configFile);

    // Authoritative Horizon isolation
    const hDir = mkTmp('horizon-isolated');
    fs.writeFileSync(path.join(hDir, 'server.toml'), getDefaultHorizonToml({ properties: { 'server-port': '25565', motd: 'Real Horizon' } }));
    fs.writeFileSync(path.join(hDir, 'server.properties'), 'server-port=9999\nmotd=Stale Java\n');
    const hSf = serverFiles(hDir);
    check('horizon ignores stale server.properties override', hSf.properties['server-port'] === '25565' && hSf.properties.motd === 'Real Horizon', hSf.properties);
    check('horizon serverFiles reports configFile=server.toml', hSf.configFile === 'server.toml', hSf.configFile);
  }

  // ===== 4. ENGINE-AWARE IPC (SAVE / HISTORY / DIFF / RESTORE / RAW) =====
  {
    const handlers = {};
    const fakeIpc = { handle: (ch, fn) => { handlers[ch] = fn; } };
    const pDir = mkTmp('ipc-pumpkin');
    fs.writeFileSync(path.join(pDir, 'pumpkin.toml'), getDefaultPumpkinToml({ properties: { 'server-port': '25565', 'max-players': '20', motd: 'Before Save' } }));
    const ctx = { currentServerPath: pDir, inst: () => 'inst-pumpkin-test', serverStatus: 'stopped', edWatchFile: () => {} };
    registerContent(fakeIpc, ctx);

    const saveRes = await handlers['properties:save'](null, { ...serverFiles(pDir).properties, motd: 'After Save', 'spawn-protection': '0', 'pumpkin.chunk-format': 'linear' });
    check('IPC properties:save on Pumpkin succeeds and returns fresh files', saveRes.ok && saveRes.files?.properties?.motd === 'After Save' && saveRes.files?.properties?.['spawn-protection'] === '0' && saveRes.files?.properties?.['pumpkin.chunk-format'] === 'linear');
    check('IPC properties:save on Pumpkin does NOT create server.properties', !fs.existsSync(path.join(pDir, 'server.properties')));

    const hist = await handlers['properties:history'](null);
    check('IPC properties:history records Pumpkin snapshot', hist.ok && hist.snapshots.length >= 1, hist);

    const diff = await handlers['properties:diff'](null, hist.snapshots[0].t);
    check('IPC properties:diff compares against pumpkin.toml', diff.ok && (diff.diff.added > 0 || diff.diff.removed > 0), diff?.diff);

    const restored = await handlers['properties:restore'](null, hist.snapshots[0].t);
    check('IPC properties:restore restores pumpkin.toml and returns fresh files', restored.ok && restored.files?.properties?.motd === 'Before Save', restored?.files?.properties?.motd);

    const rawGet = await handlers['properties:raw-get'](null);
    check('IPC properties:raw-get returns pumpkin.toml content', rawGet.ok && rawGet.fileName === 'pumpkin.toml' && /Before Save/.test(rawGet.content));

    const rawSave = await handlers['properties:raw-save'](null, rawGet.content.replace('Before Save', 'Raw Edited'));
    check('IPC properties:raw-save writes pumpkin.toml and returns fresh files', rawSave.ok && rawSave.files?.properties?.motd === 'Raw Edited');

    // Horizon IPC test
    const hDir = mkTmp('ipc-horizon');
    fs.writeFileSync(path.join(hDir, 'server.toml'), getDefaultHorizonToml({ port: 25565, motd: 'Horizon Init' }));
    ctx.currentServerPath = hDir;
    ctx.inst = () => 'inst-horizon-test';
    const hSave = await handlers['properties:save'](null, { ...serverFiles(hDir).properties, hardcore: 'true', 'view-distance': '16', 'horizon.backups-every': '3h' });
    check('IPC properties:save on Horizon writes server.toml without creating server.properties', hSave.ok && !fs.existsSync(path.join(hDir, 'server.properties')) && hSave.files?.properties?.hardcore === 'true' && hSave.files?.properties?.['view-distance'] === '16' && hSave.files?.properties?.['horizon.backups-every'] === '3h');
  }

  // ===== 5. MCP TOOLS ENGINE-AWARE PERSISTENCE =====
  {
    const setProp = getTool('set_property');
    const getProp = getTool('get_properties');
    const getRaw = getTool('get_raw_properties');
    const setRaw = getTool('set_raw_properties');

    const pDir = mkTmp('mcp-pumpkin');
    fs.writeFileSync(path.join(pDir, 'pumpkin.toml'), getDefaultPumpkinToml({ properties: { 'server-port': '25565', 'max-players': '20', motd: 'MCP Before' } }));
    const mcpCtx = { currentServerPath: pDir, inst: () => 'mcp-p' };

    const rSet = await setProp.handler(mcpCtx, { key: 'max-players', value: '42' });
    const rGet = await getProp.handler(mcpCtx, {});
    check('MCP set_property persists into pumpkin.toml', rSet.ok && rGet.ok && rGet.result['max-players'] === '42' && !fs.existsSync(path.join(pDir, 'server.properties')), { rSet, mp: rGet.result?.['max-players'] });

    const rRaw = await getRaw.handler(mcpCtx, {});
    check('MCP get_raw_properties reads active pumpkin.toml', rRaw.ok && /max_players\s*=\s*42/.test(rRaw.result));

    const rRawSet = await setRaw.handler(mcpCtx, { content: rRaw.result.replace('MCP Before', 'MCP Raw') });
    const rGet2 = await getProp.handler(mcpCtx, {});
    check('MCP set_raw_properties writes active pumpkin.toml', rRawSet.ok && rGet2.result.motd === 'MCP Raw');

    const hDir = mkTmp('mcp-horizon');
    fs.writeFileSync(path.join(hDir, 'server.toml'), getDefaultHorizonToml({ port: 25565, motd: 'MCP Horizon' }));
    const hCtx = { currentServerPath: hDir, inst: () => 'mcp-h' };
    const hrSet = await setProp.handler(hCtx, { key: 'view-distance', value: '18' });
    const hrGet = await getProp.handler(hCtx, {});
    check('MCP set_property persists view-distance into Horizon server.toml', hrSet.ok && hrGet.result['view-distance'] === '18' && !fs.existsSync(path.join(hDir, 'server.properties')));
  }

  // ===== 6. FRONTEND SAFE SEARCH HIGHLIGHT =====
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '10-properties.js'), 'utf8');
    const fnMatch = src.match(/function highlightPlainText[\s\S]*?\n\}/);
    check('10-properties.js defines highlightPlainText', !!fnMatch);
    if (fnMatch) {
      const sandbox = {
        esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
      };
      vm.runInNewContext(fnMatch[0], sandbox);
      const outClass = sandbox.highlightPlainText('Class name', 'class');
      const outSmall = sandbox.highlightPlainText('Small world', 'small');
      const outXss = sandbox.highlightPlainText('<script>alert(1)</script>', 'script');
      check('highlightPlainText safely wraps "class" without touching HTML attributes', outClass === '<mark>Class</mark> name', outClass);
      check('highlightPlainText safely wraps "small" without corrupting tags', outSmall === '<mark>Small</mark> world', outSmall);
      check('highlightPlainText escapes <script> before wrapping matches', !outXss.includes('<script>') && outXss === '&lt;<mark>script</mark>&gt;alert(1)&lt;/<mark>script</mark>&gt;', outXss);
    }
    check('10-properties.js no longer regex-replaces innerHTML', !/orig\.replace\(regex/.test(src));
  }

  try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch {}
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

run().catch(e => { console.error(e); process.exit(1); });
