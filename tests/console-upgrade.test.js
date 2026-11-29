// console-upgrade.test.js — regression tests for Console backend & renderer bugfixes/UX upgrades.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  sendConsoleCommand,
  createLineSplitter,
  isCommandErrorReply,
  normalizeConsoleCommand,
  stripLogColors,
} = require('../src/main/server-lifecycle.js');
const { pollTick, pollCommandsFor } = require('../src/main/server-poll.js');
const { registerIntegrationHandlers } = require('../src/main/integrations-handlers.js');

const ROOT = path.join(__dirname, '..');
let pass = 0;
function ok(name, cond) {
  assert(cond, `FAIL: ${name}`);
  pass++;
  console.log(`PASS ${name}`);
}

(async () => {
  // 1. normalizeConsoleCommand & stripLogColors & isCommandErrorReply
  ok('normalizeConsoleCommand strips single leading slash', normalizeConsoleCommand('/tps') === 'tps');
  ok('normalizeConsoleCommand trims surrounding whitespace', normalizeConsoleCommand('  /gamemode creative Steve  ') === 'gamemode creative Steve');
  ok('normalizeConsoleCommand preserves double slash (WorldEdit)', normalizeConsoleCommand('//wand') === '//wand');
  ok('stripLogColors removes ANSI SGR and Minecraft section codes',
    stripLogColors('\u001b[32mINFO\u001b[0m \u00a7cError\u00a7r') === 'INFO Error');
  ok('isCommandErrorReply detects Minecraft unknown command',
    isCommandErrorReply('Unknown or incomplete command, see below for error'));
  ok('isCommandErrorReply detects <--[HERE] pointer',
    isCommandErrorReply('asdasd<--[HERE]'));
  ok('isCommandErrorReply detects colored RCON error',
    isCommandErrorReply('\u00a7cNo player was found'));
  ok('isCommandErrorReply does not flag normal reply',
    !isCommandErrorReply('There are 1 of a max of 20 players online: Steve'));

  // 2. sendConsoleCommand logs RCON responses & classifies errors
  {
    const logged = [];
    const live = { tps: null, mspt: null, players: [] };
    const ctx = {
      lastManualCommandAt: 0,
      live,
      send: () => {},
      appendLog: (text, type) => logged.push({ text, type }),
      serverProcess: null,
      rcon: {
        connected: true,
        exec: async (cmd) => {
          if (cmd === 'asdasd') return 'Unknown or incomplete command, see below for error\nasdasd<--[HERE]';
          if (cmd === 'list') return 'There are 1 of a max of 20 players online: Alex';
          return '';
        },
      },
    };

    const rErr = await sendConsoleCommand(ctx, '/asdasd');
    ok('sendConsoleCommand normalizes leading / and returns RCON output',
      rErr.ok === true && rErr.via === 'rcon' && rErr.output.includes('Unknown or incomplete command'));
    ok('sendConsoleCommand logs echoed normalized command',
      logged[0].text === '> asdasd' && logged[0].type === 'command');
    ok('sendConsoleCommand logs RCON error lines with type=error',
      logged[1].type === 'error' && logged[2].type === 'error' && logged[2].text === 'asdasd<--[HERE]');

    logged.length = 0;
    const rList = await sendConsoleCommand(ctx, 'list');
    ok('sendConsoleCommand logs normal RCON reply as type=server',
      rList.ok === true && logged.some(l => l.type === 'server' && l.text.includes('players online: Alex')));
    ok('sendConsoleCommand feeds RCON reply to parseServerLine',
      live.players.includes('Alex'));

    const rEmpty = await sendConsoleCommand(ctx, '   /   ');
    ok('sendConsoleCommand rejects empty command after slash strip', rEmpty.ok === false);
  }

  // 3. createLineSplitter reassembles fragmented stdout/stderr chunks
  {
    const lines = [];
    const sp = createLineSplitter(l => lines.push(l));
    sp.push('2026-01-01 INFO Hello ');
    ok('createLineSplitter holds partial chunk until newline', lines.length === 0);
    sp.push('World\r\nLine 2\nTrailing');
    ok('createLineSplitter emits complete lines across chunks',
      lines.length === 2 && lines[0] === '2026-01-01 INFO Hello World' && lines[1] === 'Line 2');
    sp.flush();
    ok('createLineSplitter flush emits trailing partial line',
      lines.length === 3 && lines[2] === 'Trailing');
  }

  // 4. server-poll.js RCON isolation & manual-command grace window
  {
    const rconCmds = [];
    const stdinWrites = [];
    const ctx = {
      lastManualCommandAt: 0,
      tpsUnsupported: false,
      sparkAvailable: false,
      live: { tps: null, mspt: null, players: [] },
      send: () => {},
      suppressStatusUntil: 0,
      rcon: {
        connected: true,
        exec: async (cmd) => {
          rconCmds.push(cmd);
          if (cmd === 'list') return 'There are 1 of a max of 20 players online: Notch';
          if (cmd === 'tps') return 'TPS from last 1m, 5m, 15m: 20.0, 20.0, 20.0';
          return '';
        },
      },
      serverProcess: { stdin: { writable: true, write: s => stdinWrites.push(s) } },
    };

    await pollTick(ctx, 'paper-like', 1);
    ok('pollTick uses RCON when connected and never writes to stdin',
      rconCmds.includes('list') && rconCmds.includes('tps') && stdinWrites.length === 0);
    ok('pollTick over RCON updates ctx.live without touching suppressStatusUntil',
      ctx.live.players.includes('Notch') && ctx.live.tps === 20 && ctx.suppressStatusUntil === 0);

    // Grace window: skip pollTick right after manual command
    rconCmds.length = 0;
    ctx.lastManualCommandAt = Date.now();
    await pollTick(ctx, 'paper-like', 2);
    ok('pollTick skips polling during 3s manual command grace window', rconCmds.length === 0);

    // Stdin-only server (e.g., PumpkinMC) uses tight 1500ms suppress window
    ctx.rcon = null;
    ctx.lastManualCommandAt = 0;
    const before = Date.now();
    await pollTick(ctx, 'pumpkin', 1);
    ok('pollTick falls back to stdin on PumpkinMC with tight suppress window',
      stdinWrites.includes('list\r\n') && stdinWrites.includes('tps\r\n')
      && ctx.suppressStatusUntil >= before + 1000 && ctx.suppressStatusUntil <= before + 2200);
    ok('pollCommandsFor includes tps for pumpkin', pollCommandsFor(ctx, 'pumpkin', 1).includes('tps'));
  }

  // 5. console:clear IPC handler clears ctx.consoleBuffer
  {
    const handlers = {};
    const fakeIpc = { handle: (ch, fn) => { handlers[ch] = fn; } };
    const ctx = { consoleBuffer: [{ time: '12:00:00', text: 'old line', type: 'server' }] };
    registerIntegrationHandlers(fakeIpc, ctx, {});
    ok('console:clear IPC handler is registered', typeof handlers['console:clear'] === 'function');
    const res = await handlers['console:clear']();
    ok('console:clear empties ctx.consoleBuffer', res.ok === true && ctx.consoleBuffer.length === 0);
  }

  // 6. Frontend 08b-console.js pure helpers (ANSI/§ XSS-safe rendering, logLevel, cross-instance, autocomplete)
  {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'js', '08b-console.js'), 'utf8');
    const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const isSafePlayerName = n => typeof n === 'string' && /^[A-Za-z0-9_.-]{1,16}$/.test(n);
    const linkifyKnownPlayers = (text, names) => {
      const html = esc(text);
      const list = (names || []).filter(isSafePlayerName);
      if (!list.length) return html;
      const re = new RegExp('\\b(' + list.join('|') + ')\\b', 'g');
      return html.replace(re, m => '<a href="#" class="log-player" data-player="' + m + '">' + m + '</a>');
    };
    const sandbox = {
      esc,
      isSafePlayerName,
      linkifyKnownPlayers,
      state: {
        activeInstanceId: 'inst-A',
        live: { players: ['Steve', 'Alex'] },
        files: { target: { software: 'pumpkin' }, hasPumpkinConfig: true, knownPlayers: [] },
      },
      localStorage: { getItem: () => '[]', setItem: () => {} },
      console,
    };
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox);

    ok('08b-console logLevel classifies Pumpkin/Rust WARN',
      sandbox.logLevel({ type: 'server', text: '\u001b[90m18:01:16\u001b[0m \u001b[33mWARN\u001b[0m Chunk slow' }) === 'warn');
    ok('08b-console logLevel classifies Pumpkin/Rust ERROR & panic',
      sandbox.logLevel({ type: 'server', text: '18:01:16 ERROR failed' }) === 'error'
      && sandbox.logLevel({ type: 'server', text: "thread 'main' panicked at src/lib.rs" }) === 'error');
    ok('08b-console logLevel classifies stderr & RCON command errors',
      sandbox.logLevel({ type: 'stderr', text: 'oops' }) === 'error'
      && sandbox.logLevel({ type: 'server', text: 'Unknown or incomplete command, see below for error' }) === 'error');

    ok('08b-console shouldAcceptLogLine blocks cross-instance error bleed',
      sandbox.shouldAcceptLogLine({ instanceId: 'inst-B', text: 'crash' }, 'inst-A') === false
      && sandbox.shouldAcceptLogLine({ instanceId: 'inst-A', text: 'ok' }, 'inst-A') === true);

    const xssRendered = sandbox.formatConsoleText('\u001b[31m<img src=x onerror=alert(1)>\u001b[0m Steve', ['Steve'], 'img');
    ok('08b-console formatConsoleText renders ANSI span safely without XSS',
      xssRendered.includes('class="ansi-red"')
      && !xssRendered.includes('<img')
      && xssRendered.includes('&lt;')
      && xssRendered.includes('<mark class="log-hit">img</mark>')
      && xssRendered.includes('data-player="Steve"'));

    const mcRendered = sandbox.formatConsoleText('\u00a7aTPS: \u00a7l20.0\u00a7r', [], '');
    ok('08b-console formatConsoleText renders Minecraft section-sign colors and bold',
      mcRendered.includes('class="ansi-green"') && mcRendered.includes('ansi-bold') && !mcRendered.includes('\u00a7'));

    const cmdComp = sandbox.getConsoleCompletions('whi');
    ok('08b-console Tab autocomplete suggests matching commands',
      cmdComp.some(c => c.insert === 'whitelist'));
    const playerComp = sandbox.getConsoleCompletions('op St');
    ok('08b-console Tab autocomplete suggests online player names',
      playerComp.some(c => c.insert === 'op Steve'));
  }

  console.log(`\n${pass} passed, 0 failed`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
