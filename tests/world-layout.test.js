const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  detectWorldContainer,
  detectChunkFormatInDir,
  detectWorldDimensions,
  resolveBackupTargets,
} = require('../src/main/world-layout.js');

let pass = 0;
function ck(name, cond) {
  assert(cond, name);
  pass++;
  console.log(`PASS ${name}`);
}

function mkTmp(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), `wl-${tag}-`)); }
function touch(p, data = 'x') { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); }

// 1. Classic Vanilla / Fabric layout (world + DIM-1 + DIM1)
{
  const root = mkTmp('classic');
  try {
    touch(path.join(root, 'world', 'level.dat'));
    touch(path.join(root, 'world', 'region', 'r.0.0.mca'));
    touch(path.join(root, 'world', 'DIM-1', 'region', 'r.0.0.mca'));
    touch(path.join(root, 'world', 'DIM1', 'region', 'r.0.0.mca'));

    const info = detectWorldDimensions(root, 'world');
    ck('classic detects 3 dimensions (overworld, nether, end)', info.dimensions.length === 3);
    ck('classic nether has layout classic-dim', info.dimensions.find(d => d.dimension === 'nether')?.layout === 'classic-dim');
    ck('classic end has layout classic-dim', info.dimensions.find(d => d.dimension === 'end')?.layout === 'classic-dim');
    ck('classic chunk format is anvil', info.dimensions[0].chunkFormat === 'anvil');

    const sel = resolveBackupTargets(root, 'world', ['nether']);
    ck('selective backup for classic nether targets world/DIM-1', sel.targets.includes('world/DIM-1'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

// 2. Paper / Spigot split layout + bukkit.yml world-container
{
  const root = mkTmp('paper');
  try {
    touch(path.join(root, 'bukkit.yml'), 'settings:\n  world-container: worlds\n');
    touch(path.join(root, 'worlds', 'survival', 'level.dat'));
    touch(path.join(root, 'worlds', 'survival', 'region', 'r.0.0.mca'));
    touch(path.join(root, 'worlds', 'survival_nether', 'DIM-1', 'region', 'r.0.0.mca'));
    touch(path.join(root, 'worlds', 'survival_the_end', 'DIM1', 'region', 'r.0.0.mca'));

    ck('detectWorldContainer parses bukkit.yml world-container', detectWorldContainer(root) === 'worlds');
    const info = detectWorldDimensions(root, 'survival');
    ck('paper split detects overworld + nether + end inside worlds/', info.dimensions.length === 3);
    ck('paper split nether layout is split', info.dimensions.find(d => d.dimension === 'nether')?.layout === 'split');
    ck('paper split full backup includes all 3 top-level dirs', (() => {
      const full = resolveBackupTargets(root, 'survival');
      return full.targets.includes('worlds/survival')
        && full.targets.includes('worlds/survival_nether')
        && full.targets.includes('worlds/survival_the_end');
    })());
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

// 3. Modern MC 26.2+ / 26.4 + Pumpkin .pump + custom modded dimension
{
  const root = mkTmp('modern26');
  try {
    touch(path.join(root, 'world', 'level.dat'));
    touch(path.join(root, 'world', 'dimensions', 'minecraft', 'overworld', 'region', 'r.0.0.pump'));
    touch(path.join(root, 'world', 'dimensions', 'minecraft', 'the_nether', 'region', 'r.0.0.pump'));
    touch(path.join(root, 'world', 'dimensions', 'minecraft', 'the_end', 'region', 'r.0.0.pump'));
    touch(path.join(root, 'world', 'dimensions', 'twilightforest', 'twilight_forest', 'region', 'r.0.0.mca'));

    const info = detectWorldDimensions(root, 'world');
    ck('modern 26.2+ detects 4 dimensions (3 vanilla + 1 modded)', info.dimensions.length === 4);
    ck('modern overworld detects pump chunk format', info.dimensions.find(d => d.dimension === 'overworld')?.chunkFormat === 'pump');
    ck('modern detects custom modded twilightforest dimension', info.dimensions.some(d => d.id === 'twilightforest:twilight_forest'));
    ck('detectChunkFormatInDir identifies .pump directly', detectChunkFormatInDir(path.join(root, 'world', 'dimensions', 'minecraft', 'overworld', 'region')) === 'pump');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

console.log(`\n${pass} passed, 0 failed`);
