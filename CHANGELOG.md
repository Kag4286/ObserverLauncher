# Changelog

All notable changes to ObserverLauncher are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

> **Two-track release notes (commitment, from 1.3.0 onward).** This file is the *developer*
> changelog: it documents modules, functions, flags and root causes. It is NOT what users read.
> Every GitHub Release ALSO gets a separate, plain-English summary written for non-technical users —
> what they can now do, what got better, what to watch out for, with no jargon. The two are kept in
> sync: a change lands here and in the release summary. Starting with 1.3.0, no release ships
> without its user-facing summary.

## [12.1.0] - 2026-12-09

**Player Inspector 3.0 Visual Overhaul: Full Armor Trim Compositing, Animated Enchantment Glint, Zero Z-Fighting Armor Hierarchy, Skin-Matched Armor Lighting, 3D Extruded Voxel Held Items, and Pixel-Art 3D Shields.**

### 3D Player Inspector & Texture Pipeline (`src/renderer/js/players/stage3d.entry.js`, `src/main/textures.js`, `tests/v12-refactor.test.js`):
- **Full Armor Trim Support:** Added `trim` and `trimlegs` kinds to `src/main/textures.js` (`trimCandidates()` supporting both 1.21.2+ `trims/entity/humanoid(_leggings)/` and 1.20-1.21.1 `trims/models/armor/` from local client JARs and CDN fallback). In `stage3d.entry.js`, `buildCompositedArmorTexture()` composites vanilla trim patterns remapped through all 11 material palettes (`quartz`, `iron`, `netherite`, `redstone`, `copper`, `gold`, `emerald`, `diamond`, `lapis`, `amethyst`, `resin`, plus `_darker` same-material variants) directly onto the base armor canvas texture.
- **Zero Z-Fighting Armor & Glint Hierarchy:** Switched closed armor shells to `THREE.FrontSide`, established strict `renderOrder` (`0` skin, `1` leggings, `2` chestplate/boots, `3` helmet, `10` glint) and per-limb `polygonOffsetFactor` separation (distinct left/right leg and boot offsets, outward sleeve offset, raised helmet chin at `y = 4.15`), and moved enchantment glint onto shared geometry using `THREE.LessEqualDepth` + `depthWrite: false` + `polygonOffsetFactor: -5`.
- **Skin-Matched Lighting & Leather Dyeing:** Aligned `loadPixelTexture()` color space with `skinview3d`'s linear pipeline so dark armor sets (such as Netherite) are no longer gamma-crushed; added base-pixel tinting for dyed and default undyed leather armor (`#a06540`).
- **Animated Enchantment Glint:** Added `isItemEnchanted()`, `makeAlphaMaskTexture()`, and `createEnchantGlintTexture()` so enchanted armor, tools, weapons, shields, and innate-glint items render a smooth diagonal purple shimmer masked strictly to opaque pixels.
- **3D Voxel Held Items & Vanilla Pixel-Art Shield:** Replaced flat 2D item planes with 1-pixel-thick 3D voxel-extruded meshes (`buildExtrudedItemGeometry()`) with authentic third-person grip orientation (`-Math.PI / 2` forward-up tool hold, snug palm hold for standard items), and upgraded `buildShieldGroup()` with a pixel-art 12x22 oak-plank + iron-rim texture, rear grip handle, and forearm placement.

## [12.0.0] - 2026-12-08

**Major Architecture & UX Release: Curated Pure-JS Dependencies, Player Inspector 3.0 (skinview3d + Multi-Mod Skins + Portrait Stage + Snapshots), Datapack Overlap Detection, HTML Partials Build, MCP 30-Tool Curation, and Horizon Removal.**

### Architecture & Curated Dependencies:
- **Streaming ZIP & Config Parsers (`src/main/jar-reader.js`, `src/main/backups.js`, `src/main/pumpkin-config.js`, `src/main/yaml-config.js`):** Adopted `yauzl` and `yazl` for streaming ZIP/JAR inspection and backup creation with symlink/Zip-Slip guards; adopted `smol-toml` (`pumpkin.toml`) and `yaml` (`yaml-config.js`) for spec-compliant config parsing.
- **Renderer Partials & 3D Stage Bundle (`scripts/build-ui.js`, `src/renderer/shell.html`, `src/renderer/partials/*.html`):** Split monolithic `index.html` into domain HTML partials assembled at build time alongside the `esbuild` bundle for `src/renderer/js/players/stage3d.entry.js` (`src/renderer/dist/player-stage3d.bundle.js`).
- **Horizon Removal:** Removed discontinued Horizon engine adapter, config/prepare modules, and Horizon-specific tests (`src/main/adapters/horizon.js`, `src/main/horizon-config.js`, `src/main/horizon-prepare.js`, `tests/horizon-*.test.js`).
- **MCP Tool Curation (`src/mcp/tools.js`, `src/mcp/tools-*.js`):** Curated the Local MCP Server surface from 80 to 30 core tools while preserving safety tiers, JSONL audit logging, and secret masking.

### Player Inspector 3.0 & Multi-Mod Skin Support:
- **Portrait 3D Stage & Armor Rendering (`src/renderer/js/players/stage3d.entry.js`, `src/renderer/js/03b-player-3d.js`, `src/renderer/css/04-players.css`, `src/renderer/partials/tab-players.html`):** Powered by `skinview3d`, featuring a taller portrait stage (`390px`), `zoom: 0.98`, animated poses (`idle`, `walk`, `run`, `fly`, `crouch`, `wave`, `hit`, `swim`), outer layer toggle, capes/Elytra, held items/shields, and fixed `makeArmorBox` integer UV pixel mapping, UV-space left-limb mirroring, and balanced `MeshStandardMaterial` lighting for dark armor sets (e.g., Netherite).
- **Multi-Mod & Plugin Skin Resolution (`src/main/skinsrestorer.js`, `src/main/skins.js`, `src/main/content-handlers.js`, `src/preload.js`):** Resolves player skins and capes in priority order: FabricTailor (`fabrictailor:skin_data` in `.dat`), SkinsRestorer Plugin & Mod (`plugins/SkinsRestorer/` & `config/skinsrestorer/` `.playerskin`/`.urlskin`/`.customskin`), Suiranoil SkinRestorer JSON, and Mojang API, with a source badge (`#pd3dSkinSource`).
- **Inventory Snapshots (`src/main/player-snapshots.js`, `src/renderer/js/players/snapshots.js`):** Added per-player inventory/equipment snapshot capture and inspection.

### Content, Datapacks & Documentation:
- **Datapack File-Overlap Duplicate Detection (`src/main/content-ops.js`, `src/renderer/js/01-content.js`):** Replaced top-level namespace collision warnings with concrete non-tag `data/<ns>/<path>` overlap checks (`>= 50%`, ignoring `data/*/tags/**`) to eliminate false positives on add-on datapacks; scoped `#contentConflictBanner` to the active sub-tab (`Plugins`, `Mods`, `Datapacks`).
- **Documentation & Screenshots (`README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/release-12.0.0.md`, `docs/screenshot-*.png`):** Streamlined `README.md` for end-users and power-users, updated `CONTRIBUTING.md` and `SECURITY.md`, and refreshed screenshots for v12.0.0.
- **Tests:** Verified **198/198** unit test files and **23/23** Playwright Electron E2E tests pass.

## [11.0.1] - 2026-12-02

**Patch Upgrade & Security Hardening — Hash-Matched Loose Content Updates & Parallel Checking, Atomic World Backup Restore with Rollback, Live Player Filter Counts, Docker PumpkinMC Support, and Download/Archive Security Hardening.**

### Feature Upgrades & Bug Fixes:
- **Fix Mod Updates Landing in `plugins/` (`src/main/content-ops.js`, `src/main/content-updates.js`):** Fixed `contentFolder(kind, levelName)` mapping loader-specific manifest kinds (`fabric`, `forge`, `neoforge`, `quilt`) to `'plugins'` instead of `'mods'`, which caused updating Fabric/Forge/NeoForge/Quilt mods (such as Fabric API) installed from Marketplace to download into `plugins/` while leaving the old jar in `mods/`. Also filtered `applyUpdates()` to only process manifest entries present on disk.
- **Hash-Matched Loose Content Updates & Parallel Update Checks (`src/main/content-updates.js`):** Parallelized `checkUpdates()` with a bounded concurrency pool (default 5 concurrent resolves) for faster update checks on large modpacks; extended `applyUpdates()` to update manually installed mods, plugins, and datapacks matched via Modrinth SHA-1 hashes (`matchedByHash: true`), automatically promoting them into `observerlauncher-manifest.json` with full `Undo` / rollback support.
- **Atomic World Backup Restore (`src/main/backups.js`, `src/mcp/tools-files.js`):** Introduced shared `restoreBackupSafe()` used by both the GUI (`backup:restore`) and MCP (`restore_backup`) to stage existing matching world directories before extraction (preventing leftover newer chunks) and automatically roll back original world data if extraction fails.
- **Player List Filter Chip Counts (`src/renderer/index.html`, `src/renderer/js/03-players.js`, `src/renderer/css/04-players.css`):** Added live count badges (`.chip-count`) to all 6 Player filter chips (`Online`, `Offline`, `Whitelisted`, `Banned`, `Operators`, `All`) with i18n-safe `.chip-label` wrappers so switching languages preserves counts.
- **Docker Export PumpkinMC Support & Software Detection Fix (`src/main/docker.js`, `src/main/integrations-handlers.js`):** Added `pumpkin` native Rust server support to Docker export (`node:20-bookworm-slim` base without JRE + updated `README.docker.md`) and fixed `docker:export` passing `files.jar` instead of the full `files` object to `detectSoftware(files)`.

### Security Hardening:
- **Embedded URL Credential Blocking (`src/main/validate.js`):** `isSafeDownloadUrl()` now rejects URLs containing embedded `username` or `password` credentials across downloads, webhooks, modpacks, and MCP tools.
- **ZIP/JAR Magic Byte Verification (`src/main/content-updates.js`):** `applyUpdates()` now stages downloads to temporary `.oltmp` files and verifies ZIP/JAR magic bytes (`PK\x03\x04`) in addition to WASM magic checks before replacing files on disk.
- **Backup Archive Symlink Rejection (`src/main/jar-reader.js`, `src/main/backups.js`):** `openJar()` now reads ZIP Central Directory `externalFileAttributes` to flag Unix symlinks (`S_IFLNK`), and `verifyBackupZipSafety()` / `restoreBackupSafe()` reject symlink archive entries and symlink destinations before touching world folders.
- **Tests (`tests/v1101-upgrade.test.js`):** Added `35` unit/regression checks covering all v11.0.1 upgrades, mod-folder update fix, and security guards. Verified **200/200** unit test files and **23/23** Playwright Electron E2E tests pass.

## [11.0.0] - 2026-12-01

**Quality, Reliability & Security Milestone — Fabric Spark Telemetry Fix, Marketplace Dependencies & Engine Detection Overhaul, Loader-Aware Content Updates, Server Doctor & Backup Hardening, Overview Memory/JVM Polish, and Player Inspector Reliability.**

### Bug Fixes:
- **Fabric / Vanilla / Forge TPS & MSPT via Spark (`src/main/server-poll.js`, `src/main/server-files.js`, `src/main/server-lifecycle.js`, `src/renderer/js/07-overview.js`):** Updated `pollCommandsFor()` to poll `spark tps` directly whenever enabled Spark is present on any Java server (and fall back to `/tick query` on Fabric/Vanilla without Spark), added `stdin` fallback in `pollTick()` when async Spark returns an empty RCON reply, stripped Fabric Spark `[⚡]` / `⚡` prefixes in `parseServerLine()`, suppressed numeric Spark poll lines from console spam, and updated Performance diagnostics to show **Full** telemetry when Spark is installed.
- **CurseForge "Get a key" Button (`src/renderer/js/08-shell.js`, `src/main/marketplace.js`):** Wired `#cfKeyGet` to open `https://console.curseforge.com/#/api-keys` through the allowlisted `market:open-external` IPC.

### Feature Upgrades, Polish & Security Hardening:
- **Marketplace Dependencies & Software Detection (`src/renderer/js/05-marketplace.js`, `src/renderer/js/11-market.js`, `src/main/marketplace.js`):** Improved `imDetectServer()` and `imLoaderMatches()` across Fabric, Quilt, Forge, NeoForge, Paper/Purpur/Leaf/Folia, Velocity, Pumpkin, and Horizon; added **Optional**, **Required**, and **Active Conflict** dependency badges + pre-install warnings; upgraded `imInstallDeps()` to perform cycle-safe recursive transitive dependency resolution (depth 2); refreshed Fabric quick chips for real server-side mods (`C2ME`, `ScalableLux`, `ServerCore`, `SkinsRestorer`).
- **Loader-Aware Content Updates & Modrinth SHA-1 Matching (`src/main/content-updates.js`):** Fixed `checkUpdates()` and `applyUpdates()` to pass the active server's loader (`fabric`/`quilt`/`forge`/`neoforge`/`paper`/`datapack`) and MC version fallback, included loose datapack `.zip`/`.jar` files, added best-effort Modrinth SHA-1 `/v2/version_files` hash lookup for manually dropped files, and enforced `isSafeDownloadUrl()` before downloading updates.
- **Overview Memory & JVM Polish (`src/renderer/js/00-core.js`, `src/renderer/js/08-shell.js`, `src/renderer/js/07-overview.js`):** Fixed Java major detection (`javaMajorOf(state.java.version)`) in JVM preset builders, added `-XX:+UseCompactObjectHeaders` for Java 25+ in `aikarFlags`/`zgcFlags`, unified `validateMemJvm()` validation + `.dirty` indicator on `#saveRamOverview`, and added a Restart CTA toast when saving while running.
- **Server Doctor (`src/mcp/doctor.js`, `src/mcp/tools-diagnostics.js`):** Distinguished Pumpkin vs Horizon native checks, flagged obsolete `-XX:+ZGenerational` on Java 24+, flagged plugins in `plugins/` on modded loaders (and mods on Paper/Vanilla), added Spark telemetry info tip, and improved Fabric multi-line missing-dependency log parsing.
- **World Backup Security & UI (`src/main/backups.js`, `src/renderer/js/04-worlds.js`):** Added `verifyBackupZipSafety()` pre-restore zip-slip/corruption verification, cleaned up partial failed backup archives, and added **Auto / Manual** badges, relative age labels, and folder reveal actions.
- **Player List & Inspector (`src/renderer/js/03-players.js`):** Added `_playerInspectSeq` guard to eliminate async stale-response races when switching players quickly, surfaced ban reasons on banned rows, and refreshed cached avatars on Inspector Refresh.
- **External URL Security (`src/main/marketplace.js`):** Rejected URLs containing embedded `user:pass@` credentials in `market:open-external`.
- **Localization & Tests (`src/renderer/locales/*.js`, `tests/v11-upgrade.test.js`):** Synced 9 new keys across all 7 locales (`1736` keys each, 0 missing/extra/dead) and added `tests/v11-upgrade.test.js` (`25` checks). Verified **199/199** unit test files and **23/23** Playwright Electron E2E tests pass.

## [10.0.1] - 2026-11-30

**Server Properties Persistence Fixes (Java, PumpkinMC, Horizon, Velocity, MCP) & Properties Tab GUI/UX Overhaul.**

### Backend Config Persistence & Engine Isolation (`src/main/pumpkin-config.js`, `src/main/horizon-config.js`, `src/main/server-files.js`, `src/main/content-handlers.js`, `src/main/server-lifecycle.js`, `src/main/wizard.js`, `src/mcp/tools-status.js`):
- **PumpkinMC (`pumpkin.toml`):** Fixed falsy-zero coercion (`spawn-protection=0`, `op-permission-level=0`, `network-compression-threshold=0`, `pumpkin.autosave-ticks=0`), added `upsertTomlSections()` to insert missing sections/keys, removed ~25 Java-only phantom keys from `PUMPKIN_DEFAULT_PROPERTIES`, added 2-way native Pumpkin settings (`allow-end`, `pumpkin.tps`, `pumpkin.autosave-ticks`, `pumpkin.chunk-format`, `pumpkin.encryption`, `pumpkin.compression-enabled`, `pumpkin.bedrock-enabled`, `pumpkin.bedrock-port`), and added `resolvePumpkinTomlPath()` for cross-platform case handling.
- **Horizon (`server.toml`):** Fixed 5 previously dropped keys (`enforce-whitelist`, `view-distance`, `simulation-distance`, `level-seed`, `hardcore`), added 2-way native Horizon settings (`horizon.restart-on-crash`, `horizon.backups-every`, `horizon.backups-keep`, `horizon.panel-allow-public`), fixed quoted `#` comment parsing & dotted `[a.b]` sections, and added full section/key upserts.
- **Java, Engine Isolation, IPC & MCP:** Trimmed spaced Java keys on read/write (`pvp = false` no longer duplicates), made `pumpkin.toml` and `server.toml` authoritative (ignoring stale `server.properties`), routed `properties:save`/`diff`/`restore`/`raw-get`/`raw-save` and MCP `set_property`/`get_raw_properties`/`set_raw_properties` through `resolveActiveConfigFile()`, and returned fresh `files` + `configFile` on save.

### Properties Tab GUI/UX Overhaul (`src/renderer/index.html`, `src/renderer/js/06-properties.js`, `src/renderer/js/10-properties.js`, `src/renderer/js/07-overview.js`, `src/renderer/css/06-modals.css`, `src/renderer/locales/*.js`):
- Replaced HTML-corrupting search regex with XSS-safe `highlightPlainText()`.
- Added active config file badge, **Visual | Raw** mode switcher for all engines, **Modified** filter chip with live count, **Engine** & **Advanced** filter chips, Collapse/Expand all toggle, per-row modified indicator + single-field **↺ Revert**, sticky unsaved-changes bar (**Discard** + **Apply changes**), running-server restart banner + toast Restart CTA, inline field validation, and `rcon.password` show/hide toggle.
- Synced `53` new localization keys across all `7` locales (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`; `1727` keys each, 0 missing/dead) and added `tests/properties-overhaul.test.js` (`55` checks). Verified **198/198** unit test files and **23/23** Playwright E2E tests pass.

## [10.0.0] - 2026-11-29

**Next-Gen Server Console, Full PumpkinMC Plugin & Telemetry Support (Pumpkin Market), Player Inspector Upgrades, and Deep Security & Backend Hardening.**

### Server Console Overhaul (`src/main/server-lifecycle.js`, `src/main/server-poll.js`, `src/main/integrations-handlers.js`, `src/preload.js`, `src/renderer/js/08b-console.js`, `src/renderer/js/08-shell.js`, `src/renderer/index.html`, `src/renderer/css/03-overview.css`):
- **RCON Reply & Error Forwarding:** `sendConsoleCommand()` now captures `client.exec()` output, classifies Minecraft/Paper/Pumpkin/Velocity command errors (`isCommandErrorReply`) as `error`, feeds replies to `parseServerLine()`, and normalizes single leading `/` (`normalizeConsoleCommand`) while preserving `//` WorldEdit commands.
- **Line-Buffered Streams & RCON-First Auto-Poll:** Added `createLineSplitter()` on `stdout`/`stderr` so fragmented pipe chunks never split stack traces or ANSI lines mid-line. Updated `server-poll.js` (`pollTick`) to poll `list`/`tps` over RCON when connected (zero stdout pollution), respect a 3-second manual-command grace window, and tighten stdin-only suppression to `1500ms`.
- **Dedicated Console Module (`08b-console.js`) & `console:clear` IPC:** Fixed cross-instance error bleed (`shouldAcceptLogLine`), added XSS-safe ANSI/§ color rendering (`formatConsoleText`), expanded `logLevel()` for Rust/Pumpkin/`stderr`/RCON errors, moved `#logEmpty`/`#logNoMatch` outside `#logOutput` with scroll-compensated DOM trimming, wired Auto-scroll/Paused toggle with unread counter, Wrap toggle, Copy all / per-line Copy, search match highlighting (`<mark class="log-hit">`), `Tab` command & player autocomplete, persistent 50-command history with draft restoration, and engine-aware Quick Commands.

### PumpkinMC Performance Telemetry & Pumpkin Market (`src/main/pumpkin-market.js`, `src/main/marketplace.js`, `src/main/platform/win32.js`, `src/main/server-metrics.js`, `src/main/server-files.js`, `src/main/content-ops.js`, `src/main/content-handlers.js`, `src/main/content-conflicts.js`, `src/main/content-updates.js`, `src/renderer/js/11-market.js`, `src/renderer/js/05-marketplace.js`, `src/renderer/js/01-content.js`):
- **Windows PID & `/tps` Telemetry Fixes:** Updated `win32.js` `findServerDescendant()` to skip console helper processes (`conhost`, `openconsole`, `windowsterminal`, `csrss`, `werfault`) and return direct native binaries immediately; enabled `/tps` polling for PumpkinMC (`ctx.tpsUnsupported = isNative && !isPumpkinEngine`) with upfront ANSI stripping; enabled live TPS/MSPT charts in `08-shell.js` and manual `tps` diagnostics in `07-overview.js`.
- **Pumpkin Market & `.wasm`/`.deactivated` Support:** Added full `https://market.pumpkinmc.org` adapter (search, pagination, category relaxation, detail/versions, anonymous `.wasm` downloads validated via `hasFileMagic` `\x00asm` header, paid/adwall browser redirect, update tracking, and MCP `pumpkin` source support). Enabled `.wasm`/`.dll`/`.so`/`.dylib`/`.jar` discovery & import and `.deactivated` disable/enable toggling for PumpkinMC.

### Player Inspector Upgrades (`src/main/players.js`, `src/renderer/js/03-players.js`, `src/renderer/css/04-players.css`):
- Added categorized advancements viewer, offline `.dat` backup list & one-click restore, multi-mode teleport (coordinates, online player, spawn, last death), live status effects, position/dimension rescue, PumpkinMC NBT stats/advancements support, and `DESIGN.md`-compliant custom controls.

### Security & Backend Architecture Hardening (`src/main/http.js`, `src/main/rate-limit.js`, `src/main/validate.js`, `src/main/settings.js`, `src/main/logger.js`, `src/main/ipc-guard.js`, `src/main/remote.js`, `src/main/app-lifecycle.js`, `src/main/platform/ps-host.js`, `src/main/settings-handlers.js`, `src/main/instances-handlers.js`, `src/main/integrations-handlers.js`, `src/main/java-installer.js`, `src/mcp/server.js`, `src/mcp/tools-*.js`):
- Hardened SSRF/DNS-rebinding fail-closed checks, lockout-safe rate-limiter eviction, shared `isSafeJvmArgs`/`isSafeExecPath`, `redactSettingsForRenderer`, centralized `ipc-guard.js` & `logger.js`, clean `shutdownAll()` with RCON teardown, per-instance crash auto-restart isolation, and `ps-host.js` timeout recycling.
- Split monolithic `settings-handlers.js` into 4 domain modules and `src/mcp/tools.js` into a facade + 8 `src/mcp/tools-*.js` domain modules.

### Localization & Testing (`src/renderer/locales/*.js`, `tests/`):
- Maintained 100% 7-locale parity (`1674` keys × `7` locales, 0 missing/extra/dead keys).
- Added `tests/console-upgrade.test.js` (`32`), `tests/pumpkin-market-and-metrics.test.js` (`45`), `tests/player-inspector-upgrade.test.js`, and `tests/security-backend-hardening.test.js`. Verified **197/197** unit test files and **23/23** Playwright Electron E2E tests pass.

## [9.1.1] - 2026-11-27

**Horizon & Pumpkin Upstream Alignment — WASM Plugin Guard, Pumpkin Encryption Validation Sync, Native Lifecycle Parity, and Upstream Horizon 404 Handling.**

### Pumpkin Dedicated Server (`Pumpkin-MC/Pumpkin`) Compatibility (`src/main/content-conflicts.js`, `src/main/pumpkin-config.js`, `src/main/server-lifecycle.js`):
- **WebAssembly (`.wasm`) Plugin Conflict Guard:** Updated `collectFolderEntries()` in `src/main/content-conflicts.js` to skip `.wasm` / `.wasm.disabled` plugin binaries so Pumpkin's sandboxed WASM plugins are never misflagged as `corrupt-jar`.
- **Online-Mode Encryption Invariant:** Updated `syncPropertiesToPumpkinToml()` in `src/main/pumpkin-config.js` to automatically enforce `encryption = true` inside `[networking.java]` whenever `online-mode` is enabled, preventing startup panics in Pumpkin's `PumpkinConfig::validate()`.
- **Native Engine Parity:** Included `currentSoftware === 'pumpkin'` alongside `'horizon'` and `'native'` in `checkRamBudget()` and `forceStopServer()` (`src/main/server-lifecycle.js`).

### Horizon Dedicated Server Upstream Maintenance (`src/main/adapters/horizon.js`, `src/main/wizard.js`, `src/main/horizon-prepare.js`):
- **Upstream GitHub 404 Detection & Clear Errors:** `resolve()` now exposes `upstreamAvailable` when `horizon-rust/horizon` returns no live releases (HTTP 404); `wizard:versions` surfaces a friendly note, and `createServerFiles()` / `prepareHorizonServer()` report actionable messages guiding users to import pre-existing local Horizon folders or select Pumpkin/Paper instead of showing raw 404 download failures.

### Documentation & Testing (`README.md`, `docs/release-9.1.1.md`, `tests/pumpkin.test.js`, `tests/horizon-adapter.test.js`):
- Updated `README.md` (Pumpkin `.wasm` plugin/encryption notes, Horizon upstream availability note, `release-9.1.1.md` link), added `docs/release-9.1.1.md`, bumped `package.json` and `website/index.html` to `9.1.1`, and expanded unit coverage in `tests/pumpkin.test.js` (`59/59`) and `tests/horizon-adapter.test.js` (`16/16`).

## [9.1.0] - 2026-11-26

**Major Feature, Lifecycle Reliability & Documentation Parity Release — Multi-Rule Scheduler with In-Game Countdown Warnings, Interactive GUI Server Doctor, Guided Minecraft Version Upgrade Assistant, Cross-Instance World Cloning UI, 1-Click Missing Dependency Installer, Adopted/Pumpkin Bug Fixes, and Full `README.md` Backfill.**

### Major Features (Track D):
- **Multi-Rule Scheduler & Pre-Restart In-Game Countdown Warnings (`src/main/scheduler.js`, `src/main/migrations.js`, `src/main/settings.js`, `src/main/settings-handlers.js`, `src/renderer/index.html`, `src/renderer/js/07-overview.js`):**
  - Added daily `scheduleRestartTime`, configurable pre-stop/restart countdown broadcasts (`scheduleCountdownSec` with `countdownMilestones()` / `runCountdownThen()` sending `5m`, `2m`, `1m`, `30s`, `10s`, `5s` in-game `say` notices via `sendConsoleCommand()`), and `scheduleSkipCountdownIfEmpty` (skips wait when 0 players are online).
  - Added per-instance `scheduleRules[]` (max 20 validated daily rules supporting `backup`, `command`, `restart`, `start`, `stop` validated through `sanitizeScheduleRules()` + `isSafeConsoleCommand()`).
  - Added persistent `scheduler-state.json` tracking (`loadSchedulerState()` / `saveSchedulerState()` with 7-day pruning) so launcher restarts mid-minute never double-fire scheduled actions.
- **Interactive GUI Server Doctor (`src/main/gui-doctor.js`, `src/main.js`, `src/headless.js`, `src/preload.js`, `src/renderer/index.html`, `src/renderer/js/07-overview.js`):**
  - Bridged the Autonomous Doctor engine (`propose_fix` / `apply_fix` / `diagnose_server`) directly into the GUI via `doctor:scan` and `doctor:apply` IPC handlers (registered in both Electron and headless modes) without requiring MCP to be enabled.
  - Added `#doctorOpenBtn` and `#doctorModal` on Overview displaying diagnostic checks and Suggest + Confirm repair cards (`change_port`, `install_dependency`, `tune_performance`, `restore_backup`) with risk labels and running-server safety guards.
- **Guided Minecraft Version Upgrade Assistant (`src/main/server-upgrade.js`, `src/main.js`, `src/headless.js`, `src/preload.js`, `src/renderer/index.html`, `src/renderer/js/07-overview.js`):**
  - Added `preflightUpgrade()` (`server:upgrade-preflight`) checking target Java compatibility (`mojang.javaVersionFor` / `requiredJavaForJar`) and scanning manifest plugins/mods in parallel into `compatible`, `incompatible`, and `untracked` buckets.
  - Added transactional `executeUpgrade()` (`server:upgrade-run`) creating a pre-upgrade world backup, archiving the previous server JAR into `observerlauncher-content-backups/` (restored automatically on download or SHA-256 failure), downloading the target server build, optionally running `applyUpdates({ version })` (preserving 120s stability rollback), and optionally disabling incompatible JARs before first boot.

### Upgrades & Partial-Wiring Completions (Track C):
- **Cross-Instance World Clone Picker (`src/renderer/js/04-worlds.js`, `src/renderer/index.html`):** Replaced the single-name clone prompt with `#worldCloneModal` allowing users to clone a world into the current server or any other registered launcher instance (backed by `worldOps.cloneWorld(..., { requireRegisteredTarget: true })`).
- **Custom Template Management & Post-Create Package Install (`src/renderer/js/12-wizard.js`, `src/renderer/css/06-modals.css`):** Added delete controls (`templatesDelete`) on user-saved template cards inside the wizard (keeping built-in presets protected) and a confirmed post-create prompt to install recommended template plugins/mods automatically.
- **1-Click Missing Dependency Installer (`src/main/gui-doctor.js`, `src/renderer/js/01-content.js`):** Added `content:resolve-dep` and `content:install-dep` IPC handlers reusing `findMarketProject()` and hash-verified downloads, wired to an inline **Install** button next to missing-dependency rows in the Content conflict banner.

### Bug Fixes (Track B):
- **B1 — Scheduler Adopted/RCON Stop & Escalation (`src/main/scheduler.js`):** Replaced direct `ctx.serverProcess.stdin.write('stop\r\n')` in `stopServerInternal()` with `requestStop(ctx)` so scheduled stops work on adopted/RCON servers and arm `scheduleGracefulEscalation()`.
- **B2 — Pumpkin Native Metrics Tracking (`src/main/server-metrics.js`):** Added `ctx.currentSoftware === 'pumpkin'` to `isNative` in `metricsTick()` so Pumpkin Rust servers monitor their native PID directly instead of searching for a Java descendant.
- **B3 — Adopted/RCON Backup Chunk Flush (`src/main/backups.js`):** Added `sendBackupCommand()` in `createBackupInternal()` routing `save-off`, `save-all`, and `save-on` via `sendConsoleCommand()` for adopted/RCON servers.
- **B4 — Pumpkin Pre-Start Validation Parity (`src/main/java.js`):** Added `info.hasPumpkinConfig` to `validateStart()`'s native-engine guard alongside `info.hasHorizonConfig`.

### Documentation & Localization (Track A):
- **Complete `README.md` Backfill:** Backfilled 18 previously undocumented or outdated capabilities into `README.md` (Spigot BuildTools, built-in & custom templates, startup orphan reconnect prompt, 3-tier 24h/7d/30d telemetry rollups, sequenced Start-All/Stop-All, 120s automatic content-update stability rollback, datapack validator/extractor + `level.dat` load-order editor, Adoptium & Modrinth/CurseForge hash verification, `.mrpack` secret stripping & blocked-executable guards, world cloning & Nether/End reset, 20-snapshot `server.properties` history & mtime guard, Player Analytics leaderboards, SkinsRestorer offline skins, MCP Apps `ui://observerlauncher/dashboard`, 10 MCP prompts & 10+6 resources + `plan_modpack`/`assemble_modpack` + `mcp-audit.log`, full Headless CLI commands, and v9.0.3/v9.1.0 security & operational features).
- **7-Locale Parity:** Added 74 new i18n keys across all 7 locales (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN` — `1599` keys × 7 locales, 0 missing/dead/conflicting keys).

### Testing (`tests/`):
- Added `tests/v910-features.test.js` (`34` assertions covering B1–B4, C3, D1–D3, and `README.md` parity) and `tests/e2e/v910-ui.spec.js` (`4` Playwright Electron E2E flows).

## [9.0.3] - 2026-11-20

**Full-Project Security Audit & Hardening — SSRF/DNS-Rebinding Defense, Modpack Supply-Chain & Export Secret Sanitization, SkinsRestorer Hardening, MCP Server/Tool Guards, and Electron/Linux/UI Defense in Depth.**

### SSRF, DNS-Rebinding & IPv6 Hardening (`src/main/validate.js`, `src/main/http.js`, `src/main/webhook.js`):
- **Private-IP & DNS-Rebinding Guard:** Extracted `isPrivateIp(rawIp)` covering IPv4 loopback/private/link-local/CGNAT/multicast and IPv6 `::`, `::1`, `fe80::/10`, `fec0::/10`, `fc00::/7`, `ff00::/8` (fixing a regex false positive that blocked public hostnames starting with `ff`), `::ffff:*`, `64:ff9b:*`, `100::/64`, and expanded loopback. Added `assertPublicHost(url, opts)` checking every DNS A/AAAA record against `isPrivateIp()` before fetching.
- **Downloader & Webhook Enforcement:** Wired `assertPublicHost()` into `downloadAttempt()` (`src/main/http.js`) and `postWithRedirects()` / `fire()` (`src/main/webhook.js`) on both the initial URL and every redirect hop.

### Modpack Supply-Chain & Secret Sanitization (`src/main/modpacks.js`, `src/mcp/tools.js`):
- **Executable & Script Blocking:** Added `isBlockedModpackFile(relPath)` refusing OS executables/scripts (`.bat`, `.cmd`, `.sh`, `.ps1`, `.exe`, `.dll`, `.so`, `.dylib`, `.vbs`, `.hta`, `.lnk`, `.jar.exe`, etc.) and root-level `.js`/`.mjs`/`.cjs` (while preserving nested `kubejs/*.js`) across `.mrpack` `index.files` and `copyOverridesWithConfirm()` (both Modrinth and CurseForge imports).
- **Safe `.mrpack` Export:** Added `sanitizePropertiesForExport(rawText)` stripping `rcon.password`, `rcon.port`, `enable-rcon`, `server-ip`, and secret/token/API-key properties from exported `overrides/server.properties` in both GUI (`modpack:export`) and MCP (`export_modpack`). Added regular-file and 1 GB size caps on MCP `import_modpack_path`.

### SkinsRestorer & Skin Download Hardening (`src/main/skins.js`, `src/main/skinsrestorer.js`):
- **Shared Safe PNG Fetcher:** Added `fetchSafePngBuffer(url, opts)` (`MAX_SKIN_BYTES = 512 KB`) enforcing `isSafeDownloadUrl()`, `assertPublicHost()`, `redirect: 'manual'` (max 3 hops), size limits, and `isValidPngBuffer()` across both `skins.js` and `skinsrestorer.js`.
- **Traversal & UUID Guards:** Confined `readSkinFile(srDir, skinUuid)` to plain basenames inside `plugins/SkinsRestorer/skins/` using `safeTarget()` and an exact parent-directory match, and enforced 32-hex UUID validation before cache path construction in `getSkin()`.

### MCP Server & Tool Hardening (`src/mcp/server.js`, `src/mcp/tools.js`, `src/main/editor.js`, `src/main/http-guard.js`):
- **Loopback, Auth Lockout & Resource Isolation:** Made `ipIsLoopback(req)` fail-closed on missing/empty `remoteAddress` (`http-guard.js`), enforced `ipIsLoopback(req)` in `mcp/server.js`, added 15-attempt/5-minute bearer-token brute-force lockout (`authLimiter`) across all 7 authenticated MCP routes, set `server.requestTimeout = 15000`, and validated `instance` IDs via `resolveInstanceId()` on `GET /resource`.
- **Tool Input & Secret Guards:** Hardened `SETTABLE.jvmArgs` with `isSafeMcpJvmArgs()` blocking `-XX:OnError`, `-XX:OnOutOfMemoryError`, `-javaagent`, `-agentlib`, `-agentpath`, `-Xrunjdwp`, `-Xdebug`, `@argfile`, `jdwp`, and newlines; validated `kick_player` reasons with `isSafeReason()`; exported `editor.isSkippedPath()` and blocked `write_file`/`edit_file` from touching `SKIP_DIRS` or dotfiles; fixed `search_files` object-path iteration and applied `maskSecrets()` to matched lines.

### Electron, File-Open, Protocol, Archive, Lifecycle & UI Defense in Depth (`src/main/app-lifecycle.js`, `src/main/content-handlers.js`, `src/main/textures.js`, `src/main/platform/linux.js`, `src/main/server-lifecycle.js`, `src/main/fs-utils.js`, `src/main/settings.js`, `src/main/world-ops.js`, `src/renderer/js/03-players.js`):
- Locked `will-navigate` to exact `renderer/index.html` URL (`pathToFileURL`) and denied all Chromium permission requests (`setPermissionRequestHandler`).
- Restricted `files:open` `shell.openPath()` to directories and non-executable extensions (`SAFE_OPEN_EXTS`), falling back to `shell.showItemInFolder()` for executables/scripts.
- Strictly validated `tex://` hostname versions (`'auto'` or numeric semver) before cache path joins; locked Linux archive extraction (`extractVerifiedArchive` + `listArchiveEntriesWithFormat`) to the exact verified format to close zip/tar polyglot fallthrough; enforced `/^run\.(bat|sh)$/i` in `spawnServerProcess()` and single-line guard in `sendConsoleCommand()`; persisted settings with `0o600` POSIX permissions; fixed `cloneWorld()` `listInstances().instances` unwrapping; escaped `src` in `03-players.js` `itemCellInner()`.

### Testing (`tests/`):
- Added `tests/v903-security-audit.test.js` (`11/11` checks passed). Verified all `192/192` unit test files and `19/19` Playwright Electron E2E tests pass.

## [9.0.2] - 2026-11-18

**Discord Webhook 2.0 (Rich Embeds & Encrypted URL Storage), Local Discord Rich Presence IPC Client, and Dedicated Discord Settings Tab.**

### Discord Webhook 2.0 (`src/main/webhook.js`, `src/main/secrets.js`, `src/main/backups.js`, `src/main/server-metrics.js`, `src/main/tunnel.js`, `src/main/pinggy-tunnel.js`, `src/main/server-lifecycle.js`):
- **Rich Embeds & Formats:** Added `EVENT_META`, `buildEmbed()`, `buildPayload()`, and `resolveCrashMention()` supporting `discord` (color-coded embeds with Environment/Players/Uptime/Diagnosis fields, optional `mc-heads.net` player skin thumbnails via `webhookPlayerAvatars`, custom `webhookUsername`, and crash-only mentions via `webhookCrashMention`), `discord_compact`, and `generic` JSON.
- **Expanded Lifecycle & Health Events:** Wired `player_leave` (`server-lifecycle.js`), `backup` (`backups.js`), `tps_low` with 3-tick streak and 10-minute per-instance cooldown (`server-metrics.js`), and `tunnel` (`tunnel.js` + `pinggy-tunnel.js`) via shared `fireForContext(ctx, ev)`.
- **Reliability & Security:** Added serial dispatch pacing, single `429 Retry-After` retry, non-2xx HTTP error propagation for `webhook:test`, and added `'webhookUrl'` to `GLOBAL_SECRET_KEYS` in `src/main/secrets.js` for `safeStorage` encryption at rest.

### Local Discord Rich Presence (`src/main/discord-rpc.js`, `src/main.js`, `src/main/context.js`, `src/main/app-lifecycle.js`, `src/main/settings.js`):
- **Pure-Node IPC Client:** Implemented `encodeFrame()`, `decodeFrames()`, `candidateIpcPaths()`, `buildPresenceActivity()`, `collectPresenceSnapshot()`, and `createDiscordRpcController()` over local Discord named pipes (`\\.\pipe\discord-ipc-0..9`) and POSIX sockets (`XDG_RUNTIME_DIR`, Flatpak, Snap) with zero npm dependencies.
- **Resilience, Diagnostics & Privacy:** Defaulted `discordRpcShowIdle` to `true`, added `handshakeTimeoutMs` (`3000ms`), surfaced fatal Discord IPC error frames (`4000`, `4002`, `4003`, `4009`) as `state: 'error'` with `lastError` instead of silent infinite retries, used direct HTTPS artwork (`https://raw.githubusercontent.com/Kag4286/ObserverLauncher/main/build/icon.png`), omitted `party` when 0 players are online, and pushed live `discord-rpc:status` IPC events via `onStatusChange`.

### Dedicated Discord Settings Tab & Beginner Mode (`src/renderer/index.html`, `src/renderer/css/02-shell.css`, `src/renderer/css/06-modals.css`, `src/renderer/js/07-overview.js`, `src/renderer/js/08-shell.js`, `src/main/settings-handlers.js`, `src/preload.js`, `src/renderer/locales/*.js`):
- Moved Discord Rich Presence and Webhook Notifications from `Advanced` into a dedicated `data-set-view="discord"` / `data-set-pane="discord"` settings category, hid it under `body.beginner-mode` (`02-shell.css` + `applyBeginnerMode()` redirect in `08-shell.js`), and fixed `#webhookEvents` label crushing with `.set-item-row.col`.
- Added live `#discordRpcPreview` card, `#discordRpcPill`, `#discordRpcSetupNote`, `discord-rpc:reconnect`, and `discord-rpc:open-portal` (lazily requiring `electron.shell`), plus full 7-locale parity (`1525` keys × `7` locales).

### Testing (`tests/`):
- Added `tests/discord-rpc.test.js` (`15 passed`), expanded `tests/webhook.test.js` (`31 passed`), updated `tests/beginner-mode.test.js` (`34 passed`) and `tests/e2e/interaction.spec.js` (`19/19` E2E passed; `191/191` unit test files passed).

## [9.0.1] - 2026-11-17

**Marketplace & Install Modal Rework, Multi-Loader & Lenient Mod Scanning, Verified Datapack Format Table, Java Picker Fix, 3D Armor Compatibility, and 3-Tier MCP Modpack Curation.**

### Content & Dependency Scanner (`mod-metadata.js`, `content-conflicts.js`, `jar-read.js`, `tools.js`):
- **Multi-Loader / Universal JAR Support:** Updated `classifyJar()` in `src/main/mod-metadata.js` to collect every descriptor present inside a JAR (`loaderProfiles` & `loaders` across `neoforge.mods.toml`, `mods.toml`, `fabric.mod.json`, `quilt.mod.json`, and `mcmod.info`) instead of early-returning on the first descriptor found. Added `selectLoaderProfile(cls, serverLoader)` used by `safeClassify()`, `scanContentConflicts()`, `tListContent`, and `tCheckModCompat` so universal/multi-loader mods resolve cleanly to the active server's loader family without false `Wrong loader` warnings.
- **Lenient Manifest Parsing & Inline TOML:** Added `parseLenientJson()` (shared across `mod-metadata.js` and `datapack.js`) to handle unescaped literal control characters inside JSON strings (e.g. `bluelib`), BOMs, `//`/`/* */` comments, and trailing commas without falling back to filename `modId` guesses (`2.4.3-fabric`) that caused false `Missing dependency` errors. Updated `parseTomlModInfo()` to support inline `mods = [{ ... }]` arrays with `\b` word-boundary field matching.
- **Shared Dependency & Alias UX (`05-marketplace.js`, `01-content.js`):** Propagated `affectedFiles`, `provides`, and `embeddedIds` across shared missing dependencies, excluded `.disabled` jars from false dependency reports, normalized dep search aliases (`yacl`, `fabric-api` submodules), and surfaced clearer diagnostics for corrupt or incompatible JARs.

### Datapack Validation Accuracy (`src/main/datapack.js`):
- **Corrected Official Format Mapping:** Re-verified `FORMAT_RANGES` and `MC_TO_FORMAT` against the Minecraft Wiki Data Pack specification (`1.18–1.18.1` = `8`, `1.18.2` = `9`, `1.19–1.19.3` = `10`, `1.19.4` = `12`, `1.20–1.20.1` = `15`, `1.20.2` = `18`, `1.20.3–1.20.4` = `26`, `1.20.5–1.20.6` = `41`, `1.21–1.21.1` = `48` through `26.3` = `121.0`).
- **Expanded `pack.mcmeta` Schema Support:** Added object `supported_formats` (`{ min_inclusive, max_inclusive }`), lenient JSON parsing, and `[major, minor]` tuple range comparisons (`toFormatTuple`, `cmpTuple`) including bare scalar `max_format` minor wildcards (`1.21.9+`). Updated `tests/datapack.test.js`.

### Marketplace & Install Modal (`server-compat.js`, `marketplace.js`, `curseforge.js`, `mc-compat.js`, `05-marketplace.js`, `11-market.js`):
- **Accurate Server Lock, Modpack Search & Version Recommendations:** Added on-disk Fabric/Quilt/Paper MC detection (`detectFabricDiskInfo`, `detectQuiltDiskInfo`, `detectPaperDiskMc`), switched Modrinth modpack search to `OR` facets (`categories:<loader>` OR `loaders:<loader>`), added wildcard/OR constraints in `mc-compat.js` (`1.20.x`), and fixed `imRenderVersionPicker()` so `Recommended` (`recId`) only attaches to builds matching the server's MC + loader (never recommending `26.1` builds on `1.21.1` servers).
- **Redesigned Marketplace Cards & Install Modal (`05-market.css`, `06-modals.css`):** Added build channel/size/compatibility badges, live search and stable-only build filters, CurseForge `CF_LOADER_NAME` / cross-patch resolution, and collapsible conflict-alert UX in Content Bay.

### Java Runtime Settings (`07-overview.js`, `08-shell.js`):
- **Dropdown Sync & Edit → Apply Flow:** Added `normJavaPath`, `renderJavaNoticeUI()`, `updateJavaPreviewFromForm()`, explicit `Auto-detect from PATH` and unmatched custom-path options in `populateJavaPicker()`, and `_olSync()` wrapper sync after async load. Selecting an installed runtime now updates `#javaPathInput`, `#javaNotice`, and `#jvmPreview` without auto-saving prematurely, and `#saveSettings` / `#javaAutoInstall` run `refreshUI()` before `markSettingsSaved()` (invalidating `_javaRuntimes`).

### Player Inspector 3D Armor Compatibility & Notices (`mods-index.js`, `textures.js`, `03b-player-3d.js`, `03-players.js`, `index.html`, `04-players.css`, `locales/*.js`):
- Added `/armour/`, `/item/armor/`, nested `<mat>/layer_<1|2>.png`, `1.21.2–1.21.3` `models/equipment/<mat>.json`, extended armor suffixes (`_helm`, `_visor`, `_hauberk`, `_chausses`, `_sabatons`, etc.), and `isStandardHumanoidArmorPng()` UV aspect checks (`x-observer-armor-status: custom-geo | nonstandard-uv`).
- Added wrapping slot-specific `#pd3dNotice` warnings (`custom-geo`, `nonstandard-uv`, `missing`, `unsupported`) and permanent `#pd3dScope` caption across all 7 locales.

### 3-Tier MCP Modpack & Server Curation (`src/mcp/`):
- Added curated stack resource `observer://guides/mod-stacks` (`src/mcp/mod-curation-guide.js`), `design_modpack` workflow prompt (`src/mcp/prompts.js`), `excludeClientOnly` / server-context inheritance in `search_marketplace`, `plan_modpack` dependency auto-expansion, `assemble_modpack` `postInstallCompat` verification, and unified tool guidance.

### Testing & Verification (`tests/`):
- Added `tests/fabric-1201-detection.test.js`, `tests/mcp-modpack-curation.test.js`, `tests/modpack-search-and-dep-ux.test.js`, `tests/java-rec-armor-fixes.test.js`, `tests/multiloader-lenient-dp.test.js`, and `tests/e2e/fabric-marketplace.spec.js` (`190` unit test files and `19` Playwright E2E specs).

## [9.0.0] - 2026-11-15

**Architectural Identity, Motion 2.0, Native Rust Engines (`Pumpkin 0.2.2` & `Horizon`), Content Pagination & Minecraft `1.21.5–1.21.11` / `26.1–26.3` Parity.**

### Architectural Design System & Anti-AI-Slop Surface Rework:
- **Design System & Token Consolidation (`DESIGN.md`, `src/renderer/css/01-tokens.css`):**
  - Preserved the signature obsidian canvas (`#0C0D0F`) and emerald brand green (`#22C55E`) while removing neon halos, glow shadows, decorative gradient cards, and all legacy CSS token aliases (`--panel`, `--accent`, `--text-muted`, `--s1..s5`, `--fs-*`).
  - Introduced a 4-tier contrast hierarchy (`--text` `#F4F1EA` → `--text-2` `#C8C4BC` → `--text-3` `#8F8B83` → `--text-4` `#76736D`), sharp `4/6/8/10/12px` radii, and hairline structural primitives (`.arch-section`, `.arch-row`, `.arch-strip`).
- **Stylesheet & Shell Consolidation (`src/renderer/index.html`, `src/renderer/css/02-shell.css`, `src/renderer/js/08-shell.js`):**
  - Removed obsolete patch layers (`07-polish.css`, `09-pulse.css`) and the ambient background `<canvas id="signalField">`, migrating remaining functional rules cleanly into core modular CSS files.
  - Added `<span class="rail-glide" id="railGlide">` inside the `220px` sidebar navigation rail, driven via GPU `translate3d`/`scaleY` inside `positionChannelIndicator()`, and expanded `channelOrder` cleanly with `worldmap` and `settings`.
- **Flat Architectural Views (`03-overview.css`, `04-players.css`, `05-market.css`, `06-modals.css`, `10-dropdown.css`):**
  - Replaced boxed KPI and settings card grids with flush 4-column Telemetry Strips (`.srv-stats`, `.perf-stats`), 2-row hairline `.connect-channel` tables, flat 2-column 1px-bordered Marketplace grids, hairline lists for Content/Worlds/Backups, sharp `12px` modals, and a focused Single-Column Architectural Settings column (`max-width: 780px`).
- **Remote Web UI Alignment (`src/remote-ui/style.css`):**
  - Synced the mobile/remote dashboard to `#0C0D0F` / `#22C55E`, 4-column Telemetry Strip metrics, hairline backup rows, and sharp mobile breakpoints (`<760px`, `<560px`).

### Motion 2.0 — Precision Hydraulics (`src/renderer/css/08-motion.css`, `docs/motion.md`):
- Eliminated all overshoot/bounce `cubic-bezier(...)` curves (`y > 1`) in favor of exponential braking (`--ease-out: cubic-bezier(.16,1,.3,1)`, `--ease-crisp: cubic-bezier(.22,1,.36,1)`, `--ease-snap: cubic-bezier(.2,0,0,1)`).
- Implemented GPU-composited curtain tab reveals (`.tab-enter-fwd`/`.tab-enter-back` with `clip-path: inset()`), `.rail-glide` indicator glides, `@starting-style` perspective modals, `0fr -> 1fr` accordions, `.field-trace` focus accents, full `prefers-reduced-motion: reduce` zeroing, and `html.motion-lite` support, bringing raw literal duration debt in `tests/motion-tokens.test.js` down from `124` to `0`.

### Design System Guardrails (`tests/`):
- Added `tests/design-system-v9.test.js`, `tests/security-csp-v9.test.js`, and `tests/v900-a11y-appearance.test.js`, and updated `tests/motion-tokens.test.js`, `tests/player-inspector-rework.test.js`, `tests/player-stats-rework.test.js`, and `tests/worldmap-overhaul.test.js` to enforce zero legacy tokens, zero bounce curves, consolidated CSS structure, and `0` literal motion durations.

### Native Rust Engines (`Pumpkin 0.2.2` & `Horizon`):
- Added shared cached GitHub Releases resolver and SHA-256 checksum parser (`src/main/adapters/github-releases.js`) with TTL caching, in-flight coalescing, and offline fallback.
- Updated `src/main/adapters/pumpkin.js` (default `0.2.2+26.3-26.60`), `src/main/adapters/horizon.js`, `src/main/horizon-prepare.js`, `src/main/wizard.js`, and `src/renderer/js/12-wizard.js` (`tests/horizon-adapter.test.js`).

### Content Pagination, Accessibility & Instances Rail Polish:
- Added 25 items/page pagination (`CONTENT_PAGE_SIZE = 25`, `#contentPager`) in `src/renderer/js/01-content.js`, `src/renderer/index.html`, and all 7 locale files (`tests/content-pagination.test.js`).
- Fixed Instances Rail horizontal scrollbars, missing-folder wrapping (`<span class="inst-missing-tag">`), and hover/focus-revealed action buttons (`.inst-acts` right-edge overlay) in `src/renderer/css/02-shell.css` and `src/renderer/js/08-shell.js`.
- Cleared inherited `ELECTRON_RUN_AS_NODE` in `tests/e2e/helpers.js` so `npm run test:e2e` launches cleanly inside Electron-hosted IDE terminals.

### Minecraft `1.21.5–1.21.11` / `26.1–26.3` Parity & Modded Armor/Item 3D:
- Extended `src/main/datapack.js` (`FORMAT_RANGES` & `MC_TO_FORMAT`: `1.21.5` = `71`, `1.21.6` = `80`, `1.21.7–1.21.8` = `81`, `1.21.9–1.21.10` = `88.0`, `1.21.11` = `94.1`, `26.1` = `101.1`, `26.2` = `107.1`, `26.3` = `121.0`) and `min_format`/`max_format` support across datapacks and `src/main/resource-pack.js`.
- Updated `src/main/java.js` (`requiredJavaForJar`) to require **Java 25** for `26.x` server jars, and `src/main/server-files.js` (`findPlayerDataFile`) to check both `<world>/playerdata/<uuid>.dat` and `<world>/players/data/<uuid>.dat`.
- Improved modded item/armor texture resolution (`src/main/mods-index.js`, `src/main/custom-item-renders.js`, `src/main/textures.js`, `src/renderer/js/03-players.js`, `src/renderer/js/03b-player-3d.js`) for top-level `equipment`, `1.21.2+` humanoid armor paths, `items/*.json` definitions, and a subtle `pd.armorCustomModel` notice for custom 3D modded armor geometry (`tests/v910-mod-armor-26x.test.js`).

### Documentation & Showcase:
- Replaced and expanded `docs/screenshot-*.png` with 11 `v9.0.0` desktop & Remote Web UI captures, fixed `[Release Notes](docs/release-9.0.0.md)` in `README.md`, and synced `CONTRIBUTING.md` (`185` test files, consolidated CSS list, `github-releases` adapter).

## [8.1.1] - 2026-11-13

**Process Hygiene & Ultra-Low RAM Optimization.**

### Background Process & Leak Fixes:
- **PowerShell Host Auto-Idle Shutdown (`src/main/platform/ps-host.js`, `src/main/server-lifecycle.js`, `src/main/orphan.js`):**
  - Added 15s idle auto-termination (`IDLE_TTL_MS`) and explicit `idleStop()` without disabling future `run()` calls, reclaiming ~45–50 MB of .NET/PowerShell RAM whenever no servers are running.
  - Called `idleStop()` immediately in `teardown()`, `forceStopServer()` (via shared `releaseIdlePsHost()`), and at the end of boot-time `runOrphanCleanup()`.
- **Lifecycle & Quit Cleanup (`src/main/server-lifecycle.js`, `src/main/app-lifecycle.js`):**
  - `forceStopServer()` now clears `ctx.shutdownTimer` and `ctx.stabilityTimer`, and `teardown()` strips `stdout`/`stderr`/process event listeners immediately on exit.
  - `before-quit` in `app-lifecycle.js` now sweeps all timers and file watchers (`contentWatcher`, `contentWatchers`, `edWatcher`) across **every** instance in `ctx.instances`.

### Electron / Renderer RAM Reduction:
- **Chromium Memory Caps (`src/main.js`, `src/main/app-lifecycle.js`):**
  - Added `--renderer-process-limit=1`, `--js-flags=--max-old-space-size=256`, and `--disable-gpu-program-cache` before app ready.
  - Added `minimize` cache trim (`webContents.session.clearCache()` + `worldmap.clearBiomeCaches()`).
- **Idle Polling & DOM Trim (`src/main/server-metrics.js`, `src/renderer/js/08-shell.js`):**
  - Deferred `process.memoryUsage()` syscall inside idle ticks so skipped idle ticks do zero work, and capped rendered `#logOutput` DOM children at 600 lines.
- **World Map Worker Thread Isolation (`src/main/worldmap-worker.js`, `src/main/content-handlers.js`, `src/main/app-lifecycle.js`):**
  - Offloaded heavy `scanExploredChunks` and `readBiomes` NBT/LZ4 region parsing from Electron Main into a lazy Node.js `worker_threads` worker (`IDLE_TTL_MS = 20s`).
  - Worker auto-terminates when idle and is explicitly terminated on `clearCache`, window `minimize`, and `before-quit`, keeping Main's V8 heap small and returning all World Map caches/buffers to the OS.
- **True Backpressure-Aware Streaming Downloads (`src/main/http.js`):**
  - Replaced `fs.writeSync` loops and the `Buffer.from(await r.arrayBuffer())` full-file RAM fallback in `downloadAttempt()` with `createPartWriter()` backed by `fs.createWriteStream` (64 KB `highWaterMark`, `drain` backpressure, Web `ReadableStream` & async-iterable support, and safe fd close on abort/maxBytes overflow).

## [8.1.0] - 2026-11-13

**Remote Access 2.0: Live SSE Streaming, Reverse Proxy Host Allowlist, Brute-Force Protection, and Remote Web Dashboard 2.0.**

### Backend Security & Fixes:
- **Reverse-Proxy / Tailscale Host Allowlist (`src/main/remote.js`, `src/main/settings.js`, `src/main/settings-handlers.js`):**
  - Added `remoteAllowedHosts` setting (rejecting bare `*` to prevent DNS-rebinding), `parseAllowedHosts()`, and `isHostAllowed()` supporting exact hostnames and wildcard subdomains (e.g. `*.ts.net`).
  - Fixed `settings:save` response to include `addresses: remoteAddresses(ctx.remotePort || 0)` when restarting Remote Access.
- **Query-Safe Routing & Brute-Force Guard (`src/main/remote.js`):**
  - Switched `/health` and static UI asset routing to `url.pathname` matching so cache-busted or probed query strings (`/health?probe=1`, `/ui/app.js?v=810`) resolve cleanly.
  - Added `authLimited` (15 failed `401` attempts per 5 minutes per IP -> `429 Too Many Requests`), checked **before** `tokenEquals()` via `rate-limit.js` `.isLimited()`/`.reset()` so brute-force guesses are blocked during lockout while keeping `/health` unblocked.
  - Added malformed `req.url` handling (`400 Bad request`), `server.requestTimeout = 15000` (exempting `/events` SSE), `isSafeIp()` validation for `0.0.0.0` Host headers, and `server.closeAllConnections?.()` in `close()`.
  - Fixed `remote:open-dashboard` to respect `remoteBind` (`[::1]` or specific Tailscale/LAN IP) instead of hardcoding `127.0.0.1`.

### Live Streaming & Expanded Remote API:
- **SSE Event Stream (`GET /events`, `src/main/remote.js`, `src/main/context.js`, `src/main/server-metrics.js`):**
  - Added real-time Server-Sent Events stream (`GET /events?instance=...`) capped at 10 concurrent clients with 20s heartbeat comments (`: ping`) and automatic cleanup.
  - Wired `ctx.remoteListeners` and `ctx.emitRemote(type, payload)` to stream live `'log'`, `'state'` (including `startedAt`), and throttled (`>=2s`) `'metrics'` events.
- **Metrics, Backups & Moderation Endpoints (`src/main/remote.js`):**
  - Added `GET /metrics` (TPS, CPU, RAM, uptime) and `GET /backups` (backup archive list).
  - Expanded `POST /action` (gated by `!readOnly`) to support `force_stop`, `backup`, `whitelist_add`, `whitelist_remove`, `ban`, and `unban` alongside `start`/`stop`/`restart`/`kick`.

### Remote Web Dashboard 2.0 (`src/remote-ui/*`) & Desktop Settings UI:
- **Remote Web Dashboard (`src/remote-ui/index.html`, `style.css`, `app.js`):**
  - Replaced polling-only updates with a `fetch()` `ReadableStream` SSE client (`/events`) with automatic reconnect & 4s polling fallback, live `syncMeta()` for players/backups, and a live connection status badge (`#streamBadge`).
  - Added **Force Stop** (`#actForceStop`), live Metrics Bar (TPS, CPU, Uptime, RAM bar), Console Log Filter + severity coloring + Clear button, Command History (`ArrowUp`/`ArrowDown`), Whitelist Quick-Add & Ban/Unban/Kick controls, Backups card with one-click Create Backup, accessible in-page `#confirmDlg` replacing `window.confirm()`, persisted language & instance selection (`olRemoteLang`, `olRemoteInst`), and fixed `langSel.onchange` re-rendering, `429` lockout messaging, and `403` read-only state sync.
  - Aligned `src/remote-ui/style.css` with `DESIGN.md` & `01-tokens.css` (emerald `--brand`, spatial borderless inner surfaces, 8px spacing rhythm, `--dur-*` motion, zero OS-default form chrome, and 44px mobile touch targets with 2×2 action grid).
- **Desktop Settings & IPC (`src/renderer/index.html`, `src/renderer/js/07-overview.js`, `src/preload.js`, `src/main/settings-handlers.js`, `src/renderer/locales/*.js`):**
  - Added `#remoteAllowedHostsInput` under Advanced Network settings and `#remoteOpenDashboard` button backed by dedicated `remote:open-dashboard` IPC (validated to `http://127.0.0.1:<port>/`).
  - Updated all 7 desktop locales (`en`, `vi`, `de`, `es`, `pt-BR`, `ru`, `zh-CN`) with full key parity.

## [8.0.3] - 2026-11-13

**Security Hardening, System Resilience, WCAG 2.2 AA Accessibility Completion, and Velocity UI Polish.**

### Security Hardening & Archive / Protocol Guards:
- **Webhook Redirect SSRF Guard (`src/main/webhook.js`):**
  - Updated `webhook.fire()` to pass `redirect: 'manual'` instead of following redirects implicitly, manually following up to 3 `3xx` hops while verifying every resolved `Location` target with `isSafeWebhookUrl()` so a remote webhook host cannot redirect requests into loopback, private LAN, or cloud metadata addresses (`169.254.169.254`). Ensured timeout timers are cleared via `finally`.
- **Editor `SKIP_DIRS` & Dotfile Enforcement (`src/main/editor.js`):**
  - Extracted shared `validateEditorTarget()` and `isSkippedPath()` helpers enforced in both `openFile()` and `saveFile()`, blocking direct read/write access to paths inside `SKIP_DIRS` (`libraries`, `cache`, `logs`, `versions`, `.git`, `observerlauncher-backups`) and hidden dotfiles/directories (`startsWith('.')`), and aligned `listFiles()` to skip root/nested dotfiles.
- **RCON Client Buffer Overflow / DoS Cap (`src/main/rcon.js`):**
  - Added `MAX_BUFFER` (`2 * 1024 * 1024`, 2 MB) to `RconClient._onData()` so malformed or oversized TCP streams cannot cause unbounded memory growth; clears buffers, destroys the socket, and rejects pending requests cleanly when exceeded.
- **Horizon `.zip` Archive Pre-Validation (`src/main/wizard.js`):**
  - Extracted shared `assertSafeArchiveEntries()` using `isSafeArchiveEntry()` and applied it to the Horizon `.zip` branch alongside the `.tar.gz` branch so tampered archives fail fast and are deleted before any file is extracted.

### Velocity Proxy UI & DESIGN.md Compliance:
- **Velocity Configuration Section Header (`src/renderer/index.html`, `src/renderer/css/06-modals.css`, `src/renderer/js/07-overview.js`, `src/renderer/locales/*.js`):**
  - Added `#proxyRawHead` (`prx.rawTitle` / `prx.rawSub` localized across all 7 languages: `en`, `vi`, `de`, `es`, `pt-BR`, `ru`, `zh-CN`) above `#propertiesRaw` to cleanly separate the Backend Servers panel from the direct `velocity.toml` editor in line with `DESIGN.md` calm sections, toggled its visibility in `refreshUI()`, and set `#properties .raw-editor` `min-height: 380px`.

### Accessibility (WCAG 2.2 AA):
- **Desktop Form Labels & Modal Dialog ARIA (`src/renderer/index.html`):**
  - Added explicit `aria-label` attributes to the remaining 14 unlabeled inputs (`#connectPublic`, `#tunnelManual`, `#jvmArgsInput`, `#contentFilter`, `#fbSearch`, `#marketQuery`, `#wmWpNameInput`, `#javaPathInput`, `#autoBackupCustomInput`, `#remoteTokenInput`, `#cfKeyInput`, `#webhookUrlInput`, `#prometheusPortInput`, `#nswVersionInput`).
  - Added `role="dialog"`, `aria-modal="true"`, and `aria-labelledby` (`onboardingModalTitle`, `nswModalTitle`) to `#onboardingModal` and `#newServerModal`.
- **Remote Web Dashboard Accessibility (`src/remote-ui/index.html`, `src/remote-ui/app.js`):**
  - Added `aria-label` attributes to `#langSel`, `#cmdInput`, `#tokenInput`, and dynamically created `#instPicker`, and added `role="dialog"`, `aria-modal="true"`, `aria-labelledby="gateTitle"` to the `#gate` authentication overlay.

### Tests & Release Tooling:
- Added `tests/v803-audit.test.js` (50 assertions covering webhook redirect SSRF, editor `SKIP_DIRS`/dotfile isolation, RCON buffer cap, Horizon zip safety, WCAG 2.2 AA attributes, and 7-locale Velocity strings).

## [8.0.2] - 2026-11-12

**Full-Project Security Audit, Modpack Subsystem Overhaul, Orphaned Feature Wiring, and Accessibility (WCAG 2.2 AA) Release.**

### Security Hardening & Archive / Network Guards:
- **HTTP Redirect SSRF Guard (`src/main/http.js`):**
  - Updated `downloadAttempt()` so any download whose initial URL passes `isSafeDownloadUrl(url)` follows redirects manually (`redirect: 'manual'`, up to 8 hops) and validates every `Location` target against `isSafeDownloadUrl(nextUrl)`, aborting with HTTP 403 if a redirect hop targets loopback, private, link-local, or cloud metadata addresses.
- **Zip-Slip & Archive Extraction Hardening (`src/main/validate.js`, `src/main/platform/win32.js`, `src/main/platform/linux.js`, `src/main/wizard.js`):**
  - Hardened `isSafeArchiveEntry()` in `src/main/validate.js` to reject ASCII control characters (`[\x00-\x1f]`) and Windows drive-relative paths (`/^[A-Za-z]:/`).
  - Added `verifyZipEntriesWin()` in `src/main/platform/win32.js` (properly disposing the `ZipFile` handle in `finally`) and enforced it in both `restoreBackup()` and `extractArchive()` so modpack archives are checked for zip-slip before extraction on Windows.
  - Hardened `listArchiveEntries()` in `src/main/platform/linux.js` to reject zip and tar symlink/hardlink entries and added `--no-same-owner` to all `tar` extraction calls across `linux.js` and `wizard.js`, plus `tar -tzf` entry validation before extracting Horizon `.tar.gz` archives.
- **Modpack Override Symlink & Cancel Rollback Guards (`src/main/modpacks.js`):**
  - Updated `copyOverridesWithConfirm()` to skip symbolic links (`e.isSymbolicLink()`) and copy only `safeTarget`-validated regular files one by one instead of recursive `fs.cpSync(overridesDir, ...)`.
  - Rolled back the `FileTransaction` (`tx.rollback()`) when the user cancels the override confirmation dialog in both `.mrpack` and CurseForge modpack imports so previously downloaded jars are not left orphaned in `mods/`.
  - Validated `index.overrides` through `safeTarget(extractDir, ...)` in `importCfModpack()`.
- **Remote Dashboard Host & CSP Hardening (`src/main/remote.js`, `src/remote-ui/index.html`):**
  - Required a non-empty `Host` header in `remote.js` (`Boolean(hostHdr) && isLoopbackHostHeader(hostHdr)`) to close the empty-Host bypass.
  - Added `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY` headers to Remote Dashboard asset responses and a matching `<meta http-equiv="Content-Security-Policy">` tag in `src/remote-ui/index.html`.
- **Offline Player Administration & Null-Path Guards (`src/main/players.js`, `src/main/server-files.js`):**
  - Exported `offlineUUID(name)` from `src/main/server-files.js` and used `resolvedUuid = uuid || offlineUUID(name)` in offline `whitelistToggle()`, `banToggle()`, and `opToggle()` so manual name-only actions write valid offline UUIDs and match existing entries by UUID or case-insensitive name.
  - Guarded `readPlayer()` when `ctx.currentServerPath` is unset, and escaped `chosen.gameVersions` / `chosen.loaders` with `esc()` in `src/renderer/js/05-marketplace.js`.

### Modpack Subsystem Overhaul:
- **Marketplace Modpack Install & Search (`src/renderer/js/05-marketplace.js`, `src/renderer/js/11-market.js`, `src/main/marketplace.js`, `src/main/modpacks.js`):**
  - Fixed two renderer bugs where `item.kind === 'modpack'` was overwritten to `'fabric'`, `'neoforge'`, `'forge'`, or `'mod'` in `runMarketSearch()` (`11-market.js`) and `openInstallModal()` (`05-marketplace.js`), which caused modpacks to be installed as single `.jar` files instead of full modpacks.
  - Added CurseForge modpack support to `modpack:install-from-market` and passed `source: item.source` from the renderer, including `openBlockedDialog()` handling when CurseForge authors block third-party downloads.
  - Updated Modrinth modpack search in `src/main/marketplace.js` to honour `loader`, `version`, and `category` filters with automatic filter relaxation, and prevented CurseForge modpack downloads from forcing `neoforge` when no loader filter is set.
- **`.mrpack` Spec & Headless MCP Modpack Tools (`src/main/modpacks.js`, `src/mcp/tools.js`):**
  - Added `server-overrides/` directory support alongside `overrides/` in `importMrpackFromPath()`.
  - Eliminated double extraction of `.mrpack` archives when dispatched from `importModpackFromPath()`.
  - Guarded `dialog.showMessageBox` with `canShowDialog(ctx)` in `importCfModpack()` so headless/MCP CurseForge modpack imports never crash without a window.
  - Updated MCP tools `install_from_market` and `import_modpack_path` to use `importModpackFromPath()` (supporting both `.mrpack` and CurseForge `.zip` packs), and added `verifyFileHash()` + `isZipFile()` checks to `assemble_modpack`.

### Orphaned Features Wired & IPC Cleanup:
- **Velocity Proxy Backend Servers Panel (`src/renderer/js/06-properties.js`, `src/renderer/js/07-overview.js`, `src/renderer/js/10-properties.js`):**
  - Wired `#proxyServersPanel`, `#proxyServersList`, and `#proxyServerAddForm` on the Server Properties tab (`proxyServersGet`, `proxyServersAdd`, `proxyServersRemove`) when the active server is a Velocity proxy.
- **World Cloning UI & Cross-Folder Validation (`src/renderer/js/04-worlds.js`, `src/main/world-ops.js`, `src/main/content-handlers.js`, `src/renderer/locales/*.js`):**
  - Added a **Clone** button (`data-clone-world`) on world cards in the Worlds tab with localized prompts across all 7 languages (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`).
  - Updated `cloneWorld()` to default `targetRoot` to the current server folder, exclude `session.lock`, and validate cross-folder `targetServerPath` against registered launcher instances.
- **Duplicate Tunnel IPC Removal (`src/main/tunnel.js`):**
  - Removed unused duplicate IPC handlers `tunnel:install` and `tunnel:refresh`.

### Accessibility (WCAG 2.2 AA):
- **Form Labels, Dialog ARIA, Heading Hierarchy & Tap Targets (`src/renderer/index.html`, `src/renderer/css/03-overview.css`, `src/renderer/js/11-market.js`):**
  - Added explicit `aria-label` attributes to 21 unlabeled form controls and 3 dynamically populated buttons across `src/renderer/index.html`.
  - Added `aria-labelledby="blockedModalTitle"` and focus trapping (`trapFocus`/`releaseFocus`) to `#blockedModal`.
  - Fixed the `h1 -> h3` heading level skip on the Console tab by promoting `<h2 data-i18n="con.title">` with matching CSS rules.
  - Increased `.step-chip` minimum height to `28px` to satisfy the WCAG 2.2 AA `24×24px` target size requirement.

## [8.0.1] - 2026-11-11

**Security Hardening, Supply-Chain Verification, MCP Parity, and Performance Optimization Release.**

### Supply-Chain Security & Hardening:
- **Adoptium JRE SHA-256 Verification (`src/main/settings-handlers.js`, `tests/adoptium-hash.test.js`):**
  - Added `resolveAdoptiumAsset(major, osName, arch)` to query `/v3/assets/latest/{major}/hotspot` before downloading the portable Java runtime.
  - Enforced `verifyFileHash(zipPath, { sha256 })` on downloaded JRE archives before staging or executing `java.exe`.
- **MCP Metadata Endpoint Rate Limiting (`src/mcp/server.js`):**
  - Added per-client rate limiting (`120 req/min`) to `/tools`, `/prompts`, `/prompt`, `/resources`, and `/resource-templates`.
- **MCP Bridge Config Bounds & Parity (`src/mcp/bridge.js`, `tests/mcp-bridge-tools-sync.test.js`):**
  - Bounded `readConfig()` in `src/mcp/bridge.js` to reject `mcp-bridge.json` files over 4096 bytes, out-of-range ports, or tokens exceeding 256 characters.
  - Guarded the `process.stdin` listener under `if (require.main === module)` so unit tests can import `bridge.js` directly without hanging the event loop.
  - Added `tests/mcp-bridge-tools-sync.test.js` enforcing 80-tool parity between `src/mcp/tools.js` and `STATIC_TOOLS`.
- **Pinggy Ephemeral Askpass Token (`src/main/pinggy.js`):**
  - Replaced static dummy password with a per-process `crypto.randomBytes(16).toString('hex')` token and registered an exit hook to unlink the helper script.
- **Doctor Log Scanner Bounds (`src/mcp/doctor.js`):**
  - Bounded `scanLogForMissingDeps(text)` to a 256 KB tail, 4000-character line cap (`REGEX_MAX_LINE`), and `ANALYZE_BUDGET_MS` time budget.
- **World Name & Remote Bind Safeguards (`src/main/world-ops.js`, `src/renderer/js/08-shell.js`, `tests/world-name-sanitize.test.js`):**
  - Updated `sanitizeWorldName()` to reject Windows-reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`) and trailing dots.
  - Added an explicit confirmation dialog when saving an off-loopback Remote API bind address with an empty IP allowlist.
- **Fallback Skin PNG Signature Check (`src/main/skins.js`):**
  - Added `isValidPngBuffer()` verifying the 8-byte PNG magic header before caching or serving `steve.png` from the mirror.

### Performance & Cache Consistency:
- **CurseForge Blocked File Fast Path (`src/main/curseforge.js`, `tests/curseforge-blocked-perf.test.js`):**
  - Optimized `verifyBlockedFiles()` to hash exact filename matches first before scanning unrelated files in `mods/`, and switched from dual SHA-1+SHA-512 to SHA-1 only.
- **Content Classifier Cache Key (`src/main/content-conflicts.js`):**
  - Added file `size` alongside `mtimeMs` in `safeClassify()` cache entries to prevent stale hits when archives share timestamps.
- **Cleanup & Documentation (`src/main/textures.js`, `CODE_SIGNING.md`, `README.md`, `CONTRIBUTING.md`, `tests/i18n.test.js`):**
  - Removed unused `RAW_BASE` alias in `textures.js`, updated `CODE_SIGNING.md` to `8.0.x`, updated tool and suite counts (`80` MCP tools, `174` test suites), and added `LOCALES_META` disk parity check in `tests/i18n.test.js`.

## [8.0.0] - 2026-11-09

**Major Release: Player Inspector 2.0, Native Pumpkin & Horizon Rust Server Integration, Interactive World Map with Low-Resource Mode & Multi-Version Structure Cartography, Seamless 3D Armor & Skin Rendering, Resilient Multi-Instance Management, and Comprehensive UI/UX Polish.**

### Player Inspector 2.0 & Real-Time Player Administration:
- **Spatial Character Stage (`src/renderer/js/03-players.js`, `src/renderer/index.html`, `src/renderer/css/04-players.css`, `src/renderer/css/07-polish.css`):**
  - Replaced bottom 5-card equipment spam with an integrated Character Stage centering the 3D player canvas.
  - Added 38×38px equipment rail brackets: vertical armor bracket on left (`Helmet`, `Chestplate`, `Leggings`, `Boots`), hands on right (`Mainhand`, `Offhand`), and dynamic Armor Defense rating badge.
  - Added dynamic ambient dimension lighting responding to player dimension (`overworld`, `nether`, `end`).
  - Added micro-durability indicators and rich item tooltip metadata with glowing enchantments and item IDs.
- **Live Online Player Inspection & State Resilience (`src/renderer/js/03-players.js`, `src/main/players.js`):**
  - Resolved inspection failure on online players without offline `.dat` saves on disk (essential for native Rust servers like PumpkinMC and Horizon, or newly connected players).
  - Fixed premature deselection in `renderPlayers()`: changed `if (!still || !still.hasData)` to `if (!still)`, ensuring active players stay selected during background state polling.
  - Added runtime fallback data for online players when reading `.dat` fails, populating live coordinates, dimension, health, 3D skin model, and live admin quick actions (`OP`, `Whitelist`, `Teleport`, `Kick`, `Ban`).
  - Fixed Online filter tab switching: added `userSelectedFilter` flag preventing automatic fallback to Offline when 0 players are online, respecting explicit user clicks.
  - Unified log parsing regex in `server-files.js` and `server-lifecycle.js` to `/(?:^|[:\]\s])\s*([\w.-]{1,16})\s+joined the game/i`, capturing player join and leave events across both colon-delimited (`[INFO]:`) and modern simple-log formats (`[INFO]`) used by PumpkinMC and Horizon.
  - Bypassed 1500ms `save-all flush` blocking delay on native engines to eliminate tab-switch freezes.
- **High-Legibility Telemetry HUD (`src/renderer/js/03-players.js`):**
  - 10-segment precision meters for Health (absorption highlights) and Food (saturation indicators).
  - In-game styled XP progress bar with neon level indicator and total points.
  - One-click `[↗ Map]` coordinate jump button transitioning to World Map centered on player location.
  - Active potion effect pill strip with Roman numeral potency and countdown timers.
- **Unified 9×4 Inventory Matrix & Editorial Lore Drawer (`src/renderer/js/03-players.js`):**
  - Integrated Main Inventory (rows 1–3) and Hotbar (row 4) into a cohesive 9-column matrix.
  - Segmented controller switching between 36-slot inventory and 27-slot Ender Chest.
  - 54px enlarged inventory cells with 40px pixelated icons, instant search, and slot/name/count sorting.
  - Editorial Lore Drawer rendering custom names, formatted enchantment stacks, lore with Minecraft `§` color codes, and NBT tags.
- **Live Admin & NBT Data Editor (`src/renderer/js/03-players.js`):**
  - Grouped command tiles: Player Recovery (Heal, Feed, Extinguish), Gamemode switcher, XP adjustments, Item dispenser, and Teleportation.
  - Isolated safety zone for destructive actions (Kick, Ban, Clear Inventory) with double-confirmation dialogs.
  - Offline `.dat` editor with validation and automatic backup safety nets.

### Native Rust Engine Integration (Pumpkin & Horizon):
- **Pumpkin Server Support (`src/main/pumpkin-config.js`, `src/main/adapters/pumpkin.js`, `src/main/server-files.js`):**
  - First local hosting application with native out-of-the-box support for [Pumpkin](https://github.com/Pumpkin-MC/Pumpkin).
  - Zero Java/JVM required: runs native binaries (`pumpkin-X64-Windows.exe`, `pumpkin-X64-Linux`, `pumpkin-ARM64-macOS`) with ~100MB working set and sub-second launch times.
  - Multi-source download resolution with mirror fallback (`ghfast.top`) and release tag reconciliation.
  - Bidirectional `Pumpkin.toml` and `server.properties` synchronization covering port, max players, online-mode, MOTD, difficulty, gamemode, PVP, nether, whitelist, spawn protection, view distance, seed, and compression.
  - Content library automatically adapts for native engines with clear instructions and `[Open plugins folder ↗]` action.
  - Added Pumpkin TPS and MSPT console metric parsers.
- **Horizon Engine Hardening (`src/main/horizon-config.js`, `src/main/server-files.js`):**
  - Maintained full support for Horizon MC 26.3 native server.
  - Optimized wizard descriptions (~150–250MB RAM working set, zero Java required).
  - Wizard Step 2 and 3 polish: tag clearance for Rust Native badges, version state reset when switching software, and suppression of Java checks for native engines.

### World Map Cartography, Low-Resource Mode & Multi-Version Structures:
- **Low-Resource Mode Engine Overhaul (`src/renderer/js/02-worldmap.js`, `src/main/worldmap.js`, `src/main/content-handlers.js`):**
  - Fixed logic bug where `isFast` evaluated to `true` whenever `wm.lowResourceMode` was active, properly enforcing 18-chunk compact radius (~1,300 chunks) instead of 64 chunks (16,600+ chunks).
  - Forwarded `lod: rect?.lod || 'full'` over IPC, skipping expensive heightmap parsing, 3D relief loops, and structure extraction in low-res mode.
  - Eliminated split-screen rendering artifacts when toggling Low-Resource mode by clearing `wm.biomes` and `wmColorCache` and validating `hasCompleteBiome` in `wmGetTile()`.
  - Reduced memory consumption from 600–800 MB down to ~120–160 MB with dynamically scaled tile and region caches.
  - Exported `clearBiomeCaches()` in `src/main/worldmap.js`, triggered automatically on tab switch or instance switch to release memory back to the OS.
- **Multi-Version Structure Recognition (`src/renderer/js/02-worldmap.js`, `src/main/worldmap.js`):**
  - Structure parser handles both legacy nested `Level.Structures.Starts` (Minecraft 1.12–1.17 TitleCase: `Village`, `Mineshaft`, `Temple`, `Monument`, `Fortress`, `EndCity`, `Stronghold`) and modern flat `structures.starts` (1.18–1.21+ & 26.x: `minecraft:village_plains`, `pillager_outpost`, `ancient_city`, `trial_chambers`, `trail_ruins`).
  - Added `resolveStructureIcon()` with contextual emoji icons and readable formatted popup cards.
- **World Map Player Card Redesign (`src/renderer/js/02-worldmap.js`, `src/renderer/css/07-polish.css`):**
  - Repositioned health badges to Row 2 alongside dimension badges (`[overworld] [❤️ 20]`), allocating full horizontal width (>120px) in Row 1 for player names without truncation.
  - Interactive player jump, inspect, and `/tp` actions.
- **Anvil LZ4 Decompression & Cartography (`src/main/worldmap.js`):**
  - Integrated built-in LZ4 block decompression for Minecraft Anvil chunk compression algorithm 4 (`LZ4Block`), resolving chunk cartography on Pumpkin region files.
  - Explored chunks render with 4×4 relief heights, water bodies, real biome boundaries, and surface blocks.
  - Empty-world guidance HUD: radar grid, spawn marker, and informative status card for ungenerated worlds.
- **Performance Warning Banner (`src/renderer/js/02-worldmap.js`):**
  - Migrated warning banner persistence from permanent `localStorage` to `sessionStorage`.
  - Clicking the `#wmPerfPill` HUD element re-opens the advisory notice on demand.

### 3D Geometry, Mod Armor & Procedural Item Rendering:
- **Seams & Z-Fighting Elimination (`src/renderer/js/03b-player-3d.js`):**
  - Sealed visible micro-seams across limbs, torso, and head by normalizing polygon boundaries and adjusting depth offsets.
  - Resolved Z-fighting flickering between inner skin and outer clothing layers with anatomical expansion offsets.
  - Fixed helmet overlay rendering: eliminated opaque white mask glitches on modded helmets (e.g. Ice and Fire dragon helmets) and removed oversized neck collars.
  - Model-first texture resolution for modded armor and items; fixed sprite cropping on multi-frame animated textures.
- **Procedural 3D Block & Mod Item Renders (`src/renderer/js/03b-player-3d.js`):**
  - Procedural multi-face 3D TNT rendering with authentic top fuse and labeled side sticks.
  - Procedural 3D Waystones as isometric stone pillars with glowing warp crystals.
  - Tiered Sophisticated Backpacks with authentic leather textures and tier-colored metallic buckles.
  - Offline-first 0ms response time with 120ms debounce stabilization.

### Multi-Instance Management & Path Normalization:
- **Resilient Instance Store (`src/main/settings.js`, `src/renderer/js/08-shell.js`):**
  - Self-healing migrations for legacy instance keys (`path` -> `serverPath`) and missing instance IDs.
  - Windows case-insensitive path normalization (`isSamePath`) to duplicate server detection, preventing false duplicate blocks across drive letter casing or trailing slashes.
  - Automatic active player deselection when switching between server instances to prevent cross-server state bleed.

### UI/UX, Design System & Localization:
- **DESIGN.md Compliance (`src/renderer/css/07-polish.css`, `src/renderer/index.html`):**
  - World Map performance notice redesigned with Feather SVG vector icons and design tokens.
  - Neutralized OS-default button chrome on `#wmDismissWarning` (`.btn-icon`, `.wm-perf-dismiss`).
  - Dedicated `.content-native-notice` card for native engines with Rust Native badge tag and SVG icon.
  - Clarified Beginner Mode sharing card between home Wi-Fi LAN sharing and public tunnels (Playit / Pinggy).
- **100% Localization Coverage:** Full parity across all 7 supported locales (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`).
- **Quality Gates:** 100% pass rate across automated test suites with zero duplicate blocks and complete headless/IPC compliance.
  - Flanked model laterally with sleek 38px equipment brackets: left rail houses vertical armor slots (`Helmet`, `Chestplate`, `Leggings`, `Boots`), while right rail presents `Mainhand`, `Offhand`, and total Armor Defense points.
  - Dynamically computes total player armor defense rating from equipped armor attributes.
  - Retained ambient spatial aura reacting to player world dimension (Overworld, Nether, The End).
  - Harmonized Overview typography into two structured cards (`.pd-vitals-card` and `.pd-telemetry-card`) using unified `--font-ui` and `--font-mono` type scale.
- **High-Legibility Telemetry HUD & World Map Bridge (`src/renderer/js/03-players.js`, `src/renderer/index.html`):**
  - Implemented 10-segment precision visual meters for Health (with absorption highlights) and Food (with saturation ratings).
  - Added in-game styled XP progress bar with neon level numeral.
  - Added direct World Map jump bridge (`[↗ Map]`) on player coordinates that transitions to the World Map and centers the viewport on player's position.
  - Rendered active potion effects as a clean horizontal pill strip with Roman numeral amplifiers and countdown timers.
- **Unified Inventory Matrix & Editorial Lore Drawer (`src/renderer/js/03-players.js`, `src/renderer/index.html`, `src/renderer/css/04-players.css`):**
  - Integrated 9×3 Main Inventory and 9×1 Hotbar into a single 9-column matrix.
  - Enlarged inventory cells to 54px with 40px crisp pixelated item icons.
  - Added segmented view switch between Player Inventory (36 slots) and Ender Chest (27 slots).
  - Positioned `#invItemDetail` under the matrix with clean placeholder state to eliminate lower card void.
  - Built editorial item inspection drawer with full support for Minecraft section-sign (`§`) color formatting codes, enchantments, durability, and NBT tags.
  - Fixed duplicate dropdown trigger on `#ecSort` by isolating custom select initialization.
- **Tooltip Rich HTML Entity Rendering (`src/renderer/js/03-players.js`, `src/renderer/js/00b-tooltip.js`):**
  - Resolved raw unescaped HTML string rendering in equipment tooltips by returning unescaped markup from `itemTooltipHtml()` with dynamic values safely escaped via `esc()`.
  - Added HTML entity decoding in `00b-tooltip.js` to ensure attribute strings render rich formatted elements (bold titles, purple glowing enchantments, durability bars, monospace item IDs).
  - Escaped template literal attributes with `esc(tipHtml)` across inventory and equipment grids to prevent quote truncation.
- **Dense Statistics Telemetry & Modular Admin (`src/renderer/js/03-players.js`, `src/renderer/index.html`):**
  - Converted oversized stat card grid into a high-density, searchable, and sortable telemetry table with category filtering.
  - Clustered live admin actions into intention tiles (Vitals Recovery, Gamemode Switch, XP Controls, Teleportation, Item Giver) with dangerous actions (Kick, Ban, Clear) isolated in a safety zone.
  - Validated offline `.dat` NBT editor with range constraints and automated safety backup.

### Native Rust Engine Integration (Pumpkin):
- **Native Pumpkin Server Support (`src/main/adapters/pumpkin.js`, `src/main/pumpkin-config.js`):**
  - Added dedicated software adapter for [Pumpkin](https://github.com/Pumpkin-MC/Pumpkin) (high-concurrency Minecraft server written in Rust).
  - Implemented standalone multi-architecture binary resolution (`pumpkin-X64-Windows.exe`, `pumpkin-X64-Linux`, `pumpkin-ARM64-macOS`).
  - Added full parser and two-way synchronizer between `Pumpkin.toml` and server properties (`server-port`, `max-players`, `online-mode`, `motd`, `difficulty`, `gamemode`, `hardcore`, `pvp`, `force-gamemode`, `allow-nether`, `white-list`, `enforce-whitelist`, `spawn-protection`, `op-permission-level`, `view-distance`, `simulation-distance`, `level-seed`, `network-compression-threshold`, `prevent-proxy-connections`, `resource-pack`, `broadcast-console-to-ops`).
  - Pre-populates all standard Minecraft property groups (gameplay, world, network, security) with sane defaults so Server Properties tab is fully populated without missing fields.
- **Server Lifecycle & Native Handlers (`src/main/content-handlers.js`, `src/main/server-lifecycle.js`, `src/main/server-files.js`, `src/main/server-compat.js`):**
  - Fixed `ReferenceError: syncHorizonToml is not defined` when applying or restoring server properties by implementing safe `syncPumpkinToml` and `syncHorizonToml` atomic synchronizers in `content-handlers.js`.
  - Updated `isNative` engine evaluation and process adopt regex to support Pumpkin (`pumpkin.exe` / `pumpkin`).
  - Automatically syncs UI server properties to `Pumpkin.toml` on launch without requiring Java, JVM flags, or asset extraction.
  - Added Pumpkin software detection based on binary name and TOML configuration files.
  - Fixed `detectServerTarget` in `server-compat.js` checking Pumpkin before Horizon so `pumpkin.exe` is accurately tagged with `loader: 'pumpkin'`.
  - Added `pumpkin` to `LOADER_FAMILY`.
  - Enhanced `parseSimpleToml` in `horizon-config.js` to parse dotted sections (e.g. `[networking.java]`, `[world.chunk]`).
- **Settings & Content UI Differentiation (`src/renderer/js/07-overview.js`, `src/renderer/js/00-core.js`, `src/renderer/js/08-shell.js`, `src/renderer/index.html`):**
  - Removed static `data-i18n` binding from `#setNativeEngineTitle` and `#nativeNotice` in `index.html` so `applyLocale()` does not clobber Pumpkin engine labels back to Horizon.
  - Enhanced `applyLocale()` and `refreshUI()` to dynamically update native engine headings and notice text to distinguish Pumpkin from Horizon Dedicated Server.
  - Updated `isNatSave` in `08-shell.js` to recognize Pumpkin instances, bypassing inappropriate Java heap allocation checks when saving settings.
  - Dynamically updates the native server notice banner in the Content tab (`#contentNativeNoticeText`) to explain Pumpkin's native architecture.
  - Polished Content tab UX for native engines: automatically hides the Java-only `Mods` subtab and `Modpack tools` when inspecting native servers. Replaced inappropriate prompts to install Java plugins (EssentialsX, LuckPerms, Vault) or import `.jar` files with clean empty-state guidance and a direct `[Open plugins folder ↗]` action button.
  - Added localized strings across all 7 supported languages (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`).
- **World Map & Chunk Cartography Hardening (`src/main/worldmap.js`, `src/main/pumpkin-config.js`, `src/main/gamerules.js`, `src/renderer/js/02-worldmap.js`):**
  - Resolved `PartialReadError: Read error for undefined: Missing characters in string` and infinite `loading biomes…` hang on Pumpkin worlds by implementing a pure JavaScript decompressor for Minecraft Anvil compression algorithm 4 (`LZ4Block` container format used by `lz4-java` and Pumpkin).
  - Integrated LZ4 decompression directly into `readChunkRaw` and `readChunkNbtSync`, enabling seamless chunk NBT parsing for all explored Pumpkin chunks.
  - Wrapped `readChunkNbt` in safe `try/catch` handlers inside `readBiomes` so unreadable or corrupt chunks never crash viewport queries or lock the UI in endless retry loops.
  - Configured default chunk format to standard Minecraft Anvil (`[world.chunk] type = "anvil"`), ensuring `.mca` files are generated in `world/dimensions/minecraft/overworld/region` for map terrain and biome visualization.
  - Enhanced `longToBigInt` using `BigInt.asIntN(64, ...)` to ensure signed 64-bit seed strings match `Pumpkin.toml` and vanilla seeds.
  - Added fallback in `readGameRules` to read modern 26.x/Pumpkin game rules from `world/data/minecraft/game_rules.dat`.
  - Suppressed false alarm red error toasts in `02-worldmap.js` when a world has not yet been generated on disk (`noWorld`).
  - Solved empty-world map confusion: when zero `.mca` chunks exist on disk (`wm.explored.size === 0`), suppressed the confusing, jagged 16-block synthetic noise wash and false "zoom in" prompts, replacing them with a sleek radar grid, spawn point marker, and a high-contrast HUD card informing users that Pumpkin creates world chunks as players explore.
  - Automatically renders full authentic 4x4 relief terrain, water bodies, and real biomes as soon as chunks are generated by connected players.
- **Wizard & Multi-Language UI (`src/main/wizard.js`, `src/renderer/index.html`, `src/renderer/js/12-wizard.js`, `src/renderer/locales/*.js`):**
  - Added Pumpkin setup card in Create Server wizard under Featured / Native & Proxy filters.
  - Added dedicated Step 4 memory panel for Pumpkin showcasing its ultra-lightweight dynamic working set (~100 MB) with zero JVM heap requirement.
  - Resolved Step 1 wizard navigation blocker: folder selection now immediately enables the Next button, and the server name/subfolder field is clearly marked as optional.
  - Implemented automatic high-speed CDN/mirror download fallback (`ghfast.top`) alongside verified GitHub release tag mappings to prevent download stalls or 404 errors.

### Player Inspector & Inventory Texture Rendering:
- **Infinite Render Loop Elimination (`src/main/textures.js`, `src/renderer/js/03-players.js`):**
  - Fixed a re-render cascade in Player Inspector where ~78 lightweight vanilla items (< 2048 bytes) continuously re-triggered background downloads and IPC broadcasts on cache hits.
  - Debounced `onIconsUpdate` by 120ms to batch icon arrival events and eliminate UI stutter.
- **Procedural 3D Mod & Item Rendering (`src/main/custom-item-renders.js`, `src/main/textures.js`):**
  - Added procedural pixel-perfect 32x32 generators for mods lacking flat 2D icons: Sophisticated Backpacks (leather, copper, iron, gold, diamond, netherite with tier-colored buckles) and Waystones (3D stone pillar with purple warp crystal).
  - Added authentic multi-face 3D isometric renderer for TNT with distinct circular top fuse pattern and shaded side labels, eliminating 2D flat textures.
- **Client-Side Isometric Pre-Render Guard (`src/renderer/js/03-players.js`):**
  - Updated `isPreRenderedIcon` to inspect alpha corners rather than blindly assuming dimensions > 32 are 3D rendered, ensuring flat CDN textures are properly converted into isometric cubes.

### Subsystem, Localization & Quality Gates:
- **100% Locale Coverage:** Synchronized new strings across all 7 supported locales (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`) with 0 missing and 0 dead keys.
- **170 Test Suites Passing:** 100% pass rate across all 170 automated test suites with zero duplicate blocks and full headless compliance.
- **Version Bump:** Bumped application version to `8.0.0` in `package.json`.



## [7.0.1] - 2026-11-02

**Maintenance, Mod Armor Preview, Multi-Engine Hardening, and Subsystem Reliability Release.**

### Player Inspector & 3D WebGL Rendering:
- **Mod Armor Texture Support (`src/main/mods-index.js`, `src/main/textures.js`, `src/renderer/js/03b-player-3d.js`):**
  - Extended `getArmorMaterial(id)` in `03b-player-3d.js` to parse namespaced item identifiers (`<namespace>:<material>_<armor_piece>`), returning metadata with `isMod: true`.
  - Decoupled texture loading and material binding per armor slot (`texHelmet`, `texChest`, `texBoots` on layer 1; `texLegs` on layer 2).
  - Added `armormod` and `armormodlegs` endpoints to `src/main/textures.js` routing via `readModArmorTexture(file, layer)`.
  - Implemented `candidateArmorEntries` and `readArmorTexture` in `src/main/mods-index.js` to look up mod armor PNG textures directly inside active mod JAR files at `assets/<namespace>/textures/models/armor/<material>_layer_<layer>.png`.
- **Slim/Alex Model Arm Alignment:**
  - Adjusted Alex skin geometry arm offset from 5.0 to 5.5 units in `03b-player-3d.js` to eliminate mesh clipping with 3D armor geometry.
- **Armor Texture Mirroring (`src/renderer/js/03b-player-3d.js`):**
  - Implemented `uvcMirrored(uv, texW, texH)` to flip U coordinates and map East face to outer right-limb texture for left limbs (`cLeftArmArmor`, `cLeftLeggings`, `cLeftBoot`), preventing transparent outer armor faces and base skin show-through.
- **Player Inspector Float Precision Formatting (`src/renderer/js/03-players.js`):**
  - Added `fmtStat()` to format raw NBT 32-bit floats (Health, Saturation) to at most 1 decimal place, preventing text wrapping in health vital meters and text collision in `#pdSupport`.

### Player Analytics:
- **Blocks Mined Leaderboard Fix (`src/main/player-analytics.js`):**
  - Updated `extractStats()` to aggregate all block break counts recorded under `json.stats['minecraft:mined']`. Resolves an issue where mined blocks were missed when servers tracked block stats exclusively within sub-keys.

### Multi-Engine & Doctor Subsystem Hardening:
- **Doctor Diagnostic Engine Polymorphism (`src/mcp/doctor.js`, `src/mcp/tools.js`):**
  - Updated `diagnoseFromData()` to recognize native engines (`isNative || hasNativeBinary || software === 'horizon'`). Bypasses Java-specific checks including JRE installation, Java version compatibility, JVM flags, and Mojang EULA file verification.
  - Added `rust-panic` rule to `CRASH_RULES` and `classifyCrash` to diagnose Rust panics, signal terminations, and unhandled native unwind events.
  - Forwarded native server properties (`isNative`, `hasNativeBinary`, `nativeBinary`, `software`, `engineType`) through MCP `tDiagnoseServer`.
- **Modpack & Port Fallback Support (`src/main/tunnel.js`, `src/main/modpack-manifest.js`):**
  - Added fallback port detection in `src/main/tunnel.js` reading `server.port` from `server.toml` when `server.properties` is omitted on native servers.
  - Added `'horizon'` to `KNOWN_LOADERS` in `src/main/modpack-manifest.js`.
- **Docker Export Support (`src/main/docker.js`):**
  - Added native engine entry `horizon: 'horizon'`, outputting a minimal container configuration based on `node:20-bookworm-slim` without bundled JRE packages.

### CLI & Headless Services:
- **CLI Startup Flag Ordering & Commands (`src/cli.js`):**
  - Fixed foreground startup check to verify flags (`--fg`, `--foreground`) across all argv positions, preventing background detachment when flags precede the `start` command.
  - Added `restart` CLI command executing `safe_restart`.
  - Added `cmd` / `command` CLI command executing `send_console_command`.
- **Headless Graceful Resource Teardown (`src/headless.js`):**
  - Added explicit cleanup for active network tunnels (`stopAllPinggy()`) and metrics listeners (`ctx.stopPrometheus()`) upon headless shutdown.

### MCP (Model Context Protocol) Security & Subsystem Hardening:
- **Path Traversal Elimination (`src/mcp/tools.js`):**
  - Added strict `path.basename(name) === name` validation to `tDeleteContent`, blocking directory traversal escapes (`../server.properties`, `../world`) out of `mods/`, `plugins/`, and `datapacks/`.
- **Sensitive Credential & Secret Masking (`src/mcp/tools.js`, `src/mcp/resources.js`):**
  - Direct file reads via `tReadFile`, `tReadManyFiles`, and the `observer://file/{path}` resource template now route through `maskSecrets()`, ensuring plain-text credentials (`rcon.password`, Velocity `forwarding-secret`) are never leaked to LLM clients.
- **Privilege Escalation Defense (`src/mcp/tools.js`):**
  - Removed `mcpAutoAllowWrite` and `mcpReadOnly` from `SETTABLE` so autonomous clients cannot modify their own safety gates or disable confirmation dialogs via `set_setting`.
- **Export Modpack System Boundary Protection (`src/mcp/tools.js`):**
  - Added system directory boundary verification to `tExportModpack`, blocking writes targeting OS system directories (`C:\Windows`, `/etc`, etc.).
- **Rate-Limiting & Client Isolation Fix (`src/mcp/bridge.js`, `src/mcp/server.js`):**
  - Forwarded `x-ob-client: CLIENT_ID` in `fetchResource`, `fetchToolsFromApp`, and `fetchJsonPath`, preventing multi-client or subscription requests from falling into a shared global bucket.
  - Increased resource endpoint limit to 180 req/min, preventing background resource polling from causing HTTP 429 rate limit errors.
- **Headless & Background Modpack Overrides Guard (`src/main/modpacks.js`):**
  - Added `canShowDialog()` helper in `importMrpackFromPath` and `copyOverridesWithConfirm` to avoid Electron modal dialog invocation and process deadlocks in headless, CLI, or MCP contexts.
- **Stream Performance & UTF-8 Integrity (`src/mcp/server.js`):**
  - Replaced quadratic string concatenation in POST `/rpc` handler with a chunked buffer array, eliminating $O(N^2)$ byte length scans and preserving multi-byte UTF-8 character integrity.
- **Tool Payload Preservation (`src/mcp/bridge.js`, `src/mcp/tools.js`):**
  - Fixed payload unpacking in `bridge.js` so flat tool return objects retain their keys instead of collapsing to `{ ok: true }`. Ensured `tReadFile` returns both structured `result` and backward-compatible fields with masked secrets.
- **Tool-Based Prompt Discovery (`src/mcp/tools.js`, `src/mcp/bridge.js`):**
  - Registered `list_prompts` and `get_prompt` read-tier tools so AI clients without native prompt menus can discover and execute workflow prompts programmatically. Added offline fallback for `prompts/list` in `bridge.js`.
- **Bridge Lifecycle & Spec Upgrades (`src/mcp/bridge.js`, `src/mcp/prompts.js`, `src/mcp/resources.js`):**
  - Added stale launcher PID detection with automatic dead config cleanup via `process.kill(cfg.pid, 0)`.
  - Added support for `notifications/cancelled` notification.
  - Added 3 new workflow prompts: `recover_corrupted_world`, `update_minecraft_version`, `setup_geyser_bedrock`.
  - Added new resource templates: `observer://instance/{id}/properties`, `observer://instance/{id}/players`, and static resource `observer://crash-reports/latest`.
- **MCP Fast-Path Pre-Validation (`src/mcp/server.js`):**
  - Added pre-validation in `callTool` to reject path traversal attempts before triggering `confirmOnGui`, preventing 60-second GUI confirmation timeouts for automated QA agents and MCP clients.
- **MCP Virtual Resource & Crash Report Aliases (`src/mcp/tools.js`, `src/mcp/doctor.js`):**
  - Updated `tReadFile` to transparently resolve virtual resources (`server/status`, `crash-reports/latest`).
  - Updated `doctor.resolveCrashReport` and `tReadFile` to support `latest`, `latest.txt`, and `newest` aliases, automatically loading the newest crash report file in `crash-reports/` without requiring filesystem symlinks.
- **Cross-Platform Path Traversal & Ubuntu Runner Hardening (`src/main/content-ops.js`, `src/main/content-handlers.js`, `src/mcp/tools.js`):**
  - Updated `tDeleteContent`, `needBackupFile`, `toggleContent`, `validateDatapack`, and `extractDatapack` to explicitly reject both `/` and `\`. On Linux/POSIX systems where backslash is not a directory separator, path traversal attempts like `..\server.properties` are now rejected with `Invalid file name.`, fixing the runner failure on Ubuntu.
- **Multi-Instance Resolver Resilience (`src/main/settings.js`):**
  - Extended `resolveInstanceId()` to match instances by display name (case-insensitive) or unambiguous ID prefix, enabling external AI clients and CLI commands to target instances using human-readable names.

### UI / UX & Notifications:
- **Multi-Instance Tunnel Isolation (`src/renderer/js/07-overview.js`, `src/renderer/js/08-shell.js`):**
  - Removed shared `localStorage` caching for `#tunnelManual`, keeping manual tunnel addresses strictly isolated per instance in settings. Added automatic re-sync of Pinggy and Playit status on instance switch.
- **Pinggy Error Feedback (`src/renderer/index.html`, `src/renderer/js/08-shell.js`):**
  - Added `#pinggyMsg` banner for clear error feedback when SSH tunnels fail or encounter startup timeouts.
- **Player Leave Webhook Event (`src/main/webhook.js`, `src/main/server-lifecycle.js`, `src/renderer/index.html`):**
  - Added `player_leave` event type to `EVENTS` with log pattern matching for disconnection notices.
  - Added webhook event chip to Settings > Webhooks in `index.html`.
- **Native Engine UI Polish:**
  - Added `#contentNativeNotice` notice banner in Content tab (`src/renderer/js/01-content.js`).
  - Added native diagnostic card in Overview tab (`src/renderer/js/07-overview.js`) displaying `perf.diagNativeTitle` and `perf.diagNativeBody`.
  - Added `updateQuickCommands()` in `src/renderer/js/08-shell.js` hiding Spigot/Spark commands on native servers.
  - Displayed `./horizon-server (Native Engine)` in Overview JVM command preview.
- **World Map Dimension Coordinates (`src/renderer/js/02-worldmap.js`):**
  - Added 1:8 coordinate conversion when toggling between Overworld and Nether coordinates, and centered view at (0, 0) for The End.
  - Fixed dimension chip selector in `02-worldmap.js` from `$` to `$$`, resolving `TypeError: $(...).forEach is not a function`.
- **Player Inspector Missing Stats & Mod Icons (`src/main/server-files.js`, `src/renderer/js/03-players.js`, `src/main/mods-index.js`):**
  - Added support for alternative player NBT field names (`simple.health`, `simple.food_level`, `simple.food_saturation_level`, `simple.player_game_type`, `simple.xp_level`, `simple.xp_total`) in `src/main/server-files.js`, eliminating `undefined` stats when inspecting Horizon or modded server players.
  - Hardened `fmtStat()`, `vital()`, and `meter()` against `null`, `undefined`, literal `"undefined"`, and `"null"`.
  - Added inverted name matching (`silver_ingot` <-> `ingot_silver`), subfolder scanning, and common tag fallback namespaces (`c:`, `forge:`, `common:`) in `src/main/mods-index.js` for reliable item texture resolution.
- **Backups & Wizard Validation:**
  - Toggled `#backupEmpty` container when no backup archives exist (`src/renderer/js/04-worlds.js`).
  - Added path character validation for server name in wizard (`src/renderer/js/12-wizard.js`).
  - Added TOML syntax validation in Configuration Editor (`src/renderer/js/01b-editor.js`).
  - Reduced Market input debounce to 250ms and handled HTTP 429 rate limit backoff (`src/renderer/js/11-market.js`).
- **Remote UI Compatibility (`src/remote-ui/app.js`):**
  - Updated status rows to display `Native Engine` cleanly for non-Java runtimes.

### Internationalization & Code Quality:
- Synchronized all 8 new keys (`wh.ev.leave`, `cnt.nativeNotice`, `perf.diagNativeTitle`, `perf.diagNativeBody`, `wiz.invalidName`, `mkt.rateLimit`, `mkt.rateLimitTitle`, `mkt.rateLimitHint`, `crash.cat.rust-panic`) across 7 locales (`en.js`, `vi.js`, `es.js`, `pt-BR.js`, `de.js`, `ru.js`, `zh-CN.js`).
- Verified 0 missing, 0 extra, 0 dead keys across 1386 entries per locale.
- Verified 0 duplicate CSS selectors and 0 duplicate JS blocks.
- 162 test suites passing (including tests/mcp-v7-fixes.test.js and tests/mcp-read-file.test.js).

## [7.0.0Z] — 2026-10-31

**The Multi-Engine Era & Horizon Dedicated Server Integration: First Local Hosting App with Native Rust Server Support (Horizon for MC 26.3), New Server Wizard Rework with Software Category Chips & Prominent Spotlights for Leaf and Horizon, Safe World Operations (Rename, Seed Edit, Purge Dimension with Backup, Clone), Custom Resource Pack ZIP Overrides, 3D Player Inspector Armor Decoupling, and Brand DMCA Icon Replacement.**

### Multi-Engine Core & Horizon Dedicated Server:
- **First Local Hosting Integration for Horizon (https://github.com/horizon-rust/horizon):**
  - Integrated ground-up clean-room Minecraft 26.3 server written in Rust, delivering ~600MB dynamic working set RAM and zero Java GC pauses.
- **Native Engine Polymorphism (`engineType: 'native' | 'java'`):**
  - Server lifecycle cleanly branches based on engine type. Native binaries (`horizon-server.exe` / `horizon-server`) bypass JVM memory allocation checks, GC arguments, heap arguments, and JRE requirements.
  - Fixed ZIP extraction security with fail-closed `safeTarget` directory containment against Zip Slip vulnerabilities.
  - Added automated `chmod 0o755` permissions for POSIX binaries on Linux and macOS.
  - Updated orphan process classification in `src/main/orphan.js` to track native PIDs alongside Java.
- **Zero-Dependency TOML Engine (`src/main/horizon-config.js`):**
  - Pure typed parser and serializer for Horizon's `server.toml`.
  - Implemented bidirectional bridge synchronizing `server.toml` and `server.properties`, persisting port, motd, max-players, and online-mode across editor saves and snapshot restorations.
- **Tailored Native UI & Telemetry Normalization:**
  - Overview and Launcher settings automatically hide irrelevant Java topics, memory sliders, and Mojang EULA checkboxes when a native Horizon instance is selected.
  - Configured `tpsUnsupported = isNative` in `server-lifecycle.js` and `server-poll.js` to eliminate noisy "Unknown command" errors from Spigot `tps` or Forge commands on native engines.

### New Server Wizard GUI/UX Rework:
- **Prominent Spotlights for Leaf & Horizon:**
  - Moved Horizon and Leaf into the top "Start here" section in Step 2.
  - Horizon features a cyan-emerald neon glow border with the "Rust Native • Breakthrough Tech" badge.
  - Leaf features an emerald neon glow border with the "Paper Fork • Max Perf" badge.
- **Category Filter Chips:**
  - Added 5 filter chips (`All`, `Featured`, `Plugins`, `Modded`, `Native & Proxy`) with instant card filtering and automated empty group header hiding.
- **Smart Subfolder Creation (Step 1):**
  - Added `#nswSubfolderInput` resolving subfolder directories in real-time with full dark surface tokens adhering strictly to `DESIGN.md`.
- **Direct Rail Navigation:**
  - Enabled one-click jump-back to completed steps (`.nsw2-step.done`) on the rail.
- **Direct System RAM UI (Step 4 & 5):**
  - Dynamically replaces the JVM RAM slider with a Direct System Memory status card (~600MB dynamic working set, No JVM Required).

### 3D Player Inspector Fixes:
- **Slot-Independent Armor Textures:**
  - Decoupled armor textures per slot (`texHelmet`, `texChest`, `texBoots`, `texLegs`) with an in-memory `armorTexCache`, eliminating texture bleed between mismatched materials (e.g. Diamond helmet + Netherite chestplate).
  - All WebGL textures are registered and cleaned up on canvas teardown.
- **Equipment Label Wrapping:**
  - Updated `.pd-equip-name` with 2-line word wrapping and centered alignment, preventing label truncation.

### Brand Identity & DMCA Protection:
- **Vector Geometric Mark:**
  - Replaced legacy Mojang observer block graphic across `build/icon.png`, `build/icon.ico` (16–256px mipmaps), and `src/renderer/assets/icons/observer.png` with a proprietary geometric cube mark.

### Safe World Operations & Custom Resource Packs:
- **Safe World Operations (`src/main/world-ops.js`):**
  - Atomic world renaming with collision guards and `level.dat` LevelName sync.
  - Live seed editor writing 64-bit BigInt seeds safely to `level.dat`.
  - Single-dimension deletion with automated pre-operation ZIP backup.
  - Inter-instance world cloning.
- **Waypoint Synchronization (`src/main/waypoint-sync.js`):**
  - Bidirectional import/export supporting Xaero's Minimap text format and JourneyMap JSON format with coordinate deduplication.
- **Custom Resource Pack Overrides (`src/main/resource-pack.js`):**
  - Dynamic on-demand texture streaming from user-selected `.zip` Resource Packs via `tex://` with zero disk extraction.

### Architecture & Quality:
- **160/160 automated test suites passing (0 failures).**
- **Full 7-language i18n parity (1377 keys) with 0 missing, 0 extra, 0 dead keys.**
- **Zero duplicated blocks across all source files.**

## [6.1.8] — 2026-10-30

**Chrome DevTools Performance & Memory Leak Optimization in Renderer: Elimination of Layout Thrashing (Forced Reflow) on Metrics Ticks, Background IPC Idle Sleep, Event Delegation for Content Lists, and Batched Console Truncation via DOM Range.**

### Performance & Memory Leak Optimizations:
- **Cached CSS Theme Variables (src/renderer/js/00-core.js):**
  - Replaced repetitive per-tick getComputedStyle(document.documentElement) queries inside metricChart() with cached getChartThemeColors(). Eliminates heavy style recalculation and forced synchronous layouts on every TPS/MSPT metric poll.
- **Overview Sparkline Tab Guard (src/renderer/js/08-shell.js):**
  - Added visibility check to drawOvSpark() ensuring canvas rendering and layout measurements (getBoundingClientRect()) only execute when the #overview tab is active.
- **Sleep Mode for Background Tunnel Polling (src/renderer/js/08-shell.js):**
  - Guarded the 15-second refreshTunnelUI timer to skip unnecessary IPC tunnelGet() invocations unless the tunnel details box is open or the Overview tab is visible.
- **Event Delegation on Content Lists (src/renderer/js/01-content.js):**
  - Replaced hundreds of per-row closure event listeners (input.onchange, button onclick) with single delegated event listeners on #pluginsList, #modsList, and #datapacksList. Drastically reduces heap memory footprint and eliminates GC churn during content list updates.
- **Batched Console Log Pruning (src/renderer/js/08-shell.js):**
  - Optimized the 2000-line console buffer capping: replaced iterative while (o.children.length > 2000) o.removeChild(o.firstChild) with a single document.createRange().deleteContents() call, preventing DOM thrashing during rapid log streaming.

## [6.1.7] — 2026-10-29

**Full Settings & Content GUI/UX modernization, SSRF vulnerability mitigation & IPv6 defense-in-depth, Spigot/Bukkit loader auto-detection, Smart JVM optimization engine for Java 21/25, Java version mismatch doctor, animation flicker elimination, and hardened Windows archive security.**

### Security: SSRF Hardening for Webhooks & Downloads (`src/main/validate.js`)
- Hardened `isSafeDownloadUrl` against SSRF bypasses via IPv6 literals:
  - Blocks unspecified IPv6 (`[::]`) and expanded loopback variants (`[0:0:0:0:0:0:0:1]`).
  - Blocks IPv4-mapped IPv6 literals (`[::ffff:127.0.0.1]`, `[::ffff:192.168.1.1]`) and NAT64 (`64:ff9b::`).
  - Blocks IPv6 Link-Local (`fe80::/10`), Unique Local Addresses (`fc00::/7` - `fc` & `fd`), and Multicast (`ff00::/8`).
  - Blocks IPv4 Multicast (`224.0.0.0/4`) and Reserved (`240.0.0.0/4`).
- Directly protects Discord/generic webhooks (`webhook.js`), modpack downloads (`modpacks.js`, `modpack-build.js`), Marketplace assets (`marketplace.js`), tunnels (`tunnel.js`), and MCP tools (`mcp/tools.js`).
- Added 26 dedicated SSRF and public URL test cases in `tests/validate.test.js`.

### Fixed: Server Loader Detection for Spigot & Bukkit (`src/main/server-compat.js`, `src/main/server-files.js`)
- Added `spigot`, `bukkit`, and `craftbukkit` to filename regex parsing in `detectServerTarget` and `detectSoftware`.
- Ensures newly added server jars (e.g. `spigot-1.20.4.jar`, `craftbukkit-1.16.5.jar`) are immediately identified as loader `paper` (the Bukkit/Spigot plugin family) before first launch, instead of erroneously defaulting to `vanilla`.
- Added unit tests in `tests/server-compat.test.js`.

### Fixed: Datapack Extraction Validation (`src/main/content-ops.js`)
- Added early validation in `extractDatapack` to reject filenames that reduce to empty string (such as `.zip`), preventing path calculation from pointing directly to `world/datapacks/`.
- Added regression test in `tests/content-datapack.test.js`.

### Reworked: Content Tab GUI/UX (`src/renderer/js/01-content.js`, `src/renderer/css/05-market.css`)
- Redesigned the Content Library layout: eliminated excessive card nesting and padding clutter.
- Streamlined header with integrated search bar, item count badges (`Plugins (x)`, `Mods (y)`, `Datapacks (z)`), and action buttons.
- Modernized item rows with accurate mod loader badges (`Forge`, `Fabric`, `NeoForge`), compact metadata chips, and action buttons (`Disable/Enable`, `Delete`, `Edit config`).
- Fixed version badge text truncation issues with responsive sizing and proper text ellipsis.

### Reworked: Settings GUI/UX (Anti-Card-Slop) (`src/renderer/index.html`, `src/renderer/css/06-modals.css`)
- Rebuilt all 6 Settings panels (Setup, Personal, Automation, Integrations, AI, Advanced) replacing fragmented, scattered cards with cohesive `.set-group-card` surfaces.
- Introduced structured 2-column setting rows (`.set-item-row`) with distinct label/description columns and aligned control columns.
- Separated sub-features with subtle hairline dividers (`.set-item-divider`), delivering a clean, professional, and readable layout.
- Fully preserved all 593 i18n keys with 0 dead keys across 7 supported languages.

### Fixed: Animation Flickering & Repeated Render Glitches (`src/renderer/css/08-motion.css`, `src/renderer/js/01-content.js`)
- Scoped row and panel entrance animations (`rowIn`, `panelIn`) strictly to initial tab transitions (`.tab-enter-fwd`, `.tab-enter-back`).
- Added signature verification (`node._renderedHtml === html`) during background polling to eliminate DOM destruction and repeated fade-in animation flashing.

### Added: Smart JVM Tuning Engine (`src/renderer/js/00-core.js`, `src/renderer/js/08-shell.js`)
- Added `shenandoahFlags` preset for ultra-low pause garbage collection on modded servers.
- Updated `zgcFlags` to detect Java 25+ / 23+ and omit `-XX:+ZGenerational`, avoiding obsolete option warnings or errors on modern runtimes.
- Added pure helper `recommendJvmPreset` and interactive "Auto pick" chip in Settings to recommend optimal JVM flags based on installed Java runtime, allocated RAM, and modded loader status.

### Added: Intelligent Java Version Mismatch Doctor (`src/mcp/doctor.js`, `src/renderer/js/08-shell.js`)
- Enhanced `classifyCrash` to parse bytecode class file versions (`69.0` -> Java 25 / Minecraft 26.x, `65.0` -> Java 21, `61.0` -> Java 17, `52.0` -> Java 8).
- Added contextual hints and direct "Open Settings > Java" action button in the console crash panel for immediate resolution.

### Fixed: Windows Archive Security & Process Launching
- Hardened `extractArchive` in `src/main/platform/win32.js` to fail-closed on corrupt or unreadable archives, eliminating parity gaps with Linux Zip-Slip validation.
- Wrapped `info.launchScript` in `src/main/server-lifecycle.js` with quotes when running under Windows `cmd.exe /d /c` to support paths with whitespace.
- Polished single file download progress feedback in `src/renderer/js/05-marketplace.js` when Content-Length is chunked or undefined.

## [6.1.6] — 2026-10-26

**Deep MCP modpack conflict & mod compatibility engine upgrade, cross-patch compatibility bridges (1.16.4/1.16.5, 1.20/1.20.1), authoritative descriptor parsing (mods.toml, fabric.mod.json, mcmod.info), and duplicate modId detection.**

### Added: Minecraft Version Compatibility Engine (`src/main/mc-compat.js`)

- Implemented cross-patch binary and network compatibility bridges (`MC_COMPAT_GROUPS`):
  - `1.16.4` <-> `1.16.5` (zero protocol/bytecode changes; Forge loads 1.16.4 mods on 1.16.5 seamlessly).
  - `1.20` <-> `1.20.1` (sub-patch compatibility).
  - `1.19.1` <-> `1.19.2`, `1.18` <-> `1.18.1`, `1.15.1` <-> `1.15.2`, and `1.21` <-> `1.21.1`.
  - `1.21.2` <-> `1.21.3` (identical network/bytecode protocol patches).
  - `26.1` <-> `26.1.1` (2026 calendar versioning hotfix MC-307140 with identical data pack format 101.1).
- Added zero-normalization: equates `1.21` with `1.21.0` and `26.1` with `26.1.0`.
- Built universal range parsing and evaluation (`testMcVersionAgainstRange`):
  - Forge/Maven intervals: `[min, max]`, `[min, max)`, `[min,)`, `(,max]`, `[exact]`, and bare versions.
  - Fabric/NPM semver: `>=min <=max`, `~version`, `^version`, and `*`.
  - Calendar semver caret (`^26.1`) bounds `< 26.2` to respect 2026 game drop breaking boundaries.
  - Multi-version lists and arrays.
- Structured compatibility diagnostics (`checkMcCompat`):
  - Returns `{ compatible: boolean, status: 'exact'|'range'|'cross-patch'|'incompatible'|'unknown', declaredRange, serverMc, note }`.
  - Explicit human- and AI-readable notes explaining why a mod is compatible (e.g. `Mod declares range [1.16.4, 1.16.5]; server 1.16.5 satisfies declared range` or `1.16.4 is binary/network compatible with server 1.16.5`).

### Upgraded: Mod Metadata Extraction (`src/main/mod-metadata.js`, `src/main/server-compat.js`)

- Extracted authoritative Minecraft dependency ranges from descriptors:
  - Forge/NeoForge `mods.toml`: parsed from `[[dependencies.<modId>]]` where `modId = "minecraft"`.
  - Fabric `fabric.mod.json`: parsed from `depends.minecraft`.
  - Legacy Forge 1.7.10–1.12.2: added `parseMcModInfo()` to read `mcmod.info` JSON (`modid`, `name`, `version`, `mcversion`, `requiredMods`).
  - Added `mcSource` indicator (`'metadata'` vs `'filename'`) to distinguish authoritative jar descriptors from filename guesses.
- Fixed unexpanded Gradle template tokens: `parseTomlModInfo()` now ignores `${file.jarVersion}` or `${version}`, allowing versions to resolve cleanly from `META-INF/MANIFEST.MF` or filenames.
- Refined `mcFromName()` in `server-compat.js` to prioritize explicit `mc`-prefixed versions (e.g. `mod-mc1.16.4-1.0.jar` over build numbers like `1.0`), preventing mod versions from being misclassified as Minecraft 1.0.

### Upgraded: MCP Tools for Modpack & Mod Inspection (`src/mcp/tools.js`, `src/mcp/modpack-plan.js`, `src/main/content-conflicts.js`)

- **`list_content`:**
  - Enriched mod items with `modId`, `mcVersionRange`, `mcSource`, `mcCompatible`, `mcStatus`, and `mcNote`.
  - Exposes authoritative metadata directly to AI clients, eliminating hallucinations caused by mismatched filename tags.
- **`check_mod_compat`:**
  - Added Minecraft version compatibility verification against server target.
  - Added duplicate `modId` detection (crashes Forge on startup) reported in `duplicates` and `issues`.
  - Returns `mcSummary` (`scanned`, `compatible`, `crossPatch`, `incompatible`, `unknown`) and detailed per-mod `mods` breakdown.
  - Clear top-level guidance note reassuring users and AI when cross-patch mods are safely active.
- **`plan_modpack` & `versionMatchesServer`:**
  - Upgraded from strict `includes()` to `areMcVersionsCompatible()`, allowing cross-patch compatible builds (e.g. 1.16.4 on 1.16.5) to be planned and installed without false rejection.
- **`scanContentConflicts`:**
  - Evaluates Minecraft version compatibility using authoritative metadata (`mcSource === 'metadata'`), preventing false conflict reports on benign filename differences.
- **`prompts.js`:**
  - Updated `audit_mods` prompt instructions to explicitly guide AI assistants to inspect `mcRange`, `mcStatus`, and `mcNote` instead of relying on filenames.

### Hardened: MCP Tool Reliability & AI Token Context Optimization (`src/mcp/tools.js`, `src/main/marketplace.js`)

- **Marketplace Version Token Optimization (`list_market_versions`):**
  - Added pagination (`limit`, default 25, max 100), optional `version` (MC target filter), and `loader` filtering.
  - Slashes Modrinth response payloads from 140,000+ tokens to ~1,000 tokens (99.3% reduction in context window footprint).
- **Streamlined Metrics History Sampling (`get_metrics_history`):**
  - Reduced default `max_samples` from 500 to 60 (~88% token reduction) while maintaining accurate analytical trends.
- **Windows File Lock Recovery (`delete_content`):**
  - Added try-catch guards for `EBUSY` and `EPERM` when attempting to delete running server jars, advising the client to stop the server before deletion.
- **Schedule Day Handling Synchronization (`set_schedule`, `get_schedule`):**
  - Full bidirectional support for numeric days (`0..6`) and named strings (`'mon'..'sun'`).
- **Multi-Instance Isolation:**
  - Applied per-instance settings (`loadSettingsFor(ctx.inst())`) across `start_server`, `diagnose_server`, `prepare_and_start`, and `safe_restart`.
- **Schema Alignment:**
  - Realignment of all 18 MCP `OUTPUT_SCHEMAS` with runtime JSON schemas.

## [6.1.5] — 2026-10-25

**Cross-version Player Inspector overhaul (1.8–1.21+), EULA-compliant 4-tier hybrid texture engine, inventory & equipment layout fix, marketplace active server locking, and world map optimizations.**

### Added: EULA-Compliant 4-Tier Hybrid Texture Engine (`src/main/textures.js`)

- Implemented a 4-tier texture resolution pipeline:
  - **Tier 1:** Local texture disk cache in `%APPDATA%/ObserverLauncher/textures/<version>/`.
  - **Tier 2:** Mod jar extraction via zero-dependency `jar-reader.js` and `mods-index.js`, reading PNG assets directly from the server's `mods/*.jar` archives.
  - **Tier 3:** Local client Minecraft installation scan (`%APPDATA%/.minecraft/versions/<v>/<v>.jar`, Prism Launcher, Modrinth App, and CurseForge) with offline zip extraction.
  - **Tier 4:** High-speed Cloudflare CDN (`cdn.jsdelivr.net/gh/PrismarineJS/minecraft-assets@master/data`) with fallback to raw GitHub.
- Candidate URL mappings (`itemCandidateUrls`) for vanilla blocks without dedicated 2D item textures (pumpkins, buttons, crafting tables, furnaces, stairs, slabs, beds, banners, doors, concrete, terracotta, wool, etc.).
- Dual network fetch using Chromium's `net.fetch` with automatic fallback to Node.js `https.get`.
- Live in-memory cache busting: appends `?e=${iconEpoch}` to `tex://` protocol URLs on `icons:update` events to bypass Chromium's 1x1 placeholder image cache without requiring an application restart.

### Added: Cross-Version Player Inspector Compatibility (`src/main/server-files.js`, `src/renderer/js/03-players.js`)

- Legacy Minecraft (1.12.2 and older) support:
  - Added `LEGACY_ITEM_IDS` and `LEGACY_ENCHANT_IDS` (0..71) translating numeric IDs to namespaced string identifiers.
  - Parses legacy NBT `tag.ench` numeric structures into standard enchantment objects.
  - Resolves numeric dimensions (`0` = overworld, `-1` = the_nether, `1` = the_end) and offhand slot codes (`-106`, `150`, `40`).
- Modern Minecraft (1.20.5 to 1.21+) support:
  - Parses Component-based items (`components['minecraft:enchantments']` with flat maps and nested `levels`, `components['minecraft:damage']`, and top-level `equipment` compounds).
- Equipment enrichment:
  - Durability meters (`.inv-dur`) calculated from damage and item max-durability tables.
  - Enchantment pill badges with Roman numeral levels (`Unbreaking II`).
  - Subtle purple glint pulse animation (`.enchanted`) on enchanted gear.
  - Rich hover tooltips (`data-tip-html`) and interactive item detail card (`#invItemDetail`).

### Fixed: Equipment and Inventory Grid Layout Distortion (`src/renderer/css/04-players.css`, `src/renderer/css/07-polish.css`)

- **Empty inventory slot ballooning:** Neutralized a CSS collision where `.inv-cell.empty` inherited 32px vertical padding from global `.empty` in `02-shell.css`, restoring clean square cells in the 9-column grid.
- **Equipment slot elongation & text overlap:**
  - Removed `height: 100%` from `.inv-cell`, preventing flex children from stretching vertically into tall rectangles.
  - Set fixed 48x48px square tiles for `.pd-equip .inv-cell` with centered pixel-art icons and baseline durability bars.
  - Expanded `.pd-equipment` max-width to 540px (~100px per column) and added `flex-shrink: 0` with proper line-heights, eliminating horizontal text clipping and badge overlapping.
  - Capped displayed enchantment pills per equipment slot to 2 with a `+N more` badge to preserve row height balance.

### Added: Marketplace Active Server Locking & Categories (`src/renderer/js/05-marketplace.js`, `src/renderer/js/11-market.js`, `src/main/marketplace.js`)

- Automatically detects active server version and mod loader, locking search results to compatible content.
- Added strict filter toggle and compatibility warning chips for mismatched loaders.
- Added content category filters (Performance, QoL, Admin, Security, Economy, Worldgen, Library).

### Optimized: World Map Chunk Caching (`src/main/worldmap.js`, `tests/explored-chunks.test.js`)

- Implemented an explored chunk set cache with `mtime`-based invalidation to prevent redundant disk traversals on map pans.
- Multi-version heightmap and biome resolution across 1.12, 1.16, and 1.18+ negative Y coordinate sections.

### Added: Internationalization

- Updated translation strings across all 7 supported locales (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`) with 100% key parity verified by `tests/i18n.test.js`.

## [6.1.0] — 2026-10-23

**Pre-start conflict detector for mods and plugins, bulk content updates with rollback, stability crash guard, and internal version inspection for loose jars.**

### Added: Conflict detector for Content tab (Track C3)

- `src/main/content-conflicts.js` scans the server `mods/` and `plugins/` folders before boot using existing metadata parsers (`mod-metadata.js`, `modpack-resolve.js`).
- Flags duplicate mod IDs across multiple files, loader mismatches (such as Fabric mods placed in a NeoForge server), missing mandatory dependencies, incompatible mod declarations, and client-only mods.
- Exposes `content:conflicts` IPC and `window.observer.contentConflicts()`.
- Renders `#contentConflictsBanner` at the top of the Content tab with an expandable issue list, badge colours (error, warning), and per-row issue badges in the file list.

### Added: Internal version inspection for loose jars (Track C1)

- `src/main/content-updates.js` inspects jar metadata (`inspectJarVersion()`) for files placed manually into `mods/` or `plugins/` that lack install manifest records.
- Displays internal version numbers in the Content table rather than leaving the column blank.
- Preserves the `checked = present.length` contract in `checkUpdates()`.

### Added: Bulk content update with rollback and stability guard (Track C2)

- `applyUpdates()` in `src/main/content-updates.js` persists update transactions into `observerlauncher-update-sessions.json`. Each session stores replaced file paths, backup relative locations in `observerlauncher-content-backups/`, and previous manifest records.
- Added `rollbackLastUpdate()`, `getLastUpdateSession()`, and `confirmUpdateSession()`.
- Exposed `content:rollback` and `content:lastUpdate` IPC handlers and corresponding preload bindings.
- New MCP write tool `rollback_content_update` added to `src/mcp/tools.js` and synchronized with `src/mcp/bridge.js` `STATIC_TOOLS`.
- Added `#contentUpdateAll` ("Update all") button and `#contentRollbackUpdate` ("Roll back update") button in the Content tab toolbar menu.
- Completion toast provides an immediate "Undo" button to roll back the applied updates.
- Integrated with `src/main/server-lifecycle.js`: if a server crashes shortly after an update before reaching the 2-minute stability threshold, the stability guard automatically restores previous files and logs the recovery action to the console.

### Added: Localization for conflict detector and rollback

- Added 15 translation keys across all 7 supported locales (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`). Total key count reaches 1,258.

## [6.0.2] — 2026-10-22

**Hangar version selection works as chosen, Velocity plugins can be installed, console player links look up names case-insensitively, and the 3D player inspector frees WebGL resources on close.**

### Fixed: Hangar marketplace install ignored the chosen version

- **Root cause:** In `src/main/marketplace.js`, `resolveMarketDownload()` for Hangar always picked `(versions.result || []).find(...)` (the latest build), completely ignoring `item.versionId` passed from the modal picker. Furthermore, when `item.versionId` was not provided, it did not filter by the server Minecraft release (`item.version`).
- **Fix:** `resolveMarketDownload()` checks `item.versionId` (matching by version name or numeric ID). If omitted, it filters by `platformDependencies.PAPER` or `platformDependencies.VELOCITY`. The returned `versionId` now carries the version string name matching `market:detail` so manifest entries and update checks remain consistent.

### Fixed: Console player link click failed on case-mismatch or whitelist players

- **Root cause:** In `src/renderer/js/08-shell.js`, console player link clicks checked only `knownPlayers` using strict `===` equality. A player whose name casing differed in chat or whose record existed in `whitelist.json`, `ops.json` or `banned-players.json` resolved to a null UUID and failed to open the inspector.
- **Fix:** Name matching is now case-insensitive (`toLowerCase()`) and checks `knownPlayers`, `whitelist`, `ops`, and `banned`. Additionally, `player:read` IPC forwards the player name so offline servers can resolve the player data file by offline UUID when a direct UUID is absent.

### Fixed: 3D player inspector accumulated event listeners and leaked WebGL buffers

- **Root cause:** Each time `createPlayerRenderer()` ran in `src/renderer/js/03b-player-3d.js`, it attached four pointer listeners to `#pd3dCanvas` without removing listeners from previous runs. Old closures continued firing on drag, and WebGL buffers, textures, and programs were never freed.
- **Fix:** `createPlayerRenderer()` attaches a `destroy()` method to `canvas._playerRenderer`. It removes all pointer listeners and deletes WebGL buffers, textures, and programs. The method is called on modal close and before creating a replacement renderer on the same canvas.

### Fixed: Game rules and datapack order accumulated unbounded level.dat backups

- **Root cause:** Each save in `src/main/gamerules.js` and `src/main/datapack-order.js` created `level.dat.bak-<timestamp>` in the world folder without quota enforcement.
- **Fix:** `backupLevelDat()` prunes old backups in the directory, keeping at most the 5 most recent backup files.

### Added: Velocity proxy plugin support on Marketplace

- Modrinth `wantedLoaders` now includes `velocity`, `waterfall`, and `bungeecord` when the active server is a Velocity proxy.
- Hangar version resolution and detail view now parse `downloads.VELOCITY` and `downloads.WATERFALL` alongside `downloads.PAPER`.
- The Marketplace compatibility badge marks proxy servers as compatible with plugin content.

### Added: Quick MOTD colour and formatting palette

- The Server Properties MOTD field includes a row of 16 Minecraft colour chips (§0 to §f) and 4 formatting chips (bold, italic, underline, reset). Clicking a chip inserts the code at the cursor position and updates the live MOTD preview immediately.

### Changed: Development dependencies upgraded

- `@playwright/test` upgraded to 1.64.1.
- `electron` upgraded to 44.9.3.

## [6.0.1] — 2026-10-20

**The MOTD preview shows real colours, Spigot plugins name their author, and a CurseForge pack
install no longer leaves half a pack behind.** No settings migration, no new dependency.

### Fixed — the server message preview showed the escape text, not the colours

- **Root cause.** `server.properties` is read by Java's `java.util.Properties`, which decodes a
  backslash escape before the game sees the value. The common one is `\uXXXX`, used for the
  section sign that carries the MOTD's colour codes: the file holds the six ASCII characters
  `\u00a7` and the server shows a coloured `§`. The launcher read the file line by line, so the
  properties grid showed `\u00a71Just click...` and the MOTD preview rendered that literal text
  instead of the colours. The file was never wrong; the app was showing the wrong thing.
- **`decodePropertiesValue()`** and **`encodePropertiesValue()`** in `src/main/server-files.js` are
  the exact inverse of each other and follow Java's rules: `\uXXXX`, `\n`, `\r`, `\t`, `\f`, `\\`,
  and an unknown escape drops the backslash the way Java does. Both are pure, so they are unit
  tested directly.
- The properties parser decodes on read, so the grid and the preview show what the player will
  see. The writer encodes on the way out, so a MOTD edited with a real `§` is written as
  `\u00a7` and the server still reads it. `server.properties` is ISO-8859-1 as far as the game is
  concerned, so a raw UTF-8 byte would be read as two garbage characters.
- A line the user never touched keeps its original bytes, so the file does not churn on save.
- `tests/properties-escape.test.js` 32 checks: every escape, the byte round trip for the common
  case, the meaning round trip for the awkward ones, and the file writer.

### Fixed — a Spigot plugin showed "Unknown author" in the install window

- **Root cause.** A Spigot search result carries only the author's numeric id, so the card in the
  list had no name either. The list filled the name in later, in the background, and the card
  showed it. But that enrichment patched the DOM only, so the model kept the empty author, and
  the install window was opened from the raw row. The window's meta line was written once, from
  the row, before the detail had loaded, so it said "Unknown author" for every Spigot project
  even though the name was already on screen two inches away.
- The enrichment now writes the name and the icon back into the model as well as the DOM, and the
  install window refreshes its meta line with the author from the detail response, which the
  backend resolves through Spiget's author endpoint.

### Fixed — a CurseForge modpack install could leave half the pack behind

- The `.mrpack` import had been transactional since 6.0.0. The CurseForge path had not: its
  download loop had no transaction and no error handling, so a download that failed on file 20 of
  25 left the first 19 jars in `mods/` with no way back, and the overrides copy could
  half-overwrite a server folder.
- Both paths now share `installFilesTransactional()`, which journals every destination before it
  is written, and `copyOverridesWithConfirm(ctx, dir, tx)` journals every file the overrides copy
  would write. A failure rolls the whole import back: new files are removed, overwritten ones are
  restored, and the result reports how many paths were undone.
- The manifest is written after the transaction commits rather than inside the download loop, so a
  rollback cannot leave entries pointing at files that were deleted.
- **This also fixed a bug the old code hid.** `recordManifestEntry` was never imported in
  `modpacks.js`, so the call inside a `try {} catch {}` threw a `ReferenceError` that the catch
  swallowed. Every CurseForge import had been leaving the server folder with no manifest entry,
  which is why those files reported no update information.
- `tests/modpack-import-transaction.test.js` 18 checks: the rollback, the restore of an
  overwritten file, and the manifest entries, with the network, the CurseForge API and the
  Electron dialog all mocked.

### Fixed — a Spigot build could not be installed at all

- **Root cause.** Spiget serves exactly one download endpoint, `/v2/resources/{id}/download`, and
  it always returns the resource's latest build. The launcher built the version-specific URL
  instead, and that endpoint answers `403` for every version of every resource. Verified against
  the live API for resource 94387:
  ```
  /v2/resources/94387/download                  -> 200, 201871 bytes, a real jar
  /v2/resources/94387/versions/409737/download  -> 403
  /v2/resources/94387/versions/<uuid>/download  -> 404
  ```
  Picking a build in the version picker therefore could never install anything.
- The install now uses the endpoint that works. The version picker stays as a read-only hint for
  Spigot, and the window says so instead of promising a build the download cannot deliver
  (`mkt.latestOnly`, 7 locales).
- `tests/marketplace-spigot.test.js` 16 checks.

### Fixed — a failed download could be reported as a successful install

- A jar is a ZIP, so it starts with the `PK\x03\x04` signature. Nothing checked for it, so a
  registry that answered `200` with an HTML error page or a captcha wall was saved as
  `<name>.jar` and reported as a successful install. The server then could not load it.
- `isZipFile()` reads the first four bytes and nothing else, and the check runs before the
  manifest entry, so a file that is not a jar is deleted and reported as the failure it is.

### Added — the SSH path setting and an honest Spark button

- The Pinggy tunnel could report "set pinggyPath in Settings" while Settings had no such field.
  There is now an input next to the Playit path, with a Browse button, and the IPC
  `dialog:ssh-file`.
- The Overview button labelled "Get Spark" only jumped to the Marketplace tab. It now reads
  "Install Spark", which is what it does. The real Spark integration is still deferred.

## [6.0.0] — 2026-10-19

**Bedrock crossplay that works end to end, a month of metrics history, a player inspector with a real
3D model, and a hardening pass.** No settings migration.

> Written before the release ships. This section lists what has landed so far. The date and the
> user-facing note are finalized when 6.0.0 is tagged.

### Added — Multi-server controls (Track E)

**E2. Start all and stop all.**
- **`src/main/bulk-instances.js`** holds the decision as two pure functions. `planStartAll(instances, statusOf)` returns the ids to start and the ids to skip with a reason (running, starting, stopping, missing, no-path). `planStopAll` does the same for stopping (skips stopped and stopping; a starting instance is still stoppable). A shared `eachInstance` walk drops null or id-less entries so a half-built list never crashes the loop.
- **Sequential, not parallel.** `instances:start-all` and `instances:stop-all` run one server at a time inside `ctx.runInInstance(id, ...)` so each call writes only that instance's runtime state and N servers booting at once cannot spike the CPU or race for a port.
- **Renderer:** a two-button `Start all` / `Stop all` bar under the instance rows, shown only when there are two or more instances. A single-instance rail stays unchanged. `withBusy` blocks a double-click while a long start-all is in flight; the toast summarises started/stopped, failures, and skipped.
- 8 new `inst.*` i18n keys in 7 locales (1178 total). `tests/start-all.test.js` 16 checks. Arch channel count 94.

### Added — Bedrock crossplay (Track A)

**A1. One-click Geyser config repair.**
- **`planGeyserFix(inspection)`** builds the edits for the three safe keys: `bedrock.clone-remote-port` to `false`, `remote.auth-type` to `floodgate` (only when Floodgate is installed), and `advanced.bedrock.use-haproxy-protocol` to `true`. `bedrock.port` is not repaired automatically because changing it also changes the port the Bedrock tunnel must match; it stays an instruction.
- **`applyGeyserFix()` edits the YAML at the LINE level.** The existing `parseSimpleYaml()` drops comments and list items, so re-serializing the parsed object would destroy the file; instead it maps each key path to its line number and replaces only the value text, keeping the indent, the key and any trailing comment byte-exact.
- The original file is copied to `config.yml.bak-<timestamp>` before the write, the write goes through `writeFileAtomic`, and the IPC handler re-inspects the config instead of trusting a renderer-supplied plan.
- New IPC `geyser:apply-fix`, new MCP write tool `apply_geyser_fix` (registry plus bridge STATIC_TOOLS), and an "Apply fix" button in the Bedrock crossplay panel that appears only when a safe fix exists and confirms before writing.
- `tests/geyser.test.js` 45 checks, including comment preservation, inline comments, CRLF, and the no-op re-apply.

**A2. Pinggy for the Bedrock UDP tunnel.**
- Why: Playit's free plan cannot expose TCP and UDP at once, so the Bedrock tunnel needs a second provider. Pinggy carries UDP.
- **`src/main/pinggy.js`** is the pure adapter: `findSshBinary()` (settings `pinggyPath`, then the Windows OpenSSH path, then PATH), `buildPinggyArgs()` (ssh to `free.pinggy.io` on port 443 with host-key accept-new, keepalives, `ExitOnForwardFailure` and `-R0:localhost:<port>`), `parsePinggyAddress()` (`tcp|udp://host:port`), `isPinggyBanner()` and `spawnPinggy()` with a 25 s address timeout.
- **Windows OpenSSH reads the password from a console handle, not stdin.** Piping the password does nothing when Electron spawns ssh without a console, and `BatchMode=yes` disables password auth entirely (it caused `Permission denied`). The adapter writes an `SSH_ASKPASS` helper script and sets `SSH_ASKPASS_REQUIRE=force`. Verified end to end: an address in about 2 seconds.
- **`src/main/pinggy-tunnel.js`** is the per-instance orchestration. Unlike the global Playit daemon, a Pinggy tunnel is an ssh child that forwards one local port, so each instance owns its own process. A 55-minute timer restarts the tunnel before the 60-minute cutoff, and a 40-second start watchdog turns a stuck start into a clear error.
- Timer and child-exit callbacks re-enter `ctx.runInInstance(ownId)`, so they never read or write another instance's state. `before-quit` calls `stopAllPinggy()` so a background instance's ssh child cannot outlive the app.
- Pinggy runs alongside Playit (Playit stays on the Java TCP address, Pinggy carries Bedrock UDP). There is no automatic fallback: the button is explicit. The Pinggy address is not written into the Playit `tunnelAddress` field, which keeps the Java address and would reject a scheme'd value.
- IPC `pinggy:start` / `pinggy:stop` / `pinggy:get` plus a gated `pinggy:status` push. Five per-instance ctx fields added in all three places (freshInstState, INST_FIELDS, the arch MIGRATED list).
- 38 `pinggy.test.js` checks and 10 `pinggy-tunnel.test.js` checks.

**A3. Wizard crossplay note.** The Review step shows a short note for the software Geyser supports (hidden for Velocity). The wizard does not accept a modpack, so a per-pack detection was dropped instead of faking one.

SP1 spike notes live in `docs/v6.0.0-sp1.md`: the free tier is anonymous, the address format is `tcp|udp://<id>.run.pinggy-free.link:<port>`, and the free tunnel expires after 60 minutes.

### Added — metrics beyond 24h (D1)
- **`metrics-store.js` keeps three tiers:** the raw 10 s samples for 24 h (unchanged), 1-minute averaged rollups kept 7 days (`<id>.1m.jsonl`) and 1-hour averaged rollups kept 30 days (`<id>.1h.jsonl`).
- A rollup bucket is closed when the minute or hour changes and on `flushAll()`, so the 30-day file is roughly 720 lines. `loadSamples()` picks the tier that fits the window.
- New IPC `metrics:long` loads the 7d/30d window for the active instance. The renderer caches it per range and drops the cache when the instance switches.
- Performance range chips `7d` and `30d`; the chart downsamples as before.
- `tests/metrics-store.test.js` 25 checks (rollup averaging, tiered load, delete of all three files).

### Added — integrations (F3, F4)

**F3. Generic webhook.** Already delivered inside F1: `webhook.buildPayload` branches on `webhookFormat`, so `'generic'` posts a flat `{ event, instance, message, player, timestamp }` body. The `#webhookFormatSelect` dropdown, `getSettings`, and `refreshUI` were already wired. No code change in this pass; the item is marked DONE after verifying the existing path.

**F4. Prometheus endpoint.**
- **`src/main/prometheus.js`** exposes a loopback-only `/metrics` endpoint in the Prometheus text format. The body is built by pure `renderMetrics(rows, version)` from the SAME snapshot the cross-instance dashboard uses (`instances-snapshot.buildSnapshots`), so the two views cannot drift.
- Metric families: `observerlauncher_info`, `observerlauncher_server_status` (0 stopped, 1 starting, 2 running, 3 stopping), `_tps`, `_mspt`, `_cpu_percent`, `_ram_percent`, `_players`, `_uptime_seconds`. A stopped server keeps `server_status` and `players` (real values) and omits the numeric series a stopped server has no number for, which is exactly what Prometheus expects.
- **Security:** the endpoint binds `127.0.0.1` only, uses the same Origin/Host guard as `remote.js`, and refuses any non-loopback peer. The two guards moved into a new `src/main/http-guard.js` (`originOk`, `ipIsLoopback`) so the two servers cannot drift; `remote.js` was refactored to use them (no-dup enforced).
- Settings gain `prometheusEnabled` (off) and `prometheusPort` (0 = random). Lifecycle hooks in `main.js` + `headless.js`, and `settings:save` toggles/restarts the server on a port change. A new card in Settings > Advanced has an on/off switch, a port field, and a live status line.
- `tests/prometheus.test.js` 32 checks (format, escapeLabel, stopped-row omissions, server guards for Host/Origin/loopback, trailing-slash + query-string tolerance). 7 `prom.*` keys x 7 locales (1215).
- **Trailing-slash fix:** PowerShell's `Invoke-WebRequest` (alias of `curl`) appends a trailing slash on `/metrics`, which the exact-string router returned 404 for. The route now parses the pathname and strips a trailing slash, so `http://127.0.0.1:<port>/metrics`, `/metrics/` and `/metrics?x=1` all return the same body.
- **Status line reflects intent:** the Settings line reads the toggle as well as the backend state, so turning the switch on shows 'Prometheus will start on Apply' immediately and the saved line shows 'running on port X' after a successful Apply. A **Copy URL** button appears next to a running server so the correct port is one click away (the most common cause of a 404 is curling a stale port).
- **Port field:** switched from `type=number` (which kept the OS spinner) to `type=text inputmode=numeric`, width-capped. `tests/prometheus-headless.test.js` boots a real headless ctx, enables Prometheus, and curls `/metrics` end to end (11 checks).

### Added — Player Inspector: 3D Skin Render (Track B - B1a)
- **New `src/main/skins.js`** resolves a player's UUID via the Mojang session server, decodes the Base64 texture property, and downloads the `64x64` PNG. The PNG is cached in `userData/textures/skins/<uuid>.png` and returned as a `dataUri` so the renderer can load it without CSP issues.
- **New `src/renderer/js/03b-player-3d.js`** renders the Minecraft humanoid model using raw WebGL (no Three.js, no bundler). It builds 6 body parts (head, body, arms, legs) plus their outer overlay layers (hat, jacket, sleeves, pants), maps the skin UVs precisely, and supports both classic (Steve, 4px arm) and slim (Alex, 3px arm) models.
- The Player Inspector modal now has a 3D canvas at the top of the Overview tab. Drag to rotate. If a player has no custom skin or is offline without a Mojang profile, it shows a clear fallback message.
- New IPC `player:skin`. 4 new keys (`pd.loadingSkin`, `pd.renderFail`, `pd.skinFail`).
- Spike notes: `docs/v6.0.0-sp2.md`, `sp3`, `sp4`.

### Added — Player Inspector: geometry, armor, items and skins (Track B follow-up)

The first B1a pass shipped a working canvas but the model, the armor and the item icons were wrong
in ways only a screenshot exposed. This pass fixes each defect at its root and fills in the rest of
the inspector.

**Model geometry and orientation.**
- Every body part was placed at an invented Y offset with no relation to the vanilla skeleton, so the head sank ten units into the torso and the torso overlapped the legs by six. Parts now sit on the vanilla values (hip 12, shoulder 24, head 24..32) and the camera distance is solved from the field of view so the 32-unit model fills 78% of the frame without clipping (`tests/player-model-geometry.test.js` asserts zero interpenetration and the projection).
- `buildCube` put its `right` face at +X, but the model faces +Z, so +X is the character's LEFT. Every side face sampled the opposite skin region. The faces are now named `east`/`west` so the ambiguity cannot return.

**Worn armor.**
- Armor textures are 64x32, not 64x64, so a v computed against a 64-row grid sampled the helmet rows onto the torso. `uvc()` now takes the texture height and armor cubes pass 32.
- Mojang moved the humanoid armor textures in 1.21.2 from `models/armor/<mat>_layer_N.png` to `entity/equipment/humanoid[_leggings]/<mat>.png`. `textures.js` gained `armor`/`armorlegs` kinds, a NUMERIC version compare at the 1.21.2 boundary (a string compare sorts 1.9.4 above 1.21.2), and a two-layout candidate list so a misdetected jar still resolves on the next reload. `golden` armor maps to the `gold` texture file.
- The armor atlas and the skin share texture unit 0. `loadArmor`'s upload bound the armor texture there and `draw()` never rebound the skin, so every skin cube after the first armor upload sampled the armor atlas at skin UVs (transparent rows) and the alpha test deleted the torso. `draw()` now binds the skin every frame; the armor blocks rebind their own texture.
- `upload()` refuses a 1x1 image so the placeholder never binds as a real texture.

**Texture protocol.**
- `tex://` was a privileged scheme WITHOUT `corsEnabled`, so a WebGL `texImage2D` from the `file://` page was a cross-origin pixel read and Chromium refused it. The scheme is now `corsEnabled`, every `tex://` response carries `Access-Control-Allow-Origin`, and the `<img>` keeps `crossOrigin='anonymous'` (a texture upload does need the handshake). `upload()` also catches a tainted-image `SecurityError` so one bad texture cannot break the draw loop.
- The placeholder PNG decoded to a solid BLUE pixel, so every unresolved icon rendered as a blue square. Replaced with a genuinely transparent 1x1; a test inflates the IDAT and asserts alpha 0.
- The mirror lags the game: a 26.3 request 404s. `mirrorVersion()` picks the nearest extracted version on the same major.minor line, and the requested version stays the cache key so the next load is local.

**Item icons and metadata.**
- Mod items are read from the server's own `mods/*.jar` (new `src/main/mods-index.js` over the existing `jar-reader.js`), because the mirror is vanilla-only. The `tex://` path is `<namespace>~<name>`: a tilde cannot appear in a resource location, so it can never collide with an underscore inside either part. The index is cached by a folder signature (name + size + mtime) and rebuilt when a mod changes.
- A few vanilla items have no texture file of their own. `enchanted_golden_apple` is drawn by the game from `golden_apple.png` plus a glint; the mirror 404s the specific name. A small `ITEM_ALIASES` table maps those ids, tried AFTER the real name so a mirror that does publish it still wins.
- `stackOf()` now returns durability, enchantments and custom names, reading both the 1.20.5+ `components` compound and the older `tag`. Armor and tool durability tables are separate (a single `diamond` key collides at 528 versus 1561). A custom name serialized as a JSON string is parsed.
- `readPlayer()` runs `save-all flush` before reading, throttled to once per 5 seconds, so a running server no longer shows data up to 15 minutes stale.

**Skin resolution.**
- The fallback chain is now: SkinsRestorer on disk -> Mojang session server -> the user's own client jar (new `client-skins.js` + `jar-reader.js`, a ~90 line zlib ZIP reader, no new dependency) -> the PrismarineJS mirror (the same model `tex://` uses) -> the renderer's initials avatar. Nothing Mojang-owned is bundled; every texture is fetched to the user's machine at runtime.
- `UNPACK_FLIP_Y_WEBGL` defaults to false, so every face sampled a vertically mirrored region and only the head happened to hit opaque pixels. Set to true.
- Version-3 UUIDs (offline-mode, name-derived) are detected and the doomed Mojang request is skipped.
- The roster's signature guard did not include the avatar cache, so a late skin fetch called `renderPlayers()` and returned early, leaving every row on the placeholder. The cache size is part of the signature now.

**SkinsRestorer.**
- New `src/main/skinsrestorer.js` reads the plugin's FILE backend on disk. Format verified by a read-only spike on a real 15.x install: `players/<uuid>.player` holds `skinIdentifier.identifier` (the assigned skin uuid, no texture), `skins/<skin-uuid>.playerskin` holds the base64 `value` whose decoded textures property points at `textures.minecraft.net` (the same host the Mojang path downloads from). MySQL/Postgres storage needs a driver this project does not ship, so the reader returns a clear error and the chain falls back.
- The `player:skin` IPC handler tries SkinsRestorer FIRST, because on an offline-mode server it holds the skin the players actually see. Verified end to end on the real folder.

**Layout.**
- The Overview tab was the only screen still in the pre-v4 visual language: eight equal-weight bordered tiles, every section a bordered card, and a 3D box with no background because it referenced `--surface-1`, a token that does not exist. The base `.inspect-*` rules were ALSO duplicated between `04-players.css` and `07-polish.css`, and the 04 copy's border + radius was never overridden.
- The 3D model is now the dominant element, four headline facts sit beside it at display weight, one supporting line carries the rest, and the full readout lives behind an `All stats` disclosure. Equipment is a row of real icon tiles that reuses the inventory cell.
- The `All stats` disclosure was a bare `<details>` (tiny caret, no background, no border, panel snapped open with no transition). It is interactive, so per DESIGN.md 2.1 it earns a container; it now uses surface-2 with `--r` and the same open/close motion as the "Manage by name" disclosure, so the two disclosures behave alike.
- `.inspect-title>span` matched every direct span child of the title, so the brand-coloured coordinates and the mono dimension were both rewritten to one muted size. Scoped to `#inspectDim`.
- Inventories now show every slot by default (a 27-slot grid read as a short list when empties were hidden), the empty-state message spans the whole grid instead of one 32px cell, and the enchanted glint no longer leaves an empty tile.
- Native number spinners and two plain `<select>` elements in Live actions and Saved data were the only OS-drawn widgets in the modal; the spinners are hidden globally and the selects carry `.ol-select`.
- Two informational rows used `--warning-weak`, which renders as a muddy olive bar that reads as an error. A note is neutral; the destructive clear option is danger-tinged.
- The CSP forbids inline handlers, so the placeholder-to-label swap moved to one delegated capture `load` listener keyed on `data-fb` and `naturalWidth<=1`.

**Tests:** `player-model-geometry` 55, `item-metadata` 36, `armor-textures` 50, `jar-reader` 6, `client-skins` 6, `mods-index` 16, `skinsrestorer` 11, `item-alias` 5, `console-player-links` 10, `motd-preview` 12, `jvm-presets` 15, `properties-history` 15, `template-store` 14, `gamerules` 17, `webhook` 18. Unit 135 files, e2e 13, i18n 7 locales x 1240 keys, motion ratchet 102 (was 104).

### Added — Velocity backend manager (E1)
- A Velocity proxy uses `velocity.toml` to list its backend servers. Editing that file by hand is easy to break (TOML syntax, quotes, priority list), so the Properties tab now shows a **Backend servers** card when the active server is a proxy (a `.jar` with "velocity" in its name).
- `src/main/proxy-config.js` parses, adds and removes servers at the **line level**, so the user's own comments and the rest of the file are never re-serialized or lost (the same rule the Geyser config fixer follows).
- New IPC `proxy:servers:get/add/remove`. 5 `prx.*` keys x 7 locales (1229). `tests/proxy-config.test.js` 20 checks. Arch channel count 104.

### Fixed — Prometheus status field desync
- The Settings line for the Prometheus endpoint compared the live backend state against the live toggle, but the Port **field** was compared against nothing. Typing a new port or flipping the toggle could leave the line saying 'running on port 61756' while the field below said `2`. The status helper now compares the toggle **and** the port field against the SAVED values; any difference shows 'Prometheus will start on Apply' and hides the Copy URL button, so the two can never disagree.

### Added — Docker compose export from the GUI (I2)
- The pure generator in `docker.js` (Dockerfile, docker-compose.yml, .dockerignore, README.docker.md) already existed for `observer docker create`. A new **Export as Docker** card in Settings > Advanced calls it from the GUI: pick an output folder, and the four files are written based on the ACTIVE instance's software, port and memory.
- New `writeDockerSetup(outDir, opts)` in `docker.js` owns the file list; the CLI was refactored to call it, so the two callers cannot drift on which files they emit. The helper uses `writeFileAtomic` so the arch guard stays green in `src/main`.
- New IPC `docker:export`. 6 `dock.*` keys x 7 locales (1224). Arch channel count 101.

### Added — layout-shift reservation on numeric readouts (H6)
- Every numeric reading (Overview hero + KPI, Performance 4-stat strip, Rail instance status, Content segment counts, per-player stats, cross-instance dashboard, datapack order index) now uses `tabular-nums` and a small `min-width` reservation (5ch for TPS/MSPT/CPU/RAM, 3ch for players and uptime, 2.5ch for the instance count). A metric that flips from `—` (one glyph) to `19.80` (five) no longer pushes the label after it. The startup splash itself was already shipped in 1.3.0.

### Added — Datapack manager UI (C5)
- **Enable/disable/delete** on a datapack were already part of the shared content list. C5 adds the three datapack-specific actions that were only reachable from an MCP client.
- **Validate** reads `pack.mcmeta` from a folder or a `.zip` (via `jar-read.js`) and classifies the `pack_format` against the server's Minecraft version. The GUI toast colour mirrors the verdict (ok, warn, unknown). The pure logic already existed in `datapack.js`.
- **Extract** turns a `.zip` datapack into a sibling folder (reuses `platform.extractArchive`, which has the zip-slip guard, and flattens a single wrapper folder). Refused while the server runs. Both actions share their backend with the MCP `validate_datapack` / `extract_datapack` tools through new helpers in `content-ops.js`, so the GUI and the AI client cannot drift.
- **Reorder** reads and writes the datapack load order stored in `level.dat` under `Data.DataPacks.Enabled` (a list-of-string). New `src/main/datapack-order.js`. Reads are safe any time; the write refuses while the server runs and takes a `.bak` of `level.dat` first. The `saveLevelAtomic` helper that serializes the NBT tree and writes it atomically was extracted out of `gamerules.js` so the two level.dat writers share one code path (the no-dup test enforces it).
- The Content tab grows a small Datapack load-order panel under the datapack list (a disclosure with an order number and two arrow buttons per file). Built-in packs (vanilla, a mod-provided pack) show a tag instead of arrows.
- New IPC `content:validate-datapack`, `content:extract-datapack`, `datapacks:order`, `datapacks:reorder`. 12 new keys x 7 locales (1208). `tests/datapack-order.test.js` 24 checks (real gzip round-trip). Arch channel count 100.

### Added — Multi-server controls, part 2 (E3, E4)

**E3. Instance groups.**
- A new per-instance `group` string (free-form, up to 32 chars). `sanitizeGroup` shares a small `trimCollapse` helper with `sanitizeInstanceName` so the two rules cannot drift; the no-dup test enforces it.
- **Schema v5 to v6.** A new migration adds `group: ''` to every existing instance. `latestVersion` is now 6. The migration is defensive and idempotent, and `migration-v4.test.js` now reads `latestVersion` instead of hard-coding 5.
- The rail shows a small group badge on each row with a group, and adds a Set group action (a `⊞` button on hover). With two or more groups the rail grows a chip filter row. **Filtering only hides rows.** Start all and Stop all still touch every instance, and the tooltip says so, so a filtered view can never silently start a server the user cannot see.

**E4. Cross-instance dashboard.**
- New `src/main/instances-snapshot.js` `buildSnapshots(list, getState, now)` is a pure read of the live ctx map: TPS, RAM, CPU, player count, uptime. A stopped instance reports nulls (never zeros), so the table shows a dash. Reads the LAST entry of `metricsHistory`, not the first.
- New IPC `instances:snapshots` (loopback-only, no disk I/O). The Overview tab gets a collapsible **All servers** table under the hero, hidden with a single instance; clicking a row switches to that instance. Signature-guarded so a metric tick does not rebuild it when nothing moved.
- New per-instance ctx field `startedAt` (set inside `setServerStatus` when the server reaches running, cleared on stopped). Added in all three places plus the arch MIGRATED list.
- 15 new keys (`inst.group*`, `ov.allServers`, `ov.col.*`) x 7 locales (1196 total). `tests/instance-groups.test.js` 21 checks. Arch channel count 96.

### Added — Performance tab alerts (D3, D4)
- **`detectTpsAnomaly(samples)`** in `00-core.js` compares the latest TPS to the median of the previous 30 samples and returns null unless the drop is at least 20% AND the current TPS is below 17. A small heuristic labels the likely cause: `tick` when MSPT is over 45, `players` when the online count rose by 3 or more, `memory` when RAM is over 85%, else `unknown`.
- **`detectMemoryLeak(samples)`** splits the window into three equal time slices, takes the median RAM in each, and only reports when every slice rose strictly AND the median-to-median growth rate exceeds 2% per hour over at least 2 hours. A GC sawtooth averages out and does not trigger it.
- The Performance tab has two inline alert banners (`#anomalyBanner`, `#leakBanner`). They are repainted on every metric tick from the same rings the charts use; a banner hides the moment the anomaly clears. Both helpers are pure and unit-tested via a VM DOM stub.
- 8 new `perf.anomaly.*` keys x 7 locales (1187 total). `tests/anomaly.test.js` 26 checks.

### Added — hardening (Track H)
- **H1. Transactional modpack install.** New `FileTransaction` in `fs-utils.js` (touch / commit / rollback: a new file is removed on rollback, an overwritten file is restored from a `.txbak` backup, reverse order). `buildPack()` is transactional by default (any unsafe URL, path escape, download error or hash mismatch rolls the whole build back and writes no manifest); `importMrpackFromPath()` wraps its download loop in the same journal. The CurseForge import path and the overrides copy are still best-effort and not wrapped yet.
- **H2. Hardened downloads.** A permanent HTTP failure (4xx except 408 and 429) now fails fast and deletes the partial file instead of retrying four times; transient failures still retry and resume. The final byte count is checked against a declared `content-length`, so a body that ends early is retried instead of being kept as a corrupt file.
- **H3. Delete dialog with a files choice.** Removing an instance asks twice: remove the profile, then (optionally) delete the server folder. `safeServerFolderToDelete()` is fail-closed: it refuses an empty or missing path, a drive root, the home folder, a Windows system folder, a folder that does not look like a Minecraft server, and a folder another instance still uses.
- **H4. Update policy.** `autoCheckUpdates` (boolean) becomes `updatePolicy` with `auto` / `ask` / `off`. `updatePolicyOf()` is pure and keeps a one-time fallback to the old boolean so an existing profile is not lost. `auto` downloads an update as soon as it is known; `off` skips the startup check (the manual button still works).
- **H5. Fix sweep.** `renderTunnelOverview()` rebuilt its list on every `refreshUI()` and replayed the entry animation each time; a signature guard now rebuilds only on a real change.
- **H6. Clickable console player names.** `linkifyKnownPlayers()` escapes the line first and links only real known or online player names (word-boundary, capped), so an ordinary word is never a link. Clicking opens the player card. The startup splash and the layout-shift reservation were deferred.

### Added — config depth (Track G)
- **G1. RAM presets + MOTD preview.** RAM presets on Overview: 2/4/6/8 GB chips set min and max together; a preset above the machine's RAM is disabled; Apply is still required. `renderMotdPreview()` turns section-sign colour and format codes into styled spans in the Server properties motd field, escaping every text run before styling, so a hostile motd cannot inject markup. Re-rendered in place on input, so the field keeps focus.
- **G2. server.properties history.** New `properties-history.js` snapshots the current file before every changed save (identical content is skipped, 20 snapshots kept per instance, stored in the data dir, not the server folder). A line diff (LCS) shows what changed. New IPC `properties:history` / `properties:diff` / `properties:restore` and a History button in the properties toolbar. Restoring snapshots the current file first, so it is reversible.
- **G3. JVM preset library.** Pure builders `aikarFlags` / `g1TunedFlags` / `zgcFlags` in `00-core.js` (unit-tested through a VM); a preset chip row in Settings > Advanced fills the JVM arguments from the current min/max memory, with a small help button that explains each one.
- **G4. World game-rule editor.** New `gamerules.js` reads and writes the `GameRules` compound inside `level.dat`, so every rule can be set at once without the server running and without typing `/gamerule` one by one. Java `level.dat` is big-endian NBT and usually gzip'd; the gzip header is detected and preserved on write. The file is backed up before any write and the write is atomic; rule names are restricted. IPC `gamerules:get` / `gamerules:set` (set refuses while the server runs). The UI is a Game rules disclosure in the World Map tab: boolean rules as On/Off, and Save sends only the rules that actually changed.
- **G5. Save config as template.** New `template-store.js` saves the current server config (software guessed from the jar, memory, port, server.properties) as a named template in the data dir. `templates:list` merges built-ins plus user templates; `templates:plan` resolves a user template through the same planner; `templates:save` / `templates:delete` added. A Save as template button in the properties toolbar (refuses a proxy).

### Added — crash analysis (D2)
- **When a server exits unexpectedly (not a manual stop), the teardown analyses the newest crash report.** It finds the report, classifies it with `doctor.classifyCrash` (out-of-memory, wrong Java, mod/mixin conflict, missing dependency, port in use, corrupt jar) and summarises it with `summarizeCrashText`, then pushes a `crash:analysis` event.
- **The renderer shows a banner at the top of the Console tab:** the likely category, a hint list, and a collapsible stack trace, and switches to Console. The analysis engine already existed in `doctor.js` (used by the MCP doctor tools); D2 only wires it to the GUI. This shows hints; it does not auto-apply a fix (that stays the MCP `apply_fix` path).
- `tests/crash-analysis.test.js` 7 checks.

### Added — Discord webhook notifications (F1)
- **New `webhook.js` posts a small JSON body to a user-configured webhook on server events:** start, stop, crash (with the D2 crash category), and player join. Fire-and-forget and fail-silent, so a wrong URL never blocks a server action or spams the console.
- **Only public http(s) URLs are accepted:** loopback, private IPs and `file://` are rejected, reusing the same SSRF guard as downloads. Discord `{content}` and a generic `{event, instance, message}` body are both supported.
- **Settings > Advanced gets a Notifications card:** the webhook URL (using the app's own field style), event checkboxes as chips, and a Send test button that saves the form first. Settings gain `webhookUrl` / `webhookEvents` / `webhookFormat`; new IPC `webhook:test`.
- `tests/webhook.test.js` 18 checks (payloads, subscription gating, SSRF URL check, injected fetch).

### Fixed — content update count included deleted files
- **`checkUpdates()` counted every `observerlauncher-manifest.json` entry,** including ones whose file the user deleted by hand, so a server with zero installed content could still show "1 update(s) available". It now resolves each entry's folder (kind + level-name) and only counts entries whose file is still on disk. `tests/content-updates-stale.test.js` 5 checks; the old content-updates test now creates the files it references.

### Fixed — leftover Java processes after a force stop
- **Root cause:** `forceStopServer()` killed only the `cmd.exe` tree on Windows (the `monitoredPid` kill sat inside a POSIX-only block), so a `run.bat` that detached java left `java.exe` running. `before-quit` only handled the active instance, and `runtime.json` only stored the `cmd.exe` pid, so a later launch could not find the orphan.
- `forceStopServer()` now kills the tracked java pid on every platform, plus a descendant hunt, plus a 3-second force-kill of both the parent and the java pid.
- `before-quit` walks every instance in its ALS scope and kills each server pid, its `monitoredPid` and any recorded `javaPid`.
- `runtime-state.js` records `javaPid` and `javaPidStartedAt` when the metrics sampler resolves the real java; orphan cleanup classifies against that java pid when the recorded pid is gone (ask while it looks running, kill on stop).
- `tests/orphan.test.js` +3 checks.

### Deferred — moved out of 6.0.0

Nothing below was started and abandoned mid-way; each was scoped out before code, so 6.0.0
ships no half-built feature.

**To 6.1.0**
- **C2. Bulk content update with rollback.** Updating many mods at once and rolling back on a failed
  start. The single-item update plus the existing stability record covers the common case for now.
- **C3. Conflict detector GUI.** Duplicate mods, loader mismatch and missing dependencies are already
  answered by the MCP `check_mod_compat` and `doctor_report` tools; a GUI panel is a later pass.
- **D5. Spark integration.** The Performance panel's Spark button currently jumps to the Marketplace
  so you can install Spark; it does not run a profiler or show the result. Doing that needs a live
  server with Spark installed to verify the profiler output against.
- **I3. Headless REST extension** and **I4. Event hooks.** More loopback endpoints and a local hook so
  an external script can observe start/stop/crash/player-join.
- **C1 known limit.** A jar dropped into `mods`/`plugins` by hand has no `projectId` in the manifest,
  so `checkUpdates()` reports it as `unknown` rather than guessing a marketplace match. Matching a jar
  through its metadata is approximate (a mod id does not map one-to-one to a marketplace project), so
  it stays a reported limitation.

**To 6.2.0**
- **B1d. Resource pack selector.** Reading a user-chosen resource pack at runtime to override item
  icons needs its own test round.
- **B3. World map extension.** Cave mode, Nether/End dimensions, entity markers, region PNG export.
- **B4. World operations.** Rename a world, edit the display seed, delete one dimension, import or
  export a world between instances.
- **B5. Waypoint sync.** Share waypoints between instances and import the Xaero / JourneyMap formats.

**Still gated on a spike**
- **C4. LuckPerms permissions editor** (SP5). The storage format differs by plugin version, so the
  real format has to be inspected on an install before any reader is written.
- **F2. Cloud backup** to S3 / Google Drive / WebDAV (SP6). Whether this needs a heavy SDK is undecided;
  adding a runtime dependency is a user decision, not an implementation detail.

**Satisfied by what already shipped (not deferred, not new)**
- **I1. CLI extension.** The plan listed `observer mod install`, `observer player list`,
  `observer world backup` and `observer metrics`. The `observer` command already exposes `install`,
  `players`, `backup` and `metrics` over the same MCP handlers, so the four extra names would have
  been aliases of commands that work today. No new command was added; the plan item is met.

### Tests
- `npm test` 135 files, `npm run test:e2e` 13, i18n 7 locales x 1240 keys, arch 106 IPC channels, motion ratchet 102 literal durations (baseline 124), no-dup clean.

## [5.7.0] — 2026-10-15

**The Playit tunnel address is detected automatically, and Bedrock crossplay (GeyserMC) is now surfaced.** No settings migration.

### Changed — Playit address is paste-only (auto-detect was not possible)
- **Investigated auto-detecting the Playit public address and dropped it.** Playit does NOT expose the
  tunnel address anywhere local: the CLI has no tunnel/address command (`account` only has
  `login-url`), `playit.toml` holds only the secret key, and the daemon log (`playitd.log`) only
  reports `tunnel_count`, never the domain. The address lives only on the playit.gg dashboard. So the
  paste box stays the one path, and its validator (`isSafeTunnelAddress`) is kept. The `tunnelSnapshot`
  still carries the per-instance `address` (read from settings).

### Fixed — a jar dropped into plugins/mods by hand needed an app restart
- **The Overview tab did not re-fetch files when opened** (unlike Performance / Players / Content),
  so a Geyser/Floodgate/mod jar dropped into the server folder by hand did not surface — and the new
  Bedrock-crossplay panel stayed hidden — until the app restarted. `switchTab('overview')` now
  re-fetches `files:get` and calls `refreshUI()` on entry.

### Added — GeyserMC (Bedrock crossplay) support
- **`serverFiles()` reports a `geyser` flag** when a Geyser or Floodgate jar is present in
  `plugins/` or `mods/`. The Overview shows a Bedrock-crossplay panel only then.
- **New `src/main/geyser.js` inspects Geyser's `config.yml`** and flags the mistakes that most often
  stop Bedrock players from joining: `clone-remote-port: true` (Geyser ignores its Bedrock port and
  reuses the Java one, so a Playit UDP tunnel points at the wrong port), a non-default `bedrock.port`
  (the UDP tunnel must match it), `remote.auth-type` not set to `floodgate` when Floodgate is
  installed (Bedrock players get asked for a Java account), and
  `advanced.bedrock.use-haproxy-protocol: false` (Playit forwards with proxy-protocol-v2). It reads
  the config with a small built-in YAML parser (no new dependency) and covers every Geyser folder
  (Spigot/Velocity/BungeeCord plugins + Fabric/Forge/NeoForge mods). The Overview panel renders
  'config looks good' or the list of problems with a fix for each. It also flags a **UDP port
  clash** (the Minecraft query service on the same port as Geyser's Bedrock port, when `enable-query`
  is on) and a **Java version below 21** (Geyser needs Java 21+). Pure + unit-tested (21 checks).
- **A status pill** on the Geyser panel: LIVE while the server runs, OFF while stopped, and a red
  CHECK when the config check found an error (the server is up but Bedrock players still fail).
- **The 3 technical steps moved behind a "Set up the Bedrock tunnel (technical)" disclosure**, so the
  panel reads plainly for a beginner (sub + config check + Test connection) and the proxy-protocol /
  port / config.yml detail waits until it is asked for.
- **New `geyser:test` IPC + a "Test connection" button** in the panel run Geyser's own
  `geyser connectiontest 127.0.0.1 <port>` through the console (RCON-first) and show the reply. Needs
  the server running. Read-only; it changes nothing.
- `settings:get` now carries a `geyser` field (the inspection result) so the renderer can show it.
- **The panel explains the two-tunnel setup**: Playit's free plan cannot expose TCP and UDP at the
  same time, so the Java TCP tunnel and the Bedrock UDP tunnel (local port 19132) are separate, and
  a paid plan can combine them. It also points at Geyser's `config.yml` and Floodgate.

### Tests
- `tests/tunnel.test.js` +14 checks (address parse + validation). `tests/boot-state.test.js` +4
  (geyser flag, real plugin/floodgate detection). i18n x7 (1069 keys). `npm test` green.

## [5.6.0] — 2026-10-14

**The MCP Apps dashboard now covers three more tools: server health, the full doctor report, and the player list.** No settings migration.

### Added — MCP Apps on more tools
- **`diagnose_server` and `doctor_report` render a health-check list.** Each check shows a coloured
  badge (ok / warn / error / info), its id, the detail line and the fix when one is given, plus a
  summary count in the header. Easier to scan than a JSON array of checks.
- **`list_players` renders player chips**, grouped into Online / Whitelist / Operators / Banned /
  Known with a count per group. The online group is highlighted.
- **One dashboard resource, three render modes.** `ui://observerlauncher/dashboard` sniffs the tool
  result shape: `samples` -> line charts (5.5.0), `checks` -> the health list, `online`/`whitelist`
  -> the player chips. The metrics view is unchanged.
- `UI_META` in tools.js is still the single place a tool is bound to a `ui://` resource; it now lists
  four tools. A host without MCP Apps ignores `_meta` and shows the text result as before.

### Changed — world map: real colours, surface blocks, dynamic legend
- **Biome colours rewritten from real data.** The hand-tuned table was approximate (badlands and
  snowy plains were visibly off) and missed new biomes. It now follows the biome grass/foliage tint
  where Minecraft defines one, else the cubiomes/AMIDST reference palette, and covers pale_garden,
  cherry_grove and sulfur_caves.
- **Surface block detection.** `biomeFromChunk` now also reads the surface block of each 4x4 cell
  (`blockAt` + `surfaceBlocksFromChunk`, pure + unit-tested). The renderer colours by that block
  (sand stays sand, stone stays stone) tinted by biome for grass, so a desert cell no longer looks
  like plains at the same height. Chunks without block data fall back to the biome hue.
- **Light intra-chunk blend** on the 4x4 grid so biome edges stop reading as a hard checkerboard.
  Cross-chunk edges stay sharp (a neighbour may not be loaded yet).
- **Dynamic biome legend.** The legend now lists the biomes actually present in the loaded chunks
  (top 12 by count) with their exact colours, and keeps the static swatches only before any data
  arrives. Rebuilds only when the visible biome set changes.

### Fixed — console "Recent" command chips used the OS default button style
- **The buttons under Quick commands → Recent had only a `border-radius` rule**, so every other
  property (background, border, colour, font) fell back to the OS default control style. On Windows
  that rendered as pale system chips that clashed with the dark theme. They now match the
  `.help-cards` buttons (dark panel, themed border, monospace).

### Fixed — world map player markers could be hidden under freshly loaded terrain
- **The marker pass ran before the terrain/biome pass**, so once a chunk's real terrain loaded it
  painted over the player dot and its name/coordinate label. The code comment already said the
  terrain belongs behind the markers; the draw order did not match. Markers are now drawn LAST
  (`drawMarkers()` after the terrain loop), so a player is always readable on top of any background.

### Tests
- `tests/mcp-surface.test.js` now checks the four UI-bound tools carry `_meta`, that the dashboard has
  both the check and player renderers, and that only those four tools carry `_meta`. `npm test` green.

## [5.5.0] — 2026-10-13

**The MCP Apps dashboard is live: `get_metrics_history` now renders line charts inside a supporting MCP client.** No settings migration.

### Added — MCP Apps full (SEP-1865)
- **A real in-host dashboard replaces the 5.1.0 spike.** The `ui://observerlauncher/dashboard` resource
  is now a dependency-free chart page: on load it sends the `ui/initialize` handshake, then draws a
  line chart per metric (TPS, MSPT, CPU, RAM, players) from the tool result's `structuredContent`.
  It posts `ui/notifications/size-changed` so the host sizes the iframe, and re-renders on every
  `message`. No bundler, no SDK: the app already ships no node_modules and the MCP bridge runs on the
  app's own Electron binary.
- **`get_metrics_history` advertises the UI** via `_meta.ui.resourceUri` (SEP-1865). A host that
  supports MCP Apps fetches the resource and renders it beside the result; a host that does not
  simply ignores the field and shows the text as before.
- **`server.js` `/tools` forwards each tool's `_meta`** so the client can see the UI binding.
  `UI_META` in tools.js is the single place a tool is bound to a `ui://` resource.
- Verified end to end on Claude Desktop: the tool result renders the five-chart dashboard. OpenCode
  Desktop does not yet render MCP Apps (its renderer PR is still unmerged), so there it shows text
  only, which is the expected fallback.

### Tests
- `tests/mcp-surface.test.js` gained 7 checks: the dashboard has a canvas + the handshake and reads
  `structuredContent`, no leftover spike text, `get_metrics_history` carries the `_meta` binding, only
  UI tools carry `_meta`, and `server.js` forwards it. `npm test` green.

## [5.4.0] — 2026-10-12

**The Performance chart keeps 24 hours of history and survives a restart. Missing instance folders are now flagged, and adding a server is one clear choice.** No settings migration.

### Added — 24h range + disk persistence
- **The coarse metrics ring is now persisted to disk.** A new module `src/main/metrics-store.js`
  appends each coarse sample (one per 10s) to `<dataDir>/metrics/<instanceId>.jsonl`. The ring cap
  is raised from 2160 (6h) to 8640 (24h), and the renderer gains a `24h` range chip next to
  `15m / 1h / 6h`. Before this, all history was in-memory and reset on every app restart.
- **Writes are buffered and flushed at most once a minute** (`recordSample` accumulates lines in
  memory; a flush happens when the interval elapses). `flushAll()` runs on `before-quit` so the last
  minute is not lost. A 10s sample rate therefore costs ~1440 flush operations/day, not 8640.
- **A periodic trim rewrites the file atomically** once it passes `TRIM_LINE_THRESHOLD` (2x the 24h
  sample count), keeping only the retained window. `writeFileAtomic` means a crash mid-trim cannot
  truncate the store.
- **Load on boot:** `seedInstances` restores `metricsLong` from disk for a NEW instance state (first
  boot, or freshly added). A re-seed keeps the in-memory ring, so live samples are never clobbered by
  stale disk data.
- **`instances:remove` deletes the instance's metrics file** so it does not linger on disk.
- Instance ids are validated before use as a file name (a non-conforming id is hashed); a bad id can
  never escape the metrics folder.

### Added — missing folder flag + relink
- **`listInstances()` now reports a `missing` flag** when an instance's `serverPath` is empty or no
  longer exists on disk. The rail greys that row, tags it "folder not found", shows a relink action,
  and Start is blocked with a specific hint. The instance is NEVER auto-removed: the folder may only
  be unavailable for now (unmounted drive, network share).
- **New `relinkInstance(id, serverPath)`** (and the `instances:relink` IPC) points an instance at a
  new folder. It refuses a folder already owned by another instance, the same rule `addInstance`
  enforces, and re-seeds ctx so the runtime folder/watcher follow.

### Fixed — server.properties save could fail with EPERM on Windows
- **`writeFileAtomic` used a bare `fs.renameSync`**, which on Windows can throw `EPERM`/`EACCES`/`EBUSY`
  when another process (antivirus, an editor, the running server) holds a transient handle on the
  destination file. The rename is now retried a few times, then falls back to copy + unlink. A
  non-retryable error (`ENOENT`, `EXDEV`) still rethrows — a real failure is never masked by a copy
  that would fail the same way. New `tests/fs-utils-atomic.test.js` proves the retry, the fallback,
  and the rethrow.

### Fixed — the properties Apply button never showed unsaved edits
- **Two causes.** `propsDirty` only suppressed re-renders; it never toggled the `.dirty` cue on
  `#saveProperties`. And the edit listener only watched `input`, so picking a new enum value in the
  animated dropdown (ol-select) or flipping a boolean switch — which fire `change`, not `input` — was
  never marked dirty. The listener now watches BOTH events, and `updatePropsDirty()` mirrors the flag
  onto the button with the same pulse Settings uses. The cue clears on save or when the server folder
  changes (the three `propsDirty=false` reset points). There is no auto-save: Apply is still the only
  path that writes server.properties.
- **The cue also latched on when an edit was reverted.** `propsDirty` was a plain boolean set on the
  first edit; returning a field to its original value never cleared it. The form now compares against
  a snapshot of the last rendered/saved values (`_propsBaseline`), the same approach Settings uses, so
  reverting clears the cue. Covered by a new e2e check.

### Fixed — instance names could be unbounded
- **`addInstance` did not cap or clean a display name.** A long folder basename, or a `name` passed
  by the MCP `create_instance` tool, was stored as-is; a name with a newline could break the rail and
  the toast. Both paths now go through one `sanitizeInstanceName()` (control chars collapsed to
  spaces, whitespace trimmed, capped at `INSTANCE_NAME_MAX = 60`), the same rule `renameInstance`
  already applied. The toast also gained a `max-width` so a long name wraps instead of stretching
  across the window.

### Changed — one entry point for adding a server
- **The two rail buttons ("+ Add instance" and "Add existing folder") are replaced by a single
  "Add server" button** that opens a small choice modal: create a fresh server, or add an existing
  folder. The two old buttons sat next to each other and were easy to confuse.

### Tests
- New `tests/metrics-store.test.js` (append + buffered flush, load oldest-first with corrupt lines
  skipped, age filter, trim above/below threshold, delete, path-safety fallback, missing file -> []).
- New `tests/instance-missing-relink.test.js` (missing flag for gone/empty paths, relink success and
  refusal of empty/unknown/owned folders). i18n 1060 keys x 7.
- `tests/metrics-long-ring.test.js` still green with the raised cap. `npm test` green; e2e 12 green.

## [5.3.1] — 2026-10-12

**Language follows Apply, and the last hard-coded English strings are translated.** No settings migration.

### Fixed — language switched before Apply
- **The Settings language dropdown live-applied on change, unlike motion level and beginner mode**
  (which need Apply since 5.2.0). `#languageSelect` sits inside `#settings`, so the generic onEdit
  handler now marks the form dirty and Apply persists it; the onboarding dropdown stays live-apply.
- **Apply no longer refuses a preference change when no server folder is set yet.** The guard only
  blocks CLEARING a folder that was set; a fresh install with no folder can still change language.

### Changed — the remaining hard-coded strings are now translated
- **Onboarding modal** (card meta/hints, footer), **New Server wizard** (Popular badge, versions
  loading, RAM hint, review note, starting download, Next), **player inspector** saved-data note.
- **Server properties editor**: all 47 properties (label + hint) and the 5 numeric validators now
  resolve through `t()` instead of inline English.
- **World backup rows** (Restore/Delete/LATEST), **world-map load error**, **console "Recent" group**,
  **proxy config title/hint**, overview hero default name + RAM hint + Start tooltips, chart canvas
  labels, proxy diagnostic, two error toasts.

Technical `title=`/`aria-label=` accessibility attributes and placeholder examples (e.g.
`minecraft:diamond`, `-Xms4G`) are deliberately left in English.

### Tests
- E2E language tests updated to pick-then-Apply. `npm test` green; i18n now 1040 keys x 7 locales.

## [5.3.0] — 2026-10-12

**Marketplace software label + CurseForge dependencies; 1h/6h Performance charts; clearer unsigned-installer note.** No settings migration.

### Fixed — Marketplace labelled every Paper-family server as "Paper"
- **The install modal's "YOUR SERVER" cell showed the coarse matching family, not the real software.**
  `imDetectServer` (renderer) returned `loader:'paper'` for Paper, Purpur, Leaf and Folia alike, so a
  Leaf server read "YOUR SERVER: paper". It now returns BOTH `loader` (the coarse family - leaf/purpur/
  folia all accept Paper plugins, so the compat match is deliberately unchanged) and `software` (the
  exact jar name) for the label. `neoforge` is matched before `forge` in the renderer too (a
  "neoforge" jar contains "forge"), matching the main-process detectors that were already correct.

### Added — CurseForge dependencies are listed
- **`mapCfFileToVersion` hard-coded `dependencies: []`, so a CurseForge project's version picker showed
  none.** It now carries `cfDependencies(file)`. CurseForge publishes no official `relationType`
  table, so every entry stays `uncertain` and the one-click auto-install is HIDDEN for CurseForge
  items (the MCP planner already refused to auto-install uncertain CF deps). Modrinth deps keep their
  auto-install button.

### Added — Performance chart 1h and 6h ranges
- **The Performance charts only drew the live 38-point ring (~30 min of raw 1s samples).** A second,
  coarse 10s ring (`metricsLong`, 2160 samples = 6h) is now fed from the SAME `pushHistory` call as
  the raw ring, so the two can never drift. New `15m / 1h / 6h` range chips: 15m keeps the raw ring;
  1h/6h slice the coarse ring by age and downsample to <=200 points. History is in-memory (resets on
  app restart); 24h + persistence is deferred. DESIGN.md 16.1 + section 18 updated.

### Changed — unsigned-installer guidance
- **The README Install section now tells users what to do about the Windows SmartScreen warning**
  (the installer is unsigned: More info -> Run anyway), and how to verify the SHA-256.
- **Site download note corrected.** It previously claimed the installers were code-signed by the
  SignPath Foundation. The SignPath OSS application was not approved (insufficient public reputation),
  so the note now states the installer is unsigned and how to proceed.

### Tests
- `tests/metrics-long-ring.test.js` (9) + `tests/curseforge.test.js` +3. `npm test` 100 files green.

## [5.2.1] — 2026-10-10

**Fix: the address the launcher shared could be a virtual adapter friends cannot reach.** No settings
migration.

### Fixed — LAN address could be a virtual adapter
- **`localIPv4s()` now ranks PHYSICAL adapters before virtual ones.** `os.networkInterfaces()` does
  not order its entries, so the app could hand the user (and the beginner "share this address" card)
  a VPN / Hyper-V / WSL / Docker / Tailscale address that friends cannot reach — e.g. `10.2.0.2`
  instead of the real `192.168.x.x`. Virtual adapters are DEMOTED (not deleted) so a machine with
  only virtual adapters still returns an address. New `interfaceRank` helper. Affects every consumer:
  the connect panel, the beginner share card, the Remote dashboard's advertised URLs, and MCP
  `get_network_info`.

### Tests
- New `tests/network-rank.test.js` (25 checks). `npm test` 100 files + E2E 12 green.

## [5.2.0] — 2026-10-10

**Beginner mode: a gentler UI for first-time users, with every tool one click away.** New global
setting `beginnerMode` (default false). No settings migration.

### Added — Beginner mode
- **The onboarding choice now sets the UI mode.** "Create a new server" (the recommended beginner
  path) turns Beginner mode ON; "I already have a server" (experienced) turns it OFF. Changeable any
  time in Settings > Personal.
- **A slimmer rail.** Beginner mode hides Performance, Content, Marketplace, Worlds & backups, World
  Map, leaving Overview / Console / Players / Server properties / Settings. This is LAYERING, not
  deletion (DESIGN.md 2.4): a **"Show all tools"** button at the bottom of the rail turns the full set
  back on in one click, and switching to a hidden tab auto-returns to Overview.
- **A beginner-focused Overview.** The RAM & JVM panel is hidden, and when the server is RUNNING a
  prominent **"Your server is running!"** card shows the address to share (first LAN address) with a
  Copy button — turning the hardest first-time step (inviting friends) into one visible action.
- **Settings toggle** (Personal) to switch modes, with a short explanation.
- New locale keys x7 (set.beginner, set.beginnerSub, nav.showAll, ov.shareTitle, ov.shareSub).

### Tests
- New `tests/beginner-mode.test.js` (23 checks) + `tests/motion-lite.test.js` (6).
  `npm test` 99 files + E2E 12 green. Motion uses existing `var(--dur-*)` tokens (ratchet 104).

## [5.1.0] — 2026-10-10

**MCP reliability + a new creation path, plus an early MCP Apps preview.** Tool count 75 -> 76. No
settings migration.

### Added — create a server over MCP
- **`create_instance` (write).** An AI client can now create a NEW server instance: it opens the SAME
  native folder picker the GUI uses (the AI cannot pass an arbitrary path — serverPath stays GUI-only
  everywhere else too), then downloads the chosen software's jar. The wizard's download logic was
  extracted to `createServerFiles` in `wizard.js` so the tool and `wizard:create` share ONE code path
  (no-dup guard). The new instance becomes active.

### Fixed — MCP reliability
- **A wedged app can no longer hang an MCP client forever.** `bridge.js` `callApp` (POST `/rpc`) had NO
  timeout. It now enforces a hard per-tool ceiling in three buckets: **read 30s / write 120s /
  build-and-spawn 600s** (`timeoutForTool`). On timeout the socket is destroyed and the client gets a
  clean `{ ok:false, error:'Timed out...' }` instead of hanging.

### Added — MCP Apps spike (SEP-1865)
- A minimal `ui://observerlauncher/dashboard` resource (`text/html;profile=mcp-app`) is now advertised,
  so a host that supports MCP Apps can render an in-client page. This is a SPIKE to confirm host
  rendering; full two-way postMessage wiring is deferred to a later release.

### Tests
- `tests/mcp-surface.test.js` extended to 50 checks (timeout buckets, `create_instance`, the `ui://`
  resource). `npm test` 97 files + E2E 12 green.

## [5.0.0] — 2026-10-10

**Major MCP upgrade — the AI integration becomes a first-class surface: annotations, workflow
prompts, output schemas and dynamic resource templates.** No settings migration. The tool count is
unchanged at 75; this release deepens the protocol surface instead of adding tools.

### Added — Tool annotations (Gói A)
- **Every tool now carries MCP `annotations`** derived from its internal risk tier: read tools are
  `readOnlyHint: true`, destroy tools `destructiveHint: true`, and network-reaching tools (marketplace,
  installs) `openWorldHint: true`. An MCP client can now auto-approve safe reads and warn before
  destructive actions — the biggest friction reduction for AI use. `GET /tools` advertises them.
- **`outputSchema` for the highest-value read tools** (status, players, content, instances, snapshot,
  properties, metrics, performance, diagnose, doctor_report, analyze_console, explain_crash,
  crash reports, audit log, updates, propose_fix, market versions/search). The bridge already sent
  `structuredContent`; now the shape is declared so a client can validate/act on fields.
- **Protocol negotiation fixed**: the bridge echoes the client's protocol version only when supported,
  otherwise answers with the newest it implements. Removed the `subscriptions: { listen: true }`
  capability that was advertised but never handled (a spec-conformance bug).

### Added — Workflow prompts (Gói B)
- **`prompts/list` + `prompts/get`** expose six ready-made workflows, so a user picks a menu entry
  instead of phrasing the request: `diagnose_server`, `optimize_for_ram`, `explain_last_crash`,
  `set_up_paper_for_players`, `audit_mods`, `safe_modpack_install`. Defined in the new pure
  `src/mcp/prompts.js` (one source; the bridge fetches over HTTP like tools/resources).

### Added — Dynamic resources (Gói C)
- **Resource templates** (`resources/templates/list`): `observer://instance/{id}/status|console|metrics`
  (inspect ONE instance without switching) and `observer://file/{path}` (path-safe file read).
- **Single-source resources**: the static list + templates + URI resolver now live in one module
  `src/mcp/resources.js`; the bridge fetches the list over HTTP instead of carrying a duplicate copy
  (fixes the old bridge.js/server.js drift — the no-dup guard had flagged it).

### Security (MCP audit)
- **`safeTarget` is now fail-CLOSED.** Its outer catch (and the inner fallback) returned the
  string-only target when a `realpathSync` probe threw, silently skipping the symlink re-check. It now
  walks up to the nearest EXISTING ancestor, requires that ancestor's real path to stay inside the
  real root, and returns null when the root itself cannot be resolved. A new file inside a new
  sub-folder under the root still works (the walk stops at the root).
- **`/resource` now goes through the rate limiter AND the per-instance ALS scope.** It used to call
  the tool handler directly, so it bypassed the 60/min bucket (a leaked token could spam the expensive
  diagnosis resource) and read the ACTIVE instance's context even for an `observer://instance/{id}/...`
  template.
- **A missing `Host` header is refused** (was: the loopback guard was skipped when Host was empty).
- **An empty configured token fails closed** in the MCP server, mirroring `remote.js`.

### Changed
- **Lifecycle tools skip confirmation when Auto-allow-write is on.** `start_server`, `stop_server`,
  `force_stop_server`, `safe_restart`, `start_instance`, `stop_instance` and `prepare_and_start` are
  everyday launcher operations, not data loss, so they no longer prompt when the user enabled
  auto-allow-write. Data-destroying tools (`delete_backup`, `restore_backup`, `apply_fix`, ...) STILL
  always confirm.
- `INSTRUCTIONS` sent at initialize now describes prompts + resource templates, so the model knows to
  use them instead of re-polling with tools.
- New `tests/mcp-security-5.test.js` (12 checks) pins the four security fixes + the lifecycle policy.
- New tests: `tests/mcp-surface.test.js` (36 checks: annotations, outputSchema, prompts, templates,
  resolver) + extended `tests/mcp-bridge-stdio.test.js` (18 checks). `npm test` 96 files + E2E 12 green.

## [4.5.0] — 2026-10-10

**Per-instance appearance (accent colour + generated avatar) and a New Server wizard version/Java
correctness pass.** Settings migration v4 -> v5 (adds two per-instance keys; existing instances get
safe defaults).

### Added — Instance appearance
- **Per-instance accent colour.** A persisted `accent` key (`'' | lime | violet | orange | pink |
  blue`; `''` = the brand colour) drives a new `--instance-accent` CSS var used by the rail avatar,
  the active item, the world header and the active chart series. Never recolours the whole app.
- **Generated instance avatar** (`src/renderer/js/00b-instance-art.js`): a deterministic 5x5 mirrored
  identicon SVG (`instanceArt`) tinted with the accent, plus two-letter initials (`instInitials`) and
  a corner status dot. Replaces the bare dot in the rail and the compact dropdown.
- **Settings > Personal > Instance appearance**: a live avatar preview, an accent swatch radiogroup,
  and a **Shuffle avatar art** button. New `--blue` token.
- New IPC **`instances:style`** (`{ id, accent, artSeed }`) validated + clamped in
  `settings.setInstanceStyle`; `renameInstance` and `setInstanceStyle` now share `findInstanceForEdit`
  (no-dup guard). New per-instance key `artSeed` (int, 0 = derive from the name hash).

### Fixed — New Server wizard (software / version / Java)
- **CRITICAL: Forge/NeoForge Java check used a wrong MC mapping.** The inline regex turned a NeoForge
  calendar build (`26.3.0.16`) into the bogus MC id `1.26`, so the Mojang lookup failed and the
  fallback guessed **Java 21** for a 26.x server that needs **Java 25** — a silently-wrong pre-start
  check that let the server crash with an obscure JVM error. `wizard:java-check` now uses the SAME
  `forge-versions.mcFor()` mapping as the wizard's MC-first picker (one source of truth).
- **Purpur**: "Latest" prefers the API's `metadata.current` instead of `versions[last]` (which can be
  a just-published build).
- **Leaf**: `versions[]` is not reliably ordered — sorted numerically, newest first
  (`sortMcVersionsDesc`).
- **Velocity**: it is a proxy, not a Minecraft version, so it now reports **Java 17** explicitly
  (previously no Java row was shown at all).
- **Forge/NeoForge maven** and **Purpur/Leaf APIs**: throw a clear error when the list is empty / the
  shape changed, instead of silently showing an empty picker.
- New helpers `compareMc` / `sortMcVersionsDesc` in `src/main/forge-versions.js`; new tests pin the
  calendar mapping (`26.3.0.16 -> 26.3`) and numeric sort.

### Tests
- `tests/forge-versions.test.js` extended (calendar + sort); `tests/migration-v4.test.js` pins v5 +
  the new appearance defaults. `npm test` 95 files + `npm run test:e2e` 12 green. No settings loss:
  migration v4 -> v5 only ADDS `accent`/`artSeed` with safe defaults.

## [4.4.0] — 2026-10-10

**Remote access gets a web dashboard, plus the remaining remote LOW findings and a stability fix.**
No settings migration.

### Added — Remote web dashboard
- **A real page at `http://127.0.0.1:<port>/`.** Opening the remote address used to show raw JSON
  (`{"ok":false,"error":"unauthorized"}`). The remote server now serves a small, self-contained
  dashboard (`src/remote-ui/`): status, console tail, players (online/whitelist/ban/op), an instance
  picker, and — only when Read-only is OFF — a one-line console command box. Works from a phone over
  Tailscale. 7 locales, DESIGN.md tokens, no framework, no bundler.
- **`GET /ui/config`** (auth'd) reports `readOnly` so the dashboard knows whether to show the command
  box; the server still enforces read-only on `/command`.
- **Safe remote actions: start / stop / restart / kick.** New `POST /action` (body
  `{ action, name?, instance? }`), gated exactly like `/command` — only when Read-only is OFF. It is a
  fixed WHITELIST: an unknown action string is refused, and there is no remote install/delete/edit
  path. The dashboard shows Start/Stop/Restart buttons next to the status and a Kick link on each
  online player.

### Security — remote hardening (the 4.3.0 audit LOW findings)
- **Constant-time token compare.** `remote.js` and `mcp/server.js` now compare tokens with
  `crypto.timingSafeEqual` over SHA-256 digests (shared `validate.tokenEquals`/`bearerToken`) instead
  of `a !== b`, closing a timing side-channel.
- **The remote server is rate-limited** (300 req/min per client IP) — a leaked token can no longer
  hammer it unbounded. The bucket math is a shared `src/main/rate-limit.js` (used by both servers;
  avoids the duplicate block `no-dup.test.js` flags). 300 (not the MCP server's 60) because the web
  dashboard polls several endpoints every few seconds; 60 throttled the GUI itself.
- **500 responses no longer leak `e.message`.** Handler errors are logged server-side (via a new
  `onError` hook) and the client gets a generic `Internal error.`.
- **Allowlist now gates everything, including `/health` and the dashboard assets.** They used to be
  served before the IP-allowlist check (no secret in them, but they bypassed the allowlist). Order is
  now Origin/Host -> IP allowlist -> assets -> token -> rate limit.
- **An empty configured token is fail-closed.** `tokenEquals('', '')` returns true, so a
  `createRemoteServer` built without a token would have authorized any request. The server now refuses
  every request when no token is set (startRemote always mints one; this hardens direct embedding).
- **Origin guard relaxed for same-origin only.** The dashboard's `fetch` POSTs carry an `Origin`;
  a same-origin Origin (host:port matches the Host header) is now allowed, every other Origin is
  still 403. Static assets are served from a fixed, in-memory map — never a path from the request, so
  no traversal is possible.

### Fixed — remote dashboard XSS hardening
- **The dashboard's `esc()` now escapes quotes too.** Player names are interpolated into an HTML
  attribute (`data-kick="..."`); a name containing `"` could break out of it. Low risk (the value
  comes from the user's own whitelist/ops files) but fixed: `"` and `'` are escaped.

### Fixed — settings / remote status UX
- **Remote/MCP status no longer shows OFF right after launch.** `main.js` starts those loopback
  servers after the window loads and does not await them, so the first `settings:get` snapshot could
  race the `listen()` and report `running:false` even though the toggle was ON — you had to press
  Apply to see LIVE. The renderer now re-syncs once the backend has settled (same pattern as the
  existing "Start dead on launch" fix).
- **The Apply dot clears when you revert an edit.** `settingsDirty` latched true on the first change
  and never recomputed, so changing a setting and changing it back still demanded Apply. It is now
  compared against a JSON snapshot of the last-saved form.

### Fixed — stability false positive
- **A manual Stop is no longer counted as an "unstable run".** Three quick Start->Stop cycles used to
  log `Stability: unstable 3 runs in a row - rollback recommended` even with no crash (a user-ended
  run was classified unstable because it lived < 120s). `classifyRun`/`noteExit` now take a `manual`
  flag (outcome `'manual'` neither increments nor resets the streak), and `server-lifecycle.js` passes
  it. The rollback warning is also not re-logged on a manual stop.

### Tests
- New `tests/remote-ui.test.js` (24 checks): static serving, same-origin Origin allowed, cross-origin
  403, no-Origin allowed, traversal refused, read-only gating, `/action` (start + unknown + read-only),
  allowlist gating `/health`+assets, empty-token fail-closed, and a 65-read burst staying under the
  rate limit.
- `tests/stability.test.js` extended with manual-stop cases (24 checks).
- New `src/main/rate-limit.js`.

### Docs
- New `docs/v4.4.0-plan.md` and `docs/release-4.4.0.md`; `docs/remote.md` covers the dashboard +
  actions; README remote section + CONTRIBUTING module list updated.

## [4.3.0] — 2026-10-09

**Security release: remote-access config is now applied live, plus token rotation and reveal.**
No settings migration.

### Security — remote access
- **Config changes now take effect immediately.** Previously `settings:save` only started/stopped the
  remote server on the enable/disable edge; changing **Bind / Allowed IPs / Read-only / Port** while it
  was running left the OLD config in force until an app restart. That meant tightening a setting (e.g.
  turning Read-only on, or removing an IP from the allowlist) appeared to work but did not — the
  server kept accepting `/command` or the removed IP. `settings:save` now detects a remote config
  change and restarts the running server with the new values.
- **First-enable bug fixed.** `saveSettings` now runs BEFORE the remote toggle, so enabling remote for
  the first time starts it the same turn — it used to start only after an app restart (the start path
  read the not-yet-saved `remoteEnabled:false`).
- **Token rotation.** New **Regenerate** button (with a confirm) mints a fresh token and invalidates
  the old one at once; the old flow (editing settings.json by hand) is no longer required.
- **Token reveal/copy.** New `remote:token` IPC + **Reveal** / **Copy** buttons in Settings → Remote
  access, so a user can configure a client without opening settings.json. The token is fetched on
  demand and never stored in renderer state; it is not in the `remoteSnapshot` payload.
- `settings:save` now also returns the live remote status so the UI refreshes right after Save.

### Tests
- New `tests/remote-config-save.test.js` (17 checks): live config apply, read-only enforcement after
  restart, allowlist enforcement, token rotation invalidating the old token, `remote:token`.

## [4.2.0] — 2026-10-08

**Security + correctness release: MCP output hygiene (PII / config secrets), World Map fixes, and
doc accuracy.** No settings migration.

### Security — MCP output hygiene
- **PII (IPv4/IPv6/e-mail) is now scrubbed on EVERY console/log path to an AI client**, not just
  some. `read_server_log` (returned raw `logs/latest.log`, which carries player IPs) and
  `read_crash_report` / `explain_crash` (returned raw crash-report text with system info + paths)
  now pass through `doctor.scrubPII` like `read_console` already did. A new `scrubCrashSummary()`
  wraps the crash summariser so its `description` + `cause[]` are scrubbed at the MCP boundary.
- **Config secrets are masked before leaving the machine.** New `doctor.maskSecrets()` masks the value
  of any `secret` / `token` / `password` / `api-key` line. `get_raw_properties` (velocity.toml,
  which holds `forwarding-secret`) and `get_properties` (`rcon.password` in server.properties) now
  return `[redacted]` for those values. The AI never needs them.
- **`set_property` now validates the value** (`doctor.propertyValueError`): numeric keys are range-
  checked (server-port 0-65535, view-distance 3-32, max-players 1-10000, …) and enum keys
  (difficulty, gamemode) must be a known value — a bad value is refused with a clear message instead
  of being written.
- **MCP rate limit is now per CLIENT, not per tool.** The bridge sends a per-process `x-ob-client`
  id, so two MCP clients no longer share one 60/min bucket. A missing header falls back to the old
  per-tool behaviour.

### Fixed — World Map
- **Player "last seen" time never showed.** `wmVisible()` dropped `seenAt` when building a player
  marker, so the popup's `if(m.seenAt)` branch was dead — you could not tell a fresh position from a
  stale one. Now passed through.
- **Biome fetch did not retry after a failure.** `wmScheduleBiomes` marked a rect as "tried" before
  the async fetch, so a failed/timed-out fetch left that area stuck on the seed-wash until you
  panned away. `lastBiomeRect` is now cleared on failure so the next pan retries.
- **Waypoint with no colour rendered an invisible dot.** External/hand-edited waypoints may omit
  `color`; the renderer now falls back to a neutral swatch.
- **Misplaced handlers.** `onEditorExternal` (editor) and `onIconsUpdate` (player inspector) were
  registered at the bottom of `02-worldmap.js`; moved to the files that own their state
  (`01b-editor.js`, `03-players.js`). No behaviour change.
- **Removed an unused `safeTarget` import** in `src/main/worldmap.js`.

### Changed — docs
- **README** download filenames refreshed to 4.2.0; MCP tool count corrected (75).
- **CONTRIBUTING** module lists updated (`remote.js`, `version-compare.js`, `content-ops.js`,
  `content-updates.js`, `datapack.js`) and the CSS range now ends at `10-dropdown.css`.

### Tests
- New `tests/mcp-pii.test.js` (26 checks): `maskSecrets`, `scrubCrashSummary`, `propertyValueError`,
  `SECRET_KEY_RE`.

## [4.1.0] — 2026-10-07

**Housekeeping release: dead-translation cleanup + a guard so they cannot come back.** No user-facing
feature and no settings migration — the interface is unchanged; this only removes unused translation
strings and adds a test that fails when an unused key is introduced.

### Fixed — server status + controls
- **"Running" was shown while the server was still booting.** The start watchdog flipped
  `starting` -> `running` on a fixed 15s timer, so a heavy modpack (which can boot for minutes)
  was reported as running long before it finished loading. The watchdog is now re-armed on every
  output line and only fires after 15s of QUIET, so the status flips when the server is actually
  idle. The exact `Done (…)!` line still flips it immediately. (`server-lifecycle.js`)
- **New Restart button.** While the server is running the top bar now shows **Restart** instead of
  Force stop; it gracefully stops and relaunches with the current settings. New IPC `server:restart`
  (+ `requestStop()` shared with `server:stop`, a `restartAfterStop` per-instance flag, and 5 new
  i18n keys x7). Force stop is still reachable while starting/stopping (the escape hatch for a hung
  transition).

### Added — Linux packaging
- **AppStream metainfo** (`build/dev.observerlauncher.minecraftservercontrol.metainfo.xml`), shipped
  into the AppImage at `usr/share/metainfo/` via `linux.extraFiles`. Linux app catalogs (AppImageHub,
  GNOME Software, KDE Discover) now show the real description and the two project screenshots instead
  of an auto-captured placeholder. No Windows impact.

### Changed — i18n
- **Removed 49 dead locale keys** from all 7 locales (key count 951 -> 902). A "dead" key is an `en`
  key that no renderer code references (scanned repo-wide: `index.html` + `src/renderer/js/*` and the
  rest of the tree outside `locales/`). They were leftovers from earlier tab redesigns (the old
  Overview stat panel, the pre-grouping Marketplace filter chips, the pre-4.0.0 wizard memory hints,
  etc.). Cosmetic only — no string was showing anywhere.
- **`tests/i18n.test.js` now enforces NO DEAD KEYS.** It scans every `en` key against the renderer
  (HTML + JS) and fails if one is unreferenced. Concatenation-built key families that never appear as
  a quoted literal are whitelisted in the test (`DEAD_DYN`): `mkt.<kind>Type`, `wm.lg.<biome>`,
  `prop.group.<id>`. Adding a new concatenation family means adding it to that whitelist.

> Previously the i18n test only checked the three "positive" directions (missing / extra / duplicate
> keys); this closes the fourth (unused keys) that let ~50 dead strings accumulate unnoticed.

## [4.0.0] — 2026-10-06

**Major GUI/UX redesign + MCP hardening.** v4.0.0 is a visual and UX reset of the whole launcher
(new design system, DESIGN.md) plus the MCP install-safety fixes that landed first.

### Added — design system + redesign (v4.0.0)
- **`DESIGN.md`** — the executable design system: color/type/shape/depth/spacing tokens, a token
  migration map, motion contract, i18n contract, a component catalogue, and per-tab specs.
- **New token layer** in `01-tokens.css`: warm near-black surfaces, an **emerald brand**
  (`--brand #22C55E`, replaced the old cyan identity), soft radii (`--r-xs`..`--r-xl`), an 8px spacing
  scale (`--space-1..10`), depth shadows, `--instance-accent`. Old names kept as aliases during migration.
- **Component catalogue** (`.section`, `.card`, `.badge`, `.entity-card`, `.empty`) in `02-shell.css`;
  buttons/panels restyled to the new tokens.
- **Custom animated dropdown** (`js/00-dropdown.js` + `css/10-dropdown.css`): native `<select>` popups
  are OS-drawn and cannot animate, so selects marked `ol-select` are wrapped in an animated listbox
  that proxies back to the real `<select>` (existing `.value`/`onchange` code unchanged). Applied to
  the Marketplace filters, language, motion level, Java picker and install-version selects.
- **Content tab UX**: `+ Add` / `More` menus (portaled), `{} Edit files` button, a prominent
  "Modpack tools" disclosure, **double-click a file to reveal it in the OS file manager**, and a
  **right-click context menu** (show in folder / update / enable-disable / delete). New IPC `files:reveal`.
- **Marketplace**: Hangar + Spigot plugin **icons** (Spigot icon path fixed), Spigot **author names**
  resolved lazily (search has no author name), Spigot details fetched in the background with a bounded
  concurrency pool + caches so the search stays instant.
- **Editor file-type badges** + a CSS folder icon so the file browser is not a wall of text.
- **Bundled fonts (offline-safe)**: the UI (Manrope) + technical (IBM Plex Mono) fonts now ship inside
  the app — the Google Fonts `@import` is gone and the CSP is `font-src 'self'`. `scripts/fetch-fonts.js`
  copies the woff2 subsets (Latin / Vietnamese / Cyrillic so every locale renders in the real font) and
  generates `assets/fonts/fonts.css` with the correct `@font-face` + unicode-range.

### Changed — redesign
- **Overview**: a dominant "world header" hero (server name + status + one primary action), removed
  the 4-stat panel + quick-actions strip, moved RAM allocation into a collapsed card, connect panel
  auto-opens when the server runs.
- **Players**: roster is a flat entity-card list (round avatars with a green ring when online); the
  always-open "Quick Action" row became a collapsed "Manage by name" disclosure.
- **Performance**: 4 KPI cards merged into one hairline-divided surface; the 2 charts share one
  surface with a vertical divider (no more "card slop").
- **Content / Marketplace / Worlds**: flat sections instead of bordered cards; counts moved into the
  seg / section titles; **Worlds** now uses entity cards for worlds and flat cards for backups (latest
  = brand rail); **Marketplace** removed the redundant active-filter chips + duplicated status line.
- **Settings**: replaced the Basic/Advanced toggle + one long scroll with a **6-category nav**
  (Setup / Personal / Automation / Integrations / **AI** / Advanced) and per-category content. Schedule
  moved to Automation; Updates + JVM to Advanced; tunnel/CurseForge/MCP/Remote to Integrations; the MCP/
  AI controls got their own category. Dropped the
  auto section-numbering and the outer box (box-in-box); active nav item is pure CSS (no fragile JS
  glider); panes animate in on switch.
- **Console / World Map**: recolored the remaining cyan-era rules to the emerald brand; the World Map
  perf note is now a quiet hint, not an alarm.
- **Motion**: a global panel-entrance cascade (each tab's blocks rise in on activation), plus hero
  breathing, folder-open reveals and dropdown/list animations — all token-based, with
  reduced-motion + Lite guards. `color-scheme: dark` set.

### Fixed — MCP (from an external review)
- **MCP installs never wrote their manifest row** (`src/mcp/tools.js`, `tInstallFromMarket`). The
  handler referenced an undefined `item` (it receives `a`), so the `ReferenceError` was swallowed by
  the `catch {}` and `recordManifestEntry` never ran — which silently broke `check_updates` for every
  plugin/mod installed through MCP. Now uses `a` + the resolved `dl` fields.
- **`resolveMarketDownload` no longer installs a mismatched-loader jar.** It used to fall back to
  `byVersion[0] || versions[0]`, so a project with only NeoForge/Fabric builds (e.g. Floodgate)
  silently installed that jar onto a Paper/Purpur server. When the registry reports loaders and none
  matches the server's family, it now throws a clear `No <kind> build matches this server's loader`
  error instead of guessing. Datapack/modpack keep the old fallback.
- **Spigot search icons were broken** — Spiget returns `icon.url` as a root-relative path with no
  leading slash, so the old `spigotmc.org` + url produced `...orgdata/...` (404). Now prefixed
  correctly (verified against the live API via `scripts/spigot-probe.js`).

### Added — MCP
- **`install_from_market` refuses unsafe installs by default**: a loader/Minecraft mismatch
  (`versionMatchesServer`) and a version OLDER than what is installed (via the new
  `src/main/version-compare.js`, natural digit-aware compare). `force:true` / `allowDowngrade:true`
  override. Both refusals name the reason.
- **`search_marketplace` gained a `loader` param** so a search can be pinned to neoforge/forge/
  fabric/quilt instead of the loose kind group.
- **New pure module `src/main/version-compare.js`** (`compareVersions`, `isComparableVersion`).
- **New IPC `files:reveal`** (used by the Content tab's double-click / context menu).

### Changed — MCP
- **MCP write tools return a LEAN result by default** — `install_from_market`, `delete_content` and
  `toggle_content` used to return the full `serverFiles()` snapshot (~15k chars), which blew an AI
  client's context on every write. They now return only what changed; pass `verbose:true` for the old
  full snapshot. The GUI path (`market:install`) is unchanged.

> The **Settings tab, the Player Inspector and the new-server wizard / modals** ARE all redesigned
> (see the sections below and above).

### Changed — New Server wizard + modals
- **Step 2 (Software) regrouped**: the flat list of 10 server types is now four labelled groups
  (Start here / Plugin servers / Modded servers / Proxy) with a hint bar. Each card gained an **ⓘ
  info popover** explaining what the software is, who it is for, and an **"Open the official page"**
  link (papermc.io, neoforged.net, …) so nobody has to search the web to tell Leaf from Purloin.
- **i18n gaps fixed**: several wizard step 2/3/5 strings were hardcoded English; now translated in
  all 7 locales.
- **Onboarding + small modals** re-tokenized to the new design (soft radii, surface tokens, no
  hardcoded whites, no hover-lift).
- Removed a large amount of dead wizard CSS left over from the pre-2.2.0 wizard.

### Fixed — audit pass (v4.0.0)
- **Remote API was unreachable when bound to `0.0.0.0`.** The Host-header guard exact-matched the bind
  value, but a real client sends `Host: <its actual IP>`, never `0.0.0.0` — so every request 403'd. A
  wildcard bind now accepts any IP-literal Host (still rejects hostnames, which is what DNS-rebinding
  uses). +2 regression tests.
- **The Minecraft version picker was empty for Vanilla / Spigot.** The Mojang v2 manifest labels each
  entry with `type` ('release'/'snapshot'), NOT `version_type`, so the filter returned an empty list
  and every typed version read as invalid — while the Java check (a different call) still said
  'verified'. Both branches now read `type` and fail loudly if the manifest shape changes again.
- **A Settings warning** now appears when Remote access is enabled on a non-loopback bind with an empty
  IP allowlist (token-only protection).
- **Wizard version chips** no longer replay their entrance animation on every filter keystroke (it read
  as 'loading' jitter); the stagger runs only when a fresh list loads.

### Changed — Settings (second pass)
- **Integrations** split into two labelled groups — **Share your server** (Internet tunnel, Remote
  access) and **Connect tools** (CurseForge) — with the power-user fields (Playit path, allowed IPs,
  port, bind) folded into an "Advanced" disclosure, so the pane reads as a few calm switches.
- **MCP / AI got its own category** in the Settings nav (now: Setup, Personal, Automation,
  Integrations, **AI**, Advanced). The pane explains, in plain steps, how to connect an AI client
  (the exact JSON config is shown in-app and copyable) and lists the three permission tiers
  (read / write / destructive), so a newcomer and a power user both see what an assistant may do.
- **RAM + JVM arguments moved back onto the Overview** as one collapsing "Memory & JVM" panel, where
  they are launch-critical and easy to find; the Overview is the control hub again.
- **Updates** is now a flat card with a "check on startup" toggle and a right-aligned Check button.
- **Unsaved-changes feedback**: editing any setting shows a labelled "Unsaved changes" pill next to a
  **pulsing** Apply button, so the save action is impossible to miss.
- Collapsed disclosures (advanced folds, Schedule) are now clearly tappable bars; a stray header
  margin that pinned "Enable scheduler" to the corner was fixed.

### Added — Player Inspector rework
- The inspector is now **five tabs**: **Overview** (profile + equipment + active effects),
  **Inventory** (hotbar, main inventory and ender chest, each searchable/sortable), **Stats**,
  **Live actions** and **Saved data (edit)**.
- **Stats** — blocks mined, distance walked, playtime, deaths, kills and more, read straight from the
  world save (no server command needed).
- **Active effects** — the player's current potion/status effects with level and remaining time.
- **Teleport** — send an online player to any X/Y/Z from the Live tab.
- The header shows role badges (OP / whitelist / banned) and the player's coordinates at a glance.
- Item grids are text-only by design and now share one renderer, so hotbar / inventory / ender chest
  behave identically; native OS checkboxes and sort dropdowns were replaced with the app's animated,
  themed controls.

## [3.3.0] — 2026-10-03

**Feature release: remote access + full content lifecycle + world-map performance.** Adds a
loopback remote API (check on a server from another device, no port forwarding), turns plugin/mod/
datapack management into a complete lifecycle (check for updates, update, enable/disable) across both
the GUI and MCP, adds datapack tooling, and cuts World Map pan lag. No settings migration (schema v4).

### Added — Remote access (Track A)
- **A loopback-only remote API** (`src/main/remote.js`) so you can check on a running server from
  another device — your phone, a laptop — without opening a router port. Off by default. A
  long-lived bearer token (stored encrypted at rest via safeStorage) + a per-IP allowlist guard every
  request; the only endpoints are read-ish (`/status`, `/console`, `/players`, `/instances`) plus a
  single `/command` action that is BLOCKED while read-only (the default). **Never** exposes install
  or delete. New `GET /health` (unauthenticated liveness). `?instance=<id>` (and `instance` in the
  `/command` body) targets a specific server; omitted -> the active one.
- **Tailscale-friendly**: docs describe `tailscale serve` (keeps the loopback bind, adds HTTPS) or a
  direct Bind to the tailnet IP. The app never opens a port or ships TLS itself.
- **Settings panel** (Remote access): enable, read-only toggle, allowed IPs (exact / `a.b.c.*` /
  CIDR / IPv6), port, bind address, and the addresses to copy. 17 new i18n keys x7 locales.
- `remoteBind`/`remotePort` are validated on save (`isSafeIp`, port 0..65535) so a bad value shows a
  clear error instead of failing silently at listen() time.

### Added — Content lifecycle (Track B)
- **Update flow**: `check_updates` (read) compares the install manifest against the registry and
  reports newer builds; `update_content` (write, one confirm per batch) installs them, backing up the
  replaced file. The GUI Content tab now shows each file's version and an **Update** button, plus a
  "Check updates" action and a count badge.
- **Enable / disable**: `toggle_content` (write) renames `<name>.jar` <-> `<name>.jar.disabled` so a
  plugin/mod/datapack can be turned off without deleting it. GUI button per row (strikethrough when
  disabled). Disabled files still appear in the list so they can be re-enabled.
- **Manifest v2**: installs now record `projectId`, `versionId`, `gameVersion` and the display
  `version` (from Modrinth/Hangar/CurseForge) so an update can be traced. `update_content` accepts an
  optional `version` to also move a mod to a new Minecraft version. `check_updates` reports Spigot
  items as `manual` (Spigot has no version API).
- **Datapack tooling**: `.mcfunction` and `.snbt` are now editable; `extract_datapack` (write) unzips
  a `.zip` datapack into a folder (zip-slip guarded, flattens a single wrapper folder);
  `validate_datapack` (read) checks `pack.mcmeta` `pack_format` against the server's Minecraft version
  so a mismatch is caught before start (unknown versions report `unknown`, never a wrong 'ok').
- **AI edits are recoverable**: `write_file`/`edit_file` now copy the previous file into
  `observerlauncher-content-backups/` (bounded) before overwriting, matching what `player:save` and
  `update_content` already did.
- **Folder datapacks are visible + deletable** (were invisible: the listing only matched `.zip`/
  `.jar`, and delete used `unlinkSync` which throws on a directory).

### Changed — World Map performance
- Terrain colours are cached (bounded, dim-keyed) instead of re-computed per cell every frame, and
  same-colour cells are drawn as a single horizontal run (far fewer canvas calls) -> smoother panning.
- The overview minimap redraws at most every 400ms (was every frame) and samples large worlds.
- Biome/colour caches are released when you leave the World Map tab, cutting renderer memory.

### Changed — other polish
- The auto-poll sends the (expensive) TPS command with change-detection: every tick while TPS is
  unknown or below 19.5, otherwise every 3rd tick. `list` still runs every 5s.
- Removed ~67 dead locale keys (cosmetic).

### Security / hardening
- Remote `/command` validates through the shared `validate.isSafeConsoleCommand` (single line, max
  2000 chars), and rejects browser-shaped requests (Origin/Host guard) like the MCP server does. The
  MCP `send_console_command` tool now uses the same single validator instead of an inline copy.
- update/delete/command content actions refuse while the server is running (a running server locks
  its jars on Windows).

### Notes
- **No settings migration** — schema stays v4 (remote keys are plain global defaults).
- New MCP tools: `check_updates`, `update_content`, `toggle_content`, `validate_datapack`,
  `extract_datapack` (all added to both the live registry and the offline `STATIC_TOOLS`).

## [3.2.5] — 2026-10-02

**Patch release: bug fixes + polish.** No new features. Fixes multi-instance UI leaks, a real
world-map biome bug, hardens CI, and cleans up duplicated code.

### Fixed — multi-instance
- **Removing the ACTIVE instance could corrupt another instance's state.** `instances:remove` ran its
  post-remove runtime writes inside the ALS scope of the DELETED instance, so `ctx.currentServerPath`
  recreated a ghost entry and the new active instance never got its folder/watcher. Now wraps the work
  in `ctx.runInInstance(newActiveId, ...)` (same fix `instances:switch` got in 2.2.0).
- **Removing a RUNNING instance could orphan its server process.** The guard was renderer-only and only
  for the active instance, so a BACKGROUND running instance could be removed -> its `serverProcess`
  handle was lost -> orphaned Java. The backend now refuses to remove an instance whose
  `serverStatus !== 'stopped'`.
- **Duplicate instance names.** `addInstance` now auto-suffixes ('Creative' -> 'Creative (2)') instead
  of allowing two instances with the same display name.
- **Switching instance left the OLD instance's views on screen.** The Content editor kept the previous
  instance's open file (Save would then write it into the NEW instance's folder), and the properties
  panel kept the old config. New `resetInstanceViews()` closes the editor, reloads properties, and
  reloads the World Map when its tab is active.

### Fixed — World Map
- **The End rendered with overworld colours.** `readBiomes()` trusted the biome palette of ANY chunk;
  a chunk still mid-generation (status `minecraft:structure_starts` or similar) ships a PLACEHOLDER
  `minecraft:plains` palette. On a real End world 128/400 chunks were still `structure_starts`, so the
  map drew overworld colours. `readBiomes` now reads biome data only from `minecraft:full` chunks
  (matching `scanExploredChunks`); extracted a pure `biomeFromChunk()` + regression test.
- **Biome colour leaks across dimensions.** Colour/biome caches are now keyed by dimension
  (`dim:cx,cz`) and fetched results stored under the dim captured at fetch time, so a late reply for
  one dimension can never paint another.

### Changed — performance
- **World map pan/zoom** is rAF-coalesced (one draw per frame instead of hundreds).
- **Terrain fill** skips redundant `ctx.fillStyle` sets.
- **`wm.biomes`** and the colour cache are LRU-capped (no unbounded growth while panning).
- **`scanExploredChunks`** caches by region-file signature (name+mtime+size) so the 45s live refresh
  does not re-read every region file.
- **Shared helpers extracted** to `00-core.js`: `rafCoalesce()`, `lruSet()` (used by editor + worldmap).

### Added — polish
- World Map: zoom +/- buttons and a 'Fit spawn' button; Pointer Events (`touch-action:none`) so touch
  and pen pan/inspect work.

### Fixed — CI
- **Boot-smoke flake:** a transient PaperMC 503 used to FAIL the Linux boot jobs. `scripts/paper-fetch.js`
  retries with backoff and SKIPs (exit 0) on a real outage; a 404/bad version still fails.
- **Docker CI:** the workflow builds the generated image and requires `src/headless.js` inside it, so
  the 3.1.0 'missing npm ci' crash-loop class can never regress. Also required `npm ci` before
  `observer docker create` (the CLI loads every feature module at require time).
- **Release workflow:** one tag = one workflow again. The standalone modpack-publish workflow raced
  `release.yml` and published a release with no installers; its artifact job is now folded into
  `release.yml` (attach-only).
- Boot-smoke pins Paper '26.2' + JDK 25 (MC 26.1+ requires Java 25).

### Changed — code health (dedup)
- **`tests/no-dup.test.js` upgraded:** scans `src/` + `scripts/`, reports ALL hits per file, and adds a
  cross-file check (6+ identical lines in 2+ files). It found 9 real cross-file duplicates:
  `LOADER_FAMILY` (now imported from server-compat.js), 6 shared smoke-harness blocks (extracted to
  `scripts/boot-harness.js`), and 2 composition-root register blocks (allowlisted - by design).

### Fixed — docs
- **CHANGELOG 2.2.0:** removed a `run.bat` Java note that was duplicated 6 times.

## [3.2.0] — 2026-09-29

### Added — modpack CI/CD (static verify)
- **`modpack.json` manifest schema + static verifier** (`src/main/modpack-manifest.js`, PURE). Validates the
  manifest shape and cross-checks it against a target server using the EXISTING pure helpers
  (`modpack-plan.js` + `server-compat.js`): schema errors, HARD loader/MC rejects, item-vs-item
  conflicts, plan warnings, and missing declared jar dependencies. No network, no Electron — CI can run
  it before anything is downloaded.
- **Network resolution** (`src/main/modpack-resolve.js`, NEW): turns a manifest into RESOLVED items by
  reusing the marketplace resolver (`resolveMarketDownload`) - the SAME code the GUI install and the MCP
  `install_from_market` tool use. The per-item resolver is injectable, so tests run offline.
- **`observer modpack verify <modpack.json>`** CLI command (local, no backend boot). By default it
  RESOLVES each item over the network; `--resolved <file>` supplies a pre-resolved array, `--offline`
  forces schema-only, `--server <mc/loader>` pins the target, `--strict` fails on a warning, `--json`
  for scripts. An item that cannot be resolved is a FAILURE (never a silent pass).
- **`observer modpack build <file> --out <dir>`** (`src/main/modpack-build.js`) — assembles a resolved
  pack into a server folder, reusing the existing download + hash-verify + SSRF-guard + manifest-entry
  code paths (`planBuild` is pure; `buildPack` takes an injectable download/verify so tests run offline).
  Refuses to build when resolution had errors.
- **`scripts/modpack-boot-smoke.js`** — a Linux-gated end-to-end check: build a pack into a real server
  folder, download a Paper jar, boot headless, wait for `Done (`, stop. Runs in a GATED CI job
  (workflow_dispatch / nightly / PR label `e2e`) — not on every PR (a real boot needs ~1-2 GB + ~60s).
- **Persistent run-stability + auto-rollback decision** (`src/main/stability.js`): records per-instance
  run start/end to `stability.json` (separate from settings.json), classifies a run stable/unstable, and
  recommends a rollback after N unstable runs in a row. Wired into the server lifecycle (guarded).
- **`.github/workflows/modpack-ci.yml`** — runs `modpack verify --strict` on every PR/push that touches
  a `modpack.json` or the verifier; the boot-smoke job is gated.
- **Modpack publish (D3)** — `scripts/modpack-publish.js` builds every `modpack.json` into a
  distributable `.tar.gz` (a hand-rolled tar writer, so no `zip`/`tar` CLI dependency). A
  `modpack-artifact` job in `.github/workflows/release.yml` ATTACHES the archives to the tag's GitHub
  Release (via `gh release upload` — attach only, never create/publish, so the installer draft stays a
  draft). Runs locally too: `node scripts/modpack-publish.js --out dist`.
- **`examples/modpack.json`** — a real, resolvable example manifest (Paper + LuckPerms + ViaVersion)
  used to exercise verify/build/publish end to end.
- **`.github/workflows/docker.yml`** — builds the GENERATED Docker image on every PR/push and requires
  `src/headless.js` inside it, so the 3.1.0 "missing `npm ci` → MODULE_NOT_FOUND" class of bug can
  never regress silently (it passed unit tests because node_modules existed on the host).
- **`tests/no-dup.test.js`** — a source-level duplicate guard: fails when the same CSS (selector, body)
  or a 4+ line JS block appears twice in one `src/` file. Caught and helped remove 7 real copy-paste
  duplicates (see Changed below).

### Changed — code health (dedup)
- **Removed copy-paste duplication in the renderer CSS.** The toast inline-action block
  (`#toast{display:flex}` + `.toast-action` + `:hover` + `:active`) was repeated **7 times** in
  `09-pulse.css`; the `2.2.0` breadcrumb/back-chip block (`.nsw2-crumb` + `.version-chip.version-back`)
  was repeated **4 times** in `07-polish.css`; `.stat-ram dd` was declared twice in `03-overview.css`.
  All are pure duplicate rules (identical text), so rendering is unchanged.
- **De-duplicated the per-instance teardown in `src/main/server-lifecycle.js`.** The same 11-line
  block (clear `serverProcess`/`monitoredPid`/`previousCpu`/`waitingForDone`/`currentSoftware`, clear
  the poll + done-watchdog timers, reset `live`, set status stopped, push) was copied into BOTH the
  process `'error'` and `'exit'` handlers. Extracted a local `teardown()` closure so the two paths
  cannot drift; behaviour is identical.
- **Seven more copy-paste blocks extracted into shared helpers** (found by the new `tests/no-dup.test.js`
  guard, all behaviour-identical): `collectJavaPids()` for the /proc + ps BFS walks
  (`platform/linux.js`), `readChunkRaw()` for the sync/async chunk readers (`worldmap.js`),
  `stripInstanceKeys()` (`settings.js`), `resolveEditableTarget()` for `tWriteFile`/`tEditFile`
  (`mcp/tools.js`), `refreshFromState()` (`renderer/js/08-shell.js`), `resetLiveToStopped()`
  (`server-lifecycle.js`), and `requestGracefulStop()` for `tStopServer`/`tStopInstance` (`mcp/tools.js`).

### Removed — dead i18n keys
- Dropped two keys that no code referenced (verified: zero `t('...')` call sites outside the locale
  files, and no dynamic key building): `toast.copiedCmd` (its text was a copy of `conn.fwCopiedLinux`,
  which IS used) and `toast.runInTerminal`. Removed from all 7 locales — key count 889 -> 887.

## [3.1.0] — 2026-09-29

### Added — Docker
- **`observer docker create`** generates a runnable Docker setup (Dockerfile + docker-compose.yml +
  .dockerignore + a short README) for a chosen server type. `src/main/docker.js` is a PURE generator
  (strings only) so it is unit-testable without a Docker daemon.
- The image bakes `eclipse-temurin:<n>-jre` (the in-container Java auto-installer is bypassed), copies
  the app, runs `node src/headless.js`, `EXPOSE`s the port, and healthchecks cheaply (a PID-1 liveness
  check — NOT a second CLI/backend). compose mounts `./server` and `./data` (via `OBSERVER_DATA_DIR=/data`,
  `OBSERVER_SERVER_DIR=/server`), maps the port and sets `restart: unless-stopped`.
- **Container-aware shutdown:** `src/headless.js` catches `SIGTERM`/`SIGINT`, gracefully stops the
  server (up to 15s, then force-kills the process tree so the container can exit), then the tunnel and
  MCP, and only then exits. A second signal exits immediately. Because the launcher is PID 1 in a
  container, this is what stops the JVM from being orphaned instead of saved.
- `observer set-folder <path>` — set the active instance's server folder from the CLI (the GUI
  equivalent; MCP forbids `serverPath` by design, so headless/Docker needs this). `docs/docker.md`.

### Fixed — Docker (v3.1.0 review)
- **The generated image did not install runtime dependencies.** `.dockerignore` excludes
  `node_modules`, but `players.js` requires `prismarine-nbt` — so the container crash-looped with
  `MODULE_NOT_FOUND` on boot. The Dockerfile now copies `package*.json` and runs `npm ci --omit=dev`
  before copying the source (also better layer caching). Guarded by a test.
- **A fresh container had no server folder and no way to set one.** The server folder is a volume
  (`/server`) but an empty data dir has no `serverPath`, and neither the CLI nor MCP could set it, so
  the launcher reported "no folder". Headless now auto-adopts `OBSERVER_SERVER_DIR` (or `/server` when
  it exists) and persists it; `compose` sets `OBSERVER_SERVER_DIR=/server`; a new `observer set-folder`
  command sets it explicitly.
- **Healthcheck no longer boots a second backend every 30s** — it now checks that the PID-1 headless
  process is alive (`/proc/1/cmdline`), which is cheap.
- **`observer start` now runs in the foreground.** The JVM is a child of the CLI process, so exiting
  immediately would orphan the server (and, since `stop()` became async in 3.1.0, the old `finally`
  could tear down a server it had just started). In program mode `start` stays attached to the
  terminal, forwards Ctrl+C/SIGTERM to a graceful stop, and returns if the server process exits on its
  own; tests still return immediately.
- **`observer set-folder` honours `--instance` and is audited.** It wrote to the ACTIVE instance
  regardless of `--instance` (same class as the CLI `--instance` bug), and changing the server root
  was not recorded. It now resolves the target instance (`saveSettingsFor`) and writes to the audit log.
- **The modpack overrides-confirm step is shared, not duplicated.** `.mrpack` import had an inline
  copy of the `copyOverridesWithConfirm` logic used by the CurseForge path; both now call the one
  helper.
- `tests/docker.test.js` (28 checks: option normalisation, Dockerfile/compose/dockerignore contract,
  `npm ci`, auto-adopt env, cheap healthcheck, CLI write-out).

### Fixed
- **CLI `--instance` was ignored.** `observer <cmd> --instance <id>` documented the flag but every
  command ran against the ACTIVE instance — `tool.handler()` reads per-instance state via
  AsyncLocalStorage, and the CLI never entered the target instance's scope. Now it resolves the id
  (unknown -> exit 2) and runs the handler inside `ctx.runInInstance(id, ...)`, exactly like
  `callTool`.
- **CLI write/destroy actions were not audited.** The CLI bypasses `callTool`, so it also bypassed
  `auditLog` — `read_audit_log` after `observer stop`/`install` showed nothing. The CLI now writes
  write/destroy results to the audit log.

### Changed
- **CLI output is more useful.** `install` prints the installed file/version, `backup` the created
  file, `start`/`stop` the resulting status, `players` the online count, instead of a bare `ok`.
  (`--json` is unchanged.)
- **`dataDir()` ensures the folder exists.** A non-existent `OBSERVER_DATA_DIR` (typo / unmounted
  volume / Docker bind not created) now fails at the first write instead of later with a confusing
  ENOENT; the per-platform default is created too. Memoized so the hot path pays no extra fs call.

## [3.0.0] — 2026-09-28

**Headline: the launcher goes headless — a CLI, a no-window entry point, and MCP that runs without
Electron.** 3.0.0 makes the SAME backend (and the SAME 70 MCP tools) run under plain `node`, so an AI
or a script can drive a server with no window at all. It is NOT a rewrite: the GUI is unchanged and
shares every line of backend code with the new headless mode. **Linux support is now officially
verified on a real Linux kernel** (unit + E2E + a real server boot in CI) — closing a gap that had
stood since the Linux build first shipped. Docker, CI/CD and remote management are deferred to 3.1.0
/ 3.2.0 / 3.3.0 (they stack on top of this core).

### Added — headless core
- **`src/main/data-dir.js`** — `dataDir()` = `OBSERVER_DATA_DIR` env || Electron `userData` || a
  per-platform default; `tempDir()` = the OS temp dir. Replaces every direct `app.getPath(...)` so
  the backend no longer requires Electron at require-time.
- **`src/main/ipc-shim.js`** — a fake `ipcMain` (`handle`/`on`) + `invoke`/`emit`/`listChannels`,
  so the feature modules register unchanged without Electron. Reproduces `main.js`'s AsyncLocalStorage
  pinning so multi-instance state cannot leak headless.
- **`src/headless.js`** — the no-window entry point: `createHeadless` + `initHeadless` + `start`/`stop`.
  Registers every feature module via the shim, runs backend-only init (Java detect, folder watcher,
  metrics, auto-backup, scheduler), and starts the MCP server when enabled. NO window, NO auto-updater,
  NO `tex://` protocol, NO single-instance lock. `SIGTERM`/`SIGINT` stop the tunnel + MCP cleanly.
- **`src/cli.js`** — the `observer` command: `status`, `players`, `logs`, `start`, `stop`, `backup`,
  `doctor`, `list`, `install`, `templates`, `init --template <id>`. `--json` for scripting,
  `--instance <id>` to target one server. Wired as `bin.observer` in `package.json`.
- **`src/main/templates.js`** — three server templates (`survival-5`, `creative-build`,
  `modded-performance`) and a PURE `templatePlan()` that resolves a template into an ordered plan of
  existing-tool calls (no new low-level code).
- **Unauthenticated `GET /health`** on the MCP loopback server (liveness + version only; `/tools` and
  `/rpc` still require the per-launch bearer token). Needed by a container healthcheck (3.1.0).

### Changed
- **MCP audit log is now JSONL and ROTATES** (`mcp-audit.log.1`/`.2`/`.3`, keep 3) instead of being
  deleted wholesale at 256 KB — write/destroy history now survives the cap, and `read_audit_log`
  parses it structurally across the rotation set.
- **Headless confirm policy** is explicit: `ctx.confirmMode` = `gui` (default) | `auto-deny` |
  `allowlist`. Headless defaults to `auto-deny` (env `OBSERVER_CONFIRM_MODE` / `OBSERVER_CONFIRM_ALLOW`),
  so write/destroy tools are refused deliberately and audited — never by the accident of a missing
  GUI bridge.

### Security
- **Marketplace downloads are now hash-verified.** The registries (Modrinth, CurseForge, Hangar)
  publish a file hash for every download, but the install paths fetched the jar and used it WITHOUT
  checking — a compromised CDN or a MITM could serve a trojaned `.jar` that then runs on the user's
  server. `market:install`, the MCP `install_from_market` tool and `.mrpack` import now verify the
  downloaded file against the registry's hash (sha512/sha256/sha1/md5) and DELETE it on a mismatch. A
  source that publishes no hash still installs (verification is skipped, never blocks). New helper
  `verifyFileHash` in `fs-utils.js` + `tests/hash-verify.test.js`.
- **Backup/archive extraction now refuses an unlistable archive.** The zip-slip guard listed archive
  entries first and, when the format could not be listed, fell through and extracted anyway — the one
  path where the guard could be bypassed. `restoreBackup` and `extractArchive` (Linux) now REFUSE an
  archive they cannot read/verify instead of extracting blind.
- **Fixed: mods installed from the GUI landed in `plugins/`.** `market:install` did not accept the
  `mod`/`neoforge` kind, so a mod jar was written to `plugins/` where the mod loader never loads it
  (the MCP path was already correct). Now every mod loader maps to `mods/`.

### Fixed
- The backend no longer throws at require-time under plain Node (top-level `const { app } =
  require('electron')` removed from settings, runtime-state, textures, modpacks, settings-handlers,
  content-handlers, tunnel, mcp/server, mcp/tools). GUI dependencies (dialog/shell/net/BrowserWindow)
  moved to lazy requires inside GUI-only paths.

### Tests
- `tests/linux-boot.test.js` — real Linux boot coverage: spawns a java process and exercises
  `findJavaDescendant` / `getProcessInfo` / `getProcessMetrics` + a real zip backup round-trip (gated
  on Linux; CI installs temurin JDK 21 + zip/unzip). Now STRICT under CI: a missing tool is a failure,
  not a silent skip.
- `tests/data-dir.test.js`, `tests/ipc-shim.test.js`, `tests/headless.test.js`,
  `tests/headless-confirm.test.js`, `tests/headless-guard.test.js`, `tests/cli.test.js`,
  `tests/mcp-health.test.js`, `tests/mcp-audit.test.js`, `tests/templates.test.js`.
- **`tests/headless-guard.test.js`** is a RATCHET: it fails the build if a top-level
  `require('electron')` or an `app.getPath('userData'|'temp')` reappears outside `data-dir.js`.
- `npm test` green (68 files).

### Linux — now officially verified (end of a long-standing gap)
- **Linux support is no longer "code-analysed only".** For a long time the launcher shipped a Linux
  build that was developed and reasoned about on Windows but never actually *run* on a real Linux
  kernel — the README said so plainly ("has not been verified on real hardware"). 3.0.0 closes that.
- Every push and pull request now runs `npm test` **and** the Electron E2E suite on `ubuntu-latest`
  (real Linux, real kernel). Added in 3.0.0: `tests/linux-boot.test.js` boots a real java process and
  exercises the `/proc` walk, process metrics and a real zip backup round-trip.
- **`scripts/linux-full-boot.js` + the `linux-boot` CI job** go further: they download a real Paper
  server, boot it headless, wait for the server's own `Done (` line, stop it, and assert no process
  is left behind. This is the end-to-end Linux boot that was the last unverified foundation piece.
- The README's Linux notes were corrected from "unverified" to "CI-verified on a real Linux kernel".

### Notes
- Settings schema stays v4 — 3.0.0 adds NO new settings field, so no migration is needed.
- The GUI is unchanged: same windows, same IPC channels, same visual design.
- Docker -> 3.1.0, modpack CI/CD -> 3.2.0, remote management -> 3.3.0 (outlined in
  `docs/v3.0.0-plan.md`).

## [2.6.0] — 2026-09-27

**Headline: a UX-polish release — no GUI changes, only behaviour and feedback.** Every async
action now guards against double-clicks, every modal traps and restores keyboard focus, each tab
remembers its scroll position, and destructive list actions offer a one-click Undo. Raw backend
errors are mapped to readable, localized messages. No layout, component or visual change.

### Added — shared interaction helpers (src/renderer/js/00-core.js)
- **`withBusy(btn, fn)`** — disables a trigger + sets `aria-busy` for the duration of an async
  action, restores it in a `finally` (so a thrown error never leaves a button stuck disabled), and
  swallows a second click while one is in flight. Applied to Start/Stop/Force-stop, Save settings,
  Save RAM, Apply properties, Create backup, Check update + Download, Start tunnel, and the player
  row actions (op/whitelist/ban/kick).
- **`trapFocus(root)` / `releaseFocus()`** — Tab/Shift+Tab cycle inside the open modal and focus
  returns to the element that opened it. Wired into confirm, prompt, install, player-inspector,
  onboarding and the new-server wizard modals.
- **`friendlyError(msg)`** — maps raw errno/network strings (ETIMEDOUT, ENOSPC, EACCES, EBUSY,
  checksum, ENOENT, …) to short localized sentences; falls back to the original text. Used by
  saveSettings, chooseFolder and saveProperties.
- **`toast(message, kind, action)`** — optional `{label, fn}` action renders an inline button
  (CSS `.toast-action`) and extends the toast lifetime to ~5.2s. First use: Undo after removing an
  instance (re-adds the same folder as an instance; the folder on disk is never touched).

### Changed — keyboard & state continuity
- **Roster keyboard nav** (03-players.js): `.player-row` are focusable (`tabindex=0`, `role=listitem`)
  and ArrowUp/ArrowDown move focus between rows, matching the rail nav.
- **KPI "?" bubbles** (00-core.js): `role=button` + `tabindex=0`; Enter/Space opens, Escape closes.
- **Per-tab scroll memory** (08-shell.js `switchTab`): the scroll position of `.workspace main` is
  saved per tab and restored on return (console is exempt — it keeps its own auto-tail).
- **Paging lands at the top** of fresh results — Marketplace and Players pagination now
  `scrollIntoView` the results container instead of leaving the user at the bottom of the previous page.
- **TPS readout tweens** (08-shell.js `onMetrics`) like CPU/RAM instead of snapping, so all metric
  values settle together.

### Fixed
- Double-clicking an async trigger (Start, Stop, Save, Create backup, row actions, …) fired the
  action twice; the second call is now swallowed while the first is in flight.
- Modals let Tab escape to the page behind the overlay; focus is now trapped and restored.
- Raw backend error strings leaked to toasts in Settings / Properties / folder pick; now mapped to
  localized text.

### i18n
- 8 new keys × 7 locales: `inst.removed`, `toast.undo`, `toast.errNetwork`, `toast.errDisk`,
  `toast.errPermission`, `toast.errBusy`, `toast.errChecksum`, `toast.errNotFound`. Totals: 7 locales
  × 889 keys, no missing/extra/duplicate.

### Verified
- `npm test` green (58 files), `npm run test:e2e` green (12/12). Motion ratchet untouched (helpers
  use `var(--dur-*)` only; no new literal durations).

## [2.5.0] — 2026-09-26

**Headline: two-way MCP + Autonomous Doctor, and the project moves to Apache-2.0.** The AI
integration used to be one-directional (the AI calls a tool, the app answers). It is now
two-directional: the AI can SUBSCRIBE to live resources (metrics, console tail, players,
instances) and get pushed updates, and a new `propose_fix` / `apply_fix` pair turns the Server
Doctor from a diagnostician into a repair planner - it proposes a structured fix plan (port
change, missing mod dep, RAM tuning, crash-loop rollback) that the user confirms before anything
runs. License changed MIT -> Apache-2.0 (adds an explicit patent grant + retaliation clause; MIT
has neither).

### Added — MCP two-way resources + subscribe (E1/E2)
- **4 new dynamic resources** exposed by `resourceForUri` (src/mcp/server.js) and advertised in
  `STATIC_RESOURCES` (bridge.js): `observer://metrics/history`, `observer://console/tail`,
  `observer://world/players`, `observer://instances`. Each maps to an existing read tool.
- **`resources/subscribe` / `resources/unsubscribe`** in bridge.js. The bridge polls the subscribed
  resource every 5s and emits `notifications/resources/updated` when the body hash changes, so an
  AI client reacts to changes instead of polling. Capabilities now advertise `subscribe: true` +
  `subscriptions.listen: true`. INSTRUCTIONS updated.

### Added — Autonomous Server Doctor (E3/E4)
- **NEW `src/mcp/repair.js`** (pure, testable): `detectCrashLoop` (>=3 crash-reports in 1h),
  `detectRamPressure` (steady climb = leak, high avg = pressure), `proposeRepair(facts)` ->
  structured plan of `{action, risk, reason, args}`. Actions: `change_port`, `install_dependency`,
  `tune_performance`, `restore_backup`.
- **`propose_fix` (read)** gathers facts (diagnose + port + mod compat + crash loop + RAM trend)
  and returns the plan - changes NOTHING.
- **`apply_fix` (destroy)** executes the approved plan by routing each action to the existing tool
  handlers (set_property / search+install_from_market / restore_backup), so every guard still
  applies. Always confirmed.
- Tool count 68 -> 70. bridge.js STATIC_TOOLS synced (drift guard passes).

### Changed — License MIT -> Apache-2.0
- `LICENSE` rewritten as the Apache License 2.0 (keeps the ObserverLauncher disclaimer at the end);
  new `NOTICE` file with copyright + third-party attribution. `package.json` + `package-lock.json`
  license fields -> `Apache-2.0`; README badge + License section updated. `build.files` now bundles
  `LICENSE` + `NOTICE` into the installer (Apache 2.0 requires distribution of both).

### Changed — polish / cleanup
- **MCP confirm dialog** now shows a short human summary of the tool args (e.g. "Install X (mod)",
  "3 fix(es)", "install X, change_port") instead of a raw JSON dump; falls back to truncated JSON.
  4 i18n keys (mcp.sumInstall/sumAssemble/sumFixes/detail) x7.
- **Removed dead `#miniChart` references** from 07-overview.js + 08-shell.js (the Overview chart
  panel was removed in 1.1.0; the calls were guarded no-ops).

### Fixed — autonomous Doctor could not install a mod it proposed (found by a live MCP test)
- **A run-together modId does not match Modrinth full-text search.** The Doctor only knows the
  modId from jar metadata (e.g. `alexsmobs`), but Modrinth's search returns 0 hits for it while
  `Alex Mobs` works. `apply_fix` therefore reported "No mod found" for a dependency the Doctor had
  correctly detected.
- **New `candidateQueries()` + `pickBestMatch()` in src/mcp/repair.js (pure, tested).** A query is
  expanded into variants (raw, hyphen/space swapped, plural split) and the pooled hits are SCORED;
  the install only proceeds on an exact/normalised match. Two equal candidates -> **ambiguous**, so
  it returns the candidate list instead of blindly installing the top hit (the old code used
  `items[0]`, which could pick an unrelated mod).
- **New `findMarketProject(query, {loader})` in src/main/marketplace.js** ties it together: direct
  `/v2/project/{slug}` lookup first (catches slug-only projects), then variant searches, then the
  scored pick. `apply_fix` INSTALL_DEPENDENCY uses it and reports candidates on ambiguity.

### Fixed — marketplace loader search (same live test)
- **A generic `kind:'mod'` marketplace search fell through to the PLUGIN loader group**, so a mod
  lookup matched nothing. `loaderGroups` in marketplace.js now has a `mod` key (forge/neoforge/
  fabric/quilt union). The `mod` branch uses `explicit || loaderGroups[kind] || loaderGroups.plugin`
  (the `explicit` loader-pin variable was computed but never used before).
- **`apply_fix` pins the install to the server's real loader** (`detectServerTarget`), so a
  NeoForge server cannot get a Forge-only build.

### Fixed — transient registry fetch failures
- **`json()` (src/main/http.js) now retries GETs** with a short backoff (3 attempts, 400/1200 ms).
  A live test observed 2/5 Modrinth calls fail with a transient `fetch failed`. A 4xx is a real
  answer and is never retried; POSTs (CurseForge file-id lookup) are not retried blindly.

### Fixed — auto-update could fail to install while a server was running
- **`app:quit-install` called `quitAndInstall()` directly.** That triggers the app quit -> `before-quit`,
  but `setupQuitHandler` `preventDefault()`s that event while a server is running (to let the world
  save), which can leave the NSIS installer half-triggered and the update unapplied. The handler now
  STOPS the server first (RCON/stdin `stop`), waits up to 30s for the process to exit, force-kills if
  it hangs, THEN calls `quitAndInstall()` with a clean quit path.

### Tests
- NEW `tests/repair.test.js` (40 asserts). `tests/mcp-tools.test.js` +7 asserts (doctor tools +
  marketplace loader regression guards). `npm test` = 58 files PASS; i18n 7x881 clean.

## [2.4.0] — 2026-09-26

**Headline: performance + telemetry polish.** Two long-standing issues a real user hit while
running a NeoForge modpack server: the launcher burned ~17% CPU even when the server was idle, and
the in-app Performance tab showed **0% CPU / 0 MB** for a `run.bat` (jar-less) server because it was
measuring `cmd.exe` instead of the JVM. TPS/MSPT also stayed blank on NeoForge (which rejects
`forge tps`). All three are fixed.

### Fixed — launcher CPU burned by per-second PowerShell spawns (critical)
- **Every metrics tick (1x/s) spawned a fresh `powershell.exe`.** Startup is ~50-120ms of CPU +
  a console-window host, so an idle app showed ~17% CPU. New `src/main/platform/ps-host.js` runs
  **ONE long-lived PowerShell** (a stdin REPL verified to stream line-by-line) shared by all metric
  queries; per-call startup is paid once. Falls back to the one-shot path if the host cannot start.
- **`findJavaDescendant` enumerated EVERY process** each call; now walks only the root pid's
  descendants, one level at a time. (src/main/platform/win32.js)
- `backgroundThrottling` enabled so a hidden window's renderer timers are throttled. (app-lifecycle.js)

### Fixed — Performance showed 0% CPU / 0 MB for a run.bat server
- **A `run.bat` server's root pid is `cmd.exe`, not `java`.** The sampler used to fall back to the
  root pid after two misses, reporting cmd.exe's near-zero numbers forever. It now measures the root
  pid ONLY when that pid is itself java; otherwise it keeps resolving the JVM.
  (src/main/server-metrics.js)

### Fixed — TPS/MSPT blank on NeoForge
- **NeoForge rejects `forge tps`**, so the poll was disabled and TPS stayed empty even with Spark
  installed. When the native tps command is rejected, the launcher now uses **`spark tps`**.
  Spark presence is detected in `mods/`/`plugins/`. (src/main/server-poll.js, server-lifecycle.js)
- **Spark prints TPS / tick-durations as a HEADER line then a VALUES line**, which the single-line
  parser never saw. `parseServerLine` now remembers the header (per-instance WeakMap) and reads the
  next line's numbers (`TPS from last...` -> tps, `Tick durations...` -> mspt median).
  (src/main/server-files.js)
- **`spark tps` output spammed the console** (`[spark-worker-pool-...]` lines). The auto-poll
  suppress filter now also hides Spark's TPS / tick-duration / CPU-usage lines. (server-lifecycle.js)

### Tests
- New `tests/ps-host.test.js` (8 asserts). `npm test` = 56 files PASS; arch ctx covers `sparkAvailable`.

## [2.3.0] — 2026-09-25

**Headline: the MCP modpack tools now stop the wrong-loader / missing-dependency crash chain before
it starts.** An AI building a modpack over MCP used to get a clean-looking plan that then crashed the
server (a Forge mod on NeoForge, a wrong-MC build, or a required dependency the registry never
published — e.g. Kotlin for Forge). Plan/assemble now hard-filter by the server's real loader + MC,
read each mod's own metadata for required deps, and explain_crash reads the server log for the exact
missing mod. Plus two new tools (`check_mod_compat`, `read_crash_report`) and marketplace/diagnostic
polish.

### Fixed — wrong-loader / wrong-MC installs (critical)
- **The modpack planner only WARNED on a loader/MC mismatch, so bad versions still installed.**
  `plan_modpack` + `assemble_modpack` now hard-reject a resolved version whose loader/MC does not
  match the server (`filterPlan` + `versionMatchesServer`); the plan lists them under `rejected`, and
  assemble skips them (reporting `blocked`) unless `force:true`. (src/mcp/modpack-plan.js,
  src/mcp/tools.js)
- **Root cause: the server target was detected from the jar NAME only.** A jar-less NeoForge/Forge
  `run.bat` server resolved to `{ mc: null, loader: 'vanilla' }`, so the loader filter was a no-op.
  New `detectServerTarget()` reads `libraries/` (via `detectForgeMcVersion`) for the real loader + MC.
  (src/main/server-compat.js)
- **`search_marketplace` could return a Forge/Fabric build for a NeoForge search** (it relaxed the
  loader facet). Added a `loader` param that pins the loader and does NOT relax.
  (src/main/marketplace.js, src/mcp/tools.js)

### Fixed — missing transitive dependencies
- **Dependencies that are not on the registry were invisible.** After a version resolves, its jar is
  inspected (`META-INF/neoforge.mods.toml` / `mods.toml` / `fabric.mod.json`) for REQUIRED
  dependencies and checked against the plan/folder; missing ones are returned as `missing_deps`.
  (src/main/jar-read.js, src/main/mod-metadata.js, src/mcp/tools.js)
- **New tool `check_mod_compat`:** pre-start scan of `mods/` for wrong-loader jars, client-only mods,
  and missing required dependencies (reads each jar once via `openJar`).

### Fixed — crash diagnosis missed the real cause
- **`explain_crash` said "No associated exception found" while the cause was in `latest.log`.** It now
  also scans the log tail for `Missing or unsupported mandatory dependencies` and
  `Skipping jar … is for Minecraft Forge`, returning concrete `missingDeps` / `skippedJars` and
  raising confidence to `high`. (src/mcp/doctor.js — `scanLogForMissingDeps`, src/mcp/tools.js)
- **New tool `read_crash_report`:** read a crash-report from the server folder (the general
  `read_file` is rooted at the project, not the server).

### Changed — client/server environment model
- **A single 4-bucket env model** (`client-only` | `server-only` | `both` | `unknown`) normalizes
  Modrinth's `env` (`client`/`server`: required|optional|unsupported) and Fabric's
  `environment` (client|server|*). `list_content` annotates each mod with `env` + `serverUsable`.
- **Removed a WRONG env heuristic:** v2.3.0 derived `env` from NeoForge/Forge `displayTest`, but that
  field only controls the client/server version-mismatch warning — it is NOT a side marker. NeoForge
  now leaves `env` to Modrinth metadata. (src/main/mod-metadata.js `normalizeEnv`)
- **`search_marketplace` env was always null:** the Modrinth search API returns `client_side` /
  `server_side`, not `env`. Now mapped through `normalizeEnv`. (src/main/marketplace.js)
- **`list_content` / `check_mod_compat` env for NeoForge jars:** a NeoForge jar has no static side
  field, so env is now also read from `observerlauncher-manifest.json` (the Modrinth env recorded at
  install time). Manifest entries now carry `env`. (src/mcp/tools.js, src/main/marketplace.js)
- **`kotlinforforge` (and similar) had no `loader`:** its jar uses a non-standard layout, so no
  descriptor was readable. `loaderFromFilename` derives the loader from the file name as a last
  resort, and such a guessed loader is flagged (`loaderGuessed`) so it is NOT treated as an
  authoritative mismatch (a Forge-named jar can run on NeoForge). (src/main/mod-metadata.js,
  src/mcp/tools.js)
- **NeoForge env hint restored (carefully):** dropping `displayTest` entirely was too aggressive —
  it is a WEAK side hint and the only signal for a NeoForge jar not installed via the Marketplace.
  `classifyJar` now stores it as `envHint` (NOT authoritative `env`), and env priority is
  metadata > Modrinth manifest > `envHint` (each `list_content` row carries `envSource`).
  (src/main/mod-metadata.js, src/mcp/tools.js)

### Changed — polish
- **`search_marketplace` timeout** raised 15s -> 25s (parallel searches could time out); `json()`
  accepts an optional timeout. (src/main/http.js)
- **`list_content`** annotates each mod with its declared `loader` and a `loaderMismatch` flag.
- **`check_performance`** says "metrics warming up — retry in a few seconds" instead of a silent
  `tps: null` right after start.

### Fixed — follow-up bugs found in MCP testing (same release)
- **`check_mod_compat` false positive on mods whose descriptor is unreadable** (e.g. Kotlin for Forge
  ships `kotlinforforge-5.12.0-all.jar`): modId came back null, so an INSTALLED mod was reported as
  missing. `classifyJar` now derives the mod id from the FILE NAME as a last resort
  (`modIdFromFilename`), so present-set matching still works. (src/main/mod-metadata.js)
- **Soft/optional dependencies were reported as required** (modernfix -> JEI, noisium -> biox).
  `parseTomlDependencies` now respects `type = "optional"` (mandatory derived from type), and
  `missingDependencies` skips optional deps. (src/main/mod-metadata.js, src/mcp/modpack-plan.js)
- **`read_crash_report` returned confidence `medium` with no mods** for an FML report whose cause was
  only in `logs/latest.log`. It now always scans the log tail (like `explain_crash`) and merges
  `missing` / `fromLog`, raising confidence to `high`. (src/mcp/tools.js)
- **`type = "incompatible"` deps were treated as missing** (Noisium declares `biox` as INCOMPATIBLE —
  "crashes world gen" — yet it was reported as a missing required dependency). The parser now reads
  the 4 relation types (required/optional/discouraged/incompatible) and keeps the `reason`;
  `missingDependencies` skips incompatible, and new `conflictingDependencies` reports an incompatible
  mod that IS installed under `conflicts`. (src/main/mod-metadata.js, src/mcp/modpack-plan.js,
  src/mcp/tools.js)

### Tests
- New `tests/server-compat.test.js` (15 asserts), `tests/jar-metadata.test.js` (21). Extended
  `mcp-modpack-plan` (filterPlan/missingDependencies) and `mcp-doctor` (scanLogForMissingDeps).
  `npm test` = 55 files PASS; i18n 7x877 clean; STATIC_TOOLS drift guard passes.

## [2.2.0] — 2026-09-24

**Headline: the Create-server wizard was reworked end to end, and the multi-instance folder bug is
fixed.** This release fixes a serious bug where creating a new server could check/download into a
DIFFERENT instance's folder, plus download failures (Paper/Folia "no stable build", NeoForge wrong
version), Java version handling, and a console-spam bug. Plan + progress: docs/v2.2.0-plan.md.

### Fixed — multi-instance folder leak (critical)
- **The wizard could target the wrong instance's folder.** After `instanceAdd` + `instanceSwitch`,
  `getSettings()` still read `serverPath` from the previous instance's DOM input, so `saveSettings`
  overwrote the NEW instance with the OLD instance's path — the wizard then reported the old server's
  jar (e.g. `purpur-26.2.jar`) for an empty new folder. FIX: the wizard forces `serverPath: nsw.folder`
  when saving; `wizard:create` also takes an explicit `instance` id and runs inside
  `runInInstance(id)`, and `instances:switch` re-enters the target instance's ALS scope before
  touching `ctx.currentServerPath`/watchers/java. (src/renderer/js/12-wizard.js,
  src/main/wizard.js, src/main/settings-handlers.js)
- **Failed creates left orphan instances** ("a pile of McMod instances"). The instance is added
  before `wizard:create`; on failure it is now removed (a cancel keeps it).

### Fixed — server download
- **Paper/Folia "no stable build" failure.** The wizard defaulted to the newest version, which
  PaperMC often ships only as ALPHA/BETA right after a release, so "Latest" failed. `papermc.js` now
  walks the newest versions for the newest STABLE build (`resolveStableVersion`) and the error names
  it. Verified live: paper -> 26.2-83, folia -> 26.1.2-6.
- **NeoForge installed a beta for the wrong Minecraft.** Maven `<latest>` is a `-beta`, and the list
  spans every MC (1700+). The version step now defaults to the newest NON-prerelease and annotates
  each entry with its MC + stable flag (src/main/forge-versions.js).
- **Forge/NeoForge installer hardening (P1e):** the downloaded installer is rejected if it is
  implausibly small (<4 KB), and a failed installer now reports a short tail of its output instead of
  a bare exit code.

### Added — Wizard GUI/UX rewrite (Phase 2)
- **Card-based software picker:** a responsive 2-column grid, each card = icon + name + tag + one-line
  description + a requirements pill (Git/JDK/installer); Vanilla carries a **Recommended** badge.
- **MC-first version step for Forge/NeoForge:** pick the Minecraft version first, then a build for that
  line (newest stable first, beta tagged). A **back button** returns to the MC list (the old picker was
  a dead end). The MC labels are now real (`1.21.1`, not `21`).
- **Version chips** mark/dim non-stable versions (Paper/Folia ALPHA, NeoForge beta).
- **Review step** shows the download source, the Java the server needs, and warns when the local Java
  is too old.
- **Download state** shows speed (EMA) + ETA + Cancel.
- **Actionable errors** (`nswFriendlyError`): network, checksum, Git, JDK, folder-not-empty, disk, and
  "no stable build" (which jumps back to the version step).
- **MCP confirm dialog** now names the target instance; `assemble_modpack` returns plan-level warnings.

### Fixed — Java version handling
- **Auto-install picked the wrong Java.** It always installed Java >= 21, so old servers (1.16.5-
  need Java 8) got Java 21 and could not start. It now installs the LTS the jar needs (8/11/17/21/25),
  and is allowed to install when the detected Java is the WRONG version (older OR newer) — e.g. switch
  Java 25 -> 21 for a 1.21.1 server.
- **Java for a jar-less server (NeoForge/Forge run.bat).** A server launched via `run.bat` has no
  runnable jar, so the requirement was unknown and auto-install defaulted to Java 21 — wrong for old
  Forge (1.16.5 needs Java 8). The launcher now reads the target Minecraft version from the server's
  `libraries/` tree (`net/neoforged/neoforge/<ver>` or `net/minecraftforge/forge/<mc>-<ver>`) and
  resolves the exact Java. (src/main/server-java.js, used by files:get / settings:get / instance
  snapshot / server:files / start validation / MCP status+diagnose)
- **Overview shows Java need vs detected** ("needs Java 21, have 25") with a warning when Java is
  newer than an old server can use.

### Fixed — MCP confirm dialog lost its buttons (GUI/UX)
- **A long MCP confirmation dialog pushed Allow/Deny off-screen.** `assemble_modpack` (and any
  tool with a big `args` payload) rendered the whole JSON body inside `.confirm-modal`, which had
  no height cap; the overlay is a centered grid with no scroll, so the modal was clipped and the
  action row was unreachable. The modal is now a height-capped flex column where only the body
  scrolls, so the head and the Allow/Deny buttons stay pinned and always visible.
  (src/renderer/css/06-modals.css)

### Fixed — console spam
- **`forge tps` spam.** Some NeoForge builds reject `forge tps`, so the 5s poll printed "Unknown or
  incomplete command" forever. Those replies are now suppressed, and a per-instance `tpsUnsupported`
  flag stops the tps poll entirely after the server rejects it.

### Fixed — instance rename crash
- **`prompt() is not supported`.** `renameInstancePrompt` used `window.prompt`, unsupported in
  Electron's sandboxed renderer. Replaced with an in-app `promptDialog()`.

### Tests
- New tests/forge-versions.test.js (17 asserts). src/main/forge-versions.js extracted (pure mcFor/
  isPrerelease/annotateVersions). npm test = 52 files.

## [2.1.0] — 2026-09-24

**Headline: MCP modpack intelligence.** An AI client can now assemble a whole modpack - search,
resolve versions, check item-vs-item and item-vs-server compatibility, follow dependencies, and
install the batch in one confirmed action - instead of installing one file at a time. Rides along:
secrets encrypted at rest, rule-based crash classification, port-holder diagnosis, and test debt.
Plan + progress: docs/v2.1.0-plan.md.

### Added — modpack planner/assembler (MCP)
- **`plan_modpack` now detects item-vs-ITEM conflicts** (`planConflicts` in src/mcp/modpack-plan.js):
  the same project planned at two different versions, two projects writing the same file, and Modrinth
  `incompatible` relations. The per-item check only compared an item against the SERVER before; two
  items could still clash with each other. Returned as `conflicts[]`.
- **`plan_modpack` flags already-installed content** (`alreadyInstalled` per item + a top-level count),
  so an AI can skip a re-install instead of overwriting a file the user already has.
- **Plan-level warnings** (`planWarnings`): a Fabric/Quilt server with mods but no Fabric API
  (`fabricApiMissing`), a proxy config present (`proxy`), and a per-mod Java requirement that exceeds
  the server's Java (`java`) - each a stable code the AI can act on.
- **Install a modpack from the registry.** `install_from_market` accepts `kind: 'modpack'` - it
  downloads the `.mrpack` and runs the SAME `importMrpackFromPath` the GUI uses (files + overrides),
  instead of requiring a manual download. New read tool **`search_modpacks`** (Modrinth).
- **`list_market_versions` is multi-source** (Modrinth + Hangar + CurseForge) via a shared
  `listMarketVersions()` in src/main/marketplace.js - was Modrinth-only. Pick an exact `versionId`
  before installing.
- **`assemble_modpack` preflight + undo aid.** It resolves every item first and returns
  `preflight.totalBytes` (+ `over500MB`) before downloading, and records `createdFiles` so a partial
  failure can be undone with a follow-up `delete_content` (the user still approves).
- **Dependency follow depth raised 2 -> 3** (required Modrinth deps), keeping the seen-set cycle guard
  and the `capPlan` budget.
- `resolveMarketDownload` / `listMarketVersions` now also return `size` (non-breaking).
- bridge.js `STATIC_TOOLS` + `search_modpacks` (drift guard passes). Tests: tests/mcp-modpack-plan.test.js.

### Security — secrets encrypted at rest
- New **src/main/secrets.js**: secrets are stored as `safe:<base64>` (Electron `safeStorage` - DPAPI /
  libsecret / Keychain) or `plain:<value>` when no keyring is available. `settings.js` wraps every
  secret on write and unwraps on read; applied to `curseforgeApiKey` and per-instance `rconPassword`.
- No new migration version: wrapping is idempotent and backward compatible (a legacy value with no
  prefix is read as plaintext). A `safe:` value that cannot be decrypted returns empty rather than
  leaking ciphertext as a password. Tests: tests/settings-secrets.test.js.

### Added — diagnostics
- **Crash classifier** (`doctor.classifyCrash`): maps a crash report to a category an AI can act on -
  out-of-memory, java-version, mixin-conflict, mod-dependency, port-conflict, corrupt-jar (or unknown) -
  with a confidence and concrete hints. `explain_crash` now returns it as `classification`.
- **Port-holder diagnosis** (`check_port`): when a port is busy, reports whether ANOTHER
  ObserverLauncher instance holds it vs an unknown process, and suggests the next free port.
- **PII scrub now covers IPv6** (and IPv4 octets are range-checked, so `999.1.1.1` is left alone),
  while still leaving a log timestamp like `12:34:56` untouched. `select_instance` description warns
  that it switches the user's GUI (prefer a per-call `instance:` or `get_instance_snapshot` to read).

### Changed — polish
- **MCP confirm dialog names the target instance.** The write/destroy confirmation now shows which
  server the tool will act on (resolved before the dialog, not after), so a multi-instance user does
  not have to read the raw JSON args to find out. New i18n key `mcp.targetInstance` (7 locales).
- **`assemble_modpack` returns plan-level warnings** (Fabric API missing / proxy / Java) in its report,
  the same helper `plan_modpack` uses, so the install result is self-contained.

### Tests
- New tests/mcp-modpack-plan.test.js (planner/conflict/warning helpers), tests/settings-secrets.test.js,
  tests/server-properties.test.js (the `buildPropertiesContent` security choke point: in-place edits,
  CRLF, newline-injection and prototype-pollution rejection). i18n dynamic-key coverage and the
  metrics-tick assertion were verified already-present.

### Notes
- `detectServerCompat` (modpacks.js) is deliberately NOT merged with `detectSoftware`
  (server-files.js): the former is finer (splits forge/neoforge + fabric/quilt) for modpack compat,
  the latter returns the coarse group the UI wants. The `.mrpack` build path is already shared.
- Deferred to 2.2.0: verify the Linux build on real hardware, the Electron 37 EOL upgrade, and
  auto-update code-signing.

## [2.0.0] — 2026-09-23

**Headline: multi-instance management.** Single-server -> manage N servers, each with
its own folder, Java runtime, RCON, schedule, backups and public tunnel. Work was phased
(A foundation -> B UI -> C hardening). Plan + progress: docs/v2.0.0-plan.md. With a single
instance the app behaves as before (lists and gates stay hidden).

### Security — Playit agent integrity (Phase C item 12)
- `installPlayitAgent` now verifies the downloaded agent before use: the SHA-256 is taken from the
  release's `asset.digest` (GitHub publishes it with the API response — always current, never stale),
  falling back to a pinned hash table (`PLAYIT_PINNED_SHA256`, v1.0.10) when no digest is present. A
  mismatch deletes the file and refuses to install. `sha256File` streams the hash (no full-file buffer).
- Authenticode: Windows-only `Get-AuthenticodeSignature` status is LOGGED (not enforced) — the agent
  may legitimately be unsigned, so a hard failure would break the install.
- **Fixed:** `pickPlayitAsset` used a plain `.find()`, so on Windows it selected
  `playit-windows-x86_64-signed.msi` (listed first) over `playit-windows-x86_64.exe` and saved the MSI
  as `playit.exe` — the agent would never run. Now installer/archive packages (.msi/.apk/.deb/...) are
  deprioritised in favour of a runnable binary. Tests: tests/tunnel.test.js (32 asserts).
- Hash source note: the GitHub API is anonymous rate-limited, but the release page's
  `expanded_assets` fragment returns the same `sha256:` digests — how the pinned table was captured.

### Fixed — MCP multi-instance correctness + agent workflow
- **Settings/schedule tools now honour the `instance` arg.** `get_settings`/`set_setting`/`get_schedule`/
  `set_schedule` used `loadSettings()`/`saveSettings()`, which always resolve the ACTIVE instance, so
  targeting another instance read the wrong server and — worse — `set_setting` WROTE to the active one.
  New `settings.saveSettingsFor(id, flat)` writes a SPECIFIC instance (global keys stay top-level);
  the tools read via `loadSettingsFor(ctx.inst())`. Omitted instance = active (backward compatible).
- **`kick_player` / `stop_server` / `stop_instance` now route through `sendConsoleCommand`** (RCON-first,
  stdin fallback) instead of writing `ctx.serverProcess.stdin` directly — the old path silently failed
  for an RCON-attached or adopted server (stdin stub is null).
- Removed dead `loadSettings()` in `get_status`.
### Added — `get_instance_snapshot` MCP tool (workflow)
- Read ANY instance's full state (status, console tail, live metrics, java, files) WITHOUT making it
  active — so an AI can inspect/compare a background server without flipping the user's GUI. Mirrors the
  IPC `instances:snapshot`. bridge.js INSTRUCTIONS + STATIC_TOOLS updated. Tests: tests/mcp-instance-settings.test.js (48 files).

### Fixed — Players tab flicker while the console was busy
- The server folder watcher rescanned on every write while the server was running. A live server
  writes logs/ and world/ constantly, so `fs.watch` fired nonstop; each rescan pushed `server:files`
  -> `refreshUI()` -> a full rebuild of the Players (and Content) lists, which replayed their stagger
  animation and looked like flicker. The watcher now rescans only while the server is fully stopped
  (those mid-run writes never change what `serverFiles()` reports anyway).
- `renderPlayers()` gained a signature guard: if the page content is unchanged it leaves the DOM
  alone instead of rebuilding innerHTML (which restarted the row animation). The signature includes
  the locale, filter, search, page and each row's state.

### Fixed — Player inspector width + text clipping
- The inspector modal is `class="modal wide player-modal"`. `.modal.wide` (specificity 0,2,0) in
  06-modals.css beat `.player-modal` (0,1,0) in 07-polish.css, so the width stayed at 720px and the
  two-column body squeezed its content. The rule now matches the specificity
  (`.modal.wide.player-modal`) and the modal opens at 1120px.
- The dimension line and the readout values used `white-space:nowrap` + ellipsis, which truncated
  `minecraft:overworld` to `overwor...`. Both now wrap (`overflow-wrap:anywhere`).

### Changed — README rewrite (2.0.0)
- Rewrote README.md from scratch: shorter, denser, no filler. Removed the marketing tone, the
  "What is this?" essay, and repeated superlatives. Added a multi-instance section (the 2.0.0
  headline) and updated the FAQ entry that wrongly said settings are shared one-set-only.

### Changed — micro-interactions (UI polish, option A)
- Added an understated motion layer (end of `css/09-pulse.css`) for surfaces that used to snap:
  form controls (input/select/textarea) now ease border/shadow on hover+focus; filter chips,
  interactive rows/cards (player/backup/world/diag/file), icon/row/copy buttons, step chips and
  badges, progress bars, and command-bar buttons get a quiet colour/border hand-off. No hover
  lifts or scale beyond the existing press rule; every duration uses `var(--dur-*)`, so the
  motion-tokens ratchet stays at 124 and the global reduced-motion kill still applies.
- Accordions (`<details>`) now animate open/close via `::details-content` + `interpolate-size:
  allow-keywords` (progressive — falls back to instant on older engines); scrollbars gained a
  hover-emphasis thumb + transparent track/corner.

### Added — Tunnel overview (Q2)
- Settings > Advanced gains a **Tunnel overview** table: one row per instance with its
  status dot, name and public Playit address (or a "no address yet" hint) plus an
  **Open dashboard** button. Pure renderer — `listInstances()` now also returns the
  per-instance `tunnelAddress`/`autoTunnel`, so no new IPC channel. Hidden with a single
  instance, so the one-server screen is unchanged. i18n tun.ov* (7 locales, 837 keys).

### Added — process identity helper (M1, orphan-cleanup prereq)
- `platform.getProcessInfo(pid)` -> `{ alive, name, startTimeMs }` or `null`
  (win32.js + linux.js). Windows: `Get-CimInstance Win32_Process` Name +
  CreationDate->epoch-ms. Linux: `/proc/<pid>/stat` (state, starttime field 22) +
  `/proc/stat btime`; a zombie (`Z`) reports not-alive. The creation time is the
  PID-REUSE guard for orphan cleanup (never kill a recycled pid). Tests:
  tests/process-info.test.js.

### Added — settings schema v4 (M2, multi-instance store)
- Settings move from flat single-server to `{ global..., instances:[],
  activeInstanceId }`. `migrations.js` v3->v4 moves the per-instance keys
  (serverPath, javaPath, memoryMin/Max, jvmArgs, autoRestart*, autoBackupMinutes,
  backupRetention, schedule*, autoTunnel, tunnelAddress) into `instances[0]`
  (id `default`, name = basename). Global keys stay top-level. Empty serverPath ->
  `instances: []`.
- **Data-loss trap closed.** `loadSettings()` now backs up `settings.json` ->
  `settings.v3.bak.json` BEFORE migrating, and on a migration throw returns the
  ORIGINAL settings (legacy code returned full defaults, which would silently wipe
  a user's config). A store written by a NEWER app is not downgraded (version gate
  + warning). Root cause note: migrate() runs inside try/catch in loadSettings.
- **Flat-view shim** (`flattenActive`/`nestInstances`): `loadSettings()` still
  returns the flat shape and `saveSettings()` re-nests, so the ~26 existing
  callers (settings-handlers, wizard, tunnel, mcp/tools) needed NO change. Tests:
  tests/migration-v4.test.js (35 asserts).

### Added — persistent process identity (M3)
- New `src/main/runtime-state.js`: per-instance `{ pid, processStartedAt,
  serverPath }` in `userData/runtime.json` (kept separate from settings.json so the
  settings:save rewrite cannot race/lose it). `server-lifecycle.js` records it on
  spawn (start-time refined from getProcessInfo) and clears it on error/exit.
  This is what makes orphan cleanup possible after an app crash. Tests:
  tests/runtime-state.test.js.

### Added — instance context foundation (M4a)
- `context.js` gains `instances: Map`, `activeInstanceId`, and an
  `AsyncLocalStorage`-backed `ctx.inst()` / `ctx.runInInstance(id, fn)` /
  `ctx.seedInstances()`. `settings.js` gains `loadSettingsStore()` (nested store, for
  seeding) while `loadSettings()` stays flat. Why: instance id travels WITH the async
  call chain, so concurrent handlers cannot race a global mutation. Tests:
  tests/instance-context.test.js (ALS isolation across interleaved chains).

### Changed — per-instance ctx accessors + choke-point wrapping (M4b)
- Every per-instance `ctx` field (`currentServerPath`, `serverProcess`,
  `consoleBuffer`, `live`, `metricsHistory`, `currentSoftware`, restart/backup/
  scheduler timers, `buildProcess`, `wizardAbort`, content/editor watchers, ...) is now
  a getter/setter over the CURRENT instance's state object (`instState()`), so call-sites
  keep plain property syntax while `ctx.inst()` (AsyncLocalStorage) routes each read/write
  to the right instance. Single source of truth: `INST_FIELDS` + `freshInstState()`.
- `serverStatus` / `javaInfo` / tunnel / mcp stay GLOBAL for now (serverStatus is deferred
  to its own careful step because `setServerStatus` feeds it).
- `ctx.seedInstances()` now MERGES instead of replacing the instances Map, so runtime
  fields survive a settings-driven re-seed (previously a re-seed would wipe live state).
- Choke points wrapped in `ctx.runInInstance(activeInstanceId, ...)`: the MCP `callTool`
  handler (src/mcp/server.js) and every IPC handler (src/main.js routes a thin `ipcMain`
  proxy that only rewrites `handle`). Stops an instance switch mid-await from leaking
  state across concurrent calls. Tests: tests/arch-ctx-accessors.test.js (static guard +
  accessor + ALS isolation).

### Changed — per-instance event gate (M5)
- `context.js` `send()` now gates four channels (`server:metrics`, `server:live`,
  `server:files`, `server:log`): a push is dropped unless `ctx.inst()` equals the
  active instance, so N background instances no longer cost N× IPC + N× renderer
  redraws for a view nobody is looking at. Background instances still SAMPLE (metrics
  history keeps filling).
- `server:state` is NOT gated (the rail status dot must reflect a background crash/stop).
  `server:log` error lines (`type:'error'` or ERROR/Exception text) BYPASS the gate so a
  background crash still reaches the rail badge; all other lines are gated. `appendLog`
  stamps `instanceId` on every line. Non-gated channels (`app:*`, `tunnel:*`, `market:*`,
  ...) are unchanged. Tests: tests/instance-event-gate.test.js.
- NOTE: the renderer-side switch snapshot (`getInstanceSnapshot(id)` on instance switch)
  belongs to the Phase B UI and is not built yet; this is the backend half.

### Added — multi-instance backend + rail list (Phase B, B1+B2)
- B1 (backend CRUD): `settings.js` gains `listInstances/addInstance/switchInstance/
  renameInstance/removeInstance` (id = 4 random bytes hex; add refuses a folder already
  used by another instance; remove never touches the folder on disk). New IPC
  `instances:list/add/switch/remove/rename` + preload bridge; `settings:get` now returns
  `instances[]` + `activeInstanceId`. Every mutation re-seeds ctx. Tests:
  tests/instance-crud.test.js (30).
- B2 (rail): `.instance-list` between the brand and the nav (items use `.inst-item` +
  data-instance, NOT `.nav-item`/data-tab, so switchTab + keyboard nav are untouched).
  Renderer `renderInstanceList()` (called from refreshUI) + `switchInstance(id)` re-pulls
  the snapshot. List stays hidden with a single instance, so first-run UI is unchanged.
  i18n nav.instances/addInstance + inst.* (7 locales). CSS uses var(--dur-fast) (motion
  ratchet).
- B3 (add/remove/rename UI): the wizard is now the "Add instance" flow — 5 steps, step 1
  picks the folder, and Review CREATES A NEW INSTANCE (fresh id, made active) for that
  folder before running the download (never overwrites the active instance's settings).
  The rail's "+ Add instance" and the onboarding/welcome "Create a new server" buttons
  open it. Each rail row has rename (prompt) + remove (confirm, refuses while running,
  never deletes the folder) icon buttons. i18n nsw.folder*/railFolder + inst.removeConfirm/
  stopFirst (820 keys).
- B4 (switch scope): `settings:get` also returns the active instance's `metricsHistory`.
  On switch the renderer repaints the console from the new instance's buffer
  (`repaintConsole`) and rebuilds the chart ring (`rebuildSamples`). The non-gated
  `server:state` is now tracked per instance (`state.instanceStatus`) so a background
  instance's crash/stop updates its rail dot WITHOUT flipping the active view.
- B5 (concurrent start + RAM budget): `ctx.serverStatus`, `waitingForDone` and
  `runtimeInstanceId` are now PER-INSTANCE (the last two were a module-level `let`). Every
  server-process callback (error/stdout/stderr/exit + the two timers) is wrapped in
  `ctx.runInInstance(instId, ...)` so a background server's events can never read or write the
  active instance's state. Starting instance B while A runs is now allowed. New
  `platform.getTotalMemoryMB()` + `checkRamBudget()`: sums memoryMax of running instances +
  the new one vs total RAM — blocks >100%, logs a warning >80%. Tests:
  tests/instance-start.test.js. NOTE: the metrics sampler is still a single global loop bound
  to the active instance, so a BACKGROUND instance's metrics are not sampled yet (Phase C).

### Hardened — Phase C (13/14/15/17)
- 13: `doctor.js` console analysis now has a regex/scan budget — each line is capped at
  REGEX_MAX_LINE (4000) and the whole scan stops after ANALYZE_BUDGET_MS (250ms), returning a
  `timedOut` flag instead of risking a catastrophic-backtracking freeze.
- 14/15: NEW `tests/arch-hardening.test.js` — (a) `13-bootcheck.js` must be the LAST script in
  index.html; (b) every channel preload.js invokes is registered in src/main (64/64); (c) no
  non-whitelisted `fs.writeFileSync` in src/main (atomic-write guard, whitelist for the atomic
  helper + tiny/binary/staging/user-path writers).
- 17: `doctor.scrubPII()` masks IPv4 + email; wired into the MCP read_console + analyze_console
  tools and the console export, so logs shared with an AI or a file do not leak addresses.
- A7/A8 (multi-instance foundation): `checkPortLease()` refuses starting an instance whose
  `server-port` is already used by another RUNNING instance (reads each instance's
  server.properties). `safeTarget` confinement is per-instance root (ctx.currentServerPath is an
  ALS accessor), so a path resolving into instance B from instance A is rejected. Tests:
  tests/instance-port-path.test.js.
- 16: graceful-shutdown escalation. `server:stop` now arms `scheduleGracefulEscalation` —
  `stop` -> wait 15s -> SIGTERM/taskkill -> wait 5s -> SIGKILL, logging which instance had to be
  force-killed (its world may not be fully saved). Per-instance `shutdownTimer`; each tick runs
  inside runInInstance(instId) so it can never touch another instance. Critical with N servers.

### Added — orphan cleanup, 3-tier (M8)
- NEW `src/main/orphan.js`. After a crash, `runtime.json` (M3) records a pid per instance and
  `platform.getProcessInfo` (M1) reports whether it is alive + its real creation time. Tiers:
  **t1** alive java + stored stopped -> auto-kill (leftover) + log; **t2** alive java + stored
  running/starting -> left untouched for review (GUI dialog is a later step); **t3** alive but a
  DIFFERENT creation time or not java (PID reuse) -> never kill, just drop the stale record.
  `runtime-state.setInstanceStatus` + `context.setServerStatus` keep the tier hint current. Wired
  into `main.js` boot. Tests: tests/orphan.test.js.

### Changed — per-instance metrics sampling
- `startMetrics` now samples EVERY instance, not just the active one: one interval loops the
  instance ids and runs each tick inside `ctx.runInInstance(id, ...)`, so a background server's
  `metricsHistory` keeps filling and its chart is correct the moment you switch to it. Per-instance
  counters are keyed by instance id. GATED channels keep this at 0 IPC for unseen servers.

### Added — RCON transport (M6)
- NEW `src/main/rcon.js`: a dependency-free Source-RCON client (pure `encodePacket`/`decodePacket`
  + `RconClient` connect/auth/exec/close; a `-1` packet id signals auth failure) plus
  `makeRconCreds` and `desiredRconProps`.
- Per-instance `rconPort`/`rconPassword` (added to PER_INSTANCE_KEYS + defaults — no new migration
  version needed). Before spawn, `ensureRconInProperties` writes `enable-rcon=true` + the port +
  password into server.properties (existing user RCON config is preserved). On `Done (...)!` the
  app attaches an RCON client; on exit/error it closes it. Console commands now go through
  `sendConsoleCommand` (RCON first, stdin fallback for the first seconds of boot). Both the IPC
  `server:command` and the MCP `send_command` tool route through it. `checkPortLease` also guards
  `rcon.port` across running instances. Tests: tests/rcon.test.js (real mock server + fallback).

### Changed — per-instance Java (M7, JRE isolation)
- `ctx.javaInfo` (the detected Java runtime) is now PER-INSTANCE, not a global. A background
  instance's Java detection no longer overwrites the active instance's. `instances:switch`
  re-detects Java from the target instance's own `javaPath`. Because each spawn uses
  `ctx.javaInfo.path`, instance A (Java 17) and B (Java 21) can run at the same time. The JRE
  auto-installer already caches per major version (userData/jre<major>), shared by instances.

### Added — TunnelManager (M10)
- The Playit daemon is GLOBAL (one process serves N tunnels); the app now tracks WHICH instances
  still need it via `ctx.tunnelDaemonUsers` (Set<instanceId>) + `src/main/tunnel-manager.js`. When
  an instance stops (or its server exits) it is dropped from the set, and the daemon is killed ONLY
  when no instance still needs it AND the app started it — a user-run daemon is never stopped.
  `autoStartTunnel` registers the instance before starting. `tunnelAddress` stays per-instance.

### Added — MCP multi-instance (M11)
- New MCP tools: `list_instances` (read), `select_instance` (write), `start_instance` /
  `stop_instance` (write/destroy). Every server-scoped tool now accepts an optional `instance` arg
  (resolved at the single `callTool` choke point); omitted -> the active instance, so existing AI
  clients keep working. `settings.js` gains `loadSettingsFor(id)` + `resolveInstanceId(id)`.
  bridge.js INSTRUCTIONS describe the multi-instance model and STATIC_TOOLS lists the 4 new names.

### Changed — per-instance scheduler
- `startScheduler` now runs the schedule for EVERY instance (looping `ctx.instances` and running
  each tick inside `ctx.runInInstance(id)`), so a background server still auto start/stops on its
  own schedule. `schedulerTick(ctx, now, settings?)` stays backward-compatible. Instances with no
  server folder are skipped.
- `startAutoBackupWatcher` also runs for EVERY instance now (each keeps its own autoBackupMinutes
  cadence, since autoBackupMinutes/backupRetention are per-instance).
- Orphan tier-2 now ASKS the user: a server left running by a crash shows a dialog (Reconnect /
  Stop it). Reconnect keeps the runtime record (default on Escape); Stop force-kills the tree. New
  `src/main/orphan-prompt.js` + i18n orphan.* (7 locales). Reconnect now FULLY re-attaches:
  `adoptProcess` adopts the live pid (alive + java + start-time guard), makes it `ctx.serverProcess`
  (stub, no stdin), sets status running, re-attaches RCON, resumes metrics on the pid, and a liveness
  poll replaces the missing exit event; `server:stop` uses RCON for an adopted process. The foreign
  process's stdout can't be recovered, so the live console tail is unavailable for an adopted server.

### Added — instance snapshot (B4 follow-up)
- `instances:snapshot(id)` returns a full state snapshot of ANY instance (status, console tail,
  live, metrics history, java, files, active flag) without switching the active one. New preload
  `instanceSnapshot(id)`; tests/instance-snapshot.test.js.

### Notes
- Test suite: 47 files, all passing (`npm test`); Playwright E2E `npm run test:e2e`.
  With one instance the behaviour is unchanged by design (lists/gates stay hidden).
- Known gap: Phase C item 12 (Playit binary SHA-256 pin + Authenticode verification)
  is still open — it needs a real per-release hash, which is blocked by an anonymous
  GitHub API rate limit. Authenticode can be checked from the downloaded file when the
  pinned hash is available. See docs/v2.0.0-plan.md PROGRESS block.

## [1.5.0] — 2026-09-22

A hardening release. No new server features. It closes four weaknesses found in an external review:
silent renderer load-order failures, an untested responsive layout, an MCP path rewrite that could
mis-fire in a packaged build, and an unenforced motion contract.

### Added — CurseForge as a fourth marketplace source
- Search + install from CurseForge (which hosts many mods/modpacks that are not on Modrinth).
  Because Overwolf's Terms of Service forbid sharing an API key, the app **never bundles one**: the
  user pastes their own key in Settings and it is stored locally, sent only to api.curseforge.com,
  and never logged. The CurseForge source only appears once a key is saved.
- Honest handling of the author distribution toggle (since 10/2024 authors can block third-party
  downloads): for those projects the API returns no download URL, so instead of a fake error the UI
  shows a **no auto-install** badge and an **Open page** button (the manual import path already
  exists). The app deliberately does NOT synthesize a CDN URL to bypass the toggle.
- New pure module `src/main/curseforge.js` (classIdForKind, loaderIdFor, cfFileInstallable,
  mapCfItem, pickCfFile); `searchMarket`/`resolveMarketDownload` gained a CurseForge branch reusing
  the same guards (isSafeDownloadUrl, safeTarget, 512 MB cap, manifest). `isSafeDownloadUrl` now
  allows `forgecdn.net`. `json()` accepts optional headers. New IPC `market:curseforge-status`.
  MCP `search_marketplace`/`install_from_market` accept `curseforge`; blocked projects return
  `blocked:true`. Tests: tests/curseforge.test.js (29 asserts). Tool count unchanged (60).

### Fixed — MCP planner source allowlist + assemble warnings (external review)
- **`normalizePlanItem` was missing `curseforge`** in its source allowlist, so a CurseForge item
  passed to `plan_modpack`/`assemble_modpack` was silently coerced to Modrinth and resolved the
  wrong project (or failed confusingly) — even though search/install already advertised 4 sources.
  Added `'curseforge'`. Regression assert added (parses the allowlist from tools.js).
- **`assemble_modpack` now returns per-item compatibility warnings.** It recomputes `itemCompat`
  for each installed item, so the report carries warnings even if the caller never ran
  `plan_modpack` first (that "show plan, then assemble" flow is prompt-driven, not enforced).
  Added `withWarnings` count to the result.

### Added — CurseForge version picker
- The install modal now shows a **version list for CurseForge projects** too (was Modrinth-only).
  `market:detail` gained a `curseforge` branch that fetches `/mods/{id}/files` and maps each file to
  the SAME shape the version picker already uses (via new pure `mapCfFileToVersion`); files the
  author blocked for third-party downloads are flagged and labelled. Needs the user's key.
- `resolveMarketDownload` now honours an explicit `versionId` for CurseForge (picks that exact file
  before falling back to the newest match). Limitations kept honest: CF files carry no loader list
  and no per-version dependency graph, so those stay empty.
- Tests: curseforge.test.js +9 asserts (mapCfFileToVersion) -> 68 total.

### Added — CurseForge dependencies surfaced in the MCP planner
- `plan_modpack` now lists a CurseForge item's declared dependencies as an informational field
  (`entry.dependencies`, each `{ projectId, type, uncertain }`). They are **shown, never
  auto-installed**: CurseForge publishes no official `relationType` value table, so required vs
  optional cannot be told apart reliably. An `incompatible` dependency becomes a plan warning.
- `curseforge.js` gained `cfDependencies(file)` (maps the widely-used 3=required/2=optional/
  5=incompatible, marks everything else `uncertain:true`); `resolveMarketDownload` CF branch now
  returns those deps. Modrinth deps (clear types + versionId) are still auto-followed depth 1-2;
  the `versionId` guard means CF deps are not queued. Tests: +8 asserts.

### Added — CurseForge modpack import (.zip with manifest.json) + blocked-mod fallback
- The import dialog now accepts BOTH `.mrpack` and a CurseForge `.zip`. A dispatcher detects the
  format from the extracted archive (`modrinth.index.json` vs `manifest.json`) and routes to the
  right importer; the `.mrpack` path is unchanged.
- CurseForge packs reference files by `{projectID, fileID}` with no URLs, so `importCfModpack`
  resolves them through the CF API (needs the user's key), downloads what the author allows, copies
  overrides, and records manifest entries. `resolveCfFileIds` batches the lookups (1000/call).
- **Blocked-mod UX (Prism-style).** Mods whose author disabled third-party downloads cannot be
  auto-installed, so they are returned as a `blocked[]` list. The renderer opens a dialog listing
  each one with an **Open page** link; the user drops the files into the server folder and clicks
  **Check**, which hashes what is on disk against the expected SHA1 (`verifyBlockedFiles`, new IPC
  `modpack:verify-blocked`, preload `verifyBlockedMods`). The app never bypasses the author's choice.
- `curseforge.js` gained pure helpers `parseCfManifest`, `cfLoaderFromManifest`, `partitionCfFiles`,
  `verifyBlockedFiles`. `http.js` `json()` gained optional `method`/`body` for the CF POST. Tests:
  curseforge.test.js grew to 51 asserts (manifest/loader/partition/verify).

### Added — MCP modpack builder (plan + assemble)
- Two new MCP tools let an AI build a whole modpack with ONE confirmation instead of one per file.
  **`plan_modpack` (read)** resolves a list of candidate ids into an install plan: exact version,
  target folder, per-item compatibility warnings against the detected server (MC/loader mismatch,
  client-only), and required Modrinth dependencies (depth 1-2, capped). **`assemble_modpack`
  (write)** installs the approved list in a single confirmed batch and returns a per-item report
  (installed/failed). The AI supplies ids/source/version only; URLs and hashes are always resolved
  by the app from the registry (never taken from the model). Tool count 58 -> 60.
- NEW pure module `src/mcp/modpack-plan.js` (folderForKind, itemCompat, dedupeById, capPlan) so the
  decision logic is unit-tested without network or Electron (tests/modpack-plan.test.js, 19 asserts).
  `resolveMarketDownload` now also returns gameVersions/loaders/dependencies (non-breaking; existing
  callers ignore them). bridge STATIC_TOOLS updated (drift guard passes).

### Added — renderer boot self-check (fail loud)
- **`js/13-bootcheck.js`** (new, loads LAST): asserts the small set of globals the boot path and each
tab need (`javaMajorOf`, `applyLocale`, `switchTab`, `refreshUI`, `openEd`, `wmLoad`, …) actually
exist after every script has evaluated. The renderer is classic scripts in load order with no
bundler, so a helper used before its file loads throws a ReferenceError and the tab silently goes
blank (shipped 3 times: `javaMajorOf`, `debounce`, `switchTab`). Now a missing global logs a console
error AND shows a fixed banner, so a load-order regression is loud instead of a blank screen. Uses
bare `typeof` probes (not `eval`) because the CSP is `script-src 'self'`.

### Added — responsive E2E test
- The E2E helper injects a style tag neutralising the 1100px breakpoint so nav clicks work on small
CI screens; that left the real responsive layout untested. A new test removes the inject, sets a
narrow viewport and asserts `.rail` hides below 1100px and shows at/above it, then restores the
desktop layout. Suite is now 12 tests.

### Changed — MCP bridge path rewrite
- `bridgeScriptPath()` (src/mcp/server.js) now rewrites only the exact `app.asar` path SEGMENT
instead of a plain `String.replace('app.asar', …)`, which could also rewrite an already-unpacked
path (`app.asar.unpacked` -> `app.asar.unpacked.unpacked`) or an unrelated directory containing the
substring.

### Added — motion-token ratchet test
- `tests/motion-tokens.test.js` (new) counts literal durations in `transition`/`animation` CSS and
fails if the count rises above the 1.5.0 baseline (124). A hard rule would fail today (older rules
still use literal ms/s); the ratchet stops the debt growing while allowing it to shrink.

### Notes
- `npm test` 29 files PASS, `npm run test:e2e` 12 tests PASS. Version not bumped yet.

## [1.4.0] — 2026-09-21

A hardening + tooling release. No new server features — the goal is a sharper safety net and a
cleaner codebase: real end-to-end coverage of the UI, per-download size caps, a stricter i18n test,
duplicate-locale-key cleanup, and honest World Map behaviour on modded servers.

### Added — E2E coverage (tests/e2e/)
- **Interaction suite** (`interaction.spec.js`, new): the E2E suite grew from 4 smoke tests to 11.
  It now drives real flows and asserts the renderer stays error-free — the class of bug unit tests
  cannot see (boot-order ReferenceErrors, JS-measured elements inside hidden tabs, JS-owned text
  clobbered by `applyLocale`).
- **Renderer-error capture** in `helpers.js`: every `pageerror` / `console.error` is collected and
  asserted empty after a full tab + modal tour.
- **Fixture server** (`makeFixtureServer()`): a throwaway server folder (server.properties, plugins,
  world, logs) so Content / file-browser / editor / Properties flows run offline and deterministically.
- **E2E hook** (`OBSERVER_E2E=1`, read in `preload.js` -> `observer.isE2E`, `java.js`, `08-shell.js`):
  boot skips the Modrinth version fetch and the real `java -version` spawn, so the suite is offline
  and CI-runner-independent. (Previously the env var was set by the helper but read nowhere.)
- CI: `playwright.config.js` retries once on CI only; `test.yml` Node 20 -> 22 (matches release.yml).

### Changed — World Map on modded servers (honest degradation)
- **Custom biome colours.** `biomeColor()` no longer falls back to one grey for every biome it does
  not recognise (usually mod-added); unknown ids get a stable hash-derived colour, so each custom
  biome is distinct and consistent across sessions. Named vanilla families (ocean/forest/…) still
  use the curated palette.
- **Custom-dimension awareness.** New backend `listDimensions(root, levelName)` scans
  `<world>/dimensions/<namespace>/<path>`; `worldmap:load` returns the list. The map cannot draw
  modded dimensions yet, so the tab now shows a one-line note naming them instead of silently
  showing the wrong (overworld) data.
- **Modded banner.** When the server jar looks modded (forge/neoforge/fabric/quilt) or the world
  declares non-`minecraft:` dimensions, a short note appears above the map. JS-owned text (no
  `data-i18n`), so `applyLocale()` cannot clobber it.

### Changed — download size caps
- `download()` already had a 2 GB default cap; every caller now passes an explicit per-purpose
  `maxBytes`: server jars 1 GB, modpack packages 1 GB, JDK/JRE archives 512 MB, market files and
  modpack members 512 MB, Forge/Spigot/BuildTools installers and the Playit agent 256 MB. A
  hostile or redirected URL can no longer fill the disk on a path where 2 GB was far too generous.

### Changed — i18n test
- The i18n test now also resolves the one **finite** dynamic-key family: `t('nav.' + tab)` is checked
  against every `data-tab` declared in the HTML (10 candidates), instead of staying blind to it.
- Removed **66 redundant duplicate locale keys** (33 each in pt-BR and zh-CN) — byte-identical blocks
  that the runtime object silently deduped. `i18n.test.js` now reports "no duplicate keys in any
  locale".

### Notes
- `npm test` (28 files) and `npm run test:e2e` (11 tests) both green. Version NOT bumped yet.
- Screenshots in README are still from before the 1.1.0 UI overhaul (tracked separately).

## [1.3.5] — 2026-09-21

Closes the main dead ends in the MCP diagnostics workflow, from a detailed community issue.

### Added — MCP diagnostics
- **`read_server_log`** — tails the server log file (`logs/latest.log` by default) with a bounded
  line count and byte cap, so an AI can see what happened on a PREVIOUS run after a restart (the
  in-memory console buffer is lost on restart). Deliberately NOT added to the editor allowlist —
  it is a read-only tail confined to `logs/`, so a 500 MB log can't blow the context window.
- **`list_crash_reports`** — lists every crash-report (name, mtime, size), newest first.
- **`explain_crash` now takes an optional `name`** — read an older crash instead of only the newest.
- **`get_metrics_history`** — a time series of sampled metrics (tps, mspt, cpu, ram, players) so an
  AI can answer 'is memory climbing?' / 'when did TPS drop?'. Backed by a 1800-sample ring buffer
  (~30 min) in the main process, downsampled to a bounded count.

### Changed — MCP player tools
- **`ban_player` accepts an `ip`** — ban/unban an IP (`ban-ip` / `banned-ips.json`), not only a name.
- **`op_player` accepts a `level` (1–4)** — create lower-privilege moderators, not just full op.

### Notes
- Tool count 55 -> 58. `npm test` (28 files) and E2E remain green; new asserts cover the log tail
  and crash-report helpers. Helper: `isSafeIp` validates any IP that reaches a console command.

## [1.3.0] — 2026-09-21

A polish + personality release. No new server features — the goal was to make the interface feel
like a live instrument (motion, console, sparklines) while staying calm and beginner-friendly.

### Added — Console (the tab people live in)
- **Log search box** — client-side substring filter over every rendered line, debounced, with a
  clear button. Works together with the existing level chips.
- **Per-line level badges** (CMD / INF / WRN / ERR) so severity scans down the column at a glance.
- **Auto-scroll toggle** — pin to the newest line or read history without being yanked down;
  scrolling away by hand turns it off automatically.

### Added — Signature motion, ambience & personality ("the launcher comes alive")
- **Signal Field** — a CSS-only ambient background layer that breathes with the poll cycle and
  shifts mood with server state (offline = cold/still, running = warm/lively, starting = building).
  No canvas, no per-frame JS — GPU transforms only, so it stays cheap.
- **State choreography** — `<html>` carries `is-offline`/`is-starting`/`is-running`; the status pill,
  hero, workspace and ambient field all warm up / cool down together.
- **Boot sequence (reworked)** — a real startup screen: brand mark + a progress bar that tracks
  the ACTUAL boot milestones (backend state → market versions → ready), not a fixed timer. The bar
  eases toward each milestone AND slowly creeps forward between them, so it never looks frozen
  while a network call is in flight; it only reaches 100% when boot truly finishes. A slow scan
  line + core glow give it life. Click/key to skip, a 4s safety timeout guarantees it never hangs,
  `pointer-events:none` so it never blocks clicks, removed under reduced motion / Lite.
- **Auto-backup redesigned** (Settings > Reliability). The interval chips and the retention row
  were a loose stack that wrapped badly. Now each control is its own labelled row (INTERVAL /
  KEEP) with a fixed label column, aligned number boxes and a clear hint — easier to read and use.
- **Cursor proximity** — rail items brighten as the pointer nears them (`--prox`, rAF-throttled),
  plus a breathing glow on the active item.
- **Corner-bracket focus** — a consistent signature focus ring across interactive elements.
- **Console stream sweep** — a new log line carries a brief left→right highlight (gated to small
  batches so a startup flood does not strobe); colour follows the line level.
- **Needle-settle numbers** — small value changes overshoot ~4% and settle, like a gauge.
- **Marketplace: dependencies + source links.** The install modal (Modrinth only) now shows a
  **DEPENDENCIES** section: each required dep with a name, an *installed* tick (matched against
  plugins/mods on disk), and a red *incompatible* flag. One button installs every missing required
  dependency in sequence (with confirm + progress). Optional deps are listed but never auto-installed.
  Also adds **Open project page** / **View source** buttons — opened in the system browser through an
  allowlisted `market:open-external` IPC (https to modrinth/hangar/spigot/github/gitlab/bitbucket/
  curseforge only; file:// and arbitrary hosts are rejected). The install modal's sections now rise
  in a short cascade on open.
- **Interface animation setting** (Settings > Preferences, default **Full**) — a *Lite* option that
  turns off the ambience, boot sequence, cursor proximity/spotlight and list stagger for weaker
  PCs. Full stays the default; Lite is opt-in and persists.
- **Content / world lists now actually animate.** The first stagger pass targeted
  `.content-row`/`.world-row` classes that never existed — content rows are `<li data-name>` and
  worlds are `.worlds-list li`, so those lists were static. Selectors corrected.

### Added — Signature motion (first pass)
- **Motion foundation**: tokenised durations/eases (`--dur-micro/fast/tab/modal/slow`,
  `--ease-emphasized`, `--stagger`) plus `docs/motion.md` — a one-page contract for every future
  animation.
- **Value tweening** (`tweenNumber` in `00-core.js`): live readouts (CPU %, players) count toward
  their new value instead of snapping.
- **List stagger reveal**: dense rows rise in a short cascade when a tab opens (capped at 7 rows).
- **Modal** uses the emphasized ease for a hair of settle; press feedback unified across all buttons.
- **Sparkline** in the Overview Server-stats panel: a tiny live TPS · CPU trace.
- **Micro-interactions**: magnetic primary button (≤3px cursor pull) and a cursor spotlight on tab
  headers. Both are pointer-only and fully disabled under `prefers-reduced-motion`.

### Security (post-release audit)
- **MCP schedules never fired.** `set_schedule` stored weekday NAMES (`['mon'..]`) but the scheduler
  compared against `getDay()` NUMBERS, so every AI-created schedule was silently dead. Both sides now
  use numbers (names are still accepted and normalised). +3 regression tests.
- **`content:delete` path traversal.** `fileName` was unchecked, so `../../server.properties`
  resolved inside the server root (passing `safeTarget`) and deleted files outside plugins/mods.
  Now requires a plain basename.
- **Marketplace install SSRF.** `market:install` downloaded the resolved URL without
  `isSafeDownloadUrl` (modpack + MCP install already checked). Added the guard.
- **`playitPath` RCE via MCP.** `set_setting` allowed setting the Playit binary path, which
  `tunnel:start` then spawns. Removed it from the MCP-settable list (GUI-only now).
- **Editor extension allowlist.** The IPC editor path skipped the `ALLOWED` extension check (MCP
  enforced it), so `.jar`/`.dat` could be read or overwritten as text. Both now share one rule.
- **`server.properties` injection.** `buildPropertiesContent` (the choke point for the GUI grid AND
  MCP `set_property`) drops keys with newlines/`__proto__` and values containing newlines.
- **Bridge config file mode.** `mcp-bridge.json` (holds the MCP token) is written `0o600`.
- **Tunnel address validation.** `tunnel:set-address` now accepts only a plain host/host:port.

### Fixed
- **Download hardening** — `download()` gained a max-size cap (disk-fill guard) and an in-flight
  lock so two downloads to the same file can't race on the same `.part`.
- **Windows/Linux archive parity** — Windows `createBackup` now validates world names like Linux;
  `extractArchive` pre-checks for zip-slip; `createArchive` archives the folder CONTENTS so a
  `.mrpack` has the same layout on both platforms.
- **Console stdin guards** — whitelist/ban/op writes check `stdin.writable` and never throw when the
  server just exited (which used to reject the IPC with no toast).
- **De-duplicated locale keys** (`eyebrow.perf` ×4, `im.preparing` ×2).

### Changed
- **Electron 37 → 44** (37 was end-of-life). `npm audit` now reports 0 vulnerabilities. Verified on
  the packaged Windows build.
- **De-duplicated `.mrpack` export** — the IPC and MCP exporters now share `buildMrpackEntries` +
  `dependenciesFor`, so they can never drift.
- **New test: `mcp-confirm.test.js`** — the write/destroy confirmation gate had none. The
  metrics-tick test's always-true assertion was replaced with real miss/reset checks.

### Notes
- `npm test` (28 files) and the E2E suite remain green, on Electron 44. i18n is 787 keys × 7 locales.
- New `docs/motion.md`. Reduced-motion guards added for every new pattern.
- The packaged **Windows** build was smoke-tested by hand; the **Linux** AppImage is still not
  verified on real hardware (unchanged standing limitation).
- Electron does not hot-reload — restart the app to see UI changes.

## [1.2.0] — 2026-09-20

A hardening **and** World Map detail release. No new user-facing features — the focus was a deep
backend security/robustness audit plus real per-cell biomes on the map.

### Security
- **Fixed a zip-slip vulnerability on Linux** (`platform/linux.js::extractArchive`). The archive
  extraction used by modpack import (`.mrpack`) and the Java installer did not pre-check entry
  paths, so a crafted archive could write files outside the destination folder. It now lists the
  entries and refuses the whole archive on the first unsafe path — the same guard `restoreBackup`
  already used. (Windows was unaffected: `Expand-Archive` blocks this itself.)
- **Closed a path-parity gap in the MCP `export_modpack` tool.** It joined a hand-editable
  manifest's `fileName` straight into a path, unlike the IPC `modpack:export` path which was
  hardened in 1.0.0. Both now require a plain basename and resolve through `safeTarget`.

### Fixed
- **Player `.dat` edits are now atomic** (`players.js::savePlayer`). A crash mid-write could
  truncate a player file; it now goes through `writeFileAtomic` (a backup is still taken first).
- **Memory settings are validated on save** (`settings:save`). `memoryMin`/`memoryMax` are clamped
  to a 1–64 GB integer range with `max >= min`, matching what the MCP `set_setting` path already
  enforced — a bad value can no longer produce an invalid `-Xms`/`-Xmx` flag.
- **`content:import` guards a null destination** before `mkdirSync`, so a malformed `level-name`
  can no longer throw and reject the IPC.
- **MCP tool cleanup.** Removed dead, wrong-signature `get_player_data` helper code;
  `send_console_command` now caps input at 2000 characters; `kick_player` reuses the shared
  `isSafePlayerName` validator instead of an inline regex.

### Added
- **World Map: real per-cell biomes (4×4 per chunk).** The backend used to collapse each chunk's
  paletted biome container to a single surface biome, so coastlines and biome edges rendered as
  one flat colour. `readBiomes` now also returns a 4×4 grid of per-column biomes
  (`biomeGridFromSection`), and the renderer paints each cell with its own biome colour — so
  chunk-internal biome boundaries (ocean meeting plains, forest edges) show up when zoomed in.
  Falls back to the single whole-chunk biome when a grid is unavailable. No extra disk I/O.

### Added — MCP "Server Doctor" (turn an AI client into a real server manager)
- **New diagnostics tools (read-only).** `diagnose_server` (full health check: folder, jar, Java
  version/arch, EULA, port, world, backups, recent crash — each with a level and a concrete fix),
  `analyze_console` (groups console errors/warnings — OOM, port-busy, exceptions, lag — by
  signature and ranks them), `explain_crash` (summarises the newest crash-report),
  `check_performance` (TPS/MSPT thresholds), `validate_config` (server.properties checks),
  `check_port` (bind test), `read_many_files` (batch up to 5), and `doctor_report` (one-shot
  combined report).
- **Composite safe workflows (write, GUI-confirmed).** `prepare_and_start` refuses on hard errors,
  takes a safety backup, then starts; `safe_restart` backs up, gracefully stops (waits up to 30s),
  then starts again.
- **`read_audit_log`** — every write/destroy MCP call is appended to `userData/mcp-audit.log`
  (capped ~256 KB) so the user and the AI can see exactly what changed.
- **Resources.** The MCP server now advertises `observer://server/{status,properties,console,diagnosis}`
  so a client can pull state as context without spending a tool call.

### Changed — MCP protocol & safety
- **`initialize` now returns `instructions`** telling the client what it can read freely, that
  write/destroy need approval, and the doctor workflow to follow.
- **Tool results carry `structuredContent`** (machine-readable) alongside the text blob.
- **Read-only mode** (`mcpReadOnly`): when on, write/destroy tools are refused before any dialog,
  so an AI can explore with zero risk. Settable via `set_setting`.
- **Per-tool rate limit** (60/min) in the MCP HTTP server so a runaway client loop cannot hammer
  the main process.

### Notes
- `npm test` (27 files — new `tests/mcp-doctor.test.js`, 31 asserts) and the E2E suite remain green.
  New tests cover the 4×4 biome grid and the doctor's pure analysis helpers.
- Still not verified on real Linux hardware (no machine/tester available) — the Linux fixes are
  logic- and unit-verified only.
- MCP tool count grew from 44 to 55 (doctor + composites + audit log).
- Post-review fixes: `safe_restart` moved to the **destroy** tier (it stops a running server, so it
  always confirms); `install_from_market` gained a `source` param and now installs from Modrinth,
  **Hangar and Spigot** (shares the GUI's resolver); the offline `STATIC_TOOLS` list in `bridge.js`
  is complete again and a regression test now fails if it drifts from the live registry;
  `read_many_files` uses the editor's rails (binary sniff) instead of reading any file as text.

## [1.1.1] — 2026-09-20

A small follow-up to 1.1.0: documentation brought in line with the new interface, and a fresh
set of screenshots.

### Changed
- **README and CONTRIBUTING updated to match the 1.1.0 UI** — the Overview description, the
  Allocate-RAM location, the World Map wording and the MCP settings path (now under **Advanced**)
  were stale. The module lists in both docs now include the modules they were missing
  (`tunnel.js`, `scheduler.js`), and the i18n note reflects that all 7 locales are complete.
- **Screenshots replaced** to show the current interface.

### Notes
- No code changes — documentation only. `npm test` (26 files) and the E2E suite remain green.

## [1.1.0] — 2026-09-20

A stability **and usability** release. No new features — the goal was to make 1.0.0 rock-solid
(fewer freezes, clearer errors, safer defaults, a self-maintaining backup folder) **and** to make
the interface far calmer for a first-time user. Guided by a hardening pass against a comparable
project (CalaKuad1/Minecraft-Local-Server-GUI).

### Changed — UI/UX overhaul (beginner-first, less clutter)
- **Sidebar regrouped.** The ten flat nav items are now three labelled clusters — **Server**
  (Overview/Console/Players/Performance), **Content & world**, **Configuration** — so the eye
  scans a few groups instead of a wall of buttons.
- **Overview decluttered.** The hero is now just the server name, status and Choose/Create. A
  fresh install (no folder chosen yet) shows only that. The five stat tiles moved into their own
  **Server stats** panel, split into a read-only **Stats** half (players/TPS/CPU/RAM) and a
  separate bordered **ALLOCATE RAM** box. The redundant in-page performance chart was removed
  (the Performance tab already covers it), and the Playit tunnel box is now a collapsed row.
- **No more radio jargon.** Removed the decorative "CH.01/CH.02" badges, the meaningless (and
  wrong) "01/08" tab counter, the duplicated all-caps kickers above every tab title, and
  overlapping decorative labels — the UI now says what it does in plain words.
- **Launcher settings split into Basic / Advanced.** A segmented switch keeps everyday settings
  (server folder, Java, preferences, reliability) on **Basic**; power controls (tunnel path,
  schedule, updates, MCP/AI, JVM arguments) live on **Advanced**. Sections are grouped
  (Setup / Personal / Automation) and the internet-tunnel settings moved out from under Java
  runtime, where they never belonged.
- **World Map warning rewritten for non-technical users** — it no longer talks about "CPU" or
  "TPS"; it just says drawing the map is heavy, the app may feel slow, and to pan in small steps.
- Copy across all 7 locales updated to match (now 756 keys).

### Fixed
- **The app no longer freezes every 15 seconds while the tunnel is polled.** The tunnel status
  check ran the Playit agent with a *blocking* `spawnSync` (up to an 8s timeout) on a 15s timer —
  which stalled the entire Electron main process (every IPC call, file watcher and repaint waited
  on it) whenever the agent was slow or its service pipe was stuck. It now runs asynchronously with
  a hard kill-timeout, and overlapping polls are coalesced. The UI stays responsive even if the
  Playit service hangs.
- **Java errors are now readable.** When Java was missing or the path was wrong, the Settings UI
  showed the raw `spawn java ENOENT` / `EACCES` message. These are now mapped to plain, actionable
  text that names the cause and the fix (e.g. "No Java found at … — install Java or point the path
  at a real java executable.").
- **Removed a console log that spammed every 15 seconds** while the Playit agent was not installed.

### Added
- **Automatic backup rotation.** Auto-backups used to accumulate forever and could slowly fill the
  disk. A new **"Keep auto-backups"** field (Launcher settings → Reliability, default 10) keeps the
  newest N automatic snapshots and deletes older ones. **Manual backups are never touched** — only
  snapshots the app created on a schedule are pruned, so a backup you made on purpose is always
  safe. (Settings migration v2 → v3 adds the field automatically.)
- **Extra hardening on the local MCP server.** Requests carrying a browser `Origin` header, or a
  `Host` that is not a loopback address, are now rejected before authentication — defence in depth
  against localhost CSRF / DNS-rebinding. The real Node client never sends either, so nothing
  changes for legitimate use.

### Fixed (UI)
- **The Basic/Advanced switch in Settings now highlights on first open.** The Settings tab is
  hidden at startup, so the sliding pill measured 0px and only appeared after a click. It now
  re-measures as soon as the tab becomes visible.
- **Auto-backup settings no longer look cramped.** Reliability was a 2-column grid that squeezed
  the backup controls; it is now a single full-width column with a clean separator.

### Notes
- No IPC channels, element IDs or metric logic were changed — only layout, copy and the two small
  measurement fixes above. Existing settings keep working (auto-migrated). All 26 unit-test files
  and the 4 Playwright E2E tests pass.
- Verified by unit/integration tests and on-screen checks; the backup rotation and the asynchronous
  tunnel refresh have not yet been exercised against a live Playit agent / real large world on this
  machine.

## [1.0.0] — 2026-09-20

First stable release. This milestone is deliberately about **polish and automation**, not new
surface area — the feature set from 0.9.0 is now rounded off, hardened and made hands-off.

### Added — Real terrain on the World Map
- **The World Map now draws real terrain relief, not a seed-noise guess.** Each chunk's own
  `Heightmaps` (already parsed for biomes — no extra disk read) is unpacked and downsampled to a
  4×4 grid per chunk, so hills and ridges shade the biome colour and water reads as water. The
  seed-based wash is now only a placeholder for chunks that have not loaded yet.
- Detail kicks in when zoomed in (chunk ≥ 24px); farther out it stays one flat cell per chunk for
  speed. New pure helpers `unpackHeightmap` / `downsampleHeights` are unit-tested.
- **Performance: colours are cached per chunk.** Terrain colours depend only on a chunk's own data
  (biome + heightmap), not the camera, so they are computed once per chunk and reused while panning
  and zooming — the biggest source of map stutter is gone. The per-chunk cache is cleared when the
  world or dimension changes.
- **Known limitation, shown in the tab.** A short notice on the World Map explains that panning,
  zooming and biome loading are CPU-heavy and can briefly lower a running server's TPS — so users
  know to pan in small steps and close the tab when done.

### Changed — Performance tab rework
- **The Performance tab is now glanceable for first-time users.** The four KPI cards show
  only a label, one big number, a status badge and a quiet bar — the per-card explainer
  lines ("Target 20.00 • higher is better", "Server's Java process", …) are gone; the
  explanations live behind the `?` tooltips. Chart headers are down to "Tick" and
  "CPU & RAM" with dot-only legends (no more "38 samples • 1s interval" or launcher-RAM
  footnotes), and empty states say one line with a Start action.
- **One offline banner instead of four empty widgets.** While the server is stopped a
  single strip ("Server is off — start it to see live numbers.") with a Start button
  explains the dashes; the numbers dim so `—` reads as resting, not broken. The banner
  reuses the main Start button, so there is still exactly one start path.
- **Diagnostics collapsed into "Details & tools".** The capability panel (full vs partial
  telemetry, Players / Get Spark actions) now sits inside a closed-by-default disclosure
  instead of a full paragraph + checklist + buttons competing with the numbers.
- Copy shortened across all 7 locales; no IPC, metric or chart logic changed (all element
  IDs preserved).

### Added — Auto-tunnel
- **The tunnel can now start and stop with the server.** A new **"Keep it on automatically"**
  toggle — right inside the Overview tunnel box, and mirrored in Launcher settings — starts the
  Playit service whenever the server runs and stops it when the server stops. No more remembering
  to press "Set up Playit" each session: turn the server on and your public address is live.
- **Safety first.** The app only stops a Playit service it started itself — never one you run for
  other purposes. Auto-tunnel does nothing unless you enable it, and only acts while the server is
  actually running.

### Changed — Player inspector rebuild
- **Player inspector rebuilt into 3 tabs.** Reading, live admin and risky file edits no longer sit
  side by side. **Overview** is read-only (stats, equipment, inventory, ender chest). **Live
  actions** run as server commands and work **while the server is running** (gamemode, XP, give
  item, heal, feed, clear inventory, kick) — the player must be online. **Saved data (edit)** is the
  old `.dat` editor, disabled while the server runs (with a hint to use Live actions instead).
  Destructive live actions confirm first.
- **Your public address is remembered.** The address you paste is now saved in settings (not just
  the browser session), so it is shown again every time you open the app.
- **Easier for first-timers.** The tunnel controls and the 4-step guide live in the Overview card
  where you actually share the server, instead of being buried in Launcher settings.
- **Less cluttered Overview.** The long port-forwarding note and the firewall button now sit behind
  an **Advanced** disclosure, and the tunnel's step-by-step guide sits behind a **How?** toggle — so
  the panel reads cleanly at a glance while everything is still one click away. The performance
  chart shows a plain "start the server" placeholder when the server is stopped instead of an empty
  plot.

### Fixed
- **Modpack export validated manifest paths.** A hand-edited `observerlauncher-manifest.json`
  entry could point outside the plugins/mods folder; export now accepts a plain basename only and
  resolves it through the same path-safety check the rest of the app uses.
- **Tunnel status pill could stay stuck on "OFF".** The pill element carried a `data-i18n`
  attribute, so the locale refresh overwrote the live status text back to "OFF". The element is now
  owned by the status updater only.

---

## [0.9.0] — 2026-09-19

Play your server over the internet without port forwarding, plus a round of polish: the
i18n debt is closed, MCP marketplace search reaches full source parity, the metrics sampler
is hardened, and the console can be exported.

> **Direction from 0.9.0 onward: stability over new features.** The feature set is now broad
> enough. Future releases (0.9.x and 1.0) will **prioritise polish, hardening and bug fixes** to
> keep the app stable and predictable, rather than adding new capabilities. New features are
> considered only when they remove a real, recurring pain point — not for their own sake.

### Added — Public tunnel (Playit.gg)
- **Share your server to the internet without port forwarding.** A new panel on the Overview
  "How friends can join" card starts the [Playit.gg](https://playit.gg) agent, which gives your
  server a public address (`name.playit.gg`) anyone can join — no router configuration. First run
  shows the claim link to link the machine to your Playit account; the address is fixed, unlike
  free rotating tunnels.
- **Safe by construction.** Never auto-starts: the button opens a clear confirmation ("this opens
  your server to the internet") and only works while the server is running. The tunnel is torn down
  automatically when the server stops, the folder changes, or the app quits. The provider is a
  fixed enum and the claim link is opened externally only if it is `https://` on a `playit.gg` host.
- **One-click agent install.** If no Playit agent is found, the app downloads the right build from
  the official GitHub release automatically (no manual path hunting) — the same way it already
  installs Java. The **Set up Playit** button then starts the Playit background service and opens the
  playit.gg dashboard, where you create the tunnel. The public address is pasted into the app (the
  Playit agent does not expose it over the command line). A **Browse…** button lets advanced users
  point at an existing `playit.exe`.
- New `src/main/tunnel.js` + `tests/tunnel.test.js` (address/claim parsing, provider validation).

### Added
- **Four new MCP tools** (44 total): `get_schedule` / `set_schedule` (read/set the server
  start-stop schedule), `list_waypoints` (World Map waypoints) and `kick_player` (kick an online
  player). Risk tiers follow the existing model (read free, write asks).
- **Export the console log to a `.txt` file.** A new **Export** button in the Console header writes
  the current buffer (up to 2000 lines, with timestamps) wherever you choose. New IPC
  `console:export` + `con.export`/`con.exported`/`con.exportFailed` i18n keys.

### Changed
- **`search_marketplace` now supports all three sources.** The MCP tool previously accepted only
  `source=modrinth`; it now delegates to the **same** pure `searchMarket()` the GUI marketplace uses,
  so Modrinth, **Hangar** and **Spigot** all work over MCP and the facet/loader logic can no longer
  drift between the two. New `source` and `offset` parameters.
- **Closed the localization debt** carried since 0.7.0. Hardcoded English strings across the renderer
  (create-server wizard, player row actions, marketplace install dialog, Worlds, shell/connect,
  player-data inspector) now go through `t()`. i18n grew **579 → 682 keys** across all 7 locales.

### Fixed
- **Metrics sampler could overlap itself.** `startMetrics` used `setInterval(async …)` without
  awaiting the previous tick, so a slow sample (Java-descendant lookup ~3s, process metrics ~5s)
  could let the next tick start first — overlapping `server:metrics` sends and racing the CPU-delta
  baseline, which made the CPU% readout jitter. The tick is now a guarded, awaitable unit.
- **Pointless idle metrics traffic.** While the server was stopped the sampler still pushed a metrics
  event every second (~86k/day). The idle push is now throttled to about once every 5 seconds.

---

## [0.8.0] — 2026-09-19

### Added — MCP / AI integration (major feature)
ObserverLauncher can now act as an **MCP server**, so any MCP client (Claude Desktop, Cursor, …)
can read and control the server in natural language — check status, read the console, manage files,
install plugins, import modpacks, and more.

**Architecture**
- `src/mcp/tools.js` — a **40-tool registry**. Each tool declares a name, description, JSON input
  schema and a **risk tier**, and its handler reuses the *same* backend function the GUI/IPC layer
  uses (no duplicated logic). The 40 tools:
  - *Read (18):* `get_status`, `read_console`, `list_players`, `get_player_data` (by UUID **or**
    name), `list_files`, `read_file`, `search_files`, `list_content`, `get_properties`,
    `get_raw_properties`, `get_world_info`, `list_worlds`, `list_backups`, `get_network_info`,
    `get_java_info`, `get_settings`, `search_marketplace`, `list_market_versions`.
  - *Write (17):* `start_server`, `send_console_command`, `set_property`, `set_raw_properties`,
    `write_file`, `edit_file`, `create_backup`, `install_from_market`, `install_local_jar`,
    `import_modpack_path`, `export_modpack`, `save_player_data`, `op_player`, `whitelist_player`,
    `ban_player`, `install_java`, `set_setting`.
  - *Destroy (5):* `stop_server`, `force_stop_server`, `delete_content`, `delete_backup`,
    `restore_backup`.
- `src/mcp/server.js` — a loopback HTTP server the app starts when MCP is enabled. Binds
  **`127.0.0.1` only** on a **random port**, with a **fresh 32-byte bearer token every launch**
  (written to `userData/mcp-bridge.json`). `GET /tools` serves the real schemas; `POST /rpc` runs a
  tool. Oversized bodies get a real `413`.
- `src/mcp/bridge.js` — a **dependency-free** stdio MCP server the client launches. It implements
  `initialize` / `tools/list` / `tools/call` / `ping` directly (no SDK), fetches the real tool
  schemas from the app over HTTP, and forwards calls. It runs on the app's **own binary** via
  `ELECTRON_RUN_AS_NODE=1`, so a packaged install needs **no system Node.js**.
- `src/mcp/confirm.js` — bridges a pending write/destroy tool call to the in-app confirm dialog
  (`mcp:confirm-request` / `mcp:confirm-response`), with a 61s cleanup timer so the pending map
  never leaks.

**Permission model (3 tiers)**
- **read** — runs freely.
- **write** — asks for an in-app confirmation first; skippable with the *Auto-allow write tools*
  setting. Destructive tools are never covered by that setting.
- **destroy** — **always** asks; a 60s timeout denies.

**Security**
- Loopback-only, random port, per-launch token; the token file is removed on quit.
- `install_local_jar` accepts only a `.jar` (regular file, ≤100 MB) — the one tool that reads
  outside the server root.
- `write_file` / `edit_file` enforce the editor's text-extension allowlist (an AI can't overwrite a
  `.jar`/`.dat` with text), and `set_setting` uses a per-key allowlist that deliberately **excludes
  `serverPath`** (the root of every file op stays GUI-only).
- `install_from_market` validates download URLs (`isSafeDownloadUrl`) and picks by version/loader
  instead of blindly taking the first build.
- `search_files` caps files + bytes and yields to the event loop so a big scan can't freeze the UI.

**Settings UI**
- New **MCP / AI** section: enable toggle, auto-allow-write toggle, a live **LIVE/OFF** pill with
  the listening port, and **Copy MCP config** (emits the exact client JSON — app binary +
  `ELECTRON_RUN_AS_NODE` + `OBSERVER_MCP_USERDATA`). The app toasts + logs when an AI client first
  connects.

**Tests**
- `tests/mcp-tools.test.js` (registry/risk/schema), `tests/mcp-server.test.js` (boots the real HTTP
  server: auth 401/200, `/tools`, tool call, destroy denied) and `tests/mcp-bridge-stdio.test.js`
  (spawns `bridge.js` as a child process and drives MCP JSON-RPC over stdio against a fake app).
- **Modpack compatibility checking.** Importing a `.mrpack` now reads its declared
  `dependencies` (Minecraft version + `forge` / `neoforge` / `fabric-loader` / `quilt-loader`) and
  compares them with the current server. On a mismatch, a local import asks before installing
  ("Cancel" / "Install anyway"); the Marketplace path reports through its existing warning panel.
  No warning is raised when either side's version is unknown, so unknown packs are never blocked.
- New `tests/modpack-compat.test.js` (27 asserts) for the detection + comparison helpers.

### Changed
- **Modpack export writes real dependencies** (Minecraft version + loader) instead of an empty
  object, so other launchers know what to build. Paper-like servers export only the Minecraft
  version (Modrinth has no paper loader key).
- **Modpack import lists every file it would overwrite** (previously only `server.properties` and
  `eula.txt`), with a stronger warning when those config files are among them.
- **Export warns about untracked files** — plugins/mods copied in by hand can't be traced to a
  download URL and would be silently missing from the pack; the user is now told and can cancel.

### Fixed
- **Overview EULA chip never updated after a start.** `server:files` carried only the file list, so
  when the server wrote `eula.txt` on first start the "EULA will be accepted on start" chip stayed
  put. The push now includes `eulaAccepted` and the renderer merges it.
- **Settings header overlapped the section list.** The Launcher-settings header was `position:
  sticky`; with the taller `.tab-head` strip it looked stuck over the first rows. It now scrolls
  with the list.

## [0.7.1] — 2026-09-18

### Changed
- **README refresh for the 0.7.0 redesign.** The Screenshots section is now a 10-image tour
  (one description per tab: overview, console, players, player-inspector, performance, content,
  marketplace, worlds, worldmap, editor), and the feature tour gained a **Server schedule** section.
  All screenshots re-captured against the redesigned UI.

### Fixed
- **Marketplace tab eyebrow duplicated the Content tab's.** Both showed "CONTENT BAY"; the
  Marketplace now reads "PLUGIN STORE" (all 7 locales).

## [0.7.0] — 2026-09-18

### Added
- **Server scheduler.** Start and stop the server automatically on a daily window: set an
  optional start time, an optional stop time, and the weekdays it applies to (empty = every day).
  Configured in Launcher settings → Schedule, with a plain-language summary of the next run.
  Uses the local system clock; if the computer is asleep at the scheduled time the action is
  skipped. A scheduled stop never interrupts an in-flight backup, and a scheduled start only runs
  when the server is fully stopped (it never fights a transition in progress). The scheduled stop
  is treated as a manual stop, so auto-restart-on-crash does not revive it.
- New `tests/scheduler.test.js` (27 asserts) covering the time-window, weekday and state gates.

### Changed — full UI/UX redesign
- **One consistent tab header everywhere.** Eight ad-hoc header styles (`.content-head`,
  `.marketplace-head`, `.perf-head`, `.worlds-hero`, `.settings-hero`, `.roster-head`, `.flat-head`,
  `.terminal-head`) collapsed into a single **`.tab-head`** component (icon + eyebrow + title +
  subtitle + actions). Applied to Content, Worlds, Players, Performance, Settings, World Map,
  Marketplace and Properties. Overview (hero dashboard) and Console (terminal) keep their bespoke,
  function-specific headers by design.
- **Design-language foundation.** Added spacing (`--s1..--s5`) and type (`--fs-tab/sec/sub/label`)
  scales plus a canonical `.sec-head-v2` section header, so panels stop drifting in size/radius.
- **Content tab reworked for large plugin/mod sets.** The old three narrow columns (each with its
  own tiny scroll) are gone — now a single tall list with a **Plugins | Mods | Datapacks**
  segmented switch and a **filter box**, so hundreds of jars are one scroll, not three.
- **Worlds & backups** now stack as two full-width sections (worlds on top, the backup timeline
  below at full width) instead of a cramped split grid.
- **Marketplace rebuilt** for clarity and density: hero search with **Popular** quick-pick chips
  (EssentialsX, LuckPerms, ViaVersion, Spark, WorldEdit, Vault), a segmented **Source** control
  (Modrinth | Hangar | Spigot), a single **Sort** dropdown, an **active-filter chip** row, and a
  responsive **two-column card grid** of results (icon, title/author, source + kind badges, clamped
  description, downloads + Install).
- **Native `confirm()` dialogs replaced** by an in-app, on-brand confirm dialog (`confirmDialog()`)
  across all 16 call sites — backup, restore, delete, ban, kick, force-stop, firewall, update
  install, editor close/reload and content-import-while-running no longer show the white OS chrome.
- **Localization completeness.** ~38 user-facing strings that were still hardcoded English —
  settings validation errors, player op/whitelist/ban toasts, the no-UUID hint, content-import
  and copy feedback, properties/velocity.toml save messages, the install-close guard, the
  player-save confirmation and download-cancelled — now go through `t()` and are translated across
  all 7 locales (i18n now 555 keys). Some remaining English labels inside the create-server wizard
  and player-row buttons are still pending (planned for 0.7.1).

### Fixed
- **The create-server wizard now aborts if saving settings fails**, instead of silently continuing
  to the download step with unsaved/incorrect settings.
- **Orphan `.tmp-*` files** left behind by a crash mid atomic-write are now cleaned up at startup
  (`cleanOrphanTmp`), so they no longer accumulate in the user-data folder.
- **Duplicate element IDs in the Marketplace header** (`importModpack` / `exportModpack`) collided
  with the Content tab's buttons, so only one of each pair was wired — the other silently did
  nothing. Removed the duplicates.

## [0.6.0] — 2026-09-18

### Added
- **CI now runs the test suite on every push and pull request** (`.github/workflows/test.yml`),
  on both Windows and Linux. Failures are caught before merge, and the Linux runner exercises the
  platform-specific code paths. README gained a tests badge.
- **Electron end-to-end (E2E) tests** via Playwright (`tests/e2e/`). They launch the real app
  with a throwaway user-data dir and assert the renderer boots, every tab renders, the language
  switch works, etc. Run locally with `npm run test:e2e`; CI runs them too (xvfb on Linux). Kept
  separate from the unit suite (`npm test`) so neither slows the other down.

### Fixed
- **Page title did not update when changing the language.** `#pageTitle` has no `data-i18n`
  (it is set by `switchTab`), so switching the UI language from Settings left the title in the old
  language until the user clicked another tab. `applyLocale()` now re-derives it from the active
  nav item. (Found by the new E2E test — a real UX bug.)
- **Deleting or importing content while the server is running is now handled gracefully.**
  On Windows a running server keeps plugin/mod jars open, so `fs.unlinkSync` / `fs.copyFileSync`
  could fail with `EBUSY`/`EPERM` — the IPC call rejected and the UI was left with no message.
  The backend now catches the lock and returns a clear error, and the renderer asks for
  confirmation before deleting or importing while the server is up (new content only loads after
  a restart anyway).
- **Session uptime could appear to tick faster than one second.** The clock used a plain
  `setInterval(…, 1000)` (phase-shifted from the real server start) *and* was redrawn directly by
  `refreshUI()` on every state event, so two redraws could land a few hundred ms apart. It now
  schedules the next redraw on the next whole-second boundary of the real uptime, so visible steps
  are always ~1s regardless of when the server started or how often the UI refreshes.

### Changed
- **`server-lifecycle.js` refactor (no behaviour change).** `startServerInternal` (127 lines) was
  split into named helpers: `buildLaunchArgs`, `spawnServerProcess`, `handleAutoRestart`. The main
  function is now ~97 lines and the argument/spawn/auto-restart logic can be reasoned about (and
  tested) on its own.

## [0.5.0] — 2026-09-16

### Added
- **Linux support for the Java auto-installer and .mrpack import/export.** These
  were Windows-only and silently broken on Linux:
  - Java runtime is now fetched for the correct OS (Adoptium `windows`/`linux`/`mac`)
    in the right archive format (`.zip` on Windows, `.tar.gz` elsewhere), and the
    `java` binary is located by the right name (`java.exe` vs `java`).
  - Archive handling is now platform-abstracted (`platform.extractArchive` /
    `createArchive`): PowerShell on Windows, `unzip`/`zip`/`tar` on Linux.
  - Modpack import and export use the same abstraction, so both work on Linux.
- New `tests/java-platform.test.js` covers the platform helpers.

> **Not verified on real Linux hardware.** The Linux paths were fixed from code
> analysis only — no Linux test machine was available. They are covered by unit
> tests for the platform helpers, but the end-to-end Java install and modpack
> import/export on Linux still need a manual check on a real Linux system.
>
> **Spigot's BuildTools needs a JDK, not a JRE.** The one-click "Install Java"
> downloads a JRE (no `javac`), which is enough to *run* a server but not to
> *compile* Spigot. Pick Spigot only if you have a full JDK on the system.

### Security
- **Single-instance lock.** A second copy of the launcher now refuses to start and
  focuses the existing window, instead of racing the first on `settings.json`, the
  server folder, and the running server process.
- **`serverPath` is validated before it becomes the root for file operations.**
  `settings:save` now rejects a path that is not an existing directory, instead of
  trusting the renderer-supplied value verbatim (it drives backups, editor writes,
  player data and content deletion).
- **Player UUIDs are validated.** `player:read`, `player:save`, and the
  whitelist/ban/op toggles now reject anything that is not a plain UUID before it
  is joined into a `<world>/playerdata/<uuid>.dat` path.
- **Unhandled main-process errors are logged** (`uncaughtException` /
  `unhandledRejection`) instead of dying silently.
- New `isSafeUuid` validator + tests (validate.test.js now 47 assertions).
- **Symlink-safe path checks.** `safeTarget` now resolves the real path (not just the string)
  and re-checks it stays inside the root, so a symlink inside the server folder can no longer
  escape it. New `tests/safe-target.test.js`.
- **Input size caps in the main process** (not just the renderer): `properties:save`,
  `properties:raw-save` and `worldmap:waypoints:set` reject oversized payloads.
- **Linux live content refresh fixed.** `fs.watch({recursive:true})` is unsupported on Linux
  (it failed silently), so the content list never refreshed on file changes there. Linux now
  watches the root plus each top-level subfolder manually.
- **Backup uses a stable root snapshot** — changing the server folder mid-backup can no longer
  split one backup across two folders.
- **World Map: jump to coordinates.** A small X Z input next to the toolbar jumps the map to
  typed coordinates (`120 -340`, `120, -340`, or `120 -340 64`). New i18n keys `wm.goto` /
  `wm.gotoPh`.
- **Create-server wizard: cancel a download in progress.** A Cancel button now sits next to the
  download progress and aborts the transfer (AbortController threaded through `download()` in
  http.js → `wizard:cancel` IPC → renderer). Cancelling stops immediately without retry and is
  reported clearly. New i18n key `nsw.cancel`.
- **Create-server wizard: clearer version + Spigot checks.** Picking "specific version" now
  blocks Next when the field is empty or the typed version is definitively not in the live list
  (with a "did you mean" hint) instead of silently falling back to latest. Spigot now checks for a
  full JDK (`javac`) up front, not just a JRE, so the build fails fast with a clear message rather
  than minutes into BuildTools.
- **Removed the dead `wm.cheatNote` string** (the cheat-layer feature it described was dropped
  long ago; the key was unused in the UI).
- **Linux firewall button now copies the ufw command.** Linux cannot open the firewall without
  sudo, so the button relabels to "Copy firewall command" and puts `sudo ufw allow <port>/tcp` on
  the clipboard instead of pretending it can elevate.
- **Linux backup fails clearly when no archiver is installed.** If neither `zip` nor `tar` is on
  the system, the backup returns a clear message instead of a cryptic spawn error.

### Security
- **Modpack download URLs are now validated.** A `.mrpack` file is untrusted
  input, and its `downloads` URLs were fetched verbatim — a crafted pack could
  point at `file://` (local file read) or a private/loopback host (SSRF to the
  user's router or cloud metadata endpoint). `isSafeDownloadUrl()` now allows
  only http(s) to a public host and rejects `file:`, localhost, `::1`, `.local`,
  and IPv4 private/loopback/link-local/CGNAT ranges. Unsafe entries are skipped.
- **Renderer is now sandboxed** (`sandbox: true`), on top of the existing
  `contextIsolation` + `nodeIntegration: false`.
- **Navigation and popups are blocked.** The window refuses `window.open()` and
  any navigation away from the local `file://` UI, so a stray link or injected
  markup cannot replace the app with a remote page.
- New `tests/download-url.test.js` covers the URL allowlist.

### Changed
- **Split the largest modules for maintainability** (no behaviour change):
  - `renderer/js/08-shell.js` (622 lines) → kept as the app shell (nav, boot, live
    status) plus three focused files loaded after it: `10-properties.js`
    (server-properties tab), `11-market.js` (marketplace tab), `12-wizard.js`
    (new-server wizard).
  - `renderer/js/01-content.js` → kept the content list; the in-place file editor
    moved to `01b-editor.js` (loads between 01 and 02, since 02 calls `openEd`).
  - `main/server-lifecycle.js` → metrics sampling moved to `server-metrics.js` and
    auto-poll to `server-poll.js`; both are re-exported so existing callers and
    tests keep working.
  - The console and onboarding blocks stay in `08-shell.js` on purpose — the boot
    sequence calls them during script evaluation, so they cannot load later.
- **Fixed a boot error from the split:** `javaMajorOf` was briefly moved into the
  wizard file, but the Overview calls it during boot before that file loads. It now
  lives in `00-core.js`, which loads first.

## [0.4.0] — 2026-09-15

### Added
- **Spawn-area biomes load immediately.** At the default zoom the viewport spans far too many
  chunks to fetch, so the spawn area used to sit on the seed wash until you zoomed in. A bounded
  prefetch around spawn now fills in real biomes as soon as the map opens.
- **Reload / dimension switch no longer keep stale map data.** Reloading clears cached biomes and
  the explored-chunk mask now resets before the new dimension loads (no brief flash of the old one).
- **Checked chunks are shaded distinctly.** Chunks the launcher has read but that carry no biome
  data now render as a neutral slate instead of being indistinguishable from not-yet-loaded areas.
- **Explored-chunk scan now ignores unfinished (proto) chunks.** For worlds under 3000 chunks the
  scanner reads each chunk's `Status` and keeps only finished (`minecraft:full`) ones, so a chunk
  left half-generated by a crash no longer shows as explored. Larger worlds keep the fast
  header-only scan to avoid blocking the main process.
- **Real biome preview on the World Map.** The terrain layer now reads the
  actual biome data from your world's region files (1.18+ paletted biome
  containers) instead of the seed-based approximation. Each visible chunk is
  coloured by its real surface biome, fetched lazily for the current viewport
  and cached per region. The toggle is now labelled **Biomes**.
  - New `worldmap:biomes` IPC + `worldmapBiomes` bridge; `readBiomes()` in
    `src/main/worldmap.js` decodes the bit-packed biome palette, so only the
    chunks in view are parsed (measured ~0.7 ms/chunk on a real 26.x world).
  - Cells without loaded data still fall back to the seed wash, and the
    chunk-explored mask is unchanged.
- Two new i18n keys, `wm.loadingBiomes` and `wm.zoomInBiomes`, added to all 7
  languages for the biome loading / zoom-in hints.

### Changed
- **World Map markers are now easy to tell apart.** Spawn was previously an
  identical dot to players; it is now a 5-point star, players are filled rings
  with a dark core, and every marker has a contrast halo + stroked label.
- **World Map performance + clarity pass.**
  - Biome data is no longer fetched when the viewport is too wide (far zoom-out or a
    huge window): below a zoom threshold or above ~1600 visible chunks the map keeps
    the seed wash instead of parsing thousands of chunks, so panning can no longer
    tie up the main process. The backend per-request cap was lowered to match.
  - The map now shows a small **"Loading biomes…"** hint while a fetch is in flight
    and a **"Zoom in to see detailed biomes"** hint when the view is too wide — both
    translated across all 7 languages.
  - Marker text labels hide below a zoom threshold (no more overlapping smear when
    zoomed out) and flip to the left of the marker so they never run off the canvas.
- Localised label updates for the Biomes toggle across all 7 languages.

### Changed — Player inspector redesign
- **The player inspector is now a two-column layout** (stats + equipment on the
  left, inventory + ender chest on the right) that collapses to one column on
  narrow windows. The modal is much wider (up to 1120px / 96vw) so item names
  and ids have room to breathe instead of being truncated.
- **No more overlapping / colliding text.** The header, stat fields, section
  heads and item rows were all reworked so every flexible element can shrink
  (`min-width:0`) and long values ellipsize or wrap instead of pushing siblings
  into each other. The stat grid now auto-fits its columns, the UUID wraps
  cleanly, and the item-name column can no longer shove the count or id.
- Equipment and inventory stay as lists (per the requested design). Item rows
  now show just the slot + item name (and count for stacks); the long
  `minecraft:...` id is gone from the row (it was truncated anyway) and lives in
  the hover tooltip instead, freeing the room the name needed.

### Changed — Content file browser
- **The editor's file browser is now a collapsible folder tree** instead of one
  flat list of every editable file (a real server folder can have 500+). Folders
  show a caret and a file count; click to expand/collapse. Search still shows a
  flat, full-path list so a known filename is one glance away.

### Changed — Launcher settings tab
- **The Settings tab is now a single vertical column** instead of a staggered
  two-column grid, so the sections read top-to-bottom in a logical order with no
  gaps. Each section is numbered (01, 02, …) for a clear reading order, and the
  section subtitles are de-emphasised so the numbered title leads the eye.
- **The header (with its Apply button) is pinned** while the settings list
  scrolls, so the Apply action is always reachable.
- **The "Launcher settings" rail button** is now a normal navigation item in the
  same group as the other tabs (the dashed, pill-shaped special-case styling is
  gone).

### Fixed
- **Player inspector showed no armor or off-hand item on 1.21.5+ / 26.x
  servers.** Minecraft 1.21.5 moved a player's worn armor and off-hand item out
  of `Inventory` into a top-level `equipment` compound, and item stacks switched
  from `Count` to lowercase `count`. `readPlayerData` now reads both layouts and
  normalizes the count key; the existing legacy slot scan is kept as a fallback.
- **Player inventory item counts showed `×undefined`** on modern servers — same
  `Count`/`count` change, now normalized everywhere a stack is read.
- **"Clear inventory, armor and off-hand" left armor and off-hand behind** on
  modern servers. The player-save handler now also clears the `equipment`
  compound when it exists.
- **Blurry, dim text while scrolling.** The boot `pulseScan` animation ended on
  `filter:blur(0) saturate(1)` with `fill-mode:both`, which permanently promoted
  the whole app shell to its own GPU compositing layer and disabled subpixel
  text antialiasing. It now ends on `filter:none`.
- **Players tab search box did nothing.** `03-players.js` called `debounce()` at
  load time, but that helper is defined later in `08-shell.js`, so it threw a
  `ReferenceError` before the listener was attached. Replaced with a self-
  contained debounce.
- **World Map console error when the tab opened before the world loaded.**
  `wmVisible()`/`wmDraw()` could run with `wm.level === null` (ResizeObserver
  firing early); both now guard against it.
- **Google Fonts were blocked by the Content Security Policy**, so the UI ran on
  fallback system fonts. `style-src` now allows `fonts.googleapis.com` and
  `font-src` allows `fonts.gstatic.com`.
- **Corrupted `en.js` locale file.** It contained five duplicate blocks of the
  `wm.*` keys (Russian/German/Spanish/Vietnamese/English) stacked on top of each
  other; only the last (English) one took effect, so the UI looked fine but the
  file was a mess. Reduced to the single English block.

### Fixed — auto-update
- **Update failures were silent.** The auto-updater had no `error` handler and its IPC calls
  returned bare promises, so an offline check, a 404 asset or a bad signature left the button
  stuck on "Checking…" with no message. Errors are now surfaced to the UI (`app:update-error` +
  `onUpdateError`), every update IPC resolves `{ok:false}` instead of rejecting, and the buttons
  are wrapped so a failure always shows a reason and resets. Checking in a dev build now says so
  instead of erroring.
- **Installing an update while the server runs now warns first.** The install button asks for
  confirmation when a server is running, since installing restarts the launcher and stops it.
- New i18n keys `upd.error` and `upd.confirmRunning` added to all 7 languages.

### Fixed — downloads
- **Downloads no longer die on a brief network hiccup.** The old download used a
  single request with a hard 5-minute total timeout: a slow-but-healthy 80 MB jar
  could be aborted because the wall clock ran out, and one dropped packet killed
  the whole transfer with no retry. The timeout is now **stall-based** (it only
  fires after 30 s with no bytes received), a failed attempt is **retried** up to
  4 times with backoff, and — when the server supports it — the transfer
  **resumes** from the bytes already on disk via an HTTP `Range` request instead
  of starting over. Partial data is kept in a `.part` file between attempts.
- **A failed Java install can no longer wipe a working Java.** The auto-installer
  used to delete the existing runtime folder *before* extracting; a bad extract
  then left the user with no Java at all. It now extracts into a staging folder
  and only swaps it in after `java.exe` is confirmed present.

### Tests
- New `tests/player-equipment.test.js` covers both the modern `equipment`
  layout and the legacy Inventory-slot layout.
- New `tests/download-resume.test.js` covers clean download, resume after a
  mid-stream drop (Range-capable server) and restart after a drop
  (non-Range server).

## [0.3.1] — 2026-09-15

### Changed
- **README rewritten end to end.** Moved the focus from marketing to practical
  use: a step-by-step quick start, an expanded Troubleshooting section built
  from real bug reports, a FAQ, a Data & privacy section, Known limitations, a
  Roadmap, and an Architecture overview for contributors. Added three UI
  screenshots.
- **CONTRIBUTING.md updated** to match the v0.2.0+ split structure (it still
  referenced the old `app.js` / `locales.js` / `style.css` files). Documents the
  three-layer main/preload/renderer design, the load-order rules for the
  renderer, the stable-IPC-channel rule, and the shared validators.

### Added
- `docs/` folder with three screenshots (Overview, World Map, Marketplace).

### Removed
- `check-i18n.js` and `.github/workflows/pages.yml` — leftovers from the
  marketing website, which is no longer part of this repository. Only the
  release workflow remains.

## [0.3.0] — 2026-09-09

### Added
- **Force stop** button in the top bar: terminates the server process tree
  immediately, even while starting or stuck stopping. Confirms first
  (unsaved progress may be lost), suppresses auto-restart. New
  `server:force-stop` IPC (`src/main/kill.js` shared kill-tree).
- **World Map upgrades**
  - Click a marker (player / spawn / waypoint) for a popup with exact XYZ,
    dimension and a Copy button; clicking empty map shows that point's coords.
  - Live layer: while the server runs and the tab is open, player positions
    re-read every 15s (camera untouched) and explored chunks re-scan every
    45s. Player dots carry the save-file mtime shown as "saved HH:MM:SS".

### UI — PULSE SYSTEM redesign
- New motion system (`css/08-motion.css` + `css/09-pulse.css`): direction-aware
  tab slide, modal rise, opacity-only list refresh, global `prefers-reduced-motion`
  kill-switch, one-time boot scanline.
- **Pulse Wave**: 8 ticks in the command bar beating on each ~5s server poll
  while running — the launcher's live heartbeat.
- Rail nav: hairline left-tick signature, active halo, softer settings break.
- Console rebuilt as a fixed-viewport terminal: dense rows, timestamps,
  per-level left-border tint, segmented filters, log-line enter animation.
  Long lines now wrap/scroll in place instead of stretching the tab.
- Players roster densified (38px rows, smaller avatar/buttons), hover lifts
  removed app-wide in favour of border/ink feedback.
- Toasts are queued (max 3), bottom-left, styled per success/error.
- Overview hero: name + status pill + plain sentence, problems-only setup
  checklist, single 5-cell stats row.

### Refactor
- Split `marketplace.js` into `marketplace.js` (remote catalog) +
  `modpacks.js` (`.mrpack` import/export).

### Bug fixes
- **Start button dead on launch**: backend initializes before the window opens
  and boot re-syncs if Java/files were missing.
- **RAM/CPU showing 0 / "—"**: PowerShell culture decimal — `Number("45,6712")`
  was NaN. Metrics now run under `InvariantCulture` and a `parseMetricValue`
  normalizes comma decimals (fixes vi-VN / de-DE / pt-BR systems).
- **World Map blank tab**: the load-time `switchTab` capture threw after the
  GUI split; lazy-load moved into `switchTab`, readers never reject.
- `settings:get` / `files:get` never reject; `server:start` always resolves
  `{ok:false}` with a reason instead of rejecting silently.
- Console no longer grows unbounded with long log lines (fixed viewport).
- Force-stop added `server:force-stop` + `tests/force-stop.test.js`,
  `tests/metrics-parse.test.js`, `tests/worldmap-wiring.test.js`.

## [0.2.0] — 2026-09-09

### Refactor
- Split the 1088-line `src/main.js` into a thin wiring file plus 10 focused
  modules (`context`, `server-lifecycle`, `backups`, `players`, `marketplace`,
  `wizard`, `settings-handlers`, `content-handlers`, `app-lifecycle`, `kill`,
  `validate`). All 45 IPC channels unchanged.
- Split the renderer monoliths: `app.js` (1704 lines) → `renderer/js/` (9 files
  by tab), `style.css` (1114 lines) → `renderer/css/` (8 files),
  `locales.js` (175 KB) → `renderer/locales/` (one file per language).

### Security
- Validate the firewall port inside `platform/win32.js` and `platform/linux.js`
  (defense in depth against command injection into the elevated PowerShell).
- Validate player names (`/^[A-Za-z0-9_]{3,16}$/`), ban reasons and console
  commands (single-line only) in backend and renderer — blocks stdin command
  injection such as `kick Notch\nstop`.
- Backup restore/delete now require a plain `.zip` basename inside
  `observerlauncher-backups` (no more `../world/x.zip` escapes).
- Linux restore pre-lists archives and refuses entries with absolute paths or
  `..` segments (zip-slip); world names are validated and passed after `--`
  so `-prefixed` names can't become CLI flags.

### Bug fixes
- Fixed Start button dead on launch: backend now initializes (server path +
  Java detection) before the window opens, so the first `settings:get`
  snapshot is already correct; boot also re-syncs once if Java/files are
  missing. Added `tests/boot-state.test.js`.
- `settings:get` / `files:get` never reject anymore (safe empty snapshot).
- `server:start` always resolves `{ok:false}` with a reason instead of
  rejecting silently; Start/Stop buttons toast every IPC failure.

### Features
- New **Force stop** button (top bar): terminates the server process tree
  immediately, even while starting or stuck stopping. Confirms first
  (unsaved progress may be lost), suppresses auto-restart. New
  `server:force-stop` IPC plus `tests/force-stop.test.js`.

### UI
- New motion system (`css/08-motion.css`): direction-aware tab slide,
  modal rise, opacity-only list refresh, global `prefers-reduced-motion`
  kill-switch.
- Overview hero redesigned: identity (name + status pill + plain sentence),
  problems-only setup checklist, one-line meta visible while running, and a
  single 5-cell stats row (players · TPS · CPU · RAM · allocate RAM).

## [0.1.0] — initial experimental release
