// src/main/world-layout.js — Multi-version Minecraft world & dimension layout detector (v15.0.0)
// Single source of truth used by server-files.js, backups.js, worldmap.js, and world-ops.js.
// Supports:
//   1. Split top-level (Paper / Spigot / Purpur / Folia / Leaf): <world>, <world>_nether, <world>_the_end
//      (including custom `settings.world-container` in bukkit.yml)
//   2. Classic / Modded embedded (Vanilla / Fabric / Forge / NeoForge < 26.2): <world>/DIM-1, <world>/DIM1
//   3. Modern canonical (MC 26.2+ / 26.3 / 26.4 / PumpkinMC / Horizon): <world>/dimensions/minecraft/{overworld,the_nether,the_end}
//   4. Custom modded / datapack dimensions: <world>/dimensions/<namespace>/<name>
const fs = require('fs');
const path = require('path');

function detectWorldContainer(root) {
  if (!root) return '';
  const bukkitPath = path.join(root, 'bukkit.yml');
  if (!fs.existsSync(bukkitPath)) return '';
  try {
    const raw = fs.readFileSync(bukkitPath, 'utf8');
    // Lightweight match for `world-container: <dir>` under settings:
    const m = raw.match(/^\s*world-container\s*:\s*["']?([^"'\r\n#]+?)["']?\s*(?:#.*)?$/m);
    if (!m || !m[1]) return '';
    const rel = m[1].trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!rel || rel === '.' || rel.includes('..') || path.isAbsolute(rel)) return '';
    return rel;
  } catch {
    return '';
  }
}

function detectChunkFormatInDir(regionDir) {
  if (!regionDir || !fs.existsSync(regionDir)) return null;
  try {
    const files = fs.readdirSync(regionDir);
    if (files.some(f => /\.pump$/i.test(f))) return 'pump';
    if (files.some(f => /\.mca$/i.test(f))) return 'anvil';
    if (files.some(f => /\.linear$/i.test(f))) return 'linear';
    if (files.some(f => /\.mcr$/i.test(f))) return 'mcregion';
  } catch {}
  return null;
}

function resolveRegionDir(dimDir) {
  if (!dimDir || !fs.existsSync(dimDir)) return null;
  const sub = path.join(dimDir, 'region');
  if (fs.existsSync(sub)) return sub;
  const fmt = detectChunkFormatInDir(dimDir);
  if (fmt) return dimDir;
  return null;
}

// Fast bounded directory size estimator (caps file count to avoid blocking on giant worlds).
function estimateDirSize(dir, maxFiles = 2000) {
  let total = 0;
  let count = 0;
  let truncated = false;
  const walk = (d, depth) => {
    if (depth > 6 || count >= maxFiles) { truncated = true; return; }
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (count >= maxFiles) { truncated = true; return; }
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (e.name === 'datapacks' || e.name === 'playerdata' || e.name === 'players' || e.name === 'dimensions' || e.name === 'DIM-1' || e.name === 'DIM1') continue;
        walk(p, depth + 1);
      } else if (e.isFile()) {
        count++;
        try { total += fs.statSync(p).size; } catch {}
      }
    }
  };
  walk(dir, 0);
  return { sizeBytes: total, truncated };
}

function toRelPosix(root, abs) {
  return path.relative(root, abs).replace(/\\/g, '/');
}

function pushDimIfExists(out, seenRel, root, opts) {
  const { id, dimension, label, layout, absDir, topLevelDir } = opts;
  if (!absDir || !fs.existsSync(absDir)) return false;
  try {
    const lst = fs.lstatSync(absDir);
    if (lst.isSymbolicLink() || !lst.isDirectory()) return false;
  } catch { return false; }
  const relPath = toRelPosix(root, absDir);
  if (!relPath || relPath.startsWith('..') || seenRel.has(relPath)) return false;
  const regDir = resolveRegionDir(absDir);
  const chunkFormat = detectChunkFormatInDir(regDir);
  const hasLevelDat = fs.existsSync(path.join(absDir, 'level.dat'));
  if (!regDir && !hasLevelDat && !opts.allowEmpty) return false;
  seenRel.add(relPath);
  const sz = estimateDirSize(absDir);
  out.push({
    id,
    dimension,
    label,
    layout,
    relPath,
    topLevelDir: topLevelDir || relPath.split('/')[0],
    chunkFormat: chunkFormat || 'anvil',
    sizeBytes: sz.sizeBytes,
    sizeTruncated: sz.truncated,
    embedded: relPath.includes('/'),
  });
  return true;
}

/**
 * Inspect all world folders & dimensions for a server folder across old -> modern -> modded layouts.
 * Returns { container, worlds: string[], dimensions: Array<{id,dimension,label,layout,relPath,topLevelDir,chunkFormat,sizeBytes,embedded}> }.
 */
function detectWorldDimensions(root, levelName) {
  if (!root || !fs.existsSync(root)) {
    return { container: '', worlds: [], dimensions: [] };
  }
  const lvl = String(levelName || 'world').replace(/[\\/]/g, '').trim() || 'world';
  const container = detectWorldContainer(root);
  const searchBase = container ? path.join(root, container) : root;
  const relPrefix = container ? `${container}/` : '';

  const listDirs = (dir) => {
    try { return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); }
    catch { return []; }
  };

  const rootDirs = listDirs(root);
  const baseDirs = container && fs.existsSync(searchBase) ? listDirs(searchBase) : rootDirs;

  // 1. Top-level world folder candidates (preserving legacy server-files.js contract + world-container).
  const worldCandidates = new Set([
    lvl, `${lvl}_nether`, `${lvl}_the_end`,
    'world', 'world_nether', 'world_the_end',
  ]);
  const worldsSet = new Set();
  for (const name of rootDirs) {
    if (worldCandidates.has(name) || /_nether$|_the_end$/i.test(name)) worldsSet.add(name);
  }
  if (container && fs.existsSync(searchBase)) {
    for (const name of baseDirs) {
      if (worldCandidates.has(name) || /_nether$|_the_end$/i.test(name)) {
        worldsSet.add(`${relPrefix}${name}`);
      }
    }
  }

  // Primary world base directory
  const primaryAbs = fs.existsSync(path.join(searchBase, lvl))
    ? path.join(searchBase, lvl)
    : (fs.existsSync(path.join(root, lvl)) ? path.join(root, lvl)
      : (fs.existsSync(path.join(searchBase, 'world')) ? path.join(searchBase, 'world')
        : (fs.existsSync(path.join(root, 'world')) ? path.join(root, 'world') : null)));

  const dimensions = [];
  const seenRel = new Set();

  if (primaryAbs) {
    const primaryRel = toRelPosix(root, primaryAbs);
    const primaryTop = primaryRel;
    const primaryName = path.basename(primaryAbs);
    const parentAbs = path.dirname(primaryAbs);

    // Overworld: prefer canonical MC 26.2+ dimensions/minecraft/overworld, else classic <world>/
    const modernOver = path.join(primaryAbs, 'dimensions', 'minecraft', 'overworld');
    const addedModernOver = pushDimIfExists(dimensions, seenRel, root, {
      id: 'minecraft:overworld',
      dimension: 'overworld',
      label: 'Overworld',
      layout: 'modern-26',
      absDir: modernOver,
      topLevelDir: primaryTop,
    });
    if (!addedModernOver) {
      pushDimIfExists(dimensions, seenRel, root, {
        id: 'minecraft:overworld',
        dimension: 'overworld',
        label: 'Overworld',
        layout: 'classic',
        absDir: primaryAbs,
        topLevelDir: primaryTop,
        allowEmpty: true,
      });
    }

    const registerSecondaryDim = (meta, modernDir, splitDir, classicDir, splitSub) => {
      if (pushDimIfExists(dimensions, seenRel, root, { ...meta, layout: 'modern-26', absDir: modernDir, topLevelDir: primaryTop })) return;
      if (fs.existsSync(splitDir)) {
        const inner = path.join(splitDir, splitSub);
        pushDimIfExists(dimensions, seenRel, root, { ...meta, layout: 'split', absDir: fs.existsSync(inner) ? inner : splitDir, topLevelDir: toRelPosix(root, splitDir), allowEmpty: true });
      } else {
        pushDimIfExists(dimensions, seenRel, root, { ...meta, layout: 'classic-dim', absDir: classicDir, topLevelDir: primaryTop, allowEmpty: true });
      }
    };

    registerSecondaryDim(
      { id: 'minecraft:the_nether', dimension: 'nether', label: 'Nether' },
      path.join(primaryAbs, 'dimensions', 'minecraft', 'the_nether'),
      path.join(parentAbs, `${primaryName}_nether`),
      path.join(primaryAbs, 'DIM-1'),
      'DIM-1'
    );

    registerSecondaryDim(
      { id: 'minecraft:the_end', dimension: 'end', label: 'The End' },
      path.join(primaryAbs, 'dimensions', 'minecraft', 'the_end'),
      path.join(parentAbs, `${primaryName}_the_end`),
      path.join(primaryAbs, 'DIM1'),
      'DIM1'
    );

    // Custom modded / datapack dimensions under <world>/dimensions/<ns>/<name>
    const dimsRoot = path.join(primaryAbs, 'dimensions');
    if (fs.existsSync(dimsRoot)) {
      for (const ns of listDirs(dimsRoot)) {
        const nsDir = path.join(dimsRoot, ns);
        for (const dName of listDirs(nsDir)) {
          if (ns === 'minecraft' && ['overworld', 'the_nether', 'the_end'].includes(dName)) continue;
          pushDimIfExists(dimensions, seenRel, root, {
            id: `${ns}:${dName}`,
            dimension: 'custom',
            label: `${ns}:${dName}`,
            layout: 'custom',
            absDir: path.join(nsDir, dName),
            topLevelDir: primaryTop,
            allowEmpty: true,
          });
        }
      }
    }
  }

  // Also capture standalone split nether/end if primary folder was renamed or missing
  const pushStandaloneSplit = (w, meta, subName) => {
    const abs = path.join(root, w);
    const inner = path.join(abs, subName);
    pushDimIfExists(dimensions, seenRel, root, { ...meta, layout: 'split', absDir: fs.existsSync(inner) ? inner : abs, topLevelDir: w, allowEmpty: true });
  };
  for (const w of worldsSet) {
    if (/_nether$/i.test(w) && !dimensions.some(d => d.dimension === 'nether')) {
      pushStandaloneSplit(w, { id: 'minecraft:the_nether', dimension: 'nether', label: 'Nether' }, 'DIM-1');
    } else if (/_the_end$/i.test(w) && !dimensions.some(d => d.dimension === 'end')) {
      pushStandaloneSplit(w, { id: 'minecraft:the_end', dimension: 'end', label: 'The End' }, 'DIM1');
    }
  }

  return {
    container,
    worlds: [...worldsSet],
    dimensions,
  };
}

/**
 * Resolve archive target paths relative to `root` for backup creation.
 * - Full world backup: includes all detected world top-level dirs (including split Nether/End & world-container).
 * - Selected dimensions backup: includes exact dimension relPaths (plus level.dat if overworld selected).
 */
function resolveBackupTargets(root, levelName, selectedDimensions = null) {
  const info = detectWorldDimensions(root, levelName);
  if (!Array.isArray(selectedDimensions) || !selectedDimensions.length) {
    const targets = new Set(info.worlds);
    for (const d of info.dimensions) {
      if (d.topLevelDir) targets.add(d.topLevelDir);
    }
    return { targets: [...targets], dimensions: info.dimensions };
  }
  const want = new Set(selectedDimensions.map(s => String(s || '').toLowerCase().trim()).filter(Boolean));
  const matched = info.dimensions.filter(d =>
    want.has(d.dimension.toLowerCase()) || want.has(d.id.toLowerCase()) || want.has(d.relPath.toLowerCase())
  );
  const targets = new Set();
  for (const d of matched) {
    targets.add(d.layout === 'split' ? d.topLevelDir : d.relPath);
  }
  return { targets: [...targets], dimensions: matched };
}

module.exports = {
  detectWorldContainer,
  detectChunkFormatInDir,
  detectWorldDimensions,
  resolveBackupTargets,
};
