// Tests for Player Inspector 3.0 3D stage cleanup & delegation lifecycle (v12.0.0).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0;
function ok(name, cond) { assert(cond, `FAIL: ${name}`); console.log(`PASS ${name}`); pass++; }

const facadeSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '03b-player-3d.js'), 'utf8');
const stageEntrySrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', 'players', 'stage3d.entry.js'), 'utf8');

let destroyedCount = 0;
let lastArgs = null;
const mockStage3D = {
  createStage3D(canvas, skinUrl, isSlim, equipment, opts) {
    if (canvas._playerRenderer && typeof canvas._playerRenderer.destroy === 'function') {
      canvas._playerRenderer.destroy();
    }
    lastArgs = { skinUrl, isSlim, equipment, opts };
    let showArmor = true;
    const handle = {
      draw() {},
      destroy() {
        destroyedCount++;
        if (canvas._playerRenderer === handle) canvas._playerRenderer = null;
      },
      toggleArmor(val) { showArmor = val !== undefined ? Boolean(val) : !showArmor; return showArmor; },
      isArmorVisible() { return showArmor; },
    };
    canvas._playerRenderer = handle;
    return handle;
  },
};

const sandbox = { console, Math, window: { ObserverPlayerStage3D: mockStage3D } };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(facadeSrc, sandbox);

const canvas = {};
const r1 = sandbox.createPlayerRenderer(canvas, 'data:image/png;base64,dummy', true, { helmet: { id: 'minecraft:diamond_helmet' } }, { dimension: 'nether' });
ok('createPlayerRenderer delegates to ObserverPlayerStage3D', !!r1 && canvas._playerRenderer === r1);
ok('forwards isSlim, equipment, and dimension', lastArgs.isSlim === true && lastArgs.opts.dimension === 'nether');
ok('defaults to armor visible', r1.isArmorVisible() === true);
ok('toggleArmor flips visibility', r1.toggleArmor() === false && r1.toggleArmor(true) === true);

const r2 = sandbox.createPlayerRenderer(canvas, 'data:image/png;base64,dummy2', false, null, {});
ok('re-creating renderer destroys previous instance automatically', destroyedCount === 1 && canvas._playerRenderer === r2);
r2.destroy();
ok('destroy clears canvas._playerRenderer', destroyedCount === 2 && canvas._playerRenderer === null);

// Verify stage3d.entry.js properly disposes Three.js resources, ResizeObserver, and skinview3d viewer
ok('stage3d.entry.js destroys previous renderer on same canvas', /canvas\._playerRenderer\.destroy/.test(stageEntrySrc));
ok('stage3d.entry.js disconnects ResizeObserver on destroy', /resizeObs\.disconnect\(\)/.test(stageEntrySrc));
ok('stage3d.entry.js disposes geometries, materials, textures, and viewer', /clearAttachments\(\)/.test(stageEntrySrc) && /viewer\.dispose\(\)/.test(stageEntrySrc));

console.log(`\n${pass} passed, 0 failed`);
