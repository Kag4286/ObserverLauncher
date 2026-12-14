// src/main/theme-wallpaper.js — v13.2.0 safe local custom wallpaper storage for Personal Theme.
// Validates PNG/JPEG/WebP magic bytes, caps size at 10 MB, copies into dataDir(), and serves
// as a data URI (strict-CSP safe, survives moving/deleting the user's original image file).
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./data-dir.js');
const { writeFileAtomic } = require('./fs-utils.js');
const { loadSettings, saveSettings } = require('./settings.js');

const MAX_WALLPAPER_BYTES = 10 * 1024 * 1024;
const ALLOWED_WP_FILES = ['theme-wallpaper.png', 'theme-wallpaper.jpg', 'theme-wallpaper.webp'];
const ALLOWED_THEME_PRESETS = ['obsidian', 'carbon', 'midnight', 'oled', 'light'];

function sanitizeThemeSettings(incoming) {
  if (!incoming || typeof incoming !== 'object') return incoming;
  if ('themePreset' in incoming) {
    const p = String(incoming.themePreset || '').trim();
    incoming.themePreset = ALLOWED_THEME_PRESETS.includes(p) ? p : 'obsidian';
  }
  if ('themeAccent' in incoming) {
    const a = String(incoming.themeAccent || '').trim();
    incoming.themeAccent = /^#[0-9a-f]{6}$/i.test(a) ? a : '';
  }
  if ('themeTint' in incoming) {
    incoming.themeTint = !!incoming.themeTint;
  }
  if ('themeWallpaper' in incoming) {
    const w = path.basename(String(incoming.themeWallpaper || '').trim());
    incoming.themeWallpaper = ALLOWED_WP_FILES.includes(w) ? w : '';
  }
  if ('themeWallpaperBlur' in incoming) {
    const b = Number(incoming.themeWallpaperBlur);
    incoming.themeWallpaperBlur = Number.isFinite(b) ? Math.max(0, Math.min(24, Math.round(b))) : 8;
  }
  if ('themeWallpaperDim' in incoming) {
    const d = Number(incoming.themeWallpaperDim);
    incoming.themeWallpaperDim = Number.isFinite(d) ? Math.max(30, Math.min(92, Math.round(d))) : 72;
  }
  return incoming;
}

function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return { ext: 'png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // WebP: RIFF....WEBP
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function isValidImageMagic(buf) {
  return !!detectImageType(buf);
}

function removeExistingWallpapers(dir) {
  for (const name of ALLOWED_WP_FILES) {
    try { fs.rmSync(path.join(dir, name), { force: true }); } catch {}
  }
}

function saveWallpaperFromFile(srcPath, opts = {}) {
  const dir = opts.dir || dataDir();
  if (typeof srcPath !== 'string' || !srcPath.trim()) return { ok: false, error: 'Image file not found.' };
  let st;
  try {
    if (!fs.existsSync(srcPath)) return { ok: false, error: 'Image file not found.' };
    st = fs.statSync(srcPath);
  } catch {
    return { ok: false, error: 'Image file not found.' };
  }
  if (!st.isFile()) return { ok: false, error: 'Selected path is not a file.' };
  if (st.size <= 0 || st.size > MAX_WALLPAPER_BYTES) {
    return { ok: false, error: 'Wallpaper image must be under 10 MB.' };
  }
  let buf;
  try { buf = fs.readFileSync(srcPath); }
  catch { return { ok: false, error: 'Could not read image file.' }; }
  const info = detectImageType(buf);
  if (!info) return { ok: false, error: 'Unsupported image format. Choose a PNG, JPG, or WebP file.' };
  try {
    fs.mkdirSync(dir, { recursive: true });
    removeExistingWallpapers(dir);
    const fileName = `theme-wallpaper.${info.ext}`;
    const dest = path.join(dir, fileName);
    writeFileAtomic(dest, buf);
    if (!opts.skipSettings) {
      try {
        const s = loadSettings();
        s.themeWallpaper = fileName;
        saveSettings(s);
      } catch {}
    }
    return {
      ok: true,
      fileName,
      dataUri: `data:${info.mime};base64,${buf.toString('base64')}`,
    };
  } catch (e) {
    return { ok: false, error: e?.message || 'Could not save wallpaper image.' };
  }
}

function readWallpaperDataUri(fileName, opts = {}) {
  const dir = opts.dir || dataDir();
  const base = path.basename(String(fileName || '').trim());
  if (!ALLOWED_WP_FILES.includes(base)) return { ok: true, fileName: '', dataUri: '' };
  const full = path.join(dir, base);
  if (!fs.existsSync(full)) return { ok: true, fileName: '', dataUri: '' };
  try {
    const st = fs.statSync(full);
    if (!st.isFile() || st.size > MAX_WALLPAPER_BYTES) return { ok: true, fileName: '', dataUri: '' };
    const buf = fs.readFileSync(full);
    const info = detectImageType(buf);
    if (!info) return { ok: true, fileName: '', dataUri: '' };
    return { ok: true, fileName: base, dataUri: `data:${info.mime};base64,${buf.toString('base64')}` };
  } catch {
    return { ok: true, fileName: '', dataUri: '' };
  }
}

function clearWallpaper(opts = {}) {
  const dir = opts.dir || dataDir();
  removeExistingWallpapers(dir);
  if (!opts.skipSettings) {
    try {
      const s = loadSettings();
      s.themeWallpaper = '';
      saveSettings(s);
    } catch {}
  }
  return { ok: true };
}

module.exports = {
  MAX_WALLPAPER_BYTES,
  ALLOWED_WP_FILES,
  ALLOWED_THEME_PRESETS,
  sanitizeThemeSettings,
  detectImageType,
  isValidImageMagic,
  saveWallpaperFromFile,
  readWallpaperDataUri,
  clearWallpaper,
};
