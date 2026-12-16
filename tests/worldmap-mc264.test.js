const assert = require('assert');
const worldmap = require('../src/main/worldmap.js');
const textures = require('../src/main/textures.js');

function packBits(values, bits) {
  const perLong = Math.floor(64 / bits);
  const mask = (1n << BigInt(bits)) - 1n;
  const longs = [];
  for (let i = 0; i < values.length; i += perLong) {
    let cur = 0n;
    for (let j = 0; j < perLong && i + j < values.length; j++) {
      cur |= (BigInt(values[i + j]) & mask) << BigInt(j * bits);
    }
    longs.push(cur);
  }
  return longs;
}

// 1. MC 26.4 per-block 4096-entry sections[].biomes (16x16x16)
{
  const vals = new Array(4096).fill(0);
  // Paint right half (x >= 8) with biome index 1 (desert), left half (x < 8) with 0 (plains)
  for (let y = 0; y < 16; y++) {
    for (let z = 0; z < 16; z++) {
      for (let x = 8; x < 16; x++) {
        vals[y * 256 + z * 16 + x] = 1;
      }
    }
  }
  const data = packBits(vals, 1);
  assert.strictEqual(data.length, 64, '4096 1-bit entries pack into 64 longs');
  const sec = {
    Y: 4,
    biomes: {
      palette: ['minecraft:plains', 'minecraft:desert'],
      data,
    },
  };
  const grid = worldmap.biomeGridFromSection(sec);
  assert.strictEqual(grid.length, 16);
  // Left columns (ox 0, 1) -> plains; right columns (ox 2, 3) -> desert
  for (let oz = 0; oz < 4; oz++) {
    assert.strictEqual(grid[oz * 4 + 0], 'minecraft:plains');
    assert.strictEqual(grid[oz * 4 + 1], 'minecraft:plains');
    assert.strictEqual(grid[oz * 4 + 2], 'minecraft:desert');
    assert.strictEqual(grid[oz * 4 + 3], 'minecraft:desert');
  }
}

// 2. MC 26.4 lowercase `status` field + 4096-entry biome section via biomeFromChunk
{
  const vals = new Array(4096).fill(1);
  vals[0] = 0; // tiny plains corner, mostly cherry_grove
  const chunk264 = {
    DataVersion: 5136,
    status: 'minecraft:full',
    yPos: -4,
    sections: [
      {
        Y: 4,
        biomes: {
          palette: ['minecraft:plains', 'minecraft:cherry_grove'],
          data: packBits(vals, 1),
        },
        block_states: { palette: ['minecraft:grass_block'] },
      },
    ],
  };
  const res = worldmap.biomeFromChunk(chunk264);
  assert.strictEqual(res.biome, 'minecraft:cherry_grove', '26.4 lowercase status + 4096 biomes parsed');
  assert.strictEqual(res.biomeGrid.length, 16);
  assert.strictEqual(res.biomeGrid[0], 'minecraft:cherry_grove');
}

// 3. Modded worldgen deeper than Y = -64 (e.g. minY = -128, yPos = -8)
{
  const motion = new Array(256).fill(-120);
  const ocean = new Array(256).fill(-120);
  const deepChunk = {
    DataVersion: 5023,
    Status: 'minecraft:full',
    yPos: -8,
    sections: [
      {
        Y: -8,
        block_states: { palette: [{ id: 'minecraft:deepslate' }] },
        biomes: { palette: ['terralith:deep_caves'] },
      },
    ],
  };
  const surf = worldmap.surfaceBlocksFromChunk(deepChunk, motion, ocean, 4);
  assert.ok(Array.isArray(surf) && surf.length === 16);
  assert.strictEqual(surf[0], 'minecraft:deepslate', 'surfaceBlocksFromChunk scans below Y=-64 for modded minY');
}

// 4. Textures mirror supports 26.2, 26.3, 26.4 directly
{
  assert.strictEqual(textures.mirrorVersion('26.4'), '26.4');
  assert.strictEqual(textures.mirrorVersion('26.3'), '26.3');
  assert.strictEqual(textures.mirrorVersion('26.2'), '26.2');
  assert.strictEqual(textures.mirrorVersion('26.1'), '26.1');
}

console.log('worldmap-mc264: all assertions passed');
