# Changelog

All notable changes to ObserverLauncher are documented here.
Each version section is written as plain-English release notes and automatically synced to the GitHub Draft Release when a `v*` tag is pushed (via `scripts/extract-release-notes.js`).

Older history (v0.1.0 to v11.0.1) is archived in [docs/CHANGELOG-archive.md](docs/CHANGELOG-archive.md).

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
