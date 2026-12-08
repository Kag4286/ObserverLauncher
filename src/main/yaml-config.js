// yaml-config.js — Comment-preserving YAML parser, editor, and validator (v12.0.0)
// Powered by `yaml` (YAML.parseDocument) so editing paper-global.yml, spigot.yml, bukkit.yml,
// or plugin configs preserves user comments, formatting, and key ordering.
const YAML = require('yaml');

/**
 * Parse a YAML string into a YAML.Document preserving AST comments and formatting.
 */
function parseYamlDoc(text) {
  return YAML.parseDocument(String(text ?? ''), { keepSourceTokens: true });
}

/**
 * Validate YAML text and return structured syntax diagnostics.
 * Returns { ok: boolean, errors: Array<{ message, line, col }>, warnings: Array<{ message, line, col }> }.
 */
function validateYaml(text) {
  const doc = parseYamlDoc(text);
  const fmt = (e) => {
    const pos = e && Array.isArray(e.linePos) && e.linePos[0] ? e.linePos[0] : null;
    return {
      message: e?.message || String(e),
      line: pos ? pos.line : null,
      col: pos ? pos.col : null,
    };
  };
  const errors = (doc.errors || []).map(fmt);
  const warnings = (doc.warnings || []).map(fmt);
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Read a nested value from YAML text using a key path array (e.g. ['proxies', 'velocity', 'enabled']).
 */
function getYamlValue(text, keyPath) {
  const doc = parseYamlDoc(text);
  if (doc.errors && doc.errors.length) return undefined;
  const pathArr = Array.isArray(keyPath) ? keyPath : String(keyPath || '').split('.').filter(Boolean);
  if (!pathArr.length) return doc.toJS();
  return doc.getIn(pathArr);
}

/**
 * Update a nested value in a YAML string while preserving all original comments and layout.
 * Returns { ok: true, content: string } or { ok: false, error: string }.
 */
function setYamlValue(text, keyPath, value) {
  const doc = parseYamlDoc(text);
  if (doc.errors && doc.errors.length) {
    return { ok: false, error: doc.errors[0].message || 'Invalid YAML syntax.' };
  }
  const pathArr = Array.isArray(keyPath) ? keyPath : String(keyPath || '').split('.').filter(Boolean);
  if (!pathArr.length) return { ok: false, error: 'keyPath must not be empty.' };
  doc.setIn(pathArr, value);
  return { ok: true, content: doc.toString() };
}

module.exports = { parseYamlDoc, validateYaml, getYamlValue, setYamlValue };
