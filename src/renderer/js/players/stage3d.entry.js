// stage3d.entry.js — ObserverLauncher Player Inspector 3.0 (v12.0.4)
// Powered by skinview3d@3.4.2 + Three.js (bundled via esbuild into dist/player-stage3d.bundle.js).
// Features:
// - Zero Z-fighting: FrontSide armor shells, strict renderOrder + per-limb polygonOffset hierarchy,
//   and Minecraft-style LessEqualDepth shared-geometry enchantment glint
// - Full Armor Trim support: composites vanilla trim pattern overlays remapped through all 11
//   vanilla material palettes (+ _darker same-material variants) directly onto the armor texture
// - Skin-matched linear colorSpace (no sRGB gamma crush on Netherite) + leather dye tinting
// - True 1-pixel-thick 3D extruded voxel held items & pixel-art vanilla 3D Shield

import * as skinview3d from 'skinview3d';
import * as THREE from 'three';

const ANIMATION_MAP = {
  idle: () => new skinview3d.IdleAnimation(),
  walk: () => new skinview3d.WalkingAnimation(),
  run: () => new skinview3d.RunningAnimation(),
  fly: () => new skinview3d.FlyingAnimation(),
  crouch: () => new skinview3d.CrouchAnimation(),
  wave: () => new skinview3d.WaveAnimation(),
  hit: () => new skinview3d.HitAnimation(),
  swim: () => new skinview3d.SwimAnimation(),
};

const DIM_LIGHTING = {
  overworld: { global: 0xffffff, globalInt: 3.0, cam: 0xffffff, camInt: 0.7 },
  nether:    { global: 0xffd6c2, globalInt: 3.0, cam: 0xffa07a, camInt: 0.75 },
  end:       { global: 0xede0ff, globalInt: 3.0, cam: 0xc4b5fd, camInt: 0.75 },
};

const HANDHELD_RE = /_(sword|pickaxe|axe|shovel|hoe|spear|dagger|scythe|hammer|halberd|glaive|katana|rapier|cleaver)$|^(mace|stick|blaze_rod|breeze_rod|brush|debug_stick|spyglass)$/;
const ROD_RE = /(^|_)(fishing_rod|carrot_on_a_stick|warped_fungus_on_a_stick)$/;
const BOW_RE = /(^|:)bow$|_bow$/;
const CROSSBOW_RE = /(^|:)crossbow$|_crossbow$/;
const TRIDENT_RE = /(^|:)trident$|_trident$/;
const HELD_BLOCK_RE = /(?:_block|_ore|_log|_wood|_stem|_hyphae|_planks|_bricks|_leaves|_wool|_terracotta|_concrete(?:_powder)?|_pillar|_crate|_casing|_cobblestone|_stone|_glass|_ice|_sandstone|_deepslate|_blackstone|_prismarine|_copper|_quartz|_nether_bricks|_purpur|_basalt|_tuff|_sculk)$|^(?:stone|cobblestone|mossy_cobblestone|smooth_stone|deepslate|cobbled_deepslate|polished_deepslate|blackstone|polished_blackstone|granite|diorite|andesite|dirt|coarse_dirt|rooted_dirt|podzol|mycelium|mud|packed_mud|sand|red_sand|gravel|clay|bedrock|obsidian|crying_obsidian|tnt|crafting_table|furnace|smoker|blast_furnace|dispenser|dropper|observer|sponge|wet_sponge|glowstone|sea_lantern|shroomlight|netherrack|soul_sand|soul_soil|end_stone|ice|packed_ice|blue_ice|bookshelf|chiseled_bookshelf|beehive|bee_nest|calcite|tuff|lodestone|target|respawn_anchor|grass_block|hay_block|melon|pumpkin|carved_pumpkin|jack_o_lantern|loom|smithing_table|cartography_table|fletching_table|stonecutter|jukebox|note_block|composter|barrel|ancient_debris|glass|chest|ender_chest|trapped_chest|shulker_box|magma_block)$/;
const INNATE_GLINT_RE = /(^|:)(enchanted_golden_apple|nether_star|end_crystal|experience_bottle|written_book|enchanted_book)$/;

// Vanilla 8-step armor trim color palettes (lightest -> darkest, matching trim_palette.png).
const TRIM_PALETTES = {
  quartz:           [0xfefcf9, 0xeee6dc, 0xd8cec0, 0xbab0a3, 0x998f82, 0x776d61, 0x574f45, 0x3b342d],
  iron:             [0xf6f6f6, 0xdcdcdc, 0xbcbcbc, 0x9b9b9b, 0x7a7a7a, 0x5d5d5d, 0x434343, 0x2c2c2c],
  iron_darker:      [0xd2d2d2, 0xb0b0b0, 0x8d8d8d, 0x6e6e6e, 0x545454, 0x3e3e3e, 0x2a2a2a, 0x1b1b1b],
  netherite:        [0x7a6b6e, 0x625558, 0x4d4346, 0x3d3538, 0x30292c, 0x241f21, 0x1a1618, 0x110e10],
  netherite_darker: [0x594d50, 0x473d40, 0x372f32, 0x2a2326, 0x1f1a1c, 0x161214, 0x0f0c0e, 0x090708],
  redstone:         [0xff5b3e, 0xe82e1b, 0xc3170b, 0x9c0e06, 0x7a0803, 0x5a0401, 0x3d0200, 0x260100],
  copper:           [0xf09c72, 0xd97a50, 0xb8623d, 0x964d2f, 0x783c24, 0x5d2e1b, 0x432013, 0x2c140b],
  gold:             [0xfff58a, 0xffe042, 0xf2be22, 0xd49613, 0xb0730b, 0x875206, 0x613803, 0x3f2301],
  gold_darker:      [0xe0c850, 0xc49f25, 0xa37c12, 0x835d09, 0x654505, 0x4b3103, 0x342101, 0x211400],
  emerald:          [0x6bf09c, 0x34d972, 0x18b554, 0x0f8f40, 0x096e30, 0x065223, 0x033817, 0x01240e],
  diamond:          [0xa1fbf2, 0x69e6df, 0x3cc8c7, 0x24a3a9, 0x177f88, 0x0f6069, 0x0a444d, 0x062c33],
  diamond_darker:   [0x67cfc8, 0x43adb0, 0x298b93, 0x1a6b75, 0x11515b, 0x0b3c45, 0x072930, 0x041a1f],
  lapis:            [0x6c90f2, 0x446cd9, 0x294eb8, 0x1c3a94, 0x142b73, 0x0d1f54, 0x08153b, 0x040c24],
  amethyst:         [0xe0a6ff, 0xc378f0, 0xa254d6, 0x833cb5, 0x672b94, 0x4d1e73, 0x361452, 0x220b36],
  resin:            [0xffb554, 0xf58e27, 0xd96e14, 0xb5530b, 0x913f07, 0x6e2d04, 0x4f1f02, 0x331301],
};

function stripNs(id) {
  const s = String(id || '').toLowerCase().trim();
  return s.includes(':') ? s.split(':', 2)[1] : s;
}

function armorTextureUrl(mat, isLegs) {
  if (!mat) return null;
  if (typeof mat === 'object' && mat.isMod && mat.ns && mat.mat) {
    const kind = isLegs ? 'armormodlegs' : 'armormod';
    return `tex://auto/${kind}/${encodeURIComponent(`${mat.ns}_${mat.mat}`)}.png`;
  }
  const clean = String(mat).toLowerCase();
  const kind = isLegs ? 'armorlegs' : 'armor';
  return `tex://auto/${kind}/${encodeURIComponent(clean)}.png`;
}

function trimTextureUrl(pattern, isLegs) {
  const clean = stripNs(pattern);
  if (!clean) return null;
  const kind = isLegs ? 'trimlegs' : 'trim';
  return `tex://auto/${kind}/${encodeURIComponent(clean)}.png`;
}

function itemTextureUrl(item, isBlock = false) {
  if (!item || !item.id) return null;
  const raw = String(item.id).toLowerCase();
  const [ns, name] = raw.includes(':') ? raw.split(':', 2) : ['minecraft', raw];
  // Use raw 16x16 vanilla sprites/block textures for 3D hand meshes (never 256x256 isometric inventory renders)
  if (ns === 'minecraft') return `tex://auto/${isBlock ? 'rawblock' : 'rawitem'}/${encodeURIComponent(name)}.png`;
  return `tex://auto/itemmod/${encodeURIComponent(ns)}~${encodeURIComponent(name)}.png`;
}

function getArmorMatFromItem(item) {
  if (typeof window !== 'undefined' && typeof window.getArmorMaterial === 'function') {
    return window.getArmorMaterial(item);
  }
  if (!item) return null;
  const id = String(typeof item === 'object' ? item.id : item).toLowerCase();
  if (/netherite/.test(id)) return 'netherite';
  if (/diamond/.test(id)) return 'diamond';
  if (/iron/.test(id)) return 'iron';
  if (/golden/.test(id)) return 'gold';
  if (/chainmail/.test(id)) return 'chainmail';
  if (/leather/.test(id)) return 'leather';
  if (/turtle/.test(id)) return 'turtle';
  return null;
}

function isItemEnchanted(item) {
  if (!item || typeof item !== 'object') return false;
  if (Array.isArray(item.enchantments) && item.enchantments.length > 0) return true;
  if (Array.isArray(item.storedEnchantments) && item.storedEnchantments.length > 0) return true;
  if (Array.isArray(item.tag?.Enchantments) && item.tag.Enchantments.length > 0) return true;
  const compEnch = item.components?.['minecraft:enchantments'];
  if (compEnch && typeof compEnch === 'object') {
    const levels = compEnch.levels || compEnch;
    if (Object.keys(levels).length > 0) return true;
  }
  if (item.components?.['minecraft:enchantment_glint_override'] === true) return true;
  return INNATE_GLINT_RE.test(String(item.id || '').toLowerCase());
}

function getLeatherDyeColor(item) {
  const raw = item?.dyedColor ?? item?.dyeColor ?? item?.color ?? item?.tag?.display?.color ?? item?.components?.['minecraft:dyed_color']?.rgb ?? item?.components?.['minecraft:dyed_color'];
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw & 0xffffff;
  return 0xa06540;
}

function getTrimPalette(trimMat, armorMat) {
  const tm = stripNs(trimMat);
  const am = typeof armorMat === 'string' ? armorMat.toLowerCase() : '';
  if (tm && am && tm === am && TRIM_PALETTES[`${tm}_darker`]) {
    return TRIM_PALETTES[`${tm}_darker`];
  }
  return TRIM_PALETTES[tm] || TRIM_PALETTES.iron;
}

function makeNearestTex(tex) {
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas2d(w, h) {
  if (typeof document === 'undefined' || !w || !h) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  return g ? { c, g } : null;
}

function makeCutoutMat(map, alphaTest = 0.5, extra = {}) {
  return new THREE.MeshStandardMaterial({
    map, transparent: false, alphaTest, side: THREE.DoubleSide, depthWrite: true, roughness: 1.0, metalness: 0.0, ...extra,
  });
}

function makeGlintOverlayMat(glintTex, alphaMaskTex, opacity = 0.42) {
  return new THREE.MeshBasicMaterial({
    map: glintTex,
    alphaMap: alphaMaskTex || null,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
}

// Composite base armor (+ optional leather dye) and optional Armor Trim overlay onto a single
// crisp canvas texture — zero extra geometry and zero Z-fighting.
function buildCompositedArmorTexture(baseImg, trimImg, trimMaterial, armorMat, leatherTint) {
  if (!baseImg) return null;
  const w = baseImg.naturalWidth || baseImg.width || 64;
  const h = baseImg.naturalHeight || baseImg.height || 32;
  const ctx = makeCanvas2d(w, h);
  if (!ctx) return null;
  const { c, g } = ctx;

  g.drawImage(baseImg, 0, 0, w, h);
  const baseData = g.getImageData(0, 0, w, h);
  const bd = baseData.data;

  // Apply leather dye tint directly to base pixels before overlaying the trim
  if (leatherTint !== null && leatherTint !== undefined) {
    const tr = ((leatherTint >> 16) & 255) / 255;
    const tg = ((leatherTint >> 8) & 255) / 255;
    const tb = (leatherTint & 255) / 255;
    for (let i = 0; i < bd.length; i += 4) {
      if (bd[i + 3] > 0) {
        bd[i] = Math.round(bd[i] * tr);
        bd[i + 1] = Math.round(bd[i + 1] * tg);
        bd[i + 2] = Math.round(bd[i + 2] * tb);
      }
    }
  }

  // Remap grayscale armor trim overlay pixels through the 8-step material color palette
  if (trimImg) {
    const tc = document.createElement('canvas');
    tc.width = w;
    tc.height = h;
    const tg2 = tc.getContext('2d');
    if (tg2) {
      tg2.imageSmoothingEnabled = false;
      tg2.drawImage(trimImg, 0, 0, w, h);
      const td = tg2.getImageData(0, 0, w, h).data;
      const palette = getTrimPalette(trimMaterial, armorMat);
      for (let i = 0; i < td.length; i += 4) {
        if (td[i + 3] < 20) continue;
        // Luminance 0..255 -> palette index 0 (lightest) .. 7 (darkest)
        const lum = (td[i] + td[i + 1] + td[i + 2]) / 3;
        const idx = Math.max(0, Math.min(7, Math.round((1 - lum / 255) * 7)));
        const rgb = palette[idx];
        bd[i] = (rgb >> 16) & 255;
        bd[i + 1] = (rgb >> 8) & 255;
        bd[i + 2] = rgb & 255;
        bd[i + 3] = td[i + 3];
      }
    }
  }

  g.putImageData(baseData, 0, 0);
  return { tex: makeNearestTex(new THREE.CanvasTexture(c)), img: c, w, h };
}

// Pixel-exact Minecraft UV mapper matching skinview3d's BoxGeometry face order:
//   [+x (char's left), -x (char's right), +y (top), -y (bottom), +z (front), -z (back)]
function makeArmorGeometry(bw, bh, bd, u, v, uw, uh, ud, texW, texH, mirrorX = false) {
  const geo = new THREE.BoxGeometry(bw, bh, bd);
  const rect = (x1, y1, x2, y2) => [
    [x1 / texW, 1 - y2 / texH],
    [x2 / texW, 1 - y2 / texH],
    [x2 / texW, 1 - y1 / texH],
    [x1 / texW, 1 - y1 / texH],
  ];
  const top       = rect(u + ud,           v,      u + uw + ud,          v + ud);
  const bottom    = rect(u + uw + ud,      v,      u + uw * 2 + ud,      v + ud);
  const charRight = rect(u,                v + ud, u + ud,               v + ud + uh); // -X face
  const front     = rect(u + ud,           v + ud, u + uw + ud,          v + ud + uh); // +Z face
  const charLeft  = rect(u + uw + ud,      v + ud, u + uw + ud * 2,      v + ud + uh); // +X face
  const back      = rect(u + uw + ud * 2,  v + ud, u + uw * 2 + ud * 2,  v + ud + uh); // -Z face

  const flipH = (f) => [f[1], f[0], f[3], f[2]];
  const fPosX   = mirrorX ? flipH(charRight) : charLeft;
  const fNegX   = mirrorX ? flipH(charLeft)  : charRight;
  const fTop    = mirrorX ? flipH(top)       : top;
  const fBottom = mirrorX ? flipH(bottom)    : bottom;
  const fFront  = mirrorX ? flipH(front)     : front;
  const fBack   = mirrorX ? flipH(back)      : back;

  const faces = [
    [fPosX[3],   fPosX[2],   fPosX[0],   fPosX[1]],
    [fNegX[3],   fNegX[2],   fNegX[0],   fNegX[1]],
    [fTop[3],    fTop[2],    fTop[0],    fTop[1]],
    [fBottom[0], fBottom[1], fBottom[3], fBottom[2]],
    [fFront[3],  fFront[2],  fFront[0],  fFront[1]],
    [fBack[3],   fBack[2],   fBack[0],   fBack[1]],
  ];

  const uvData = [];
  for (const face of faces) {
    for (const pt of face) uvData.push(pt[0], pt[1]);
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvData, 2));
  return geo;
}

// Load a pixel-crisp texture matching skinview3d's NoColorSpace pipeline and reject 1x1 misses.
function loadPixelTexture(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w <= 1 || h <= 1) return resolve(null);
      resolve({ tex: makeNearestTex(new THREE.Texture(img)), img, w, h });
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// Convert an image's alpha channel into a crisp grayscale alphaMap texture so enchantment glint
// only renders on opaque pixels (zero purple glow on transparent regions).
function makeAlphaMaskTexture(img) {
  if (!img) return null;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const ctx = makeCanvas2d(w, h);
  if (!ctx) return null;
  const { c, g } = ctx;
  g.drawImage(img, 0, 0, w, h);
  const id = g.getImageData(0, 0, w, h);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i + 3] > 20 ? 255 : 0;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return makeNearestTex(new THREE.CanvasTexture(c));
}

// Seamless diagonal Minecraft-style purple enchantment shimmer texture.
function createEnchantGlintTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#140624';
  g.fillRect(0, 0, 64, 64);

  const grad = g.createLinearGradient(0, 0, 64, 64);
  grad.addColorStop(0.0, 'rgba(139, 92, 246, 0.08)');
  grad.addColorStop(0.22, 'rgba(192, 132, 252, 0.72)');
  grad.addColorStop(0.35, 'rgba(233, 213, 255, 0.30)');
  grad.addColorStop(0.55, 'rgba(124, 58, 237, 0.10)');
  grad.addColorStop(0.76, 'rgba(196, 132, 252, 0.78)');
  grad.addColorStop(0.90, 'rgba(168, 85, 247, 0.24)');
  grad.addColorStop(1.0, 'rgba(139, 92, 246, 0.08)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

// Build a true 1-pixel-thick 3D voxel-extruded mesh from an item sprite.
function buildExtrudedItemGeometry(img, size) {
  if (typeof document === 'undefined' || !img) return new THREE.PlaneGeometry(size, size);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const frameH = srcH > srcW ? srcW : srcH;
  const res = Math.min(32, Math.max(8, srcW));

  const c = document.createElement('canvas');
  c.width = res;
  c.height = res;
  const g = c.getContext('2d');
  if (!g) return new THREE.PlaneGeometry(size, size);
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, srcW, frameH, 0, 0, res, res);
  const data = g.getImageData(0, 0, res, res).data;

  const isOpaque = (px, py) => {
    if (px < 0 || py < 0 || px >= res || py >= res) return false;
    return data[(py * res + px) * 4 + 3] > 25;
  };

  const step = size / res;
  const half = size / 2;
  const dz = step * 0.5;
  const uvScaleY = frameH / srcH;

  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  let vCount = 0;

  const pushQuad = (p0, p1, p2, p3, n, u0, v0, u1, v1) => {
    pos.push(...p0, ...p1, ...p2, ...p3);
    norm.push(...n, ...n, ...n, ...n);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    idx.push(vCount, vCount + 1, vCount + 2, vCount, vCount + 2, vCount + 3);
    vCount += 4;
  };

  for (let py = 0; py < res; py++) {
    for (let px = 0; px < res; px++) {
      if (!isOpaque(px, py)) continue;
      const x0 = -half + px * step;
      const x1 = x0 + step;
      const y1 = half - py * step;
      const y0 = y1 - step;
      const u0 = px / res;
      const u1 = (px + 1) / res;
      const vTop = 1 - (py / res) * uvScaleY;
      const vBot = 1 - ((py + 1) / res) * uvScaleY;
      const uc = (u0 + u1) * 0.5;
      const vc = (vTop + vBot) * 0.5;

      pushQuad([x0, y0, dz], [x1, y0, dz], [x1, y1, dz], [x0, y1, dz], [0, 0, 1], u0, vBot, u1, vTop);
      pushQuad([x1, y0, -dz], [x0, y0, -dz], [x0, y1, -dz], [x1, y1, -dz], [0, 0, -1], u1, vBot, u0, vTop);
      if (!isOpaque(px - 1, py)) pushQuad([x0, y0, -dz], [x0, y0, dz], [x0, y1, dz], [x0, y1, -dz], [-1, 0, 0], uc, vc, uc, vc);
      if (!isOpaque(px + 1, py)) pushQuad([x1, y0, dz], [x1, y0, -dz], [x1, y1, -dz], [x1, y1, dz], [1, 0, 0], uc, vc, uc, vc);
      if (!isOpaque(px, py - 1)) pushQuad([x0, y1, dz], [x1, y1, dz], [x1, y1, -dz], [x0, y1, -dz], [0, 1, 0], uc, vc, uc, vc);
      if (!isOpaque(px, py + 1)) pushQuad([x0, y0, -dz], [x1, y0, -dz], [x1, y0, dz], [x0, y0, dz], [0, -1, 0], uc, vc, uc, vc);
    }
  }

  if (vCount === 0) return new THREE.PlaneGeometry(size, size);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function buildExtrudedItemMesh(img, material, size) {
  return new THREE.Mesh(buildExtrudedItemGeometry(img, size), material);
}

// Generate pixel-art vanilla Minecraft Shield canvas texture (12x22 oak planks + iron border; back has dark straps).
function createVanillaShieldTexture(isBack = false) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 12;
  c.height = 22;
  const g = c.getContext('2d');
  if (!g) return null;

  const plankCols = isBack
    ? ['#7e5e36', '#72532e', '#86653b', '#6b4d2a']
    : ['#a88250', '#967142', '#b38c58', '#8c683b', '#a47d4b', '#936e40', '#ad8653', '#8f6b3d'];
  const seamColor = isBack ? '#533b1f' : '#6c4f2b';
  for (let x = 1; x < 11; x++) {
    g.fillStyle = plankCols[(x - 1) % plankCols.length];
    g.fillRect(x, 1, 1, 20);
    if (x === 4 || x === 8) {
      g.fillStyle = seamColor;
      g.fillRect(x, 1, 1, 20);
    }
    if (!isBack) {
      for (let y = 2; y < 20; y++) {
        const hash = (x * 37 + y * 17) % 11;
        if (hash === 0) { g.fillStyle = 'rgba(72, 48, 22, 0.35)'; g.fillRect(x, y, 1, 1); }
        else if (hash === 5) { g.fillStyle = 'rgba(210, 175, 118, 0.28)'; g.fillRect(x, y, 1, 1); }
      }
    }
  }

  g.fillStyle = isBack ? '#6f7782' : '#9aa3ad';
  g.fillRect(0, 0, 12, 1); g.fillRect(0, 21, 12, 1);
  g.fillRect(0, 0, 1, 22); g.fillRect(11, 0, 1, 22);

  if (isBack) {
    g.fillStyle = '#5a616b';
    g.fillRect(1, 5, 10, 2);
    g.fillRect(1, 15, 10, 2);
  } else {
    g.fillStyle = '#cfd6de';
    g.fillRect(1, 1, 10, 1); g.fillRect(1, 1, 1, 20);
    g.fillStyle = '#68717a';
    g.fillRect(1, 20, 10, 1); g.fillRect(10, 1, 1, 20);
    g.fillStyle = '#dce2e8';
    for (const [rx, ry] of [[1, 1], [10, 1], [1, 20], [10, 20], [5, 10], [6, 10], [5, 11], [6, 11]]) {
      g.fillRect(rx, ry, 1, 1);
    }
  }
  return makeNearestTex(new THREE.CanvasTexture(c));
}

function buildTridentGroup(enchanted, glintTex) {
  const group = new THREE.Group();
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0x3b8e84, roughness: 0.7, metalness: 0.1 });
  const prongMat = new THREE.MeshStandardMaterial({ color: 0x7fd8cf, roughness: 0.6, metalness: 0.15 });
  const pole = new THREE.Mesh(new THREE.BoxGeometry(1, 20, 1), shaftMat);
  pole.position.set(0, 2, 0);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 1.2), prongMat);
  cross.position.set(0, 12.2, 0);
  const midProng = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.2, 0.9), prongMat);
  midProng.position.set(0, 14.8, 0);
  const leftProng = new THREE.Mesh(new THREE.BoxGeometry(0.85, 3.4, 0.85), prongMat);
  leftProng.position.set(-1.3, 14.3, 0);
  const rightProng = new THREE.Mesh(new THREE.BoxGeometry(0.85, 3.4, 0.85), prongMat);
  rightProng.position.set(1.3, 14.3, 0);
  group.add(pole, cross, midProng, leftProng, rightProng);
  if (enchanted && glintTex) {
    const gm = makeGlintOverlayMat(glintTex, null, 0.38);
    for (const part of [pole, cross, midProng, leftProng, rightProng]) {
      const overlay = new THREE.Mesh(part.geometry, gm);
      overlay.position.copy(part.position);
      overlay.renderOrder = 10;
      group.add(overlay);
    }
  }
  return { group };
}

function buildShieldGroup(enchanted, glintTex, createdTextures) {
  const group = new THREE.Group();
  const faceTex = createVanillaShieldTexture(false);
  const backTex = createVanillaShieldTexture(true);
  if (faceTex) createdTextures.push(faceTex);
  if (backTex) createdTextures.push(backTex);

  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex || null,
    color: faceTex ? 0xffffff : 0x9c7646,
    roughness: 0.92,
    metalness: 0.0,
  });
  const backMat = new THREE.MeshStandardMaterial({
    map: backTex || null,
    color: backTex ? 0xffffff : 0x7a5b34,
    roughness: 0.96,
    metalness: 0.0,
  });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x8d96a0, roughness: 0.85, metalness: 0.0 });
  const handleMat = new THREE.MeshStandardMaterial({ color: 0x6f502d, roughness: 1.0, metalness: 0.0 });

  // Vanilla Shield third-person proportion (12x22x1 scaled ~0.62 -> 7.4 x 13.6 x 0.72)
  // Face indices in Three.js BoxGeometry: [+X, -X, +Y, -Y, +Z (front), -Z (back)]
  const plateGeo = new THREE.BoxGeometry(7.4, 13.6, 0.72);
  const plate = new THREE.Mesh(plateGeo, [rimMat, rimMat, rimMat, rimMat, faceMat, backMat]);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(1.4, 4.4, 1.8), handleMat);
  handle.position.set(0, 0.2, -1.25);
  group.add(plate, handle);

  if (enchanted && glintTex) {
    const glintMesh = new THREE.Mesh(plateGeo, makeGlintOverlayMat(glintTex, null, 0.36));
    glintMesh.renderOrder = 10;
    group.add(glintMesh);
  }
  return { group };
}

// Vanilla-accurate Elytra wing silhouette (transparent corners!) mapped to skinview3d ElytraObject UV:
// setCapeUVs(box, u=22, v=0, w=10, h=20, d=2) -> front (24..34, 2..22), back (36..46, 2..22), sides (22..24 & 34..36).
function makeDefaultElytraDataUri() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 64, 32);

  // Paint one 10x20 curved elytra wing face with transparent cutouts at outer-top and bottom-inner tips
  const drawWingFace = (ox, oy, darker) => {
    const base = darker ? '#6b6f7b' : '#8b909e';
    const mid = darker ? '#5c606c' : '#7b808e';
    const hi = darker ? '#7e8391' : '#a8adbc';
    const edge = darker ? '#3e414b' : '#4d505c';
    for (let y = 0; y < 20; y++) {
      // Curved silhouette matching vanilla entity/equipment/wings/elytra.png
      let xMin = 0;
      let xMax = 10;
      if (y === 0) { xMin = 2; xMax = 9; }
      else if (y === 1) { xMin = 1; xMax = 10; }
      else if (y === 16) { xMin = 0; xMax = 9; }
      else if (y === 17) { xMin = 0; xMax = 8; }
      else if (y === 18) { xMin = 1; xMax = 7; }
      else if (y === 19) { xMin = 2; xMax = 5; }
      for (let x = xMin; x < xMax; x++) {
        const isBorder = (x === xMin || x === xMax - 1 || y === 0 || y === 19 || (y >= 16 && x === xMax - 1));
        if (isBorder) {
          g.fillStyle = edge;
        } else if (x === xMin + 1 || (y >= 2 && y <= 5 && x < xMax - 2)) {
          g.fillStyle = hi;
        } else if ((x + y) % 4 === 0 || y > 12) {
          g.fillStyle = mid;
        } else {
          g.fillStyle = base;
        }
        g.fillRect(ox + x, oy + y, 1, 1);
      }
    }
  };

  drawWingFace(24, 2, false); // Front wing face
  drawWingFace(36, 2, true);  // Back wing face
  // Thin wing edges (left/right sides of the 2px-thick wing, keeping curved top/bottom clear)
  g.fillStyle = '#4a4d58';
  g.fillRect(22, 4, 2, 14);
  g.fillRect(34, 4, 2, 13);
  g.fillRect(26, 0, 6, 2);
  return c.toDataURL('image/png');
}

export function createStage3D(canvas, skinUrl, isSlim, equipment = {}, opts = {}) {
  if (!canvas) return null;
  if (canvas._playerRenderer && typeof canvas._playerRenderer.destroy === 'function') {
    try { canvas._playerRenderer.destroy(); } catch {}
  }

  const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: 260, height: 390 };
  const width = Math.max(180, Math.round(rect.width || canvas.clientWidth || 260));
  const height = Math.max(300, Math.round(rect.height || canvas.clientHeight || 390));

  const viewer = new skinview3d.SkinViewer({
    canvas,
    width,
    height,
    skin: skinUrl || undefined,
    model: isSlim ? 'slim' : 'default',
    enableControls: true,
    zoom: 0.98,
  });

  viewer.fov = 42;
  viewer.autoRotate = false;
  viewer.animation = ANIMATION_MAP.idle();
  if (viewer.controls) {
    viewer.controls.enableZoom = true;
    viewer.controls.enablePan = false;
    viewer.controls.enableDamping = true;
    viewer.controls.dampingFactor = 0.08;
  }

  let showArmor = true;
  let outerVisible = true;
  let currentDim = opts.dimension || 'overworld';
  let currentEquip = equipment || {};
  let currentAnim = 'idle';
  let capeMode = 'none';
  let disposed = false;
  let equipGen = 0;

  const slotMeshes = {
    Helmet: [],
    Chestplate: [],
    Leggings: [],
    Boots: [],
    Mainhand: [],
    Offhand: [],
  };
  const createdTextures = [];
  const createdGeos = [];
  const createdMats = [];

  let glintTex = null;
  let glintRafId = 0;

  function stopGlintLoop() {
    if (glintRafId) {
      cancelAnimationFrame(glintRafId);
      glintRafId = 0;
    }
  }

  function startGlintLoop() {
    if (glintRafId || !glintTex || disposed || typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      if (disposed || !glintTex) { glintRafId = 0; return; }
      glintTex.offset.x = (glintTex.offset.x + 0.0045) % 1;
      glintTex.offset.y = (glintTex.offset.y + 0.0032) % 1;
      glintRafId = requestAnimationFrame(tick);
    };
    glintRafId = requestAnimationFrame(tick);
  }

  function applyDimensionLighting(dimKey) {
    currentDim = String(dimKey || 'overworld').toLowerCase();
    const cfg = DIM_LIGHTING[currentDim] || DIM_LIGHTING.overworld;
    if (viewer.globalLight) {
      viewer.globalLight.color.setHex(cfg.global);
      viewer.globalLight.intensity = cfg.globalInt;
    }
    if (viewer.cameraLight) {
      viewer.cameraLight.color.setHex(cfg.cam);
      viewer.cameraLight.intensity = cfg.camInt;
    }
  }
  applyDimensionLighting(currentDim);

  function clearAttachments() {
    stopGlintLoop();
    for (const key of Object.keys(slotMeshes)) {
      for (const obj of slotMeshes[key]) {
        if (obj.parent) obj.parent.remove(obj);
      }
      slotMeshes[key] = [];
    }
    const uniqueGeos = new Set(createdGeos);
    const uniqueMats = new Set(createdMats);
    const uniqueTexs = new Set(createdTextures);
    createdGeos.length = 0;
    createdMats.length = 0;
    createdTextures.length = 0;
    for (const g of uniqueGeos) { try { g.dispose(); } catch {} }
    for (const m of uniqueMats) { try { m.dispose(); } catch {} }
    for (const t of uniqueTexs) { try { t.dispose(); } catch {} }
    glintTex = null;
  }

  function attach(parent, obj, slotKey) {
    if (!parent || !obj) return;
    parent.add(obj);
    obj.traverse?.((node) => {
      if (node.geometry) createdGeos.push(node.geometry);
      if (Array.isArray(node.material)) {
        for (const m of node.material) createdMats.push(m);
      } else if (node.material) {
        createdMats.push(node.material);
      }
    });
    if (slotMeshes[slotKey]) slotMeshes[slotKey].push(obj);
  }

  function ensureGlintTex() {
    if (!glintTex) {
      glintTex = createEnchantGlintTexture();
      if (glintTex) createdTextures.push(glintTex);
    }
    if (glintTex) startGlintLoop();
    return glintTex;
  }

  function makeGlintMaterial(alphaMaskTex) {
    const gt = ensureGlintTex();
    return gt ? makeGlintOverlayMat(gt, alphaMaskTex, 0.42) : null;
  }

  async function rebuildEquipment(equip) {
    const myGen = ++equipGen;
    const isStale = () => disposed || myGen !== equipGen;
    currentEquip = equip || {};
    clearAttachments();
    if (isStale() || !viewer.playerObject || !viewer.playerObject.skin) return;
    const skin = viewer.playerObject.skin;
    const armW = isSlim ? 4.05 : 4.95;
    const armOffsetX = isSlim ? 0.5 : 1.0;

    async function loadArmorMat(item, isLegs, slotKey, baseOffsetFactor, renderOrder) {
      const matId = getArmorMatFromItem(item);
      if (!matId) {
        if (typeof opts.onArmorStatus === 'function') opts.onArmorStatus(slotKey, 'unsupported');
        return null;
      }
      const res = await loadPixelTexture(armorTextureUrl(matId, isLegs));
      if (!res || isStale()) {
        if (!isStale() && typeof opts.onArmorStatus === 'function') opts.onArmorStatus(slotKey, 'missing');
        return null;
      }
      if (typeof opts.onArmorStatus === 'function') opts.onArmorStatus(slotKey, 'ok');

      const isLeather = matId === 'leather' || (typeof matId === 'object' && matId.mat === 'leather');
      const leatherTint = isLeather ? getLeatherDyeColor(item) : null;

      // Optional Armor Trim (1.20+ NBT & 1.20.5+ Data Components)
      let trimImg = null;
      if (item?.trim?.pattern) {
        const trimRes = await loadPixelTexture(trimTextureUrl(item.trim.pattern, isLegs));
        if (isStale()) return null;
        if (trimRes) {
          trimImg = trimRes.img;
          try { trimRes.tex.dispose(); } catch {}
        }
      }

      let finalTex = res.tex;
      let finalImg = res.img;
      let finalH = res.h || 32;
      if (trimImg || leatherTint !== null) {
        const comp = buildCompositedArmorTexture(res.img, trimImg, item?.trim?.material, matId, leatherTint);
        if (comp) {
          try { res.tex.dispose(); } catch {}
          finalTex = comp.tex;
          finalImg = comp.img;
          finalH = comp.h || 32;
        }
      }
      createdTextures.push(finalTex);

      let glintMat = null;
      if (isItemEnchanted(item)) {
        const mask = makeAlphaMaskTexture(finalImg);
        if (mask) createdTextures.push(mask);
        glintMat = makeGlintMaterial(mask);
      }

      // Vanilla RenderType.armorCutoutNoCull: opaque cutout pass + DoubleSide + depthWrite = ZERO holes & ZERO z-sorting bleed!
      const makePieceMat = (offsetDelta = 0) => makeCutoutMat(finalTex, 0.5, {
        polygonOffset: true,
        polygonOffsetFactor: baseOffsetFactor - offsetDelta,
        polygonOffsetUnits: baseOffsetFactor - offsetDelta,
      });

      const normH = (res.w && finalH === res.w) ? 64 : 32;
      return { h: normH, glintMat, makePieceMat, renderOrder };
    }

    function attachArmorBox(parent, bw, bh, bd, u, v, uw, uh, ud, loaded, pos, slotKey, mirrorX = false, offsetDelta = 0) {
      const geo = makeArmorGeometry(bw, bh, bd, u, v, uw, uh, ud, 64, loaded.h, mirrorX);
      const mesh = new THREE.Mesh(geo, loaded.makePieceMat(offsetDelta));
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.renderOrder = loaded.renderOrder;
      mesh.visible = showArmor;
      attach(parent, mesh, slotKey);
      if (loaded.glintMat) {
        const gm = new THREE.Mesh(geo, loaded.glintMat);
        gm.position.set(pos[0], pos[1], pos[2]);
        gm.renderOrder = 10;
        gm.visible = showArmor;
        attach(parent, gm, slotKey);
      }
    }

    // 1. Helmet (outer armor deformation +1.0 -> 9.6x9.6x9.6 at exact vanilla pivot [0, 4, 0])
    const helmItem = currentEquip.helmet || currentEquip.Helmet;
    if (helmItem) {
      const loaded = await loadArmorMat(helmItem, false, 'helmet', -3.0, 3);
      if (loaded && !isStale()) {
        attachArmorBox(skin.head, 9.6, 9.6, 9.6, 0, 0, 8, 8, 8, loaded, [0, 4, 0], 'Helmet', false, 0);
        attachArmorBox(skin.head, 10.2, 10.2, 10.2, 32, 0, 8, 8, 8, loaded, [0, 4, 0], 'Helmet', false, 0.5);
      }
    }
    if (isStale()) return;

    // 2. Chestplate / Elytra (outer armor deformation: body 9.6x13.4x5.6, sleeves snug to shoulder)
    let hasElytra = false;
    const chestItem = currentEquip.chest || currentEquip.chestplate || currentEquip.Chestplate;
    if (chestItem) {
      const cid = String(chestItem.id || '').toLowerCase();
      if (cid.includes('elytra')) {
        hasElytra = true;
        capeMode = 'elytra';
        const elytraSrc = opts.capeUrl || makeDefaultElytraDataUri();
        if (elytraSrc) {
          try { await viewer.loadCape(elytraSrc, { backEquipment: 'elytra' }); } catch {}
        }
      } else {
        const loaded = await loadArmorMat(chestItem, false, 'chest', -2.0, 2);
        if (loaded) {
          const sleeveW = isSlim ? 4.4 : 5.4;
          attachArmorBox(skin.body, 9.5, 13.4, 5.5, 16, 16, 8, 12, 4, loaded, [0, 0, 0], 'Chestplate', false, 0);
          attachArmorBox(skin.rightArm, sleeveW, 13.4, 5.4, 40, 16, 4, 12, 4, loaded, [-armOffsetX, -4, 0], 'Chestplate', false, 0.4);
          attachArmorBox(skin.leftArm, sleeveW, 13.4, 5.4, 40, 16, 4, 12, 4, loaded, [armOffsetX, -4, 0], 'Chestplate', true, 0.5);
        }
      }
    }

    if (!hasElytra && opts.capeUrl && !disposed) {
      capeMode = 'cape';
      try { await viewer.loadCape(opts.capeUrl, { backEquipment: 'cape' }); } catch {}
    } else if (!hasElytra && !disposed) {
      // Clear any previous player's Elytra or Cape cleanly when switching players / unequipping
      capeMode = 'none';
      try { viewer.resetCape(); } catch {}
    }
    if (hasElytra && viewer.playerObject && viewer.playerObject.elytra) {
      viewer.playerObject.elytra.visible = showArmor;
    }

    // 3. Leggings (inner armor deformation +0.5: sits inside chestplate/boots, outside skin outer layer 4.5)
    const legsItem = currentEquip.legs || currentEquip.leggings || currentEquip.Leggings;
    if (legsItem) {
      const loaded = await loadArmorMat(legsItem, true, 'legs', -1.0, 1);
      if (loaded) {
        attachArmorBox(skin.body, 9.0, 13.0, 5.0, 16, 16, 8, 12, 4, loaded, [0, 0, 0], 'Leggings', false, 0);
        attachArmorBox(skin.rightLeg, 4.85, 13.0, 4.85, 0, 16, 4, 12, 4, loaded, [0, -6, 0], 'Leggings', false, 0);
        attachArmorBox(skin.leftLeg, 4.85, 13.0, 4.85, 0, 16, 4, 12, 4, loaded, [0, -6, 0], 'Leggings', true, 0.3);
      }
    }

    // 4. Boots (outer armor deformation +1.0: cleanly clears leggings)
    const bootsItem = currentEquip.boots || currentEquip.Boots;
    if (bootsItem) {
      const loaded = await loadArmorMat(bootsItem, false, 'boots', -2.0, 2);
      if (loaded) {
        attachArmorBox(skin.rightLeg, 5.4, 13.5, 5.4, 0, 16, 4, 12, 4, loaded, [0, -6, 0], 'Boots', false, 0);
        attachArmorBox(skin.leftLeg, 5.4, 13.5, 5.4, 0, 16, 4, 12, 4, loaded, [0, -6, 0], 'Boots', true, 0.3);
      }
    }

    // 5. Held Mainhand & Offhand items — exact vanilla MC 1.21+ thirdperson_righthand / lefthand transforms!
    const deg = (d) => (d * Math.PI) / 180;
    const attachHandItem = async (item, handGroup, slotKey, isLeft) => {
      if (!item || !item.id || disposed) return;
      const idLow = String(item.id).toLowerCase();
      const shortName = stripNs(idLow);
      const enchanted = isItemEnchanted(item);
      const s = isLeft ? -1 : 1;

      if (shortName === 'shield' || shortName.endsWith('_shield')) {
        const gt = enchanted ? ensureGlintTex() : null;
        const { group } = buildShieldGroup(enchanted, gt, createdTextures);
        // Position shield cleanly outside the forearm at wrist height, angled slightly forward (never clipping arm)
        group.position.set(isLeft ? (armOffsetX + 2.65) : -(armOffsetX + 2.65), -8.8, 1.7);
        group.rotation.order = 'YXZ';
        group.rotation.set(0.06, isLeft ? (Math.PI / 2 - 0.35) : -(Math.PI / 2 - 0.35), isLeft ? 0.08 : -0.08);
        attach(handGroup, group, slotKey);
        return;
      }

      // Vanilla ItemInHandLayer hand pivot: child of arm at (±armOffsetX, -10, 2), rotated Rx(+90°) * Ry(180°)
      const handAnchor = new THREE.Group();
      handAnchor.position.set(isLeft ? armOffsetX : -armOffsetX, -10, 2);
      handAnchor.rotation.order = 'XYZ';
      handAnchor.rotation.set(Math.PI / 2, Math.PI, 0);

      const itemGroup = new THREE.Group();
      itemGroup.rotation.order = 'XYZ';
      handAnchor.add(itemGroup);

      if (TRIDENT_RE.test(idLow)) {
        const gt = enchanted ? ensureGlintTex() : null;
        const { group } = buildTridentGroup(enchanted, gt);
        group.scale.set(0.75, 0.75, 0.75);
        itemGroup.add(group);
        itemGroup.position.set(0, 2.5, 0);
        itemGroup.rotation.set(deg(-15), deg(0), deg(0));
        attach(handGroup, handAnchor, slotKey);
        return;
      }

      const isBlock = HELD_BLOCK_RE.test(shortName);
      let res = await loadPixelTexture(itemTextureUrl(item, isBlock));
      if (!res && isBlock && !isStale()) res = await loadPixelTexture(itemTextureUrl(item, false));
      if (!res || isStale()) return;
      createdTextures.push(res.tex);

      const mat = makeCutoutMat(res.tex, 0.4);

      let geo;
      let rot = [0, 0, 0];
      let trans = [0, 3, 1];
      let scl = [0.55, 0.55, 0.55];

      if (isBlock) {
        // True 16x16x16 3D cube in hand matching vanilla block/block thirdperson_righthand!
        geo = new THREE.BoxGeometry(16, 16, 16);
        rot = [75, 45, 0];
        trans = [0, 2.5, 0];
        scl = [0.375, 0.375, 0.375];
      } else {
        geo = buildExtrudedItemGeometry(res.img, 16);
        if (BOW_RE.test(idLow)) {
          rot = isLeft ? [-80, -280, 40] : [-80, 260, -40];
          trans = [-1, -2, 2.5];
          scl = [0.9, 0.9, 0.9];
        } else if (CROSSBOW_RE.test(idLow)) {
          rot = isLeft ? [-90, 0, 30] : [-90, 0, -60];
          trans = [2, 0.1, -3];
          scl = [0.9, 0.9, 0.9];
        } else if (ROD_RE.test(shortName)) {
          rot = isLeft ? [0, -90, -55] : [0, 90, 55];
          trans = [0, 4, 2.5];
          scl = [0.85, 0.85, 0.85];
        } else if (HANDHELD_RE.test(shortName)) {
          const isMace = shortName === 'mace';
          rot = isLeft ? [0, 90, -55] : [0, -90, 55];
          trans = [0, 4, isMace ? 1 : 0.5];
          scl = isMace ? [1.0, 1.0, 1.0] : [0.85, 0.85, 0.85];
        }
      }

      const mesh = new THREE.Mesh(geo, mat);
      itemGroup.add(mesh);

      if (enchanted) {
        const mask = isBlock ? null : makeAlphaMaskTexture(res.img);
        if (mask) createdTextures.push(mask);
        const glintMat = makeGlintMaterial(mask);
        if (glintMat) {
          const glintMesh = new THREE.Mesh(geo, glintMat);
          glintMesh.renderOrder = 10;
          itemGroup.add(glintMesh);
        }
      }

      // Vanilla ItemTransform.apply: left-hand always mirrors trans.x, rot.y, rot.z
      itemGroup.position.set(trans[0] * s, trans[1], trans[2]);
      itemGroup.rotation.set(deg(rot[0]), deg(rot[1]) * s, deg(rot[2]) * s);
      itemGroup.scale.set(scl[0], scl[1], scl[2]);
      attach(handGroup, handAnchor, slotKey);
    };

    await attachHandItem(currentEquip.mainhand || currentEquip.Mainhand, skin.rightArm, 'Mainhand', false);
    await attachHandItem(currentEquip.offhand || currentEquip.Offhand, skin.leftArm, 'Offhand', true);
  }

  rebuildEquipment(currentEquip);

  function highlightSlot(slotKey) {
    for (const [k, objs] of Object.entries(slotMeshes)) {
      const active = slotKey && k.toLowerCase() === String(slotKey).toLowerCase();
      for (const obj of objs) {
        obj.traverse?.((node) => {
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of mats) {
            if (m && m.emissive) {
              m.emissive.setHex(active ? 0x38bdf8 : 0x000000);
              m.emissiveIntensity = active ? 0.65 : 0;
            }
          }
        });
      }
    }
  }

  let resizeObs = null;
  if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
    resizeObs = new ResizeObserver(() => {
      if (disposed) return;
      const r = canvas.parentElement.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        viewer.setSize(Math.round(r.width), Math.round(r.height));
      }
    });
    resizeObs.observe(canvas.parentElement);
  }

  const handle = {
    viewer,
    draw() { try { viewer.render(); } catch {} },
    destroy() {
      if (disposed) return;
      disposed = true;
      stopGlintLoop();
      if (resizeObs) { try { resizeObs.disconnect(); } catch {} resizeObs = null; }
      clearAttachments();
      try { viewer.dispose(); } catch {}
      if (canvas._playerRenderer === handle) canvas._playerRenderer = null;
    },
    toggleArmor(val) {
      showArmor = val !== undefined ? Boolean(val) : !showArmor;
      for (const k of ['Helmet', 'Chestplate', 'Leggings', 'Boots']) {
        for (const m of slotMeshes[k]) m.visible = showArmor;
      }
      if (capeMode === 'elytra' && viewer.playerObject && viewer.playerObject.elytra) {
        viewer.playerObject.elytra.visible = showArmor;
      }
      return showArmor;
    },
    isArmorVisible() { return showArmor; },
    setOuterLayer(val) {
      outerVisible = val !== undefined ? Boolean(val) : !outerVisible;
      const skin = viewer.playerObject?.skin;
      if (skin) {
        for (const part of [skin.head, skin.body, skin.leftArm, skin.rightArm, skin.leftLeg, skin.rightLeg]) {
          if (part && part.outerLayer) part.outerLayer.visible = outerVisible;
        }
      }
      return outerVisible;
    },
    setAnimation(name) {
      const key = String(name || 'idle').toLowerCase();
      const factory = ANIMATION_MAP[key] || ANIMATION_MAP.idle;
      currentAnim = key;
      viewer.animation = factory();
      return currentAnim;
    },
    getAnimation() { return currentAnim; },
    async setCapeMode(mode, capeUrl) {
      capeMode = mode || 'none';
      if (capeMode === 'none') {
        viewer.resetCape();
      } else if (capeUrl) {
        await viewer.loadCape(capeUrl, { backEquipment: capeMode === 'elytra' ? 'elytra' : 'cape' });
      }
      return capeMode;
    },
    setDimension(dimKey) {
      applyDimensionLighting(dimKey);
      return currentDim;
    },
    setEquipment(eq) { return rebuildEquipment(eq); },
    highlightSlot,
  };

  canvas._playerRenderer = handle;
  return handle;
}

export const SUPPORTED_ANIMATIONS = Object.keys(ANIMATION_MAP);
