// Player Inspector 3.0 geometry & skinview3d stage contract tests (v12.0.0).
// Pins vanilla Minecraft proportions (32 model units tall), armor seam invariants,
// vanilla + modded armor material extraction, and the esbuild-bundled skinview3d stage.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
const ck = (n, c) => c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n));

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '03b-player-3d.js'), 'utf8');
const ctx = vm.createContext({ console, Math, Float32Array, Image: function () {} });
vm.runInContext(src + '\n;globalThis.__layout = { PLAYER_PARTS, ARMOR_GEO, MODEL_HEIGHT, HIP_Y, SHOULDER_Y, ARM_X, ARM_X_SLIM, partPos, LEG_X, TORSO_HALF_W, getArmorMaterial, createPlayerRenderer };', ctx);
const { PLAYER_PARTS, ARMOR_GEO, MODEL_HEIGHT, HIP_Y, SHOULDER_Y, ARM_X, ARM_X_SLIM, partPos, LEG_X, TORSO_HALF_W, getArmorMaterial, createPlayerRenderer } = ctx.__layout;

const box = name => {
  const [x, y, w, h, d] = PLAYER_PARTS[name];
  return { name, x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, z0: -d / 2, z1: d / 2 };
};
const interpenetration = (a, b) => {
  const A = box(a), B = box(b);
  const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
  const oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
  const oz = Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0);
  return (ox > 1e-9 && oy > 1e-9 && oz > 1e-9) ? { ox, oy, oz } : null;
};

// --- 1. Every part exists and is a plausible box ---
for (const n of ['head', 'body', 'armR', 'armL', 'legR', 'legL']) {
  const p = PLAYER_PARTS[n];
  ck(`${n} defined`, Array.isArray(p) && p.length === 5);
  ck(`${n} has positive volume`, p && p[2] > 0 && p[3] > 0 && p[4] > 0);
}

// --- 2. Vertical extents match vanilla exactly ---
const ext = n => { const b = box(n); return [b.y0, b.y1]; };
const eq = (n, got, want) => ck(`${n} spans y ${got[0]}..${got[1]} (want ${want[0]}..${want[1]})`, got[0] === want[0] && got[1] === want[1]);
eq('legs', ext('legR'), [0, HIP_Y]);
eq('body', ext('body'), [HIP_Y, SHOULDER_Y]);
eq('arms', ext('armR'), [HIP_Y, SHOULDER_Y]);
eq('head', ext('head'), [SHOULDER_Y, MODEL_HEIGHT]);

// --- 3. No two body parts interpenetrate ---
const names = ['head', 'body', 'armR', 'armL', 'legR', 'legL'];
let clashes = 0;
for (let i = 0; i < names.length; i++) {
  for (let j = i + 1; j < names.length; j++) {
    const v = interpenetration(names[i], names[j]);
    if (v) clashes++;
  }
}
ck('no body parts interpenetrate', clashes === 0);

// --- 4. Exact seams & silhouette ---
ck('head sits on the shoulders (y=24 seam)', box('head').y0 === box('body').y1);
ck('body sits on the hips (y=12 seam)', box('body').y0 === box('legR').y1);
ck('arms touch the torso edge (x=4 seam)', box('armR').x1 === -TORSO_HALF_W || box('armR').x0 === TORSO_HALF_W);
ck('legs touch each other (x=0 seam)', box('legR').x1 === box('legL').x0);
ck('body depth is 4 (not a cube)', PLAYER_PARTS.body[4] === 4);
ck('head depth is 8', PLAYER_PARTS.head[4] === 8);
ck('arms mirror in X', PLAYER_PARTS.armL[0] === -PLAYER_PARTS.armR[0]);
ck('legs mirror in X', PLAYER_PARTS.legL[0] === -PLAYER_PARTS.legR[0]);
ck('ARM_X is 6', ARM_X === 6);
ck('ARM_X_SLIM is 5.5', ARM_X_SLIM === 5.5);
ck('slim arm inner edge touches torso at x=4', partPos('armL', true).x - 1.5 === TORSO_HALF_W);
ck('LEG_X is 2', LEG_X === 2);

// --- 5. Armor material extraction (vanilla + modded) ---
ck('vanilla diamond armor', getArmorMaterial('diamond_chestplate') === 'diamond');
ck('vanilla golden armor maps to gold', getArmorMaterial('golden_helmet') === 'gold');
ck('vanilla netherite armor', getArmorMaterial('netherite_boots') === 'netherite');
ck('modded botania armor', (() => {
  const m = getArmorMaterial('botania:terrasteel_helmet');
  return m && m.isMod && m.ns === 'botania' && m.mat === 'terrasteel';
})());
ck('modded leggings strip suffix', (() => {
  const m = getArmorMaterial('thermal:flux_leggings');
  return m && m.isMod && m.ns === 'thermal' && m.mat === 'flux';
})());
ck('vanilla namespaced item not treated as mod', getArmorMaterial('minecraft:iron_chestplate') === 'iron');
ck('unrecognized item returns null', getArmorMaterial('stick') === null);
ck('modded armor with vanilla keyword in name', (() => {
  const m = getArmorMaterial('iceandfire:armor_copper_metal_helmet');
  return m && m.isMod && m.ns === 'iceandfire' && m.mat === 'armor_copper_metal';
})());
ck('modded armor black', (() => {
  const m = getArmorMaterial('iceandfire:armor_black_chestplate');
  return m && m.isMod && m.ns === 'iceandfire' && m.mat === 'armor_black';
})());

// --- 6. Armor seam alignment invariants ---
{
  const thighOuterX = ARMOR_GEO.legging.x + ARMOR_GEO.legging.w / 2;
  const thighInnerX = ARMOR_GEO.legging.x - ARMOR_GEO.legging.w / 2;
  ck('leggings thighs do not interpenetrate at X=0', thighInnerX >= 0);
  ck('leggings thighs fit flush inside waist width', Math.abs((ARMOR_GEO.waist.w / 2) - thighOuterX) <= 0.05);
  ck('leggings waist overlaps thighs at Y=12 hip seam', (ARMOR_GEO.waist.y - ARMOR_GEO.waist.h / 2) < HIP_Y && (ARMOR_GEO.legging.y + ARMOR_GEO.legging.h / 2) > HIP_Y);
  ck('arm armor depth matches chestplate within 0.05', Math.abs(ARMOR_GEO.chest.d - ARMOR_GEO.armArmor.d) <= 0.05);
  ck('slim arm armor depth matches chestplate within 0.05', Math.abs(ARMOR_GEO.chest.d - ARMOR_GEO.armArmorSlim.d) <= 0.05);
}

// --- 7. v12 skinview3d bundle & facade contract ---
{
  ck('createPlayerRenderer exported', typeof createPlayerRenderer === 'function');
  ck('03b-player-3d.js delegates to ObserverPlayerStage3D', src.includes('ObserverPlayerStage3D.createStage3D'));
  const entryPath = path.join(__dirname, '..', 'src', 'renderer', 'js', 'players', 'stage3d.entry.js');
  const bundlePath = path.join(__dirname, '..', 'src', 'renderer', 'dist', 'player-stage3d.bundle.js');
  const entrySrc = fs.readFileSync(entryPath, 'utf8');
  ck('stage3d.entry.js imports skinview3d', /from\s+['"]skinview3d['"]/.test(entrySrc));
  ck('stage3d.entry.js defines all 8 animations', ['IdleAnimation', 'WalkingAnimation', 'RunningAnimation', 'FlyingAnimation', 'CrouchAnimation', 'WaveAnimation', 'HitAnimation', 'SwimAnimation'].every(a => entrySrc.includes(a)));
  ck('stage3d.entry.js exposes highlightSlot & setOuterLayer & setDimension', entrySrc.includes('highlightSlot') && entrySrc.includes('setOuterLayer') && entrySrc.includes('setDimension'));
  ck('esbuild player-stage3d.bundle.js exists and is non-empty', fs.existsSync(bundlePath) && fs.statSync(bundlePath).size > 100000);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
