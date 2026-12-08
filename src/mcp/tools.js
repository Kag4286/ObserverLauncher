// MCP tool registry facade — Curated v12 Core Surface (30 focused tools across 5 groups).
// Domain handlers live in ./tools-{status,files,content,players,diagnostics,lifecycle,instances}.js.
// Preserves backward-compatible exports: { TOOLS, getTool, TOOL_ANNOTATIONS, OUTPUT_SCHEMAS, isSafeMcpJvmArgs, normalizePlanItem }.
const { isSafeMcpJvmArgs } = require('../main/validate.js');
const {
  tGetStatus, tReadConsole, tGetProperties, tSetProperty,
} = require('./tools-status.js');
const {
  tReadFile, tWriteFile, tValidateDatapack, tCreateBackup, tRestoreBackup,
} = require('./tools-files.js');
const {
  tListContent, tSearchMarketplace, tInstallFromMarket,
  normalizePlanItem, tCheckUpdates, tUpdateContent,
} = require('./tools-content.js');
const {
  tListPlayers, tPlayerAction,
} = require('./tools-players.js');
const {
  tDiagnoseServer, tAnalyzeConsole, tCheckPerformance,
  tDoctorReport, tProposeFix, tApplyFix,
} = require('./tools-diagnostics.js');
const {
  tStartServer, tStopServer, tSendCommand, tSafeRestart,
} = require('./tools-lifecycle.js');
const {
  tListInstances, tGetInstanceSnapshot, tSelectInstance, tCreateInstance,
} = require('./tools-instances.js');

const S = (props, required) => ({ type: 'object', properties: props || {}, required: required || [] });
const STR = desc => ({ type: 'string', description: desc });

const TOOL_ANNOTATIONS = {
  read:    { readOnlyHint: true,  destructiveHint: false, idempotentHint: true,  openWorldHint: false },
  write:   { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  destroy: { readOnlyHint: false, destructiveHint: true,  idempotentHint: false, openWorldHint: false },
};

const OPEN_WORLD_TOOLS = new Set([
  'search_marketplace', 'install_from_market', 'check_updates', 'update_content', 'create_instance',
]);

const OUTPUT_SCHEMAS = {
  get_status: S({ status: STR('running|starting|stopping|stopped'), running: { type: 'boolean' }, serverPath: { type: ['string', 'null'] }, jar: { type: ['string', 'null'] }, launchScript: { type: ['string', 'null'] }, software: { type: ['string', 'null'] }, mc: { type: ['string', 'null'] }, loader: { type: ['string', 'null'] }, javaRequired: { type: ['number', 'null'] } }),
  list_players: S({ online: { type: 'array', items: { type: 'object' } }, whitelist: { type: 'array', items: { type: 'object' } }, banned: { type: 'array', items: { type: 'object' } }, ops: { type: 'array', items: { type: 'object' } }, known: { type: 'array', items: { type: 'object' } } }),
  list_content: S({ plugins: { type: 'array', items: { type: 'object' } }, mods: { type: 'array', items: { type: 'object' } }, datapacks: { type: 'array', items: { type: 'object' } } }),
  list_instances: S({ instances: { type: 'array', items: { type: 'object' } }, activeInstanceId: { type: ['string', 'null'] } }),
  get_instance_snapshot: S({ id: STR('instance id'), name: { type: ['string', 'null'] }, serverPath: { type: ['string', 'null'] }, status: STR(''), running: { type: 'boolean' }, logs: { type: 'array', items: { type: 'string' } }, metricsSamples: { type: 'number' }, active: { type: 'boolean' } }),
  get_properties: { type: 'object', additionalProperties: { type: 'string' } },
  check_performance: S({ running: { type: 'boolean' }, tps: { type: ['number', 'null'] }, mspt: { type: ['number', 'null'] }, cpu: { type: ['number', 'null'] }, ram: { type: ['number', 'null'] }, players: { type: ['number', 'null'] }, notes: { type: 'array', items: { type: 'object' } } }),
  diagnose_server: S({ checks: { type: 'array', items: { type: 'object' } }, healthy: { type: 'boolean' } }),
  doctor_report: S({ healthy: { type: ['boolean', 'null'] }, checks: { type: 'array', items: { type: 'object' } } }),
  analyze_console: S({ scanned: { type: 'number' }, errors: { type: 'number' }, warns: { type: 'number' }, issues: { type: 'array', items: { type: 'object' } } }),
  check_updates: S({ updates: { type: 'number' }, items: { type: 'array', items: { type: 'object' } } }),
  propose_fix: S({ plan: { type: 'array', items: { type: 'object' } }, summary: { type: 'string' } }),
  search_marketplace: S({ items: { type: 'array', items: { type: 'object' } }, total: { type: 'number' } }),
};

const UI_META = {
  check_performance: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
  diagnose_server: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
  doctor_report: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
  list_players: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
};

const TOOLS = [
  // Group 1: Lifecycle & Status (6)
  { name: 'get_status', risk: 'read', description: 'Server status, folder, jar, software and Java info.', inputSchema: S(), handler: tGetStatus },
  { name: 'start_server', risk: 'write', description: 'Start the server.', inputSchema: S(), handler: tStartServer },
  { name: 'stop_server', risk: 'destroy', description: 'Gracefully stop the server.', inputSchema: S(), handler: tStopServer },
  { name: 'safe_restart', risk: 'destroy', description: 'Back up, gracefully stop (waits up to 30s), then start again. Always requires confirmation.', inputSchema: S(), handler: tSafeRestart },
  { name: 'send_console_command', risk: 'write', description: 'Send one single-line command to the running server.', inputSchema: S({ command: STR('single-line command') }, ['command']), handler: tSendCommand },
  { name: 'read_console', risk: 'read', description: 'Read recent console/log lines.', inputSchema: S({ lines: { type: 'number' } }), handler: tReadConsole },

  // Group 2: Instances (4)
  { name: 'list_instances', risk: 'read', description: 'List all configured server instances (id, name, serverPath, status, active). Call FIRST to discover which instance to target.', inputSchema: S(), handler: tListInstances },
  { name: 'select_instance', risk: 'write', description: 'Make an instance the active one in the launcher.', inputSchema: S({ instance: STR('instance id (from list_instances)') }, ['instance']), handler: tSelectInstance },
  { name: 'create_instance', risk: 'write', description: 'Create a NEW server instance and download its server software (vanilla|paper|purpur|leaf|folia|fabric|forge|neoforge|spigot|velocity|pumpkin). Opens a folder picker in the app.', inputSchema: S({ software: STR('server software (default vanilla)'), version: STR('Minecraft version (optional; default = latest stable)'), name: STR('display name (optional)') }), handler: tCreateInstance },
  { name: 'get_instance_snapshot', risk: 'read', description: 'Read ONE instance\'s full state (status, console tail, live metrics, java, files) WITHOUT switching the active instance.', inputSchema: S({ instance: STR('instance id (from list_instances)'), lines: { type: 'number', description: 'console lines to return (default 100, max 2000)' } }, ['instance']), handler: tGetInstanceSnapshot },

  // Group 3: Diagnostics & Doctor (6)
  { name: 'diagnose_server', risk: 'read', description: 'Full server health check: folder, jar, Java, EULA, port, configs (YAML/TOML), world, backups, recent crash.', inputSchema: S(), handler: tDiagnoseServer },
  { name: 'doctor_report', risk: 'read', description: 'One-shot full report: diagnose + console analysis + performance + config + crash, combined.', inputSchema: S(), handler: tDoctorReport },
  { name: 'propose_fix', risk: 'read', description: 'Autonomous Doctor: gather port/mod-dep/crash-loop/RAM facts and return a structured repair plan without modifying anything.', inputSchema: S(), handler: tProposeFix },
  { name: 'apply_fix', risk: 'destroy', description: 'Autonomous Doctor: execute approved actions from a propose_fix plan. Always requires confirmation.', inputSchema: S({ actions: { type: 'array', description: 'plan[] entries from propose_fix: [{action, args}]', items: { type: 'object' } } }, ['actions']), handler: tApplyFix },
  { name: 'analyze_console', risk: 'read', description: 'Scan the console buffer for errors/warnings (OOM, port-busy, exceptions, lag), grouped and ranked.', inputSchema: S({ lines: { type: 'number', description: 'lines to scan (default 500, max 2000)' } }), handler: tAnalyzeConsole },
  { name: 'check_performance', risk: 'read', description: 'TPS/MSPT/CPU/RAM/players snapshot with threshold warnings.', inputSchema: S(), handler: tCheckPerformance },

  // Group 4: Content & Files (8)
  { name: 'list_content', risk: 'read', description: 'List installed plugins, mods, and datapacks with loader/compatibility flags.', inputSchema: S(), handler: tListContent },
  { name: 'search_marketplace', risk: 'read', description: 'Search Modrinth, Hangar, Spigot, CurseForge, or Pumpkin Market for plugins/mods/datapacks/modpacks. Auto-inherits active server MC version and loader.', inputSchema: S({ query: STR('search text'), kind: STR('plugin|mod|datapack|modpack'), source: STR('modrinth|hangar|spigot|curseforge|pumpkin'), version: STR('MC version'), loader: STR('neoforge|forge|fabric|quilt|pumpkin'), category: STR('optimization|library|qol|worldgen|admin|security|economy'), excludeClientOnly: { type: 'boolean', description: 'exclude client-only mods on Modrinth' }, limit: { type: 'number', description: 'items per page (default 12, max 25)' }, sort: STR('downloads|latest|relevance'), offset: { type: 'number', description: 'pagination offset (default 0)' } }), handler: tSearchMarketplace },
  { name: 'install_from_market', risk: 'write', description: 'Install a plugin/mod/datapack/modpack from Modrinth, Hangar, Spigot, CurseForge, or Pumpkin Market with loader/MC compatibility validation.', inputSchema: S({ id: STR('project id/slug (Hangar: owner/slug, Pumpkin: public_id)'), kind: STR('plugin|mod|datapack|modpack'), source: STR('modrinth|hangar|spigot|curseforge|pumpkin (default modrinth)'), version: STR('MC version'), versionId: STR('exact version id'), title: STR('title (optional)'), loader: STR('neoforge|forge|fabric|quilt|pumpkin'), env: STR('client|server|both'), force: { type: 'boolean', description: 'install even on a loader/MC mismatch' }, allowDowngrade: { type: 'boolean', description: 'allow installing an older version' }, verbose: { type: 'boolean', description: 'return full server file snapshot' } }, ['id']), handler: tInstallFromMarket },
  { name: 'check_updates', risk: 'read', description: 'Check installed plugins/mods/datapacks against registries for newer builds. Read-only.', inputSchema: S(), handler: tCheckUpdates },
  { name: 'update_content', risk: 'write', description: 'Install newer builds over installed plugins/mods (backs up replaced files).', inputSchema: S({ names: { type: 'array', items: { type: 'string' }, description: 'file names to update (optional, default all)' }, version: STR('target Minecraft version (optional)') }), handler: tUpdateContent },
  { name: 'validate_datapack', risk: 'read', description: 'Check a datapack pack.mcmeta pack_format against the server Minecraft version.', inputSchema: S({ name: STR('datapack folder or .zip name inside <world>/datapacks') }, ['name']), handler: tValidateDatapack },
  { name: 'read_file', risk: 'read', description: 'Read a text file inside the server folder (path-safe).', inputSchema: S({ path: STR('relative file path') }, ['path']), handler: tReadFile },
  { name: 'write_file', risk: 'write', description: 'Write a text file inside the server folder (atomic, path-safe).', inputSchema: S({ path: STR('relative path'), content: STR('full content') }, ['path', 'content']), handler: tWriteFile },

  // Group 5: Backups, Properties & Players (6)
  { name: 'create_backup', risk: 'write', description: 'Create a streaming ZIP world backup.', inputSchema: S(), handler: tCreateBackup },
  { name: 'restore_backup', risk: 'destroy', description: 'Safely restore a backup ZIP (atomic staging, overwrites worlds).', inputSchema: S({ name: STR('backup file name') }, ['name']), handler: tRestoreBackup },
  { name: 'get_properties', risk: 'read', description: 'Read parsed active server configuration (server.properties or pumpkin.toml).', inputSchema: S(), handler: tGetProperties },
  { name: 'set_property', risk: 'write', description: 'Set one server configuration key in server.properties or pumpkin.toml.', inputSchema: S({ key: STR('property key'), value: STR('value') }, ['key']), handler: tSetProperty },
  { name: 'list_players', risk: 'read', description: 'List online, whitelisted, banned, op, and known players.', inputSchema: S(), handler: tListPlayers },
  { name: 'player_action', risk: 'write', description: 'Moderate a player: op, deop, kick, ban, unban, whitelist_add, or whitelist_remove.', inputSchema: S({ action: STR('op|deop|kick|ban|unban|whitelist_add|whitelist_remove'), name: STR('player name (or IP when banning by IP)'), uuid: STR('known UUID (optional)'), reason: STR('kick/ban reason (optional)'), level: { type: 'number', description: 'operator level 1-4 for op on stopped server' }, ip: STR('ban by IP instead of name (optional)') }, ['action', 'name']), handler: tPlayerAction },
].map(t => ({
  ...t,
  annotations: { ...TOOL_ANNOTATIONS[t.risk], openWorldHint: OPEN_WORLD_TOOLS.has(t.name) },
  ...(OUTPUT_SCHEMAS[t.name] ? { outputSchema: OUTPUT_SCHEMAS[t.name] } : {}),
  ...(UI_META[t.name] ? { _meta: UI_META[t.name] } : {}),
}));

function getTool(name) { return TOOLS.find(t => t.name === name) || null; }

module.exports = { TOOLS, getTool, TOOL_ANNOTATIONS, OUTPUT_SCHEMAS, isSafeMcpJvmArgs, normalizePlanItem };
