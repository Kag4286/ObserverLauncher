# Changelog

All notable changes to ObserverLauncher are documented here.
Each version section is written as plain-English release notes and automatically synced to the GitHub Draft Release when a `v*` tag is pushed (via `scripts/extract-release-notes.js`).

Older history (v0.1.0 to v11.0.1) is archived in [docs/CHANGELOG-archive.md](docs/CHANGELOG-archive.md).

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
