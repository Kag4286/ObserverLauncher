# ObserverLauncher v15.0.0 — Horizon Return, PumpkinMC 0.3.0, Remote Access 3.0 & Major UX/Security Overhaul

Release date: 2026-12-26

## Highlights

### 1. Horizon Dedicated Server Re-integration (Tier 2 Experimental)
- **Full Rust Native Engine Integration:** Restored support for [Horizon](https://github.com/horizon-rust/horizon) (`LGPL-3.0-or-later`), migrated back to GitHub with official signed CDN manifest (`dl.playhorizon.dev/dist/releases.json`) + GitHub Releases fallback and strict official-host allowlisting (blocking third-party impersonator domains).
- **Nightly-Only Build Flow & Dynamic Resource Prepare:** Automatically selects official Nightly server builds for Windows (`x64`/`arm64`), macOS (`arm64`/`x64`), and Linux (`x64` glibc/musl) with a clear unsupported-platform message for Linux ARM64. Reads target Minecraft version dynamically from `research-lock.json` (e.g. `26.3` -> `26.4.1`) and runs one-time `horizon-prepare` using Java 25 with shared versioned caching.
- **Native Lifecycle & Config:** Added `server.toml` 2026-12 schema parser/sync (`parallel_tick`, `accept_older_clients`, `low_memory`, `backups`), `.hmod` (Mod API 0.2) plugin discovery, supervised restart exit code `75`, and `[horizon] force-stop-v1` graceful shutdown support.

### 2. PumpkinMC `0.3.0+26.4-26.70` & `26.4.1` Compatibility Sync
- **Native `.pump` Chunk Format Preserved:** Updated `pumpkin-config.js` so `world.chunk.type` defaults to `"pump"` (supporting `"pump"`, `"anvil"`, and `"linear"`) instead of coercing saves back to `"anvil"`.
- **Breaking Config Schema Updates:** Synced `[networking.bedrock.nethernet]` (with legacy `[networking.bedrock].address` read fallback), `[networking.management]` MSMP (never exposing `secret` to the renderer), `view_distance` `2..=64`, `simulation_distance` default `16`, and `max_players` default `1000`.
- **Platform & World Map Updates:** Explicitly flags dropped Intel macOS (`darwin/x64`) binaries with a clear message, adds `.pump` format detection and `server.toml` seed fallback to World Map, and surfaces headless Pumpkin plugin permission guidance in the console.

### 3. Major Desktop UX & Content Upgrades
- **Free-Typing RAM Allocation Studio:** Removed mid-keystroke input snapping/clobbering; added decimal GB support (`0.5` GB steps), a **`GB | MB`** unit toggle, MB-accurate `-Xms`/`-Xmx` flags (e.g. `-Xmx3584M` for `3.5 GB`), and a custom RAM input for Beginner Mode.
- **Resizable Player List & Inspector Split:** Widened the default player roster (`clamp(380px, 34%, 520px)`), added a draggable & keyboard-accessible vertical splitter persisted in `localStorage`, and added an **Expand List / Show Inspector** toggle.
- **Content Filter Count Fix:** Resolved `ReferenceError: renderConflictBanner is not defined` in `01-content.js`, refreshed toolbar counts on kind switches, scoped issue badges to the active kind, and excluded `observerlauncher-content-backups` from `datapacks[]` and the Config Editor.
- **Mod / Plugin / Datapack Updates Modal 2.0:** Added offline embedded icons to every update row, kind filter chips (`All` / `Mods` / `Plugins` / `Datapacks`), search input, per-row **Update** action, external project links, collapsible Up-to-date/Manual drawer, and chunked 64-hash Modrinth lookups (removing the old 40-file cap).

### 4. Multi-Version World & Dimension Backups (`world-layout.js`)
- **Cross-Version Dimension Detection:** Unified layout detector supporting Paper/Spigot split worlds (`_nether`/`_the_end` + `bukkit.yml` `world-container`), classic embedded `DIM-1`/`DIM1`, modern MC 26.2+/26.4 `dimensions/minecraft/*`, custom modded dimensions, and `.pump`/`.mca`/`.linear` chunk formats.
- **Per-Dimension Backups & Snapshots:** The Worlds tab now displays detected dimension pills with layout, chunk format, and size metadata plus individual per-dimension **Backup** actions, and Full Snapshots now include `server.toml`.

### 5. Security Hardening & MCP Reliability
- **Symlink & Config Validation Guards:** Added `lstatSync` symlink refusal across content deletion (`content:delete`, `tDeleteContent`), content import, `editor.js`, `files:open`, MCP log/crash readers, and Remote backup download/delete; added `smol-toml` syntax validation in raw TOML saves (`properties:raw-save`, `tSetRawProperties`); moved `editor:save` snapshots to after write validation.
- **Deep Audit Hardening:** Fixed partial-dimension backup restores wiping unrelated world data, added `tar -tvzf` link rejection for Horizon archives, removed `ghfast.top` third-party mirror, added Mojang SHA-1 checks in `horizon-prepare.js`, added zip-bomb/bounds caps in `jar-reader.js`, bounded Horizon exit-code-`75` restarts, gated `/backups/download` to Admin tokens only, prevented Viewer tokens from resetting brute-force lockouts, scrubbed secrets/PII on SSE & MCP diagnostic outputs, upgraded `maskSecrets()` for quoted single-line JSON/YAML keys, blocked `SECRET_KEY_RE` in MCP `set_property`, and fixed `DANGEROUS_KEYS` import in `horizon-config.js`.
- **Dependency Maintenance:** Upgraded `electron` to `44.13.3`, `electron-updater` to `6.8.11`, `electron-builder` to `26.18.0` (critical `cross-spawn` vulnerability cleared; `0` critical), and `@playwright/test` to `1.66.1`.
- **Protocol & Buffer Caps:** Added `MAX_BUFFER` enforcement in `rcon.js:decodePacket` and stdout/carry memory caps in `tunnel.js`; encrypted and redacted `remoteViewerToken` via `secrets.js`; added `permissions-policy` header to Remote responses.
- **MCP Bug Fixes:** Fixed numeric coercion and `0.5..64` GB RAM range in `tSetSetting`, added proxy check in `tGetNetworkInfo`, validated paths before confirmation dialogs in `server.js`, masked secrets in JSONL audit logs, cleaned up `BUILD_TOOLS` handling and capped `resources/subscribe` (max 20, auto-stop after 5 failures) + 4 MB `fetchResource` cap in `bridge.js`, and added Horizon checks to `doctor.js`.

### 6. Remote Access 3.0 (Full Stack)
- **Dual-Token Roles & Offline QR Connect:** Added an optional always-read-only **Viewer Token** alongside the **Admin Token**, a zero-dependency ISO/IEC 18004 SVG QR code generator (`qr-svg.js`) with optional `#token=` quick-login (stripped from browser history on load), live client counter, and Tailscale (`100.64.0.0/10`) / LAN / Loopback address badges.
- **Redesigned Remote Web Dashboard 3.0 (PWA):** Installable web app (`manifest.webmanifest` + SVG icon) with desktop top tabs and mobile bottom navigation across **Overview** (with inline SVG TPS/CPU/RAM sparklines and fixed mobile 2x2 metrics grid), **Console** (level filter chips, Pause, Download log, ANSI stripping), **Players** (OP/Deop, Gamemode, Kick/Ban with reason, Whitelist), **Backups** (Full Snapshot, Download, Restore, Delete, dimension pills), **Config** (live properties editor), and **Content** (list + Check Updates), synced across all 7 UI languages.
