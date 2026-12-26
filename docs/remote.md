# Remote management (Remote Access 3.0)

Check on and manage a running server from another device — your phone, a laptop, or a tablet —
without opening a port on your router. **Off by default.** When you turn it on, the launcher starts
a **loopback-only** HTTP/SSE server (`127.0.0.1`) with token authentication, optional read-only
viewer access, and an installable PWA web dashboard.

> **15.0.0 (Remote Access 3.0):**
> - **Dual-token scopes:** Keep your **Admin token** private and optionally create a **Viewer token**
>   that is *always* read-only (status, metrics, console, players, backup downloads, content list) —
>   even when Read-only mode is turned off for Admins.
> - **Offline QR Quick Connect:** Settings → Remote Access generates a local SVG QR code (no
>   external API) with Tailscale (`100.64.0.0/10`) / LAN / Loopback URL badges and an optional
>   `#token=` quick-login toggle (the fragment is stripped from browser history immediately on load).
> - **Tabbed Mobile & Desktop Dashboard (PWA):** Overview with inline SVG sparklines, Console with
>   level filters / Pause / Download, Players (OP, Deop, Gamemode, Kick/Ban with reason, Whitelist),
>   Backups (World backup, Full snapshot, Download, Restore, Delete), Config quick-editor, and
>   Content + Update checker.

## Quick start (friendly path)

1. **Settings → Remote access → Enable.** The launcher generates a long-lived Admin token and shows
   labeled addresses (`Loopback`, `Tailscale`, `LAN`) plus a live QR code.
2. Pick how to reach it:
   - **Same PC** — `http://127.0.0.1:<port>` (for scripts/tools on the same machine).
   - **Same WiFi** — `http://<lan-ip>:<port>` (e.g. your phone on the couch).
   - **Anywhere** — use **Tailscale** (recommended, below).
3. Scan the QR code on your phone or paste the token into the web dashboard login gate.

## Recommended: Tailscale (no port forwarding, real identity)

Tailscale gives every device a private IP (`100.64.0.0/10`) inside your own tailnet, so the remote
dashboard is reachable from anywhere **without** exposing a port to the public internet.

**Option A — `tailscale serve` (keeps the loopback bind + HTTPS, recommended):**

1. Install Tailscale on the PC running the server and on your phone/laptop.
2. Sign in to the same Tailscale account on both.
3. On the server PC, proxy the tailnet to the launcher's loopback port:
   ```bash
   tailscale serve --bg http://127.0.0.1:8777
   ```
   (Set a fixed **Port** in Settings → Remote → Advanced so the URL stays stable.)
4. Add `*.ts.net` to **Allowed proxy hosts** and open `https://<machine>.<tailnet>.ts.net`.

**Option B — bind the Tailscale IP directly:**

1. Find the PC's Tailscale IP (`100.x.y.z`).
2. Settings → Remote → Advanced → **Bind** = that `100.x` IP, and set **Allowed IPs** to
   `100.64.0.0/10`.
3. Open `http://100.x.y.z:<port>` (plain HTTP inside your WireGuard tailnet).

## Settings Reference

| Setting | What it does |
| --- | --- |
| **Read-only** | **On by default.** Blocks `/command`, `/action`, and `POST /properties` for Admin tokens too. |
| **Admin token** | Long-lived bearer token (48 hex chars). Reveal, Copy, or Regenerate at any time. |
| **Viewer token** | Optional second token that is **always read-only** (`403` on all write/action endpoints). |
| **Port** | Fixed TCP port for the remote server. `0` = pick a free port each launch. |
| **Bind address** | Blank = `127.0.0.1`. Set a Tailscale IP (`100.x`) or `0.0.0.0` to expose directly. |
| **Allowed IPs** | Exact IPs (`10.0.0.5`), wildcards (`192.168.1.*`), or CIDRs (`100.64.0.0/10`). |
| **Allowed proxy hosts** | Hostnames permitted via `Host` header when behind a reverse proxy (e.g. `*.ts.net`). |

## API

`/health`, `/manifest.webmanifest`, and static UI assets are public; all data/control endpoints
require `Authorization: Bearer <token>`.

| Method | Path | Access | Returns / Action |
| --- | --- | --- | --- |
| GET | `/health` | Public | `{ ok, uptime, version }` |
| GET | `/ui/config` | Viewer / Admin | `{ readOnly, role, features }` |
| GET | `/events` | Viewer / Admin | SSE live stream (`log`, `state`, `metrics`) |
| GET | `/instances` | Viewer / Admin | All server instances |
| GET | `/status` | Viewer / Admin | Server status (`?instance=`) |
| GET | `/metrics` | Viewer / Admin | TPS, MSPT, CPU, RAM, history (`?instance=`) |
| GET | `/console?lines=N` | Viewer / Admin | Recent ANSI-stripped console lines (1–1000) |
| GET | `/console/download` | Viewer / Admin | Downloadable `server-console.txt` |
| GET | `/players` | Viewer / Admin | Online, Ops, Whitelist, Banned players |
| GET | `/backups` | Viewer / Admin | Worlds, detected dimensions, and backup ZIP list |
| GET | `/backups/download?name=` | Viewer / Admin | Streams backup ZIP (symlink-checked) |
| GET | `/properties` | Viewer / Admin | Redacted server properties |
| POST | `/properties` | Admin (write) | Updates safe properties (`{ changes, instance? }`) |
| GET | `/content` | Viewer / Admin | Installed plugins, mods, and datapacks |
| GET | `/content/updates` | Viewer / Admin | Checks for available content updates |
| POST | `/action` | Admin (write) | `start`, `stop`, `force_stop`, `restart`, `kick`, `op`, `deop`, `gamemode`, `whitelist_add`, `whitelist_remove`, `ban`, `unban`, `backup`, `backup_full`, `backup_restore`, `backup_delete` |
| POST | `/command` | Admin (write) | Runs one single-line console command |

## Security model

- Binds **`127.0.0.1` by default** and enforces strict `Host` header validation against DNS rebinding.
- Both Admin and Viewer tokens are stored **encrypted at rest** (OS keyring via Electron `safeStorage`) and never serialized to renderer settings state.
- IP allowlist and brute-force lockout are checked **before** constant-time token comparison.
- Backup downloads/deletes validate containment and refuse symlinks via `lstatSync`; `/properties` rejects secret keys (`rcon.password`, tokens, etc.) and validates TOML/properties values.
- Never exposes mod/plugin installation or arbitrary file editing over HTTP.
