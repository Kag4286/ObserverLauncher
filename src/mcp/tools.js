// MCP tool registry facade.
// Domain handlers live in ./tools-{status,files,content,players,diagnostics,lifecycle,instances}.js.
// Preserves 100% backward-compatible exports: { TOOLS, getTool, TOOL_ANNOTATIONS, OUTPUT_SCHEMAS, isSafeMcpJvmArgs }.
const { isSafeMcpJvmArgs } = require('../main/validate.js');
const {
  tGetStatus, tReadConsole, tListPrompts, tGetPrompt, tGetProperties, tGetRawProperties,
  tSetProperty, tSetRawProperties, tGetWorldInfo, tListWorlds, tListBackups,
  tGetNetworkInfo, tGetJavaInfo, tGetSettings, tSetSetting, tGetSchedule, tSetSchedule,
  tListWaypoints, tReadAuditLog,
} = require('./tools-status.js');
const {
  tListFiles, tReadFile, tSearchFiles, tReadManyFiles, tWriteFile, tEditFile,
  tValidateDatapack, tExtractDatapack, tCreateBackup, tDeleteBackup, tRestoreBackup,
} = require('./tools-files.js');
const {
  tListContent, tCheckModCompat, tSearchMarketplace, tListMarketVersions, tSearchModpacks,
  tInstallFromMarket, tInstallLocalJar, tImportModpackPath, tExportModpack,
  normalizePlanItem, tPlanModpack, tAssembleModpack, tDeleteContent, tToggleContent,
  tCheckUpdates, tUpdateContent, tRollbackContentUpdate,
} = require('./tools-content.js');
const {
  tListPlayers, tReadPlayer, tSavePlayerData, tOpPlayer, tWhitelistPlayer, tBanPlayer, tKickPlayer,
} = require('./tools-players.js');
const {
  tReadCrashReport, tDiagnoseServer, tAnalyzeConsole, tExplainCrash, tListCrashReports,
  tReadServerLog, tCheckPerformance, tGetMetricsHistory, tValidateConfig, tCheckPort,
  tDoctorReport, tProposeFix, tApplyFix,
} = require('./tools-diagnostics.js');
const {
  tStartServer, tStopServer, tForceStopServer, tSendCommand, tInstallJava,
  tApplyGeyserFix, tPrepareAndStart, tSafeRestart,
} = require('./tools-lifecycle.js');
const {
  tListInstances, tGetInstanceSnapshot, tSelectInstance, tStartInstance, tStopInstance, tCreateInstance,
} = require('./tools-instances.js');

const S = (props, required) => ({ type: 'object', properties: props || {}, required: required || [] });
const STR = desc => ({ type: 'string', description: desc });

const TOOL_ANNOTATIONS = {
  read:    { readOnlyHint: true,  destructiveHint: false, idempotentHint: true,  openWorldHint: false },
  write:   { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  destroy: { readOnlyHint: false, destructiveHint: true,  idempotentHint: false, openWorldHint: false },
};
const OPEN_WORLD_TOOLS = new Set([
  'search_marketplace', 'list_market_versions', 'search_modpacks', 'install_from_market',
  'install_local_jar', 'import_modpack_path', 'export_modpack', 'plan_modpack',
  'assemble_modpack', 'install_java', 'check_updates', 'update_content',
]);
const OUTPUT_SCHEMAS = {
  get_status: S({ status: STR('running|starting|stopping|stopped'), running: { type: 'boolean' }, serverPath: { type: ['string', 'null'] }, jar: { type: ['string', 'null'] }, launchScript: { type: ['string', 'null'] }, software: { type: ['string', 'null'] }, mc: { type: ['string', 'null'] }, loader: { type: ['string', 'null'] }, javaRequired: { type: ['number', 'null'] } }),
  list_players: S({ online: { type: 'array', items: { type: 'object' } }, whitelist: { type: 'array', items: { type: 'object' } }, banned: { type: 'array', items: { type: 'object' } }, ops: { type: 'array', items: { type: 'object' } }, known: { type: 'array', items: { type: 'object' } } }),
  list_content: S({ plugins: { type: 'array', items: { type: 'object' } }, mods: { type: 'array', items: { type: 'object' } }, datapacks: { type: 'array', items: { type: 'object' } } }),
  list_instances: S({ instances: { type: 'array', items: { type: 'object' } }, activeInstanceId: { type: ['string', 'null'] } }),
  get_instance_snapshot: S({ id: STR('instance id'), name: { type: ['string', 'null'] }, serverPath: { type: ['string', 'null'] }, status: STR(''), running: { type: 'boolean' }, logs: { type: 'array', items: { type: 'string' } }, metricsSamples: { type: 'number' }, active: { type: 'boolean' } }),
  get_properties: { type: 'object', additionalProperties: { type: 'string' } },
  get_metrics_history: S({ samples: { type: 'array', items: { type: 'object' } }, count: { type: 'number' } }),
  check_performance: S({ running: { type: 'boolean' }, tps: { type: ['number', 'null'] }, mspt: { type: ['number', 'null'] }, cpu: { type: ['number', 'null'] }, ram: { type: ['number', 'null'] }, players: { type: ['number', 'null'] }, notes: { type: 'array', items: { type: 'object' } } }),
  diagnose_server: S({ checks: { type: 'array', items: { type: 'object' } }, healthy: { type: 'boolean' } }),
  doctor_report: S({ healthy: { type: ['boolean', 'null'] }, checks: { type: 'array', items: { type: 'object' } } }),
  analyze_console: S({ scanned: { type: 'number' }, errors: { type: 'number' }, warns: { type: 'number' }, issues: { type: 'array', items: { type: 'object' } } }),
  explain_crash: S({ found: { type: 'boolean' }, description: { type: 'string' }, cause: { type: 'string' }, classification: { type: 'object' } }),
  list_crash_reports: S({ count: { type: 'number' }, reports: { type: 'array', items: { type: 'object' } } }),
  read_audit_log: S({ lines: { type: 'array', items: { type: 'string' } }, count: { type: 'number' } }),
  check_updates: S({ updates: { type: 'number' }, items: { type: 'array', items: { type: 'object' } } }),
  propose_fix: S({ plan: { type: 'array', items: { type: 'object' } }, summary: { type: 'string' } }),
  list_market_versions: S({ versions: { type: 'array', items: { type: 'object' } }, count: { type: 'number' } }),
  search_marketplace: S({ items: { type: 'array', items: { type: 'object' } }, total: { type: 'number' } }),
};

const UI_META = {
  get_metrics_history: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
  diagnose_server: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
  doctor_report: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
  list_players: { ui: { resourceUri: 'ui://observerlauncher/dashboard', visibility: ['model', 'app'] } },
};

const TOOLS = [
  { name: 'get_status', risk: 'read', description: 'Server status, folder, jar, software and Java info.', inputSchema: S(), handler: tGetStatus },
  { name: 'read_console', risk: 'read', description: 'Recent console/log lines.', inputSchema: S({ lines: { type: 'number' } }), handler: tReadConsole },
  { name: 'list_players', risk: 'read', description: 'Online, whitelisted, banned, op and known players.', inputSchema: S(), handler: tListPlayers },
  { name: 'get_player_data', risk: 'read', description: 'Read one player .dat (vitals, inventory/ender chest with Shulker/Bundle contents, spawn point, last death location, stats and advancements) by UUID or name.', inputSchema: S({ uuid: STR('player UUID (optional)'), name: STR('player name (optional)') }), handler: tReadPlayer },
  { name: 'list_files', risk: 'read', description: 'List a directory inside the server folder.', inputSchema: S({ path: STR('relative dir, default .') }), handler: tListFiles },
  { name: 'list_prompts', risk: 'read', description: 'List available workflow prompt templates (name, title, description, arguments).', inputSchema: S(), handler: tListPrompts },
  { name: 'get_prompt', risk: 'read', description: 'Get the sequence of messages for a specific workflow prompt.', inputSchema: S({ name: STR('prompt name'), arguments: { type: 'object', description: 'arguments object for the prompt (optional)' } }, ['name']), handler: tGetPrompt },
  { name: 'read_file', risk: 'read', description: 'Read a text file inside the server folder.', inputSchema: S({ path: STR('relative file path') }, ['path']), handler: tReadFile },
  { name: 'search_files', risk: 'read', description: 'Grep text files inside the server folder.', inputSchema: S({ query: STR('substring') }, ['query']), handler: tSearchFiles },
  { name: 'list_content', risk: 'read', description: 'Plugins, mods and datapacks (mods carry a loader flag + loaderMismatch when they do not match the server).', inputSchema: S(), handler: tListContent },
  { name: 'check_updates', risk: 'read', description: 'Check the install manifest against the registry for newer builds of installed plugins/mods. Read-only.', inputSchema: S(), handler: tCheckUpdates },
  { name: 'update_content', risk: 'write', description: 'Install newer builds over installed plugins/mods (backs up the replaced file). Pass names[] to limit to specific files; omit to update everything with an update. Pass version to also move to a new Minecraft version. One confirmation for the batch.', inputSchema: S({ names: { type: 'array', items: { type: 'string' }, description: 'file names to update (optional, default all)' }, version: STR('target Minecraft version, e.g. 1.21.4 (optional; default = the version each item was installed for)') }), handler: tUpdateContent },
  { name: 'rollback_content_update', risk: 'write', description: 'Roll back the most recent content update batch (or a specific sessionId) using the automated backups. Refuses while the server runs.', inputSchema: S({ sessionId: STR('update session id to roll back (optional; default = the most recent pending or active update session)') }), handler: tRollbackContentUpdate },
  { name: 'check_mod_compat', risk: 'read', description: 'Pre-start scan of mods/: reports wrong-loader jars, Minecraft version incompatibilities (evaluating authoritative metadata and cross-patch bridges), duplicate modIds, client-only mods, MISSING required dependencies, and CONFLICTS. Run before start_server to catch crashes early.', inputSchema: S(), handler: tCheckModCompat },
  { name: 'read_crash_report', risk: 'read', description: 'Read a crash-report from crash-reports/ (default newest; pass name). Path is confined to the server folder (unlike read_file, which is rooted at the project).', inputSchema: S({ name: STR('crash report file name (optional, default newest)') }), handler: tReadCrashReport },
  { name: 'get_properties', risk: 'read', description: 'Parsed server.properties.', inputSchema: S(), handler: tGetProperties },
  { name: 'get_raw_properties', risk: 'read', description: 'Raw velocity.toml content.', inputSchema: S(), handler: tGetRawProperties },
  { name: 'get_world_info', risk: 'read', description: 'Seed, spawn, players and waypoints.', inputSchema: S(), handler: tGetWorldInfo },
  { name: 'list_worlds', risk: 'read', description: 'World folders.', inputSchema: S(), handler: tListWorlds },
  { name: 'list_backups', risk: 'read', description: 'Backup files with size + date.', inputSchema: S(), handler: tListBackups },
  { name: 'get_network_info', risk: 'read', description: 'LAN IPs and server port.', inputSchema: S(), handler: tGetNetworkInfo },
  { name: 'get_java_info', risk: 'read', description: 'Detected Java version/path/arch.', inputSchema: S(), handler: tGetJavaInfo },
  { name: 'search_marketplace', risk: 'read', description: 'Search Modrinth, Hangar, Spigot, CurseForge, or Pumpkin Market for plugins/mods/datapacks/modpacks. Automatically inherits active server MC version, loader, default source (pumpkin for PumpkinMC servers), and default kind when omitted.', inputSchema: S({ query: STR('search text'), kind: STR('plugin|mod|datapack|modpack (auto-detected from active server if omitted)'), source: STR('modrinth|hangar|spigot|curseforge|pumpkin (default modrinth, or pumpkin on PumpkinMC servers)'), version: STR('MC version (default = active server version)'), loader: STR('neoforge|forge|fabric|quilt|pumpkin (default = active server loader)'), category: STR('optimization|library|qol|worldgen|admin|security|economy (optional)'), excludeClientOnly: { type: 'boolean', description: 'exclude client-only (server_side=unsupported) mods on Modrinth (default false)' }, limit: { type: 'number', description: 'items per page (default 12, max 25)' }, sort: STR('downloads|latest|relevance'), offset: { type: 'number', description: 'pagination offset (default 0)' } }), handler: tSearchMarketplace },
  { name: 'list_market_versions', risk: 'read', description: 'Versions of a project (Modrinth, Hangar, CurseForge, or Pumpkin Market). Pick a versionId then install_from_market.', inputSchema: S({ id: STR('project id/slug (Hangar: owner/slug)'), source: STR('modrinth|hangar|curseforge|pumpkin (default modrinth)'), version: STR('MC version (optional filter)'), loader: STR('neoforge|forge|fabric|quilt|pumpkin (optional filter)'), limit: { type: 'number', description: 'max versions (default 25, max 100)' } }, ['id']), handler: tListMarketVersions },
  { name: 'diagnose_server', risk: 'read', description: 'Full server health check: folder, jar, Java version/arch, EULA, port, world, backups, recent crash. Returns per-check level (ok/warn/error) + fixes.', inputSchema: S(), handler: tDiagnoseServer },
  { name: 'analyze_console', risk: 'read', description: 'Scan the console buffer for errors/warnings (OOM, port-busy, exceptions, lag), grouped and ranked.', inputSchema: S({ lines: { type: 'number', description: 'lines to scan (default 500, max 2000)' } }), handler: tAnalyzeConsole },
  { name: 'explain_crash', risk: 'read', description: 'Summarise a crash-report (default: newest; pass name to read an older one from list_crash_reports).', inputSchema: S({ name: STR('crash report file name (optional, default newest)') }), handler: tExplainCrash },
  { name: 'list_crash_reports', risk: 'read', description: 'List all crash-reports (name, mtime, size), newest first.', inputSchema: S(), handler: tListCrashReports },
  { name: 'read_server_log', risk: 'read', description: 'Tail the server log file (logs/latest.log by default) - last N lines, bounded size, survives restarts. Use this to see what happened on a previous run.', inputSchema: S({ file: STR('log file name inside logs/ (default latest.log)'), lines: { type: 'number', description: 'max lines to return (default 200, max 2000)' }, maxBytes: { type: 'number', description: 'max bytes read from the end (default 512KB, max 4MB)' } }), handler: tReadServerLog },
  { name: 'check_performance', risk: 'read', description: 'TPS/MSPT/players snapshot with threshold warnings (does the server keep up?).', inputSchema: S(), handler: tCheckPerformance },
  { name: 'get_metrics_history', risk: 'read', description: 'Time series of sampled metrics (tps, mspt, cpu, ram, players) so you can tell if memory is climbing or when TPS dropped. Downsampled to a bounded count.', inputSchema: S({ minutes: { type: 'number', description: 'window in minutes (default 30, max 180)' }, max_samples: { type: 'number', description: 'max samples returned (default 500, max 1000)' } }), handler: tGetMetricsHistory },
  { name: 'validate_config', risk: 'read', description: 'Validate server.properties: port, level-name exists, view-distance, simulation-distance, max-players.', inputSchema: S(), handler: tValidateConfig },
  { name: 'check_port', risk: 'read', description: 'Check whether the server port is free (bind test).', inputSchema: S({ port: { type: 'number', description: 'port to test (default: server-port)' } }), handler: tCheckPort },
  { name: 'read_many_files', risk: 'read', description: 'Read up to 5 text files in one call (batch, cheaper than 5 read_file calls).', inputSchema: S({ paths: { type: 'array', items: { type: 'string' }, description: 'relative file paths (max 5)' } }, ['paths']), handler: tReadManyFiles },
  { name: 'doctor_report', risk: 'read', description: 'One-shot full report: diagnose + console analysis + performance + config + crash, combined.', inputSchema: S(), handler: tDoctorReport },
  { name: 'read_audit_log', risk: 'read', description: 'Recent MCP write/destroy actions (what an assistant changed), newest last.', inputSchema: S({ lines: { type: 'number', description: 'lines (default 100, max 500)' } }), handler: tReadAuditLog },
  { name: 'propose_fix', risk: 'read', description: 'Autonomous Doctor: gather port/mod-dep/crash-loop/RAM facts and return a STRUCTURED repair plan (change_port, install_dependency, tune_performance, restore_backup). Changes NOTHING - show the plan to the user, then call apply_fix.', inputSchema: S(), handler: tProposeFix },
  { name: 'start_server', risk: 'write', description: 'Start the server.', inputSchema: S(), handler: tStartServer },
  { name: 'send_console_command', risk: 'write', description: 'Send one command to the running server.', inputSchema: S({ command: STR('single-line command') }, ['command']), handler: tSendCommand },
  { name: 'set_property', risk: 'write', description: 'Set one server.properties key.', inputSchema: S({ key: STR('property key'), value: STR('value') }, ['key']), handler: tSetProperty },
  { name: 'set_raw_properties', risk: 'write', description: 'Replace velocity.toml content.', inputSchema: S({ content: STR('full file') }, ['content']), handler: tSetRawProperties },
  { name: 'apply_geyser_fix', risk: 'write', description: 'Repair the safe GeyserMC config problems (clone-remote-port, remote.auth-type, advanced.bedrock.use-haproxy-protocol) in Geyser config.yml. Writes at the line level with a timestamped backup; never re-serializes the file. Pass includeBedrockPort:true to also reset bedrock.port to 19132.', inputSchema: S({ includeBedrockPort: { type: 'boolean', description: 'also reset bedrock.port to 19132 (default false)' } }), handler: tApplyGeyserFix },
  { name: 'write_file', risk: 'write', description: 'Write a text file inside the server folder.', inputSchema: S({ path: STR('relative path'), content: STR('full content') }, ['path', 'content']), handler: tWriteFile },
  { name: 'edit_file', risk: 'write', description: 'Replace oldString with newString in a file.', inputSchema: S({ path: STR('relative path'), oldString: STR('exact text'), newString: STR('replacement'), replaceAll: { type: 'boolean', description: 'replace all occurrences of oldString (default false)' } }, ['path', 'oldString', 'newString']), handler: tEditFile },
  { name: 'create_backup', risk: 'write', description: 'Create a world backup (ZIP).', inputSchema: S(), handler: tCreateBackup },
  { name: 'get_settings', risk: 'read', description: 'Read launcher settings (RAM, Java, auto-restart, locale, backup interval).', inputSchema: S(), handler: tGetSettings },
  { name: 'get_schedule', risk: 'read', description: 'Read the server schedule (enabled, start/stop time, weekdays).', inputSchema: S(), handler: tGetSchedule },
  { name: 'list_waypoints', risk: 'read', description: 'List World Map waypoints (id, name, x, z, dimension).', inputSchema: S(), handler: tListWaypoints },
  { name: 'install_java', risk: 'write', description: 'Download and install a portable Java runtime (Adoptium) matching the server needs.', inputSchema: S(), handler: tInstallJava },
  { name: 'set_setting', risk: 'write', description: 'Change one launcher setting (memoryMin/Max, autoRestart, autoEula, autoBackupMinutes, locale, jvmArgs). serverPath is NOT settable.', inputSchema: S({ key: STR('setting name'), value: { description: 'new value' } }, ['key', 'value']), handler: tSetSetting },
  { name: 'set_schedule', risk: 'write', description: 'Set the server schedule. Any of enabled (bool), startTime/stopTime (HH:MM 24h or ""), days (array of mon..sun, empty = every day).', inputSchema: S({ enabled: { type: 'boolean', description: 'true = scheduler on' }, startTime: STR('HH:MM (24h) or empty to disable'), stopTime: STR('HH:MM (24h) or empty to disable'), days: { type: 'array', items: { type: 'string' }, description: 'weekdays mon..sun (empty = every day)' } }), handler: tSetSchedule },
  { name: 'kick_player', risk: 'write', description: 'Kick an online player from the running server.', inputSchema: S({ name: STR('player name'), reason: STR('kick reason (optional)') }, ['name']), handler: tKickPlayer },
  { name: 'search_modpacks', risk: 'read', description: 'Search Modrinth for installable modpacks. Auto-inherits active server MC version and mod loader when omitted. Install one with install_from_market { kind: "modpack", id }.', inputSchema: S({ query: STR('search text'), version: STR('MC version (default = active server version)'), loader: STR('neoforge|forge|fabric|quilt (default = active server loader if modded)'), limit: { type: 'number', description: 'items per page (default 12, max 25)' }, sort: STR('downloads|latest|relevance'), offset: { type: 'number', description: 'pagination offset (default 0)' } }), handler: tSearchModpacks },
  { name: 'install_from_market', risk: 'write', description: 'Install a plugin/mod/datapack/MODPACK from Modrinth, Hangar, Spigot, CurseForge, or Pumpkin Market (same resolver as the GUI). Refuses a build whose loader/MC does not match the server, or one OLDER than the installed version (pass force:true / allowDowngrade:true to override).', inputSchema: S({ id: STR('project id/slug (Hangar: owner/slug, Pumpkin: public_id)'), kind: STR('plugin|mod|datapack|modpack'), source: STR('modrinth|hangar|spigot|curseforge|pumpkin (default modrinth)'), version: STR('MC version'), versionId: STR('exact Modrinth version id'), title: STR('title (Spigot/Pumpkin, optional)'), loader: STR('neoforge|forge|fabric|quilt|pumpkin (optional, filter download by loader)'), env: STR('client|server|both (optional, recorded in the manifest)'), force: { type: 'boolean', description: 'install even on a loader/MC mismatch (default false)' }, allowDowngrade: { type: 'boolean', description: 'allow installing an older version over a newer one (default false)' }, verbose: { type: 'boolean', description: 'return the full server file snapshot (default false, lean result)' } }, ['id']), handler: tInstallFromMarket },
  { name: 'install_local_jar', risk: 'write', description: 'Copy a local .jar into plugins/mods.', inputSchema: S({ path: STR('absolute source path'), kind: STR('plugin|mod|datapack') }, ['path']), handler: tInstallLocalJar },
  { name: 'import_modpack_path', risk: 'write', description: 'Import a .mrpack from a local path.', inputSchema: S({ path: STR('absolute .mrpack path') }, ['path']), handler: tImportModpackPath },
  { name: 'export_modpack', risk: 'write', description: 'Export current setup to a .mrpack at a path.', inputSchema: S({ path: STR('absolute destination .mrpack') }, ['path']), handler: tExportModpack },
  { name: 'plan_modpack', risk: 'read', description: 'Resolve candidate projects into an install plan: auto-inherits active server MC/loader/kind when omitted, follows required Modrinth dependencies up to depth 3 (including unpinned deps), enriches client/server sideRequirement (server-only vs both-required vs client-only), and checks conflicts against already-installed mods. Read-only. Show the plan to the user, then call assemble_modpack.', inputSchema: S({ items: { type: 'array', description: 'candidates: [{ id, source?, kind?, version?, loader?, versionId?, env? }]', items: { type: 'object' } }, resolveDeps: { type: 'boolean', description: 'include required Modrinth dependencies (default true)' }, max: { type: 'number', description: 'max items in the plan (default 50)' } }, ['items']), handler: tPlanModpack },
  { name: 'assemble_modpack', risk: 'write', description: 'Install a whole list of projects in one confirmed batch (from plan_modpack), auto-inheriting active server MC/loader/kind and running a post-install JAR compatibility scan (postInstallCompat). One confirmation for the entire batch.', inputSchema: S({ items: { type: 'array', description: 'items: [{ id, source?, kind?, version?, loader?, versionId?, title?, env? }]', items: { type: 'object' } }, force: { type: 'boolean', description: 'install even on a loader/MC mismatch (default false)' } }, ['items']), handler: tAssembleModpack },
  { name: 'prepare_and_start', risk: 'write', description: 'Diagnose first (refuse on hard errors) -> create a safety backup -> start the server.', inputSchema: S(), handler: tPrepareAndStart },
  { name: 'safe_restart', risk: 'destroy', description: 'Back up, gracefully stop (waits up to 30s), then start again. Stops a running server - always requires confirmation (same class as stop_server).', inputSchema: S(), handler: tSafeRestart },
  { name: 'save_player_data', risk: 'write', description: 'Apply edits to a player .dat (health/food/xp/gamemode/pos/dimension). Server must be stopped; a backup is written first.', inputSchema: S({ uuid: STR('player UUID'), changes: { type: 'object', description: 'health, food, saturation, xpLevel, xpTotal, gameType, pos ([x,y,z] rescue), dimension (e.g. minecraft:overworld)' }, clearInventory: { type: 'boolean', description: 'also clear inventory + equipment' } }, ['uuid']), handler: tSavePlayerData },
  { name: 'op_player', risk: 'write', description: 'Grant or revoke operator. level 1-4 applies when the server is STOPPED (writes ops.json); a running server always grants level 4 (vanilla /op has no level arg).', inputSchema: S({ name: STR('player name'), uuid: STR('known UUID (optional)'), on: { type: 'boolean', description: 'true = op, false = deop' }, level: { type: 'number', description: 'operator level 1-4 (default 4; stopped server only)' } }, ['name']), handler: tOpPlayer },
  { name: 'whitelist_player', risk: 'write', description: 'Add or remove from the whitelist.', inputSchema: S({ name: STR('player name'), uuid: STR('known UUID (optional)'), add: { type: 'boolean', description: 'true = add, false = remove' } }, ['name']), handler: tWhitelistPlayer },
  { name: 'ban_player', risk: 'write', description: 'Ban or unban a player, or ban/unban an IP with ip.', inputSchema: S({ name: STR('player name (or IP if banning by IP)'), uuid: STR('known UUID (optional)'), ban: { type: 'boolean', description: 'true = ban, false = unban' }, reason: STR('ban reason (optional)'), ip: STR('ban by IP instead of name (optional)') }, ['name']), handler: tBanPlayer },
  { name: 'create_instance', risk: 'write', description: 'Create a NEW server instance and download its server jar. Opens a folder picker in the app for the user to choose an empty folder (the AI cannot pass a path). Pass software (vanilla|paper|purpur|leaf|folia|fabric|forge|neoforge|spigot|velocity) + optional version and name. The new instance becomes active.', inputSchema: S({ software: STR('server software (default vanilla)'), version: STR('Minecraft version (optional; default = latest stable)'), name: STR('display name (optional)') }), handler: tCreateInstance },
  { name: 'list_instances', risk: 'read', description: 'List all configured server instances (id, name, serverPath, status, active). Call this FIRST to discover which instance to target, then pass instance: <id> to other tools.', inputSchema: S(), handler: tListInstances },
  { name: 'get_instance_snapshot', risk: 'read', description: 'Read ONE instance\'s full state (status, console tail, live metrics, java, files) WITHOUT making it active - use to inspect/compare a background server without disturbing the user\'s GUI.', inputSchema: S({ instance: STR('instance id (from list_instances)'), lines: { type: 'number', description: 'console lines to return (default 100, max 2000)' } }, ['instance']), handler: tGetInstanceSnapshot },
  { name: 'select_instance', risk: 'write', description: 'Make an instance the ACTIVE one (subsequent tools without an instance param target it). NOTE: this switches the user\'s GUI to that instance too - prefer passing an optional instance: <id> to the specific tool, or get_instance_snapshot, when you only need to read.', inputSchema: S({ instance: STR('instance id (from list_instances)') }, ['instance']), handler: tSelectInstance },
  { name: 'start_instance', risk: 'write', description: 'Start a specific instance by id (defaults to the active one).', inputSchema: S({ instance: STR('instance id (optional, default active)') }), handler: tStartInstance },
  { name: 'stop_instance', risk: 'destroy', description: 'Gracefully stop a specific instance by id (defaults to the active one).', inputSchema: S({ instance: STR('instance id (optional, default active)') }), handler: tStopInstance },
  { name: 'stop_server', risk: 'destroy', description: 'Gracefully stop the server.', inputSchema: S(), handler: tStopServer },
  { name: 'force_stop_server', risk: 'destroy', description: 'Kill the server process tree.', inputSchema: S(), handler: tForceStopServer },
  { name: 'delete_content', risk: 'destroy', description: 'Delete a plugin/mod/datapack file.', inputSchema: S({ kind: STR('plugin|mod|datapack'), name: STR('file name'), verbose: { type: 'boolean', description: 'return the full server file snapshot (default false, lean result)' } }, ['name']), handler: tDeleteContent },
  { name: 'toggle_content', risk: 'write', description: 'Enable or disable a plugin/mod/datapack by renaming <name> <-> <name>.disabled (no data loss, unlike delete).', inputSchema: S({ kind: STR('plugin|mod|datapack'), name: STR('file name'), action: STR('enable|disable|toggle (default)'), verbose: { type: 'boolean', description: 'return the full server file snapshot (default false, lean result)' } }, ['name']), handler: tToggleContent },
  { name: 'validate_datapack', risk: 'read', description: "Check a datapack's pack.mcmeta pack_format against the server's Minecraft version so a mismatch (which fails to load or crashes) is caught before starting.", inputSchema: S({ name: STR('datapack folder or .zip name inside <world>/datapacks') }, ['name']), handler: tValidateDatapack },
  { name: 'extract_datapack', risk: 'write', description: 'Extract a .zip datapack into a folder (folder datapacks are easier to edit + load). Safe: reuses the zip-slip guarded extractor.', inputSchema: S({ name: STR('.zip datapack file name'), removeZip: { type: 'boolean', description: 'delete the .zip after a successful extract (default false)' } }, ['name']), handler: tExtractDatapack },
  { name: 'delete_backup', risk: 'destroy', description: 'Delete a backup ZIP.', inputSchema: S({ name: STR('backup file name') }, ['name']), handler: tDeleteBackup },
  { name: 'restore_backup', risk: 'destroy', description: 'Restore a backup (overwrites worlds).', inputSchema: S({ name: STR('backup file name') }, ['name']), handler: tRestoreBackup },
  { name: 'apply_fix', risk: 'destroy', description: 'Autonomous Doctor: execute the actions from a propose_fix plan (change_port, install_dependency, tune_performance, restore_backup). Always requires confirmation. Pass the plan entries you showed the user.', inputSchema: S({ actions: { type: 'array', description: 'plan[] entries from propose_fix: [{action, args}]', items: { type: 'object' } } }, ['actions']), handler: tApplyFix },
].map(t => ({
  ...t,
  annotations: { ...TOOL_ANNOTATIONS[t.risk], openWorldHint: OPEN_WORLD_TOOLS.has(t.name) },
  ...(OUTPUT_SCHEMAS[t.name] ? { outputSchema: OUTPUT_SCHEMAS[t.name] } : {}),
  ...(UI_META[t.name] ? { _meta: UI_META[t.name] } : {}),
}));

function getTool(name) { return TOOLS.find(t => t.name === name) || null; }

module.exports = { TOOLS, getTool, TOOL_ANNOTATIONS, OUTPUT_SCHEMAS, isSafeMcpJvmArgs, normalizePlanItem };
