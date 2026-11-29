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

module.exports = {
  tListPlayers,
  tReadPlayer,
  tSavePlayerData,
  tOpPlayer,
  tWhitelistPlayer,
  tBanPlayer,
  tKickPlayer,
};
