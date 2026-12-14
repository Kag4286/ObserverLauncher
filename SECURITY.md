# Security policy

## Reporting a vulnerability

Please report security issues privately, not in a public issue.

Use GitHub's [private vulnerability reporting](https://github.com/Kag4286/ObserverLauncher/security/advisories/new)
for this repository. If you cannot use that, open a minimal public issue that only asks for a private
channel, with no details of the problem.

Please include:

- What the issue is and where it lives (file, feature, or endpoint).
- How to reproduce it.
- What an attacker could do with it.
- The version you tested (see `package.json` or the app's About).

## Scope

The parts of this project that handle untrusted input or hold secrets are the most useful to look at:

- The MCP server and its stdio bridge (token handling, loopback/Host/Origin checks, the `/rpc` and `/resource` endpoints).
- Remote access (the loopback HTTP server, its token, lockout-safe rate limiting, and IP allowlist).
- Network downloads, webhooks, and skin fetchers (fail-closed SSRF / DNS-rebinding guards in `validate.js` and `http.js`, plus `skins.js` and `skinsrestorer.js`).
- Anything that writes to disk, parses configs, spawns processes, or resolves paths (`safeTarget`, `ipc-guard.js`, `theme-wallpaper.js` magic-byte & theme-settings sanitization, `yauzl`/`yazl` archive extraction and symlink rejection, `smol-toml`/`yaml` config parsing, JVM/executable path validation).
- Secrets at rest and in transit (the launcher's encrypted store, `redactSettingsForRenderer`, and `logger.js` secret scrubbing).

The app runs locally and has no server-side component and no user accounts, so issues that require an
attacker to already have full control of the machine are out of scope.

## What to expect

This is a small project maintained by one person, so there is no guaranteed response time. Reports
are read and answered as soon as possible. If a fix is needed, it will ship in a normal release and
be credited in the changelog unless you ask to stay anonymous.

## Supported versions

| Version | Supported |
|---|---|
| 13.x | :white_check_mark: Current release |
| < 13.0 | :x: End of life |

Only the latest release receives security fixes. Users should always update to the newest version.
