// In-launcher text file editor — backend.
// Safety rails: extension allowlist, binary sniff, size caps (view 8MB / edit 2MB), path
// traversal protection via safeTarget, atomic writes via writeFileAtomic, and an mtime
// conflict check so two editors never silently overwrite each other.
const fs = require('fs');
const path = require('path');

// .mcfunction = datapack function files; .snbt = structure/NBT text files. Both are plain text and
// are what most folder-based datapacks are made of, so the editor + MCP write/edit can touch them.
const ALLOWED = ['.json', '.json5', '.txt', '.yml', '.yaml', '.toml', '.properties', '.mcmeta', '.cfg', '.conf', '.ini', '.js', '.lang', '.csv', '.md', '.mcfunction', '.snbt'];
const MAX_VIEW = 8 * 1024 * 1024;   // 8 MB — beyond this we refuse to load at all
const MAX_EDIT = 2 * 1024 * 1024;   // 2 MB — beyond this the file opens READ-ONLY
const SKIP_DIRS = new Set([
  'libraries', 'cache', 'logs', 'versions', '.git', 'observerlauncher-backups', 'observerlauncher-content-backups',
  'region', 'entities', 'poi', 'DIM-1', 'DIM1', 'playerdata', 'stats', 'advancements', 'node_modules',
]);
const LIST_CAP = 4000;
const WALK_DEPTH = 14;

function resolveSafe(root, rel) {
  // safeTarget lives in fs-utils; require lazily to keep this module standalone-testable.
  const { safeTarget } = require('./fs-utils.js');
  return safeTarget(root, rel);
}

function extAllowed(rel) {
  return ALLOWED.includes(String(require('path').extname(String(rel || ''))).toLowerCase());
}
function isSkippedPath(root, target) {
  const relFromRoot = path.relative(path.resolve(root || '.'), target);
  if (!relFromRoot || relFromRoot === '') return true;
  const parts = relFromRoot.split(/[\\/]/).filter(Boolean);
  return parts.some(p => SKIP_DIRS.has(p) || p.startsWith('.'));
}
function validateEditorTarget(root, rel) {
  // SECURITY: only allowlisted text extensions are readable/editable, never traversing outside
  // root, and never entering SKIP_DIRS (.git, observerlauncher-backups, libraries, etc.) or hidden files.
  if (!extAllowed(rel)) return { error: 'notAllowed' };
  const target = resolveSafe(root, rel);
  if (!target) return { error: 'notFound' };
  if (isSkippedPath(root, target)) return { error: 'notAllowed' };
  return { target };
}
function writeTargetAtomic(target, body) {
  try {
    const { writeFileAtomic } = require('./fs-utils.js');
    writeFileAtomic(target, body);
  } catch (e) { return { ok: false, error: e.code || 'writeError' }; }
  let after;
  try { after = fs.statSync(target); } catch {}
  return { ok: true, mtime: after ? after.mtimeMs : Date.now(), size: Buffer.byteLength(body, 'utf8') };
}

function resolveExistingFile(root, rel) {
  const chk = validateEditorTarget(root, rel);
  if (chk.error) return { ok: false, error: chk.error };
  let realTarget;
  try { realTarget = fs.realpathSync(chk.target); } catch { return { ok: false, error: 'notFound' }; }
  let realRoot;
  try { realRoot = fs.realpathSync(root); } catch { realRoot = path.resolve(root); }
  if (isSkippedPath(realRoot, realTarget)) return { ok: false, error: 'notAllowed' };
  let stat;
  try { stat = fs.statSync(realTarget); } catch { return { ok: false, error: 'notFound' }; }
  if (!stat.isFile()) return { ok: false, error: 'notFound' };
  return { ok: true, target: realTarget, stat };
}

function openFile(root, rel) {
  const ex = resolveExistingFile(root, rel);
  if (!ex.ok) return ex;
  const { target, stat } = ex;
  if (stat.size > MAX_VIEW) return { ok: false, error: 'tooBig', size: stat.size, maxView: MAX_VIEW };
  let buf;
  try { buf = fs.readFileSync(target); } catch (e) { return { ok: false, error: e.code || 'readError' }; }
  if (buf.slice(0, 8192).includes(0)) return { ok: false, error: 'binary' };
  return {
    ok: true,
    rel: String(rel).replace(/\\/g, '/'),
    content: buf.toString('utf8'),
    mtime: stat.mtimeMs,
    size: stat.size,
    readOnly: stat.size > MAX_EDIT,
  };
}

function saveFile(root, rel, content, baseMtime, force, allowInvalid = false) {
  const chk = validateEditorTarget(root, rel);
  if (chk.error) return { ok: false, error: chk.error };
  const target = chk.target;
  const body = String(content ?? '');
  if (Buffer.byteLength(body, 'utf8') > MAX_EDIT) return { ok: false, error: 'tooBigSave', maxEdit: MAX_EDIT };
  if (!allowInvalid) {
    const val = validateConfigContent(rel, body);
    if (!val.ok) {
      return {
        ok: false,
        syntaxError: true,
        errors: val.errors,
        error: val.errors[0]?.message || 'Syntax error detected. Fix before saving or choose Save anyway.',
      };
    }
  }
  let stat;
  try { stat = fs.statSync(target); } catch { return { ok: false, error: 'notFound' }; }
  if (!force && Number(baseMtime) !== stat.mtimeMs) {
    return { ok: false, conflict: true, mtime: stat.mtimeMs };
  }
  return writeTargetAtomic(target, body);
}

function listFiles(root) {
  if (!root || !fs.existsSync(root)) return { ok: true, files: [] };
  const out = [];
  const walk = (dir, rel, depth) => {
    if (depth > WALK_DEPTH || out.length >= LIST_CAP) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= LIST_CAP) return;
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue;
        walk(path.join(dir, e.name), relPath, depth + 1);
      } else if (e.isFile()) {
        if (e.name.startsWith('.')) continue;
        const ext = path.extname(e.name).toLowerCase();
        if (!ALLOWED.includes(ext)) continue;
        let size = 0;
        try { size = fs.statSync(path.join(dir, e.name)).size; } catch { continue; }
        if (size > MAX_VIEW) continue;
        out.push({ path: relPath, size, ext });
      }
    }
  };
  walk(root, '', 0);
  out.sort((a, b) => a.path.localeCompare(b.path));
  return { ok: true, files: out, capped: out.length >= LIST_CAP };
}

function createFile(root, rel, initialContent = '') {
  const chk = validateEditorTarget(root, rel);
  if (chk.error) return { ok: false, error: chk.error };
  const target = chk.target;
  if (fs.existsSync(target)) return { ok: false, error: 'exists' };
  const body = String(initialContent ?? '');
  if (Buffer.byteLength(body, 'utf8') > MAX_EDIT) return { ok: false, error: 'tooBigSave', maxEdit: MAX_EDIT };
  try { fs.mkdirSync(path.dirname(target), { recursive: true }); }
  catch (e) { return { ok: false, error: e.code || 'writeError' }; }
  const written = writeTargetAtomic(target, body);
  if (!written.ok) return written;
  return { ...written, rel: String(rel).replace(/\\/g, '/').replace(/^\/+/, '') };
}

function deleteFile(root, rel) {
  const ex = resolveExistingFile(root, rel);
  if (!ex.ok) return ex;
  try { fs.unlinkSync(ex.target); } catch (e) { return { ok: false, error: e.code || 'deleteError' }; }
  return { ok: true, rel: String(rel).replace(/\\/g, '/') };
}

function validateMcfunction(body) {
  const errors = [];
  const warnings = [];
  const lines = String(body || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const lineNo = i + 1;
    // Leading slash is invalid in .mcfunction files
    if (trimmed.startsWith('/')) {
      errors.push({ line: lineNo, col: raw.indexOf('/') + 1, message: `Line ${lineNo}: Remove leading "/" (commands in .mcfunction must not start with "/").` });
      continue;
    }
    // Macro line check ($command $(var))
    if (trimmed.startsWith('$')) {
      if (!/\$\([a-zA-Z0-9_]+\)/.test(trimmed)) {
        warnings.push({ line: lineNo, col: 1, message: `Line ${lineNo}: Macro line starts with "$" but has no $(variable) substitution.` });
      }
      continue;
    }
    // Check balanced quotes, {}, []
    let inStr = null;
    let esc = false;
    let braces = 0;
    let brackets = 0;
    for (let c = 0; c < trimmed.length; c++) {
      const ch = trimmed[c];
      if (esc) { esc = false; continue; }
      if (ch === '\\' && inStr) { esc = true; continue; }
      if (inStr) {
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '"' || ch === "'") { inStr = ch; continue; }
      if (ch === '{') braces++;
      else if (ch === '}') {
        braces--;
        if (braces < 0) {
          errors.push({ line: lineNo, col: c + 1, message: `Line ${lineNo}: Unexpected closing "}".` });
          break;
        }
      } else if (ch === '[') brackets++;
      else if (ch === ']') {
        brackets--;
        if (brackets < 0) {
          errors.push({ line: lineNo, col: c + 1, message: `Line ${lineNo}: Unexpected closing "]".` });
          break;
        }
      } else if (ch === '@' && (c === 0 || /\s/.test(trimmed[c - 1]))) {
        const next = trimmed[c + 1] || '';
        if (next && /[a-zA-Z]/.test(next) && !/[paersn]/.test(next)) {
          warnings.push({ line: lineNo, col: c + 1, message: `Line ${lineNo}: Unknown selector "@${next}" (expected @p, @a, @e, @r, @s, or @n).` });
        }
      }
    }
    if (inStr) {
      errors.push({ line: lineNo, col: trimmed.length, message: `Line ${lineNo}: Unclosed string literal (${inStr}).` });
    } else if (braces > 0) {
      errors.push({ line: lineNo, col: trimmed.length, message: `Line ${lineNo}: Unclosed "{" (${braces} remaining).` });
    } else if (brackets > 0) {
      errors.push({ line: lineNo, col: trimmed.length, message: `Line ${lineNo}: Unclosed "[" (${brackets} remaining).` });
    }
    if (errors.length >= 25) break;
  }
  return { ok: errors.length === 0, errors, warnings };
}

// Validate structured config & datapack files (.yml/.yaml/.toml/.json/.mcmeta/.mcfunction).
function validateConfigContent(rel, content) {
  const ext = String(path.extname(String(rel || ''))).toLowerCase();
  const body = String(content ?? '');
  if (Buffer.byteLength(body, 'utf8') > MAX_EDIT) {
    return { ok: false, errors: [{ message: 'File exceeds the 2 MB syntax validation limit.', line: null, col: null }], warnings: [] };
  }
  if (ext === '.mcfunction') {
    return validateMcfunction(body);
  }
  if (ext === '.yml' || ext === '.yaml') {
    return require('./yaml-config.js').validateYaml(body);
  }
  if (ext === '.toml') {
    try {
      require('smol-toml').parse(body);
      return { ok: true, errors: [], warnings: [] };
    } catch (e) {
      return { ok: false, errors: [{ message: e?.message || 'Invalid TOML syntax', line: e?.line || null, col: e?.column || null }], warnings: [] };
    }
  }
  if (ext === '.json' || ext === '.mcmeta') {
    try {
      JSON.parse(body);
      return { ok: true, errors: [], warnings: [] };
    } catch (e) {
      let line = null;
      const pm = /position (\d+)/.exec(String(e?.message || ''));
      const lm = /line (\d+)/.exec(String(e?.message || ''));
      if (lm) line = Number(lm[1]);
      else if (pm) line = body.slice(0, Number(pm[1])).split('\n').length;
      return { ok: false, errors: [{ message: e?.message || 'Invalid JSON syntax', line, col: null }], warnings: [] };
    }
  }
  return { ok: true, errors: [], warnings: [] };
}

module.exports = { openFile, saveFile, createFile, deleteFile, listFiles, validateConfigContent, validateMcfunction, ALLOWED, MAX_VIEW, MAX_EDIT, extAllowed, isSkippedPath };
