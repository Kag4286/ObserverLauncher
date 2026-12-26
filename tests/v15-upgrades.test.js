const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const { formatJvmRamFlag, buildLaunchArgs } = require('../src/main/server-lifecycle.js');
const { serverFiles } = require('../src/main/server-files.js');
const { decodePacket } = require('../src/main/rcon.js');
const { qrToSvg, qrToDataUri } = require('../src/main/qr-svg.js');
const { createRemoteServer, isTailscaleIp } = require('../src/main/remote.js');
const { isSkippedPath } = require('../src/main/editor.js');
const { tSetSetting } = require('../src/mcp/tools-status.js');

let pass = 0;
function ck(name, cond) {
  assert(cond, name);
  pass++;
  console.log(`PASS ${name}`);
}

function reqJson(port, method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text: data, json });
      });
    });
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

(async () => {
  // 1. Fractional RAM JVM formatting
  ck('formatJvmRamFlag whole GB -> -Xmx4G', formatJvmRamFlag('-Xmx', 4) === '-Xmx4G');
  ck('formatJvmRamFlag 3.5 GB -> -Xmx3584M', formatJvmRamFlag('-Xmx', 3.5) === '-Xmx3584M');
  ck('formatJvmRamFlag 0.5 GB -> -Xms512M', formatJvmRamFlag('-Xms', 0.5) === '-Xms512M');
  const { args } = buildLaunchArgs({ memoryMin: 1.5, memoryMax: 3.5, jvmArgs: '' }, false, 'server.jar');
  ck('buildLaunchArgs emits MB flags for fractional RAM', args.includes('-Xms1536M') && args.includes('-Xmx3584M'));

  // 2. Content backups dir excluded from datapacks and editor
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v15-dp-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'world', 'datapacks', 'observerlauncher-content-backups'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'world', 'datapacks', 'real_pack'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'world', 'datapacks', 'real_pack', 'pack.mcmeta'), '{}');
    fs.writeFileSync(path.join(tmpDir, 'server.properties'), 'level-name=world\n');

    const sf = serverFiles(tmpDir);
    ck('serverFiles excludes observerlauncher-content-backups from datapacks',
      sf.datapacks.length === 1 && sf.datapacks[0] === 'real_pack');
    ck('editor.isSkippedPath blocks observerlauncher-content-backups',
      isSkippedPath(tmpDir, path.join(tmpDir, 'world', 'datapacks', 'observerlauncher-content-backups', 'old.zip')));
  } finally { fs.rmSync(tmpDir, { recursive: true, force: true }); }

  // 3. RCON decodePacket rejects oversized packets (> MAX_BUFFER)
  {
    const bad = Buffer.alloc(16);
    bad.writeInt32LE(5 * 1024 * 1024, 0);
    ck('RCON decodePacket rejects oversized packet length with null', decodePacket(bad) === null);
  }

  // 4. Offline QR SVG generator
  {
    const svg = qrToSvg('http://100.64.1.2:41234/#token=abc123456789');
    ck('qrToSvg produces valid SVG', typeof svg === 'string' && svg.startsWith('<svg') && svg.includes('</svg>'));
    const uri = qrToDataUri('http://127.0.0.1:41234/');
    ck('qrToDataUri produces data:image/svg+xml;base64 URI', typeof uri === 'string' && uri.startsWith('data:image/svg+xml;base64,'));
  }

  // 5. Tailscale CGNAT 100.64.0.0/10 classifier
  ck('isTailscaleIp detects 100.64.0.1', isTailscaleIp('100.64.0.1'));
  ck('isTailscaleIp detects 100.127.255.254', isTailscaleIp('100.127.255.254'));
  ck('isTailscaleIp rejects 192.168.1.5', !isTailscaleIp('192.168.1.5'));
  ck('isTailscaleIp rejects 100.128.0.1', !isTailscaleIp('100.128.0.1'));

  // 6. Remote Access 3.0 Dual-Token (Admin vs Viewer) + Security Headers + PWA Manifest
  {
    const bkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v15-remote-'));
    const bkFile = path.join(bkDir, 'world-2026.zip');
    fs.writeFileSync(bkFile, Buffer.from('PK\x03\x04dummy-zip'));
    const srv = createRemoteServer({
      token: 'admin-secret-token-0123456789',
      viewerToken: 'viewer-secret-token-9876543210',
      readOnly: false,
      bind: '127.0.0.1',
      port: 0,
      handlers: {
        status: () => ({ ok: true, result: { running: false } }),
        action: (a) => ({ ok: true, result: { ran: a } }),
        command: (c) => ({ ok: true, result: { cmd: c } }),
        properties: () => ({ ok: true, result: { properties: { motd: 'Hi' } } }),
        setProperties: (ch) => ({ ok: true, result: { applied: Object.keys(ch) } }),
        content: () => ({ ok: true, result: { plugins: [], mods: [], datapacks: [] } }),
        backupFile: (name) => name === 'world-2026.zip' ? { ok: true, filePath: bkFile } : { ok: false, error: 'Not found' },
      },
    });
    const port = await srv.listen();
    try {
      const adminH = { authorization: 'Bearer admin-secret-token-0123456789' };
      const viewerH = { authorization: 'Bearer viewer-secret-token-9876543210' };

      const manifest = await reqJson(port, 'GET', '/manifest.webmanifest');
      ck('Remote serves PWA manifest.webmanifest with 200', manifest.status === 200 && manifest.json && manifest.json.name.includes('ObserverLauncher'));
      ck('Remote sets permissions-policy header', typeof manifest.headers['permissions-policy'] === 'string');

      const cfgAdmin = await reqJson(port, 'GET', '/ui/config', adminH);
      ck('Admin token receives role=admin & readOnly=false', cfgAdmin.status === 200 && cfgAdmin.json.data.role === 'admin' && cfgAdmin.json.data.readOnly === false);

      const cfgViewer = await reqJson(port, 'GET', '/ui/config', viewerH);
      ck('Viewer token receives role=viewer & readOnly=true', cfgViewer.status === 200 && cfgViewer.json.data.role === 'viewer' && cfgViewer.json.data.readOnly === true);

      const viewerAct = await reqJson(port, 'POST', '/action', { ...viewerH, 'content-type': 'application/json' }, { action: 'start' });
      ck('Viewer token is blocked (403) from POST /action', viewerAct.status === 403);

      const viewerProps = await reqJson(port, 'POST', '/properties', { ...viewerH, 'content-type': 'application/json' }, { changes: { motd: 'Hacked' } });
      ck('Viewer token is blocked (403) from POST /properties', viewerProps.status === 403);

      const adminAct = await reqJson(port, 'POST', '/action', { ...adminH, 'content-type': 'application/json' }, { action: 'start' });
      ck('Admin token succeeds on POST /action', adminAct.status === 200 && adminAct.json.data.result.ran === 'start');

      const viewerDl = await reqJson(port, 'GET', '/backups/download?name=world-2026.zip', viewerH);
      ck('Viewer token is blocked (403) from downloading backups', viewerDl.status === 403);
      ck('Viewer /ui/config hides backupsDownload', cfgViewer.json.data.features.backupsDownload === false);
      ck('Admin /ui/config exposes backupsDownload', cfgAdmin.json.data.features.backupsDownload === true);

      const adminDl = await reqJson(port, 'GET', '/backups/download?name=world-2026.zip', adminH);
      ck('Admin token can download backups', adminDl.status === 200 && adminDl.text.startsWith('PK'));

      const badDl = await reqJson(port, 'GET', '/backups/download?name=../../secret.txt', adminH);
      ck('Backup download blocks unknown/traversal filename', badDl.status === 404);
    } finally {
      srv.close();
      fs.rmSync(bkDir, { recursive: true, force: true });
    }
  }

  // 7. MCP tSetSetting validation for fractional RAM bounds
  {
    const badRam = await tSetSetting({}, { key: 'memoryMax', value: '0.1' });
    ck('MCP tSetSetting rejects RAM below 0.5 GB', badRam.ok === false);
    const badStr = await tSetSetting({}, { key: 'memoryMax', value: 'not-a-number' });
    ck('MCP tSetSetting rejects non-numeric RAM string', badStr.ok === false);
  }

  // 8. Regression checks for v15 deep security & bug audit
  {
    const { syncTomlToProperties, formatTomlValue } = require('../src/main/horizon-config.js');
    const hp = syncTomlToProperties('[properties]\nallow-flight = true\nspawn-animals = false\n__proto__ = "bad"\n');
    ck('horizon-config syncTomlToProperties handles [properties] without ReferenceError', hp['allow-flight'] === 'true' && hp['spawn-animals'] === 'false');
    ck('horizon-config formatTomlValue quotes leading-zero strings', formatTomlValue('007') === '"007"' && formatTomlValue('42') === '42');

    const { maskSecrets } = require('../src/mcp/doctor.js');
    const masked = maskSecrets('{"rcon.password": "supersecret", "motd": "hi"}\n\'api_key\': \'tok123\'');
    ck('maskSecrets redacts quoted JSON/YAML keys', !masked.includes('supersecret') && !masked.includes('tok123') && masked.includes('[redacted]'));

    const { dockerfile, composeFile } = require('../src/main/docker.js');
    const df = dockerfile({ type: 'horizon', version: 'nightly\nRUN evil' });
    const cf = composeFile({ type: 'horizon', version: 'nightly\n    privileged: true' });
    ck('docker.js strips newlines from opts.version', !/^RUN evil/m.test(df) && !/^\s*privileged:/m.test(cf));
  }

  console.log(`\n${pass} passed, 0 failed`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
