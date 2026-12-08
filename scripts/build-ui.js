#!/usr/bin/env node
'use strict';

// Fast (<1s) UI build script for ObserverLauncher v12:
// 1. Assembles src/renderer/shell.html + src/renderer/partials/*.html -> src/renderer/index.html
//    (keeps src/renderer/index.html at its exact canonical path so ipc-guard.js & app-lifecycle.js
//    need zero security contract changes).
// 2. Bundles ESM renderer modules (such as skinview3d Player Inspector 3.0 stage) via esbuild
//    into src/renderer/dist/*.bundle.js with zero runtime framework overhead.

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const RENDERER = path.join(ROOT, 'src', 'renderer');
const DIST = path.join(RENDERER, 'dist');

function buildHtmlPartials() {
  const shellPath = path.join(RENDERER, 'shell.html');
  if (!fs.existsSync(shellPath)) return false;

  const partialsDir = path.join(RENDERER, 'partials');
  const shell = fs.readFileSync(shellPath, 'utf8');
  const assembled = shell.replace(/<!--\s*@include\s+([a-zA-Z0-9._/-]+)\s*-->/g, (_m, rel) => {
    const target = path.resolve(partialsDir, rel);
    if (!target.startsWith(partialsDir + path.sep)) {
      throw new Error(`Unsafe partial path: ${rel}`);
    }
    if (!fs.existsSync(target)) {
      throw new Error(`Missing HTML partial: ${rel}`);
    }
    return fs.readFileSync(target, 'utf8');
  });

  const outPath = path.join(RENDERER, 'index.html');
  const prev = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : null;
  if (prev !== assembled) {
    fs.writeFileSync(outPath, assembled, 'utf8');
  }
  return true;
}

function buildRendererBundles() {
  fs.mkdirSync(DIST, { recursive: true });
  const stageEntry = path.join(RENDERER, 'js', 'players', 'stage3d.entry.js');
  if (fs.existsSync(stageEntry)) {
    esbuild.buildSync({
      entryPoints: [stageEntry],
      outfile: path.join(DIST, 'player-stage3d.bundle.js'),
      bundle: true,
      format: 'iife',
      globalName: 'ObserverPlayerStage3D',
      platform: 'browser',
      target: ['chrome134'],
      minify: true,
      sourcemap: false,
      logLevel: 'warning',
    });
    return true;
  }
  return false;
}

function main() {
  const t0 = Date.now();
  const htmlBuilt = buildHtmlPartials();
  const jsBuilt = buildRendererBundles();
  const elapsed = Date.now() - t0;
  if (!process.env.OBSERVER_BUILD_QUIET) {
    console.log(`[build-ui] html=${htmlBuilt ? 'assembled' : 'passthrough'} stage3d=${jsBuilt ? 'bundled' : 'skipped'} (${elapsed}ms)`);
  }
}

if (require.main === module) main();
module.exports = { buildHtmlPartials, buildRendererBundles };
