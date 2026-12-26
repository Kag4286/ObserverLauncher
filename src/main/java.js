const { execFile } = require('child_process');

function parseJavaVersion(output) { const m = output.match(/version\s+"([^"]+)"/i); return m ? m[1] : 'Detected'; }
// FEATURE: 32-bit Java caps the JVM heap at roughly 2GB no matter what -Xmx is set to (and often
// refuses to start at all above that) — a common source of "server won't start, no clear error" for
// anyone who happens to have an old/32-bit Java on PATH. `java -version` prints "64-Bit Server VM" (or
// "32-Bit ...") on its own output, so this is detected for free from the same call, no extra process.
function parseJavaArch(output) { if (/64-Bit/i.test(output)) return '64-bit'; if (/32-Bit/i.test(output)) return '32-bit'; return 'unknown'; }
// ERROR SURFACING (1.1.0): execFile's raw message is "spawn java ENOENT" / "EACCES" — meaningless to
// a beginner. Map the common failures to something actionable before it reaches the UI (which shows
// it inside set.javaBad). Mirrors the download-module philosophy: name the cause + the fix.
function javaErrorMessage(javaPath, error) {
  const code = error?.code;
  if (code === 'ENOENT') return `No Java found at "${javaPath}". Install Java (Settings → Install Java automatically) or point the path at a real java executable.`;
  if (code === 'EACCES') return `Java at "${javaPath}" is not executable — check the file's permissions, or choose another Java path.`;
  if (error?.killed) return `"${javaPath} -version" timed out — the path may point at a program that is not Java.`;
  return `Could not run "${javaPath} -version": ${error?.message || 'unknown error'}.`;
}
function detectJava(javaPath = 'java') {
  // E2E: under `npm run test:e2e` (OBSERVER_E2E=1) skip the real `java -version` spawn so the
  // run is deterministic on any CI runner regardless of an installed JDK. Returns the same
  // shape as the real probe (a modern Java) so the boot/refreshUI path stays exercised.
  if (process.env.OBSERVER_E2E === '1') return Promise.resolve({ ok: true, version: 21, arch: 'x64', path: javaPath, e2eStub: true });
  return new Promise(resolve => execFile(javaPath, ['-version'], { windowsHide: true }, (error, stdout, stderr) => { if (error) return resolve({ ok: false, message: javaErrorMessage(javaPath, error) }); const combined = stderr + stdout; resolve({ ok: true, version: parseJavaVersion(combined), arch: parseJavaArch(combined), path: javaPath }); }));
}
// SYNC: Minecraft switched from 1.x to calendar versioning (26.x). Both schemes must map to a
// minimum Java version or validation silently skips (the old regex only knew 1.x, so a Java 17
// install passed the pre-start check for a 26.x jar and crashed later with an obscure JVM error).
// Verified live against Mojang's version manifest javaVersion field (piston-meta):
//   26.1–26.3 → Java 25 (java-runtime-epsilon), 1.20.5+/1.21.x → Java 21, 1.18+ → 17, 1.17 → 16, older → 8.
function requiredJavaForJar(jar) {
  const s = String(jar || '');
  let m = s.match(/\b1\.(\d{1,2})(?:\.(\d{1,2}))?\b/);
  if (m) {
    const minor = Number(m[1]), patch = Number(m[2] || 0);
    if (minor >= 21) return 21;
    if (minor === 20 && patch >= 5) return 21;
    if (minor >= 18) return 17;
    if (minor >= 17) return 16;
    return 8;
  }
  if (/\b26\.\d{1,2}(?:\.\d{1,2})?\b/.test(s)) return 25;
  return null; // unknown scheme — validation skipped rather than guessed
}
function javaMajor(version) { const m = String(version || '').match(/(?:1\.)?(\d+)/); return m ? Number(m[1]) : null; }
// Platform helpers for the Java auto-installer (Adoptium). Windows gets a .zip with java.exe;
// Linux/mac get a .tar.gz with a plain `java` binary. Kept here (pure, testable) so the IPC
// handler in settings-handlers.js stays platform-branch-free.
function javaRuntimeOs(platform = process.platform) {
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'mac';
  return 'linux';
}
function javaRuntimeExt(osName = javaRuntimeOs()) { return osName === 'windows' ? 'zip' : 'tar.gz'; }
function javaBinName(osName = javaRuntimeOs()) { return osName === 'windows' ? 'java.exe' : 'java'; }
// NOTE: findJavaDescendant lives in ./platform/win32.js — a copy of it used to exist here too and
// drifted out of sync. The platform module is the single source of truth for process-tree walking.

// FEATURE: extracted from main.js — needs serverFiles() to check for a runnable jar/launchScript, and
// takes javaInfo explicitly instead of closing over the module-level variable, so this stays testable
// on its own.
function validateStart(settings, javaInfo, serverFilesFn, requiredJavaFn) {
  if (!settings.serverPath || !require('fs').existsSync(settings.serverPath)) return 'Choose a valid server folder first.';
  const info = serverFilesFn(settings.serverPath);
  if (info.engineType === 'native' || info.nativeBinary || ((info.hasPumpkinConfig || info.hasHorizonConfig) && !info.jar && !info.launchScript)) {
    if (info.nativeBinary && !require('fs').existsSync(require('path').join(settings.serverPath, info.nativeBinary))) {
      return `Native executable "${info.nativeBinary}" not found in server folder.`;
    }
    return null;
  }
  if (!info.jar && !info.launchScript) return 'No runnable server .jar or run.bat was found in the selected folder.';
  if (!javaInfo?.ok) return 'Java was not detected. Set a valid Java path in Settings.';
  // 2.2.0 (Java gap): requiredJavaFn lets the caller resolve the requirement for a jar-less
  // NeoForge/Forge run.bat server (via libraries/); injected to avoid a circular require between
  // java.js and server-java.js. Falls back to the name-based jar check when not supplied.
  const required = requiredJavaFn ? requiredJavaFn(settings.serverPath, serverFilesFn) : requiredJavaForJar(info.jar || '');
  const actual = javaMajor(javaInfo.version);
  if (required && actual && actual < required) return `${info.jar || info.launchScript} needs Java ${required}+; detected Java ${actual}.`;
  const customArgs = String(settings.jvmArgs || '').trim();
  if (customArgs) {
    if (actual && actual < 17 && /-XX:\+UseShenandoahGC\b/i.test(customArgs)) {
      return `Detected Java ${actual}, which does not support Shenandoah GC (-XX:+UseShenandoahGC). Switch to Aikar's flags or G1 tuned preset in Settings.`;
    }
    if (actual && actual < 17 && /-XX:\+UseZGC\b/i.test(customArgs)) {
      return `Detected Java ${actual}, which does not support ZGC (-XX:+UseZGC). Switch to Aikar's flags or G1 tuned preset in Settings.`;
    }
  }
  // FEATURE: 32-bit Java realistically cannot honor a large -Xmx (it errors out or silently clamps
  // depending on the build) — catch this before spawning instead of letting the process fail with a
  // JVM error that doesn't explain WHY. Custom JVM args are checked for an explicit -Xmx; otherwise the
  // Maximum memory (GB) field is used, matching what startServerInternal actually launches with.
  if (javaInfo.arch === '32-bit') {
    const xmxMatch = customArgs.match(/-Xmx(\d+(?:\.\d+)?)([kKmMgGtT])/);
    const unit = xmxMatch ? xmxMatch[2].toLowerCase() : 'g';
    const xmxNum = xmxMatch ? Number(xmxMatch[1]) : 0;
    const requestedGB = xmxMatch
      ? (unit === 't' ? xmxNum * 1024 : unit === 'g' ? xmxNum : unit === 'm' ? xmxNum / 1024 : xmxNum / (1024 * 1024))
      : Number(settings.memoryMax || 6);
    if (requestedGB > 2) return `Detected 32-bit Java, which cannot reliably allocate more than ~2GB of RAM (requested ${requestedGB}GB). Install 64-bit Java, or lower Maximum memory / your -Xmx to 2GB or less.`;
    if (customArgs && /-XX:\+UseZGC\b/i.test(customArgs)) return "ZGC requires 64-bit Java. Switch to Aikar's flags or install 64-bit Java in Settings.";
  }
  return null;
}

module.exports = { parseJavaVersion, detectJava, requiredJavaForJar, javaMajor, validateStart, javaRuntimeOs, javaRuntimeExt, javaBinName };
