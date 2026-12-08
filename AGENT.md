# AGENT.md — ObserverLauncher

Guide for AI coding agents working on **ObserverLauncher** (currently `v12.0.0`).

---

## 1. Repository & Commands

- **Canonical Git Repo:** `C:\ObserverLauncher0.1.0`
  - *Gotcha:* `C:\Users\PC\Downloads\ObserverLauncher0.1.0` is a separate runtime/scratch folder (Pumpkin test files, no commits) — **always edit and commit in `C:\ObserverLauncher0.1.0`**.
- **Stack:** Electron (`^44.9.3`), CommonJS backend with **curated Pure-JS dependencies** (`yauzl`, `yazl`, `smol-toml`, `yaml`, `skinview3d`, `prismarine-nbt`) and a fast (<0.3s) `esbuild` UI build step (`npm run build:ui`).
- **Core commands (run from `C:\ObserverLauncher0.1.0`, use `npm.cmd` in PowerShell 5.1):**
  - `npm.cmd run build:ui` — assembles `src/renderer/shell.html` + `src/renderer/partials/*.html` → `src/renderer/index.html` and bundles `src/renderer/js/players/stage3d.entry.js` (`skinview3d`) → `src/renderer/dist/player-stage3d.bundle.js`.
  - `npm.cmd test` — runs `build:ui` + full unit & regression suite (`node tests/run.js`).
  - `npm.cmd run test:e2e` — runs `build:ui` + Playwright smoke tests against the real Electron app (`playwright test`).
  - `npm.cmd start` — builds UI and launches Electron app in dev mode.
  - `npm.cmd run cli` — headless CLI (`node src/cli.js`).
  - `npm.cmd run build:win` / `build:linux` — electron-builder packaging (NSIS / AppImage).

---

## 2. User Rules & Workflow Preferences

- **Language & Style:** Respond concisely in **Vietnamese** with clickable `file://` links to referenced files.
- **CRITICAL — Live Server Safety (`KagSMP` & any running server):**
  - **NEVER** start, stop, restart, `/reload`, or send RCON/console commands to a live server that is currently running while the user is playing (e.g., `C:\Users\PC\Downloads\KagSMP`).
  - Always check status first (or read logs read-only) and get explicit permission before touching any live running server.
- **Planning & Interviews:**
  - When `/grill-me` is used: ask **one question at a time** via `ask_question`, always putting the recommended choice first with `(Recommended)`.
  - When `/plan` is used: produce a plan artifact (`RequestFeedback: true`) and wait for explicit approval before editing code.
  - Respect explicit exclusions (e.g., do not sneak in features the user opted out of, such as Spark percentiles in `v11.0.1` or HUD title/actionbar text in boss fights).
- **Git hygiene:** Do not commit, tag, or push unless explicitly asked.

---

## 3. Architecture & Code Gotchas

### Headless & Electron Separation
- **NO top-level `require('electron')`** in `src/main/*`, `src/headless.js`, `src/cli.js`, or `src/mcp/*`.
  - `tests/headless-guard.test.js` will fail the build if a top-level Electron require is introduced.
  - Always require `electron` lazily inside GUI-only code paths.

### Renderer (`src/renderer/`)
- Edit HTML tabs in `src/renderer/shell.html` and `src/renderer/partials/tab-*.html` / `modals.html` — NEVER edit generated `src/renderer/index.html` directly without updating its partial, because `scripts/build-ui.js` overwrites `index.html` from `shell.html` + `partials/*.html`.
- Player Inspector 3.0 3D stage (`skinview3d@3.4.2`) lives in `src/renderer/js/players/stage3d.entry.js` and bundles via `esbuild` into `src/renderer/dist/player-stage3d.bundle.js` (loaded before `js/03b-player-3d.js`).
- Classic `<script>` / `<link>` files still load in **strict numeric order** (`01-*.css`…`10-*.css`, `00-core.js`…`13-bootcheck.js`).
- `contextIsolation` is ON, `nodeIntegration` is OFF — `src/preload.js` (`window.observer.*`) is the only IPC bridge.
- **i18n (`applyLocale()`):** Any dynamic UI labels/badges (such as Player Filter Counts on filter chips) must survive `applyLocale()` language switches without getting wiped or duplicated. `#languageSelect` applies and persists immediately on change.

### MCP Server (`src/mcp/`)
- Curated **30 core tools** across 5 groups in `src/mcp/tools.js`; keep `STATIC_TOOLS` in `src/mcp/bridge.js` in exact 1-to-1 parity (`tests/mcp-bridge-tools-sync.test.js`).
- `src/mcp/bridge.js` is unpacked standalone (`asarUnpack`) and **cannot `require()` app modules** — every MCP surface (`/tools`, `/prompts`, `/resources`, `/rpc`, `/health`) must be served over loopback HTTP by `src/mcp/server.js`.
- Keep auth token comparison constant-time, fail-closed, and keep `safeTarget` fail-closed.
- Horizon engine has been permanently removed (dead upstream); PumpkinMC is the sole native Rust server engine.

### Security & Reliability Invariants (v11.0.1+)
- **SSRF & URL validation (`src/main/validate.js`, `src/main/http.js`):** Block private/loopback/link-local/ULA/multicast IPv4/IPv6 ranges AND reject URLs with embedded credentials (`user:pass@`).
- **Content Updates (`src/main/content-updates.js`):**
  - `checkUpdates()` uses a concurrency pool (`5`) — avoid serial loops over mods/datapacks.
  - `applyUpdates()` supports hash-matched Modrinth items (`matchedByHash: true`), verifies ZIP/JAR magic bytes (`PK\x03\x04`), creates `.bak` rollback sessions, and promotes updated items into `observerlauncher-manifest.json`.
- **Atomic World Restore (`src/main/backups.js`, `src/mcp/tools-files.js`):**
  - Both GUI (`backup:restore`) and MCP use `restoreBackupSafe({ serverPath, zipPath })`.
  - Always run `verifyBackupZipSafety` (blocks path traversal and symlinks), stage existing world dirs before extraction, roll back on failure, and clean up staging on success.
- **Docker Export (`src/main/docker.js`):**
  - Supports `pumpkin` (Node slim image, no JRE) alongside JVM loaders; keep `detectSoftware(files.jar)` and `tests/docker.test.js` contracts intact.

---

## 4. Windows & Local Environment Gotchas

- **Shell is Windows PowerShell 5.1:**
  - Do **not** use `&&` / `||` chaining (use `;` and check `$LASTEXITCODE` / `$?`).
  - Do **not** assume POSIX tools (`head`, `tail`, `grep`, `rm -rf`); use PowerShell cmdlets (`Get-Content -Tail`, `Select-String`, `Remove-Item -Recurse -Force`).
- **Python on this machine:**
  - `python` may resolve to the broken Windows Store stub (`WindowsApps\python.exe`). Always prefer `py` (`Python 3.12`) or explicitly skip `*WindowsApps*`.
- **Audio / FFmpeg:**
  - `ffmpeg` is not in system `PATH` by default, but `imageio-ffmpeg` is installed in Python 3.12 (`imageio_ffmpeg.get_ffmpeg_exe()`).
- **MCP Tooling available:** `observerlauncher`, `minecode` (Minecraft datapack/command validator), `Roblox_Studio`, `agentic-awesome-skills`.

---

## 5. Minecraft `26.3` Companion Notes (KagSMP / Datapacks / RP)

- **Formats:** `data_pack_format: 121`, `resource_pack_format: 97`.
- **Particles:** `minecraft:geyser_plume` and `minecraft:geyser_poof` require mandatory options (`water_blocks`, `burst_impulse_base`) and fail function load if called bare.
- **`block_display` NBT:** Use `block_state:"minecraft:<id>"` (string) — never `{Name:"..."}`.
- **Music Toast spam (`boss.ogg`):** Never run `stopsound @s music minecraft:music.dragon` in a tick/second loop — MC `26.3`'s `MusicManager` immediately restarts `boss.ogg` and spams the "Now Playing: boss.ogg" toast. Silence vanilla End/Dragon music cleanly in the Resource Pack via `assets/minecraft/sounds.json` (`"replace": true, "sounds": []`).
- **MC `26.3` (`pack_format: 121`) JSON Registry Breaking Changes:**
  - `minecraft:potion` entity was split into `minecraft:splash_potion` and `minecraft:lingering_potion`.
  - Predicates (`predicate/*.json`) use `"type"` instead of `"condition"` (e.g. `{"type": "minecraft:random_chance", "chance": 0.15}`).
  - Loot tables (`loot_table/*.json`) use `"modifier"` (with `"type": "minecraft:set_count"` + `"type": "minecraft:uniform"`) instead of `"functions"`, and `"condition"` (with `"type"`) instead of `"conditions"`.
