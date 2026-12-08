const Module = require('module');
const origLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'electron') return { ipcMain: { handle: () => {} }, app: { getPath: () => '.' } };
  return origLoad.apply(this, arguments);
};

const fs = require('fs');
const path = require('path');
const os = require('os');
const { getTool } = require('../src/mcp/tools.js');

let pass = 0, fail = 0;
const check = (name, cond) => cond ? (pass++, console.log('PASS', name)) : (fail++, console.log('FAIL', name));

(async () => {
  // Test 1: tReadFile returns result with content and masks passwords
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-mcp-rf-'));
  const propsPath = path.join(tmpDir, 'server.properties');
  fs.writeFileSync(propsPath, 'rcon.password=SuperSecret123\nmotd=A Minecraft Server\nserver-port=25565\n', 'utf8');

  const ctx = { currentServerPath: tmpDir };
  const rf = getTool('read_file');
  const res = await rf.handler(ctx, { path: 'server.properties' });

  check('read_file returned ok', res && res.ok === true);
  check('read_file has result', res && res.result && typeof res.result === 'object');
  check('read_file has content', typeof res?.result?.content === 'string');
  check('password was masked', res.result.content.includes('rcon.password=[redacted]') && !res.result.content.includes('SuperSecret123'));
  check('other props preserved', res.result.content.includes('server-port=25565'));

  // Test 2: Bridge payload unpack logic handles both { ok: true, result: ... } and flat { ok: true, ... }
  const unpack = (r) => r.ok ? (r.result !== undefined ? r.result : (() => { const { ok, ...rest } = r; return Object.keys(rest).length ? rest : { ok: true }; })()) : { ok: false, error: r.error || 'unknown' };
  
  const nested = unpack({ ok: true, result: { content: 'hello' } });
  check('nested result unpacked', nested.content === 'hello');

  const flat = unpack({ ok: true, content: 'world', size: 5 });
  check('flat result preserved content', flat.content === 'world' && flat.size === 5);

  const emptyOk = unpack({ ok: true });
  check('empty ok returns { ok: true }', emptyOk.ok === true && Object.keys(emptyOk).length === 1);

  // Test 3: list_prompts and get_prompt internal handlers
  const { tListPrompts, tGetPrompt } = require('../src/mcp/tools-status.js');
  const lpRes = await tListPrompts(ctx, {});
  check('list_prompts returns prompts', lpRes && lpRes.ok && Array.isArray(lpRes.result?.prompts) && lpRes.result.prompts.length === 10);

  const gpRes = await tGetPrompt(ctx, { name: 'diagnose_server' });
  check('get_prompt returns messages', gpRes && gpRes.ok && Array.isArray(gpRes.result?.messages) && gpRes.result.messages.length > 0);

  // Test 4: read_file resolves virtual resources server/status and crash-reports/latest
  const rfStatus = await rf.handler(ctx, { path: 'server/status' });
  check('read_file server/status ok', rfStatus && rfStatus.ok && typeof rfStatus.result?.content === 'string');

  const rfCrash = await rf.handler(ctx, { path: 'crash-reports/latest' });
  check('read_file crash-reports/latest ok', rfCrash && rfCrash.ok && typeof rfCrash.result?.content === 'string');

  // Test 5: callTool pre-validates path traversal before confirmation prompt
  const { callTool } = require('../src/mcp/server.js');
  const guardCtx = { activeInstanceId: 'default', runInInstance: (id, fn) => fn(), onMcpConfirm: () => { throw new Error('should not ask confirm'); } };
  const evilDel = await callTool(guardCtx, 'restore_backup', { name: '../server.properties' }, {});
  check('callTool pre-validates traversal without prompt', evilDel && evilDel.ok === false && /invalid/i.test(evilDel.error || ''));

  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

