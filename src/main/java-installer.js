// Portable Adoptium JRE resolver, SHA-256 verified auto-installer, and Java IPC handlers.
// Extracted from settings-handlers.js for modularity; re-exported for backward compatibility.
const fs = require('fs');
const path = require('path');
const { dataDir, tempDir } = require('./data-dir.js');
const { loadSettings, saveSettings, redactSettingsForRenderer } = require('./settings.js');
const { detectJava, javaMajor, javaRuntimeOs, javaRuntimeExt, javaBinName } = require('./java.js');
const { requiredJavaForServer } = require('./server-java.js');
const { serverFiles } = require('./server-files.js');
const { download, json, marketplaceError } = require('./http.js');
const { findFileRecursive, verifyFileHash } = require('./fs-utils.js');
const platform = require('./platform');

let javaInstalling = false;

// Query Adoptium's /v3/assets metadata endpoint first for an authoritative SHA-256 checksum.
async function resolveAdoptiumAsset(major, osName, arch, jsonFn = json) {
  const metaUrl = `https://api.adoptium.net/v3/assets/latest/${encodeURIComponent(major)}/hotspot?architecture=${encodeURIComponent(arch)}&image_type=jre&os=${encodeURIComponent(osName)}&vendor=eclipse`;
  const data = await jsonFn(metaUrl);
  const pkg = Array.isArray(data) && data[0] && data[0].binary && data[0].binary.package;
  const link = pkg && typeof pkg.link === 'string' ? pkg.link.trim() : '';
  const checksum = pkg && typeof pkg.checksum === 'string' ? pkg.checksum.trim().toLowerCase() : '';
  if (!link || !/^[a-f0-9]{64}$/.test(checksum)) {
    throw new Error(`Could not retrieve a verified SHA-256 checksum for Java ${major} (${osName}/${arch}) from Adoptium.`);
  }
  return { url: link, sha256: checksum, size: Number(pkg.size) || 0 };
}

// Shared by the IPC handler and the MCP tool. Downloads a portable Adoptium JRE chosen from the
// server jar's requirement, verifies SHA-256, stages it, verifies the binary, then swaps it in.
async function autoInstallJava(ctx, requestedMajor) {
  if (javaInstalling) return { ok: false, error: 'A Java install is already in progress — check the Console tab.' };
  const reqNum = Number(requestedMajor);
  const explicitMajor = (Number.isInteger(reqNum) && reqNum >= 8 && reqNum <= 30) ? reqNum : null;
  const needed = explicitMajor || requiredJavaForServer(ctx.currentServerPath, serverFiles);
  const have = ctx.javaInfo?.ok ? javaMajor(ctx.javaInfo.version) : null;
  let managed = '';
  try { managed = String(loadSettings().javaPath || '').trim(); } catch {}
  if (managed && ctx.javaInfo?.ok && needed && have != null && have >= needed) {
    return { ok: false, error: 'Java is already set and meets this server\'s requirement — no need to install it again.' };
  }
  javaInstalling = true;
  let zipPath;
  try {
    const required = explicitMajor || requiredJavaForServer(ctx.currentServerPath, serverFiles);
    const major = required
      ? (required <= 8 ? 8 : required <= 11 ? 11 : required <= 17 ? 17 : required <= 21 ? 21 : 25)
      : 21;
    ctx.appendLog(`Downloading a portable Java ${major} runtime from Adoptium (Eclipse Temurin)…`, 'system');
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
    const osName = javaRuntimeOs(), ext = javaRuntimeExt(osName), binName = javaBinName(osName);
    const { url, sha256 } = await resolveAdoptiumAsset(major, osName, arch);
    zipPath = path.join(tempDir(), `observerlauncher-jre-${Date.now()}.${ext}`);
    await download(url, zipPath, (received, total) => ctx.send('java:progress', { received, total }), null, { maxBytes: 512 * 1024 * 1024 });
    const hashCheck = verifyFileHash(zipPath, { sha256 });
    if (!hashCheck.ok) {
      throw new Error(hashCheck.error || 'Java runtime archive failed SHA-256 checksum verification.');
    }
    const targetDir = path.join(dataDir(), `jre${major}`);
    const stagingDir = `${targetDir}.staging-${Date.now()}`;
    ctx.appendLog('Extracting Java runtime…', 'system');
    try {
      fs.mkdirSync(stagingDir, { recursive: true });
      const r = await platform.extractArchive(zipPath, stagingDir);
      if (!r.ok) throw new Error(r.error || 'Could not extract the Java runtime.');
      const stagedJava = findFileRecursive(stagingDir, binName);
      if (!stagedJava) throw new Error(`Java runtime was downloaded but ${binName} was not found after extracting.`);
      try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch {}
      fs.renameSync(stagingDir, targetDir);
    } catch (e) {
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
      throw e;
    }
    const javaExe = findFileRecursive(targetDir, binName);
    if (!javaExe) throw new Error(`Java runtime was downloaded but ${binName} was not found after extracting.`);
    const settings = loadSettings();
    settings.javaPath = javaExe;
    saveSettings(settings);
    ctx.javaInfo = await detectJava(javaExe);
    if (!ctx.javaInfo.ok) throw new Error('Java was installed but could not be verified — try setting the path manually.');
    ctx.appendLog(`Java ready: ${ctx.javaInfo.version} (${javaExe})`, 'system');
    return { ok: true, java: ctx.javaInfo, settings: redactSettingsForRenderer(settings) };
  } catch (error) {
    ctx.appendLog(`Java auto-install failed: ${error?.message || error}`, 'error');
    return marketplaceError(error);
  } finally {
    javaInstalling = false;
    try { if (zipPath) fs.rmSync(zipPath, { force: true }); } catch {}
  }
}

function registerJavaHandlers(ipcMain, ctx) {
  ipcMain.handle('java:auto-install', async (_, major) => autoInstallJava(ctx, major));

  ipcMain.handle('java:list', async () => {
    const out = [];
    try {
      const ud = dataDir();
      for (const major of [8, 11, 17, 21, 25]) {
        const dir = path.join(ud, `jre${major}`);
        if (!fs.existsSync(dir)) continue;
        const binName = javaBinName();
        const exe = findFileRecursive(dir, binName);
        if (!exe) continue;
        let version = null;
        try { const info = await detectJava(exe); if (info.ok) version = info.version; } catch {}
        out.push({ major, path: exe, version });
      }
    } catch {}
    return { ok: true, runtimes: out };
  });
}

module.exports = { registerJavaHandlers, autoInstallJava, resolveAdoptiumAsset };
