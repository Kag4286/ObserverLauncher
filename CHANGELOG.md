# Changelog

All notable changes to ObserverLauncher are documented here.
Each version section is written as plain-English release notes and automatically synced to the GitHub Draft Release when a `v*` tag is pushed (via `scripts/extract-release-notes.js`).

Older history (v0.1.0 to v11.0.1) is archived in [docs/CHANGELOG-archive.md](docs/CHANGELOG-archive.md).

## [15.0.0] - 2026-12-26

### Engine Integration & Rust Server Compatibility
- **Horizon Dedicated Server Re-integrated (Tier 2 Experimental):** Restored support for [Horizon](https://github.com/horizon-rust/horizon) (`LGPL-3.0-or-later`) following its return to GitHub. Downloads Nightly builds via the official signed CDN index (`dl.playhorizon.dev/dist/releases.json`) with GitHub fallback and strict host allowlisting, dynamically detects target MC version from `research-lock.json` (`26.3` -> `26.4.1`) for one-time `horizon-prepare` (Java 25), syncs `server.toml` (2026-12 schema), discovers `.hmod` plugins, and supports supervised exit code `75` restarts and `[horizon] force-stop-v1`.
- **PumpkinMC `0.3.0+26.4-26.70` & `26.4.1` Breaking Changes Sync:** Preserved Pumpkin's native `world.chunk.type = "pump"` default (no longer coerced to `"anvil"`), migrated Bedrock config to `[networking.bedrock.nethernet]` (with legacy read fallback), added `[networking.management]` MSMP support without exposing secrets, aligned `view_distance` (`2..=64`), `simulation_distance` (`16`), and `max_players` (`1000`), flagged removed Intel macOS (`darwin/x64`) builds explicitly, and added `.pump` + `server.toml` seed detection in World Map.

### Desktop UX, Worlds & Content Overhaul
- **Free-Typing RAM Allocation Studio:** Fixed mid-keystroke input hijacking; added decimal GB editing, a `GB | MB` unit toggle, MB-accurate `-Xms`/`-Xmx` JVM flags (`-Xmx3584M` for `3.5 GB`), and a custom RAM input in Beginner Mode.
- **Resizable Player List & Inspector Split:** Widened the default roster (`clamp(380px, 34%, 520px)`), added a draggable & keyboard-accessible vertical splitter persisted in `localStorage`, and added an **Expand List / Show Inspector** toggle.
- **Content Filter Count Fix:** Fixed `ReferenceError: renderConflictBanner is not defined` in `01-content.js`, synced filter counts when switching kinds, scoped issue counts to the active kind, and excluded `observerlauncher-content-backups` from `datapacks[]` and the Config Editor.
- **Updates Modal 2.0:** Added offline embedded icons to every update row, kind filter chips, search, per-row Update buttons, external project links, collapsible Up-to-date/Manual list, and chunked 64-hash Modrinth lookups (removing the 40-file cap).
- **Multi-Version World & Dimension Backups (`world-layout.js`):** Detects Paper/Spigot split worlds (`_nether`/`_the_end` + `bukkit.yml` `world-container`), classic `DIM-1`/`DIM1`, modern MC 26.2+/26.4 `dimensions/minecraft/*`, custom modded dimensions, and `.pump`/`.mca`/`.linear` chunk formats; adds dimension pills and per-dimension Backup actions in the Worlds tab plus `server.toml` in Full Snapshots.

### Security Hardening & MCP Fixes
- **Deep Security & Bug Audit Hardening:**
  - Restores for single-dimension backups (`world/DIM-1`, `world/dimensions/<ns>/<name>`) now stage/replace only those subdirectories instead of wiping unrelated worlds, and protected-folder checks (`observerlauncher-backups`) are case-insensitive.
  - Horizon Linux `.tar.gz` extraction inspects archives with `tar -tvzf` to reject symlinks/hardlinks/devices/FIFOs before extraction; removed untrusted `ghfast.top` mirror from `pumpkin.js`, pinned immutable Horizon `nightly-*` tags, and deleted stale `.part` files when switching mirrors or on HTTP `416` mismatch.
  - Added SHA-1 verification for Mojang client/server/library downloads in `horizon-prepare.js`, `maxOutputLength` / bounds / zip-bomb caps in `jar-reader.js`, bounded Horizon exit-code-`75` restarts, and newline stripping in `docker.js` generated `Dockerfile`/`docker-compose.yml`.
  - Fixed `DANGEROUS_KEYS is not defined` in `horizon-config.js`, quoted leading-zero TOML strings, IPv6/escaped `address` + TPS clamping in `pumpkin-config.js`, post-download backup ordering and case-insensitive rename handling in `content-updates.js`, symlink `realpath` checks in `editor.js` and `files:open`, and `level-name` validation in `server-files.js`.
  - Remote Access & MCP: gated `/backups/download` to Admin tokens only, prevented Viewer tokens from resetting the Admin brute-force lockout, scrubbed secrets/PII from SSE `log` and MCP console/crash/log tools, upgraded `maskSecrets()` to redact quoted single-line JSON/YAML secret keys, blocked `SECRET_KEY_RE` writes in `set_property` / `apply_fix`, wrapped `decodeURIComponent` safely in `resources.js`, and added `lstatSync` symlink checks in `tailLogFile` / `resolveCrashReport`.
  - UI fixes: fixed Viewer token & QR role selector field mismatch in `07-overview.js`, fixed MB-unit JVM preset/preview calculation and `0.5..64` GB bounds in `08-shell.js`/`07-overview.js`/`java.js`, fixed Updates Modal icon glyph fields (`glyph.color`/`glyph.text`) and active-only issue count in `01-content.js`, fixed `reqSeq` race in `03-players.js`, `dimsBar` placement in `04-worlds.js`, Windows reserved subfolder validation in `12-wizard.js`, and session wipe on Forget token in Remote Web UI.
- **Dependencies:** Updated `electron` `44.9.3 -> 44.13.3`, `electron-updater` `6.8.9 -> 6.8.11`, `electron-builder` `26.15.3 -> 26.18.0` (eliminates critical `cross-spawn` vulnerability), and `@playwright/test` `1.64.1 -> 1.66.1`. (`electron-updater` still ships transitive `semver@7.7.4` moderate ReDoS upstream.)
- **Previous v15 Hardening:** Added `lstatSync` symlink refusal across content deletion (`content:delete`, `tDeleteContent`), content import, and Remote backup download/delete; added `smol-toml` syntax validation in raw TOML saves; moved `editor:save` snapshots to after write validation; added `MAX_BUFFER` enforcement in `rcon.js:decodePacket` and stdout/carry caps in `tunnel.js`; encrypted and redacted `remoteViewerToken`; added `permissions-policy` header to Remote responses.
- **MCP Fixes:** Fixed numeric coercion and `0.5..64` GB bounds in `tSetSetting`, added proxy check in `tGetNetworkInfo`, validated paths before confirmation prompts in `server.js`, masked secrets in JSONL audit logs, cleaned up `BUILD_TOOLS` handling and capped `resources/subscribe` (max 20, auto-stop on 5 failures) + 4 MB `fetchResource` cap in `bridge.js`, and added Horizon health checks in `doctor.js`.

### Remote Access 3.0 (Full Stack)
- **Dual-Token Roles & Offline QR Connect:** Added an optional always-read-only **Viewer Token** alongside the **Admin Token**, a zero-dependency SVG QR generator (`qr-svg.js`) with optional `#token=` quick-login (stripped from URL history immediately), live SSE client counter, and Tailscale / LAN / Loopback address badges.
- **Remote Web Dashboard 3.0 (PWA):** Installable web app (`manifest.webmanifest` + SVG icon) with desktop top tabs and mobile bottom navigation across **Overview** (inline SVG TPS/CPU/RAM sparklines + fixed mobile 2x2 metrics grid), **Console** (level filter chips, Pause, Download log, ANSI stripping), **Players** (OP/Deop, Gamemode, Kick/Ban with reason, Whitelist), **Backups** (Full Snapshot, Download, Restore, Delete, dimension pills), **Config** (live properties editor), and **Content** (list + Check Updates) in all 7 languages.

## [14.0.0] - 2026-12-16

### Minecraft 26.4 & Modded Worldgen Compatibility
- **World Map MC 26.4 Support (`worldmap.js`):** Added support for Minecraft 26.4's lowercase `status` chunk tag, 16x16x16 per-block biome palettes (4,096 entries per section, auto-detected without breaking 4x4x4 saves from 1.18-26.3), and the new `Data.spawn.pos` spawn format.
- **Deeper Modded Worldgen Support (`worldmap.js`):** Replaced the hardcoded `y >= -64` surface scan floor with dynamic `minY` computed from chunk `yPos` and lowest section `Y`, supporting modded worldgen datapacks/mods that extend below `Y = -64`.
- **Player Inspector Texture Mirror (`textures.js`):** Added `26.4`, `26.3`, and `26.2` directly to `MIRROR_VERSIONS` so newly introduced items and assets resolve cleanly.

### Player Inspector 3D Model Fixes
- **Curved Vanilla Elytra & Clean Switching (`stage3d.entry.js`):** Rebuilt the default Elytra texture with a transparent curved silhouette matching `skinview3d.ElytraObject` UVs, fixed Elytra/Cape persistence when switching players (`viewer.resetCape()`), and wired **Toggle Armor** to hide/show Elytra.
- **Shield Scale & Positioning (`stage3d.entry.js`):** Unified front/back vanilla shield textures and adjusted shield size and forearm placement so shields sit cleanly outside the arm without clipping.

### Packaging, CI & Maintenance Hardening
- **Pure-JS `.mrpack` Export (`modpacks.js`):** Replaced the final external `zip` archive call with pure-JS `yazl` (`writeMrpackArchive`), eliminating Linux `zip` CLI dependency and `.tar.gz` fallback edge cases.
- **Nightly Upstream Adapter Contract Tests (`scripts/check-adapters-live.js`, `.github/workflows/test.yml`):** Added automated live contract checks across Mojang, Paper, Purpur, Fabric, Adoptium, Modrinth, Pumpkin, and Leaf so upstream API changes are caught automatically on schedule.
- **Clear Support Tiers & Issue Triage (`README.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/bug_report.yml`):** Documented Tier 1 vs Tier 2 engine support tiers, v14.x Stability & Maintenance Mode, and required `launcher.log` + engine tier fields in bug reports.

## [13.2.1] - 2026-12-14

### Bugfixes
- **1-Click Client `.mrpack` Sync (`client-sync.js`):** Fixed Modrinth CDN detection to read `sourceUrl` (matching the manifest written by Marketplace/Modpacks/Updates) so Modrinth mods export as lightweight index links instead of bundling full `.jar` files into overrides; fixed server-only side filtering to read `env.client` / `env.server`.
- **120s Auto-Rollback & Version Upgrade Safety (`server-lifecycle.js`, `server-upgrade.js`):** Auto-rollback now triggers strictly on abnormal crash exits (`code !== 0`) rather than clean `/stop` exits (`code === 0`), and MC version upgrades confirm the content-update session immediately so a crash on the new server jar never rolls mods back to the old MC version while keeping the new jar.
- **Lossless Player Snapshot Restore (`player-snapshots.js`):** Captures and restores raw `Inventory`, `equipment`, and `EnderItems` NBT tags when offline, preserving enchantments, custom names, armor trims, durability, Shulker Box contents, and MC 1.21.5+/26.x `equipment` slots (with an MC 1.21.5+ equipment fallback for legacy snapshots).
- **World Map, Dropdown, Theme Charts & Worker Polish:**
  - Stopped `worldmapBiomes` IPC polling loop every 120ms when zoomed out with `truncated: true`.
  - Returned portalled `.ol-dd-panel` elements back to their owner wrapper on close and garbage-collected orphaned panels on re-render.
  - Invalidated cached canvas chart colors and redrew Performance charts immediately when switching Personal Themes.
  - Lazy-initialized the optional World Map tile Web Worker on first call instead of spawning an idle thread at startup.
- **MCP, Remote UI & Multi-Instance Reliability:**
  - Synced all MCP prompt templates (`prompts.js`) and `bridge.js` instructions to the active 30-tool set (removing stale references like `plan_modpack`, `explain_crash`, `read_server_log`, `validate_config`), and removed `safe_restart` from `LIFECYCLE_TOOLS` so destroy-tier restarts always require confirmation.
  - Fixed Remote Web UI `.dot.on` / `.stream-badge.live` status classes, 4-column `.metrics-bar` grid, and `.m-ram*` bar styling.
  - Updated `headless.js` `stop()` to gracefully shut down every running instance (not just the active one) and ensured `startServerInternal()` auto-detects Java for secondary instances started via Remote UI or MCP.

### Security & CI
- **IPC & Network Hardening:** `ipc-guard.js` now wraps `ipcMain.on` / `once` (protecting `mcp:confirm-response` and `orphan:resolve`) and fails closed when an event object lacks `senderFrame`; `http.js` now enforces `assertPublicHost(..., { strict: true })` on every download hop; escaped untrusted filenames and player names passed into `confirmDialog()`.
- **Release Gate:** Updated `.github/workflows/release.yml` to run the full `npm test` suite before building and uploading release installers.

## [13.2.0] - 2026-12-14

### What's New: Personal Theme Adjustment & Native Motion 2.5
- **Personal Theme Customization (Settings -> Personal):**
  - Added 5 curated surface themes (**Obsidian Dark**, **Warm Carbon**, **Midnight Blue**, **OLED Black**, and **Soft Light** with high-contrast SVG icon inversion) with instant live preview and View Transitions cross-fade.
  - Added custom **Accent Color** swatches + architectural color picker powered by Chromium 152 OKLCH relative color derivation (`oklch(from ...)` & `color-mix(in oklch, ...)`) with automatic WCAG contrast ink calculation and optional **Subtle surface tint**.
  - Added local **Custom Background Wallpaper** support (PNG/JPG/WebP magic-byte validated, safely copied into app data, strict data-URI & main-process sanitization) with custom-styled **Blur** and **Overlay dim** sliders, frosted padded panels across all 10 tabs, and 1-click **Reset theme**.
- **Native Motion 2.5 & GUI Polish (0 kB dependencies):** Enabled `interpolate-size: allow-keywords` for smooth native `<details>` accordions, `document.startViewTransition()` theme cross-fades, precomputed `linear()` spring easing, and refined tactile press feedback (all respecting `Lite` mode and `prefers-reduced-motion`).
- **Offline Mod, Plugin & Datapack Icons in Content Manager:** Automatically extracts embedded icons directly from Fabric (`fabric.mod.json`), Quilt (`quilt.mod.json`), Forge/NeoForge (`mods.toml` / `neoforge.mods.toml`), plugin jars (`icon.png`/`logo.png`), and datapack folders/zips (`pack.png`) with magic-byte verification and LRU caching, zero network calls.

### What's New: No-Port-Forward & Tunnel Overhaul (Pinggy TCP/UDP + Playit.gg)
- **Instant Java Quick Share (Pinggy TCP, Zero Account):** Exposed ObserverLauncher's built-in Pinggy TCP tunnel directly in Overview -> **Play over the internet (No port forwarding)** with a 2-tab provider switcher (**Quick Share** vs **Permanent Address**). Generates a clean `host:port` Java address (no `tcp://` prefix) in seconds using the OS OpenSSH client, with a live 60-minute expiry countdown and automatic cleanup when the server stops.
- **Playit.gg Portable + Service Hybrid Runner:**
  - Replaced blocking `spawnSync` calls with async execution and added a managed foreground runner for portable Playit binaries downloaded from GitHub (while remaining 100% compatible with existing Playit system services).
  - Automatically parses `https://playit.gg/claim/...` links (surfacing a 1-click **Claim Playit agent** banner) and allocated public tunnel domains (`*.gl.joinmc.link`, `*.gl.at.ply.gg`, `*.tun.ply.gg`, `*.playit.gg`) directly into the share box.
  - Added the missing **Stop Playit** button, fixed silent validation errors on manual address entry (now normalizes accidental `tcp://` prefixes and shows clear toasts), and updated Bedrock Pinggy UDP with separate **Copy Host** and **Copy Port** controls.

- **Memory & JVM UX Overhaul:**
  - Added an interactive RAM slider, a live color-coded **System RAM Headroom Meter** (green / amber / red with OS-headroom warnings), a **Match Min = Max** lock toggle, and expanded quick presets (`2`, `4`, `6`, `8`, `12`, `16 GB`).
  - Upgraded the JVM arguments input to a resizable multi-line monospace editor with a **Clear** button, automatic `-Xms`/`-Xmx` syncing when RAM changes, active preset highlighting, and real-time flag compatibility checks (ZGC Java 21+, `UseCompactObjectHeaders` Java 25+, duplicate `-Xmx`, invalid characters).
- **CLI & Headless Mode Fixes and New Commands:**
  - Fixed a bug in `src/headless.js` where `stopAllPinggy()` was called without `ctx` (leaking Pinggy `ssh` processes on shutdown) and added complete teardown of background timers and file watchers on exit.
  - Added `observer props`, `observer content`, `observer updates`, `observer tunnel`, and `observer headless` commands, plus richer human-readable output for `players` and `doctor`.
- **Server Version Upgrade Bugfixes:**
  - Fixed stale preflight state when switching target versions in the Upgrade modal (now resets preflight and requires re-check), fixed the in-modal **Install Java** button to install the target version's required Java major (e.g. Java 21 / 25) instead of the old jar's Java requirement, blocked closing the modal mid-upgrade, surfaced partial mod/plugin update errors with a warning toast, and localized all remaining Upgrade report headings across all 7 locales.
- **Third-Party Attribution:** Updated `NOTICE` to document all v12+ runtime and build dependencies (`skinview3d`, `three`, `smol-toml`, `yaml`, `yauzl`, `yazl`, `esbuild`) and third-party platforms.

### Fixes: Player List Integrity & Player Inspector Stability
- **Accurate Online / Offline Player Tracking:**
  - Removed the `window.wm.players` fallback injection in `buildPlayerRows()` that accidentally marked offline World Map `.dat` players as **Online** whenever the server was running.
  - Hardened `/list` and join/leave console parsing in `parseServerLine()`: strips rank/status tags (e.g. `[Admin]`, `(AFK)`), prevents wrapped/empty `/list` responses with `count > 0` from wiping online players, ignores chat-line join spoofing, handles `(formerly known as ...)` joins, and deduplicates join/leave case-insensitively.
- **No More Wrong Names, Split Rows, or Uninspectable Players:**
  - Cross-resolves `.dat` UUIDs against `ops.json`, `whitelist.json`, and `banned-players.json` before falling back to 8-character hex stubs, and deduplicates `usercache.json` entries by newest `expiresOn` timestamp.
  - Merges roster rows by **both UUID and lowercase username** (always preferring real usernames over 8-char hex stubs) and resolves missing UUIDs automatically before calling `player:read`.
- **Reliable Player Head Avatars & Skin Loading:**
  - `getHeadAvatarHtml()` and Inspector header skin lookup now pass `(uuid || name, name)` so FabricTailor, SkinsRestorer, and offline-mode Mojang username fallback work consistently in the roster as well as the 3D stage.
  - Added `onerror` recovery in `cropPlayerHead()` so failed loads never wedge `pendingHeadFetches`, and replaced cache-size checks with `headAvatarEpoch` so refreshed skins always re-render immediately.
- **Smoother Player Inspector UX:**
  - Guarded `renderPlayers()` against clearing `selectedPlayer` mid-load, kept the Inspector form visible with a subtle loading state while switching players, added an `equipGen` race guard in `stage3d.entry.js`, and updated held items in place without tearing down WebGL.

## [13.1.2] - 2026-12-12

### What's New: Player Inspector 3.3
- **Authentic Cutout Armor Rendering (Zero Holes / Zero See-Through):** Switched 3D armor materials to match Minecraft's `RenderType.armorCutoutNoCull` (`transparent: false`, `alphaTest: 0.5`, `DoubleSide`, `depthWrite: true`), eliminating alpha-sorting bleed-through and hollow backface gaps inside helmet visors, sleeves, leggings, and boot cuffs. Aligned armor geometry, pivots, and UV normalization (64x32 and HD sheets) to exact vanilla `HumanoidArmorModel` dimensions.
- **In-Game Accurate 3D Held Items, Tools & Blocks:**
  - Added dedicated `rawitem` and `rawblock` protocol channels in `textures.js` so 3D held items use crisp 16x16 vanilla sprites/block textures instead of extruding 256x256 isometric inventory renders.
  - Held blocks now render as true 3D cubes (`6x6x6` px) using vanilla `block/block` `thirdperson_righthand` transforms (`[75, 45, 0]`, scale `0.375`).
  - Rebuilt Mainhand and Offhand transforms using exact vanilla MC 1.21+ `ItemInHandLayer` + `ItemTransform` specs for swords/tools (`item/handheld`), rods, maces, flat items (`item/generated`), bows, crossbows, 3D tridents, and shields, and fixed modded held item URLs (`itemmod/<ns>~<name>.png`).

## [13.1.1] - 2026-12-11

### What's New
- **Datapack & `.mcfunction` File Editor Overhaul:**
  - **Deep Datapack Tree Discovery:** Raised file scanner depth (`5 -> 14`) and file cap (`800 -> 4000`) while pruning binary world directories (`region/`, `entities/`, `poi/`, `playerdata/`), so deeply nested datapack functions (`world/datapacks/<pack>/data/<ns>/function/.../*.mcfunction`) are now fully discoverable and editable.
  - **`.mcfunction`, `.snbt` & `.mcmeta` Support:** Added dedicated syntax highlighting for `.mcfunction` (commands, `execute` subcommands, `@p/@a/@e/@r/@s/@n` selectors, `$` macros & `$(var)` interpolations, resource locations, coordinates, and comments), `.snbt`, and `.mcmeta` (plus Format JSON support for `.mcmeta`).
  - **Real-Time `.mcfunction` Linter:** Flags leading `/` mistakes, unbalanced `{}`/`[]`/quotes, unknown selectors, and empty macro lines with click-to-jump line navigation.
  - **Create & Delete Files + Quick Category Filters:** Create new `.mcfunction`, `pack.mcmeta`, or config files directly from the File Browser (with starter templates), delete files safely, and filter by `All`, `Datapacks`, `Functions (.mcfunction)`, or `Configs`.
  - **1-Click Datapack Editing & `/reload`:** Added an **Edit** button on every datapack in Content -> Datapacks (auto-expanding folder packs or offering 1-click ZIP extraction to edit), an in-editor **Find & Replace** bar (`Ctrl+F` / `Ctrl+H`), **Go to Line** (`Ctrl+G`), comment toggle (`Ctrl+/`), and a `/reload` button in the editor toolbar when editing datapacks on a running server.

## [13.1.0] - 2026-12-10

### What's New
- **Full 7-Locale i18n Parity:** Localized all v13.0.0 and v13.1.0 features (Client Modpack Sync, Instance Diff, Chunk Pruner Heatmap, Mod Bisect Wizard, Visual Slot Editor, Content Updates Modal, 3-Step Upgrade, Lag Spike Timeline, and Beginner Mode 2.0) across all 7 languages (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`).
- **World Map 2.1 (Chunk Pruner Heatmap & Drag-Select):** Visualize prunable (red), kept (green), and protected (blue) chunks directly on the World Map, and drag-select regions to pin protected zones or mark chunks for manual pruning.
- **Mod Bisect Wizard:** Built-in binary-search crash isolator for modded servers. Automatically pins core library mods (such as Fabric API), splits active mods in half across test runs, isolates the exact crashing mod in ~6-7 steps, and restores your original enabled/disabled states.
- **Player Inspector 3.2 (Ender Chest Editing & Item ID Picker):** Visually edit Ender Chest slots (`enderchest.0..26` live or `EnderItems` offline with automatic backup) and pick items using a searchable icon dropdown instead of typing `minecraft:` IDs by hand.
- **Full Server Snapshots:** Create and atomically restore complete server snapshots (`world/` + `mods/`/`plugins/` + `config/` + `server.properties`), automatically excluding `logs/`, `cache/`, `libraries/`, `versions/`, and backup folders.
- **Beginner Mode 2.0:** Added a one-click **World Backup** and simple **RAM Preset** strip directly on Overview, restored a clean sidebar exit pill (**Beginner mode · Show all tools**), fixed the hidden Share Card tunnel hint & empty Copy state, and decluttered Settings, Server Properties, and Console for first-time hosts.

### Fixes & Performance
- **Non-Blocking World Map Heatmap:** Moved chunk pruning scans off the Electron main thread into a dedicated `worker_threads` worker with per-threshold caching so large worlds no longer freeze the UI.
- **Smooth Player Inspector 3D & Icons:** Stopped rebuilding the 3D WebGL stage and DOM grids on every background item download (now updates only matching icons in place and rebuilds 3D only when armor/trim textures arrive), fixed `iso3d-v2` block render cache hits, and fixed Item Picker icon URLs (`tex://`).

## [13.0.0] - 2026-12-10

### What's New
- **1-Click Client Modpack Sync (`.mrpack`) & Instance Diff:** Export a ready-to-play client modpack for Prism Launcher or Modrinth App in one click. Automatically strips server-only mods, embeds `servers.dat` with your server/Playit address, and optionally attaches your active resource pack. Compare mods, plugins, datapacks, and key configs between two instances (such as Test vs Live) before promoting updates.
- **World Map 2.0 (Chunk Pruner & Overlays):** Safely trim rarely-visited chunks (`InhabitedTime` threshold + spawn radius protection) across `region/`, `entities/`, and `poi/` with an automatic pre-prune backup. Added Last Death markers, Overworld <-> Nether (1:8) portal links, and off-main-thread tile rasterization.
- **Config Editor 2.0:** Real-time syntax validation for `.yml`, `.toml`, and `.json` files that blocks broken saves (with a power-user Save Anyway option), curated Visual/Raw forms for `paper-world-defaults.yml`, `purpur.yml`, `spigot.yml`, `bukkit.yml`, and `geyser/config.yml` that preserve your comments, plus rolling per-file snapshot history with diff & restore.
- **Player Inspector 3.1 (Visual Slot Editor, Timeline Diff & Native Item Renders):** Edit, enchant, trim, or clear any Inventory, Armor, or Offhand slot visually (Live `/item replace` across MC <1.20.5, 1.20.5-1.21.4, and 1.21.5+/26.x, or Offline `.dat` with automatic backup). Compare any two player inventory snapshots side by side, and enjoy crisp 256x256 in-game item/block renders powered by `mc-assets` with permanent disk caching.
- **Lag Spike Timeline & Spark Profiler Integration:** Automatically records lag spikes (TPS < 16 or MSPT > 65ms) with online players and recent console logs, and adds one-click Spark profiler actions with clickable `spark.lucko.me` report links directly in the Performance tab.
- **Redesigned Marketplace Dependencies, 3-Step Version Upgrade & Content Updates Modal:**
  - Marketplace Install Modal groups dependencies into Required (auto-checked), Optional, Installed, and Incompatible, installing selected dependencies + main package in one unified progress flow.
  - Upgrade Version Assistant now guides you through 3 clear steps (Target & Java -> Expandable Compatible/Incompatible/Untracked breakdown -> Live 4-stage progress tracker).
  - Content tab now has a dedicated **Updates** button with count badge opening a full Updates Review Modal with per-item checkboxes, version arrows (`Current -> Latest`), and inline Undo/Rollback.

### Fixes & Security
- **Fabric & Multi-Loader Spark TPS/MSPT:** Fixed Fabric `(Minecraft) [⚡]` Log4j prefix parsing, blank-line/interleaved-log resilience, RCON-to-stdin fallback for async `spark tps`, `/tick query` derived TPS on MC 1.20.3+, and Spark detection on adopted running servers.
- **Security Hardening:** Enforced OS Save Dialog on `modpack:export-client` (blocking arbitrary IPC `destPath`), escaped filenames in confirmation dialogs against DOM XSS, added 2 MB size caps to config validation/visual parsers, hardened Chunk Pruner against corrupt/oversized chunks, and aligned offline `.dat` enchantment NBT format across MC 1.20.5-1.21.4 and 1.21.5+.

## [12.1.0] - 2026-12-09

- **Player Inspector 3.0 Visual Overhaul:** Full armor trim compositing across all 11 vanilla palettes, animated enchantment glint masked to opaque pixels, zero Z-fighting armor hierarchy, skin-matched lighting for dark armor sets (such as Netherite) and dyed leather, 3D voxel-extruded held items, and pixel-art 3D shields.

## [12.0.0] - 2026-12-08

- **Curated Pure-JS Dependencies & Build Pipeline:** Adopted streaming `yauzl`/`yazl` ZIP handling, spec-compliant `yaml` and `smol-toml` parsers, HTML partials build (`scripts/build-ui.js`), and curated the Local MCP Server to 30 core tools.
- **Player Inspector 3.0 & Multi-Mod Skins:** Powered by `skinview3d` with portrait 3D stage, animated poses, inventory snapshots, and skin resolution across FabricTailor, SkinsRestorer (plugin & mod), Suiranoil SkinRestorer, and Mojang API.
- **Datapack Overlap Detection & Cleanup:** Replaced namespace collision false positives with concrete file-overlap checks, scoped conflict banners per sub-tab, and removed discontinued Horizon engine support.
