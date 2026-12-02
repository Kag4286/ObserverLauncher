# ObserverLauncher v11.0.1 Release Notes

**Reliability, Polish & Security Hardening Patch**

v11.0.1 builds on v11.0.0 with faster update checks, one-click updating for manually installed Modrinth mods/datapacks, safer atomic world backup restores, live player filter counts, PumpkinMC Docker export support, and deeper download/archive security checks.

## Upgrades & Fixes
- **Fixed Mod Updates Downloading to `plugins/`:** Resolved a bug where updating Fabric, Forge, NeoForge, or Quilt mods installed via Marketplace (e.g., Fabric API) resolved their folder to `plugins/` instead of `mods/`.
- **Parallel & Hash-Matched Content Updates:** Update checks now run in parallel (up to 5 concurrent lookups) for much faster scans on modpacks. Manually dropped mods, plugins, and datapacks identified by Modrinth SHA-1 hash can now be updated directly via **Update** / **Update All** and are automatically promoted into `observerlauncher-manifest.json` with full **Undo** rollback support.
- **Atomic World Backup Restore:** Restoring a world backup (from both the GUI and MCP) now stages existing matching world folders before extracting and automatically rolls them back intact if extraction fails — preventing half-restored worlds or leftover newer chunks.
- **Live Player Filter Counts:** The Players roster filter chips (**Online**, **Offline**, **Whitelisted**, **Banned**, **Operators**, **All**) now display live player counts that stay intact across language changes.
- **Docker Export for PumpkinMC & Detection Fix:** Exporting Docker setups now supports **PumpkinMC** natively (`node:20-bookworm-slim` without bundling a JRE) and fixes GUI `docker:export` software auto-detection (`detectSoftware(files)`).

## Security Hardening
- **Download URL Hardening:** `isSafeDownloadUrl()` now blocks URLs containing embedded `user:pass@` credentials across content downloads, modpacks, webhooks, and MCP tools.
- **ZIP/JAR Archive Integrity:** Content updates now download to a staging file and verify ZIP/JAR magic bytes (`PK\x03\x04`) before overwriting live `.jar`/`.zip` files.
- **Backup Symlink Protection:** Backup ZIP inspection now checks Central Directory Unix mode bits and refuses archives containing symbolic links (`S_IFLNK`) or symlink target directories before restoring.
