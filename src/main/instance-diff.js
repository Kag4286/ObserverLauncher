// instance-diff.js — Compare two server instances across Mods, Plugins, Datapacks, and Configs (v13.0.0 Pillar 1)
// Designed for Test vs Live SMP workflows before promoting updates.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { serverFiles } = require('./server-files.js');
const { diffLines } = require('./properties-history.js');
const { modIdFromFilename } = require('./mod-metadata.js');

const KEY_CONFIG_PATHS = [
  'server.properties',
  'config/paper-world-defaults.yml',
  'config/paper-global.yml',
  'purpur.yml',
  'spigot.yml',
  'bukkit.yml',
  'pumpkin.toml',
  'server.toml',
  'velocity.toml',
  'plugins/Geyser-Spigot/config.yml',
  'config/Geyser-Fabric/config.yml',
];

const SECRET_LINE_RE = /^(\s*(?:rcon\.password|query\.password|secret|forwarding-secret|token|api[-_]?key|password|webhook[-_]?url)\s*[:=]\s*)(.+)$/i;

function redactConfigText(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(SECRET_LINE_RE, '$1[REDACTED]'))
    .join('\n');
}

function quickSha1(filePath) {
  try {
    const h = crypto.createHash('sha1');
    h.update(fs.readFileSync(filePath));
    return h.digest('hex').slice(0, 12);
  } catch {
    return null;
  }
}

function scanJarFolder(dirPath) {
  const map = new Map();
  if (!dirPath || !fs.existsSync(dirPath)) return map;
  let entries = [];
  try { entries = fs.readdirSync(dirPath); } catch { return map; }
  for (const name of entries) {
    if (!/\.(jar|wasm)(\.disabled|\.deactivated)?$/i.test(name)) continue;
    const enabled = !/\.(disabled|deactivated)$/i.test(name);
    const cleanName = name.replace(/\.(disabled|deactivated)$/i, '');
    const id = String(modIdFromFilename(cleanName) || cleanName.replace(/\.(jar|wasm)$/i, '')).toLowerCase();
    const fp = path.join(dirPath, name);
    let size = 0;
    try { size = fs.statSync(fp).size; } catch {}
    map.set(id, { id, fileName: name, cleanName, enabled, size, sha1: quickSha1(fp) });
  }
  return map;
}

function scanDatapacksFolder(serverRoot) {
  const map = new Map();
  if (!serverRoot || !fs.existsSync(serverRoot)) return map;
  const info = serverFiles(serverRoot);
  const levelName = info.properties?.['level-name'] || 'world';
  const dpDir = path.join(serverRoot, levelName, 'datapacks');
  if (!fs.existsSync(dpDir)) return map;
  let entries = [];
  try { entries = fs.readdirSync(dpDir, { withFileTypes: true }); } catch { return map; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const enabled = !/\.disabled$/i.test(e.name);
    const cleanName = e.name.replace(/\.disabled$/i, '');
    const id = cleanName.replace(/\.zip$/i, '').toLowerCase();
    const fp = path.join(dpDir, e.name);
    const sha1 = e.isFile() ? quickSha1(fp) : (fs.existsSync(path.join(fp, 'pack.mcmeta')) ? quickSha1(path.join(fp, 'pack.mcmeta')) : null);
    map.set(id, { id, fileName: e.name, cleanName, enabled, kind: e.isDirectory() ? 'folder' : 'zip', sha1 });
  }
  return map;
}

function diffContentMaps(mapA, mapB) {
  const onlyInA = [];
  const onlyInB = [];
  const changed = [];
  let identical = 0;

  for (const [id, a] of mapA.entries()) {
    const b = mapB.get(id);
    if (!b) {
      onlyInA.push(a);
    } else if (a.fileName !== b.fileName || a.enabled !== b.enabled || (a.sha1 && b.sha1 && a.sha1 !== b.sha1)) {
      changed.push({ id, a, b });
    } else {
      identical += 1;
    }
  }
  for (const [id, b] of mapB.entries()) {
    if (!mapA.has(id)) onlyInB.push(b);
  }
  onlyInA.sort((x, y) => x.id.localeCompare(y.id));
  onlyInB.sort((x, y) => x.id.localeCompare(y.id));
  changed.sort((x, y) => x.id.localeCompare(y.id));
  return { onlyInA, onlyInB, changed, identical };
}

function diffKeyConfigs(dirA, dirB) {
  const configs = [];
  for (const rel of KEY_CONFIG_PATHS) {
    const fpA = path.join(dirA, rel);
    const fpB = path.join(dirB, rel);
    const hasA = fs.existsSync(fpA);
    const hasB = fs.existsSync(fpB);
    if (!hasA && !hasB) continue;

    const textA = hasA ? redactConfigText(fs.readFileSync(fpA, 'utf8')) : '';
    const textB = hasB ? redactConfigText(fs.readFileSync(fpB, 'utf8')) : '';
    if (hasA && hasB && textA === textB) {
      configs.push({ rel, status: 'identical', added: 0, removed: 0, lines: [] });
      continue;
    }
    const diff = diffLines(textA, textB);
    const status = !hasA ? 'onlyInB' : !hasB ? 'onlyInA' : 'modified';
    // Keep changed lines + 1 line of context around them for crisp UI display
    const compact = [];
    for (let i = 0; i < diff.lines.length; i++) {
      const l = diff.lines[i];
      const nearChange = l.type !== ' ' ||
        (i > 0 && diff.lines[i - 1].type !== ' ') ||
        (i + 1 < diff.lines.length && diff.lines[i + 1].type !== ' ');
      if (nearChange) compact.push(l);
    }
    configs.push({
      rel,
      status,
      added: diff.added,
      removed: diff.removed,
      lines: compact.slice(0, 200),
      truncated: compact.length > 200 || diff.truncated,
    });
  }
  return configs;
}

/**
 * Compare two server instance directories across Mods, Plugins, Datapacks, and Key Configs.
 */
function diffInstances(dirA, dirB, { labelA = 'Instance A', labelB = 'Instance B' } = {}) {
  if (!dirA || !fs.existsSync(dirA)) return { ok: false, error: `Folder not found for ${labelA}.` };
  if (!dirB || !fs.existsSync(dirB)) return { ok: false, error: `Folder not found for ${labelB}.` };

  const mods = diffContentMaps(scanJarFolder(path.join(dirA, 'mods')), scanJarFolder(path.join(dirB, 'mods')));
  const plugins = diffContentMaps(scanJarFolder(path.join(dirA, 'plugins')), scanJarFolder(path.join(dirB, 'plugins')));
  const datapacks = diffContentMaps(scanDatapacksFolder(dirA), scanDatapacksFolder(dirB));
  const configs = diffKeyConfigs(dirA, dirB);
  const configChanges = configs.filter(c => c.status !== 'identical').length;

  return {
    ok: true,
    labelA,
    labelB,
    mods,
    plugins,
    datapacks,
    configs,
    summary: {
      modsDiff: mods.onlyInA.length + mods.onlyInB.length + mods.changed.length,
      pluginsDiff: plugins.onlyInA.length + plugins.onlyInB.length + plugins.changed.length,
      datapacksDiff: datapacks.onlyInA.length + datapacks.onlyInB.length + datapacks.changed.length,
      configsDiff: configChanges,
    },
  };
}

module.exports = { diffInstances, diffKeyConfigs, redactConfigText, KEY_CONFIG_PATHS };
