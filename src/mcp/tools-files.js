// MCP file browsing/editing, datapack validation/extraction, and backup management handlers.
const fs = require('fs');
const path = require('path');
const { serverFiles } = require('../main/server-files.js');
const { safeTarget, writeFileAtomic } = require('../main/fs-utils.js');
const { createBackupInternal } = require('../main/backups.js');
const editor = require('../main/editor.js');
const { ok, needPath, friendlyEditorError, resolveEditableTarget, backupBeforeWrite } = require('./tools-common.js');

async function tListFiles(ctx, a) {
  const root = needPath(ctx);
  const rel = (a && a.path) || '.';
  const target = safeTarget(root, rel);
  if (!target) return { ok: false, error: 'Path outside the server folder.' };
  if (!fs.existsSync(target)) return { ok: false, error: 'Directory does not exist: ' + rel };
  let all;
  try {
    all = fs.readdirSync(target, { withFileTypes: true })
      .map(e => ({ name: e.name, dir: e.isDirectory() }))
      .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
  } catch (e) {
    return { ok: false, error: 'Could not read directory: ' + (e.message || e) };
  }
  const CAP = 500;
  const entries = all.slice(0, CAP);
  return { ok: true, result: { path: rel, entries, truncated: all.length > CAP, total: all.length } };
}

async function tReadFile(ctx, a) {
  const p = String(a?.path || '').trim();
  if (p === 'crash-reports/latest' || p === 'crash-reports/latest.txt') {
    const root = needPath(ctx);
    const { latestCrashReport, maskSecrets } = require('./doctor.js');
    const lat = latestCrashReport(root);
    if (lat && lat.file && fs.existsSync(lat.file)) {
      try {
        const raw = fs.readFileSync(lat.file, 'utf8');
        const content = maskSecrets(raw);
        const out = { path: p, rel: path.relative(root, lat.file).replace(/\\/g, '/'), content, size: Buffer.byteLength(content, 'utf8'), readOnly: true };
        return { ok: true, ...out, result: out };
      } catch {}
    }
  }
  if (p === 'server/status' || p === 'crash-reports/latest' || p.startsWith('observer://')) {
    const uri = p.startsWith('observer://') ? p : ('observer://' + p);
    try {
      const { resolveResource, resolveStaticDataResource } = require('./resources.js');
      const staticData = resolveStaticDataResource(uri);
      if (staticData) {
        const out = { path: p, content: staticData.text, size: Buffer.byteLength(staticData.text, 'utf8'), readOnly: true };
        return { ok: true, rel: p, ...out, result: out };
      }
      const target = resolveResource(uri);
      if (target && target.tool) {
        const { getTool } = require('./tools.js');
        const tool = getTool(target.tool);
        const handler = tool
          ? tool.handler
          : (target.tool === 'get_metrics_history'
            ? require('./tools-diagnostics.js').tGetMetricsHistory
            : (target.tool === 'read_crash_report'
              ? require('./tools-diagnostics.js').tReadCrashReport
              : null));
        if (handler) {
          const res = await handler(ctx, target.args || {});
          const payload = res.result !== undefined ? res.result : res;
          const content = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
          const out = { path: p, content, size: Buffer.byteLength(content, 'utf8'), readOnly: true };
          return { ok: true, rel: p, ...out, result: out };
        }
      }
    } catch {}
  }

  const root = needPath(ctx);
  const r = editor.openFile(root, a?.path);
  if (!r.ok) return { ok: false, error: friendlyEditorError(r.error) };
  const { maskSecrets } = require('./doctor.js');
  const masked = maskSecrets(r.content);
  const res = { path: a?.path || r.rel, content: masked, size: r.size, readOnly: !!r.readOnly };
  return { ok: true, rel: r.rel || a?.path, ...res, result: res };
}

async function tSearchFiles(ctx, a) {
  const root = needPath(ctx);
  const q = String(a.query || '');
  if (!q) return { ok: false, error: 'query is required.' };
  const list = editor.listFiles(root);
  if (!list.ok) return list;
  const files = (list.files || []).slice(0, 800);
  const MAX_SCAN_BYTES = 40 * 1024 * 1024;
  const { maskSecrets } = require('./doctor.js');
  const ql = q.toLowerCase();
  const hits = [];
  let scanned = 0, i = 0;
  for (const entry of files) {
    if (hits.length >= 200 || scanned >= MAX_SCAN_BYTES) break;
    const rel = typeof entry === 'string' ? entry : (entry && entry.path);
    if (!rel) continue;
    const t = safeTarget(root, rel); if (!t) continue;
    let txt; try { const st = fs.statSync(t); if (st.size > 2 * 1024 * 1024) continue; scanned += st.size; txt = fs.readFileSync(t, 'utf8'); } catch { continue; }
    txt.split(/\r?\n/).forEach((line, li) => { if (hits.length < 200 && line.toLowerCase().includes(ql)) hits.push({ path: rel, line: li + 1, text: maskSecrets(line).slice(0, 300) }); });
    if (++i % 25 === 0) await new Promise(r => setImmediate(r));
  }
  return { ok: true, result: { query: q, hits, scannedFiles: i, truncated: scanned >= MAX_SCAN_BYTES } };
}

async function tReadManyFiles(ctx, a) {
  const root = needPath(ctx);
  const paths = Array.isArray(a && a.paths) ? a.paths.slice(0, 5) : [];
  if (!paths.length) return { ok: false, error: 'paths must be a non-empty array (max 5).' };
  const out = [];
  const { maskSecrets } = require('./doctor.js');
  for (const rel of paths) {
    const r = editor.openFile(root, rel);
    if (!r.ok) { out.push({ path: rel, ok: false, error: friendlyEditorError(r.error) }); continue; }
    out.push({ path: rel, ok: true, content: maskSecrets(r.content), readOnly: r.readOnly, size: r.size });
  }
  return { ok: true, result: { files: out } };
}

async function tWriteFile(ctx, a) {
  const rt = resolveEditableTarget(ctx, a.path);
  if (!rt.ok) return rt;
  const target = rt.target;
  if (String(a.content || '').length > 2 * 1024 * 1024) return { ok: false, error: 'Content too large (max 2 MB).' };
  backupBeforeWrite(target);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeFileAtomic(target, String(a.content || ''));
  return { ok: true };
}

async function tEditFile(ctx, a) {
  const rt = resolveEditableTarget(ctx, a.path);
  if (!rt.ok) return rt;
  const target = rt.target;
  let txt; try { txt = fs.readFileSync(target, 'utf8'); } catch { return { ok: false, error: 'File not found.' }; }
  const oldS = String(a.oldString || ''), newS = String(a.newString || '');
  if (!oldS) return { ok: false, error: 'oldString is required.' };
  if (!txt.includes(oldS)) return { ok: false, error: 'oldString not found in file.' };
  backupBeforeWrite(target);
  const nextTxt = (a && a.replaceAll === true) ? txt.replaceAll(oldS, newS) : txt.replace(oldS, newS);
  writeFileAtomic(target, nextTxt);
  return { ok: true };
}

async function tValidateDatapack(ctx, a) {
  const root = needPath(ctx);
  const name = String((a && a.name) || '');
  if (!name) return { ok: false, error: 'name is required.' };
  const r = require('../main/content-ops.js').validateDatapack(root, name);
  if (!r.ok) return r;
  return { ok: true, result: r.result };
}

async function tExtractDatapack(ctx, a) {
  const root = needPath(ctx);
  const name = String((a && a.name) || '');
  if (!name) return { ok: false, error: 'name is required.' };
  const r = await require('../main/content-ops.js').extractDatapack(root, name, { removeZip: !!(a && a.removeZip) });
  if (!r.ok) return r;
  return { ok: true, result: { folder: r.folder, files: serverFiles(root) } };
}

function needBackupFile(ctx, a) {
  const { resolveBackupFile } = require('../main/backups.js');
  const name = String((a && a.name) || '');
  if (!name) return { ok: false, error: 'name is required.' };
  if (path.basename(name) !== name || name.includes('/') || name.includes('\\')) return { ok: false, error: 'Invalid file name.' };
  const file = resolveBackupFile(ctx, name);
  if (!file || !fs.existsSync(file)) return { ok: false, error: 'Backup not found.' };
  return { ok: true, file, name };
}

async function tCreateBackup(ctx) { return ok(await createBackupInternal(ctx)); }

async function tDeleteBackup(ctx, a) {
  const b = needBackupFile(ctx, a);
  if (!b.ok) return b;
  try { fs.unlinkSync(b.file); return { ok: true, result: { deleted: b.name } }; } catch (e) { return { ok: false, error: e.message }; }
}

async function tRestoreBackup(ctx, a) {
  if (ctx.serverProcess) return { ok: false, error: 'Stop the server before restoring.' };
  if (ctx.backupInProgress) return { ok: false, error: 'A backup is currently being created — wait for it to finish before restoring.' };
  const b = needBackupFile(ctx, a);
  if (!b.ok) return b;
  const { restoreBackupSafe } = require('../main/backups.js');
  const r = await restoreBackupSafe({ destPath: ctx.currentServerPath, zipPath: b.file });
  return r && r.ok ? { ok: true, result: { restored: b.name, ...r } } : (r || { ok: false, error: 'Restore failed' });
}

module.exports = {
  tListFiles,
  tReadFile,
  tSearchFiles,
  tReadManyFiles,
  tWriteFile,
  tEditFile,
  tValidateDatapack,
  tExtractDatapack,
  tCreateBackup,
  tDeleteBackup,
  tRestoreBackup,
};
