// Shared TOML parsing, prototype-pollution sanitization, numeric parsing, and section-preserving upsert helpers.
// Used by both pumpkin-config.js and horizon-config.js.
const { parse: parseTomlRaw } = require('smol-toml');

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function parseIntSafe(val, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function parseFloatSafe(val, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeParsedObj(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    out[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? sanitizeParsedObj(v) : v;
  }
  return out;
}

function parseSimpleToml(text) {
  if (typeof text !== 'string' || !text.trim()) return {};
  try {
    const raw = sanitizeParsedObj(parseTomlRaw(text));
    const addDottedAliases = (node, prefix) => {
      for (const [k, v] of Object.entries(node)) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        const dotted = prefix ? `${prefix}.${k}` : k;
        if (prefix && !Object.prototype.hasOwnProperty.call(raw, dotted)) {
          raw[dotted] = v;
        }
        addDottedAliases(v, dotted);
      }
    };
    addDottedAliases(raw, '');
    return raw;
  } catch {
    return {};
  }
}

function upsertTomlSections(outLines, pendingBySection) {
  if (!pendingBySection || !pendingBySection.size) return outLines;

  const rootEntries = pendingBySection.get(null);
  if (rootEntries && rootEntries.length) {
    const firstSecIdx = outLines.findIndex(l => /^\[[A-Za-z0-9_.-]+\]$/.test(l.trim()));
    if (firstSecIdx === -1) {
      outLines.push(...rootEntries);
    } else {
      let ins = firstSecIdx;
      while (ins > 0 && outLines[ins - 1].trim() === '') ins--;
      outLines.splice(ins, 0, ...rootEntries);
    }
  }

  for (const [sec, entries] of pendingBySection.entries()) {
    if (sec === null || !entries || !entries.length) continue;
    const header = `[${sec}]`;
    const secIdx = outLines.findIndex(l => l.trim() === header);
    if (secIdx >= 0) {
      let endIdx = secIdx + 1;
      while (endIdx < outLines.length && !/^\[[A-Za-z0-9_.-]+\]$/.test(outLines[endIdx].trim())) {
        endIdx++;
      }
      while (endIdx > secIdx + 1 && outLines[endIdx - 1].trim() === '') endIdx--;
      outLines.splice(endIdx, 0, ...entries);
    } else {
      if (outLines.length && outLines[outLines.length - 1].trim() !== '') outLines.push('');
      outLines.push(header, ...entries);
    }
  }
  return outLines;
}

module.exports = {
  DANGEROUS_KEYS,
  parseIntSafe,
  parseFloatSafe,
  sanitizeParsedObj,
  parseSimpleToml,
  upsertTomlSections,
};
