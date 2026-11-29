// js/08b-console.js — dedicated Server Console module (loaded right after 08-shell.js).
// Owns: ANSI/§ color rendering, cross-instance log isolation, scroll-safe DOM trimming,
// search highlighting, auto-scroll/wrap/copy controls, Tab autocomplete, history persistence,
// and engine-aware quick commands.
const CONSOLE_ANSI_RE = /\u001b\[([0-9;]*)m/g;
const CONSOLE_CSI_RE = /\u001b\[[0-9;]*[a-zA-Z]/g;
const CONSOLE_MC_RE = /\u00a7[0-9a-fk-or]/gi;
const CONSOLE_HISTORY_KEY = 'ol.console.history';
const CONSOLE_HISTORY_MAX = 50;
const CONSOLE_DOM_CAP = 600;
const CONSOLE_DOM_PAUSED_CAP = 1500;

const LOG_BADGE = { error: 'ERR', warn: 'WRN', command: 'CMD', system: 'SYS', info: 'INF' };

const ANSI_FG_CLASS = {
  30: 'ansi-gray', 31: 'ansi-red', 32: 'ansi-green', 33: 'ansi-yellow',
  34: 'ansi-blue', 35: 'ansi-magenta', 36: 'ansi-cyan', 37: 'ansi-white',
  90: 'ansi-gray', 91: 'ansi-red', 92: 'ansi-green', 93: 'ansi-yellow',
  94: 'ansi-blue', 95: 'ansi-magenta', 96: 'ansi-cyan', 97: 'ansi-white',
};
const MC_FG_CLASS = {
  0: 'ansi-gray', 1: 'ansi-blue', 2: 'ansi-green', 3: 'ansi-cyan',
  4: 'ansi-red', 5: 'ansi-magenta', 6: 'ansi-yellow', 7: 'ansi-white',
  8: 'ansi-gray', 9: 'ansi-blue', a: 'ansi-green', b: 'ansi-cyan',
  c: 'ansi-red', d: 'ansi-magenta', e: 'ansi-yellow', f: 'ansi-white',
};

function stripConsoleAnsi(text) {
  return String(text || '').replace(CONSOLE_CSI_RE, '').replace(CONSOLE_MC_RE, '');
}

function logLevel(line) {
  if (!line) return 'info';
  if (line.type === 'error' || line.type === 'stderr') return 'error';
  if (line.type === 'command') return 'command';
  if (line.type === 'system') return 'system';
  const clean = stripConsoleAnsi(line.text || '');
  const trimmed = clean.trim();
  if (
    /\/(?:ERROR|FATAL|SEVERE)\]/i.test(clean)
    || /^\d{2}:\d{2}:\d{2}\s+(?:ERROR|FATAL)\b/i.test(trimmed)
    || /\bthread\s+'[^']+'\s+panicked\b/i.test(clean)
    || /^(?:Caused by:|[\w.$]+(?:Exception|Error):)/.test(trimmed)
    || /Unknown or incomplete command|Incorrect argument|Unknown command|No player was found|No entity was found|<--\[HERE\]/i.test(clean)
  ) return 'error';
  if (
    /\]:\s*\[?WARN/i.test(clean)
    || /\/WARN\]/i.test(clean)
    || /^WARNING:/i.test(trimmed)
    || /^\d{2}:\d{2}:\d{2}\s+WARN\b/i.test(trimmed)
  ) return 'warn';
  return 'info';
}

function shouldAcceptLogLine(line, activeInstanceId) {
  if (!line) return false;
  if (line.instanceId && activeInstanceId && line.instanceId !== activeInstanceId) return false;
  return true;
}

function highlightEscapedHtml(html, query) {
  if (!query) return html;
  const escapedQ = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escapedQ})`, 'gi');
  // Split around HTML tags so attributes/tag names are never touched.
  return html.split(/(<[^>]+>)/g).map((part, idx) => (idx % 2 === 1 ? part : part.replace(re, '<mark class="log-hit">$1</mark>'))).join('');
}

// Parse ANSI SGR (\x1b[...m) and Minecraft section-sign (§) codes into safe, escaped HTML spans,
// preserving known-player links and optional search match highlights.
function formatConsoleText(text, names, query) {
  const src = String(text || '');
  if (!src) return '';
  const tokenRe = /\u001b\[([0-9;]*)m|\u001b\[[0-9;]*[a-zA-Z]|\u00a7([0-9a-fk-or])/gi;
  let fg = '', bold = false, italic = false, underline = false, strike = false;
  let out = '', last = 0, m;

  const emitChunk = (seg) => {
    if (!seg) return;
    let html = typeof linkifyKnownPlayers === 'function' ? linkifyKnownPlayers(seg, names) : esc(seg);
    if (query) html = highlightEscapedHtml(html, query);
    const cls = [];
    if (fg) cls.push(fg);
    if (bold) cls.push('ansi-bold');
    if (italic) cls.push('ansi-italic');
    if (underline) cls.push('ansi-underline');
    if (strike) cls.push('ansi-strike');
    out += cls.length ? `<span class="${cls.join(' ')}">${html}</span>` : html;
  };

  while ((m = tokenRe.exec(src)) !== null) {
    if (m.index > last) emitChunk(src.slice(last, m.index));
    last = tokenRe.lastIndex;
    if (m[1] !== undefined) {
      const codes = (m[1] || '0').split(';').map(n => parseInt(n, 10) || 0);
      for (const c of codes) {
        if (c === 0) { fg = ''; bold = false; italic = false; underline = false; strike = false; }
        else if (c === 1) bold = true;
        else if (c === 3) italic = true;
        else if (c === 4) underline = true;
        else if (c === 9) strike = true;
        else if (c === 22) bold = false;
        else if (c === 23) italic = false;
        else if (c === 24) underline = false;
        else if (c === 39) fg = '';
        else if (ANSI_FG_CLASS[c]) fg = ANSI_FG_CLASS[c];
      }
    } else if (m[2] !== undefined) {
      const code = m[2].toLowerCase();
      if (code === 'r') { fg = ''; bold = false; italic = false; underline = false; strike = false; }
      else if (code === 'l') bold = true;
      else if (code === 'o') italic = true;
      else if (code === 'n') underline = true;
      else if (code === 'm') strike = true;
      else if (MC_FG_CLASS[code]) { fg = MC_FG_CLASS[code]; bold = false; italic = false; underline = false; strike = false; }
    }
  }
  if (last < src.length) emitChunk(src.slice(last));
  return out;
}

// ============ CONSOLE STATE ============
let logFilter = 'all', logPaused = false, logQuery = '', logWrap = true;
let logUnreadCount = 0;
let logQueue = [], logFlushScheduled = false;
let cmdHistory = [], cmdHistoryIdx = -1, cmdDraft = '';
let cmdSending = false;
let _lastQuickSig = '';

function loadCmdHistory() {
  try {
    const raw = localStorage.getItem(CONSOLE_HISTORY_KEY);
    const arr = JSON.parse(raw || '[]');
    if (Array.isArray(arr)) cmdHistory = arr.filter(x => typeof x === 'string' && x.trim()).slice(0, CONSOLE_HISTORY_MAX);
  } catch {}
}
function saveCmdHistory() {
  try { localStorage.setItem(CONSOLE_HISTORY_KEY, JSON.stringify(cmdHistory.slice(0, CONSOLE_HISTORY_MAX))); } catch {}
}

function logVisible(level, plainText) {
  if (logFilter !== 'all' && level !== logFilter) return false;
  if (logQuery && !String(plainText || '').toLowerCase().includes(logQuery)) return false;
  return true;
}

function consolePlayerNames() {
  const set = new Set();
  try { for (const p of (state.live?.players || [])) { const n = typeof p === 'string' ? p : (p && p.name); if (isSafePlayerName(n)) set.add(n); } } catch {}
  try { const f = state.files || {}; for (const k of ['knownPlayers', 'whitelist', 'ops', 'banned']) { for (const p of (f[k] || [])) { const n = typeof p === 'string' ? p : (p && p.name); if (isSafePlayerName(n)) set.add(n); } } } catch {}
  return [...set];
}

function syncAutoScrollUi() {
  const btn = $('#toggleAutoScroll');
  if (btn) {
    btn.classList.toggle('active', !logPaused);
    btn.setAttribute('aria-pressed', String(!logPaused));
    btn.textContent = logPaused ? t('con.paused') : t('con.autoScroll');
  }
  const j = $('#logJump');
  if (j) {
    if (!logPaused) {
      logUnreadCount = 0;
      j.hidden = true;
    } else if (logUnreadCount > 0) {
      j.textContent = t('con.newLines', { n: logUnreadCount });
      j.hidden = false;
    }
  }
}

function updateLogHint() {
  const o = $('#logOutput');
  const allLines = o ? o.querySelectorAll('.log-line') : [];
  const total = allLines.length;
  let visible = 0;
  for (const el of allLines) if (!el.hidden) visible++;
  const empty = $('#logEmpty');
  const noMatch = $('#logNoMatch');
  if (empty) empty.hidden = total > 0;
  if (noMatch) noMatch.hidden = total === 0 || visible > 0;
  const hint = $('.log-hint');
  if (hint) hint.textContent = (logQuery || logFilter !== 'all') ? t('con.matches', { n: visible }) : t('con.tip');
}

function buildLogLineEl(line, names, sweep) {
  const d = document.createElement('div');
  const level = logLevel(line);
  const rawText = String(line.text || '');
  const plainText = stripConsoleAnsi(rawText);
  d.className = `log-line ${line.type || ''}${sweep ? ' sweep' : ''}`;
  d.dataset.level = level;
  d.dataset.text = plainText.slice(0, 2000);
  d.dataset.raw = rawText.slice(0, 2000);
  const copyTip = esc(t('con.copyLine'));
  d.innerHTML = `<span class="lvl">${LOG_BADGE[level] || 'INF'}</span><span class="time">${esc(line.time || '')}</span><span class="log-msg">${formatConsoleText(rawText, names, logQuery)}</span><button type="button" class="log-line-copy" data-copy-line title="${copyTip}" aria-label="${copyTip}">⧉</button>`;
  if (!logVisible(level, plainText)) d.hidden = true;
  return d;
}

function trimLogDom(o, preserveScroll) {
  const cap = logPaused ? CONSOLE_DOM_PAUSED_CAP : CONSOLE_DOM_CAP;
  const excess = o.children.length - cap;
  if (excess <= 0) return;
  const prevH = preserveScroll ? o.scrollHeight : 0;
  const r = document.createRange();
  r.setStartBefore(o.firstChild);
  r.setEndAfter(o.children[excess - 1]);
  r.deleteContents();
  if (preserveScroll) {
    const delta = prevH - o.scrollHeight;
    if (delta > 0) o.scrollTop = Math.max(0, o.scrollTop - delta);
  }
}

function reapplyLogFilter(rerenderHighlight) {
  const o = $('#logOutput');
  if (!o) return;
  const names = rerenderHighlight ? consolePlayerNames() : null;
  for (const d of o.querySelectorAll('.log-line')) {
    const vis = logVisible(d.dataset.level, d.dataset.text || '');
    d.hidden = !vis;
    if (rerenderHighlight && vis) {
      const msg = d.querySelector('.log-msg');
      if (msg) msg.innerHTML = formatConsoleText(d.dataset.raw || d.dataset.text || '', names, logQuery);
    }
  }
  updateLogHint();
}

function flushLogs() {
  const o = $('#logOutput');
  if (!o || !logQueue.length) { logFlushScheduled = false; return; }
  const wasAtBottom = o.scrollHeight - o.scrollTop - o.clientHeight < 40;
  const sweep = logQueue.length <= 3;
  const frag = document.createDocumentFragment();
  let added = 0, addedVisible = 0;
  const names = consolePlayerNames();
  while (logQueue.length && added < 80) {
    const line = logQueue.shift();
    const d = buildLogLineEl(line, names, sweep);
    if (!d.hidden) addedVisible++;
    frag.appendChild(d);
    added++;
  }
  o.classList.add('has-content');
  o.appendChild(frag);
  trimLogDom(o, !wasAtBottom || logPaused);
  updateLogHint();
  if (wasAtBottom && !logPaused) {
    o.scrollTop = o.scrollHeight;
    logUnreadCount = 0;
  } else if (addedVisible > 0) {
    logUnreadCount += addedVisible;
    syncAutoScrollUi();
  }
  if (logQueue.length) requestAnimationFrame(flushLogs);
  else logFlushScheduled = false;
}

function addLog(line) {
  if (!shouldAcceptLogLine(line, state?.activeInstanceId)) return;
  logQueue.push(line);
  if (!logFlushScheduled) { logFlushScheduled = true; requestAnimationFrame(flushLogs); }
}

function addLogsBatch(lines) {
  if (!lines || !lines.length) return;
  for (const l of lines) {
    if (shouldAcceptLogLine(l, state?.activeInstanceId)) logQueue.push(l);
  }
  if (logQueue.length && !logFlushScheduled) { logFlushScheduled = true; requestAnimationFrame(flushLogs); }
}

function resetConsoleBufferState() {
  logQueue = [];
  logFlushScheduled = false;
  logPaused = false;
  logUnreadCount = 0;
}

function reportCommandError(errMsg) {
  toast(errMsg, 'error');
  addLog({
    time: new Date().toLocaleTimeString(),
    text: t('con.sendFailed', { m: errMsg }),
    type: 'error',
    instanceId: state?.activeInstanceId || null,
  });
}

function repaintConsole(lines) {
  const o = $('#logOutput');
  if (!o) return;
  resetConsoleBufferState();
  o.innerHTML = '';
  const arr = (Array.isArray(lines) ? lines : []).slice(-CONSOLE_DOM_CAP);
  if (!arr.length) {
    o.classList.remove('has-content');
    syncAutoScrollUi();
    updateLogHint();
    return;
  }
  const frag = document.createDocumentFragment();
  const names = consolePlayerNames();
  for (const line of arr) frag.appendChild(buildLogLineEl(line, names, false));
  o.classList.add('has-content');
  o.appendChild(frag);
  o.scrollTop = o.scrollHeight;
  syncAutoScrollUi();
  updateLogHint();
}

// ============ COMMAND SUBMISSION, HISTORY & AUTOCOMPLETE ============
function pushCmdHistory(c) {
  c = String(c || '').trim();
  if (!c) return;
  cmdHistory = cmdHistory.filter(x => x !== c);
  cmdHistory.unshift(c);
  if (cmdHistory.length > CONSOLE_HISTORY_MAX) cmdHistory.length = CONSOLE_HISTORY_MAX;
  cmdHistoryIdx = -1;
  cmdDraft = '';
  saveCmdHistory();
  renderRecentCommands();
}

function renderRecentCommands() {
  const wrap = $('#recentCommands'), group = $('#recentCommandsGroup');
  if (!wrap || !group) return;
  const shown = cmdHistory.slice(0, 8);
  if (!shown.length) { group.hidden = true; return; }
  group.hidden = false;
  wrap.innerHTML = '';
  shown.forEach(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c;
    b.title = c;
    b.onclick = (e) => {
      if (e.shiftKey) {
        const inp = $('#commandInput');
        if (inp) { inp.value = c; inp.focus(); }
      } else {
        command(c);
      }
    };
    wrap.append(b);
  });
}

async function command(c) {
  const trimmed = String(c || '').trim();
  if (!trimmed) return { ok: false };
  if (/[\r\n]/.test(trimmed)) {
    toast(t('toast.cmdInvalid'), 'error');
    return { ok: false, error: t('toast.cmdInvalid') };
  }
  if (cmdSending) return { ok: false };
  cmdSending = true;
  const sendBtn = $('#commandForm button[type="submit"], #commandForm button:not([type])');
  if (sendBtn) sendBtn.disabled = true;
  try {
    const r = await window.observer.command(trimmed);
    if (!r || !r.ok) {
      const errMsg = (r && r.error) || 'Failed to send command.';
      reportCommandError(errMsg);
      return r || { ok: false, error: errMsg };
    }
    return r;
  } catch (e) {
    const errMsg = e?.message || 'Failed to send command.';
    reportCommandError(errMsg);
    return { ok: false, error: errMsg };
  } finally {
    cmdSending = false;
    if (sendBtn) sendBtn.disabled = false;
  }
}

function consoleEngineKind() {
  const f = state?.files || {};
  const sw = String(f.target?.software || f.target?.loader || '').toLowerCase();
  if (sw === 'pumpkin' || f.hasPumpkinConfig || /pumpkin/i.test(String(f.nativeBinary || ''))) return 'pumpkin';
  if (sw === 'horizon' || f.engineType === 'native' || f.nativeBinary) return 'horizon';
  if (sw === 'proxy' || sw === 'velocity' || f.isProxy) return 'proxy';
  if (/paper|purpur|leaf|folia|spigot|bukkit/.test(sw) || f.hasSpigotConfig) return 'paper-like';
  return 'vanilla';
}

const CONSOLE_QUICK_SETS = {
  'paper-like': [
    { cmd: 'list', label: 'list', descKey: 'con.listDesc' },
    { cmd: 'tps', label: 'tps', descKey: 'con.tpsDesc' },
    { cmd: 'spark healthreport', label: 'spark', descKey: 'con.sparkDesc' },
    { cmd: 'save-all', label: 'save-all', descKey: 'con.saveAllDesc' },
  ],
  pumpkin: [
    { cmd: 'list', label: 'list', descKey: 'con.listDesc' },
    { cmd: 'tps', label: 'tps', descKey: 'con.tpsDesc' },
    { cmd: 'help', label: 'help', descKey: 'con.helpDesc' },
    { cmd: 'whitelist list', label: 'whitelist', descKey: 'con.whitelistDesc' },
  ],
  vanilla: [
    { cmd: 'list', label: 'list', descKey: 'con.listDesc' },
    { cmd: 'tick query', label: 'tick query', descKey: 'con.tickDesc' },
    { cmd: 'save-all', label: 'save-all', descKey: 'con.saveAllDesc' },
    { cmd: 'whitelist list', label: 'whitelist', descKey: 'con.whitelistDesc' },
  ],
  horizon: [
    { cmd: 'list', label: 'list', descKey: 'con.listDesc' },
    { cmd: 'help', label: 'help', descKey: 'con.helpDesc' },
  ],
  proxy: [
    { cmd: 'glist', label: 'glist', descKey: 'con.listDesc' },
    { cmd: 'velocity plugins', label: 'plugins', descKey: 'con.helpDesc' },
  ],
};

function refreshConsoleChrome() {
  const kind = consoleEngineKind();
  const isOnline = state?.status === 'running' || state?.status === 'starting' || !!state?.running;
  const form = $('#commandForm');
  const inp = $('#commandInput');
  if (form) form.classList.toggle('is-offline', !isOnline);
  if (inp) inp.placeholder = isOnline ? t('con.placeholder') : t('con.offlinePh');
  syncAutoScrollUi();
  updateLogHint();

  const sig = `${kind}|${typeof currentLocale !== 'undefined' ? currentLocale : 'en'}`;
  const host = $('#quickCommands');
  if (host && sig !== _lastQuickSig) {
    _lastQuickSig = sig;
    const list = CONSOLE_QUICK_SETS[kind] || CONSOLE_QUICK_SETS.vanilla;
    host.innerHTML = list.map(item => `<button type="button" data-quick-cmd="${esc(item.cmd)}"><b>${esc(item.label)}</b><span>${esc(t(item.descKey))}</span></button>`).join('');
    host.querySelectorAll('[data-quick-cmd]').forEach(b => {
      b.onclick = async () => {
        const c = b.dataset.quickCmd;
        const r = await command(c);
        if (r && r.ok) pushCmdHistory(c);
      };
    });
  }
}

// ============ TAB AUTOCOMPLETE ============
const BASE_MC_COMMANDS = [
  'help', 'list', 'say', 'msg', 'tell', 'tp', 'gamemode', 'give', 'op', 'deop',
  'kick', 'ban', 'pardon', 'whitelist', 'time', 'weather', 'difficulty', 'gamerule',
  'seed', 'save-all', 'save-on', 'save-off', 'stop', 'kill', 'effect', 'xp',
  'clear', 'setworldspawn', 'worldborder',
];
const ENGINE_EXTRA_COMMANDS = {
  'paper-like': ['tps', 'mspt', 'tick', 'spark', 'plugins', 'version', 'timings'],
  pumpkin: ['tps', 'plugins', 'version'],
  vanilla: ['tick'],
  horizon: [],
  proxy: ['glist', 'velocity', 'end'],
};
const PLAYER_ARG_COMMANDS = new Set(['tp', 'op', 'deop', 'kick', 'ban', 'pardon', 'give', 'effect', 'clear', 'kill', 'xp', 'msg', 'tell']);
const SUBCOMMAND_HINTS = {
  gamemode: ['survival', 'creative', 'adventure', 'spectator'],
  difficulty: ['peaceful', 'easy', 'normal', 'hard'],
  weather: ['clear', 'rain', 'thunder'],
  time: ['set day', 'set noon', 'set night', 'set midnight', 'query daytime'],
  whitelist: ['list', 'on', 'off', 'reload', 'add', 'remove'],
  spark: ['tps', 'healthreport', 'profiler start', 'profiler stop', 'gc'],
  tick: ['query', 'rate', 'freeze', 'unfreeze'],
};

function getConsoleCompletions(rawInput) {
  const val = String(rawInput || '');
  const hasSlash = val.startsWith('/');
  const body = hasSlash ? val.slice(1) : val;
  if (!body) return [];
  const endsWithSpace = /\s$/.test(body);
  const parts = body.trim().split(/\s+/);
  const kind = consoleEngineKind();
  const cmdPool = [...new Set([...BASE_MC_COMMANDS, ...(ENGINE_EXTRA_COMMANDS[kind] || [])])].sort();

  if (parts.length === 1 && !endsWithSpace) {
    const pref = parts[0].toLowerCase();
    return cmdPool.filter(c => c.startsWith(pref) && c !== pref).slice(0, 8).map(c => ({ label: c, insert: c }));
  }

  const head = parts[0].toLowerCase();
  const argIdx = endsWithSpace ? parts.length : parts.length - 1;
  const curTok = endsWithSpace ? '' : parts[parts.length - 1].toLowerCase();
  const prefix = parts.slice(0, argIdx).join(' ') + ' ';

  let pool = [];
  if (argIdx === 1 && SUBCOMMAND_HINTS[head]) {
    pool = SUBCOMMAND_HINTS[head];
  } else if (head === 'whitelist' && argIdx === 2 && (parts[1] === 'add' || parts[1] === 'remove')) {
    pool = consolePlayerNames();
  } else if (head === 'gamemode' && argIdx === 2) {
    pool = consolePlayerNames();
  } else if (PLAYER_ARG_COMMANDS.has(head) && (argIdx === 1 || (head === 'tp' && argIdx === 2))) {
    pool = consolePlayerNames();
  }
  if (!pool.length) return [];
  return pool
    .filter(item => item.toLowerCase().startsWith(curTok) && item.toLowerCase() !== curTok)
    .slice(0, 8)
    .map(item => ({ label: item, insert: prefix + item }));
}

let suggestItems = [], suggestIdx = -1;
function closeCmdSuggest() {
  suggestItems = [];
  suggestIdx = -1;
  const box = $('#cmdSuggest');
  if (box) { box.hidden = true; box.innerHTML = ''; }
}
function renderCmdSuggest(items) {
  const box = $('#cmdSuggest');
  if (!box) return;
  if (!items || !items.length) { closeCmdSuggest(); return; }
  suggestItems = items;
  suggestIdx = Math.max(0, Math.min(suggestIdx < 0 ? 0 : suggestIdx, items.length - 1));
  box.innerHTML = items.map((it, i) => `<button type="button" class="cmd-suggest-item${i === suggestIdx ? ' active' : ''}" data-sidx="${i}" role="option" aria-selected="${i === suggestIdx}">${esc(it.insert)}</button>`).join('');
  box.hidden = false;
  box.querySelectorAll('.cmd-suggest-item').forEach(btn => {
    btn.onmousedown = (e) => {
      e.preventDefault();
      applyCmdSuggest(Number(btn.dataset.sidx));
    };
  });
}
function applyCmdSuggest(idx) {
  const item = suggestItems[idx];
  const inp = $('#commandInput');
  if (!item || !inp) return;
  inp.value = item.insert + (item.insert.includes(' ') ? '' : ' ');
  closeCmdSuggest();
  inp.focus();
}

// ============ DOM WIRING ============
function wireConsoleModule() {
  loadCmdHistory();
  renderRecentCommands();

  const logOutputEl = $('#logOutput');
  if (logOutputEl) {
    logOutputEl.addEventListener('click', e => {
      const copyBtn = e.target.closest('[data-copy-line]');
      if (copyBtn) {
        const row = copyBtn.closest('.log-line');
        const txt = row?.dataset?.text || '';
        if (txt && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(txt).then(() => toast(t('con.copied'), 'success')).catch(() => {});
        }
        return;
      }
      const a = e.target.closest('.log-player');
      if (!a) return;
      e.preventDefault();
      const name = a.dataset.player;
      if (!isSafePlayerName(name)) return;
      let uuid = null;
      try {
        const f = state.files || {};
        const lower = String(name).toLowerCase();
        for (const k of ['knownPlayers', 'whitelist', 'ops', 'banned']) {
          const hit = (f[k] || []).find(p => {
            const pn = typeof p === 'string' ? p : (p && p.name);
            return pn && String(pn).toLowerCase() === lower;
          });
          if (hit && typeof hit === 'object' && hit.uuid) { uuid = hit.uuid; break; }
        }
      } catch {}
      if (typeof switchTab === 'function') switchTab('players');
      if (typeof openPlayerInspector === 'function') openPlayerInspector(uuid, name);
    });

    logOutputEl.addEventListener('scroll', () => {
      const atBottom = logOutputEl.scrollHeight - logOutputEl.scrollTop - logOutputEl.clientHeight < 40;
      const nextPaused = !atBottom;
      if (nextPaused !== logPaused) {
        logPaused = nextPaused;
        syncAutoScrollUi();
      } else if (atBottom && logUnreadCount > 0) {
        logUnreadCount = 0;
        syncAutoScrollUi();
      }
    });
  }

  const logJumpEl = $('#logJump');
  if (logJumpEl) {
    logJumpEl.onclick = () => {
      const o = $('#logOutput');
      if (o) o.scrollTop = o.scrollHeight;
      logPaused = false;
      logUnreadCount = 0;
      syncAutoScrollUi();
    };
  }

  const autoScrollBtn = $('#toggleAutoScroll');
  if (autoScrollBtn) {
    autoScrollBtn.onclick = () => {
      logPaused = !logPaused;
      if (!logPaused) {
        const o = $('#logOutput');
        if (o) o.scrollTop = o.scrollHeight;
        logUnreadCount = 0;
      }
      syncAutoScrollUi();
    };
  }

  const wrapBtn = $('#toggleWrapConsole');
  if (wrapBtn) {
    wrapBtn.onclick = () => {
      logWrap = !logWrap;
      wrapBtn.classList.toggle('active', logWrap);
      wrapBtn.setAttribute('aria-pressed', String(logWrap));
      const o = $('#logOutput');
      if (o) o.classList.toggle('nowrap', !logWrap);
    };
  }

  const copyBtn = $('#copyConsole');
  if (copyBtn) {
    copyBtn.onclick = async () => {
      const o = $('#logOutput');
      if (!o) return;
      const lines = [...o.querySelectorAll('.log-line:not([hidden])')].map(el => el.dataset.text || '').filter(Boolean);
      if (!lines.length) return;
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        toast(t('con.copied'), 'success');
      } catch {}
    };
  }

  const exportBtn = $('#exportConsole');
  if (exportBtn) {
    exportBtn.onclick = async () => {
      const orig = exportBtn.textContent;
      exportBtn.disabled = true;
      try {
        const r = await window.observer.exportConsole();
        if (r.cancelled) return;
        if (!r.ok) return toast(r.error, 'error');
        toast(t('con.exported', { n: r.count }), 'success');
      } catch (e) {
        toast(e?.message || t('con.exportFailed'), 'error');
      } finally {
        exportBtn.disabled = false;
        exportBtn.textContent = orig;
      }
    };
  }

  const clearBtn = $('#clearConsole');
  if (clearBtn) {
    clearBtn.onclick = async () => {
      resetConsoleBufferState();
      const o = $('#logOutput');
      if (o) { o.innerHTML = ''; o.classList.remove('has-content'); }
      const s = $('#logSearch');
      if (s) { s.value = ''; const sc = $('#logSearchClear'); if (sc) sc.hidden = true; }
      logQuery = '';
      try { if (window.observer?.clearConsole) await window.observer.clearConsole(); } catch {}
      syncAutoScrollUi();
      updateLogHint();
    };
  }

  $$('.log-filters .filter-chip').forEach(chip => {
    chip.onclick = () => {
      logFilter = chip.dataset.logFilter;
      $$('.log-filters .filter-chip').forEach(c => {
        const on = c === chip;
        c.classList.toggle('active', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      reapplyLogFilter(false);
    };
  });

  const logSearch = $('#logSearch'), logSearchClear = $('#logSearchClear');
  if (logSearch) {
    const onSearch = debounce(() => {
      logQuery = logSearch.value.trim().toLowerCase();
      if (logSearchClear) logSearchClear.hidden = !logSearch.value;
      reapplyLogFilter(true);
    }, 140);
    logSearch.addEventListener('input', onSearch);
    logSearchClear?.addEventListener('click', () => {
      logSearch.value = '';
      logQuery = '';
      logSearchClear.hidden = true;
      reapplyLogFilter(true);
      logSearch.focus();
    });
  }

  const cmdForm = $('#commandForm');
  const cmdInputEl = $('#commandInput');
  if (cmdForm && cmdInputEl) {
    cmdForm.onsubmit = async e => {
      e.preventDefault();
      closeCmdSuggest();
      const v = cmdInputEl.value;
      if (!v.trim()) return;
      const r = await command(v);
      if (r && r.ok) {
        pushCmdHistory(v);
        cmdInputEl.value = '';
      }
    };

    cmdInputEl.addEventListener('keydown', e => {
      if (e.key === 'Tab') {
        e.preventDefault();
        if (suggestItems.length === 1) {
          applyCmdSuggest(0);
          return;
        }
        if (suggestItems.length > 1) {
          applyCmdSuggest(suggestIdx >= 0 ? suggestIdx : 0);
          return;
        }
        const items = getConsoleCompletions(cmdInputEl.value);
        if (items.length === 1) {
          suggestItems = items;
          applyCmdSuggest(0);
        } else if (items.length > 1) {
          renderCmdSuggest(items);
        }
        return;
      }
      if (suggestItems.length) {
        if (e.key === 'Escape') { e.preventDefault(); closeCmdSuggest(); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); suggestIdx = (suggestIdx + 1) % suggestItems.length; renderCmdSuggest(suggestItems); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); suggestIdx = (suggestIdx - 1 + suggestItems.length) % suggestItems.length; renderCmdSuggest(suggestItems); return; }
        if (e.key === 'Enter' && suggestIdx >= 0) { e.preventDefault(); applyCmdSuggest(suggestIdx); return; }
      }
      if (e.key === 'ArrowUp') {
        if (!cmdHistory.length) return;
        e.preventDefault();
        if (cmdHistoryIdx === -1) cmdDraft = cmdInputEl.value;
        cmdHistoryIdx = Math.min(cmdHistory.length - 1, cmdHistoryIdx + 1);
        cmdInputEl.value = cmdHistory[cmdHistoryIdx] || '';
      } else if (e.key === 'ArrowDown') {
        if (cmdHistoryIdx === -1) return;
        e.preventDefault();
        cmdHistoryIdx = Math.max(-1, cmdHistoryIdx - 1);
        cmdInputEl.value = cmdHistoryIdx === -1 ? cmdDraft : (cmdHistory[cmdHistoryIdx] || '');
      }
    });

    cmdInputEl.addEventListener('input', () => {
      if (suggestItems.length) {
        const next = getConsoleCompletions(cmdInputEl.value);
        if (next.length) renderCmdSuggest(next);
        else closeCmdSuggest();
      }
    });
    cmdInputEl.addEventListener('blur', () => setTimeout(closeCmdSuggest, 120));
  }

  document.addEventListener('keydown', e => {
    const isConsole = document.getElementById('console')?.classList.contains('active');
    if (!isConsole) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      $('#clearConsole')?.click();
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      $('#commandInput')?.focus();
    }
  });

  if (window.observer && typeof window.observer.onLog === 'function') {
    window.observer.onLog(addLog);
  }
  syncAutoScrollUi();
  refreshConsoleChrome();
  updateLogHint();
}

if (typeof document !== 'undefined' && document.getElementById('logOutput')) {
  wireConsoleModule();
}
