// 03b-player-3d.js — Player Inspector 3.0 3D Stage Facade (v12.0.0)
// Pure Minecraft player geometry constants & armor material classifier are kept at module scope
// for unit tests (`tests/player-model-geometry.test.js`), while 3D rendering delegates cleanly
// to the esbuild-bundled `skinview3d@3.4.2` engine (`window.ObserverPlayerStage3D.createStage3D`).

const MODEL_HEIGHT = 32;
const SHOULDER_Y = 24;
const HIP_Y = 12;
const TORSO_HALF_W = 4;
const LEG_X = 2;
const ARM_X = TORSO_HALF_W + 2;
const ARM_X_SLIM = TORSO_HALF_W + 1.5;

// part -> [centreX, centreY, width, height, depth]
const PLAYER_PARTS = {
  body:  [0, HIP_Y + 6, 8, 12, 4],
  head:  [0, SHOULDER_Y + 4, 8, 8, 8],
  armR:  [-ARM_X, HIP_Y + 6, 4, 12, 4],
  armL:  [ARM_X, HIP_Y + 6, 4, 12, 4],
  legR:  [-LEG_X, HIP_Y / 2, 4, 12, 4],
  legL:  [LEG_X, HIP_Y / 2, 4, 12, 4],
};

const ARMOR_GEO = {
  waist:         { w: 8.6,  h: 5.2,   d: 4.6,  y: HIP_Y + 2.45 },
  legging:       { w: 4.28, h: 12.3,  d: 4.58, x: 2.15, y: HIP_Y / 2 },
  boot:          { w: 4.56, h: 6.4,   d: 4.84, x: 2.22, y: 3.2 },
  chest:         { w: 9.0,  h: 12.8,  d: 5.0,  y: HIP_Y + 6 },
  armArmor:      { w: 4.5,  h: 12.78, d: 4.98, x: 6.45, y: HIP_Y + 6 },
  armArmorSlim:  { w: 3.6,  h: 12.78, d: 4.98, x: 5.95, y: HIP_Y + 6 },
  helmet:        { w: 8.9,  h: 8.9,   d: 8.9 },
  helmetOverlay: { w: 9.35, h: 9.35,  d: 9.35 },
};

const partPos = (name, isSlim) => {
  if (isSlim && (name === 'armR' || name === 'armL')) {
    return { x: (name === 'armR' ? -1 : 1) * ARM_X_SLIM, y: HIP_Y + 6 };
  }
  const p = PLAYER_PARTS[name];
  return { x: p[0], y: p[1] };
};

function getArmorMaterial(idOrItem) {
  if (!idOrItem) return null;
  const rawId = typeof idOrItem === 'object' ? idOrItem.id : idOrItem;
  const eqAsset = typeof idOrItem === 'object' ? idOrItem.equippableAsset : null;
  const s = String(rawId || '').toLowerCase();
  if (/(?:_horse_armor|_nautilus_armor|_wolf_armor)$/.test(s)) return null;
  if (eqAsset) {
    const eq = String(eqAsset).toLowerCase();
    const eqNs = eq.includes(':') ? eq.split(':')[0] : 'minecraft';
    const eqMat = eq.includes(':') ? eq.slice(eq.indexOf(':') + 1) : eq;
    if (/^(?:horse|nautilus|wolf|llama|happy_ghast)/.test(eqMat)) return null;
    if (eqNs === 'minecraft' && eqMat) return eqMat === 'golden' ? 'gold' : eqMat;
    if (eqNs && eqMat) return { isMod: true, ns: eqNs, mat: eqMat };
  }
  if (!s) return null;
  if (s.includes(':') && !s.startsWith('minecraft:')) {
    const [ns, name] = s.split(':');
    const mat = name.replace(/_(?:helmet|chestplate|leggings|boots|greaves|cuirass|pauldrons|sabatons|cap|tunic|pants|shoes|hat|hood|mask|crown|tiara|shroud|cloak|robe|vest|plates|helm|headpiece|headgear|visor|goggles|beret|bandana|wreath|circlet|chest|torso|jacket|coat|mantle|brigandine|hauberk|breastplate|plate|legs|legplates|trousers|chausses|kilt|skirt|feet|foot|slippers|sandals|sneakers|treads|striders)$/, '');
    if (mat && ns) return { isMod: true, ns, mat };
  }
  if (s.includes('turtle')) return 'turtle';
  if (s.includes('netherite')) return 'netherite';
  if (s.includes('diamond')) return 'diamond';
  if (s.includes('chainmail')) return 'chainmail';
  if (s.includes('leather')) return 'leather';
  if (s.includes('golden')) return 'gold';
  if (s.includes('iron')) return 'iron';
  if (s.includes('copper')) return 'copper';
  return null;
}

function createPlayerRenderer(canvas, skinUrl, isSlim, equipment, opts) {
  if (typeof window !== 'undefined' && window.ObserverPlayerStage3D && typeof window.ObserverPlayerStage3D.createStage3D === 'function') {
    return window.ObserverPlayerStage3D.createStage3D(canvas, skinUrl, isSlim, equipment || {}, opts || {});
  }
  return null;
}
