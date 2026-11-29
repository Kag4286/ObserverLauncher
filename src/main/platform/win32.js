const { execFile } = require('child_process');
const { runPowerShell, psQuote } = require('../http.js');
const psHost = require('./ps-host.js');

// 2.4.0 (perf): prefer the persistent PowerShell host (no per-call spawn) and fall back to the
// one-shot runPowerShell if the host is unavailable / errors, so behaviour never regresses.
// Returns the same { ok, stdout, error } shape runPowerShell does.
async function runPS(script, timeoutMs) {
  if (psHost.IS_WIN) {
    try {
      const stdout = await psHost.run(script, timeoutMs || 8000);
      return { ok: true, error: null, stdout };
    } catch { /* fall through to one-shot */ }
  }
  return runPowerShell(script, timeoutMs);
}

// Find the real java.exe descendant of a root pid (handles cmd.exe -> java.exe via run.bat, and shim cases).
// When `filterPattern` is empty (native engine mode via findServerDescendant), never mistake Windows
// console helper children (`conhost.exe`, `OpenConsole.exe`, `csrss.exe`, `werfault.exe`) for the
// server process — and if `$root` itself is already a non-shell executable (e.g. `pumpkin.exe`,
// `horizon-server.exe`), return `$root` immediately.
const WIN_HELPER_PROCS_RE = '^(conhost|openconsole|windowsterminal|wt|csrss|werfault)(\\.exe)?$';
const WIN_SHELL_PROCS_RE = '^(cmd|powershell|pwsh|bash|sh)$';

function findJavaDescendant(rootPid, filterPattern = '^java(w)?\\.exe$') {
  const root = Number(rootPid);
  if (!Number.isInteger(root) || root <= 0) return Promise.resolve(null);
  const script = `
$root=${root}
$pat=${psQuote(filterPattern || '')}
$helperPat=${psQuote(WIN_HELPER_PROCS_RE)}
$shellPat=${psQuote(WIN_SHELL_PROCS_RE)}
if(-not $pat){
  $r0=Get-Process -Id $root -ErrorAction SilentlyContinue
  if($r0 -and $r0.ProcessName -notmatch $shellPat){ "$root"; return }
}
$frontier=@($root); $visited=New-Object System.Collections.Generic.HashSet[int]; $best=0; $bestWs=-1
$guard=0
while($frontier.Count -gt 0 -and $guard -lt 32){
  $guard++
  $next=@()
  foreach($cur in $frontier){
    if(-not $visited.Add([int]$cur)){ continue }
    $kids=Get-CimInstance Win32_Process -Filter "ParentProcessId=$cur" -ErrorAction SilentlyContinue
    if(-not $kids){ $kids=Get-WmiObject Win32_Process -Filter "ParentProcessId=$cur" -ErrorAction SilentlyContinue }
    foreach($k in $kids){
      $kName=[string]$k.Name
      $isHelper=(-not $pat) -and ($kName -match $helperPat)
      if((-not $isHelper) -and (-not $pat -or $kName -match $pat)){
        $ws=0; try{ $ws=[int64]$k.WorkingSetSize }catch{}
        if($ws -gt $bestWs){ $bestWs=$ws; $best=[int]$k.ProcessId }
      }
      $next += [int]$k.ProcessId
    }
  }
  $frontier=$next
}
if($best -gt 0){ "$best" }
else { $r=Get-Process -Id $root -ErrorAction SilentlyContinue; if(-not $pat -or ($r -and $r.ProcessName -match '^java(w)?$')){ "$root" } }
`.trim();
  return runPS(script).then(r => {
    const id = parseInt(String(r.stdout).trim(), 10);
    return Number.isFinite(id) ? id : null;
  }).catch(() => null);
}

function findServerDescendant(rootPid) {
  return findJavaDescendant(rootPid, "").then(res => res || (Number.isFinite(Number(rootPid)) ? Number(rootPid) : null));
}

// Process identity for orphan cleanup (v2.0.0). Returns { alive, name, startTimeMs }
// for a pid, or null if it is not running. startTimeMs (process creation time) is
// unique per process lifetime and is what lets orphan cleanup detect PID REUSE
// before killing: a reused pid (different creation time) must NEVER be killed.
async function getProcessInfo(pid) {
  const n = Number(pid);
  if (!Number.isFinite(n) || n <= 0) return null;
  // NO `exit` here: this runs inside the persistent REPL, where `exit` would kill the whole host.
  const script = `$p=Get-CimInstance Win32_Process -Filter "ProcessId=${n}" -ErrorAction SilentlyContinue;
if($p){ "$($p.Name)|$(([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds())" }`;
  try {
    const r = await runPS(script, 8000);
    if (!r.ok || !r.stdout || !r.stdout.trim()) return null;
    const [name, ms] = String(r.stdout).trim().split('|');
    const startTimeMs = Number(ms);
    return { alive: true, name: name || null, startTimeMs: Number.isFinite(startTimeMs) ? startTimeMs : null };
  } catch { return null; }
}

async function getProcessMetrics(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return null;
  // BUGFIX: PowerShell string output uses the CURRENT CULTURE — on a
  // vi-VN / de-DE / pt-BR system, TotalSeconds prints "45,6712" (comma).
  // Number("45,6712")===NaN, which poisoned the CPU calc into a permanent
  // 0% (previousCpu never updates). Force InvariantCulture so decimals are
  // always "." regardless of the user's Windows language.
  const script = `[System.Threading.Thread]::CurrentThread.CurrentCulture=[cultureinfo]::InvariantCulture;
$p=Get-Process -Id ${n} -ErrorAction SilentlyContinue;if(-not $p){ return };$c=0;try{$c=$p.TotalProcessorTime.TotalSeconds}catch{try{$c=$p.CPU}catch{}};try{ $ws=$p.WorkingSet64 }catch{ $ws=0 }; if($ws -eq 0){ try{ $ws=(Get-CimInstance Win32_Process -Filter "ProcessId=${n}" -ErrorAction SilentlyContinue).WorkingSetSize }catch{} }; "$([math]::Round($ws/1MB,2))|$([math]::Round($c,3))"`;
  const r = await runPS(script);
  if (!r.stdout || !r.stdout.trim()) {
    // Fallback via wmic/tasklist if PowerShell Get-Process failed (e.g., 32/64-bit mismatch or policy)
    try{
      const { execFile } = require('child_process');
      const wmic = await new Promise(res=> execFile('wmic', ['process','where',`ProcessId=${n}`,'get','WorkingSetSize','/value'], {windowsHide:true, timeout:4000}, (e,stdout)=> res(stdout||'')));
      const m=wmic.match(/WorkingSetSize=(\d+)/); if(m){ const mb=Math.round(Number(m[1])/1024/1024); return { memoryMB: mb, cpuTime: 0 }; }
    }catch{}
    return null;
  }
  const [memRaw, cpuRaw] = String(r.stdout).trim().split('|');
  const mem = Number(memRaw), cpu = Number(cpuRaw);
  if (!Number.isFinite(mem) && !Number.isFinite(cpu)) return null;
  return { memoryMB: Number.isFinite(mem) ? mem : 0, cpuTime: Number.isFinite(cpu) ? cpu : 0 };
}

async function createBackup({ serverPath, worlds, destZip }) {
  // PARITY with Linux: world names come from disk scanning but are still validated — a name
  // starting with `-` would be parsed as a CLI flag, `/` or `..` would archive outside serverPath.
  const { isSafeWorldName } = require('../validate.js');
  const safeWorlds = Array.isArray(worlds) ? worlds.filter(isSafeWorldName) : [];
  if (!safeWorlds.length) return { ok: false, error: 'No valid world folders to back up.' };
  const paths = safeWorlds.map(w => psQuote(require('path').join(serverPath, w))).join(',');
  const r = await runPowerShell(`Compress-Archive -LiteralPath @(${paths}) -DestinationPath ${psQuote(destZip)} -Force`, 300000);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

async function verifyZipEntriesWin(archivePath, label = 'Archive') {
  const { isSafeArchiveEntry } = require('../validate.js');
  let entries = null;
  try {
    const list = await runPowerShell(`Add-Type -AssemblyName System.IO.Compression.FileSystem; $z = [System.IO.Compression.ZipFile]::OpenRead(${psQuote(archivePath)}); try { $z.Entries | ForEach-Object { $_.FullName } } finally { $z.Dispose() }`, 30000);
    if (list && list.ok) {
      entries = (list.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    }
  } catch {
    entries = null;
  }
  if (!entries) return { ok: false, error: `Could not read the ${label.toLowerCase()} to verify it is safe (unsupported or corrupt format) — extraction stopped.` };
  const bad = entries.find(e => !isSafeArchiveEntry(e));
  if (bad) return { ok: false, error: `${label} contains an unsafe path ("${bad}") — extraction stopped for safety.` };
  return { ok: true };
}

async function restoreBackup({ destPath, zipPath }) {
  const v = await verifyZipEntriesWin(zipPath, 'Backup');
  if (!v.ok) return v;
  const r = await runPowerShell(`Expand-Archive -LiteralPath ${psQuote(zipPath)} -DestinationPath ${psQuote(destPath)} -Force`, 300000);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

async function allowFirewall(port) {
  // BUGFIX (command injection): `port` arrives from the renderer and used to be
  // interpolated raw into `-LocalPort ${port}` inside an ELEVATED PowerShell
  // (UAC). A value like `80; Remove-Item C:\...` would run as admin. Validate
  // here too (defense in depth — the IPC layer already checks) and only ever
  // interpolate the coerced integer.
  const { isValidPort } = require('../validate.js');
  const p = isValidPort(port);
  if (p === null) return { ok: false, error: 'Invalid port.' };
  const ruleName = `ObserverLauncher-${p}`;
  const innerScript = `if (-not (Get-NetFirewallRule -DisplayName '${ruleName.replace(/'/g, "''")}' -ErrorAction SilentlyContinue)) { New-NetFirewallRule -DisplayName '${ruleName.replace(/'/g, "''")}' -Direction Inbound -Protocol TCP -LocalPort ${p} -Action Allow -ErrorAction Stop }`;
  const encoded = Buffer.from(innerScript, 'utf16le').toString('base64');
  const outer = `$p = Start-Process powershell -ArgumentList '-NoProfile -EncodedCommand ${encoded}' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
  const r = await runPowerShell(outer, 120000);
  return r.ok ? { ok: true } : { ok: false, error: r.error || 'Could not create firewall rule — UAC dismissed or rule exists.' };
}

module.exports = { findJavaDescendant, findServerDescendant, getProcessInfo, getProcessMetrics, createBackup, restoreBackup, allowFirewall, extractArchive, createArchive };

// Cross-platform archive helpers used by the Java installer and .mrpack import/export.
// Windows side wraps PowerShell's Expand-Archive / Compress-Archive (unchanged behaviour).
async function extractArchive(archivePath, destDir) {
  // PARITY with Linux: list entries first and refuse the archive on the first unsafe path. .NET's
  // Expand-Archive already blocks traversal itself, but this makes the two platforms behave the
  // same and fails with a clear message instead of a partial extract.
  const v = await verifyZipEntriesWin(archivePath, 'Archive');
  if (!v.ok) return v;
  const r = await runPowerShell(`Expand-Archive -LiteralPath ${psQuote(archivePath)} -DestinationPath ${psQuote(destDir)} -Force`, 300000);
  return r.ok ? { ok: true } : { ok: false, error: r.error || 'Could not extract the archive.' };
}
async function createArchive(srcPath, destArchive) {
  // PARITY with Linux: archive the CONTENTS of srcPath, not the folder itself. Use -LiteralPath
  // (never -Path, which treats `[` `]` in folder names as wildcards) via .NET ZipFile for exact
  // cross-platform root layout even when srcPath contains special characters.
  const script = `Add-Type -AssemblyName System.IO.Compression.FileSystem; $d=${psQuote(destArchive)}; if(Test-Path -LiteralPath $d){ Remove-Item -LiteralPath $d -Force }; [System.IO.Compression.ZipFile]::CreateFromDirectory(${psQuote(srcPath)}, $d, [System.IO.Compression.CompressionLevel]::Optimal, $false)`;
  const r = await runPowerShell(script, 300000);
  return r.ok ? { ok: true } : { ok: false, error: r.error || 'Could not create the archive.' };
}
