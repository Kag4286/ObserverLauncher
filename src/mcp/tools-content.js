// MCP marketplace, content management, mod compatibility, and modpack planner/assembler handlers.
const fs = require('fs');
const path = require('path');
const { tempDir } = require('../main/data-dir.js');
const { serverFiles } = require('../main/server-files.js');
const { safeTarget, readJsonList } = require('../main/fs-utils.js');
const { javaMajor } = require('../main/java.js');
const { importModpackFromPath } = require('../main/modpacks.js');
const { searchMarket, resolveMarketDownload, listMarketVersions, isZipFile, isWasmFile } = require('../main/marketplace.js');
const {
  folderForKind, itemCompat, classifySideRequirement, dedupeById, capPlan,
  planConflicts, planWarnings, missingDependencies, conflictingDependencies, LOADER_FAMILY,
} = require('./modpack-plan.js');
const { detectServerTarget, versionMatchesServer } = require('../main/server-compat.js');
const { scanContentConflicts, safeClassify, recordModPresence } = require('../main/content-conflicts.js');
const { compareVersions, isComparableVersion } = require('../main/version-compare.js');
const { openJar } = require('../main/jar-read.js');
const { classifyJar, selectLoaderProfile } = require('../main/mod-metadata.js');
const { checkMcCompat } = require('../main/mc-compat.js');
const {
  ok, needPath, inferKindForLoader, getMcpServerContext,
  readInstalledCatalog, fetchModrinthProjectsMeta,
} = require('./tools-common.js');

async function tListContent(ctx) {
  const root = needPath(ctx);
  const f = serverFiles(root);
  const server = detectServerTarget(root, f);
  const manifestEnv = {};
  try { for (const e of readJsonList(root, 'observerlauncher-manifest.json')) { if (e && e.fileName && e.env) manifestEnv[String(e.fileName).toLowerCase()] = e.env; } } catch {}
  const flagJars = (names, folder) => (names || []).map(name => {
    const row = { name };
    try {
      const jar = openJar(path.join(root, folder, name));
      const cls = selectLoaderProfile(classifyJar(jar.read, name), server.loader);
      if (cls.modId) row.modId = cls.modId;
      if (cls.loader) row.loader = cls.loader;
      if (cls.version) row.version = cls.version;
      if (cls.name) row.name = cls.name;
      if (cls.mcVersionRange) row.mcVersionRange = cls.mcVersionRange;
      if (cls.mcSource) row.mcSource = cls.mcSource;
      if (server.mc) {
        const mcCheck = checkMcCompat(server.mc, cls.mcVersionRange || cls.mcHint);
        row.mcCompatible = mcCheck.compatible;
        row.mcStatus = mcCheck.status;
        row.mcNote = mcCheck.note;
      }
      let env = cls.env || manifestEnv[String(name).toLowerCase()] || null;
      let envSource = cls.env ? 'metadata' : (manifestEnv[String(name).toLowerCase()] ? 'modrinth' : null);
      if (!env && cls.envHint) { env = cls.envHint; envSource = 'hint'; }
      if (env) { row.env = env; row.serverUsable = env !== 'client-only'; if (envSource) row.envSource = envSource; }
      if (cls.loader && !cls.loaderGuessed && server.loader && LOADER_FAMILY[server.loader] && !LOADER_FAMILY[server.loader].includes(cls.loader)) row.loaderMismatch = true;
    } catch { /* unreadable jar -> leave unannotated */ }
    return row;
  });
  return { ok: true, result: { server: { mc: server.mc, loader: server.loader }, plugins: f.plugins || [], mods: flagJars(f.mods, 'mods'), datapacks: f.datapacks || [], datapackFolder: f.datapackFolder || null } };
}

async function tCheckModCompat(ctx) {
  const root = needPath(ctx);
  const f = serverFiles(root);
  const server = detectServerTarget(root, f);
  const families = LOADER_FAMILY[server.loader] || [];
  const jarIssues = [];
  const present = new Set();
  const idToFiles = new Map();
  const manifestEnv = {};
  try { for (const e of readJsonList(root, 'observerlauncher-manifest.json')) { if (e && e.fileName && e.env) manifestEnv[String(e.fileName).toLowerCase()] = e.env; } } catch {}
  const metas = [];
  const modState = { present, idToFiles: new Map(), hasFabricApi: false, fabricApiRequirers: [] };
  const modsFolder = path.join(root, 'mods');
  for (const name of f.mods || []) {
    if (/\.disabled$/i.test(name)) continue;
    const cls = safeClassify(modsFolder, name, server.loader);
    if (!cls || cls._jarError) {
      jarIssues.push({ name, problem: 'corrupt-jar', detail: cls && cls._jarError ? `Could not read JAR (${cls._jarError})` : 'Could not read JAR file.' });
      continue;
    }
    if (!cls.env) cls.env = manifestEnv[String(name).toLowerCase()] || cls.envHint || null;
    metas.push({ name, cls });
    recordModPresence(cls, name, modState);
    if (cls.modId) {
      const mid = String(cls.modId).toLowerCase();
      if (!idToFiles.has(mid)) idToFiles.set(mid, []);
      idToFiles.get(mid).push(name);
    }
  }
  const duplicates = [];
  for (const [mid, files] of idToFiles.entries()) {
    if (files.length > 1) {
      duplicates.push({ modId: mid, files });
      for (const fn of files) {
        jarIssues.push({ name: fn, modId: mid, problem: 'duplicate', detail: `Duplicate modId "${mid}" found in multiple jars: ${files.join(', ')}` });
      }
    }
  }
  const declared = [];
  const modsDetail = [];
  for (const m of metas) {
    const mcCheck = checkMcCompat(server.mc, m.cls.mcVersionRange || m.cls.mcHint);
    const row = { name: m.name, loader: m.cls.loader || null, modId: m.cls.modId || null };
    if (m.cls.loader && !m.cls.loaderGuessed && families.length && !families.includes(m.cls.loader)) { row.problem = 'loader-mismatch'; row.detail = `declares ${m.cls.loader}, server is ${server.loader}`; }
    if (m.cls.env === 'client-only') { row.problem = row.problem || 'client-only'; row.detail = row.detail || 'client-only mod (no server effect)'; }
    if (server.mc && mcCheck.compatible === false) {
      row.problem = row.problem || 'mc-incompatible';
      row.detail = row.detail || mcCheck.note;
    }
    for (const d of m.cls.dependencies || []) { declared.push({ from: m.cls.modId || m.name, modId: d.modId, mandatory: !!d.mandatory, optional: !!d.optional, incompatible: !!d.incompatible, reason: d.reason || null, versionRange: d.versionRange }); }
    if (row.problem) jarIssues.push(row);
    modsDetail.push({
      file: m.name, modId: m.cls.modId || null, title: m.cls.name || m.cls.modId || m.name,
      version: m.cls.version || null, loader: m.cls.loader || null,
      mcRange: m.cls.mcVersionRange || m.cls.mcHint || null, mcSource: m.cls.mcSource || null,
      mcCompatible: mcCheck.compatible, mcStatus: mcCheck.status, note: mcCheck.note,
    });
  }
  const missing = missingDependencies(declared, present);
  if (['fabric', 'quilt'].includes(server.loader) && !modState.hasFabricApi && modState.fabricApiRequirers.length) {
    const reqFiles = modState.fabricApiRequirers.map(r => r.fileName).filter(Boolean);
    missing.push({ modId: 'fabric-api', versionRange: '*', neededBy: reqFiles[0] || null, neededByAll: reqFiles });
  }
  const conflicts = conflictingDependencies(declared, present);
  const mcSummary = {
    scanned: metas.length,
    compatible: modsDetail.filter(m => m.mcCompatible).length,
    crossPatch: modsDetail.filter(m => m.mcStatus === 'cross-patch').length,
    incompatible: modsDetail.filter(m => m.mcCompatible === false).length,
    unknown: modsDetail.filter(m => m.mcStatus === 'unknown').length,
  };
  const isHealthy = jarIssues.length === 0 && missing.length === 0 && conflicts.length === 0;
  return {
    ok: true,
    result: {
      server: { mc: server.mc, loader: server.loader },
      modsScanned: metas.length, issues: jarIssues, missingDeps: missing, conflicts, duplicates,
      mcSummary, mods: modsDetail, ok: isHealthy,
      note: !isHealthy
        ? 'Issues detected in installed mods. Review "issues", "missingDeps", or "conflicts".'
        : (mcSummary.crossPatch > 0
            ? `All ${metas.length} mods compatible. Note: ${mcSummary.crossPatch} mod(s) use cross-patch compatibility (e.g. 1.16.4 on 1.16.5) and run safely.`
            : `All ${metas.length} mods compatible with server loader (${server.loader}) and Minecraft (${server.mc || 'any'}).`),
    },
  };
}

async function tSearchMarketplace(ctx, a) {
  a = a || {};
  const mctx = getMcpServerContext(ctx);
  const kind = a.kind || mctx.defaultKind || 'plugin';
  const defaultSource = (mctx.server.loader === 'pumpkin' && kind === 'plugin') ? 'pumpkin' : 'modrinth';
  const source = a.source || defaultSource;
  const query = String(a.query || '').trim();
  const version = a.version !== undefined ? String(a.version || '') : String(mctx.server.mc || '');
  const sort = a.sort || 'downloads';
  const offset = Number(a.offset) || 0;
  const category = String(a.category || '');
  const excludeClientOnly = a.excludeClientOnly === true;
  const limit = Math.min(25, Math.max(1, Number(a.limit) || 12));
  const autoLoader = (kind === 'datapack') ? ''
    : (kind === 'modpack') ? (['fabric', 'quilt', 'forge', 'neoforge'].includes(mctx.server.loader) ? mctx.server.loader : '')
    : String(mctx.server.loader || '');
  const fallbackLoader = a.loader !== undefined ? '' : autoLoader;
  const loader = String(a.loader || fallbackLoader);
  try {
    const res = await searchMarket({ source, kind, query, version, sort, offset, loader, category, limit, excludeClientOnly });
    if (res && Array.isArray(res.items) && mctx.root) {
      const cat = readInstalledCatalog(mctx.root, mctx.files);
      res.items = res.items.map(it => {
        const hitInstalled = (it.id && cat.projectIds.has(String(it.id).toLowerCase()))
          || (it.slug && cat.projectIds.has(String(it.slug).toLowerCase()))
          || (it.slug && cat.modIds.has(String(it.slug).toLowerCase()));
        return hitInstalled ? { ...it, alreadyInstalled: true } : it;
      });
    }
    if (res && typeof res === 'object') {
      res.serverContext = { mc: mctx.server.mc || null, loader: mctx.server.loader || null, defaultKind: mctx.defaultKind };
    }
    return { ok: true, result: res };
  } catch (e) { return { ok: false, error: e?.message || 'Search failed.' }; }
}

async function tListMarketVersions(ctx, a) {
  const id = String((a && a.id) || '');
  if (!id) return { ok: false, error: 'id is required.' };
  try {
    const list = await listMarketVersions({ id, source: a && a.source, version: a && a.version, loader: a && a.loader, limit: a && a.limit });
    const versions = Array.isArray(list) ? list : [];
    return { ok: true, result: { versions, count: versions.length } };
  } catch (e) { return { ok: false, error: e?.message || 'Could not list versions.' }; }
}

async function tSearchModpacks(ctx, a) {
  const args = a || {};
  const mctx = getMcpServerContext(ctx);
  const query = String(args.query || '').trim();
  const offset = Number(args.offset) || 0;
  const version = args.version !== undefined ? String(args.version || '') : String(mctx.server.mc || '');
  const autoLoader = ['fabric', 'quilt', 'forge', 'neoforge'].includes(mctx.server.loader) ? mctx.server.loader : '';
  const loader = args.loader !== undefined ? String(args.loader || '') : autoLoader;
  const limit = Math.min(25, Math.max(1, Number(args.limit) || 12));
  try {
    const res = await searchMarket({ source: 'modrinth', kind: 'modpack', query, version, loader, sort: args.sort || 'downloads', offset, limit });
    if (res && typeof res === 'object') {
      res.serverContext = { mc: mctx.server.mc || null, loader: mctx.server.loader || null };
    }
    return { ok: true, result: res };
  } catch (e) { return { ok: false, error: e?.message || 'Search failed.' }; }
}

async function tInstallFromMarket(ctx, a) {
  const id = String(a.id || '');
  if (!id) return { ok: false, error: 'id is required.' };
  const kind = ['forge', 'fabric', 'neoforge', 'quilt', 'datapack', 'mod', 'modpack'].includes(a.kind) ? a.kind : 'plugin';
  const source = ['modrinth', 'hangar', 'spigot', 'curseforge', 'pumpkin'].includes(a.source) ? a.source : 'modrinth';
  let dl;
  try { dl = await resolveMarketDownload({ id, kind, source, version: a.version || '', versionId: a.versionId, title: a.title, loader: a.loader }); }
  catch (e) {
    if (e && e.code === 'blocked') return { ok: false, blocked: true, error: 'This CurseForge project does not allow third-party downloads. Install it manually from its page.' };
    return { ok: false, error: e?.message || 'No download found.' };
  }
  const { isSafeDownloadUrl } = require('../main/validate.js');
  if (!isSafeDownloadUrl(dl.url)) return { ok: false, error: 'Refused: download URL is not an allowlisted public host.' };
  const root = needPath(ctx);
  if (kind === 'modpack') {
    const { download } = require('../main/http.js');
    const { verifyFileHash } = require('../main/fs-utils.js');
    const os = require('os');
    const ext = source === 'curseforge' ? '.zip' : '.mrpack';
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-mcp-'));
    const tmp = path.join(tmpDir, 'modpack' + ext);
    try {
      await download(dl.url, tmp, null, null, { maxBytes: 512 * 1024 * 1024 });
      const vh = verifyFileHash(tmp, dl.hashes);
      if (!vh.ok) return { ok: false, error: `${vh.error} The modpack file was deleted.` };
      const r = await importModpackFromPath(ctx, tmp, undefined, 'mcp');
      return ok(r);
    } catch (e) {
      return { ok: false, error: e?.message || 'Modpack import failed.' };
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  }
  const isMod = ['mod', 'forge', 'fabric', 'neoforge', 'quilt'].includes(kind);
  const folder = kind === 'datapack' ? path.join(serverFiles(root).properties['level-name'] || 'world', 'datapacks') : isMod ? 'mods' : 'plugins';
  const dest = safeTarget(root, path.join(folder, path.basename(dl.filename)));
  if (!dest) return { ok: false, error: 'Unsafe destination path.' };
  const { download } = require('../main/http.js');
  const { recordManifestEntry, verifyFileHash } = require('../main/fs-utils.js');
  if (!a.force) {
    const files = serverFiles(root);
    const server = detectServerTarget(root, files);
    const vc = versionMatchesServer(dl, server);
    if (!vc.ok) return { ok: false, error: `Refused: this build does not match the server (${vc.reason === 'loader' ? 'loader' : 'Minecraft version'} mismatch). Pass force:true to install anyway.` };
  }
  if (!a.allowDowngrade) {
    const entry = (readJsonList(root, 'observerlauncher-manifest.json') || []).find(e => e && e.projectId && String(e.projectId) === String(dl.projectId));
    if (entry && entry.version && dl.versionNumber && isComparableVersion(entry.version) && isComparableVersion(dl.versionNumber) && compareVersions(dl.versionNumber, entry.version) < 0) {
      return { ok: false, error: `Refused: ${dl.versionNumber} is older than the installed ${entry.version}. Pass allowDowngrade:true to downgrade on purpose.` };
    }
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await download(dl.url, dest, null, null, { maxBytes: 512 * 1024 * 1024 });
  const vh = verifyFileHash(dest, dl.hashes);
  if (!vh.ok) { try { fs.rmSync(dest, { force: true }); } catch {} return { ok: false, error: `${vh.error} The file was deleted — retry, or install manually from the project page.` }; }
  try { recordManifestEntry(root, { kind, fileName: path.basename(dl.filename), sourceUrl: dl.url, source: dl.source, env: a.env || undefined, projectId: dl.projectId || id, versionId: dl.versionId || undefined, gameVersion: dl.gameVersion || undefined, version: dl.versionNumber || undefined, installedAt: new Date().toISOString() }); } catch {}
  const result = { name: dl.filename, kind, folder };
  if (a.verbose) result.files = serverFiles(root);
  return { ok: true, result };
}

async function tInstallLocalJar(ctx, a) {
  const root = needPath(ctx);
  const src = String(a.path || '');
  if (!src || !fs.existsSync(src)) return { ok: false, error: 'Source file not found.' };
  const st = fs.statSync(src);
  if (!st.isFile()) return { ok: false, error: 'Source is not a file.' };
  if (!/\.jar$/i.test(src)) return { ok: false, error: 'Only .jar files can be installed.' };
  if (st.size > 100 * 1024 * 1024) return { ok: false, error: 'File too large (max 100 MB).' };
  let kind = a.kind;
  if (!kind) {
    try {
      const cls = classifyJar(openJar(src).read, path.basename(src));
      if (cls.loader && ['fabric', 'forge', 'neoforge', 'quilt'].includes(cls.loader)) kind = 'mod';
      else kind = 'plugin';
    } catch { kind = 'plugin'; }
  }
  const isMod = ['mod', 'forge', 'fabric', 'neoforge', 'quilt'].includes(kind);
  const folder = kind === 'datapack' ? path.join(serverFiles(root).properties['level-name'] || 'world', 'datapacks')
    : isMod ? 'mods' : 'plugins';
  const dest = safeTarget(root, path.join(folder, path.basename(src)));
  if (!dest) return { ok: false, error: 'Unsafe destination path.' };
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return { ok: true, result: { name: path.basename(src), kind: isMod ? 'mod' : kind, files: serverFiles(root) } };
}

async function tImportModpackPath(ctx, a) {
  const src = String(a.path || '');
  if (!src || !fs.existsSync(src)) return { ok: false, error: 'Modpack file not found.' };
  let st;
  try { st = fs.statSync(src); } catch { return { ok: false, error: 'Modpack file not found.' }; }
  if (!st.isFile()) return { ok: false, error: 'Source is not a regular file.' };
  if (st.size > 1024 * 1024 * 1024) return { ok: false, error: 'Modpack file too large (max 1 GB).' };
  if (!/\.(mrpack|zip)$/i.test(src)) return { ok: false, error: 'Expected a .mrpack (or .zip) file.' };
  return ok(await importModpackFromPath(ctx, src, undefined, 'mcp'));
}

async function tExportModpack(ctx, a) {
  const dest = String(a.path || '');
  if (!dest) return { ok: false, error: 'path is required.' };
  if (!/\.mrpack$/i.test(dest)) return { ok: false, error: 'Destination must end in .mrpack.' };
  const normDest = path.normalize(path.resolve(dest));
  if (process.platform === 'win32') {
    const winDir = process.env.SystemRoot || 'C:\\Windows';
    if (normDest.toLowerCase().startsWith(winDir.toLowerCase() + path.sep)) return { ok: false, error: 'Cannot export to a system directory.' };
  } else {
    if (/^\/(etc|bin|sbin|usr|boot|sys|proc)($|\/)/i.test(normDest)) return { ok: false, error: 'Cannot export to a system directory.' };
  }
  const root = needPath(ctx);
  const manifest = readJsonList(root, 'observerlauncher-manifest.json');
  if (!manifest.length) return { ok: false, error: 'Nothing to export (no Marketplace-installed content).' };
  const platform = require('../main/platform');
  const { buildMrpackEntries, dependenciesFor, sanitizePropertiesForExport } = require('../main/modpacks.js');
  const levelName = serverFiles(root).properties['level-name'] || 'world';
  const destFolders = { plugin: 'plugins', forge: 'mods', fabric: 'mods', datapack: path.join(levelName, 'datapacks'), mod: 'mods' };
  const files = buildMrpackEntries(root, manifest, destFolders);
  if (!files.length) return { ok: false, error: 'None of the tracked files still exist on disk.' };
  const dependencies = dependenciesFor(serverFiles(root));
  const stagingDir = path.join(tempDir(), 'ob-mcp-export-' + Date.now());
  fs.mkdirSync(path.join(stagingDir, 'overrides'), { recursive: true });
  const index = { formatVersion: 1, game: 'minecraft', versionId: 'mcp-' + Date.now(), name: path.basename(root), summary: 'Exported via MCP - ' + files.length + ' item(s).', files, dependencies };
  fs.writeFileSync(path.join(stagingDir, 'modrinth.index.json'), JSON.stringify(index, null, 2));
  try {
    const propsSrc = path.join(root, 'server.properties');
    if (fs.existsSync(propsSrc)) {
      fs.writeFileSync(path.join(stagingDir, 'overrides', 'server.properties'), sanitizePropertiesForExport(fs.readFileSync(propsSrc, 'utf8')));
    }
  } catch {}
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = await platform.createArchive(stagingDir, dest);
  try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
  if (!r.ok) return { ok: false, error: r.error || 'Archive failed.' };
  return { ok: true, result: { count: files.length, path: dest } };
}

function normalizePlanItem(it, defaults) {
  const d = defaults || {};
  const source = ['modrinth', 'hangar', 'spigot', 'curseforge', 'pumpkin'].includes(it && it.source) ? it.source : 'modrinth';
  const kind = ['forge', 'fabric', 'quilt', 'datapack', 'mod', 'neoforge', 'plugin'].includes(it && it.kind) ? it.kind : (d.defaultKind || 'plugin');
  const isDatapack = kind === 'datapack';
  return {
    source, kind,
    id: String((it && it.id) || ''),
    version: (it && it.version) || d.mc || '',
    loader: (it && it.loader) || (isDatapack ? 'datapack' : (d.loader || '')),
    versionId: (it && it.versionId) || '',
    title: (it && it.title) || null,
    env: (it && it.env) || null,
    requiredBy: Array.isArray(it && it.requiredBy) ? [...it.requiredBy] : [],
  };
}

async function tPlanModpack(ctx, a) {
  const root = needPath(ctx);
  const input = Array.isArray(a.items) ? a.items : [];
  if (!input.length) return { ok: false, error: 'items is required: [{ id, source?, kind?, version?, versionId? }]. Find ids with search_marketplace first.' };
  const max = Math.max(1, Math.min(100, Number(a.max) || 50));
  const resolveDeps = a.resolveDeps !== false;
  const files = serverFiles(root);
  const props = files.properties || {};
  const server = detectServerTarget(root, files);
  const defaults = { mc: server.mc || '', loader: server.loader || '', defaultKind: inferKindForLoader(server.loader) };
  const seed = dedupeById(input.map(x => normalizePlanItem(x, defaults)).filter(it => it.id));
  const { items: capped } = capPlan(seed, max);
  const seen = new Set(capped.map(it => it.source + ':' + String(it.id).toLowerCase()));
  const queue = [...capped];
  const plan = [];
  const rejected = [];
  const problems = [];
  const dlByKey = new Map();
  const metaLookup = new Map();
  let depth = 0;
  while (queue.length && plan.length < max) {
    const batch = queue.splice(0, queue.length);
    depth++;
    for (const it of batch) {
      if (plan.length >= max) break;
      let dl;
      try { dl = await resolveMarketDownload(it); }
      catch (e) { problems.push({ id: it.id, source: it.source, error: e?.message || 'Could not resolve a downloadable version.' }); continue; }
      const vmatch = versionMatchesServer({ gameVersions: dl.gameVersions, loaders: dl.loaders }, server);
      if (!vmatch.ok) { rejected.push({ id: it.id, source: it.source, kind: it.kind, reason: vmatch.reason, version: dl.versionNumber || it.version || null }); continue; }
      const compat = itemCompat({ kind: it.kind, gameVersions: dl.gameVersions, loaders: dl.loaders, env: it.env }, server);
      dlByKey.set(it.source + ':' + it.id, dl);
      if (dl.canonicalProjectId) seen.add(it.source + ':' + String(dl.canonicalProjectId).toLowerCase());
      const deps = Array.isArray(dl.dependencies) ? dl.dependencies : [];
      const cfDeps = deps.filter(d => d && (d.uncertain || !d.versionId) && d.projectId && it.source === 'curseforge');
      const incompat = deps.filter(d => d && d.type === 'incompatible' && d.projectId);
      if (incompat.length) compat.warnings.push('incompatible');
      const entry = {
        id: it.id, canonicalId: dl.canonicalProjectId || null, source: it.source, kind: it.kind, title: it.title,
        version: dl.versionNumber || it.version || null, filename: dl.filename,
        folder: folderForKind(it.kind, props['level-name'] || 'world').replace(/\\/g, '/'),
        warnings: compat.warnings, gameVersions: dl.gameVersions || [], loaders: dl.loaders || [],
        incompatibleIds: incompat.map(d => String(d.projectId)),
        requiredBy: it.requiredBy.length ? it.requiredBy : undefined,
      };
      if (it.source === 'curseforge' && cfDeps.length) entry.dependencies = cfDeps.map(d => ({ projectId: d.projectId, type: d.type, uncertain: !!d.uncertain }));
      plan.push(entry);
      metaLookup.set(it.source + ':' + String(it.id).toLowerCase(), entry);
      if (dl.canonicalProjectId) metaLookup.set(it.source + ':' + String(dl.canonicalProjectId).toLowerCase(), entry);
      if (resolveDeps && depth <= 3 && it.source === 'modrinth' && Array.isArray(dl.dependencies)) {
        for (const d of dl.dependencies) {
          if (!d || d.type !== 'required' || !d.projectId) continue;
          const depKey = 'modrinth:' + String(d.projectId).toLowerCase();
          if (seen.has(depKey)) {
            const existing = metaLookup.get(depKey);
            if (existing) {
              if (!existing.requiredBy) existing.requiredBy = [];
              if (!existing.requiredBy.includes(it.id)) existing.requiredBy.push(it.id);
            }
            continue;
          }
          seen.add(depKey);
          const nextItem = {
            source: 'modrinth',
            kind: it.kind === 'datapack' ? 'datapack' : (defaults.defaultKind || it.kind),
            id: String(d.projectId),
            version: it.version || server.mc || '',
            loader: it.loader || (it.kind === 'datapack' ? 'datapack' : (server.loader || '')),
            versionId: d.versionId || '', title: null, env: null, requiredBy: [it.id],
          };
          metaLookup.set(depKey, nextItem);
          queue.push(nextItem);
        }
      }
    }
  }
  const mrIds = [];
  for (const p of plan) { if (p.source === 'modrinth') mrIds.push(p.canonicalId || p.id); }
  const projMeta = await fetchModrinthProjectsMeta(mrIds);
  const installedCatalog = readInstalledCatalog(root, files);
  for (const p of plan) {
    const meta = p.source === 'modrinth' ? (projMeta.get(String(p.canonicalId || '')) || projMeta.get(String(p.id))) : null;
    if (meta) {
      if (!p.title && meta.title) p.title = meta.title;
      if (meta.slug) p.slug = meta.slug;
      p.env = { client: meta.client_side || null, server: meta.server_side || null };
      const hadIncompat = p.warnings.includes('incompatible');
      const recomputed = itemCompat({ kind: p.kind, gameVersions: p.gameVersions, loaders: p.loaders, env: p.env }, server).warnings;
      p.warnings = hadIncompat && !recomputed.includes('incompatible') ? [...recomputed, 'incompatible'] : recomputed;
    }
    p.sideRequirement = classifySideRequirement(p.env);
    delete p.gameVersions;
    delete p.loaders;
    try {
      const target = safeTarget(root, path.join(p.folder, p.filename));
      let present = false;
      if (target) {
        const dir = path.dirname(target);
        const base = path.basename(target).toLowerCase();
        present = fs.existsSync(dir) && fs.readdirSync(dir).some(f => f.toLowerCase() === base);
      }
      if (!present) {
        const idsToCheck = [p.id, p.canonicalId, p.slug].filter(Boolean).map(x => String(x).toLowerCase());
        present = idsToCheck.some(k => installedCatalog.projectIds.has(k) || installedCatalog.modIds.has(k));
      }
      if (present) p.alreadyInstalled = true;
    } catch {}
  }
  const warnCount = plan.filter(p => p.warnings.length).length;
  const installedCount = plan.filter(p => p.alreadyInstalled).length;
  const { conflicts } = planConflicts(plan);
  for (const p of plan) {
    for (const inc of p.incompatibleIds || []) {
      const key = String(inc).toLowerCase();
      if (installedCatalog.projectIds.has(key) || installedCatalog.modIds.has(key)) {
        conflicts.push({ code: 'incompatible-installed', a: p.id, b: inc, detail: `${p.source}:${p.id} declares incompatibility with already-installed "${inc}"` });
      }
    }
    delete p.incompatibleIds;
  }
  let hasProxy = false; try { hasProxy = fs.existsSync(path.join(root, 'velocity.toml')); } catch {}
  const serverJava = (() => { try { return javaMajor(ctx.javaInfo?.version); } catch { return null; } })();
  const { warnings: planWarn } = planWarnings(plan, server, { hasProxy, serverJava });
  const summary = {
    serverOnly: plan.filter(p => p.sideRequirement === 'server-only').length,
    bothRequired: plan.filter(p => p.sideRequirement === 'both-required').length,
    clientOnly: plan.filter(p => p.sideRequirement === 'client-only').length,
    unknownSide: plan.filter(p => p.sideRequirement === 'unknown').length,
    alreadyInstalled: installedCount,
    newToInstall: plan.length - installedCount,
  };
  return { ok: true, result: { server: { mc: server.mc, loader: server.loader }, planned: plan.length, withWarnings: warnCount, alreadyInstalled: installedCount, summary, conflicts, planWarnings: planWarn, rejected, plan, problems, note: 'Show this plan to the user (separating server-only vs both-required mods and highlighting warnings), then call assemble_modpack with the planned items to install in one confirmed batch.' } };
}

async function tAssembleModpack(ctx, a) {
  const root = needPath(ctx);
  const input = Array.isArray(a.items) ? a.items : [];
  if (!input.length) return { ok: false, error: 'items is required.' };
  const filesBefore = serverFiles(root);
  const server = detectServerTarget(root, filesBefore);
  const defaults = { mc: server.mc || '', loader: server.loader || '', defaultKind: inferKindForLoader(server.loader) };
  const items = dedupeById(input.map(x => normalizePlanItem(x, defaults)).filter(it => it.id)).slice(0, 100);
  const levelName = (filesBefore.properties || {})['level-name'] || 'world';
  const { isSafeDownloadUrl } = require('../main/validate.js');
  const { download } = require('../main/http.js');
  const { recordManifestEntry, verifyFileHash } = require('../main/fs-utils.js');
  const force = a.force === true;
  const resolved = [];
  let totalBytes = 0, unknownSize = 0;
  const blocked = [];
  for (const it of items) {
    try {
      const dl = await resolveMarketDownload(it);
      if (!isSafeDownloadUrl(dl.url)) { resolved.push({ it, dl, error: 'Download URL is not on an allowlisted public host.' }); continue; }
      const vmatch = versionMatchesServer({ gameVersions: dl.gameVersions, loaders: dl.loaders }, server);
      if (!vmatch.ok && !force) { blocked.push({ id: it.id, source: it.source, kind: it.kind, reason: vmatch.reason }); continue; }
      if (Number.isFinite(dl.size) && dl.size > 0) totalBytes += dl.size; else unknownSize++;
      resolved.push({ it, dl });
    } catch (e) { resolved.push({ it, error: e?.message || 'Could not resolve a downloadable version.' }); }
  }
  const results = [];
  const createdFiles = [];
  let installed = 0, failed = 0;
  for (const r of resolved) {
    const it = r.it;
    if (r.error) { results.push({ id: it.id, ok: false, error: r.error }); failed++; continue; }
    const dl = r.dl;
    try {
      const dest = safeTarget(root, path.join(folderForKind(it.kind, levelName), path.basename(dl.filename)));
      if (!dest) { results.push({ id: it.id, ok: false, error: 'Unsafe destination path.' }); failed++; continue; }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      await download(dl.url, dest, null, null, { maxBytes: 512 * 1024 * 1024 });
      const vh = verifyFileHash(dest, dl.hashes);
      if (!vh.ok) { try { fs.rmSync(dest, { force: true }); } catch {} results.push({ id: it.id, ok: false, error: vh.error }); failed++; continue; }
      const expectWasm = !!dl.isWasm || /\.wasm$/i.test(dl.filename || '');
      const validPkg = expectWasm ? isWasmFile(dest) : isZipFile(dest);
      if (it.kind !== 'datapack' && !validPkg) {
        try { fs.rmSync(dest, { force: true }); } catch {}
        results.push({ id: it.id, ok: false, error: expectWasm ? 'Downloaded file is not a valid .wasm plugin and was deleted.' : 'Downloaded file is not a valid .jar archive and was deleted.' });
        failed++;
        continue;
      }
      try {
        recordManifestEntry(root, {
          kind: it.kind, fileName: path.basename(dl.filename), sourceUrl: dl.url, source: it.source,
          title: it.title || undefined, env: it.env || undefined,
          projectId: dl.canonicalProjectId || dl.projectId || it.id,
          slug: dl.canonicalProjectId && dl.projectId && dl.canonicalProjectId !== dl.projectId ? dl.projectId : undefined,
          versionId: dl.versionId || undefined, gameVersion: dl.gameVersion || undefined,
          version: dl.versionNumber || undefined, installedAt: new Date().toISOString(),
        });
      } catch {}
      createdFiles.push(path.relative(root, dest).replace(/\\/g, '/'));
      const warnings = itemCompat({ kind: it.kind, gameVersions: dl.gameVersions, loaders: dl.loaders, env: it.env }, server).warnings;
      const row = { id: it.id, ok: true, name: dl.filename };
      if (warnings.length) row.warnings = warnings;
      results.push(row);
      installed++;
    } catch (e) { results.push({ id: it.id, ok: false, error: e?.message || 'Install failed.' }); failed++; }
  }
  const warned = results.filter(r => r.warnings && r.warnings.length).length;
  const preflight = { totalBytes, unknownSize, over500MB: totalBytes > 500 * 1024 * 1024 };
  let hasProxy = false; try { hasProxy = fs.existsSync(path.join(root, 'velocity.toml')); } catch {}
  const serverJava = (() => { try { return javaMajor(ctx.javaInfo?.version); } catch { return null; } })();
  const installPlan = items.map(it => ({ id: it.id, source: it.source, kind: it.kind, filename: (results.find(r => r.id === it.id && r.ok) || {}).name || null, folder: folderForKind(it.kind, levelName).replace(/\\/g, '/'), javaRequired: it.javaRequired }));
  const { warnings: planWarn } = planWarnings(installPlan, server, { hasProxy, serverJava });
  let postInstallCompat = null;
  if (installed > 0) {
    try {
      const scan = await scanContentConflicts(root);
      postInstallCompat = {
        ok: !!scan.ok, scannedCount: scan.scannedCount,
        issueCount: Array.isArray(scan.issues) ? scan.issues.length : 0,
        issues: scan.issues || [], missingDependencies: scan.missingDependencies || [], conflicts: scan.conflicts || [],
      };
    } catch {}
  }
  const note = failed && createdFiles.length ? 'Some items installed before a failure. To undo, call delete_content for each file in createdFiles (needs user approval).' : undefined;
  const blockedNote = blocked.length ? `${blocked.length} item(s) were skipped as incompatible with this ${server.loader} ${server.mc || ''} server (pass force:true to override).` : undefined;
  return { ok: true, result: { requested: items.length, installed, failed, blocked, withWarnings: warned, planWarnings: planWarn, postInstallCompat, preflight, createdFiles, note: blockedNote || note, results, files: serverFiles(root) } };
}

async function tDeleteContent(ctx, a) {
  const root = needPath(ctx);
  const kind = (a && a.kind) || 'plugin';
  const name = String((a && a.name) || '');
  if (!name) return { ok: false, error: 'name is required.' };
  if (path.basename(name) !== name || name.includes('/') || name.includes('\\')) return { ok: false, error: 'Invalid file name.' };
  const f = serverFiles(root);
  const folder = kind === 'datapack' ? f.datapackFolder : kind === 'mod' ? 'mods' : 'plugins';
  const target = safeTarget(root, path.join(folder, name));
  const { deletePathNoSymlink } = require('../main/fs-utils.js');
  const del = deletePathNoSymlink(target);
  if (!del.ok) {
    if (del.code === 'EBUSY' || del.code === 'EPERM') {
      return { ok: false, error: `Could not delete "${name}" - file is locked by the running server. Stop the server and try again.` };
    }
    return { ok: false, error: del.error };
  }
  const result = { deleted: name, kind };
  if (a && a.verbose) result.files = serverFiles(root);
  return { ok: true, result };
}

async function tToggleContent(ctx, a) {
  const root = needPath(ctx);
  const { toggleContent } = require('../main/content-ops.js');
  const r = toggleContent(root, (a && a.kind) || 'plugin', String((a && a.name) || ''), a && a.action);
  if (!r.ok) return r;
  const result = { from: r.from, to: r.to };
  if (a && a.verbose) result.files = serverFiles(root);
  return { ok: true, result };
}

async function tCheckUpdates(ctx) {
  const root = needPath(ctx);
  return await require('../main/content-updates.js').checkUpdates(root);
}

async function tUpdateContent(ctx, a) {
  const root = needPath(ctx);
  if (ctx.serverProcess) return { ok: false, error: 'Stop the server before updating content - a running server locks its jars.' };
  return await require('../main/content-updates.js').applyUpdates(root, { names: Array.isArray(a.names) ? a.names : null, version: a.version ? String(a.version) : null });
}

async function tRollbackContentUpdate(ctx, a) {
  const root = needPath(ctx);
  if (ctx.serverProcess) return { ok: false, error: 'Stop the server before rolling back content updates.' };
  return require('../main/content-updates.js').rollbackLastUpdate(root, a?.sessionId || null);
}

module.exports = {
  tListContent,
  tCheckModCompat,
  tSearchMarketplace,
  tListMarketVersions,
  tSearchModpacks,
  tInstallFromMarket,
  tInstallLocalJar,
  tImportModpackPath,
  tExportModpack,
  normalizePlanItem,
  tPlanModpack,
  tAssembleModpack,
  tDeleteContent,
  tToggleContent,
  tCheckUpdates,
  tUpdateContent,
  tRollbackContentUpdate,
};
