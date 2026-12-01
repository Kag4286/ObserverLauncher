# ObserverLauncher v11.0.0 Release Notes

**Polish, Upgrades, Bug Fixes & Security Hardening**

v11.0.0 focuses entirely on making every existing screen faster, more reliable, and safer — with zero bloat.

## Key Bug Fixes
- **Fabric / Vanilla / Forge TPS & MSPT with Spark:** Live TPS and MSPT now appear reliably on Fabric, Quilt, Forge, and Vanilla servers with Spark installed (including when RCON is enabled and Spark responds asynchronously), with `/tick query` fallback when Spark is absent.
- **CurseForge "Get a key" button:** Clicking **Get a key** in Settings now opens the CurseForge API Keys console directly in your browser.
- **Mod & Datapack Updates:** Updating mods now strictly matches your server's active loader (preventing a Fabric mod update from pulling a Forge/NeoForge build), and manually dropped Modrinth mods/datapacks can now be matched by SHA-1 hash for update checks.

## Upgrades & Polish
- **Marketplace:** Smarter engine/loader detection across Java and Rust servers, active conflict warnings when an incompatible mod is already installed, optional dependency tags, and automatic recursive (transitive) required dependency installation.
- **Overview Memory & JVM:** Accurate Java 25 preset detection (adds `-XX:+UseCompactObjectHeaders`, never emits obsolete `-XX:+ZGenerational`), unified RAM/JVM validation, live unsaved indicator on Overview Apply, and a Restart shortcut toast when the server is running.
- **Server Doctor:** Distinguishes Pumpkin vs Horizon binaries, warns about obsolete Java 24+ `-XX:+ZGenerational`, flags mismatched plugins/mods, suggests Spark when missing on Fabric/Forge/Vanilla, and parses Fabric multi-line dependency errors.
- **World Backups:** Pre-restore ZIP safety & integrity verification against corrupted or zip-slip archives, plus **Auto / Manual** badges, relative age timestamps, and quick folder reveal.
- **Player List & Inspector:** Eliminated stale-data race conditions when clicking quickly between players, surfaced ban reasons in the roster, and cleared cached skins on manual Refresh.
- **Security:** Blocked embedded credentials (`user:pass@`) in external links, verified backup archives before restore, and enforced public-host download checks during content updates.
