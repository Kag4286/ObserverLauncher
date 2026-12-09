<div align="center">

<img src="build/icon.png" width="80" alt="ObserverLauncher icon">

# ObserverLauncher

**Desktop Minecraft server launcher and manager for Windows and Linux.**
Host Java or Rust servers on your own PC, share with friends without router port forwarding, inspect players in 3D, and explore your world map in one app.

[![Release](https://img.shields.io/github/v/release/Kag4286/ObserverLauncher?style=flat-square&logo=github&color=347d39)](https://github.com/Kag4286/ObserverLauncher/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Kag4286/ObserverLauncher/total?style=flat-square&logo=github&color=0969da)](https://github.com/Kag4286/ObserverLauncher/releases)
[![Build & Tests](https://img.shields.io/github/actions/workflow/status/Kag4286/ObserverLauncher/test.yml?branch=main&label=tests&style=flat-square&logo=githubactions&logoColor=white)](https://github.com/Kag4286/ObserverLauncher/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache_2.0-blue?style=flat-square&logo=apache)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows_%7C_Linux-2ea44f?style=flat-square&logo=windows&logoColor=white)](https://github.com/Kag4286/ObserverLauncher/releases/latest)

[Releases](https://github.com/Kag4286/ObserverLauncher/releases/latest) · [v12.1.0 Release Notes](docs/release-12.1.0.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

<br>

<img src="docs/screenshot-overview.png" width="850" alt="ObserverLauncher main dashboard">

</div>

---

## Quick Start

1. Download the `.exe` (Windows) or `.AppImage` (Linux) from [Releases](https://github.com/Kag4286/ObserverLauncher/releases/latest).
2. Pick your language (7 supported) and choose **Beginner** (essentials only) or **Advanced** (full toolset).
3. Click **Create new server**, pick a folder, and choose a preset or server software (Vanilla, Paper, Purpur, Leaf, Folia, Fabric, Forge, NeoForge, Spigot, Velocity, or Pumpkin).
4. Click **Start**. Missing Java runtimes (Java 8, 17, 21, or 25) are downloaded and SHA-256 verified automatically. Pumpkin runs natively on Rust without Java.
5. Share over local Wi-Fi or turn on the built-in **Playit.gg** / **Pinggy** tunnel so friends can join over the internet without port forwarding.

<div align="center">
  <img src="docs/screenshot-wizard.png" width="850" alt="Create Server Wizard">
</div>

---

## Key Features

### Console, Telemetry & Server Doctor
- **Live Console:** ANSI and Minecraft color formatting, RCON output, `Tab` autocomplete, search highlight, log level filters, command shortcuts, and persistent history.
- **Performance Charts:** Real-time TPS, MSPT, CPU, and RAM monitoring (Java + Spark + PumpkinMC) backed by a 30-day multi-tier metrics store and anomaly detection.
- **Server & Crash Doctor:** Scans port conflicts, RAM leaks, crash loops, and missing dependencies, then offers confirmed one-click fixes.

<p align="center">
  <img src="docs/screenshot-console.png" width="48%" alt="Live Server Console">
  &nbsp;
  <img src="docs/screenshot-performance.png" width="48%" alt="Performance Charts">
</p>

### Mods, Plugins, Modpacks & Datapacks
- **Integrated Marketplace:** Search and install from Modrinth, Hangar, Spigot, Pumpkin Market (`.wasm`), and CurseForge (with your API key) with loader compatibility checks and recursive dependency resolution.
- **Content Manager:** Paginated plugins, mods, and datapacks with enable/disable toggles, conflict detection, one-click dependency installs, and 120-second auto-rollback on update crashes.
- **Datapacks & Modpacks:** Validate `pack.mcmeta`, extract `.zip` datapacks, reorder `level.dat` load order, and import/export Modrinth `.mrpack` bundles.
- **Config Editors:** Folder tree editor with external-edit conflict protection, `server.properties` visual/raw editor with 20-snapshot diff/restore, and `velocity.toml` proxy routing.

<p align="center">
  <img src="docs/screenshot-content.png" width="48%" alt="Content Manager">
  &nbsp;
  <img src="docs/screenshot-marketplace.png" width="48%" alt="Integrated Marketplace">
</p>

### Player Inspector 3.0 & World Map
- **3D Player Preview (`skinview3d`):** Portrait 3D stage with Mojang, FabricTailor, and SkinsRestorer (Mod + Plugin) skins, capes, Elytra, animated poses, 3D voxel held items, pixel-art shields, enchanted glint shimmer, leather dyeing, and vanilla/modded armor with full Armor Trim rendering.
- **Inventory & Stats:** Inspect 9x4 inventories, Ender Chests, inventory snapshots, advancements, status effects, and server leaderboards; edit saved offline stats or run live `/op`, `/tp`, `/kick`, and `/ban` actions.
- **Built-in World Map:** Renders `.mca` regions directly from disk (biomes, relief, water, structures) with Low-Resource Mode, Cheat Mode toggle, 1:8 Nether coordinate converter, and Xaero/JourneyMap waypoint support.

<p align="center">
  <img src="docs/screenshot-player-inspector.png" width="48%" alt="Player Inspector 3D Preview">
  &nbsp;
  <img src="docs/screenshot-inventory.png" width="48%" alt="Player Inventory Matrix">
</p>

<div align="center">
  <img src="docs/screenshot-worldmap.png" width="850" alt="Built-in World Map">
</div>

### Worlds, Backups, Automation & Discord
- **Worlds & Backups:** Manual and scheduled world ZIP backups with atomic restore/rollback, world cloning across instances, Nether/End resets, seed inspection, and offline gamerule editing.
- **Automation & Crossplay:** Crash auto-restart, daily/weekly schedules with in-game countdowns, Geyser/Floodgate one-click config repair, and Discord Webhooks + Rich Presence.
- **Beginner & Personalization:** Beginner mode hides advanced tabs; includes 7 UI languages, Lite animation mode, custom server icons, and custom Resource Pack icon/armor support.

---

## Supported Server Software

| Software | Runtime | Ecosystem |
|---|---|---|
| **Paper / Purpur / Leaf / Folia** | Java 17 to 25 | Bukkit, Spigot, Paper plugins |
| **Fabric / Quilt** | Java 8 to 25 | Fabric & Quilt mods |
| **Forge / NeoForge** | Java 8 to 25 | Forge & NeoForge mods |
| **Spigot / CraftBukkit** | Java 8 to 25 (BuildTools) | Bukkit plugins |
| **Vanilla** | Java 8 to 25 | Official Mojang server |
| **Velocity** | Java 17 to 25 | Multi-server proxy |
| **Pumpkin** | Rust Native | WASM (`.wasm`) plugins, Java/Bedrock |

---

## Power-User & Developer Tools

All backend modules also run headless (`src/headless.js`) without an Electron window.

- **Headless CLI (`observer`):** Manage servers, logs, metrics, players, backups, modpacks, diagnostics, and Docker exports from your terminal. Run `observer --help` for all commands and flags (`--json`, `--instance <id>`).
- **Remote Web Dashboard & Prometheus:** Optional loopback HTTP/SSE dashboard with Bearer token auth, rate limiting, and Read-Only mode, plus optional `/metrics` for Grafana. See [docs/remote.md](docs/remote.md).
- **Docker Export:** Generate `Dockerfile` and `docker-compose.yml` for OpenJDK or Pumpkin servers from **Settings > Advanced** or `observer docker create`. See [docs/docker.md](docs/docker.md).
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
- **Sandboxed renderer & strict guards:** `contextIsolation: true`, `nodeIntegration: false`, canonical path checks (`safeTarget`), ZIP symlink/Zip-Slip checks, SSRF/DNS-rebinding protection (`assertPublicHost`), SHA-256/SHA-1 package verification, and fail-closed loopback RPC auth. See [SECURITY.md](SECURITY.md).
- **License:** [Apache-2.0](LICENSE). Minecraft is a trademark of Mojang Synergies AB. ObserverLauncher is an independent open-source project and is not affiliated with Mojang or Microsoft.
