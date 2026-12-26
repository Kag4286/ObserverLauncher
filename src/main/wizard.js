// Create-server wizard handlers (extracted from main.js — behaviour unchanged).
//
// Owns: wizard:versions/java-check/create. Forge/NeoForge run their installer,
// Spigot compiles via BuildTools (long-lived buildProcess tracked on ctx),
// everything else resolves through a per-software adapter then downloads.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { serverFiles } = require('./server-files.js');
const { json, download, marketplaceError, withTimeout } = require('./http.js');
const { requiredJavaForJar } = require('./java.js');
const { downloadFillProject, listFillVersions } = require('./adapters/papermc.js');
const mojang = require('./adapters/mojang.js');
const { mcFor, sortMcVersionsDesc } = require('./forge-versions.js');

const RESOLVERS = {
  vanilla: (v) => require('./adapters/vanilla.js').resolve(v),
  paper: (v) => downloadFillProject('paper', v),
  folia: (v) => downloadFillProject('folia', v),
  velocity: (v) => downloadFillProject('velocity', v),
  fabric: (v) => require('./adapters/fabric.js').resolve(v),
  purpur: (v) => require('./adapters/purpur.js').resolve(v),
  leaf: (v) => require('./adapters/leaf.js').resolve(v),
  pumpkin: (v) => require('./adapters/pumpkin.js').resolve(v),
  horizon: (v) => require('./adapters/horizon.js').resolve(v),
};

// 5.1.0: the wizard's server-download logic, extracted to MODULE scope so the create_instance MCP
// tool reuses it byte-for-byte (no-dup guard). The caller MUST run inside runInInstance for the
// TARGET instance and have set ctx.currentServerPath to the chosen folder.
async function createServerFiles(ctx, { software, version }) {
  try {
    if (ctx.serverProcess) return { ok: false, error: 'Stop the current server before using the wizard.' };
    if (ctx.buildProcess) return { ok: false, error: 'A build is already running for this folder — check the Console tab for progress.' };
    // DEFENSE (2.2.0): always resolve the folder from THIS instance's own settings, not just
    // ctx.currentServerPath. That accessor is per-instance, but if any earlier handler left it
    // stale we would otherwise check/download into the WRONG instance's folder (the reported
    // 'wizard sees another server's purpur.jar'). loadSettings() is the ACTIVE instance's flat
    // view, and this handler already runs inside runInInstance(ctx.inst()).
    let targetPath = ctx.currentServerPath;
    try { const s = require('./settings.js').loadSettingsFor(ctx.inst()); if (s && s.serverPath) targetPath = s.serverPath; } catch {}
    if (!targetPath) return { ok: false, error: 'Choose and apply an empty server folder first.' };
    ctx.currentServerPath = targetPath;
    fs.mkdirSync(targetPath, { recursive: true });
    const contents = fs.readdirSync(ctx.currentServerPath);
    // BUGFIX (2.2.0): a Forge/NeoForge INSTALLER jar (neoforge-<ver>-installer.jar) left behind by
    // a previous failed/retried install is NOT a server jar. The old check matched any '.jar', so
    // retrying in a folder that only holds the leftover installer wrongly failed with 'already
    // contains a server jar'. Ignore installer jars here.
    const serverJar = contents.find(x => /\.jar$/i.test(x) && !/-installer\.jar$/i.test(x));
    if (serverJar) return { ok: false, error: `This folder already contains a server jar (${serverJar}). Choose an empty folder to avoid overwriting it.` };
    const nativeBin = contents.find(x => /^(pumpkin|horizon-server)(\.exe)?$/i.test(x));
    if (nativeBin) return { ok: false, error: `This folder already contains a server binary (${nativeBin}). Choose an empty folder to avoid overwriting it.` };
    const targetVersion = version?.trim();
    const onProgress = (received, total) => ctx.send('wizard:progress', { received, total });
    // Cancellation: a single AbortController per wizard run; wizard:cancel aborts it.
    ctx.wizardAbort = new AbortController();
    const signal = ctx.wizardAbort.signal;

    if (software === 'forge' || software === 'neoforge') {
      const r = await require('./adapters/forge.js').install({ software, version: targetVersion, javaInfo: ctx.javaInfo, serverPath: ctx.currentServerPath, onProgress });
      return { ok: true, files: serverFiles(ctx.currentServerPath), name: r.name, version: r.version };
    }

    if (software === 'spigot') {
      if (!ctx.javaInfo?.ok) throw new Error('Java is required to run BuildTools. Set a valid Java path first.');
      const gitOk = await new Promise(res => require('child_process').execFile('git', ['--version'], { windowsHide: true }, (e) => res(!e)));
      if (!gitOk) throw new Error('Git is not installed or not on PATH — BuildTools needs Git to compile Spigot. Install Git from https://git-scm.com and try again.');
      // BuildTools COMPILES Spigot, so it needs a full JDK (javac), not just the JRE that runs
      // a server. Catch this here instead of failing minutes into the build.
      const javacOk = await new Promise(res => require('child_process').execFile(ctx.javaInfo.path.replace(/java(\.exe)?$/i, 'javac$1'), ['-version'], { windowsHide: true }, (e) => res(!e)));
      if (!javacOk) throw new Error('Spigot\'s BuildTools needs a full JDK (javac), but only a JRE was found. Install a JDK (e.g. Temurin or OpenJDK) and point Settings > Java at its bin folder, then try again.');
      const resolvedVersion = targetVersion || 'latest';
      await require('./adapters/spigot.js').fetchBuildTools(ctx.currentServerPath, onProgress);
      ctx.appendLog(`BuildTools started for Spigot ${resolvedVersion} — this compiles from source and can take several minutes. Requires Git to be installed.`, 'system');
      ctx.buildProcess = spawn(ctx.javaInfo.path, require('./adapters/spigot.js').spawnArgs(resolvedVersion), { cwd: ctx.currentServerPath, windowsHide: true });
      ctx.buildProcess.stdout.on('data', d => d.toString().split(/\r?\n/).filter(Boolean).forEach(x => ctx.appendLog(x, 'system')));
      ctx.buildProcess.stderr.on('data', d => d.toString().split(/\r?\n/).filter(Boolean).forEach(x => ctx.appendLog(x, 'system')));
      ctx.buildProcess.on('exit', code => {
        ctx.buildProcess = null;
        if (code === 0) ctx.appendLog('BuildTools finished — the Spigot server jar is ready in this folder.', 'system');
        else ctx.appendLog(`BuildTools exited with code ${code} — the Spigot build failed. Scroll up in this log for the real error (missing Git is the most common cause).`, 'error');
        ctx.send('wizard:build-done', { ok: code === 0, files: serverFiles(ctx.currentServerPath) });
      });
      ctx.buildProcess.on('error', error => {
        ctx.buildProcess = null;
        ctx.appendLog(`BuildTools could not be started: ${error.message}`, 'error');
        ctx.send('wizard:build-done', { ok: false, files: serverFiles(ctx.currentServerPath) });
      });
      return { ok: true, building: true, name: 'BuildTools (Spigot)', version: resolvedVersion };
    }


    const downloadWithMirrors = async (urls, fallbackUrl, dest, expectedSha256, label) => {
      const candidateUrls = (Array.isArray(urls) && urls.length) ? urls : [fallbackUrl];
      const partPath = `${dest}.part`;
      let dlErr = null;
      for (let i = 0; i < candidateUrls.length; i++) {
        if (signal && signal.aborted) {
          dlErr = new Error('Download cancelled.');
          break;
        }
        // Never resume a partial file fetched from a different mirror/URL.
        if (i > 0) {
          try { fs.rmSync(partPath, { force: true }); } catch {}
        }
        const dlUrl = candidateUrls[i];
        try {
          await download(dlUrl, dest, onProgress, signal, { maxBytes: 1024 * 1024 * 1024 });
          dlErr = null;
          break;
        } catch (err) {
          dlErr = err;
          if (signal && signal.aborted) break;
        }
      }
      if (dlErr) throw dlErr;
      if (expectedSha256) {
        const got = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
        if (got !== String(expectedSha256).toLowerCase()) {
          fs.rmSync(dest, { force: true });
          throw new Error(`Downloaded ${label} failed its SHA-256 checksum and was deleted.`);
        }
      }
    };

    if (software === 'pumpkin') {
      const resolved = await (RESOLVERS.pumpkin)(targetVersion);
      const { url, urls, name, version: resolvedVersion, sha256 } = resolved;
      const finalBin = path.join(ctx.currentServerPath, name);
      await downloadWithMirrors(urls, url, finalBin, sha256, 'Pumpkin binary');
      if (process.platform !== 'win32') {
        try { if (fs.existsSync(finalBin)) fs.chmodSync(finalBin, 0o755); } catch {}
      }
      const tomlPath = path.join(ctx.currentServerPath, 'pumpkin.toml');
      if (!fs.existsSync(tomlPath)) {
        const { getDefaultPumpkinToml } = require('./pumpkin-config.js');
        require('./fs-utils.js').writeFileAtomic(tomlPath, getDefaultPumpkinToml());
      }
      const eulaPath = path.join(ctx.currentServerPath, 'eula.txt');
      if (!fs.existsSync(eulaPath)) {
        require('./fs-utils.js').writeFileAtomic(eulaPath, '# Generated by Observer Launcher\neula=true\n');
      }
      return { ok: true, files: serverFiles(ctx.currentServerPath), name, version: resolvedVersion };
    }

    if (software === 'horizon') {
      const resolved = await (RESOLVERS.horizon)(targetVersion);
      const { url, urls, name, archiveName, version: resolvedVersion, sha256 } = resolved;
      const tempArchive = path.join(ctx.currentServerPath, archiveName || 'horizon-archive.zip');
      await downloadWithMirrors(urls, url, tempArchive, sha256, 'Horizon archive');
      const lowerArchive = String(archiveName || '').toLowerCase();
      if (lowerArchive.endsWith('.zip')) {
        const { inspectZipEntries, extractZipSafe } = require('./jar-reader.js');
        const entries = await inspectZipEntries(tempArchive);
        assertSafeArchiveEntries(entries.map(e => e.fileName), tempArchive);
        const ex = await extractZipSafe(tempArchive, ctx.currentServerPath);
        try { fs.rmSync(tempArchive, { force: true }); } catch {}
        if (!ex || !ex.ok) throw new Error((ex && ex.error) || 'Could not extract Horizon .zip archive.');
      } else if (lowerArchive.endsWith('.tar.gz') || lowerArchive.endsWith('.tgz')) {
        // Use `tar -tvzf` (verbose) so symlinks, hardlinks, FIFOs, and device nodes are caught
        // before extraction — `tar -tzf` only lists names and misses link-target escapes.
        const listRes = await new Promise(res => {
          require('child_process').execFile('tar', ['-tvzf', tempArchive], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
            if (err) return res({ ok: false, error: err.message });
            const lines = String(stdout || '').split(/\r?\n/).filter(Boolean);
            const names = [];
            for (const line of lines) {
              const mode = line[0];
              if (mode !== '-' && mode !== 'd') {
                return res({ ok: false, error: `Archive contains unsupported or unsafe entry type (${mode}): ${line}` });
              }
              if (/\s->\s|\slink to\s/i.test(line)) {
                return res({ ok: false, error: `Archive contains a link entry: ${line}` });
              }
              // Extract entry path after timestamp field (POSIX/GNU/bsdtar formats).
              const m = line.match(/^(?:\S+\s+){5,7}(?:\d{2}:\d{2}(?::\d{2})?\s+)?(.+)$/);
              const entryName = m ? m[1] : line;
              names.push(entryName);
            }
            res({ ok: true, entries: names });
          });
        });
        if (!listRes.ok) {
          try { fs.rmSync(tempArchive, { force: true }); } catch {}
          throw new Error(`Could not safely inspect Horizon .tar.gz archive: ${listRes.error}`);
        }
        assertSafeArchiveEntries(listRes.entries, tempArchive);
        const exRes = await new Promise(res => {
          require('child_process').execFile('tar', ['-xzf', tempArchive, '-C', ctx.currentServerPath], { windowsHide: true }, (err) => {
            res(err ? { ok: false, error: err.message } : { ok: true });
          });
        });
        try { fs.rmSync(tempArchive, { force: true }); } catch {}
        if (!exRes.ok) throw new Error(`Could not extract Horizon .tar.gz archive: ${exRes.error}`);
      } else {
        try { fs.rmSync(tempArchive, { force: true }); } catch {}
        throw new Error(`Unsupported Horizon archive format (${archiveName || 'unknown'}).`);
      }
      // Hoist binaries if archive extracted into a single top-level subfolder
      const finalBin = path.join(ctx.currentServerPath, name);
      if (!fs.existsSync(finalBin)) {
        const { findFileRecursive } = require('./fs-utils.js');
        const foundBin = findFileRecursive(ctx.currentServerPath, name.toLowerCase(), 3);
        if (foundBin && path.dirname(foundBin) !== ctx.currentServerPath) {
          const parentDir = path.dirname(foundBin);
          for (const entry of fs.readdirSync(parentDir)) {
            const src = path.join(parentDir, entry);
            const dst = path.join(ctx.currentServerPath, entry);
            if (!fs.existsSync(dst)) {
              try { fs.renameSync(src, dst); } catch { try { fs.cpSync(src, dst, { recursive: true }); } catch {} }
            }
          }
        }
      }
      if (process.platform !== 'win32') {
        for (const b of ['horizon-server', 'horizon-prepare', 'horizon-engine', 'horizon-client', 'horizon-ctl']) {
          const p = path.join(ctx.currentServerPath, b);
          try { if (fs.existsSync(p)) fs.chmodSync(p, 0o755); } catch {}
        }
      }
      const tomlPath = path.join(ctx.currentServerPath, 'server.toml');
      if (!fs.existsSync(tomlPath)) {
        const { getDefaultHorizonToml } = require('./horizon-config.js');
        require('./fs-utils.js').writeFileAtomic(tomlPath, getDefaultHorizonToml());
      }
      const eulaPath = path.join(ctx.currentServerPath, 'eula.txt');
      if (!fs.existsSync(eulaPath)) {
        require('./fs-utils.js').writeFileAtomic(eulaPath, '# Generated by Observer Launcher\neula=true\n');
      }
      try {
        const { prepareHorizonServer } = require('./horizon-prepare.js');
        ctx.appendLog('Horizon archive extracted — preparing Minecraft resources (requires Java 25 once)...', 'system');
        const prep = await prepareHorizonServer(ctx.currentServerPath, msg => {
          if (typeof msg === 'string') ctx.appendLog(msg, 'system');
        }, ctx);
        if (!prep.ok) {
          ctx.appendLog(`Horizon prepare deferred: ${prep.error} You can retry on Start or import resources/.`, 'system');
        }
      } catch {}
      return { ok: true, files: serverFiles(ctx.currentServerPath), name, version: resolvedVersion };
    }

    const resolver = RESOLVERS[software] || RESOLVERS.purpur;
    const { url, name, version: resolvedVersion, sha256 } = await resolver(targetVersion);
    const dest = path.join(ctx.currentServerPath, name);
    // Server software jars (vanilla/paper/purpur/leaf/fabric) are tens of MB; 1 GB is a generous
    // ceiling that still stops a hostile/redirected URL from filling the disk.
    await download(url, dest, onProgress, signal, { maxBytes: 1024 * 1024 * 1024 });
    if (sha256) {
      try {
        const got = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
        if (got !== String(sha256).toLowerCase()) { fs.rmSync(dest, { force: true }); throw new Error(`Downloaded ${name} failed its SHA-256 checksum and was deleted — check your connection and retry.`); }
      } catch (e) { if (String(e?.message || '').includes('checksum')) throw e; }
    }
    return { ok: true, files: serverFiles(ctx.currentServerPath), name, version: resolvedVersion };
  } catch (error) { ctx.buildProcess = null; return marketplaceError(error); }
  finally { ctx.wizardAbort = null; }
}

// Verify all archive entries before extracting so a tampered .zip or .tar.gz fails fast.
function assertSafeArchiveEntries(entries, tempArchive) {
  const { isSafeArchiveEntry } = require('./validate.js');
  const badEntry = (entries || []).find(e => !isSafeArchiveEntry(e));
  if (badEntry) {
    if (tempArchive) { try { fs.rmSync(tempArchive, { force: true }); } catch {} }
    throw new Error(`Archive contains an unsafe path ("${badEntry}") — extraction stopped for safety.`);
  }
}

function registerWizard(ipcMain, ctx) {
  ipcMain.handle('wizard:versions', async (_, software) => {
    try {
      const s = String(software || 'vanilla');
      if (s === 'vanilla') {
        const m = await json('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
        // BUGFIX: the v2 manifest labels each entry with `type`, NOT `version_type`. The wrong field
        // name made this filter return an EMPTY array for Vanilla, so the step-3 picker showed no
        // versions and every typed version read as 'not in the live list'. Read `type` instead.
        const v = m.versions.filter(x => x.type === 'release').map(x => x.id);
        // Fail loudly if the shape ever changes again instead of silently showing an empty picker.
        if (!v.length) throw new Error('Mojang returned no release versions - the version manifest shape may have changed.');
        return { ok: true, versions: v, latest: m.latest?.release || v[0] || null, raw: false };
      }
      if (s === 'paper' || s === 'folia' || s === 'velocity') {
        // 2.2.0 (option 1a): the newest version often only has ALPHA/BETA builds, so "Latest" must
        // resolve to the newest STABLE build, not versions[0]. Return per-version stability for the
        // picker (status) AND a stable `latest` so the default download always works.
        const { listFillVersionsWithStatus, resolveStableVersion } = require('./adapters/papermc.js');
        const v = await listFillVersions(s);
        let status = [];
        let stableLatest = null;
        try {
          status = await listFillVersionsWithStatus(s);
          stableLatest = status.find(x => x.stable)?.version || null;
          if (!stableLatest) { const r = await resolveStableVersion(s); stableLatest = r?.version || null; }
        } catch {}
        return { ok: true, versions: v, latest: stableLatest || v[0] || null, stableLatest, status, raw: false };
      }
      if (s === 'purpur') {
        const p = await json('https://api.purpurmc.org/v2/purpur');
        // Purpur exposes metadata.current — the version its authors consider current. Prefer it as
        // "Latest" rather than versions[last] (which can be a just-published version with no stable
        // build). Reverse to newest-first for the picker. Fail loudly if the shape ever changes.
        const v = [...(p.versions || [])].reverse();
        if (!v.length) throw new Error('Purpur returned no versions - its API shape may have changed.');
        const current = p.metadata && p.metadata.current ? String(p.metadata.current) : null;
        const latest = (current && v.includes(current)) ? current : v[0];
        return { ok: true, versions: v, latest, raw: false };
      }
      if (s === 'leaf') {
        const p = await json('https://api.leafmc.one/v2/projects/leaf');
        // Leaf's versions[] is NOT reliably ordered (an older 1.21.x can sit after a 26.x). Sort
        // numerically, newest first, so both the picker order and "Latest" are correct. Fail loudly
        // if the shape ever changes instead of silently showing an empty list.
        const v = sortMcVersionsDesc(p.versions || []);
        if (!v.length) throw new Error('Leaf returned no versions - its API shape may have changed.');
        return { ok: true, versions: v, latest: v[0], raw: false };
      }
      if (s === 'fabric') {
        const g = await json('https://meta.fabricmc.net/v2/versions/game');
        const v = g.filter(x => x.stable).map(x => x.version);
        return { ok: true, versions: v, latest: v[0] || null, raw: false };
      }
      if (s === 'forge' || s === 'neoforge') {
        const maven = s === 'neoforge' ? 'https://maven.neoforged.net/releases/net/neoforged/neoforge' : 'https://maven.minecraftforge.net/net/minecraftforge/forge';
        const { signal, cancel } = withTimeout(15000);
        const resp = await fetch(`${maven}/maven-metadata.xml`, { signal }).finally(cancel);
        if (!resp.ok) throw new Error(`${s === 'neoforge' ? 'NeoForge' : 'Forge'} maven returned HTTP ${resp.status}.`);
        const xml = await resp.text();
        // 2.2.0 FIX: the maven <latest> is frequently a -beta (NeoForge's is), and the list spans
        // EVERY MC version (1700+ entries), so "Latest" could install a beta for the wrong MC and
        // the installer would fail. Prefer the newest NON-prerelease; annotate each entry with its
        // MC version + stable flag so the version step can group/filter. A prerelease is any tag
        // with a hyphen (e.g. 26.3.0.16-beta).
        const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map(m => m[1]).reverse(); // newest first
        if (!all.length) throw new Error(`${s === 'neoforge' ? 'NeoForge' : 'Forge'} maven returned no versions - the metadata shape may have changed.`);
        // Pure helpers (src/main/forge-versions.js) so the MC-label mapping is unit-tested.
        const { isPrerelease, annotateVersions } = require('./forge-versions.js');
        const latest = all.find(v => !isPrerelease(v)) || all[0] || null;
        const versions = annotateVersions(all);
        return { ok: true, versions: all, latest, raw: true, annotated: versions };
      }
      if (s === 'pumpkin') {
        const { fetchVersions } = require('./adapters/pumpkin.js');
        const v = await fetchVersions();
        return { ok: true, versions: v, latest: v[0] || '0.3.0', raw: false };
      }
      if (s === 'horizon') {
        const { fetchVersions } = require('./adapters/horizon.js');
        const v = await fetchVersions();
        return { ok: true, versions: v, latest: v[0] || 'nightly', raw: false };
      }
      if (s === 'spigot') {
        const m = await json('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
        // Same `type` fix as the Vanilla branch above.
        const v = m.versions.filter(x => x.type === 'release').map(x => x.id);
        return { ok: true, versions: v, latest: 'latest', raw: false, note: 'BuildTools accepts any release Mojang publishes — very old ones may fail to compile.' };
      }
      return { ok: false, error: `Unknown software "${s}".` };
    } catch (error) { return { ok: false, error: error?.message || 'Could not load the version list.' }; }
  });

  ipcMain.handle('wizard:java-check', async (_, { software, version }) => {
    try {
      const v = String(version || '').trim();
      if (software === 'pumpkin' || software === 'horizon') return { ok: true, source: 'native', java: null, exact: true, native: true };
      if (!v || v === 'latest') return { ok: true, source: 'none', java: null, exact: false };
      // Velocity is a proxy, not a Minecraft version — its versions never appear in the Mojang
      // manifest. It needs Java 17 regardless of the proxy build (was: no Java row shown at all).
      if (software === 'velocity') return { ok: true, source: 'mapping', java: 17, exact: false };
      let mcId = v;
      if (software === 'forge' || software === 'neoforge') {
        // Use the SAME MC-label mapping as the wizard's MC-first picker (forge-versions.mcFor) so the
        // two can never drift. It handles Forge '1.21.1-52.0.1', NeoForge calendar '26.3.0.16' and the
        // older '21.1.251' form. The old inline regex turned a calendar build into '1.26' (not a real
        // MC id) and requiredJavaForJar then guessed Java 21 for a 26.x server that needs Java 25 —
        // a silently-wrong pre-start check that let the server crash with an obscure JVM error.
        mcId = mcFor(v) || null;
      }
      if (mcId) {
        const java = await mojang.javaVersionFor(mcId);
        if (java) return { ok: true, source: 'mojang', java, exact: mcId === v, mcId };
      }
      return { ok: true, source: 'mapping', java: requiredJavaForJar(mcId || v), exact: false };
    } catch (error) { return { ok: false, error: error?.message || 'Could not verify the Java requirement.' }; }
  });

  ipcMain.handle('wizard:create', async (_, args) => {
    // 2.2.0 CRITICAL: the renderer passes the TARGET instance id explicitly. The IPC proxy pins
    // ALS to whatever activeInstanceId was at dispatch time, which after a fresh Add-instance can
    // still be the PREVIOUS instance - so the folder check/download would otherwise run against the
    // wrong server (the reported 'wizard sees another server's purpur.jar' bug). Run explicitly in
    // the caller's instance.
    const runId = (args && args.instance) ? String(args.instance) : ctx.inst();
    return await ctx.runInInstance(runId, () => createServerFiles(ctx, args || {}));
  });

  // Cancel a wizard download in progress (the AbortController created in wizard:create).
  // ALSO kill a running BuildTools compile: the abort only stops the download, but Spigot's
  // BuildTools is a spawned Java process that would otherwise keep compiling (heavy CPU) after the
  // user pressed Cancel. Mirrors the quit-path killTree in app-lifecycle.js.
  ipcMain.handle('wizard:cancel', async () => {
    let stopped = false;
    if (ctx.buildProcess) {
      try { require('./kill.js').killTree(ctx.buildProcess.pid); } catch {}
      ctx.buildProcess = null;
      ctx.appendLog('BuildTools was cancelled — the Spigot build was stopped.', 'system');
      stopped = true;
    }
    if (ctx.wizardAbort) { try { ctx.wizardAbort.abort(); } catch {} stopped = true; }
    return stopped ? { ok: true } : { ok: false, error: 'No wizard download is running.' };
  });

  // D3 (v3.0.0): server templates for the wizard's template picker. PURE (src/main/templates.js) —
  // no I/O. Registered here so the channel also works headless (wizard.js is a headless module).
  ipcMain.handle('templates:list', async () => {
    try {
      const { listTemplates } = require('./templates.js');
      const { listUserTemplates } = require('./template-store.js');
      // v6.0.0 G5: built-in templates + the user's saved ones (user ones carry user:true).
      return { ok: true, templates: [...listTemplates(), ...listUserTemplates().map(t => ({ id: t.id, name: t.name, description: t.description, software: t.software, version: t.version, memoryGB: t.memoryGB, port: t.port, user: true }))] };
    } catch (error) { return { ok: false, error: error?.message || 'Could not load templates.' }; }
  });
  ipcMain.handle('templates:plan', async (_, id) => {
    try {
      const key = String(id || '');
      const { templatePlan } = require('./templates.js');
      // A user template resolves through the SAME planner as a built-in one.
      let tpl = null;
      if (key.startsWith('user-')) tpl = require('./template-store.js').findUserTemplate(key);
      const plan = tpl ? templatePlan(tpl) : templatePlan(key);
      if (!plan) return { ok: false, error: 'Unknown template.' };
      if (plan.ok === false) return { ok: false, error: (plan.errors || []).join(', ') };
      return { ok: true, plan };
    } catch (error) { return { ok: false, error: error?.message || 'Could not resolve the template.' }; }
  });
  // v6.0.0 G5: save the CURRENT server config as a user template.
  ipcMain.handle('templates:save', async (_, input) => {
    try { return require('./template-store.js').saveTemplate(input); }
    catch (error) { return { ok: false, error: error?.message || 'Could not save the template.' }; }
  });
  ipcMain.handle('templates:delete', async (_, id) => {
    try { return require('./template-store.js').deleteTemplate(id); }
    catch (error) { return { ok: false, error: error?.message || 'Could not delete the template.' }; }
  });
}

module.exports = { RESOLVERS, registerWizard, createServerFiles, assertSafeArchiveEntries };
