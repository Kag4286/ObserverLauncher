// Regression suite for the Security & Backend Hardening upgrade (Phases 1-4).
// Verifies:
//   1. Fail-closed SSRF & Content-Length upfront guard in http.download()
//   2. Rate-limiter lockout preservation under key-flooding (no clear() bypass)
//   3. Shared JVM args & executable path validation (GUI vs MCP strictness)
//   4. IPC secret redaction (settings:get/save) + token preservation on save
//   5. safeServerFolderToDelete symlink & Unix/macOS/Windows system dir blocks
//   6. Structured rotating logger with secret scrubbing
//   7. Unified IPC guard (senderFrame validation, ALS scoping, scrubbed error logging)
//   8. Remote HTTP security headers, CSP frame-ancestors, per-IP SSE cap, UTF-8 byte cap
//   9. MCP HTTP strict pathname routing, nosniff/no-store headers, prompt args size cap
//  10. Multi-instance ALS isolation (stabilityTimer, pendingUpdateSession, handleAutoRestart)
//  11. Unified shutdownAll() (live exit check — no 10s hang, RCON-first stop, stopPrometheus)
//  12. ps-host timeout recycling (Windows) & world-ops symlink protection
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const Module = require('module');

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-sec-be-'));
process.env.OBSERVER_DATA_DIR = tmpUserData;

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: {
        getPath: () => tmpUserData,
        getVersion: () => '9.2.0',
        on() {},
        quit() {},
        isPackaged: false,
      },
      ipcMain: { handle() {} },
      protocol: { handle() {} },
      BrowserWindow: class {},
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
      shell: { openExternal: async () => true },
    };
  }
  return origLoad.apply(this, arguments);
};

const { download } = require('../src/main/http.js');
const { makeRateLimiter } = require('../src/main/rate-limit.js');
const { isLoopbackUrl, isSafeJvmArgs, isSafeMcpJvmArgs, isSafeExecPath } = require('../src/main/validate.js');
const { redactSettingsForRenderer, saveSettings, loadSettings, addInstance, saveSettingsFor } = require('../src/main/settings.js');
const { safeServerFolderToDelete, registerSettings } = require('../src/main/settings-handlers.js');
const logger = require('../src/main/logger.js');
const { getAllowedAppUrl, isAllowedSenderFrame, wrapIpcMain } = require('../src/main/ipc-guard.js');
const { createRemoteServer } = require('../src/main/remote.js');
const { startMcpServer, stopMcpServer } = require('../src/mcp/server.js');
const { createContext } = require('../src/main/context.js');
const { handleAutoRestart } = require('../src/main/server-lifecycle.js');
const { shutdownAll } = require('../src/main/app-lifecycle.js');
const worldOps = require('../src/main/world-ops.js');
const psHost = require('../src/main/platform/ps-host.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log('PASS', name);
  passed++;
}

function httpReq(port, opts = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: opts.method || 'GET',
      path: opts.path || '/',
      headers: opts.headers || {},
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

(async () => {
  // 1. Fail-closed SSRF & Content-Length upfront guard in http.download()
  await test('download() fails closed on loopback/private/metadata URLs by default', async () => {
    const srv = http.createServer((req, res) => { res.writeHead(200); res.end('secret'); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const dest = path.join(tmpUserData, 'ssrf.bin');
    try {
      for (const bad of [
        `http://127.0.0.1:${port}/secret`,
        'http://169.254.169.254/latest/meta-data/',
        'http://192.168.1.1/admin',
        'file:///etc/passwd',
      ]) {
        let err = null;
        try { await download(bad, dest); } catch (e) { err = e; }
        assert.ok(err && err.status === 403, `expected 403 SSRF block for ${bad}, got ${err}`);
      }
      // Even with allowLocalhost: true, non-loopback private/metadata IPs MUST still be blocked.
      assert.strictEqual(isLoopbackUrl('http://127.0.0.1:8080/x'), true);
      assert.strictEqual(isLoopbackUrl('http://169.254.169.254/x'), false);
      let metaErr = null;
      try { await download('http://169.254.169.254/x', dest, null, null, { allowLocalhost: true }); } catch (e) { metaErr = e; }
      assert.ok(metaErr && metaErr.status === 403, 'allowLocalhost must never permit cloud metadata IP');

      // Loopback succeeds when explicitly opted in.
      const sz = await download(`http://127.0.0.1:${port}/ok`, dest, null, null, { allowLocalhost: true });
      assert.strictEqual(sz, 6);
    } finally {
      srv.close();
      try { fs.rmSync(dest, { force: true }); } catch {}
    }
  });

  await test('download() rejects Content-Length > maxBytes upfront without reading stream', async () => {
    const origFetch = global.fetch;
    let bodyRead = false;
    try {
      global.fetch = async () => ({
        ok: true,
        status: 200,
        headers: new Map([['content-length', String(50 * 1024 * 1024)]]),
        body: {
          cancel: async () => {},
          async *[Symbol.asyncIterator]() { bodyRead = true; yield Buffer.alloc(1024); },
        },
      });
      const dest = path.join(tmpUserData, 'big-cl.bin');
      let err = null;
      try { await download('https://example.invalid/huge', dest, null, null, { maxBytes: 1024 * 1024, lookupFn: async () => [{ address: '93.184.216.34', family: 4 }] }); } catch (e) { err = e; }
      assert.ok(err && /exceeds the/.test(err.message));
      assert.strictEqual(bodyRead, false, 'stream must not be read when Content-Length exceeds maxBytes');
      assert.strictEqual(fs.existsSync(dest + '.part'), false);
    } finally {
      global.fetch = origFetch;
    }
  });

  // 2. Rate limiter preserves active lockouts under key flooding
  await test('makeRateLimiter preserves active brute-force lockouts when flooded with 5000 keys', () => {
    const authLim = makeRateLimiter(3, 60000);
    // Lock out attacker IP
    assert.strictEqual(authLim('attacker-ip'), false);
    assert.strictEqual(authLim('attacker-ip'), false);
    assert.strictEqual(authLim('attacker-ip'), false);
    assert.strictEqual(authLim.isLimited('attacker-ip'), true);
    // Flood 5000 fresh keys to force multiple prune() cycles
    for (let i = 0; i < 5000; i++) authLim(`flood-key-${i}`);
    assert.strictEqual(authLim.isLimited('attacker-ip'), true, 'active lockout must survive key flood');
    assert.ok(authLim._size() <= 4096, 'bucket map stays bounded');
  });

  // 3. Shared JVM args & executable path validation
  await test('isSafeJvmArgs enforces GUI policy vs strict MCP policy and isSafeExecPath blocks control chars', () => {
    // GUI mode allows legitimate profilers/agents, blocks RCE hooks / argfiles / shell chars
    assert.strictEqual(isSafeJvmArgs('-XX:+UseG1GC -javaagent:spark.jar', { strict: false }), true);
    assert.strictEqual(isSafeJvmArgs('-XX:OnError=calc.exe', { strict: false }), false);
    assert.strictEqual(isSafeJvmArgs('-XX:OnOutOfMemoryError=sh', { strict: false }), false);
    assert.strictEqual(isSafeJvmArgs('@evil-args.txt', { strict: false }), false);
    assert.strictEqual(isSafeJvmArgs('-Xmx4G\n-XX:OnError=sh', { strict: false }), false);
    // MCP strict mode blocks -javaagent and jdwp too
    assert.strictEqual(isSafeMcpJvmArgs('-XX:+UseG1GC -javaagent:evil.jar'), false);
    assert.strictEqual(isSafeMcpJvmArgs('-agentlib:jdwp=transport=dt_socket'), false);
    assert.strictEqual(isSafeMcpJvmArgs('-XX:+UseG1GC -XX:+ParallelRefProcEnabled'), true);
    // Executable path guard
    assert.strictEqual(isSafeExecPath('C:\\Program Files\\Java\\bin\\java.exe'), true);
    assert.strictEqual(isSafeExecPath('java\n--evil'), false);
    assert.strictEqual(isSafeExecPath('java\x00.exe'), false);
  });

  // 4. Secret redaction in settings:get / settings:save + preservation
  await test('settings:get and settings:save strip remoteToken/rconPassword while preserving them on disk', async () => {
    const srvDir = fs.mkdtempSync(path.join(tmpUserData, 'srv-'));
    saveSettings({ serverPath: srvDir, remoteToken: 'super-secret-remote-tok', rconPassword: 'super-secret-rcon-pw' });
    const redacted = redactSettingsForRenderer(loadSettings());
    assert.strictEqual('remoteToken' in redacted, false);
    assert.strictEqual('rconPassword' in redacted, false);
    assert.strictEqual(redacted.hasRemoteToken, true);

    const handlers = {};
    const fakeIpc = { handle: (ch, fn) => { handlers[ch] = fn; } };
    const ctx = createContext();
    ctx.currentServerPath = srvDir;
    registerSettings(fakeIpc, ctx);

    const got = await handlers['settings:get']();
    assert.strictEqual('remoteToken' in got.settings, false, 'settings:get must strip remoteToken');
    assert.strictEqual('rconPassword' in got.settings, false, 'settings:get must strip rconPassword');
    assert.strictEqual(got.settings.hasRemoteToken, true);

    // Reject unsafe jvmArgs on settings:save
    const badJvm = await handlers['settings:save'](null, { jvmArgs: '-XX:OnError=cmd.exe' });
    assert.strictEqual(badJvm.ok, false);

    // Valid save must not expose or wipe stored tokens
    const saved = await handlers['settings:save'](null, { serverPath: srvDir, memoryMin: 2, memoryMax: 4, remoteToken: 'hijack', rconPassword: 'hijack' });
    assert.strictEqual(saved.ok, true);
    assert.strictEqual('remoteToken' in saved.settings, false, 'settings:save must strip remoteToken');
    assert.strictEqual('rconPassword' in saved.settings, false, 'settings:save must strip rconPassword');
    assert.strictEqual(loadSettings().remoteToken, 'super-secret-remote-tok', 'stored remoteToken preserved');
    assert.strictEqual(loadSettings().rconPassword, 'super-secret-rcon-pw', 'stored rconPassword preserved');
  });

  // 5. safeServerFolderToDelete blocks symlinks & Unix/Windows system dirs
  await test('safeServerFolderToDelete blocks system dirs and symbolic links', () => {
    const realSrv = fs.mkdtempSync(path.join(tmpUserData, 'real-srv-'));
    fs.writeFileSync(path.join(realSrv, 'server.properties'), 'server-port=25565\n');
    assert.strictEqual(safeServerFolderToDelete(realSrv).ok, true);

    // Symlink / junction check (skip cleanly if OS denies symlink creation without privilege)
    const linkPath = path.join(tmpUserData, 'link-srv-' + Date.now());
    let createdLink = false;
    try {
      fs.symlinkSync(realSrv, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
      createdLink = true;
    } catch {}
    if (createdLink) {
      const res = safeServerFolderToDelete(linkPath);
      assert.strictEqual(res.ok, false, 'symlink/junction must be refused');
      assert.ok(/symbolic link|junction/i.test(res.error));
      try { fs.rmSync(linkPath, { recursive: true, force: true }); } catch {}
    }
    assert.strictEqual(safeServerFolderToDelete('/etc').ok, false);
    assert.strictEqual(safeServerFolderToDelete('C:\\Windows').ok, false);
  });

  // 6. Structured logger with secret scrubbing
  await test('logger writes JSONL and scrubs Bearer tokens, Discord webhooks, passwords, and safeStorage blobs', () => {
    const logDir = path.join(tmpUserData, 'test-logs');
    const okW = logger.error('test-scope', 'Auth failed: Bearer abcdef123456 https://discord.com/api/webhooks/12345/SecretTok99', {
      remoteToken: 'tok-raw-value',
      detail: 'rcon.password=MyRconPass! safe:QUJDREVGR0hJSktMTU5P',
    }, { logDir });
    assert.strictEqual(okW, true);
    const content = fs.readFileSync(logger.logFilePath(logDir), 'utf8');
    assert.ok(!content.includes('abcdef123456'), 'Bearer token scrubbed');
    assert.ok(!content.includes('SecretTok99'), 'Discord webhook scrubbed');
    assert.ok(!content.includes('tok-raw-value'), 'remoteToken meta scrubbed');
    assert.ok(!content.includes('MyRconPass!'), 'rcon.password scrubbed');
    assert.ok(!content.includes('QUJDREVGR0hJSktMTU5P'), 'safeStorage blob scrubbed');
    const parsed = JSON.parse(content.trim().split('\n').pop());
    assert.strictEqual(parsed.level, 'error');
    assert.strictEqual(parsed.scope, 'test-scope');
  });

  // 7. Unified IPC guard: senderFrame check + ALS + secret-scrubbed error logging
  await test('wrapIpcMain enforces senderFrame origin, ALS scope, and scrubs thrown errors', async () => {
    const handlers = {};
    const rawIpc = { handle: (ch, fn) => { handlers[ch] = fn; } };
    const ctx = createContext();
    ctx.activeInstanceId = 'inst-alpha';
    const logged = [];
    const mockLog = {
      warn: (s, m, meta) => logged.push({ level: 'warn', s, m, meta }),
      error: (s, m, err) => logged.push({ level: 'error', s, m, err }),
    };
    const wrapped = wrapIpcMain(rawIpc, ctx, { logger: mockLog });
    wrapped.handle('test:echo', async () => ({ inst: ctx.inst() }));
    wrapped.handle('test:boom', async () => { throw new Error('Leak Bearer secretToken9999'); });

    const allowedUrl = getAllowedAppUrl();
    assert.strictEqual(isAllowedSenderFrame({ senderFrame: { url: allowedUrl + '#settings' } }, allowedUrl), true);
    assert.strictEqual(isAllowedSenderFrame({ senderFrame: { url: 'https://evil.example/index.html' } }, allowedUrl), false);
    assert.strictEqual(isAllowedSenderFrame({ senderFrame: { url: 'file:///tmp/evil.html' } }, allowedUrl), false);

    // Allowed frame runs inside active instance ALS
    const res = await handlers['test:echo']({ senderFrame: { url: allowedUrl } });
    assert.strictEqual(res.inst, 'inst-alpha');

    // Untrusted frame is blocked
    let blockedErr = null;
    try { await handlers['test:echo']({ senderFrame: { url: 'https://evil.example/' } }); } catch (e) { blockedErr = e; }
    assert.ok(blockedErr && /Forbidden IPC sender frame/.test(blockedErr.message));

    // Error thrown by handler is logged and scrubbed before rethrowing
    let boomErr = null;
    try { await handlers['test:boom']({ senderFrame: { url: allowedUrl } }); } catch (e) { boomErr = e; }
    assert.ok(boomErr && !boomErr.message.includes('secretToken9999'));
    assert.ok(logged.some(l => l.level === 'error' && l.m.includes('test:boom')));
  });

  // 8. Remote HTTP security headers, CSP frame-ancestors, SSE per-IP cap, UTF-8 byte cap
  await test('remote.js sets security headers, CSP frame-ancestors, per-IP SSE limit, and UTF-8 byte cap', async () => {
    const token = 'test-remote-token-123456';
    const rem = createRemoteServer({
      token,
      readOnly: false,
      handlers: {
        status: async () => ({ status: 'stopped' }),
        command: async () => ({ ok: true }),
      },
    });
    const port = await rem.listen();
    try {
      const h = await httpReq(port, { path: '/health' });
      assert.strictEqual(h.status, 200);
      assert.strictEqual(h.headers['x-content-type-options'], 'nosniff');
      assert.strictEqual(h.headers['cache-control'], 'no-store');
      assert.strictEqual(h.headers['referrer-policy'], 'no-referrer');
      assert.strictEqual(h.headers['x-frame-options'], 'DENY');

      const ui = await httpReq(port, { path: '/' });
      if (ui.status === 200) {
        assert.ok(String(ui.headers['content-security-policy'] || '').includes("frame-ancestors 'none'"));
        assert.ok(String(ui.headers['content-security-policy'] || '').includes("form-action 'self'"));
      }

      // Multi-byte UTF-8 body > 64KB in bytes (< 64K chars) must trigger 413
      const utf8Payload = JSON.stringify({ command: '€'.repeat(25000) }); // ~75KB UTF-8 bytes, ~25K UTF-16 chars
      assert.ok(utf8Payload.length < 64 * 1024 && Buffer.byteLength(utf8Payload, 'utf8') > 64 * 1024);
      let bigStatus = 0;
      try {
        const big = await httpReq(port, {
          method: 'POST',
          path: '/command',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: utf8Payload,
        });
        bigStatus = big.status;
      } catch { bigStatus = 413; /* req.destroy() after 413 may reset socket */ }
      assert.strictEqual(bigStatus, 413);

      // Per-IP SSE cap (MAX_SSE_PER_IP = 3 -> 4th returns 429)
      const openSse = () => new Promise((resolve, reject) => {
        const r = http.get({ host: '127.0.0.1', port, path: '/events', headers: { authorization: `Bearer ${token}` } }, res => {
          res.on('error', () => {});
          r.removeListener('error', reject);
          r.on('error', () => {});
          resolve({ req: r, status: res.statusCode, res });
        });
        r.on('error', reject);
      });
      const conns = [];
      try {
        for (let i = 0; i < 3; i++) {
          const c = await openSse();
          assert.strictEqual(c.status, 200);
          conns.push(c);
        }
        const fourth = await openSse();
        assert.strictEqual(fourth.status, 429, '4th SSE stream from same IP must return 429');
        fourth.req.destroy();
      } finally {
        for (const c of conns) { try { c.req.destroy(); } catch {} }
      }
    } finally {
      rem.close();
    }
  });

  // 9. MCP HTTP strict pathname routing, headers, and prompt args size cap
  await test('mcp/server.js enforces exact pathname matching, security headers, and prompt args cap', async () => {
    const ctx = createContext();
    startMcpServer(ctx);
    for (let i = 0; i < 50 && !ctx.mcpPort; i++) await new Promise(r => setTimeout(r, 20));
    assert.ok(ctx.mcpPort && ctx.mcpToken, 'MCP server started');
    try {
      const health = await httpReq(ctx.mcpPort, { path: '/health' });
      assert.strictEqual(health.status, 200);
      assert.strictEqual(health.headers['x-content-type-options'], 'nosniff');
      assert.strictEqual(health.headers['cache-control'], 'no-store');

      const authHeaders = { authorization: `Bearer ${ctx.mcpToken}` };
      // Prefix-bypass paths must return 404 (not match /prompt or /resource)
      const badPrompt = await httpReq(ctx.mcpPort, { path: '/prompt-evil', headers: authHeaders });
      assert.strictEqual(badPrompt.status, 404);
      const badRes = await httpReq(ctx.mcpPort, { path: '/resource-evil', headers: authHeaders });
      assert.strictEqual(badRes.status, 404);

      // Oversized base64 args on /prompt (> 12 KB, within Node's 16 KB header limit) returns 413
      const hugeArgs = 'A'.repeat(13000);
      const bigPrompt = await httpReq(ctx.mcpPort, { path: `/prompt?name=diagnose&args=${hugeArgs}`, headers: authHeaders });
      assert.strictEqual(bigPrompt.status, 413);
    } finally {
      stopMcpServer(ctx);
    }
  });

  // 10. Multi-instance ALS isolation: stabilityTimer, pendingUpdateSession, handleAutoRestart
  await test('context.js isolates stabilityTimer/pendingUpdateSession and handleAutoRestart targets ctx.inst()', async () => {
    const ctx = createContext();
    ctx.runInInstance('A', () => {
      ctx.pendingUpdateSession = 'sess-A';
      ctx.runInInstance('B', () => {
        ctx.pendingUpdateSession = 'sess-B';
      });
      assert.strictEqual(ctx.pendingUpdateSession, 'sess-A');
    });
    assert.strictEqual(ctx.instances.get('A').pendingUpdateSession, 'sess-A');
    assert.strictEqual(ctx.instances.get('B').pendingUpdateSession, 'sess-B');

    // Background instance B crashes while active instance is A -> must restart with B's settings
    const dirA = fs.mkdtempSync(path.join(tmpUserData, 'instA-'));
    const dirB = fs.mkdtempSync(path.join(tmpUserData, 'instB-'));
    const addA = addInstance({ name: 'Alpha', serverPath: dirA });
    const addB = addInstance({ name: 'Beta', serverPath: dirB });
    saveSettingsFor(addA.id, { serverPath: dirA, autoRestart: false });
    saveSettingsFor(addB.id, { serverPath: dirB, autoRestart: true, autoRestartDelaySeconds: 1, autoRestartMaxAttempts: 2 });

    ctx.activeInstanceId = addA.id;
    let restartedPath = null;
    let restartedInstId = null;
    await new Promise(resolve => {
      ctx.runInInstance(addB.id, () => {
        handleAutoRestart(ctx, false, 1, {
          loadSettingsFor: (id) => ({ serverPath: id === addB.id ? dirB : dirA, autoRestart: id === addB.id, autoRestartDelaySeconds: 0.02, autoRestartMaxAttempts: 2 }),
          startServer: async (c, settings) => {
            restartedPath = settings.serverPath;
            restartedInstId = c.inst();
            resolve();
          },
        });
      });
    });
    assert.strictEqual(restartedPath, dirB, 'background auto-restart must use crashed instance serverPath');
    assert.strictEqual(restartedInstId, addB.id, 'background auto-restart must run inside crashed instance ALS');
  });

  // 11. Unified shutdownAll(): stops Prometheus/Remote/MCP/Discord/Tunnels, RCON-first stop, live exit check
  await test('shutdownAll() stops all services, sends RCON-first stop, detects clean exit immediately, avoids killing exited PIDs', async () => {
    const ctx = createContext();
    const calls = [];
    ctx.stopPrometheus = () => calls.push('prometheus');
    ctx.stopRemoteServer = () => calls.push('remote');
    ctx.stopMcpServer = () => calls.push('mcp');
    ctx.discordRpc = { stop: () => calls.push('discord') };
    ctx.activeInstanceId = 'inst1';

    ctx.runInInstance('inst1', () => {
      ctx.serverProcess = { pid: 99991, stdin: { writable: true, write: () => {} } };
      ctx.serverStatus = 'running';
    });
    ctx.runInInstance('inst2', () => {
      ctx.serverProcess = { pid: 99992, stdin: { writable: true, write: () => {} } };
      ctx.serverStatus = 'running';
    });

    const stoppedViaRcon = [];
    const killedPids = [];
    const ctl = shutdownAll(ctx, {
      disposeHelpers: false,
      stopTunnelFn: () => calls.push('tunnel'),
      stopPinggyFn: () => calls.push('pinggy'),
      sendStopFn: async (c) => { stoppedViaRcon.push(c.inst()); return { ok: true }; },
      killFn: (pid) => { killedPids.push(pid); },
    });

    for (const svc of ['prometheus', 'remote', 'mcp', 'discord', 'tunnel', 'pinggy']) {
      assert.ok(calls.includes(svc), `shutdownAll must stop ${svc}`);
    }
    assert.deepStrictEqual(stoppedViaRcon.sort(), ['inst1', 'inst2']);
    assert.strictEqual(ctl.isAnyAlive(), true);

    // Simulate inst1 exiting cleanly while inst2 remains stuck
    ctx.instances.get('inst1').serverProcess = null;
    ctx.instances.get('inst1').serverStatus = 'stopped';
    assert.strictEqual(ctl.isAnyAlive(), true);

    // Force-kill survivors must ONLY kill inst2 (never inst1's already-exited PID 99991!)
    ctl.forceKillSurvivors();
    assert.deepStrictEqual(killedPids, [99992]);

    // When inst2 also exits, isAnyAlive() immediately returns false (fixes 10s quit hang)
    ctx.instances.get('inst2').serverProcess = null;
    ctx.instances.get('inst2').serverStatus = 'stopped';
    assert.strictEqual(ctl.isAnyAlive(), false);
  });

  // 12. world-ops rejects symlinked world directory
  await test('world-ops renameWorld rejects symlinked world folders', async () => {
    const srv = fs.mkdtempSync(path.join(tmpUserData, 'wops-'));
    const outside = fs.mkdtempSync(path.join(tmpUserData, 'outside-'));
    const linkWorld = path.join(srv, 'linked_world');
    let linked = false;
    try {
      fs.symlinkSync(outside, linkWorld, process.platform === 'win32' ? 'junction' : 'dir');
      linked = true;
    } catch {}
    if (linked) {
      const r = await worldOps.renameWorld(srv, 'linked_world', 'renamed_world');
      assert.strictEqual(r.ok, false);
      assert.ok(/symbolic link/i.test(r.error));
    }
  });

  // 13. ps-host recycles stuck child on timeout (Windows only)
  if (psHost.IS_WIN) {
    await test('ps-host recycles stuck PowerShell child on timeout so next command stays synchronized', async () => {
      let timedOut = false;
      try {
        await psHost.run('Start-Sleep -Seconds 5; Write-Output "STALE_LATE_OUTPUT"', 250);
      } catch (e) {
        timedOut = /timeout/i.test(e.message);
      }
      assert.strictEqual(timedOut, true, 'slow command must time out');
      const fresh = await psHost.run('Write-Output "CLEAN_NEXT"', 8000);
      assert.strictEqual(fresh.trim(), 'CLEAN_NEXT', 'subsequent command must not receive stale output');
      psHost.dispose();
    });
  }

  fs.rmSync(tmpUserData, { recursive: true, force: true });
  console.log(`\n${passed} passed, 0 failed`);
  process.exit(0);
})().catch(e => {
  console.error('FAIL:', e);
  try { fs.rmSync(tmpUserData, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
