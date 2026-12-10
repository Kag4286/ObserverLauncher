#!/usr/bin/env node
// scripts/extract-release-notes.js
// Extracts a single version's section from CHANGELOG.md so GitHub Releases stays
// automatically in sync with CHANGELOG.md (single source of truth).
//
// Usage:
//   node scripts/extract-release-notes.js v13.0.0
//   node scripts/extract-release-notes.js v13.0.0 --out dist/release-notes.md
const fs = require('fs');
const path = require('path');

function normalizeVersion(raw) {
  return String(raw || '').trim().replace(/^v/i, '');
}

/**
 * Extract the markdown body under `## [x.y.z]` or `## [vx.y.z]` from CHANGELOG text.
 * Returns null if the version heading is not found.
 */
function extractReleaseNotes(changelogText, tagOrVersion) {
  const ver = normalizeVersion(tagOrVersion);
  if (!ver) return null;
  const escaped = ver.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingRe = new RegExp(`^##\\s+\\[?v?${escaped}\\]?(?:\\s|$)`, 'i');
  const lines = String(changelogText || '').replace(/\r\n/g, '\n').split('\n');

  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (headingRe.test(lines[i])) {
      start = i + 1;
      break;
    }
  }
  if (start === -1) return null;

  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const body = lines.slice(start, end).join('\n').trim();
  return body || null;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let tag = '';
  let outFile = null;
  let changelogPath = path.join(__dirname, '..', 'CHANGELOG.md');

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) { outFile = args[++i]; continue; }
    if (args[i] === '--changelog' && args[i + 1]) { changelogPath = args[++i]; continue; }
    if (!tag && !args[i].startsWith('--')) tag = args[i];
  }

  if (!tag) {
    console.error('Usage: node scripts/extract-release-notes.js <tag-or-version> [--out <file>]');
    process.exit(1);
  }
  if (!fs.existsSync(changelogPath)) {
    console.error(`CHANGELOG not found: ${changelogPath}`);
    process.exit(1);
  }

  const text = fs.readFileSync(changelogPath, 'utf8');
  const notes = extractReleaseNotes(text, tag);
  if (!notes) {
    console.error(`No changelog section found for version "${tag}" in ${changelogPath}`);
    process.exit(2);
  }

  if (outFile) {
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(outFile, notes + '\n', 'utf8');
    console.log(`Wrote release notes for ${tag} to ${outFile} (${notes.length} chars)`);
  } else {
    process.stdout.write(notes + '\n');
  }
}

module.exports = { extractReleaseNotes, normalizeVersion };
