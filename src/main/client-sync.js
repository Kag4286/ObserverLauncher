// client-sync.js — 1-Click Client .mrpack Export & servers.dat NBT builder (v13.0.0 Pillar 1)
// Exports a ready-to-play client Modrinth modpack (.mrpack) for Prism Launcher / Modrinth App:
// - Auto-excludes server-only mods (environment === 'server', plugin jars, well-known server-only IDs)
// - Resolves tracked Modrinth mods into modrinth.index.json (lightweight online downloads)
// - Bundles local/CurseForge client/both JARs into client-overrides/mods/ with size warning
// - Auto-generates uncompressed NBT client-overrides/servers.dat (Playit/LAN IP + server name)
// - Optionally bundles the server's active custom resource pack into client-overrides/resourcepacks/
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const nbt = require('prismarine-nbt');
const yazl = require('yazl');
const { serverFiles } = require('./server-files.js');
const { readJsonList, safeTarget } = require('./fs-utils.js');
const { readJarEntry } = require('./jar-read.js');
const { classifyJar } = require('./mod-metadata.js');

const LARGE_LOCAL_BYTES = 25 * 1024 * 1024; // 25 MB warning threshold for bundled local jars

const KNOWN_SERVER_ONLY_IDS = new Set([
  'spark', 'chunky', 'luckperms', 'fabrictailor', 'skinsrestorer', 'skinrestorer',
  'servercore', 'krypton', 'c2me', 'scalablelux', 'starlight', 'ledger', 'bluemap',
  'dynmap', 'squaremap', 'tabtps', 'viewdistancefix', 'servux', 'vanish', 'banhammer',
  'styledchat', 'styledplayerlist', 'simplebackups', 'ftbbackups', 'backups',
  'essentialx', 'worldguard', 'coreprotect', 'discordsrv', 'geyser', 'floodgate',
]);

/**
 * Build Minecraft uncompressed big-endian NBT `servers.dat` buffer.
 * Prism Launcher & Modrinth App extract `client-overrides/servers.dat` directly into `.minecraft/`.
 */
function buildServersDatBuffer({ name = 'Minecraft Server', ip = 'localhost:25565', acceptTextures = 1 } = {}) {
  const cleanName = String(name || 'Minecraft Server').trim().slice(0, 80) || 'Minecraft Server';
  const cleanIp = String(ip || 'localhost:25565').trim().slice(0, 200);
  if (!cleanIp) return null;
  const accept = acceptTextures === 0 ? 0 : 1;
  return nbt.writeUncompressed({
    type: 'compound',
    name: '',
    value: {
      servers: {
        type: 'list',
        value: {
          type: 'compound',
          value: [
            {
              name: { type: 'string', value: cleanName },
              ip: { type: 'string', value: cleanIp },
              acceptTextures: { type: 'byte', value: accept },
            },
          ],
        },
      },
    },
  }, 'big');
}

function shaFile(filePath, algo) {
  const h = crypto.createHash(algo);
  h.update(fs.readFileSync(filePath));
  return h.digest('hex');
}

function classifyModForClient(jarPath, fileName, manifestEntry) {
  // 1. Check Modrinth manifest side metadata when available (marketplace stores env.{client,server})
  if (manifestEntry) {
    const cs = String(manifestEntry.env?.client || manifestEntry.clientSide || manifestEntry.client_side || '').toLowerCase();
    const ss = String(manifestEntry.env?.server || manifestEntry.serverSide || manifestEntry.server_side || '').toLowerCase();
    if (cs === 'unsupported' && ss !== 'unsupported') {
      return { include: false, reason: 'server-only (manifest)', modId: manifestEntry.slug || fileName };
    }
  }

  // 2. Inspect JAR internal metadata (fabric.mod.json, quilt.mod.json, mods.toml, plugin.yml)
  let meta = null;
  try {
    meta = classifyJar((entryName) => readJarEntry(jarPath, entryName), fileName);
  } catch {}

  const modId = String(meta?.modId || manifestEntry?.slug || fileName.replace(/\.jar$/i, '')).toLowerCase();
  if (meta?.env === 'server-only' || meta?.env === 'server') {
    return { include: false, reason: 'server-only (jar metadata)', modId, name: meta.name || modId };
  }
  if (meta?.loader === 'bukkit' || meta?.loader === 'spigot' || meta?.loader === 'paper') {
    return { include: false, reason: 'server plugin', modId, name: meta.name || modId };
  }
  if (KNOWN_SERVER_ONLY_IDS.has(modId)) {
    return { include: false, reason: 'server-only utility', modId, name: meta?.name || modId };
  }

  return { include: true, reason: meta?.env || 'both', modId, name: meta?.name || modId };
}

function findBundledResourcePack(serverRoot, settings = {}) {
  const candidates = [];
  if (settings.resourcePackPath && fs.existsSync(settings.resourcePackPath)) {
    candidates.push(settings.resourcePackPath);
  }
  const builtPack = path.join(serverRoot, 'observerlauncher-resource-pack.zip');
  if (fs.existsSync(builtPack)) candidates.push(builtPack);
  const rpDir = path.join(serverRoot, 'resourcepacks');
  if (fs.existsSync(rpDir)) {
    try {
      for (const f of fs.readdirSync(rpDir)) {
        if (/\.zip$/i.test(f)) candidates.push(path.join(rpDir, f));
      }
    } catch {}
  }
  for (const p of candidates) {
    try {
      const st = fs.statSync(p);
      if (st.isFile() && st.size > 0 && st.size <= 150 * 1024 * 1024) {
        return { path: p, name: path.basename(p), size: st.size };
      }
    } catch {}
  }
  return null;
}

/**
 * Dry-run preview of what will go into a Client `.mrpack` export.
 * Safe, read-only, deterministic.
 */
function planClientMrpack(serverRoot, { settings = {}, dependenciesForFn } = {}) {
  if (!serverRoot || !fs.existsSync(serverRoot)) {
    return { ok: false, error: 'Choose a valid server folder first.' };
  }
  const server = serverFiles(serverRoot);
  const manifest = readJsonList(serverRoot, 'observerlauncher-manifest.json');
  const manifestByFile = new Map();
  for (const m of manifest) {
    if (m && m.fileName) manifestByFile.set(String(m.fileName).toLowerCase(), m);
  }

  const modsDir = path.join(serverRoot, 'mods');
  const modrinthMods = [];
  const localMods = [];
  const excludedMods = [];
  let bundledLocalBytes = 0;

  if (fs.existsSync(modsDir)) {
    let entries = [];
    try { entries = fs.readdirSync(modsDir); } catch {}
    for (const fileName of entries.sort()) {
      if (!/\.jar$/i.test(fileName)) continue; // skips .jar.disabled automatically
      const fullPath = safeTarget(modsDir, fileName);
      if (!fullPath) continue;
      let st;
      try { st = fs.statSync(fullPath); } catch { continue; }
      if (!st.isFile()) continue;

      const mEntry = manifestByFile.get(fileName.toLowerCase()) || null;
      const cls = classifyModForClient(fullPath, fileName, mEntry);
      if (!cls.include) {
        excludedMods.push({ fileName, modId: cls.modId, name: cls.name || fileName, reason: cls.reason });
        continue;
      }

      const remoteUrl = (mEntry && (mEntry.sourceUrl || mEntry.url)) || '';
      const hasRemoteUrl = typeof remoteUrl === 'string' && /^https:\/\/cdn\.modrinth\.com\//i.test(remoteUrl);
      if (hasRemoteUrl) {
        modrinthMods.push({
          fileName,
          modId: cls.modId,
          name: mEntry.title || cls.name || fileName,
          url: remoteUrl,
          size: st.size,
          fullPath,
          sha1: mEntry.sha1 || null,
          sha512: mEntry.sha512 || null,
        });
      } else {
        bundledLocalBytes += st.size;
        localMods.push({
          fileName,
          modId: cls.modId,
          name: cls.name || fileName,
          size: st.size,
          fullPath,
          source: mEntry?.source || 'local',
        });
      }
    }
  }

  const deps = typeof dependenciesForFn === 'function' ? dependenciesForFn(server) : {};
  const folderName = path.basename(serverRoot) || 'Minecraft Server';
  const defaultIp = settings.playitAddress || settings.tunnelAddress || `localhost:${server.properties?.['server-port'] || 25565}`;
  const resourcePack = findBundledResourcePack(serverRoot, settings);

  return {
    ok: true,
    packName: settings.name || folderName,
    defaultServerName: settings.name || folderName,
    defaultServerIp: defaultIp,
    dependencies: deps,
    modrinthMods: modrinthMods.map(({ fullPath, ...rest }) => rest),
    localMods: localMods.map(({ fullPath, ...rest }) => rest),
    excludedMods,
    bundledLocalBytes,
    largePackWarning: bundledLocalBytes > LARGE_LOCAL_BYTES,
    resourcePack: resourcePack ? { name: resourcePack.name, size: resourcePack.size } : null,
    _internal: { modrinthMods, localMods, resourcePack },
  };
}

/**
 * Build and write the Client `.mrpack` archive directly using streaming `yazl`.
 */
async function exportClientMrpack(serverRoot, destPath, opts = {}) {
  const plan = planClientMrpack(serverRoot, opts);
  if (!plan.ok) return plan;

  const packName = String(opts.packName || plan.packName || 'ObserverLauncher Client Pack').trim();
  const serverName = String(opts.serverName || plan.defaultServerName || packName).trim();
  const serverIp = String(opts.serverIp ?? plan.defaultServerIp ?? '').trim();
  const includeServersDat = opts.includeServersDat !== false && Boolean(serverIp);
  const includeResourcePack = opts.includeResourcePack !== false && Boolean(plan._internal.resourcePack);
  const includeLocalMods = opts.includeLocalMods !== false;

  // Build modrinth.index.json file entries with verified hashes
  const indexFiles = [];
  for (const mod of plan._internal.modrinthMods) {
    const sha1 = mod.sha1 || shaFile(mod.fullPath, 'sha1');
    const sha512 = mod.sha512 || shaFile(mod.fullPath, 'sha512');
    indexFiles.push({
      path: `mods/${mod.fileName}`,
      hashes: { sha1, sha512 },
      env: { client: 'required', server: 'optional' },
      downloads: [mod.url],
      fileSize: mod.size,
    });
  }

  const indexJson = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: `${packName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}-${Date.now()}`,
    name: packName,
    summary: `Client sync pack exported from ObserverLauncher (${indexFiles.length} Modrinth + ${includeLocalMods ? plan._internal.localMods.length : 0} local mods).`,
    files: indexFiles,
    dependencies: plan.dependencies,
  };

  await new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    zip.addBuffer(Buffer.from(JSON.stringify(indexJson, null, 2), 'utf8'), 'modrinth.index.json');

    if (includeServersDat) {
      const sdat = buildServersDatBuffer({ name: serverName, ip: serverIp, acceptTextures: 1 });
      if (sdat) zip.addBuffer(sdat, 'client-overrides/servers.dat');
    }

    if (includeLocalMods) {
      for (const lm of plan._internal.localMods) {
        zip.addFile(lm.fullPath, `client-overrides/mods/${lm.fileName}`);
      }
    }

    if (includeResourcePack && plan._internal.resourcePack) {
      const rp = plan._internal.resourcePack;
      zip.addFile(rp.path, `client-overrides/resourcepacks/${rp.name}`);
    }

    const out = fs.createWriteStream(destPath);
    zip.outputStream.pipe(out);
    out.on('close', resolve);
    out.on('error', reject);
    zip.end();
  });

  const finalSize = fs.existsSync(destPath) ? fs.statSync(destPath).size : 0;
  return {
    ok: true,
    path: destPath,
    size: finalSize,
    modrinthCount: indexFiles.length,
    localBundledCount: includeLocalMods ? plan._internal.localMods.length : 0,
    excludedCount: plan.excludedMods.length,
    includedServersDat: includeServersDat,
    includedResourcePack: includeResourcePack,
  };
}

module.exports = {
  buildServersDatBuffer,
  classifyModForClient,
  planClientMrpack,
  exportClientMrpack,
  KNOWN_SERVER_ONLY_IDS,
  LARGE_LOCAL_BYTES,
};
