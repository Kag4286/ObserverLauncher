// MCP prompts (v5.0.0). A prompt is a user-invokable WORKFLOW TEMPLATE that an MCP client shows as
// a menu (e.g. a slash command), so the user does not have to phrase the request themselves. This
// module is PURE (no I/O, no electron): it only builds the message list a client sends to the model.
// The bridge exposes it via prompts/list + prompts/get. Single source of truth — nothing is
// duplicated in bridge.js (only a name/title list for the offline fallback lives there).

// Wrap a text body into the MCP user-message shape. One helper so every prompt's build() returns the
// identical envelope (the no-dup guard rejects repeated inline object literals).
const userMsg = (text) => [{ role: 'user', content: { type: 'text', text } }];

// Each prompt: { name, title, description, arguments: [{name, description, required?}], build(args) }
// build(args) -> [{ role, content: { type: 'text', text } }]
const PROMPTS = [
  {
    name: 'diagnose_server',
    title: 'Diagnose my server',
    description: 'Run a full health check and explain what is wrong in plain language, with fixes.',
    arguments: [
      { name: 'instance', description: 'instance id (optional; default = the active server)', required: false },
    ],
    build: (a) => userMsg([
      'Check the health of my Minecraft server and explain the result in plain language.',
      a && a.instance ? `Target instance: ${a.instance} (call list_instances if you need the id).` : 'Use the active instance (call list_instances if unsure).',
      'Steps:',
      '1. Call doctor_report (one-shot).',
      '2. Summarise each check with its level (ok / warn / error) and, for anything not ok, what it means.',
      '3. For the top problems, give the concrete fix (the check already carries one).',
      '4. If a fix is a write/destroy action, tell me exactly what it will change and wait for my confirmation before calling apply_fix.',
    ].join('\n')),
  },
  {
    name: 'optimize_for_ram',
    title: 'Tune RAM and performance',
    description: 'Look at current memory, JVM args and metrics, then suggest memory/JVM tuning for my machine.',
    arguments: [
      { name: 'target_gb', description: 'memory to aim for in GB (optional)', required: false },
    ],
    build: (a) => userMsg([
      'Help me tune my server performance.',
      a && a.target_gb ? `I would like to target about ${a.target_gb} GB of RAM.` : 'Look at what I currently have.',
      'Steps:',
      '1. Call get_status, doctor_report, and check_performance to inspect memory, Java version, TPS/MSPT, and host headroom.',
      '2. Tell me if memory is too low (GC pressure / climbing RAM) or too high (wasting host RAM).',
      '3. Suggest memoryMin/memoryMax and JVM args (e.g. Aikar flags) for my server type and host.',
      '4. If you recommend a server.properties or config change, describe it and ask before calling set_property or write_file.',
    ].join('\n')),
  },
  {
    name: 'explain_last_crash',
    title: 'Explain the last crash',
    description: 'Find the newest crash report, explain the cause in plain language, and suggest a fix.',
    arguments: [],
    build: () => userMsg([
      'My server crashed. Explain why in plain language.',
      'Steps:',
      '1. Call diagnose_server and analyze_console (they inspect the newest crash report and console errors).',
      '2. Summarise the cause for a non-expert: what mod/jar or config is responsible, and the chain of events.',
      '3. Suggest the concrete next step (update/remove a mod, raise memory, change a setting).',
      '4. If relevant, also call doctor_report or propose_fix to get confirmed repair options.',
    ].join('\n')),
  },
  {
    name: 'set_up_paper_for_players',
    title: 'Set up a Paper server',
    description: 'Walk me through preparing a Paper server for a given player count.',
    arguments: [
      { name: 'players', description: 'expected number of players', required: false },
    ],
    build: (a) => userMsg([
      'Help me get a Paper server ready.',
      a && a.players ? `It should handle about ${a.players} players.` : 'It is for a small group.',
      'Note: creating a NEW server folder and choosing the software is GUI-only (I cannot set serverPath over MCP).',
      'Steps:',
      '1. Read get_status and get_properties to see the current folder, Java, software, and server.properties.',
      '2. Recommend the Minecraft version, memory and key server.properties (view-distance, simulation-distance, max-players) for that player count.',
      '3. Use doctor_report to sanity-check the configuration, and check_performance after it is running.',
      '4. For any change, tell me first and wait for confirmation before writing it.',
    ].join('\n')),
  },
  {
    name: 'audit_mods',
    title: 'Audit installed mods/plugins',
    description: 'Scan installed content for wrong-loader jars, Minecraft version incompatibilities, missing dependencies, duplicates, and conflicts.',
    arguments: [],
    build: () => userMsg([
      'Audit my installed mods and plugins for problems.',
      'Steps:',
      '1. Call list_content and diagnose_server (or doctor_report).',
      '2. Inspect authoritative metadata (mcRange, mcStatus, mcNote) rather than guessing from filenames (e.g. a 1.16.4 file on a 1.16.5 server with cross-patch compatibility is safe).',
      '3. Group the findings: wrong loader, Minecraft incompatibilities, duplicate modIds, client-only mods, missing required dependencies, declared conflicts.',
      '4. For each problem, name the file and the concrete fix (install dependency X, remove duplicate Y, disable Z).',
      '5. Offer to fix what is safe (propose_fix / apply_fix / install_from_market) and wait for confirmation.',
    ].join('\n')),
  },
  {
    name: 'safe_modpack_install',
    title: 'Install a modpack safely',
    description: 'Search, resolve a plan, show it to me, then install a modpack in one confirmed batch.',
    arguments: [
      { name: 'query', description: 'modpack name or topic to search for', required: true },
    ],
    build: (a) => userMsg([
      `I want to install a modpack: ${(a && a.query) || '(describe the pack)'}.`,
      'Steps:',
      '1. Call get_status and search_marketplace for matching mods/plugins compatible with the server MC version and loader.',
      '2. Review compatibility, server-side vs client-side requirements, and required dependencies, then show me the proposed list and any warnings.',
      '3. Do NOT install anything yet — wait for my confirmation.',
      '4. On my yes, call create_backup (if the server already has a world) then install_from_market for each approved item.',
    ].join('\n')),
  },
  {
    name: 'recover_corrupted_world',
    title: 'Recover corrupted world',
    description: 'Diagnose crash reports or logs for chunk corruption, identify faulty region files, and guide recovery.',
    arguments: [
      { name: 'instance', description: 'instance id (optional; default = active)', required: false },
    ],
    build: (a) => userMsg([
      'My Minecraft world seems corrupted or crashes on player join. Help me recover it safely.',
      a && a.instance ? `Target instance: ${a.instance}.` : 'Use the active instance.',
      'Steps:',
      '1. Call diagnose_server and read_console (plus analyze_console) to inspect the crash trace for corrupted chunk/region coordinates or ticking entities.',
      '2. Before modifying anything, call create_backup to take an immediate snapshot of the current state.',
      '3. Identify the problematic region file or entity, explain the options (deleting the corrupted chunk/region or restoring a backup), and wait for my confirmation.',
    ].join('\n')),
  },
  {
    name: 'update_minecraft_version',
    title: 'Plan a Minecraft version upgrade',
    description: 'Check current version, Java requirements, mod/plugin update availability and backup status before upgrading.',
    arguments: [
      { name: 'target_version', description: 'Minecraft version to target (e.g. 1.21.4)', required: true },
    ],
    build: (a) => userMsg([
      `I want to upgrade my server to Minecraft ${a?.target_version || 'the latest release'}. Help me plan and perform this safely.`,
      'Steps:',
      '1. Read get_status, doctor_report, and check_updates to check current software, Java version and plugin/mod updates.',
      '2. Check whether installed mods/plugins support the target Minecraft version.',
      '3. Verify if Java runtime needs upgrading for the target Minecraft version.',
      '4. If all checks pass, take a backup with create_backup before proceeding.',
    ].join('\n')),
  },
  {
    name: 'setup_geyser_bedrock',
    title: 'Set up Geyser for Bedrock cross-play',
    description: 'Check port configuration, search for Geyser and Floodgate, and guide Bedrock cross-play setup.',
    arguments: [],
    build: () => userMsg([
      'Help me set up GeyserMC and Floodgate so Bedrock players can join my Minecraft Java server.',
      'Steps:',
      '1. Call get_status and get_properties to check current server software and ports.',
      '2. Search for Geyser and Floodgate plugins/mods via search_marketplace.',
      '3. Explain port forwarding requirements (UDP 19132 for Bedrock) and offer to install with install_from_market after confirmation.',
      '4. If Geyser is already installed, run doctor_report and propose_fix to verify port and auth settings.',
    ].join('\n')),
  },
  {
    name: 'design_modpack',
    title: 'Design and curate a custom modpack',
    description: 'Inspect the server, choose server-only vs client+server mods cleanly using verified categories, plan dependencies, and install safely.',
    arguments: [
      { name: 'goal', description: 'gameplay or performance goal (e.g. "vanilla+ optimization", "co-op adventure")', required: false },
      { name: 'side', description: 'server-only (vanilla clients can join) or client-and-server', required: false },
      { name: 'instance', description: 'target instance id (optional; default = active)', required: false },
    ],
    build: (a) => userMsg([
      `Help me design and install a compatible mod/plugin stack${a && a.goal ? ` for: ${a.goal}` : ''}.`,
      a && a.instance ? `Target instance: ${a.instance}.` : 'Use the active instance.',
      a && a.side ? `Side constraint: ${a.side}.` : 'Ask/clarify whether joining players use Vanilla clients (server-only mods) or can install mods on their clients too (client+server).',
      'Follow this exact workflow:',
      '1. Inspect first: call get_status (exact MC version & loader), doctor_report, list_content, and read observer://guides/mod-stacks.',
      '2. Search intentionally: use search_marketplace with category (optimization, library, qol, worldgen) and excludeClientOnly:true (it auto-inherits the active server MC version and loader). Never install client-only mods (Sodium, Iris, Mod Menu, Oculus, Embeddium) on a dedicated server.',
      '3. Present the proposed stack grouped cleanly into Server-only, Both Client+Server required, and Required Dependencies, plus any Java/RAM/Fabric API warnings. Wait for my explicit confirmation.',
      '4. After confirmation, run create_backup (if a world exists), install approved items with install_from_market, and verify doctor_report reports no conflicts before starting the server.',
    ].join('\n')),
  },
];

function getPrompt(name) { return PROMPTS.find(p => p.name === name) || null; }
// The list form an MCP client sees (no build function).
function promptList() {
  return PROMPTS.map(p => ({ name: p.name, title: p.title, description: p.description, arguments: p.arguments }));
}

module.exports = { PROMPTS, getPrompt, promptList };
