// tests/v1321-fixes.test.js — regression tests for v13.2.1 bugfixes & security hardening.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const nbt = require('prismarine-nbt');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name); process.exitCode = 1; }
}

async function run() {
  // 1. client-sync: recognizes sourceUrl (Modrinth CDN) and env.{client,server}
  {
    const { classifyModForClient, planClientMrpack } = require('../src/main/client-sync.js');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-v1321-sync-'));
    try {
      fs.mkdirSync(path.join(tmp, 'mods'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'mods', 'sodium.jar'), Buffer.from('PK\x03\x04dummy-sodium'));
      fs.writeFileSync(path.join(tmp, 'mods', 'server-only.jar'), Buffer.from('PK\x03\x04dummy-srv'));
      fs.writeFileSync(path.join(tmp, 'observerlauncher-manifest.json'), JSON.stringify([
        {
          fileName: 'sodium.jar',
          title: 'Sodium',
          slug: 'sodium',
          sourceUrl: 'https://cdn.modrinth.com/data/AANobbMI/versions/1/sodium.jar',
          env: { client: 'required', server: 'optional' },
        },
        {
          fileName: 'server-only.jar',
          title: 'ServerOnly',
          slug: 'server-only',
          sourceUrl: 'https://cdn.modrinth.com/data/XYZ/versions/1/server-only.jar',
          env: { client: 'unsupported', server: 'required' },
        },
      ]));

      const cls = classifyModForClient(path.join(tmp, 'mods', 'server-only.jar'), 'server-only.jar', {
        slug: 'server-only',
        env: { client: 'unsupported', server: 'required' },
      });
      ok('client-sync excludes server-only mod from manifest env.{client,server}', cls.include === false);

      const plan = planClientMrpack(tmp);
      ok('client-sync places Modrinth sourceUrl mod in modrinthMods (not local overrides)',
        plan.ok && plan.modrinthMods.length === 1 && plan.modrinthMods[0].url.includes('cdn.modrinth.com') && plan.localMods.length === 0);
      ok('client-sync excludes env.client=unsupported mod in plan',
        plan.excludedMods.some(m => m.fileName === 'server-only.jar'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  // 2. player-snapshots: lossless NBT restore preserves enchants & MC 1.21.5+ equipment
  {
    const snaps = require('../src/main/player-snapshots.js');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-v1321-snap-'));
    const prevDataDir = process.env.OBSERVER_DATA_DIR;
    process.env.OBSERVER_DATA_DIR = path.join(tmp, 'data');
    try {
      const uuid = '12345678-1234-4234-8234-123456789abc';
      const pdir = path.join(tmp, 'world', 'playerdata');
      fs.mkdirSync(pdir, { recursive: true });
      const datPath = path.join(pdir, `${uuid}.dat`);
      const origNbt = {
        type: 'compound',
        name: '',
        value: {
          DataVersion: { type: 'int', value: 4325 },
          Inventory: {
            type: 'list',
            value: {
              type: 'compound',
              value: [{
                Slot: { type: 'byte', value: 0 },
                id: { type: 'string', value: 'minecraft:netherite_sword' },
                count: { type: 'int', value: 1 },
                components: {
                  type: 'compound',
                  value: {
                    'minecraft:custom_name': { type: 'string', value: '"Excalibur"' },
                  },
                },
              }],
            },
          },
          equipment: {
            type: 'compound',
            value: {
              head: {
                type: 'compound',
                value: {
                  id: { type: 'string', value: 'minecraft:netherite_helmet' },
                  count: { type: 'int', value: 1 },
                },
              },
            },
          },
        },
      };
      fs.writeFileSync(datPath, zlib.gzipSync(nbt.writeUncompressed(origNbt)));

      const ctx = { currentServerPath: tmp, inst: () => 'test-inst', serverProcess: null };
      const cap = await snaps.capturePlayerSnapshot(ctx, { uuid, name: 'Kag', label: 'Before wipe' });
      ok('capturePlayerSnapshot stores lossless rawNbtBase64', cap.ok && !!cap.snapshot.rawNbtBase64);

      // Wipe player .dat inventory & equipment
      const wiped = {
        type: 'compound',
        name: '',
        value: {
          DataVersion: { type: 'int', value: 4325 },
          Inventory: { type: 'list', value: { type: 'compound', value: [] } },
          equipment: { type: 'compound', value: {} },
        },
      };
      fs.writeFileSync(datPath, zlib.gzipSync(nbt.writeUncompressed(wiped)));

      const rest = await snaps.restorePlayerSnapshot(ctx, { uuid, name: 'Kag', snapId: cap.snapshot.id });
      ok('restorePlayerSnapshot restores in lossless offline mode', rest.ok && rest.lossless === true);

      const after = await nbt.parse(fs.readFileSync(datPath));
      const rv = after.parsed.value;
      const sword = rv.Inventory.value.value[0];
      ok('restored sword retains custom_name component',
        sword && sword.components?.value?.['minecraft:custom_name']?.value === '"Excalibur"');
      ok('restored MC 1.21.5+ equipment.head retains netherite_helmet',
        rv.equipment?.value?.head?.value?.id?.value === 'minecraft:netherite_helmet');
    } finally {
      if (prevDataDir === undefined) delete process.env.OBSERVER_DATA_DIR;
      else process.env.OBSERVER_DATA_DIR = prevDataDir;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  // 3. ipc-guard: fail-closed when event lacks senderFrame & wraps ipcMain.on
  {
    const { isAllowedSenderFrame, wrapIpcMain } = require('../src/main/ipc-guard.js');
    const allowed = 'file:///app/index.html';
    ok('isAllowedSenderFrame rejects event object missing senderFrame', isAllowedSenderFrame({}, allowed) === false);
    const listeners = {};
    const rawIpc = {
      handle() {},
      on(ch, fn) { listeners[ch] = fn; },
    };
    let called = 0;
    const wrapped = wrapIpcMain(rawIpc, { activeInstanceId: 'a', runInInstance: (_, fn) => fn() }, {
      allowedUrl: allowed,
      logger: { warn() {}, error() {} },
    });
    wrapped.on('mcp:confirm-response', () => { called++; });
    listeners['mcp:confirm-response']({ senderFrame: { url: 'https://evil.test/' } });
    ok('wrapIpcMain blocks untrusted ipcMain.on senderFrame', called === 0);
    listeners['mcp:confirm-response']({ senderFrame: { url: allowed } });
    ok('wrapIpcMain allows trusted ipcMain.on senderFrame', called === 1);
  }

  // 4. MCP prompts reference only active tool names (zero dead tool names)
  {
    const { PROMPTS } = require('../src/mcp/prompts.js');
    const allText = PROMPTS.map(p => p.build({}).map(m => m.content.text).join('\n')).join('\n');
    const deadTools = ['plan_modpack', 'explain_crash', 'read_server_log', 'validate_config', 'assemble_modpack', 'search_modpacks', 'check_mod_compat', 'apply_geyser_fix', 'get_network_info'];
    const leaked = deadTools.filter(d => allText.includes(d));
    ok('MCP prompts contain zero removed tool names', leaked.length === 0);
  }

  // 5. MCP server LIFECYCLE_TOOLS excludes safe_restart & release.yml runs npm test
  {
    const serverSrc = fs.readFileSync(path.join(__dirname, '../src/mcp/server.js'), 'utf8');
    const relYml = fs.readFileSync(path.join(__dirname, '../.github/workflows/release.yml'), 'utf8');
    ok('MCP LIFECYCLE_TOOLS does not auto-allow safe_restart', !/LIFECYCLE_TOOLS\s*=\s*new Set\([^)]*safe_restart/.test(serverSrc));
    ok('release.yml gates release job on npm test', relYml.includes('npm test') && relYml.includes('needs: test'));
  }

  console.log(`\nv1321-fixes: ${pass} passed, ${fail} failed`);
}

run().catch(e => { console.error(e); process.exit(1); });
