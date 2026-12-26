// Content / properties / editor / worldmap handlers (extracted from main.js).
const fs = require('fs');
const path = require('path');
// B1 (v3.0.0): no top-level electron require (throws in plain Node). `dialog`/`shell` are
// required LAZILY inside the two GUI-only handlers that use them (files:open, content:import).
const { serverFiles, emptyServerFiles, buildPropertiesContent } = require('./server-files.js');
const { requiredJavaForServer } = require('./server-java.js');
const { writeFileAtomic, safeTarget } = require('./fs-utils.js');
const editor = require('./editor.js');
const worldmap = require('./worldmap.js');
const worldmapWorker = require('./worldmap-worker.js');
const resourcePack = require('./resource-pack.js');
const worldOps = require('./world-ops.js');
const waypointSync = require('./waypoint-sync.js');

function resolveActiveConfigFile(serverPath) {
  const info = serverFiles(serverPath);
  const sw = String(info.target?.software || '').toLowerCase();
  if (sw === 'velocity' || info.configFile === 'velocity.toml') {
    return { kind: 'proxy', fileName: 'velocity.toml', filePath: path.join(serverPath, 'velocity.toml') };
  }
  if (sw === 'horizon' || info.hasHorizonConfig || /horizon/i.test(info.nativeBinary || '')) {
    return { kind: 'horizon', fileName: 'server.toml', filePath: path.join(serverPath, 'server.toml') };
  }
  if (sw === 'pumpkin' || info.hasPumpkinConfig || /pumpkin/i.test(info.nativeBinary || '')) {
    const { resolvePumpkinTomlPath } = require('./pumpkin-config.js');
    const p = resolvePumpkinTomlPath(serverPath);
    return { kind: 'pumpkin', fileName: p.fileName, filePath: p.path };
  }
  return { kind: 'java', fileName: 'server.properties', filePath: path.join(serverPath, 'server.properties') };
}

function syncHorizonToml(serverPath, props, createIfMissing) {
  const tomlPath = path.join(serverPath, 'server.toml');
  const exists = fs.existsSync(tomlPath);
  if (!createIfMissing && !exists) return;
  const { syncPropertiesToToml } = require('./horizon-config.js');
  const existing = exists ? fs.readFileSync(tomlPath, 'utf8') : '';
  const updated = syncPropertiesToToml(existing, props || {});
  writeFileAtomic(tomlPath, updated);
}

function syncPumpkinToml(serverPath, props, createIfMissing) {
  const { resolvePumpkinTomlPath, syncPropertiesToPumpkinToml } = require('./pumpkin-config.js');
  const pInfo = resolvePumpkinTomlPath(serverPath);
  if (!pInfo || (!createIfMissing && !pInfo.exists)) return;
  const existing = pInfo.exists ? fs.readFileSync(pInfo.path, 'utf8') : '';
  const updated = syncPropertiesToPumpkinToml(existing, props || {});
  writeFileAtomic(pInfo.path, updated);
}

function snapshotActiveConfig(ctx, cfg) {
  const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
  try {
    if (cfg && fs.existsSync(cfg.filePath)) {
      require('./properties-history.js').recordSnapshot(instId, fs.readFileSync(cfg.filePath, 'utf8'));
    }
  } catch {}
}

function registerContent(ipcMain, ctx) {
  ipcMain.handle('files:get', async () => {
    try {
      const files = serverFiles(ctx.currentServerPath);
      return { ok: true, files, javaRequired: requiredJavaForServer(ctx.currentServerPath, serverFiles) || null };
    } catch (error) {
      return { ok: true, files: emptyServerFiles(), javaRequired: null };
    }
  });

  // SECURITY (v9.0.3): only open directories and safe non-executable document/image types directly
  // via shell.openPath(); for any executable or unknown file (.bat, .exe, .cmd, .sh, .ps1, .jar),
  // reveal it in the OS file manager so IPC can never trigger arbitrary OS execution.
  const SAFE_OPEN_EXTS = new Set(['.txt', '.log', '.json', '.yml', '.yaml', '.toml', '.properties', '.cfg', '.conf', '.md', '.csv', '.png', '.jpg', '.jpeg', '.webp']);
  ipcMain.handle('files:open', async (_, relative) => {
    const target = safeTarget(ctx.currentServerPath, relative);
    if (target && fs.existsSync(target)) {
      const { shell } = require('electron'); // GUI-only: opens a folder or safe file
      let isDir = false;
      let isLink = false;
      let openPathTarget = target;
      try {
        const lst = fs.lstatSync(target);
        isLink = lst.isSymbolicLink();
        const st = isLink ? fs.statSync(target) : lst;
        isDir = st.isDirectory();
        if (isLink) openPathTarget = fs.realpathSync(target);
      } catch {}
      const ext = path.extname(openPathTarget).toLowerCase();
      if (!isLink && (isDir || SAFE_OPEN_EXTS.has(ext))) await shell.openPath(target);
      else shell.showItemInFolder(target);
    }
    return true;
  });

  // v4.0.0 UX: reveal a file/dir IN the OS file manager (Explorer/Finder highlights it).
  // Unlike files:open (which launches the default app for a file), this shows the containing
  // folder with the item selected — the natural "where is this on disk?" action. Path is
  // confined to the server root via safeTarget; a plain folder opens directly.
  ipcMain.handle('files:reveal', async (_, relative) => {
    const target = safeTarget(ctx.currentServerPath, relative);
    if (!target || !fs.existsSync(target)) return { ok: false };
    try {
      const { shell } = require('electron'); // GUI-only
      if (fs.statSync(target).isDirectory()) await shell.openPath(target);
      else shell.showItemInFolder(target);
      return { ok: true };
    } catch { return { ok: false }; }
  });

  ipcMain.handle('properties:save', async (_, props) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    // SECURITY: cap the total size so a runaway/oversized payload can't write a huge file.
    let total = 0;
    for (const [k, v] of Object.entries(props || {})) total += String(k).length + String(v).length;
    if (total > 1024 * 1024) return { ok: false, error: 'Properties payload is too large (max 1 MB).' };
    try {
      const cfg = resolveActiveConfigFile(ctx.currentServerPath);
      snapshotActiveConfig(ctx, cfg);
      if (cfg.kind === 'horizon') {
        syncHorizonToml(ctx.currentServerPath, props, true);
      } else if (cfg.kind === 'pumpkin') {
        syncPumpkinToml(ctx.currentServerPath, props, true);
      } else {
        writeFileAtomic(cfg.filePath, buildPropertiesContent(ctx.currentServerPath, props));
      }
      return { ok: true, files: serverFiles(ctx.currentServerPath) };
    } catch (e) {
      return { ok: false, error: e?.message || 'Could not save server properties.' };
    }
  });

  // v6.0.0 G2: list / view / diff / restore config snapshots for the active instance (all engines).
  const resolveSnapshot = t => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const h = require('./properties-history.js');
    const id = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
    const snap = h.getSnapshot(id, t);
    if (!snap.ok) return snap;
    return { ok: true, h, id, snap, cfg: resolveActiveConfigFile(ctx.currentServerPath) };
  };
  ipcMain.handle('properties:history', async () => {
    try { return { ok: true, snapshots: require('./properties-history.js').listSnapshots(typeof ctx.inst === 'function' ? ctx.inst() : 'default') }; }
    catch (e) { return { ok: false, error: e?.message || 'Could not read history.' }; }
  });
  ipcMain.handle('properties:diff', async (_, t) => {
    try {
      const r = resolveSnapshot(t);
      if (!r.ok) return r;
      let cur = ''; try { cur = fs.readFileSync(r.cfg.filePath, 'utf8'); } catch {}
      return { ok: true, diff: r.h.diffLines(r.snap.content, cur) };
    } catch (e) { return { ok: false, error: e?.message || 'Could not diff.' }; }
  });
  ipcMain.handle('properties:restore', async (_, t) => {
    try {
      const r = resolveSnapshot(t);
      if (!r.ok) return r;
      // Snapshot the CURRENT file first so the restore itself is reversible.
      try { if (fs.existsSync(r.cfg.filePath)) r.h.recordSnapshot(r.id, fs.readFileSync(r.cfg.filePath, 'utf8')); } catch {}
      writeFileAtomic(r.cfg.filePath, r.snap.content);
      return { ok: true, files: serverFiles(ctx.currentServerPath) };
    } catch (e) { return { ok: false, error: e?.message || 'Could not restore.' }; }
  });

  const loadProxyConfig = () => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const mod = require('./proxy-config.js');
    const r = mod.readProxyConfig(ctx.currentServerPath);
    if (!r.ok) return r;
    return { ok: true, mod, text: r.text };
  };
  ipcMain.handle('player:analytics', async () => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    try {
      const files = serverFiles(ctx.currentServerPath);
      const levelName = files.properties['level-name'] || 'world';
      const rows = require('./player-analytics.js').getPlayerAnalytics(ctx.currentServerPath, levelName, files.knownPlayers);
      return { ok: true, rows };
    } catch (e) { return { ok: false, error: e?.message || String(e) }; }
  });

  ipcMain.handle('player:skin', async (_, { input, name } = {}) => {
    try {
      // v12.0.1 priority: FabricTailor NBT -> SkinsRestorer (Mod + Plugin) -> Suiranoil SkinRestorer
      // -> Mojang API -> Default client jar / mirror Steve.
      const modSkin = await require('./skinsrestorer.js').resolveServerModSkin(
        ctx.currentServerPath,
        String(input || ''),
        name ? String(name) : undefined
      );
      if (modSkin && modSkin.ok) return modSkin;
      const skins = require('./skins.js');
      const rawInput = String(input || '').trim();
      const rawName = name ? String(name).trim() : '';
      // On offline-mode servers the UUID is version-3 (never on Mojang); try the username instead
      // so legitimate Mojang accounts still get their real head/3D skin before falling back to Steve.
      const lookupTarget = (rawName && (!rawInput || skins.isOfflineUuid(rawInput))) ? rawName : rawInput;
      return await skins.getSkin(lookupTarget);
    }
    catch (e) { return { ok: false, error: e?.message || String(e) }; }
  });

  ipcMain.handle('proxy:servers:get', async () => {
    const R = loadProxyConfig();
    if (!R.ok) return R;
    return { ok: true, ...R.mod.parseVelocityServers(R.text) };
  });
  ipcMain.handle('proxy:servers:add', async (_, { name, address } = {}) => {
    const R = loadProxyConfig();
    if (!R.ok) return R;
    const added = R.mod.addVelocityServer(R.text, name, address);
    if (!added.ok) return added;
    return R.mod.writeProxyConfig(ctx.currentServerPath, added.text);
  });
  ipcMain.handle('proxy:servers:remove', async (_, { name } = {}) => {
    const R = loadProxyConfig();
    if (!R.ok) return R;
    const removed = R.mod.removeVelocityServer(R.text, name);
    if (!removed.ok) return removed;
    return R.mod.writeProxyConfig(ctx.currentServerPath, removed.text);
  });

  ipcMain.handle('properties:raw-get', async () => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const cfg = resolveActiveConfigFile(ctx.currentServerPath);
    let content = '';
    try { content = fs.readFileSync(cfg.filePath, 'utf8'); } catch { content = ''; }
    return { ok: true, content, fileName: cfg.fileName, kind: cfg.kind };
  });

  ipcMain.handle('properties:raw-save', async (_, content) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const text = String(content || '');
    if (text.length > 1024 * 1024) return { ok: false, error: 'Configuration file is too large (max 1 MB).' };
    try {
      const cfg = resolveActiveConfigFile(ctx.currentServerPath);
      if (cfg.fileName.toLowerCase().endsWith('.toml')) {
        try { require('smol-toml').parse(text); }
        catch (e) { return { ok: false, error: `Invalid TOML syntax in ${cfg.fileName}: ${e?.message || 'parse error'}` }; }
      }
      snapshotActiveConfig(ctx, cfg);
      writeFileAtomic(cfg.filePath, text);
      return { ok: true, fileName: cfg.fileName, files: serverFiles(ctx.currentServerPath) };
    } catch (e) {
      return { ok: false, error: e?.message || 'Could not save configuration file.' };
    }
  });

  ipcMain.handle('content:delete', async (_, { kind, fileName }) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const levelName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
    const folders = { plugin: 'plugins', mod: 'mods', datapack: path.join(levelName, 'datapacks') };
    const folder = folders[kind];
    if (!folder) return { ok: false, error: 'Unknown content type.' };
    // SECURITY: fileName arrives from the renderer (or an MCP delete_content call). Require a plain
    // basename — `../../server.properties` stays inside the server root so safeTarget alone would
    // allow it, letting a crafted name delete files OUTSIDE plugins/mods/datapacks.
    if (typeof fileName !== 'string' || !fileName || path.basename(fileName) !== fileName || fileName.includes('/') || fileName.includes('\\')) {
      return { ok: false, error: 'Invalid file name.' };
    }
    const target = safeTarget(ctx.currentServerPath, path.join(folder, fileName));
    if (!target || !fs.existsSync(target)) return { ok: false, error: 'File not found.' };
    // SECURITY (v15.0.0): use lstatSync so a symlink/junction inside plugins/mods/datapacks is refused
    // instead of following or recursively deleting a linked target.
    const { deletePathNoSymlink } = require('./fs-utils.js');
    const del = deletePathNoSymlink(target);
    if (!del.ok) {
      if (del.code === 'EBUSY' || del.code === 'EPERM') {
        return { ok: false, error: `Could not delete ${fileName} — it may be locked by the running server. Stop the server and try again.` };
      }
      return { ok: false, error: del.error };
    }
    return { ok: true, files: serverFiles(ctx.currentServerPath) };
  });

  // CB6 (v3.3.0): enable/disable a content file by renaming <name> <-> <name>.disabled. Shared
  // with the MCP toggle_content tool via content-ops.js so the naming + path logic cannot drift.
  ipcMain.handle('content:toggle', async (_, { kind, fileName, action }) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const { toggleContent } = require('./content-ops.js');
    const r = toggleContent(ctx.currentServerPath, kind || 'plugin', String(fileName || ''), action);
    if (!r.ok) return r;
    return { ok: true, from: r.from, to: r.to, files: serverFiles(ctx.currentServerPath) };
  });

  // CB4/CB5 (v3.3.0): update lifecycle in the GUI. Read-only check + a write that installs newer
  // builds (backs up the old file). Update is refused while the server runs (Windows locks jars).
  // v6.0.0 C5a: validate a datapack's pack_format against the server's MC version. Read-only.
  ipcMain.handle('content:validate-datapack', async (_, { fileName } = {}) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    try { return require('./content-ops.js').validateDatapack(ctx.currentServerPath, String(fileName || '')); }
    catch (e) { return { ok: false, error: e?.message || 'Could not validate the datapack.' }; }
  });
  // v6.0.0 C5b: extract a .zip datapack into a folder. Refuses while the server runs.
  ipcMain.handle('content:extract-datapack', async (_, { fileName } = {}) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverProcess) return { ok: false, error: 'Stop the server before extracting a datapack - a running server locks its files.' };
    try {
      const r = await require('./content-ops.js').extractDatapack(ctx.currentServerPath, String(fileName || ''), {});
      return r.ok ? { ok: true, folder: r.folder, files: serverFiles(ctx.currentServerPath) } : r;
    } catch (e) { return { ok: false, error: e?.message || 'Could not extract the datapack.' }; }
  });

  // v6.0.0 C5c: read + reorder the datapack load order stored in level.dat (Data.DataPacks.Enabled).
  // Read is safe at any time; the write refuses while the server runs (level.dat is reloaded on start).
  ipcMain.handle('datapacks:order', async () => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const levelName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
    try { return await require('./datapack-order.js').readDatapackOrder(ctx.currentServerPath, levelName); }
    catch (e) { return { ok: false, error: e?.message || 'Could not read the datapack order.' }; }
  });
  ipcMain.handle('datapacks:reorder', async (_, { name, direction } = {}) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverProcess) return { ok: false, error: 'Stop the server before reordering datapacks - the world is rewritten on start.' };
    const levelName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
    try {
      const mod = require('./datapack-order.js');
      const cur = await mod.readDatapackOrder(ctx.currentServerPath, levelName);
      if (!cur.ok) return cur;
      const next = mod.reorderPack(cur.enabled, String(name || ''), direction === 'up' ? 'up' : 'down');
      return await mod.writeDatapackOrder(ctx.currentServerPath, levelName, next);
    } catch (e) { return { ok: false, error: e?.message || 'Could not reorder the datapacks.' }; }
  });

  ipcMain.handle('content:updates', async () => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    try { const { checkUpdates } = require('./content-updates.js'); return await checkUpdates(ctx.currentServerPath); }
    catch (e) { return { ok: false, error: e?.message || 'Could not check for updates.' }; }
  });
  ipcMain.handle('content:conflicts', async () => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.', issues: [] };
    try {
      const { scanContentConflicts } = require('./content-conflicts.js');
      return await scanContentConflicts(ctx.currentServerPath);
    } catch (e) { return { ok: false, error: e?.message || 'Could not check for conflicts.', issues: [] }; }
  });
  ipcMain.handle('content:update', async (_, { names } = {}) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverProcess) return { ok: false, error: 'Stop the server before updating content - a running server locks its jars.' };
    try {
      const { applyUpdates } = require('./content-updates.js');
      const r = await applyUpdates(ctx.currentServerPath, { names: Array.isArray(names) ? names : null });
      return { ...r, files: serverFiles(ctx.currentServerPath) };
    } catch (e) { return { ok: false, error: e?.message || 'Could not update content.' }; }
  });
  ipcMain.handle('content:rollback', async (_, { sessionId } = {}) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverProcess) return { ok: false, error: 'Stop the server before rolling back content updates.' };
    try {
      const { rollbackLastUpdate } = require('./content-updates.js');
      const r = rollbackLastUpdate(ctx.currentServerPath, sessionId);
      return { ...r, files: serverFiles(ctx.currentServerPath) };
    } catch (e) { return { ok: false, error: e?.message || 'Could not roll back content update.' }; }
  });
  ipcMain.handle('content:lastUpdate', async () => {
    if (!ctx.currentServerPath) return { ok: false, session: null };
    try {
      const { getLastUpdateSession } = require('./content-updates.js');
      return { ok: true, session: getLastUpdateSession(ctx.currentServerPath) };
    } catch (e) { return { ok: false, session: null }; }
  });

  ipcMain.handle('content:import', async (_, kind) => {
    const sf = serverFiles(ctx.currentServerPath);
    const levelName = sf.properties['level-name'] || 'world';
    const isPumpkin = sf.target?.software === 'pumpkin' || sf.hasPumpkinConfig || /pumpkin/i.test(sf.nativeBinary || '');
    const folders = { plugin: 'plugins', mod: 'mods', datapack: path.join(levelName, 'datapacks') };
    const folder = folders[kind];
    if (!folder || !ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    const { dialog } = require('electron'); // GUI-only: the file-picker below
    const pickerFilters = kind === 'datapack'
      ? [{ name: 'Datapacks', extensions: ['zip', 'jar'] }]
      : (isPumpkin && kind === 'plugin')
        ? [{ name: 'Pumpkin plugins (.wasm, native, PatchBukkit)', extensions: ['wasm', 'dll', 'so', 'dylib', 'jar'] }]
        : [{ name: 'Java archives', extensions: ['jar'] }];
    const r = await dialog.showOpenDialog(ctx.win, { title: `Import ${kind}`, properties: ['openFile', 'multiSelections'], filters: pickerFilters });
    if (r.canceled) return { ok: false, cancelled: true };
    const target = safeTarget(ctx.currentServerPath, folder);
    if (!target) return { ok: false, error: 'Could not resolve the destination folder inside the server.' };
    fs.mkdirSync(target, { recursive: true });
    const MAX_IMPORT_BYTES = 500 * 1024 * 1024;
    const allowedPluginExts = isPumpkin ? ['.wasm', '.dll', '.so', '.dylib', '.jar'] : ['.jar'];
    for (const file of r.filePaths) {
      let stat;
      try { stat = fs.lstatSync(file); } catch { return { ok: false, error: `${path.basename(file)} could not be read.` }; }
      if (stat.isSymbolicLink() || !stat.isFile()) return { ok: false, error: `${path.basename(file)} must be a regular file (symlinks are not allowed).` };
      if (stat.size > MAX_IMPORT_BYTES) return { ok: false, error: `${path.basename(file)} is too large (${(stat.size / 1024 / 1024).toFixed(1)} MB). Max 500 MB per file.` };
      if (stat.size === 0) return { ok: false, error: `${path.basename(file)} is empty.` };
      const ext = path.extname(file).toLowerCase();
      if (kind === 'datapack' && !['.zip', '.jar'].includes(ext)) return { ok: false, error: `${path.basename(file)} is not a .zip/.jar datapack.` };
      if (kind === 'plugin' && !allowedPluginExts.includes(ext)) return { ok: false, error: `${path.basename(file)} is not a supported plugin file (${allowedPluginExts.join(', ')}).` };
      if (kind === 'mod' && ext !== '.jar') return { ok: false, error: `${path.basename(file)} is not a .jar file.` };
    }
    for (const file of r.filePaths) {
      const destFile = safeTarget(target, path.basename(file));
      if (!destFile) return { ok: false, error: `Unsafe destination path for ${path.basename(file)}.` };
      try {
        if (fs.existsSync(destFile) && fs.lstatSync(destFile).isSymbolicLink()) {
          return { ok: false, error: `Refused: destination ${path.basename(file)} is a symbolic link.` };
        }
        fs.copyFileSync(file, destFile);
      }
      catch { return { ok: false, error: `${path.basename(file)} could not be copied — it may be locked by the running server. Stop the server and try again.` }; }
    }
    return { ok: true, files: serverFiles(ctx.currentServerPath) };
  });

  ipcMain.handle('editor:open', async (_, rel) => {
    const r = editor.openFile(ctx.currentServerPath, rel);
    if (r.ok) ctx.edWatchFile(safeTarget(ctx.currentServerPath, rel), r.mtime);
    return r;
  });
  ipcMain.handle('editor:save', async (_, { rel, content, baseMtime, force, allowInvalid }) => {
    const cfgHist = require('./config-history.js');
    const prev = editor.openFile(ctx.currentServerPath, rel);
    const r = editor.saveFile(ctx.currentServerPath, rel, content, baseMtime, force, Boolean(allowInvalid));
    if (r.ok) {
      if (prev && prev.ok) {
        try { cfgHist.recordConfigSnapshot(ctx.inst(), rel, prev.content); } catch {}
      }
      ctx.edWatchMtime = r.mtime;
    }
    return r;
  });
  ipcMain.handle('editor:list', async () => editor.listFiles(ctx.currentServerPath));
  ipcMain.handle('editor:create', async (_, { rel, content } = {}) => editor.createFile(ctx.currentServerPath, rel, content));
  ipcMain.handle('editor:delete', async (_, { rel } = {}) => editor.deleteFile(ctx.currentServerPath, rel));
  ipcMain.handle('editor:validate', async (_, { rel, content } = {}) => editor.validateConfigContent(rel, content));
  ipcMain.handle('editor:history-list', async (_, { rel } = {}) => {
    try { return { ok: true, snapshots: require('./config-history.js').listConfigSnapshots(ctx.inst(), rel) }; }
    catch (e) { return { ok: false, error: e?.message || 'Could not list snapshots.' }; }
  });
  ipcMain.handle('editor:history-diff', async (_, { rel, t, currentContent } = {}) => {
    try { return require('./config-history.js').diffConfigSnapshot(ctx.inst(), rel, t, currentContent); }
    catch (e) { return { ok: false, error: e?.message || 'Could not diff snapshot.' }; }
  });
  ipcMain.handle('editor:history-restore', async (_, { rel, t } = {}) => {
    try {
      const cfgHist = require('./config-history.js');
      const snap = cfgHist.getConfigSnapshot(ctx.inst(), rel, t);
      if (!snap.ok) return snap;
      const cur = editor.openFile(ctx.currentServerPath, rel);
      if (cur && cur.ok) cfgHist.recordConfigSnapshot(ctx.inst(), rel, cur.content);
      const r = editor.saveFile(ctx.currentServerPath, rel, snap.content, cur?.mtime, true, true);
      if (r.ok) ctx.edWatchMtime = r.mtime;
      return r.ok ? { ...r, content: snap.content } : r;
    } catch (e) { return { ok: false, error: e?.message || 'Could not restore snapshot.' }; }
  });
  ipcMain.handle('editor:schema-get', async (_, { rel, content } = {}) => {
    try { return require('./config-schemas.js').readVisualConfig(rel, content); }
    catch (e) { return { ok: false, error: e?.message || 'Could not inspect schema.' }; }
  });
  ipcMain.handle('editor:visual-apply', async (_, { rel, content, updates } = {}) => {
    try { return require('./config-schemas.js').applyVisualConfig(rel, content, updates); }
    catch (e) { return { ok: false, error: e?.message || 'Could not apply visual changes.' }; }
  });

  // Never rejects: the Map tab renders the 'none' view on {level:null} and
  // toasts r.error — a throw here used to leave the tab blank with no message.
  ipcMain.handle('worldmap:load', async () => {
    try {
      const lvlName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
      return {
        level: await worldmap.readLevel(ctx.currentServerPath, lvlName),
        players: await worldmap.readPlayers(ctx.currentServerPath, lvlName),
        waypoints: worldmap.readWaypoints(ctx.currentServerPath),
        dimensions: worldmap.listDimensions(ctx.currentServerPath, lvlName),
        levelName: lvlName
      };
    } catch (error) {
      return { level: null, players: { players: [] }, waypoints: [], levelName: 'world', error: error?.message || 'Could not read world data.' };
    }
  });
  // v6.0.0 G4: read/write world game rules from level.dat (no server needed).
  ipcMain.handle('gamerules:get', async () => {
    try {
      const lvlName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
      return await require('./gamerules.js').readGameRules(ctx.currentServerPath, lvlName);
    } catch (error) { return { ok: false, error: error?.message || 'Could not read game rules.' }; }
  });
  ipcMain.handle('gamerules:set', async (_, changes) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    // Refuse while the server runs: it holds level.dat open and would overwrite our change on its next save.
    if (ctx.serverStatus !== 'stopped') return { ok: false, error: 'Stop the server before changing game rules.' };
    if (changes && typeof changes === 'object' && Object.keys(changes).length > 200) return { ok: false, error: 'Too many rule changes at once.' };
    try {
      const lvlName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
      return await require('./gamerules.js').writeGameRules(ctx.currentServerPath, lvlName, changes);
    } catch (error) { return { ok: false, error: error?.message || 'Could not write game rules.' }; }
  });
  ipcMain.handle('worldmap:chunks', async (_, dim) => {
    try {
      const lvlName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
      const out = await worldmapWorker.scanExploredChunks(ctx.currentServerPath, lvlName, dim || 'overworld');
      return { ok: true, dim: dim || 'overworld', chunks: out.chunks, truncated: !!out.truncated };
    } catch (error) {
      return { ok: false, error: error?.message || 'Could not scan chunks.' };
    }
  });
  ipcMain.handle('worldmap:waypoints:set', async (_, list) => {
    // SECURITY: cap count + total size so a runaway list can't write a huge JSON file.
    const arr = Array.isArray(list) ? list : [];
    if (arr.length > 500 || JSON.stringify(arr).length > 512 * 1024) return { ok: false, error: 'Waypoint list is too large (max 500).' };
    return worldmap.writeWaypoints(ctx.currentServerPath, arr);
  });

  // Real biome preview: reads the actual paletted biome containers from region files.
  // The rect is the chunk range visible in the viewport, so only intersecting regions
  // (and only in-view chunks) are parsed. Never rejects — the map falls back to the
  // seed-coloured approximation on {ok:false}.
  ipcMain.handle('worldmap:biomes', async (_, rect) => {
    try {
      if (rect?.clearCache) {
        await worldmapWorker.terminate();
        if (typeof worldmap.clearBiomeCaches === 'function') worldmap.clearBiomeCaches();
        return { ok: true, cleared: true };
      }
      const lvlName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
      const dim = rect?.dim || 'overworld';
      const sliceY = (rect?.sliceY !== undefined && rect?.sliceY !== null) ? Number(rect.sliceY) : null;
      const out = await worldmapWorker.readBiomes(ctx.currentServerPath, lvlName, dim, {
        cx0: Number(rect?.cx0) || 0, cz0: Number(rect?.cz0) || 0,
        cx1: Number(rect?.cx1) || 0, cz1: Number(rect?.cz1) || 0,
        sliceY,
        lod: rect?.lod || 'full'
      });
      return { ok: true, ...out };
    } catch (error) {
      return { ok: false, error: error?.message || 'Could not read biome data.', biomes: [], structures: [] };
    }
  });

  // v13.1.0 Pillar 3: Mod Bisect Wizard (binary-search crash isolator)
  ipcMain.handle('bisect:status', async () => require('./mod-bisect.js').getBisectStatus(ctx));
  ipcMain.handle('bisect:start', async (_, opts = {}) => require('./mod-bisect.js').startBisect(ctx, opts));
  ipcMain.handle('bisect:step', async (_, { outcome } = {}) => require('./mod-bisect.js').stepBisect(ctx, outcome));
  ipcMain.handle('bisect:finish', async (_, opts = {}) => require('./mod-bisect.js').finishBisect(ctx, opts));

  // v13.0.0 Pillar 2: Safe Anvil (.mca) Chunk Pruner dry-run scan & execution
  ipcMain.handle('worldmap:prune-scan', async (_, opts = {}) => {
    try {
      if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
      const lvlName = serverFiles(ctx.currentServerPath).properties['level-name'] || 'world';
      const dim = opts.dim || 'overworld';
      let spawnX = 0, spawnZ = 0;
      try {
        const lvl = await worldmap.readLevel(ctx.currentServerPath, lvlName);
        if (lvl && lvl.ok && lvl.spawn) { spawnX = lvl.spawn.x || 0; spawnZ = lvl.spawn.z || 0; }
      } catch {}
      const { scanPrunableChunksAsync } = require('./chunk-pruner.js');
      const scan = await scanPrunableChunksAsync(ctx.currentServerPath, lvlName, dim, { ...opts, spawnX, spawnZ });
      if (!scan.ok) return scan;
      const { planByFile, ...safe } = scan;
      return safe;
    } catch (e) { return { ok: false, error: e?.message || 'Could not scan chunks.' }; }
  });

  ipcMain.handle('worldmap:prune-execute', async (_, opts = {}) => {
    try {
      const { pruneWorldChunks } = require('./chunk-pruner.js');
      const res = await pruneWorldChunks(ctx, opts);
      if (res && res.ok) {
        try { await worldmapWorker.terminate(); } catch {}
      }
      return res;
    } catch (e) { return { ok: false, error: e?.message || 'Could not prune chunks.' }; }
  });

  // v7.0.0Z Track 2: Resource pack handlers
  ipcMain.handle('resourcepack:get', async () => {
    try {
      const { loadSettings } = require('./settings.js');
      const p = loadSettings().resourcePackPath || null;
      if (!p) return { active: null, info: null };
      return { active: p, info: resourcePack.inspectResourcePack(p) };
    } catch { return { active: null, info: null }; }
  });
  ipcMain.handle('resourcepack:set', async (_, zipPath) => {
    const { isSafeExecPath } = require('./validate.js');
    if (!zipPath || typeof zipPath !== 'string' || !isSafeExecPath(zipPath)) return { ok: false, error: 'Invalid file path.' };
    if (!/\.(zip|jar)$/i.test(zipPath.trim())) return { ok: false, error: 'Resource pack must be a .zip or .jar archive.' };
    let st;
    try { st = fs.lstatSync(zipPath); } catch { return { ok: false, error: 'Resource pack file not found.' }; }
    if (st.isSymbolicLink() || !st.isFile()) return { ok: false, error: 'Resource pack must be a regular archive file.' };
    if (st.size > 512 * 1024 * 1024) return { ok: false, error: 'Resource pack exceeds the 512 MB limit.' };
    const info = resourcePack.inspectResourcePack(zipPath);
    if (!info.ok) return info;
    const { loadSettings, saveSettings } = require('./settings.js');
    const s = loadSettings();
    s.resourcePackPath = zipPath;
    saveSettings(s);
    resourcePack.clearPackCache();
    const { setActiveResourcePackPath } = require('./textures.js');
    setActiveResourcePackPath(zipPath);
    return { ok: true, info };
  });
  ipcMain.handle('resourcepack:clear', async () => {
    const { loadSettings, saveSettings } = require('./settings.js');
    const s = loadSettings();
    s.resourcePackPath = '';
    saveSettings(s);
    resourcePack.clearPackCache();
    const { setActiveResourcePackPath } = require('./textures.js');
    setActiveResourcePackPath(null);
    return { ok: true };
  });
  ipcMain.handle('resourcepack:browse', async () => {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(ctx.win, {
      title: 'Select Resource Pack (.zip)',
      properties: ['openFile'],
      filters: [{ name: 'Minecraft Resource Pack', extensions: ['zip', 'jar'] }],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true };
    return { canceled: false, path: r.filePaths[0] };
  });

  // v7.0.0Z Track 2: Safe World Operations
  ipcMain.handle('world:rename', async (_, { currentName, newName }) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverStatus !== 'stopped') return { ok: false, error: 'Stop the server before renaming the world.' };
    return await worldOps.renameWorld(ctx.currentServerPath, currentName, newName);
  });
  ipcMain.handle('world:set-seed', async (_, { worldName, seed }) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverStatus !== 'stopped') return { ok: false, error: 'Stop the server before editing the seed.' };
    return await worldOps.setWorldSeed(ctx.currentServerPath, worldName, seed);
  });
  ipcMain.handle('world:delete-dimension', async (_, { worldName, dimension }) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverStatus !== 'stopped') return { ok: false, error: 'Stop the server before resetting a dimension.' };
    return await worldOps.deleteDimension(ctx.currentServerPath, worldName, dimension);
  });
  ipcMain.handle('world:clone', async (_, { worldName, targetServerPath, targetWorldName }) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    if (ctx.serverStatus !== 'stopped') return { ok: false, error: 'Stop the server before cloning the world.' };
    return await worldOps.cloneWorld(ctx.currentServerPath, worldName, targetServerPath, targetWorldName, { requireRegisteredTarget: true });
  });

  // v7.0.0Z Track 2: Waypoint synchronization
  ipcMain.handle('waypoints:import', async (_, args) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    return await waypointSync.importWaypoints(ctx.currentServerPath, args || {});
  });
  ipcMain.handle('waypoints:export', async (_, args) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    return await waypointSync.exportWaypoints(ctx.currentServerPath, args || {});
  });

  // v12.0.0: Datapack duplicate namespace detector & Server Resource Pack merger/SHA-1 applier
  ipcMain.handle('content:datapack-duplicates', async () => {
    if (!ctx.currentServerPath) return { ok: true, datapacks: [], duplicates: [] };
    try { return require('./content-ops.js').scanDatapackDuplicates(ctx.currentServerPath); }
    catch (e) { return { ok: false, error: e?.message || 'Could not scan datapacks.' }; }
  });
  ipcMain.handle('resourcepack:build-server', async (_, opts) => {
    if (!ctx.currentServerPath) return { ok: false, error: 'Choose a server folder first.' };
    try {
      const instId = typeof ctx.inst === 'function' ? ctx.inst() : 'default';
      return await resourcePack.buildServerResourcePack(ctx.currentServerPath, { ...(opts || {}), instId });
    } catch (e) {
      return { ok: false, error: e?.message || 'Could not build server resource pack.' };
    }
  });

  // v13.2.0: Offline embedded icons for mods, plugins, and datapacks in Content Manager
  ipcMain.handle('content:icons', async (_, payload) => {
    if (!ctx.currentServerPath) return { ok: true, icons: {} };
    try {
      const kind = String((payload && payload.kind) || '').trim();
      const files = Array.isArray(payload && payload.files) ? payload.files : [];
      if (!['plugin', 'mod', 'datapack'].includes(kind) || !files.length) return { ok: true, icons: {} };
      const icons = require('./content-icons.js').getContentIcons(ctx.currentServerPath, kind, files);
      return { ok: true, icons };
    } catch { return { ok: true, icons: {} }; }
  });
}

module.exports = { registerContent, resolveActiveConfigFile, syncPumpkinToml, syncHorizonToml };
