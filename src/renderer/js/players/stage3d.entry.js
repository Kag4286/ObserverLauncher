// stage3d.entry.js — ObserverLauncher Player Inspector 3.0 (v12.0.2)
// Powered by skinview3d@3.4.2 + Three.js (bundled via esbuild into dist/player-stage3d.bundle.js).
// Uses pixel-exact Minecraft UV mapping (matching skinview3d's own setUVs) with outward normals
// (UV-mirrored left limbs instead of negative scale), skin-matched lighting (roughness=1, metalness=0),
// tex://auto/ armor & item textures, 3D Shield, Cape/Elytra, and bidirectional slot hover highlight.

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
  overworld: { global: 0xffffff, globalInt: 3.1, cam: 0xffffff, camInt: 0.7 },
  nether:    { global: 0xffd6c2, globalInt: 3.0, cam: 0xffa07a, camInt: 0.8 },
  end:       { global: 0xede0ff, globalInt: 3.0, cam: 0xc4b5fd, camInt: 0.8 },
};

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

function itemTextureUrl(item) {
  if (!item || !item.id) return null;
  const raw = String(item.id).toLowerCase();
  const [ns, name] = raw.includes(':') ? raw.split(':', 2) : ['minecraft', raw];
  if (ns === 'minecraft') return `tex://auto/item/${encodeURIComponent(name)}.png`;
  return `tex://auto/itemmod/${encodeURIComponent(`${ns}_${name}`)}.png`;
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

// Pixel-exact Minecraft UV mapper matching skinview3d's BoxGeometry face order:
//   [+x (right), -x (left), +y (top), -y (bottom), +z (front), -z (back)]
// Separates 3D box size (bw, bh, bd) from texture pixel size (uw, uh, ud) so inflated armor
// shells sample the exact integer pixel regions without drift. `mirrorX` mirrors left-limb UVs
// cleanly without negative mesh scaling (keeping normals 100% outward-facing).
function makeArmorBox(bw, bh, bd, u, v, uw, uh, ud, texW, texH, material, mirrorX = false) {
  const geo = new THREE.BoxGeometry(bw, bh, bd);
  const rect = (x1, y1, x2, y2) => [
    [x1 / texW, 1 - y2 / texH],
    [x2 / texW, 1 - y2 / texH],
    [x2 / texW, 1 - y1 / texH],
    [x1 / texW, 1 - y1 / texH],
  ];
  const top    = rect(u + ud,           v,      u + uw + ud,          v + ud);
  const bottom = rect(u + uw + ud,      v,      u + uw * 2 + ud,      v + ud);
  const left   = rect(u,                v + ud, u + ud,               v + ud + uh);
  const front  = rect(u + ud,           v + ud, u + uw + ud,          v + ud + uh);
  const right  = rect(u + uw + ud,      v + ud, u + uw + ud * 2,      v + ud + uh);
  const back   = rect(u + uw + ud * 2,  v + ud, u + uw * 2 + ud * 2,  v + ud + uh);

  const flipH = (f) => [f[1], f[0], f[3], f[2]];
  const fRight  = mirrorX ? flipH(left)   : right;
  const fLeft   = mirrorX ? flipH(right)  : left;
  const fTop    = mirrorX ? flipH(top)    : top;
  const fBottom = mirrorX ? flipH(bottom) : bottom;
  const fFront  = mirrorX ? flipH(front)  : front;
  const fBack   = mirrorX ? flipH(back)   : back;

  const faces = [
    [fRight[3],  fRight[2],  fRight[0],  fRight[1]],
    [fLeft[3],   fLeft[2],   fLeft[0],   fLeft[1]],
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
  return new THREE.Mesh(geo, material);
}

// Load a pixel-crisp texture via HTML Image (honors Electron's corsEnabled tex:// scheme)
// and rejects 1x1 transparent cache-miss placeholder PNGs returned by tex://.
function loadPixelTexture(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if ((img.naturalWidth || img.width) <= 1 || (img.naturalHeight || img.height) <= 1) {
        return resolve(null);
      }
      const tex = new THREE.Texture(img);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function makeDefaultElytraDataUri() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#8b8e99';
  g.fillRect(0, 0, 64, 32);
  g.fillStyle = '#6f727d';
  g.fillRect(22, 0, 24, 22);
  g.strokeStyle = '#4e515c';
  g.lineWidth = 2;
  g.strokeRect(23, 1, 22, 20);
  return c.toDataURL('image/png');
}

function buildShieldGroup() {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7a5938, roughness: 1.0, metalness: 0.0 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc2c8d2, roughness: 0.85, metalness: 0.0 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(6.0, 11.2, 0.9), woodMat);
  const topRim = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.8, 1.05), rimMat);
  topRim.position.y = 5.3;
  const botRim = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.8, 1.05), rimMat);
  botRim.position.y = -5.3;
  const leftRim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 11.2, 1.05), rimMat);
  leftRim.position.x = -2.9;
  const rightRim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 11.2, 1.05), rimMat);
  rightRim.position.x = 2.9;
  const boss = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.15), rimMat);
  group.add(body, topRim, botRim, leftRim, rightRim, boss);
  return { group };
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
    for (const key of Object.keys(slotMeshes)) {
      for (const obj of slotMeshes[key]) {
        if (obj.parent) obj.parent.remove(obj);
      }
      slotMeshes[key] = [];
    }
    while (createdGeos.length) { try { createdGeos.pop().dispose(); } catch {} }
    while (createdMats.length) { try { createdMats.pop().dispose(); } catch {} }
    while (createdTextures.length) { try { createdTextures.pop().dispose(); } catch {} }
  }

  function attach(parent, obj, slotKey) {
    if (!parent || !obj) return;
    parent.add(obj);
    obj.traverse?.((node) => {
      if (node.geometry) createdGeos.push(node.geometry);
      if (node.material) createdMats.push(node.material);
    });
    if (slotMeshes[slotKey]) slotMeshes[slotKey].push(obj);
  }

  async function rebuildEquipment(equip) {
    currentEquip = equip || {};
    clearAttachments();
    if (disposed || !viewer.playerObject || !viewer.playerObject.skin) return;
    const skin = viewer.playerObject.skin;
    const armW = isSlim ? 3.8 : 4.7;
    const armOffsetX = isSlim ? 0.5 : 1.0;

    async function loadArmorMat(item, isLegs, slotKey) {
      const matId = getArmorMatFromItem(item);
      if (!matId) {
        if (typeof opts.onArmorStatus === 'function') opts.onArmorStatus(slotKey, 'unsupported');
        return null;
      }
      const tex = await loadPixelTexture(armorTextureUrl(matId, isLegs));
      if (!tex || disposed) {
        if (!disposed && typeof opts.onArmorStatus === 'function') opts.onArmorStatus(slotKey, 'missing');
        return null;
      }
      if (typeof opts.onArmorStatus === 'function') opts.onArmorStatus(slotKey, 'ok');
      createdTextures.push(tex);
      return {
        h: tex.image?.naturalHeight || tex.image?.height || 32,
        mat: new THREE.MeshStandardMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.5,
          side: THREE.DoubleSide,
          roughness: 1.0,
          metalness: 0.0,
        }),
      };
    }

    // 1. Helmet — head innerLayer centered at y = +4; vanilla armor helmet UV is (0,0, 8,8,8) + overlay (32,0, 8,8,8)
    const helmItem = currentEquip.helmet || currentEquip.Helmet;
    if (helmItem) {
      const loaded = await loadArmorMat(helmItem, false, 'helmet');
      if (loaded) {
        const m = makeArmorBox(9.2, 9.2, 9.2, 0, 0, 8, 8, 8, 64, loaded.h, loaded.mat, false);
        m.position.set(0, 4, 0);
        m.visible = showArmor;
        attach(skin.head, m, 'Helmet');

        const ov = makeArmorBox(9.7, 9.7, 9.7, 32, 0, 8, 8, 8, 64, loaded.h, loaded.mat, false);
        ov.position.set(0, 4, 0);
        ov.visible = showArmor;
        attach(skin.head, ov, 'Helmet');
      }
    }

    // 2. Chestplate (or Elytra!) — torso UV (16,16, 8,12,4), sleeves UV (40,16, 4,12,4)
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
        const loaded = await loadArmorMat(chestItem, false, 'chest');
        if (loaded) {
          const bodyMesh = makeArmorBox(9.1, 12.7, 5.1, 16, 16, 8, 12, 4, 64, loaded.h, loaded.mat, false);
          bodyMesh.position.set(0, 0, 0);
          bodyMesh.visible = showArmor;
          attach(skin.body, bodyMesh, 'Chestplate');

          const rArm = makeArmorBox(armW, 12.7, 4.9, 40, 16, 4, 12, 4, 64, loaded.h, loaded.mat, false);
          rArm.position.set(-armOffsetX, -4, 0);
          rArm.visible = showArmor;
          attach(skin.rightArm, rArm, 'Chestplate');

          const lArm = makeArmorBox(armW, 12.7, 4.9, 40, 16, 4, 12, 4, 64, loaded.h, loaded.mat, true);
          lArm.position.set(armOffsetX, -4, 0);
          lArm.visible = showArmor;
          attach(skin.leftArm, lArm, 'Chestplate');
        }
      }
    }

    // Load Cape automatically when player has a cape texture and is not wearing Elytra
    if (!hasElytra && opts.capeUrl && !disposed) {
      capeMode = 'cape';
      try { await viewer.loadCape(opts.capeUrl, { backEquipment: 'cape' }); } catch {}
    }

    // 3. Leggings (layer 2) — waist lives in full torso UV (16,16, 8,12,4), legs in (0,16, 4,12,4)
    const legsItem = currentEquip.legs || currentEquip.leggings || currentEquip.Leggings;
    if (legsItem) {
      const loaded = await loadArmorMat(legsItem, true, 'legs');
      if (loaded) {
        const waist = makeArmorBox(8.7, 12.3, 4.7, 16, 16, 8, 12, 4, 64, loaded.h, loaded.mat, false);
        waist.position.set(0, 0, 0);
        waist.visible = showArmor;
        attach(skin.body, waist, 'Leggings');

        const rLeg = makeArmorBox(4.5, 12.3, 4.6, 0, 16, 4, 12, 4, 64, loaded.h, loaded.mat, false);
        rLeg.position.set(0, -6, 0);
        rLeg.visible = showArmor;
        attach(skin.rightLeg, rLeg, 'Leggings');

        const lLeg = makeArmorBox(4.5, 12.3, 4.6, 0, 16, 4, 12, 4, 64, loaded.h, loaded.mat, true);
        lLeg.position.set(0, -6, 0);
        lLeg.visible = showArmor;
        attach(skin.leftLeg, lLeg, 'Leggings');
      }
    }

    // 4. Boots (layer 1) — boot pixels sit at the bottom of the (0,16, 4,12,4) leg UV region
    const bootsItem = currentEquip.boots || currentEquip.Boots;
    if (bootsItem) {
      const loaded = await loadArmorMat(bootsItem, false, 'boots');
      if (loaded) {
        const rBoot = makeArmorBox(4.9, 12.6, 5.0, 0, 16, 4, 12, 4, 64, loaded.h, loaded.mat, false);
        rBoot.position.set(0, -6, 0);
        rBoot.visible = showArmor;
        attach(skin.rightLeg, rBoot, 'Boots');

        const lBoot = makeArmorBox(4.9, 12.6, 5.0, 0, 16, 4, 12, 4, 64, loaded.h, loaded.mat, true);
        lBoot.position.set(0, -6, 0);
        lBoot.visible = showArmor;
        attach(skin.leftLeg, lBoot, 'Boots');
      }
    }

    // 5. Held Mainhand & Offhand items (including 3D Shield)
    const attachHandItem = async (item, handGroup, slotKey, isLeft) => {
      if (!item || !item.id || disposed) return;
      const idLow = String(item.id).toLowerCase();
      if (idLow === 'minecraft:shield' || idLow.endsWith('_shield') || idLow === 'shield') {
        const { group } = buildShieldGroup();
        group.position.set(isLeft ? (armOffsetX + 2.4) : -(armOffsetX + 2.4), -7.6, 2.0);
        group.rotation.set(0.08, isLeft ? Math.PI / 2.6 : -Math.PI / 2.6, 0);
        attach(handGroup, group, slotKey);
        return;
      }
      const tex = await loadPixelTexture(itemTextureUrl(item));
      if (!tex || disposed) return;
      createdTextures.push(tex);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 1.0,
        metalness: 0.0,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 5.8), mat);
      plane.position.set(isLeft ? armOffsetX : -armOffsetX, -9.8, 3.2);
      plane.rotation.set(-Math.PI / 6, isLeft ? -Math.PI / 2 : Math.PI / 2, 0);
      attach(handGroup, plane, slotKey);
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
          if (node.material && node.material.emissive) {
            node.material.emissive.setHex(active ? 0x38bdf8 : 0x000000);
            node.material.emissiveIntensity = active ? 0.65 : 0;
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
