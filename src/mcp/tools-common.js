// Shared helpers for MCP tool domain modules (keeps guards and server context DRY).
const fs = require('fs');
const path = require('path');
const { serverFiles } = require('../main/server-files.js');
const { safeTarget, readJsonList } = require('../main/fs-utils.js');
const { sendConsoleCommand } = require('../main/server-lifecycle.js');
const editor = require('../main/editor.js');
const { json } = require('../main/http.js');
const { detectServerTarget } = require('../main/server-compat.js');
const { safeClassify } = require('../main/content-conflicts.js');

const ok = r => (r && typeof r === 'object' && 'ok' in r) ? r : { ok: true, result: r };
const needPath = ctx => { if (!ctx.currentServerPath) throw new Error('No server folder selected.'); return ctx.currentServerPath; };

function friendlyEditorError(err) {
  if (err === 'notAllowed') return 'Refused: file type is not an editable text type. Allowed: ' + editor.ALLOWED.join(', ');
  if (err === 'notFound') return 'File not found or outside server folder.';
  if (err === 'tooBig') return 'File is too large to open (exceeds 8MB).';
  if (err === 'binary') return 'Binary file detected (not plain text).';
  return err;
}

function assertEditable(aPath) {
  const ext = path.extname(String(aPath || '')).toLowerCase();
  if (!editor.ALLOWED.includes(ext)) throw new Error('Refused: "' + ext + '" is not an editable text type. Allowed: ' + editor.ALLOWED.join(', '));
}

function resolveEditableTarget(ctx, aPath) {
  const root = needPath(ctx);
  const target = safeTarget(root, aPath);
  if (!target) return { ok: false, error: 'Path outside the server folder.' };
  if (editor.isSkippedPath(root, target)) return { ok: false, error: 'Refused: path is in a protected or hidden directory.' };
  assertEditable(aPath);
  return { ok: true, target };
}

function backupBeforeWrite(target) {
  try {
    if (!fs.existsSync(target)) return null;
    const { writeContentBackup } = require('../main/content-updates.js');
    writeContentBackup(path.dirname(target), target, path.basename(target));
    return path.basename(target);
  } catch { return null; }
}

async function requestGracefulStop(ctx, label) {
  if (ctx.serverStatus === 'stopped' || ctx.serverStatus === 'stopping') return { ok: false, error: `${label} is not running.` };
  if (!ctx.serverProcess) return { ok: false, error: `${label} is not running.` };
  ctx.manualStop = true;
  clearTimeout(ctx.restartTimer);
  ctx.setServerStatus('stopping');
  try { await sendConsoleCommand(ctx, 'stop'); } catch {}
  return { ok: true };
}

function inferKindForLoader(loader) {
  if (['fabric', 'quilt', 'forge', 'neoforge'].includes(loader)) return 'mod';
  return 'plugin';
}

function getMcpServerContext(ctx) {
  const root = ctx && ctx.currentServerPath ? ctx.currentServerPath : null;
  if (!root) return { root: null, files: null, server: { mc: null, loader: null }, defaultKind: 'plugin' };
  let files = {};
  let server = { mc: null, loader: null };
  try { files = serverFiles(root) || {}; } catch {}
  try { server = detectServerTarget(root, files) || { mc: null, loader: null }; } catch {}
  return { root, files, server, defaultKind: inferKindForLoader(server.loader) };
}

function readInstalledCatalog(root, files) {
  const projectIds = new Set();
  const modIds = new Set();
  const fileNames = new Set();
  if (!root) return { projectIds, modIds, fileNames };
  const manifest = readJsonList(root, 'observerlauncher-manifest.json') || [];
  for (const e of manifest) {
    if (!e) continue;
    if (e.projectId) projectIds.add(String(e.projectId).toLowerCase());
    if (e.slug) projectIds.add(String(e.slug).toLowerCase());
    if (e.fileName) fileNames.add(String(e.fileName).toLowerCase());
  }
  const modsDir = path.join(root, 'mods');
  for (const name of (files && files.mods) || []) {
    if (!name || /\.disabled$/i.test(name)) continue;
    fileNames.add(String(name).toLowerCase());
    const cls = safeClassify(modsDir, name);
    if (!cls || cls._jarError) continue;
    if (cls.modId) modIds.add(String(cls.modId).toLowerCase());
    for (const p of cls.provides || []) modIds.add(String(p).toLowerCase());
    for (const emb of cls.embeddedIds || []) modIds.add(String(emb).toLowerCase());
  }
  return { projectIds, modIds, fileNames };
}

async function fetchModrinthProjectsMeta(ids) {
  const unique = [...new Set((ids || []).filter(Boolean).map(String))];
  const map = new Map();
  if (!unique.length) return map;
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    try {
      const projects = await json(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`);
      for (const p of Array.isArray(projects) ? projects : []) {
        if (!p || !p.id) continue;
        map.set(String(p.id), p);
        if (p.slug) map.set(String(p.slug), p);
      }
    } catch { /* best-effort metadata enrichment */ }
  }
  return map;
}

module.exports = {
  ok,
  needPath,
  friendlyEditorError,
  assertEditable,
  resolveEditableTarget,
  backupBeforeWrite,
  requestGracefulStop,
  inferKindForLoader,
  getMcpServerContext,
  readInstalledCatalog,
  fetchModrinthProjectsMeta,
};
