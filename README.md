<div align="center">

<img src="build/icon.png" width="80" alt="ObserverLauncher icon">

# ObserverLauncher

**Desktop Minecraft server launcher and manager for Windows and Linux.**
Host Java or Rust servers on your own PC, share with friends without router port forwarding, inspect players in 3D, prune worlds from a built-in map, and customize the entire app to match your setup.

[![Release](https://img.shields.io/github/v/release/Kag4286/ObserverLauncher?style=flat-square&logo=github&color=347d39)](https://github.com/Kag4286/ObserverLauncher/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Kag4286/ObserverLauncher/total?style=flat-square&logo=github&color=0969da)](https://github.com/Kag4286/ObserverLauncher/releases)
[![Build & Tests](https://img.shields.io/github/actions/workflow/status/Kag4286/ObserverLauncher/test.yml?branch=main&label=tests&style=flat-square&logo=githubactions&logoColor=white)](https://github.com/Kag4286/ObserverLauncher/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache_2.0-blue?style=flat-square&logo=apache)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows_%7C_Linux-2ea44f?style=flat-square&logo=windows&logoColor=white)](https://github.com/Kag4286/ObserverLauncher/releases/latest)

[Website](https://kag4286.github.io/ObserverLauncher/) · [Releases](https://github.com/Kag4286/ObserverLauncher/releases/latest) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

<br>

<img src="docs/screenshot-overview.png" width="850" alt="ObserverLauncher main dashboard">

</div>

---

## Quick Start

1. Download the `.exe` (Windows) or `.AppImage` (Linux) from [Releases](https://github.com/Kag4286/ObserverLauncher/releases/latest).
2. Pick your language (`en`, `vi`, `es`, `pt-BR`, `de`, `ru`, `zh-CN`) and choose **Beginner** (essentials only) or **Advanced** (full toolset).
3. Click **Create new server**, pick a folder, and choose a template or server engine (Paper, Purpur, Leaf, Folia, Fabric, NeoForge, Forge, Spigot, Vanilla, Velocity, Pumpkin, or Horizon).
4. Click **Start**. Missing Adoptium Temurin JREs (Java 8, 11, 17, 21, or 25) are downloaded and SHA-256 verified automatically by Minecraft version (`<= 1.16.5` -> Java 8, `1.17–1.20.4` -> Java 17, `1.20.5–1.21.x` -> Java 21, `26.x` -> Java 25). Pumpkin and Horizon run natively on Rust (Horizon uses Java 25 once to prepare game resources).
5. Share over local Wi-Fi or turn on **Quick Share (Pinggy TCP/UDP, zero account)** or **Playit.gg** (portable/service hybrid with 1-click claim) so friends can join over the internet without router port forwarding.

---

## Key Features

### Multi-Instance Hosting, Tunnels & Crossplay
- **Multi-Instance Sidebar:** Run and monitor multiple servers with instance groups, custom avatars/accents, an All-Servers overview table, and Start-All / Stop-All controls.
- **No-Port-Forward Tunnels:** Instant Java/Bedrock **Quick Share** via Pinggy TCP/UDP (zero account, clean `host:port`, 60-minute countdown, auto-stop on shutdown) or permanent addresses via **Playit.gg** (auto-parses claim URLs and public domains).
- **Bedrock Crossplay:** Built-in Geyser & Floodgate configuration inspector with 1-click config repair and connection testing.

### Console, Performance, RAM/JVM Studio & Server Doctor
- **Live Console:** ANSI and Minecraft color formatting, RCON output, `Tab` autocomplete, search highlight, log level filters, command shortcuts, and persistent history.
- **Performance, Lag Spikes & Spark:** Real-time TPS, MSPT, CPU, and RAM charts (Java + Spark + PumpkinMC), 30-day multi-tier metrics store, anomaly and memory-leak detection, automatic **Lag Spike Timeline** capture, and 1-click **Spark Profiler** actions with clickable `spark.lucko.me` links.
- **Memory & JVM Studio:** Free-typing RAM inputs with `GB | MB` unit toggle, decimal GB support (`0.5–64 GB`), interactive slider, color-coded **System RAM Headroom Meter**, `Min = Max` lock, presets, and a multi-line JVM argument editor with automatic `-Xms`/`-Xmx` syncing and live Java 8/17/21/25 flag compatibility warnings.
- **Server & Crash Doctor:** Scans port conflicts, Java version mismatches, RAM leaks, crash loops, and missing dependencies, then offers confirmed 1-click fixes.

<p align="center">
  <img src="docs/screenshot-console.png" width="48%" alt="Live Server Console">
  &nbsp;
  <img src="docs/screenshot-performance.png" width="48%" alt="Performance Charts, Spark Profiler and Lag Spikes">
</p>

### Mods, Plugins, Datapacks & Config Editor 2.0
- **Integrated Marketplace:** Search and install from Modrinth, Hangar, Spigot, Pumpkin Market (`.wasm`), and CurseForge (with your API key) with loader compatibility checks and recursive dependency resolution.
- **Content Manager:** Paginated plugins, mods, and datapacks with **offline embedded icons** (Fabric, Quilt, Forge, NeoForge, plugins, and datapack `pack.png`), enable/disable toggles, conflict scanning, **Mod Bisect Wizard** (binary-search crash isolation), batch updates, and 120-second auto-rollback on update crashes.
- **1-Click Client `.mrpack` Sync & Instance Diff:** Export ready-to-play client modpacks for Prism Launcher or Modrinth App (auto-strips server-only mods, embeds `servers.dat` and resource packs), and diff mods, plugins, datapacks, and configs between Test and Live instances.
- **Config Editor 2.0 & Datapack IDE:** Deep datapack `.mcfunction` discovery, real-time `.yml`/`.toml`/`.json` syntax validation, comment-safe Visual/Raw forms (`paper-world-defaults.yml`, `purpur.yml`, `spigot.yml`, `bukkit.yml`, Geyser), `server.properties` editor with 20-snapshot diff/restore, `velocity.toml` routing, datapack load-order reordering, and Server Resource Pack merger with SHA-1 generation.

<p align="center">
  <img src="docs/screenshot-content.png" width="48%" alt="Content Manager with Embedded Icons">
  &nbsp;
  <img src="docs/screenshot-marketplace.png" width="48%" alt="Integrated Marketplace">
</p>

### Player Inspector 3.3 & World Map 2.1
- **3D Player Preview (`skinview3d`):** Accurate vanilla cutout 3D armor across all 11 Armor Trim palettes, enchanted glint, leather dyeing, authentic 3D voxel held items/blocks/shields, capes, Elytra, animated poses, and Mojang / FabricTailor / SkinsRestorer (Mod + Plugin) skin lookup.
- **Visual Slot Editor & Snapshot Diff:** Inspect and edit Inventory (9x4), Armor, Offhand, and **Ender Chest** slots (live or offline with backup), quick-search items with 256x256 in-game renders, compare 2-point inventory snapshots, view advancements, status effects, and playtime leaderboards, or run live `/op`, `/tp`, `/kick`, and `/ban` actions.
- **World Map 2.1 & Chunk Pruner Heatmap:** Renders `.mca` regions (MC 1.12 to 26.x) directly from disk in a Web Worker (biomes, relief, water, structures, Last Death, 1:8 Overworld/Nether portals, Xaero/JourneyMap waypoints, Low-Resource Mode, Cheat Mode toggle) with an interactive **Chunk Pruner Heatmap** (paint protect/prune regions + safe pre-prune backup).

<p align="center">
  <img src="docs/screenshot-player-inspector.png" width="48%" alt="Player Inspector 3D Preview">
  &nbsp;
  <img src="docs/screenshot-inventory.png" width="48%" alt="Player Inventory and Visual Slot Editor">
</p>

<div align="center">
  <img src="docs/screenshot-worldmap.png" width="850" alt="Built-in World Map and Chunk Pruner">
</div>

### Worlds, Backups, Personal Themes & Automation
- **Worlds, Full Snapshots & Guided Upgrades:** Manual and scheduled world backups plus **Full Server Snapshots** (world + mods + configs) with atomic rollback, world cloning across instances, Nether/End resets, seed inspection, offline gamerule editing, and **3-step guided Minecraft version upgrades**.
- **Personal Theme & Native Motion 2.5:** 5 surface themes (**Obsidian**, **Warm Carbon**, **Midnight Blue**, **OLED Black**, **Soft Light**), OKLCH dynamic accent colors with optional surface tint, local **Custom Background Wallpaper** with blur/dim sliders and frosted cards across every tab, 7 UI languages, Beginner mode, and Lite animation mode.
- **Automation & Discord:** Crash auto-restart, daily/weekly schedules with in-game countdowns, Discord Rich Embed Webhooks, and local Discord Rich Presence.

<div align="center">
  <img src="docs/screenshot-personal-theme.png" width="850" alt="Personal Theme Customization with Custom Wallpaper">
</div>

---

## Supported Server Software

| Software | Support Tier | Runtime (by MC version) | Ecosystem |
|---|---|---|---|
| **Paper / Purpur** | **Tier 1 (Primary)** | Java 8 to 25 | Bukkit, Spigot, Paper plugins |
| **Fabric** | **Tier 1 (Primary)** | Java 8 to 25 | Fabric mods (existing Quilt folders also detected) |
| **NeoForge** | **Tier 1 (Primary)** | Java 17 to 25 | Modern NeoForge mods (MC 1.20.1+) |
| **Forge** | **Tier 1 (Primary)** | Java 8 to 25 | Classic and modern Forge mods |
| **Vanilla** | **Tier 1 (Primary)** | Java 8 to 25 | Official Mojang server |
| **Leaf / Folia** | **Tier 2 (Best-effort)** | Java 17 to 25 | High-performance / region-threaded plugins |
| **Velocity** | **Tier 2 (Best-effort)** | Java 17 to 25 | Multi-server proxy |
| **Spigot** | **Tier 2 (Best-effort)** | Full JDK 8 to 25 + Git | Compiles from source via BuildTools |
| **Pumpkin** | **Tier 2 (Best-effort)** | Rust Native (no JVM) | WASM (`.wasm`) plugins, `.pump`/Anvil worlds, Java/Bedrock (`0.3.0+26.4`, experimental) |
| **Horizon** | **Tier 2 (Experimental)** | Rust Native (Java 25 once for prepare) | `.hmod` (Mod API 0.2), `server.toml`, Nightly builds (`LGPL-3.0-or-later`, experimental) |

> **Project Status (v15.x):** ObserverLauncher is maintained solo with a focus on reliability, security fixes, and new Minecraft/Java compatibility. **Tier 1** engines receive priority fixes; **Tier 2** engines (including Rust engines Pumpkin & Horizon) and optional power-user modules (MCP Server, Remote Access 3.0, Prometheus) are supported on a best-effort basis.

---

## Power-User & Developer Tools

All backend modules also run headless (`src/headless.js`) without an Electron window. MCP Server, Remote Web Dashboard, and Prometheus are **optional (disabled by default)** and supported on a best-effort basis for power users.

- **Headless CLI (`observer`):** Manage servers, logs, properties (`props`), mods/plugins (`content`, `updates`), tunnels (`tunnel`), metrics, players, backups, modpacks, diagnostics, Docker exports, and daemon mode (`headless`) from your terminal. Run `observer --help` for all commands (`--json`, `--instance <id>`).
- **Remote Access 3.0 & Prometheus:** Optional loopback HTTP/SSE PWA dashboard with dual Admin/Viewer tokens, offline QR quick-connect (Tailscale/LAN/Loopback badges), live sparklines, console/players/backups/config/content tabs, IP allowlist, and rate limiting, plus optional `/metrics` for Grafana. See [docs/remote.md](docs/remote.md).
- **Docker Export:** Generate `Dockerfile` and `docker-compose.yml` for OpenJDK or Pumpkin servers from **Settings -> Advanced** or `observer docker create`. See [docs/docker.md](docs/docker.md).
- **Local MCP Server:** Exposes 30 core server-management tools, 10 workflow prompts, resources, and an interactive MCP Apps dashboard (`ui://observerlauncher/dashboard`) over a token-authenticated loopback bridge with tiered confirmations and JSONL audit logging.

<p align="center">
  <img src="docs/screenshot-MCP.png" width="48%" alt="Integrations and Local MCP Settings">
  &nbsp;
  <img src="docs/screenshot-remote-ui.png" width="48%" alt="Remote Web Dashboard">
</p>

---

## System Requirements & Build from Source

- **OS:** Windows 10/11 (64-bit) or Linux (`x86_64`, glibc 2.31+)
- **Hardware:** 64-bit dual-core CPU, 4 GB RAM minimum (8 GB+ recommended for modded Java), ~1 GB disk space plus worlds/backups
- **Java:** Optional (auto-downloaded when needed)

```bash
git clone https://github.com/Kag4286/ObserverLauncher.git
cd ObserverLauncher

npm install
npm start          # Build UI bundle and launch Electron
npm test           # Run unit and integration tests
npm run test:e2e   # Run Playwright Electron E2E tests

npm run build:win   # Windows installer (.exe)
npm run build:linux # Linux AppImage
```

---

## Security & License

- **Local-first & zero telemetry:** Network calls only happen for server/mod/Java downloads, Mojang skin lookups, and user-enabled tunnels or webhooks.
- **Sandboxed renderer & strict guards:** `contextIsolation: true`, `nodeIntegration: false`, canonical path checks (`safeTarget`), ZIP symlink/Zip-Slip checks, magic-byte image & theme sanitization, SSRF/DNS-rebinding protection (`assertPublicHost`), SHA-256/SHA-1 package verification, and fail-closed loopback RPC auth. See [SECURITY.md](SECURITY.md).
- **License:** [Apache-2.0](LICENSE). Minecraft is a trademark of Mojang Synergies AB. ObserverLauncher is an independent open-source project and is not affiliated with Mojang or Microsoft.
