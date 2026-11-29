# ObserverLauncher 10.0.0 — Next-Gen Console, Pumpkin Market, Player Inspector Upgrade & Security Hardening

ObserverLauncher **10.0.0** is a major milestone release focused on day-to-day server administration polish, first-class **PumpkinMC** plugin & telemetry support, a rebuilt **Server Console**, an upgraded **Player Inspector**, and deep security and backend reliability hardening.

## Highlights

### 1. Rebuilt Server Console
- **Instant Command & Error Feedback:** Commands sent over RCON now display their full response and error messages (such as `Unknown or incomplete command`, `Incorrect argument`, or `No player was found`) directly in the Console instead of staying silent.
- **Smart Slash Handling & Tab Autocomplete:** Typing `/tps` or `/gamemode` with a leading `/` is normalized automatically, and pressing `Tab` autocompletes engine-specific commands and online/known player names.
- **ANSI & Minecraft Color Rendering:** Server logs with ANSI escape codes or Minecraft `§` color codes now render cleanly in color without raw escape-code clutter.
- **Reliable Scrolling & Productivity Controls:** Added **Auto-scroll / Paused** toggle, live unread line counter (`↓ N new`), **Wrap** toggle, **Copy** (all visible logs or hover-copy any single line), search match highlighting, persistent 50-command history with draft preservation on `↑`/`↓`, engine-aware Quick Commands, and a true **Clear** button that also clears the backend buffer.

### 2. Full PumpkinMC Support (Pumpkin Market & Live Telemetry)
- **Pumpkin Market Integration:** Browse, search, inspect, and install WebAssembly (`.wasm`) plugins directly from `market.pumpkinmc.org` right inside the Marketplace tab, with automatic update checking and direct links for paid/adwall plugins.
- **Native Plugin Management:** Import `.wasm`, `.dll`, `.so`, `.dylib`, and `.jar` (PatchBukkit) plugins, toggle them on/off using PumpkinMC's `.deactivated` convention, and view `WASM` / `Native` badges in Content.
- **Fixed Performance Telemetry:** Fixed Windows process tracking (no longer locking onto `conhost.exe`) and enabled live `/tps` & MSPT polling so PumpkinMC servers display accurate RAM, CPU, TPS, and MSPT charts.

### 3. Player Inspector Upgrades
- **Advancements, Backups & Rescue Tools:** Inspect player advancements by category, restore automatic offline `.dat` backups, teleport players to coordinates/spawn/last death/other players, manage live status effects, and rescue players stuck in corrupt chunks or void loops.
- **PumpkinMC Stats & Advancements:** Full support for PumpkinMC player NBT stats and advancement progress, plus `DESIGN.md`-compliant custom controls throughout the inspector.

### 4. Security & Backend Hardening
- **Fail-Closed Network & IPC Guards:** Strict fail-closed SSRF/DNS-rebinding protection, lockout-safe rate limiting, shared JVM/path validators, renderer secret redaction, centralized IPC payload guards, and secret-scrubbed logging.
- **Zero-Hang Shutdown & Modular Architecture:** Clean multi-instance shutdown with RCON teardown, per-instance crash auto-restart isolation, automatic PowerShell host recycling on timeout, and cleanly modularized main/MCP handlers.
