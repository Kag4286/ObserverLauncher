// src/main/horizon-prepare.js — Automation for Horizon Dedicated Server game resources
// Dynamically reads target MC version from research-lock.json (handles 26.3 -> 26.4.1+ seamlessly).
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { download, json } = require('./http.js');
const { dataDir } = require('./data-dir.js');
const { safeTarget, writeFileAtomic } = require('./fs-utils.js');
const { isOfficialHorizonUrl } = require('./adapters/horizon.js');

const HORIZON_FALLBACK_VERSION = '26.3';

// Required files verified by Horizon's engine::check_prepared (2026-12-21).
const REQUIRED_PREPARED_FILES = [
  'horizon-resources.json',
  'facts.json',
  'block-tags.json',
  'registries.json',
  'commands.json',
];

function readResearchLock(serverPath) {
  if (!serverPath) return null;
  try {
    const raw = fs.readFileSync(path.join(serverPath, 'research-lock.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readTargetMcVersion(serverPath) {
  const lock = readResearchLock(serverPath);
  const v = String(lock?.minecraft?.version || lock?.version || '').trim();
  return v || HORIZON_FALLBACK_VERSION;
}

async function resolveMojangManifestUrl(mcVersion) {
  try {
    const v2 = await json('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    const hit = (v2?.versions || []).find(e => e && e.id === mcVersion);
    if (hit?.url && isOfficialHorizonUrl(hit.url)) return hit.url;
  } catch {}
  return null;
}

function isPreparedResourceDir(dir) {
  if (!dir || !fs.existsSync(dir)) return false;
  try {
    for (const rel of REQUIRED_PREPARED_FILES) {
      const p = path.join(dir, rel);
      if (!fs.existsSync(p) || fs.statSync(p).size <= 0) return false;
    }
    const fontDir = path.join(dir, 'assets', 'minecraft', 'font');
    const texDir = path.join(dir, 'assets', 'minecraft', 'textures');
    if (!fs.existsSync(fontDir) || !fs.existsSync(texDir)) return false;
    if (!fs.readdirSync(fontDir).length || !fs.readdirSync(texDir).length) return false;
    return true;
  } catch {
    return false;
  }
}

function resolveConfiguredResourcesDir(serverPath) {
  if (!serverPath) return null;
  try {
    const tomlPath = path.join(serverPath, 'server.toml');
    if (!fs.existsSync(tomlPath)) return null;
    const { parseSimpleToml } = require('./horizon-config.js');
    const parsed = parseSimpleToml(fs.readFileSync(tomlPath, 'utf8'));
    const configured = String(parsed?.engine?.resources || '').trim();
    if (!configured) return null;
    return path.isAbsolute(configured) ? configured : path.resolve(serverPath, configured);
  } catch {
    return null;
  }
}

function hasHorizonResources(serverPath) {
  if (!serverPath) return false;
  const mcVer = readTargetMcVersion(serverPath);
  const candidates = [
    resolveConfiguredResourcesDir(serverPath),
    path.join(serverPath, 'resources'),
    path.join(serverPath, '.local', 'horizon-client', mcVer),
    path.join(os.homedir(), '.local', 'share', 'horizon', 'game-files', 'horizon-client', mcVer),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (isPreparedResourceDir(dir)) return true;
  }
  return false;
}

function getHorizonSharedCacheDir(mcVersion = HORIZON_FALLBACK_VERSION) {
  return path.join(dataDir(), 'cache', `horizon-resources-${mcVersion || HORIZON_FALLBACK_VERSION}`);
}

function getHorizonMinecraftCacheDir(mcVersion = HORIZON_FALLBACK_VERSION) {
  return path.join(dataDir(), 'cache', `horizon-minecraft-${mcVersion || HORIZON_FALLBACK_VERSION}`);
}

function findLocalMinecraftDir(mcVersion = HORIZON_FALLBACK_VERSION) {
  const ver = mcVersion || HORIZON_FALLBACK_VERSION;
  const home = os.homedir();
  const candidates = [];
  if (process.platform === 'win32') {
    const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    candidates.push(
      path.join(appdata, '.minecraft'),
      path.join(appdata, 'ATLauncher'),
      path.join(appdata, 'PrismLauncher'),
      path.join(home, 'curseforge', 'minecraft', 'Install')
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      path.join(home, 'Library', 'Application Support', 'minecraft'),
      path.join(home, 'Library', 'Application Support', 'ATLauncher'),
      path.join(home, 'Library', 'Application Support', 'PrismLauncher')
    );
  } else {
    candidates.push(
      path.join(home, '.minecraft'),
      path.join(home, '.local', 'share', 'ATLauncher'),
      path.join(home, '.local', 'share', 'PrismLauncher')
    );
  }

  for (const dir of candidates) {
    const verJson = path.join(dir, 'versions', ver, `${ver}.json`);
    const clientJar = path.join(dir, 'versions', ver, `${ver}.jar`);
    if (fs.existsSync(verJson) && fs.existsSync(clientJar)) return dir;
  }
  return null;
}

function fileMatchesSha1(filePath, expectedSha1) {
  const want = String(expectedSha1 || '').trim().toLowerCase();
  if (!want || !/^[a-f0-9]{40}$/.test(want)) return true;
  if (!filePath || !fs.existsSync(filePath)) return false;
  try {
    const got = crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex');
    return got === want;
  } catch {
    return false;
  }
}

async function downloadMissingGameFiles(mcCacheDir, onProgress, mcVersion = HORIZON_FALLBACK_VERSION) {
  const ver = mcVersion || HORIZON_FALLBACK_VERSION;
  fs.mkdirSync(mcCacheDir, { recursive: true });
  const verDir = path.join(mcCacheDir, 'versions', ver);
  fs.mkdirSync(verDir, { recursive: true });

  const manifestPath = path.join(verDir, `${ver}.json`);
  let manifest = null;
  if (fs.existsSync(manifestPath)) {
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch {}
  }
  if (!manifest) {
    onProgress?.(`Fetching Minecraft ${ver} version manifest...`);
    const manifestUrl = await resolveMojangManifestUrl(ver);
    if (!manifestUrl) throw new Error(`Could not resolve Mojang manifest URL for Minecraft ${ver}.`);
    manifest = await json(manifestUrl);
    writeFileAtomic(manifestPath, JSON.stringify(manifest, null, 2));
  }

  const clientPath = path.join(verDir, `${ver}.jar`);
  const clientSha1 = manifest?.downloads?.client?.sha1 || null;
  if (!fs.existsSync(clientPath) || fs.statSync(clientPath).size === 0 || (clientSha1 && !fileMatchesSha1(clientPath, clientSha1))) {
    const cUrl = manifest?.downloads?.client?.url;
    if (!cUrl || !isOfficialHorizonUrl(cUrl)) throw new Error('Invalid Mojang client download URL.');
    onProgress?.(`Downloading Minecraft ${ver} client JAR...`);
    await download(cUrl, clientPath, null, null, { maxBytes: 256 * 1024 * 1024 });
    if (clientSha1 && !fileMatchesSha1(clientPath, clientSha1)) {
      try { fs.rmSync(clientPath, { force: true }); } catch {}
      throw new Error(`Downloaded Minecraft ${ver} client JAR failed SHA-1 verification.`);
    }
  }

  const serverPath = path.join(mcCacheDir, 'server.jar');
  const serverSha1 = manifest?.downloads?.server?.sha1 || null;
  if (!fs.existsSync(serverPath) || fs.statSync(serverPath).size === 0 || (serverSha1 && !fileMatchesSha1(serverPath, serverSha1))) {
    const sUrl = manifest?.downloads?.server?.url;
    if (!sUrl || !isOfficialHorizonUrl(sUrl)) throw new Error('Invalid Mojang server download URL.');
    onProgress?.(`Downloading Minecraft ${ver} server JAR...`);
    await download(sUrl, serverPath, null, null, { maxBytes: 256 * 1024 * 1024 });
    if (serverSha1 && !fileMatchesSha1(serverPath, serverSha1)) {
      try { fs.rmSync(serverPath, { force: true }); } catch {}
      throw new Error(`Downloaded Minecraft ${ver} server JAR failed SHA-1 verification.`);
    }
  }

  const libDir = path.join(mcCacheDir, 'libraries');
  const libs = (manifest.libraries || []).filter(l => l.downloads && l.downloads.artifact && l.downloads.artifact.path && l.downloads.artifact.url);
  const missing = libs.filter(l => {
    const relPath = l.downloads.artifact.path.replace(/\//g, path.sep);
    const p = safeTarget(libDir, relPath);
    const sha1 = l.downloads.artifact.sha1 || null;
    return !p || !fs.existsSync(p) || fs.statSync(p).size === 0 || (sha1 && !fileMatchesSha1(p, sha1));
  });

  if (missing.length > 0) {
    onProgress?.(`Downloading ${missing.length} Minecraft libraries...`);
    let completed = libs.length - missing.length;
    const poolSize = 12;

    async function worker(items) {
      for (const item of items) {
        const relPath = item.downloads.artifact.path.replace(/\//g, path.sep);
        const dest = safeTarget(libDir, relPath);
        if (!dest) continue;
        if (!isOfficialHorizonUrl(item.downloads.artifact.url)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        await download(item.downloads.artifact.url, dest, null, null, { maxBytes: 128 * 1024 * 1024 });
        const libSha1 = item.downloads.artifact.sha1 || null;
        if (libSha1 && !fileMatchesSha1(dest, libSha1)) {
          try { fs.rmSync(dest, { force: true }); } catch {}
          throw new Error(`Downloaded library ${item.downloads.artifact.path} failed SHA-1 verification.`);
        }
        completed++;
        if (completed % 20 === 0 || completed === libs.length) {
          onProgress?.(`Downloading libraries (${completed}/${libs.length})...`);
        }
      }
    }

    const chunks = Array.from({ length: poolSize }, () => []);
    missing.forEach((lib, i) => chunks[i % poolSize].push(lib));
    await Promise.all(chunks.map(chunk => worker(chunk)));
  }

  return { mcDir: mcCacheDir, serverJar: serverPath };
}

function findJava25() {
  try {
    const launcherJre = path.join(dataDir(), 'jre25');
    const launcherBin = path.join(launcherJre, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    if (fs.existsSync(launcherBin)) return launcherJre;
  } catch {}
  if (process.env.JAVA_HOME) {
    const bin = path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    if (fs.existsSync(bin)) return process.env.JAVA_HOME;
  }
  if (process.platform === 'win32') {
    const standard = ['C:\\Program Files\\Java\\jdk-25', 'C:\\Program Files\\Eclipse Adoptium\\jdk-25', 'C:\\Program Files\\Microsoft\\jdk-25'];
    for (const p of standard) {
      if (fs.existsSync(path.join(p, 'bin', 'java.exe'))) return p;
    }
  }
  return null;
}

async function prepareHorizonServer(serverPath, onProgress = null, ctx = null) {
  if (!serverPath || !fs.existsSync(serverPath)) {
    return { ok: false, error: 'Invalid server folder path.' };
  }

  if (hasHorizonResources(serverPath)) {
    return { ok: true, cached: true };
  }

  const prepareBinName = process.platform === 'win32' ? 'horizon-prepare.exe' : 'horizon-prepare';
  const prepareBin = path.join(serverPath, prepareBinName);
  if (!fs.existsSync(prepareBin)) {
    return {
      ok: false,
      error: `horizon-prepare binary not found in "${serverPath}". Copy a prepared resources/ directory (or run "horizon-server import-resources <dir>") to start Horizon.`,
    };
  }
  if (process.platform !== 'win32') {
    try { fs.chmodSync(prepareBin, 0o755); } catch {}
  }

  const lockPath = path.join(serverPath, 'research-lock.json');
  if (!fs.existsSync(lockPath)) {
    try {
      const lockUrl = 'https://raw.githubusercontent.com/horizon-rust/horizon/main/research-lock.json';
      const lockData = await json(lockUrl);
      writeFileAtomic(lockPath, JSON.stringify(lockData, null, 2));
    } catch (e) {
      return {
        ok: false,
        error: `Missing research-lock.json and could not fetch it from github.com/horizon-rust/horizon (${e?.message || e}).`,
      };
    }
  }

  const mcVer = readTargetMcVersion(serverPath);
  const sharedCacheForVer = getHorizonSharedCacheDir(mcVer);
  if (isPreparedResourceDir(sharedCacheForVer)) {
    onProgress?.(`Deploying prepared Horizon resources (${mcVer}) from shared cache...`);
    const localTarget = path.join(serverPath, '.local', 'horizon-client', mcVer);
    const resTarget = path.join(serverPath, 'resources');
    fs.mkdirSync(path.dirname(localTarget), { recursive: true });
    fs.cpSync(sharedCacheForVer, localTarget, { recursive: true });
    fs.mkdirSync(resTarget, { recursive: true });
    fs.cpSync(sharedCacheForVer, resTarget, { recursive: true });
    return { ok: true, fromCache: true, mcVersion: mcVer };
  }

  let mcDir = findLocalMinecraftDir(mcVer);
  let serverJar = null;
  const cacheDir = getHorizonMinecraftCacheDir(mcVer);

  if (mcDir) {
    onProgress?.(`Found local Minecraft ${mcVer} installation at "${mcDir}". Checking server JAR...`);
    const localServer = path.join(serverPath, 'server.jar');
    const cacheServer = path.join(cacheDir, 'server.jar');
    if (fs.existsSync(localServer)) {
      serverJar = localServer;
    } else if (fs.existsSync(cacheServer)) {
      serverJar = cacheServer;
    } else {
      const dl = await downloadMissingGameFiles(cacheDir, onProgress, mcVer);
      serverJar = dl.serverJar;
    }
  } else {
    onProgress?.(`Downloading Minecraft ${mcVer} game assets & libraries for Horizon prepare...`);
    const dl = await downloadMissingGameFiles(cacheDir, onProgress, mcVer);
    mcDir = dl.mcDir;
    serverJar = dl.serverJar;
  }

  const javaHome = findJava25();
  const env = { ...process.env };
  if (javaHome) env.JAVA_HOME = javaHome;

  onProgress?.(`Running horizon-prepare for Minecraft ${mcVer}...`);
  if (ctx && typeof ctx.appendLog === 'function') {
    ctx.appendLog(`Starting horizon-prepare to generate resources for Minecraft ${mcVer} (requires Java 25)...`, 'system');
  }

  const outputResDir = path.join(serverPath, 'resources');
  const args = [
    '--prepare',
    '--minecraft-dir', mcDir,
    '--server-jar', serverJar,
    '--root', serverPath,
    '--output', outputResDir,
    '--progress', 'json',
  ];

  const exitCode = await new Promise((resolve) => {
    const proc = spawn(prepareBin, args, { cwd: serverPath, env, windowsHide: true });
    proc.stdout.on('data', d => {
      for (const rawLine of d.toString().split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        let display = line;
        if (line.startsWith('{')) {
          try {
            const ev = JSON.parse(line);
            display = ev.message || ev.stage || ev.step || line;
          } catch {}
        }
        onProgress?.(display);
        if (ctx && typeof ctx.appendLog === 'function') ctx.appendLog(display, 'system');
      }
    });
    proc.stderr.on('data', d => {
      const line = d.toString().trim();
      if (line && ctx && typeof ctx.appendLog === 'function') ctx.appendLog(line, 'stderr');
    });
    proc.on('close', code => resolve(code));
    proc.on('error', err => {
      if (ctx && typeof ctx.appendLog === 'function') ctx.appendLog(`horizon-prepare error: ${err.message}`, 'stderr');
      resolve(1);
    });
  });

  if (exitCode !== 0 && !hasHorizonResources(serverPath)) {
    return { ok: false, error: `horizon-prepare failed with exit code ${exitCode} (ensure Java 25 is installed). Check Console logs for details.` };
  }

  const generatedDir = isPreparedResourceDir(outputResDir)
    ? outputResDir
    : path.join(serverPath, '.local', 'horizon-client', mcVer);
  if (isPreparedResourceDir(generatedDir)) {
    try {
      fs.mkdirSync(sharedCacheForVer, { recursive: true });
      fs.cpSync(generatedDir, sharedCacheForVer, { recursive: true });
      if (generatedDir !== outputResDir) {
        fs.mkdirSync(outputResDir, { recursive: true });
        fs.cpSync(generatedDir, outputResDir, { recursive: true });
      }
    } catch {}
  }

  onProgress?.(`Horizon game resources (${mcVer}) prepared successfully.`);
  return { ok: true, mcVersion: mcVer };
}

module.exports = {
  REQUIRED_PREPARED_FILES,
  HORIZON_VERSION: HORIZON_FALLBACK_VERSION,
  readResearchLock,
  readTargetMcVersion,
  resolveMojangManifestUrl,
  isPreparedResourceDir,
  hasHorizonResources,
  getHorizonSharedCacheDir,
  getHorizonMinecraftCacheDir,
  findLocalMinecraftDir,
  fileMatchesSha1,
  downloadMissingGameFiles,
  prepareHorizonServer,
};
