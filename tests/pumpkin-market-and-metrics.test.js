// pumpkin-market-and-metrics.test.js — regression tests for PumpkinMC metrics telemetry fixes
// (Windows PID filtering, ANSI-safe /tps polling, renderer telemetry mode) and Pumpkin Market
// + .wasm/.native/.deactivated plugin support.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pumpkinMarket = require('../src/main/pumpkin-market.js');
const { serverFiles } = require('../src/main/server-files.js');
const { parseServerLine } = require('../src/main/server-files.js');
const { toggleContent, toggledName } = require('../src/main/content-ops.js');
const { scanContentConflicts } = require('../src/main/content-conflicts.js');
const { checkUpdates, applyUpdates } = require('../src/main/content-updates.js');
const { versionMatchesServer } = require('../src/main/server-compat.js');
const { getDefaultPumpkinToml } = require('../src/main/pumpkin-config.js');
const { recordManifestEntry } = require('../src/main/fs-utils.js');

const ROOT = path.join(__dirname, '..');
let pass = 0;
function ok(name, cond) {
  assert(cond, `FAIL: ${name}`);
  pass++;
  console.log(`PASS ${name}`);
}

const WASM_BYTES = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

(async () => {
  // 1. Windows PID discovery excludes console helpers & preserves direct native binaries
  {
    const win32Src = fs.readFileSync(path.join(ROOT, 'src', 'main', 'platform', 'win32.js'), 'utf8');
    ok('win32.js defines helper process exclusion regex including conhost/openconsole',
      /WIN_HELPER_PROCS_RE/.test(win32Src) && /conhost/.test(win32Src) && /openconsole/i.test(win32Src));
    ok('win32.js defines shell launcher regex for cmd/powershell/pwsh',
      /WIN_SHELL_PROCS_RE/.test(win32Src) && /cmd\|powershell\|pwsh/i.test(win32Src));
    ok('win32.js returns $root directly when non-shell binary (e.g. pumpkin.exe)',
      /\$r0\.ProcessName -notmatch \$shellPat/.test(win32Src));
    ok('win32.js excludes helper processes from descendant fallback',
      /\$kName -match \$helperPat/.test(win32Src) && /-not \$isHelper/.test(win32Src));
  }

  // 2. PumpkinMC /tps polling + ANSI stripping
  {
    const lcSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'server-lifecycle.js'), 'utf8');
    ok('server-lifecycle.js enables /tps polling for Pumpkin while keeping Horizon disabled',
      lcSrc.includes('ctx.tpsUnsupported = isNative && !isPumpkinEngine'));
    ok('server-lifecycle.js strips ANSI codes into cleanLine before auto-poll suppression',
      /const cleanLine =/.test(lcSrc) && /isAutoPollStatus = duringPoll[\s\S]*?\.test\(cleanLine\)/.test(lcSrc));
    ok('server-lifecycle.js suppresses Pumpkin TPS/MSPT auto-poll lines',
      lcSrc.includes('\\bTPS:\\s*[\\d.]+\\s*MSPT:'));

    const ansiLine = '\x1b[90m18:01:16\x1b[0m \x1b[32mINFO\x1b[0m TPS: \x1b[32m20.00\x1b[0m MSPT: \x1b[32m1.25ms\x1b[0m';
    const live = { tps: null, mspt: null, players: [] };
    parseServerLine(ansiLine, live, () => {});
    ok('parseServerLine parses ANSI-colored Pumpkin TPS directly', live.tps === 20);
    ok('parseServerLine parses ANSI-colored Pumpkin MSPT directly', live.mspt === 1.25);

    const shellSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'js', '08-shell.js'), 'utf8');
    ok('08-shell.js separates Pumpkin from Horizon in getEngineTelemetryMode',
      shellSrc.includes('function getEngineTelemetryMode') && shellSrc.includes('noTick: isNat && !isPumpkin'));
  }

  // 3. Pumpkin Market adapter (isWasmFile, sanitizeWasmFilename, mapPumpkinItem, search, detail, download)
  {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-mkt-unit-'));
    try {
      const wasmPath = path.join(tmp, 'ok.wasm');
      const htmlPath = path.join(tmp, 'bad.wasm');
      fs.writeFileSync(wasmPath, WASM_BYTES);
      fs.writeFileSync(htmlPath, '<html>403 Forbidden</html>');
      ok('isWasmFile accepts valid \\x00asm header', pumpkinMarket.isWasmFile(wasmPath) === true);
      ok('isWasmFile rejects HTML error page', pumpkinMarket.isWasmFile(htmlPath) === false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }

    ok('sanitizeWasmFilename cleans spaces and appends .wasm',
      pumpkinMarket.sanitizeWasmFilename('Pumpkin Voice Chat!', 'abc') === 'Pumpkin_Voice_Chat.wasm');
    ok('sanitizeWasmFilename avoids double .wasm suffix',
      pumpkinMarket.sanitizeWasmFilename('TinyAC.wasm', 'abc') === 'TinyAC.wasm');

    const freeItem = pumpkinMarket.mapPumpkinItem({
      public_id: 'plug-123',
      name: 'WorldEdit',
      version: '0.4.2',
      api_version: '0.1',
      dev_name: 'PumpkinTeam',
      downloads: 4200,
      type: 'free',
      preview_path: 'https://assets.pumpkinmc.org/icon.png',
      translated_descriptions: { 'en-US': '**Fast** region editing [docs](https://example.com)' },
    });
    ok('mapPumpkinItem marks free plugin installable', freeItem.blocked === false && freeItem.source === 'pumpkin');
    ok('mapPumpkinItem sets loaders to ["pumpkin"]', Array.isArray(freeItem.loaders) && freeItem.loaders[0] === 'pumpkin');
    ok('mapPumpkinItem strips markdown in description', freeItem.description.includes('Fast') && !freeItem.description.includes('**'));

    const paidItem = pumpkinMarket.mapPumpkinItem({
      public_id: 'paid-9',
      name: 'ProEconomy',
      type: 'paid',
      price_cents: 499,
    });
    ok('mapPumpkinItem marks paid plugin blocked with formatted priceLabel',
      paidItem.blocked === true && paidItem.paid === true && paidItem.priceLabel === '$4.99');

    const adwallItem = pumpkinMarket.mapPumpkinItem({
      public_id: 'ad-7',
      name: 'AdPlugin',
      type: 'adwall',
    });
    ok('mapPumpkinItem marks adwall plugin blocked', adwallItem.blocked === true && adwallItem.adwall === true && adwallItem.priceLabel === 'Adwall');

    // Search + category mapping + relaxation
    const seenUrls = [];
    const mockJsonSearch = async (url) => {
      seenUrls.push(url);
      if (url.includes('category=Admin')) return { items: [], has_more: false };
      return {
        items: [{ public_id: 'we-1', name: 'WorldEdit', version: '1.0.0', type: 'free', downloads: 999 }],
        has_more: true,
      };
    };
    const sr = await pumpkinMarket.searchPumpkinMarket({ query: 'world', category: 'admin', sort: 'latest', offset: 0 }, mockJsonSearch);
    ok('searchPumpkinMarket maps admin chip to Admin Tools category', seenUrls[0].includes('category=Admin+Tools'));
    ok('searchPumpkinMarket maps latest sort to newest', seenUrls[0].includes('sort=newest'));
    ok('searchPumpkinMarket relaxes category when filtered search is empty', sr.relaxed === 'category' && sr.items.length === 1);
    ok('searchPumpkinMarket preserves hasMore pagination flag', sr.hasMore === true);

    // Detail + versions
    const mockJsonDetail = async () => ({
      public_id: 'we-1',
      name: 'WorldEdit',
      version: '1.2.0',
      api_version: '0.2',
      dev_name: 'Alice',
      downloads: 500,
      type: 'free',
      file_size: 16384,
      source_link: 'https://github.com/example/we',
      versions: [
        { id: 10, version: '1.2.0', created_at: '2026-05-01T00:00:00Z' },
        { id: 9, version: '1.1.0', created_at: '2026-04-01T00:00:00Z' },
      ],
    });
    const det = await pumpkinMarket.fetchPumpkinDetail('we-1', mockJsonDetail);
    ok('fetchPumpkinDetail returns versionPickable: false and versions list',
      det.ok === true && det.versionPickable === false && det.versions.length === 2 && det.versions[0].number === '1.2.0');
    ok('fetchPumpkinDetail exposes sourceUrl and apiVersion',
      det.sourceUrl === 'https://github.com/example/we' && det.apiVersion === '0.2');

    // Download resolution (free vs paid)
    const dlFree = await pumpkinMarket.resolvePumpkinDownload({ id: 'we-1', title: 'WorldEdit' }, mockJsonDetail);
    ok('resolvePumpkinDownload points to /api/v1/rest/plugins/:id/download',
      dlFree.url === 'https://market.pumpkinmc.org/api/v1/rest/plugins/we-1/download');
    ok('resolvePumpkinDownload produces .wasm filename and hashes: null',
      dlFree.filename === 'WorldEdit.wasm' && dlFree.hashes === null && dlFree.versionId === '1.2.0');

    let blockedErr = null;
    try {
      await pumpkinMarket.resolvePumpkinDownload({ id: 'paid-9' }, async () => ({ public_id: 'paid-9', name: 'Paid', type: 'paid' }));
    } catch (e) { blockedErr = e; }
    ok('resolvePumpkinDownload rejects paid/adwall plugins with code=blocked',
      blockedErr && blockedErr.code === 'blocked');
  }

  // 4. Pumpkin plugin discovery, .deactivated toggling, conflict scanner, and update pipeline
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-ops-test-'));
    try {
      fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'Pumpkin.toml'), getDefaultPumpkinToml());
      fs.writeFileSync(path.join(dir, 'plugins', 'WorldEdit.wasm'), WASM_BYTES);
      fs.writeFileSync(path.join(dir, 'plugins', 'NativeHelper.dll'), Buffer.from('MZfake'));
      fs.writeFileSync(path.join(dir, 'plugins', 'DisabledOne.wasm.deactivated'), WASM_BYTES);
      fs.writeFileSync(path.join(dir, 'plugins', 'PaperCompat.jar'), Buffer.from('PK\x03\x04'));

      const sf = serverFiles(dir);
      ok('serverFiles lists .wasm, .dll, .jar and .wasm.deactivated on Pumpkin',
        sf.plugins.includes('WorldEdit.wasm')
        && sf.plugins.includes('NativeHelper.dll')
        && sf.plugins.includes('DisabledOne.wasm.deactivated')
        && sf.plugins.includes('PaperCompat.jar'));

      ok('toggledName uses .deactivated for .wasm plugins',
        toggledName('WorldEdit.wasm') === 'WorldEdit.wasm.deactivated');
      ok('toggledName strips .deactivated when re-enabling',
        toggledName('WorldEdit.wasm.deactivated') === 'WorldEdit.wasm');
      ok('toggledName keeps .disabled for Java .jar plugins',
        toggledName('EssentialsX.jar') === 'EssentialsX.jar.disabled');

      const t1 = toggleContent(dir, 'plugin', 'WorldEdit.wasm');
      ok('toggleContent renames WorldEdit.wasm -> WorldEdit.wasm.deactivated',
        t1.ok && t1.to === 'WorldEdit.wasm.deactivated' && fs.existsSync(path.join(dir, 'plugins', 'WorldEdit.wasm.deactivated')));
      const t2 = toggleContent(dir, 'plugin', 'WorldEdit.wasm.deactivated');
      ok('toggleContent re-enables WorldEdit.wasm.deactivated -> WorldEdit.wasm',
        t2.ok && t2.to === 'WorldEdit.wasm' && fs.existsSync(path.join(dir, 'plugins', 'WorldEdit.wasm')));

      const conflicts = await scanContentConflicts(dir);
      ok('scanContentConflicts ignores .wasm, .dll and .wasm.deactivated without corrupt-jar false positives',
        !conflicts.issues.some(i => ['WorldEdit.wasm', 'NativeHelper.dll', 'DisabledOne.wasm.deactivated'].includes(i.fileName)));

      // Update tracking for Pumpkin Market plugins
      recordManifestEntry(dir, {
        kind: 'plugin',
        fileName: 'WorldEdit.wasm',
        source: 'pumpkin',
        projectId: 'we-1',
        versionId: '1.0.0',
        version: '1.0.0',
      });
      const fakeResolve = async () => ({
        url: 'https://market.pumpkinmc.org/api/v1/rest/plugins/we-1/download',
        filename: 'WorldEdit.wasm',
        source: 'pumpkin',
        hashes: null,
        versionId: '1.2.0',
        versionNumber: '1.2.0',
      });
      const cu = await checkUpdates(dir, { resolve: fakeResolve });
      ok('checkUpdates detects newer Pumpkin Market plugin version',
        cu.ok && cu.updates === 1 && cu.items.some(i => i.fileName === 'WorldEdit.wasm' && i.status === 'update' && i.latestNumber === '1.2.0'));

      // Reject corrupt HTML download on applyUpdates
      const badUpd = await applyUpdates(dir, {
        names: ['WorldEdit.wasm'],
        resolve: fakeResolve,
        download: async (_url, dest) => { fs.writeFileSync(dest, '<html>oops</html>'); },
      });
      ok('applyUpdates rejects non-WASM payload for Pumpkin update',
        badUpd.updated.length === 0 && badUpd.errors.length === 1 && /WebAssembly/i.test(badUpd.errors[0].error));

      // Accept valid WASM download on applyUpdates
      const goodUpd = await applyUpdates(dir, {
        names: ['WorldEdit.wasm'],
        resolve: fakeResolve,
        download: async (_url, dest) => { fs.writeFileSync(dest, WASM_BYTES); },
      });
      ok('applyUpdates updates valid Pumpkin .wasm plugin cleanly',
        goodUpd.ok && goodUpd.updated.length === 1 && goodUpd.errors.length === 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 5. Compatibility & UI wiring invariants
  {
    const pumpkinSrv = { mc: 'latest', loader: 'pumpkin' };
    ok('versionMatchesServer accepts pumpkin plugin on Pumpkin server',
      versionMatchesServer({ loaders: ['pumpkin'], gameVersions: [] }, pumpkinSrv).ok === true);
    ok('versionMatchesServer rejects paper plugin on Pumpkin server',
      versionMatchesServer({ loaders: ['paper'], gameVersions: [] }, pumpkinSrv).ok === false);
    ok('versionMatchesServer accepts datapack with MC version on Pumpkin (mc=latest)',
      versionMatchesServer({ loaders: ['datapack'], gameVersions: ['1.21.4'] }, { mc: 'latest', loader: 'vanilla' }).ok === true);

    const html = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    ok('index.html CSP connect-src allows https://market.pumpkinmc.org', html.includes('https://market.pumpkinmc.org'));
    ok('index.html renders Pumpkin marketplace source tab', html.includes('data-source="pumpkin"'));

    const mktSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'marketplace.js'), 'utf8');
    ok('marketplace.js allowlists pumpkinmc.org for external links', mktSrc.includes("'pumpkinmc.org'"));
    ok('marketplace.js verifies isWasmFile for Pumpkin installs', mktSrc.includes('isWasmFile(dest)'));
  }

  console.log(`\n${pass} passed, 0 failed`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
