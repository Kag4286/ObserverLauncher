#!/usr/bin/env node
// scripts/check-adapters-live.js — Nightly live API contract check for upstream server & mod registries.
// Run manually (`node scripts/check-adapters-live.js`) or on GitHub Actions nightly schedule.
// Tier 1 failures exit 1; Tier 2 (best-effort) failures warn without breaking Tier 1 signal.
const { json } = require('../src/main/http.js');
const vanilla = require('../src/main/adapters/vanilla.js');
const papermc = require('../src/main/adapters/papermc.js');
const purpur = require('../src/main/adapters/purpur.js');
const fabric = require('../src/main/adapters/fabric.js');
const mojang = require('../src/main/adapters/mojang.js');
const leaf = require('../src/main/adapters/leaf.js');
const pumpkin = require('../src/main/adapters/pumpkin.js');

const CHECK_TIMEOUT_MS = 15000;

function withTimeout(promise, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timed out after ${CHECK_TIMEOUT_MS}ms (${label})`)), CHECK_TIMEOUT_MS);
    promise.then(
      v => { clearTimeout(t); resolve(v); },
      e => { clearTimeout(t); reject(e); }
    );
  });
}

async function runCheck(tier, name, fn) {
  const t0 = Date.now();
  try {
    const detail = await withTimeout(Promise.resolve().then(fn), name);
    console.log(`PASS [Tier ${tier}] ${name} (${Date.now() - t0}ms)${detail ? ' - ' + detail : ''}`);
    return { ok: true, tier, name };
  } catch (err) {
    const msg = err?.message || String(err);
    const tag = tier === 1 ? 'FAIL' : 'WARN';
    console.error(`${tag} [Tier ${tier}] ${name} (${Date.now() - t0}ms) - ${msg}`);
    return { ok: false, tier, name, error: msg };
  }
}

async function main() {
  const checks = [
    [1, 'Vanilla (Mojang Piston Meta)', async () => {
      const r = await vanilla.resolve('latest');
      if (!r || !/^https:\/\//i.test(r.url || '') || !r.version) throw new Error('missing url/version');
      return `${r.version}`;
    }],
    [1, 'PaperMC Fill API (paper)', async () => {
      const stable = await papermc.resolveStableVersion('paper');
      const ver = (stable && stable.version) || '1.21.4';
      const r = await papermc.downloadFillProject('paper', ver);
      if (!r || !/^https:\/\//i.test(r.url || '')) throw new Error('missing download url');
      return `${ver}`;
    }],
    [1, 'Purpur API', async () => {
      const r = await purpur.resolve('latest');
      if (!r || !/^https:\/\//i.test(r.url || '') || !r.version) throw new Error('missing url/version');
      return `${r.version}`;
    }],
    [1, 'Fabric Meta API (1.21.4)', async () => {
      const r = await fabric.resolve('1.21.4');
      if (!r || !/^https:\/\//i.test(r.url || '')) throw new Error('missing download url');
      return `${r.name || '1.21.4'}`;
    }],
    [1, 'Mojang Java Version Lookup (1.21.4)', async () => {
      const major = await mojang.javaVersionFor('1.21.4');
      if (!Number.isInteger(major) || major < 21) throw new Error(`unexpected major: ${major}`);
      return `Java ${major}`;
    }],
    [1, 'Modrinth Search API v2', async () => {
      const r = await json('https://api.modrinth.com/v2/search?query=lithium&limit=1');
      const hit = r && Array.isArray(r.hits) && r.hits[0];
      if (!hit || !hit.project_id) throw new Error('missing search hit');
      return `${hit.slug || hit.project_id}`;
    }],
    [2, 'Leaf API (Best-effort)', async () => {
      const r = await leaf.resolve('latest');
      if (!r || !/^https:\/\//i.test(r.url || '')) throw new Error('missing download url');
      return `${r.version || 'latest'}`;
    }],
    [2, 'PumpkinMC GitHub Releases (Best-effort)', async () => {
      const r = await pumpkin.resolve('latest');
      if (!r || !/^https:\/\//i.test(r.url || '')) throw new Error('missing release url');
      return `${r.version || 'latest'}`;
    }],
  ];

  const results = [];
  for (const [tier, name, fn] of checks) {
    results.push(await runCheck(tier, name, fn));
  }

  const tier1Failed = results.filter(r => r.tier === 1 && !r.ok);
  const tier2Warned = results.filter(r => r.tier === 2 && !r.ok);
  console.log(`\nSummary: ${results.length - tier1Failed.length - tier2Warned.length}/${results.length} passed, ${tier1Failed.length} Tier-1 failed, ${tier2Warned.length} Tier-2 warned.`);
  if (tier1Failed.length > 0) process.exit(1);
}

main().catch(err => {
  console.error('Fatal contract check error:', err);
  process.exit(1);
});
