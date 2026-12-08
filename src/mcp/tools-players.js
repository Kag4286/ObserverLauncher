// MCP player inspection and moderation handlers.
const { serverFiles } = require('../main/server-files.js');
const { sendConsoleCommand } = require('../main/server-lifecycle.js');
const { readPlayer, whitelistToggle, banToggle, opToggle, savePlayer } = require('../main/players.js');
const { isSafePlayerName, isSafeReason } = require('../main/validate.js');
const { ok, needPath } = require('./tools-common.js');

async function tListPlayers(ctx) {
  const f = serverFiles(needPath(ctx));
  return { ok: true, result: { online: ctx.live?.players || [], whitelist: f.whitelist || [], banned: f.banned || [], ops: f.ops || [], known: f.knownPlayers || [] } };
}

async function tReadPlayer(ctx, a) { return ok(await readPlayer(ctx, a.uuid, a.name)); }

async function tSavePlayerData(ctx, a) {
  return ok(await savePlayer(ctx, { uuid: a.uuid, changes: a.changes || {}, clearInventory: !!a.clearInventory }));
}

async function tOpPlayer(ctx, a) {
  needPath(ctx);
  return ok(await opToggle(ctx, { uuid: a.uuid || null, name: a.name, op: a.on !== false, level: a.level }));
}

async function tWhitelistPlayer(ctx, a) {
  needPath(ctx);
  return ok(await whitelistToggle(ctx, { uuid: a.uuid || null, name: a.name, add: a.add !== false }));
}

async function tBanPlayer(ctx, a) {
  needPath(ctx);
  const name = (a && a.name) || (a && a.ip ? String(a.ip).trim() : '');
  return ok(await banToggle(ctx, { uuid: (a && a.uuid) || null, name, ban: !a || a.ban !== false, reason: a && a.reason, ip: a && a.ip }));
}

async function tKickPlayer(ctx, a) {
  const name = String((a && a.name) || '').trim();
  if (!name) return { ok: false, error: 'name is required.' };
  if (!isSafePlayerName(name)) return { ok: false, error: 'Invalid player name - use 3-16 letters, numbers or underscores.' };
  const rawReason = a && a.reason !== undefined && a.reason !== null ? String(a.reason) : '';
  if (!isSafeReason(rawReason)) return { ok: false, error: 'Invalid kick reason - single line only, max 200 characters.' };
  if (!ctx.serverProcess) return { ok: false, error: 'Server is not running.' };
  const reason = rawReason.trim();
  const cmd = reason ? `kick ${name} ${reason}` : `kick ${name}`;
  const r = await sendConsoleCommand(ctx, cmd);
  if (!r.ok) return r;
  return { ok: true, result: { kicked: name, reason: reason || null } };
}

// Unified player moderation tool for v12 curated MCP surface.
// action: 'op' | 'deop' | 'kick' | 'ban' | 'unban' | 'whitelist_add' | 'whitelist_remove'
async function tPlayerAction(ctx, a) {
  const action = String((a && a.action) || '').trim().toLowerCase();
  if (!action) return { ok: false, error: 'action is required (op|deop|kick|ban|unban|whitelist_add|whitelist_remove).' };
  if (action === 'op') return tOpPlayer(ctx, { ...a, on: true });
  if (action === 'deop') return tOpPlayer(ctx, { ...a, on: false });
  if (action === 'kick') return tKickPlayer(ctx, a);
  if (action === 'ban') return tBanPlayer(ctx, { ...a, ban: true });
  if (action === 'unban') return tBanPlayer(ctx, { ...a, ban: false });
  if (action === 'whitelist_add') return tWhitelistPlayer(ctx, { ...a, add: true });
  if (action === 'whitelist_remove') return tWhitelistPlayer(ctx, { ...a, add: false });
  return { ok: false, error: `Unknown player action "${action}". Expected op|deop|kick|ban|unban|whitelist_add|whitelist_remove.` };
}

module.exports = {
  tListPlayers,
  tReadPlayer,
  tSavePlayerData,
  tOpPlayer,
  tWhitelistPlayer,
  tBanPlayer,
  tKickPlayer,
  tPlayerAction,
};
