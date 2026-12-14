// Regression tests for v13.2.0 Personal Theme Adjustment & Native Motion 2.5.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const wp = require('../src/main/theme-wallpaper.js');

let pass = 0;
function ok(name, cond) {
  assert(cond, `FAIL: ${name}`);
  console.log(`PASS ${name}`);
  pass++;
}

const root = path.join(__dirname, '..');

// 1. Magic byte validation
const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
const fakeWebp = Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const fakeHtml = Buffer.from('<html>not an image</html>');

ok('detects PNG magic bytes', wp.isValidImageMagic(fakePng) && wp.detectImageType(fakePng).ext === 'png');
ok('detects JPEG magic bytes', wp.isValidImageMagic(fakeJpg) && wp.detectImageType(fakeJpg).ext === 'jpg');
ok('detects WebP magic bytes', wp.isValidImageMagic(fakeWebp) && wp.detectImageType(fakeWebp).ext === 'webp');
ok('rejects HTML/text pretending to be an image', !wp.isValidImageMagic(fakeHtml));

// 2. Save / Read / Traversal Guard / Clear in temp dir
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-wp-'));
  try {
    const srcImg = path.join(tmp, 'my-bg.png');
    fs.writeFileSync(srcImg, fakePng);
    const saved = wp.saveWallpaperFromFile(srcImg, { dir: tmp, skipSettings: true });
    ok('saveWallpaperFromFile copies valid PNG and returns dataUri', saved.ok && saved.fileName === 'theme-wallpaper.png' && saved.dataUri.startsWith('data:image/png;base64,'));

    const read = wp.readWallpaperDataUri('theme-wallpaper.png', { dir: tmp });
    ok('readWallpaperDataUri reads saved wallpaper', read.ok && read.dataUri === saved.dataUri);

    const trav = wp.readWallpaperDataUri('../../etc/passwd', { dir: tmp });
    ok('readWallpaperDataUri rejects path traversal', trav.ok && trav.dataUri === '');

    const badSrc = path.join(tmp, 'evil.png');
    fs.writeFileSync(badSrc, fakeHtml);
    const badRes = wp.saveWallpaperFromFile(badSrc, { dir: tmp, skipSettings: true });
    ok('saveWallpaperFromFile rejects non-image payload', !badRes.ok);

    const clr = wp.clearWallpaper({ dir: tmp, skipSettings: true });
    ok('clearWallpaper removes stored wallpaper file', clr.ok && !fs.existsSync(path.join(tmp, 'theme-wallpaper.png')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// 3. CSS Tokens & Motion 2.5 checks
{
  const tokensCss = fs.readFileSync(path.join(root, 'src', 'renderer', 'css', '01-tokens.css'), 'utf8');
  const motionCss = fs.readFileSync(path.join(root, 'src', 'renderer', 'css', '08-motion.css'), 'utf8');
  ok('01-tokens.css defines carbon, midnight, oled, and light themes',
    tokensCss.includes('html[data-theme="carbon"]') &&
    tokensCss.includes('html[data-theme="midnight"]') &&
    tokensCss.includes('html[data-theme="oled"]') &&
    tokensCss.includes('html[data-theme="light"]'));
  ok('01-tokens.css uses OKLCH relative color syntax for custom accent',
    tokensCss.includes('oklch(from var(--brand)') && tokensCss.includes('color-mix(in oklch'));
  ok('08-motion.css enables native interpolate-size and view-transition cross-fade',
    motionCss.includes('interpolate-size:allow-keywords') && motionCss.includes('::view-transition-old(root)'));
}

// 4. Main-process theme settings sanitization (blocks CSS injection & path traversal)
{
  const dirty = {
    themePreset: 'evil" onclick="alert(1)',
    themeAccent: 'red; background: url(http://evil)',
    themeTint: 1,
    themeWallpaper: '../../etc/passwd',
    themeWallpaperBlur: 999,
    themeWallpaperDim: -50,
  };
  wp.sanitizeThemeSettings(dirty);
  ok('sanitizeThemeSettings falls back invalid preset to obsidian', dirty.themePreset === 'obsidian');
  ok('sanitizeThemeSettings strips invalid CSS accent payload', dirty.themeAccent === '');
  ok('sanitizeThemeSettings rejects wallpaper path traversal', dirty.themeWallpaper === '');
  ok('sanitizeThemeSettings clamps blur and dim bounds', dirty.themeWallpaperBlur === 24 && dirty.themeWallpaperDim === 30);

  const clean = {
    themePreset: 'midnight',
    themeAccent: '#38BDF8',
    themeTint: true,
    themeWallpaper: 'theme-wallpaper.webp',
    themeWallpaperBlur: 12,
    themeWallpaperDim: 65,
  };
  wp.sanitizeThemeSettings(clean);
  ok('sanitizeThemeSettings preserves valid settings',
    clean.themePreset === 'midnight' && clean.themeAccent === '#38BDF8' &&
    clean.themeWallpaper === 'theme-wallpaper.webp' && clean.themeWallpaperBlur === 12 && clean.themeWallpaperDim === 65);
}

console.log(`\npersonal-theme: ${pass} passed, 0 failed`);
