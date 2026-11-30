# ObserverLauncher v10.0.1 Release Notes

**Server Properties Persistence Fixes & Properties Tab Overhaul**

This patch release fixes every case where clicking **Apply changes** in Server Properties could silently revert or drop settings, and upgrades the Properties tab for Java, PumpkinMC, Horizon, and Velocity servers.

## What's Fixed
- **Settings no longer revert after clicking Apply:**
  - **PumpkinMC (`pumpkin.toml`):** Zero values (`spawn-protection=0`, `op-permission-level=0`, `network-compression-threshold=0`, autosave `0`) now save properly, missing TOML sections are inserted automatically, and Java-only options that Pumpkin doesn't use are no longer shown.
  - **Horizon (`server.toml`):** `enforce-whitelist`, `view-distance`, `simulation-distance`, `level-seed`, and `hardcore` now save reliably instead of being dropped.
  - **Java (`server.properties`):** Spaced keys like `pvp = false` update cleanly in place without creating duplicate lines.
  - **History, Diff, Restore, Raw Mode & MCP:** All now target the active engine's actual config file (`server.properties`, `pumpkin.toml`, `server.toml`, or `velocity.toml`).

## What's New in the Properties Tab
- **Visual | Raw Mode Switcher** for all server engines, plus an active config file badge at the top.
- **Per-field Change Tracking:** Modified rows are highlighted with a single-click **↺ Revert** button, a **Modified** filter chip, and a sticky **Discard / Apply changes** bar at the bottom.
- **Native Engine Settings:** Dedicated **Engine** group for PumpkinMC (TPS, autosave ticks, chunk format, encryption, compression, Bedrock listener) and Horizon (auto-restart, backup interval/retention, public panel).
- **Safer Editing:** Inline validation errors right on invalid fields, `rcon.password` show/hide toggle, running-server restart notice, and safe search highlighting.
