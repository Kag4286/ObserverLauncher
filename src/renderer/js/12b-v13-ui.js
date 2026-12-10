// js/12b-v13-ui.js — ObserverLauncher v13.0.0 UI wiring across all 5 pillars:
// 1. Client Modpack Sync (.mrpack) & Compare Instances (Diff)
// 2. World Map 2.0 Chunk Pruner modal + Web Worker raster bridge
// 3. Config Editor 2.0 live syntax validation, Save guard, Visual/Raw forms & History
// 4. Player Inspector 3.1 Visual Slot Editor modal (Live /item replace & Offline .dat)
// 5. Lag Spike Timeline & Spark Profiler Hotspot bar
(function initV13Features() {
  if (typeof document === 'undefined' || !window.observer) return;

  const fmtMB = (b) => b >= 1048576 ? `${(b / 1048576).toFixed(2)} MB` : `${Math.max(0, Math.round(b / 1024))} KB`;
  const openModalEl = (m) => { if (!m) return; m.hidden = false; if (typeof trapFocus === 'function') trapFocus(m); };
  const closeModalEl = (m) => { if (!m || m.hidden) return; m.hidden = true; if (typeof releaseFocus === 'function') releaseFocus(m); };
  const wireBackdropAndEsc = (m, closeFn) => {
    if (!m) return;
    m.addEventListener('click', (e) => { if (e.target === m) closeFn(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !m.hidden) {
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        closeFn();
      }
    });
  };

  // =========================================================================
  // PILLAR 1: 1-Click Client .mrpack Export & Compare Instances
  // =========================================================================
  const csModal = document.getElementById('clientSyncModal');
  const closeCs = () => closeModalEl(csModal);
  document.getElementById('clientSyncClose')?.addEventListener('click', closeCs);
  document.getElementById('csCancel')?.addEventListener('click', closeCs);
  wireBackdropAndEsc(csModal, closeCs);

  document.getElementById('exportClientPackBtn')?.addEventListener('click', async () => {
    if (!csModal) return;
    openModalEl(csModal);
    const box = document.getElementById('csPreviewBox');
    const warn = document.getElementById('csWarnText');
    if (box) box.textContent = 'Scanning server mods…';
    if (warn) warn.textContent = '';

    const r = await window.observer.exportClientModpackPreview();
    if (!r || !r.ok) {
      if (box) box.textContent = (r && r.error) || 'Could not inspect server mods.';
      return;
    }
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    setVal('csPackName', r.packName);
    setVal('csServerName', r.defaultServerName);
    setVal('csServerIp', r.defaultServerIp);

    const rpWrap = document.getElementById('csIncludeRpWrap');
    const rpLbl = document.getElementById('csIncludeRpLabel');
    if (rpWrap) rpWrap.hidden = !r.resourcePack;
    if (rpLbl && r.resourcePack) rpLbl.textContent = `Attach resource pack: ${r.resourcePack.name} (${fmtMB(r.resourcePack.size)})`;

    if (box) {
      const lines = [
        `Modrinth mods (online download): ${r.modrinthMods.length}`,
        `Local/CurseForge client mods (client-overrides/mods/): ${r.localMods.length} (${fmtMB(r.bundledLocalBytes)})`,
        `Excluded server-only mods: ${r.excludedMods.length}`,
      ];
      if (r.excludedMods.length) {
        lines.push(`  Skipped: ${r.excludedMods.slice(0, 8).map(m => m.fileName).join(', ')}${r.excludedMods.length > 8 ? '…' : ''}`);
      }
      box.textContent = lines.join('\n');
    }
    if (warn && r.largePackWarning) {
      warn.textContent = `Notice: bundled local mods total ${fmtMB(r.bundledLocalBytes)}.`;
    }
  });

  document.getElementById('csExportBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('csExportBtn');
    if (btn) btn.disabled = true;
    try {
      const r = await window.observer.exportClientModpack({
        packName: document.getElementById('csPackName')?.value || '',
        serverName: document.getElementById('csServerName')?.value || '',
        serverIp: document.getElementById('csServerIp')?.value || '',
        includeServersDat: Boolean(document.getElementById('csIncludeServersDat')?.checked),
        includeLocalMods: Boolean(document.getElementById('csIncludeLocal')?.checked),
        includeResourcePack: Boolean(document.getElementById('csIncludeRp')?.checked),
      });
      if (r && r.cancelled) return;
      if (!r || !r.ok) return toast((r && r.error) || 'Client pack export failed.', 'error');
      toast(`Exported client .mrpack (${r.modrinthCount} Modrinth + ${r.localBundledCount} local mods, ${fmtMB(r.size)}).`, 'success');
      closeCs();
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // Compare Instances Modal
  const idModal = document.getElementById('instanceDiffModal');
  const closeIdModal = () => closeModalEl(idModal);
  document.getElementById('instDiffClose')?.addEventListener('click', closeIdModal);
  wireBackdropAndEsc(idModal, closeIdModal);
  document.getElementById('compareInstancesBtn')?.addEventListener('click', async () => {
    if (!idModal) return;
    openModalEl(idModal);
    const listRes = await window.observer.instancesList();
    const list = (listRes && Array.isArray(listRes.instances)) ? listRes.instances : [];
    const selA = document.getElementById('idiffSelectA');
    const selB = document.getElementById('idiffSelectB');
    if (!selA || !selB) return;
    const html = list.map(i => `<option value="${esc(i.id)}">${esc(i.name || i.id)}</option>`).join('');
    selA.innerHTML = html;
    selB.innerHTML = html;
    if (list.length > 1) selB.value = list[1].id;
    if (typeof selA._olSync === 'function') selA._olSync();
    if (typeof selB._olSync === 'function') selB._olSync();
  });

  document.getElementById('idiffRunBtn')?.addEventListener('click', async () => {
    const idA = document.getElementById('idiffSelectA')?.value;
    const idB = document.getElementById('idiffSelectB')?.value;
    const out = document.getElementById('idiffResult');
    const sum = document.getElementById('idiffSummary');
    if (!idA || !idB || idA === idB) return toast('Pick two different instances to compare.', 'error');
    if (out) out.textContent = 'Comparing instances…';
    const r = await window.observer.diffInstances({ idA, idB });
    if (!r || !r.ok) {
      if (out) out.textContent = (r && r.error) || 'Diff failed.';
      return;
    }
    if (sum) {
      sum.hidden = false;
      sum.innerHTML = `<span class="stat-pill">Mods diff: ${r.summary.modsDiff}</span><span class="stat-pill">Plugins diff: ${r.summary.pluginsDiff}</span><span class="stat-pill">Datapacks diff: ${r.summary.datapacksDiff}</span><span class="stat-pill">Configs diff: ${r.summary.configsDiff}</span>`;
    }
    const sections = [];
    const fmtSection = (title, diffObj) => {
      if (!diffObj.onlyInA.length && !diffObj.onlyInB.length && !diffObj.changed.length) return;
      const rows = [`<b>${esc(title)}</b>`];
      for (const x of diffObj.onlyInA) rows.push(`<div class="v13-diff-rem">- Only in ${esc(r.labelA)}: ${esc(x.fileName)}</div>`);
      for (const x of diffObj.onlyInB) rows.push(`<div class="v13-diff-add">+ Only in ${esc(r.labelB)}: ${esc(x.fileName)}</div>`);
      for (const c of diffObj.changed) rows.push(`<div class="v13-diff-chg">~ Changed (${esc(c.id)}): ${esc(c.a.fileName)} → ${esc(c.b.fileName)}</div>`);
      sections.push(rows.join(''));
    };
    fmtSection('Mods', r.mods);
    fmtSection('Plugins', r.plugins);
    fmtSection('Datapacks', r.datapacks);
    const modCfgs = r.configs.filter(c => c.status !== 'identical');
    if (modCfgs.length) {
      const cfgHtml = ['<b>Config Differences</b>'];
      for (const c of modCfgs) {
        cfgHtml.push(`<div style="margin-top:6px"><u>${esc(c.rel)}</u> (+${c.added} / -${c.removed})</div>`);
        for (const l of c.lines.slice(0, 30)) {
          const cls = l.type === '+' ? 'v13-diff-add' : (l.type === '-' ? 'v13-diff-rem' : '');
          cfgHtml.push(`<div class="${cls}">${esc(l.type + ' ' + l.text)}</div>`);
        }
      }
      sections.push(cfgHtml.join(''));
    }
    if (out) out.innerHTML = sections.length ? sections.join('<hr class="set-hr">') : '<div class="text-muted">Instances are identical across mods, plugins, datapacks, and key configs.</div>';
  });

  // =========================================================================
  // PILLAR 2: World Map 2.0 — Chunk Pruner Modal & Web Worker Bridge
  // =========================================================================
  const cpModal = document.getElementById('chunkPrunerModal');
  const cpClose = () => closeModalEl(cpModal);
  document.getElementById('cpClose')?.addEventListener('click', cpClose);
  wireBackdropAndEsc(cpModal, cpClose);
  document.getElementById('wmPruneBtn')?.addEventListener('click', () => {
    if (!cpModal) return;
    openModalEl(cpModal);
    const dimSel = document.getElementById('cpDim');
    if (dimSel && window._wmState?.dim) {
      dimSel.value = window._wmState.dim;
      if (typeof dimSel._olSync === 'function') dimSel._olSync();
    }
    const execBtn = document.getElementById('cpExecuteBtn');
    if (execBtn) execBtn.disabled = true;
  });

  document.getElementById('cpScanBtn')?.addEventListener('click', async () => {
    const box = document.getElementById('cpPreviewBox');
    const execBtn = document.getElementById('cpExecuteBtn');
    if (box) box.textContent = 'Scanning .mca region headers & chunk InhabitedTime…';
    if (execBtn) execBtn.disabled = true;
    const dim = document.getElementById('cpDim')?.value || 'overworld';
    const maxInhabitedMinutes = Number(document.getElementById('cpMinutes')?.value || 5);
    const protectSpawnRadius = Number(document.getElementById('cpSpawnRadius')?.value || 8);
    const r = await window.observer.worldmapPruneScan({ dim, maxInhabitedMinutes, protectSpawnRadius });
    if (!r || !r.ok) {
      if (box) box.textContent = (r && r.error) || 'Scan failed.';
      return;
    }
    if (box) {
      box.textContent = [
        `Dimension: ${r.dim}`,
        `Total explored chunks: ${r.totalChunks.toLocaleString()}`,
        `Protected near spawn: ${r.protectedSpawnChunks.toLocaleString()}`,
        `Prunable chunks (< ${r.maxInhabitedMinutes} min inhabited): ${r.prunableChunks.toLocaleString()}`,
        `Regions affected: ${r.regionsAffected} (region/ + entities/ + poi/)`,
        `Estimated space reclaimed: ${fmtMB(r.estimatedBytesSaved)}`,
      ].join('\n');
    }
    if (execBtn) execBtn.disabled = r.prunableChunks <= 0;
  });

  document.getElementById('cpExecuteBtn')?.addEventListener('click', async () => {
    const dim = document.getElementById('cpDim')?.value || 'overworld';
    const maxInhabitedMinutes = Number(document.getElementById('cpMinutes')?.value || 5);
    const protectSpawnRadius = Number(document.getElementById('cpSpawnRadius')?.value || 8);
    const ok = await confirmDialog({
      title: 'Backup & Prune Chunks',
      body: esc(`Create a world backup first, then permanently delete chunks with InhabitedTime < ${maxInhabitedMinutes} min in ${dim}?`),
      ok: 'Backup & Prune',
    });
    if (!ok) return;
    const btn = document.getElementById('cpExecuteBtn');
    if (btn) btn.disabled = true;
    try {
      const r = await window.observer.worldmapPruneExecute({ dim, maxInhabitedMinutes, protectSpawnRadius });
      if (!r || !r.ok) return toast((r && r.error) || 'Prune failed.', 'error');
      toast(`Pruned ${r.deletedChunks} chunk(s), reclaimed ${fmtMB(r.bytesReclaimed)}. Backup saved.`, 'success');
      cpClose();
      if (typeof window._wmReload === 'function') window._wmReload();
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // Optional Off-Main-Thread WorldMap Tile Worker bridge
  try {
    if (typeof Worker !== 'undefined') {
      const wmWorker = new Worker('js/worldmap-worker.js');
      const pending = new Map();
      let reqSeq = 1;
      wmWorker.onmessage = (ev) => {
        const d = ev.data || {};
        const cb = pending.get(d.id);
        if (cb) { pending.delete(d.id); cb(d); }
      };
      wmWorker.onerror = () => {
        for (const cb of pending.values()) { try { cb(null); } catch {} }
        pending.clear();
      };
      window.wmRasterTileAsync = (payload) => new Promise((resolve) => {
        const id = reqSeq++;
        pending.set(id, resolve);
        wmWorker.postMessage({ id, ...payload });
      });
    }
  } catch {}

  // =========================================================================
  // PILLAR 3: Config Editor 2.0 — Live Lint, Visual/Raw Mode & Snapshot History
  // =========================================================================
  let lintTimer = null;
  let edVisualData = null;

  function renderLintResult(res) {
    const banner = document.getElementById('edLintBanner');
    const saveBtn = document.getElementById('edSave');
    const saveAnywayBtn = document.getElementById('edSaveAnyway');
    if (!banner) return;
    if (!res || res.ok) {
      banner.hidden = true;
      banner.classList.remove('ok');
      if (saveAnywayBtn) saveAnywayBtn.hidden = true;
      if (saveBtn && typeof edState !== 'undefined') saveBtn.disabled = edState.readOnly || !edState.dirty;
      return;
    }
    const err = (res.errors && res.errors[0]) || { message: 'Syntax error' };
    const loc = err.line ? `Line ${err.line}${err.col ? `, Col ${err.col}` : ''}: ` : '';
    banner.textContent = `Syntax error — ${loc}${err.message}`;
    banner.hidden = false;
    if (saveBtn) saveBtn.disabled = true;
    if (saveAnywayBtn && typeof edState !== 'undefined') saveAnywayBtn.hidden = edState.readOnly;
  }
  window._v13ShowEditorLint = renderLintResult;

  async function runLiveLint() {
    if (typeof edState === 'undefined' || !edState.rel) return;
    const ta = document.getElementById('edText');
    if (!ta) return;
    const res = await window.observer.editorValidate({ rel: edState.rel, content: ta.value });
    renderLintResult(res);
  }

  document.getElementById('edText')?.addEventListener('input', () => {
    clearTimeout(lintTimer);
    lintTimer = setTimeout(runLiveLint, 250);
  });

  document.getElementById('edSaveAnyway')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Save with syntax errors?',
      body: 'This file currently has syntax errors that may prevent the server or plugin from loading. Save anyway?',
      ok: 'Save anyway',
    });
    if (ok && typeof saveEd === 'function') saveEd(true);
  });

  function setEdMode(mode) {
    const visEl = document.getElementById('edVisualForm');
    const rawEl = document.getElementById('edRawBody');
    const btnVis = document.getElementById('edModeVisual');
    const btnRaw = document.getElementById('edModeRaw');
    if (!visEl || !rawEl) return;
    const isVis = mode === 'visual' && Boolean(edVisualData && edVisualData.ok);
    visEl.hidden = !isVis;
    rawEl.hidden = isVis;
    btnVis?.classList.toggle('active', isVis);
    btnRaw?.classList.toggle('active', !isVis);
  }

  function renderVisualForm(schemaRes) {
    const visEl = document.getElementById('edVisualForm');
    if (!visEl || !schemaRes || !schemaRes.ok) return;
    visEl.innerHTML = schemaRes.fields.map((f) => {
      let ctrl = '';
      if (f.type === 'boolean') {
        ctrl = `<label class="set-check" style="margin:2px 0"><input type="checkbox" data-vis-path="${esc(f.path)}" ${f.value ? 'checked' : ''}> <span>${f.value ? 'Enabled' : 'Disabled'}</span></label>`;
      } else if (f.type === 'select' && Array.isArray(f.options)) {
        ctrl = `<select data-vis-path="${esc(f.path)}">${f.options.map(o => `<option value="${esc(String(o))}" ${String(f.value) === String(o) ? 'selected' : ''}>${esc(String(o))}</option>`).join('')}</select>`;
      } else if (f.type === 'number') {
        ctrl = `<input type="number" step="any" data-vis-path="${esc(f.path)}" value="${esc(f.value !== undefined && f.value !== null ? String(f.value) : '')}">`;
      } else {
        ctrl = `<input type="text" data-vis-path="${esc(f.path)}" value="${esc(f.value !== undefined && f.value !== null ? String(f.value) : '')}">`;
      }
      return `<div class="ed-vis-item"><label>${esc(f.label)} <span class="text-muted" style="font-weight:400;font-size:10px">[${esc(f.group)}]</span></label>${ctrl}<small>${esc(f.hint || f.path)}</small></div>`;
    }).join('');

    visEl.querySelectorAll('[data-vis-path]').forEach((input) => {
      input.addEventListener('change', async () => {
        const dotPath = input.dataset.visPath;
        const val = input.type === 'checkbox' ? input.checked : input.value;
        if (input.type === 'checkbox' && input.nextElementSibling) {
          input.nextElementSibling.textContent = val ? 'Enabled' : 'Disabled';
        }
        const ta = document.getElementById('edText');
        if (!ta || typeof edState === 'undefined' || !edState.rel) return;
        const res = await window.observer.editorVisualApply({ rel: edState.rel, content: ta.value, updates: { [dotPath]: val } });
        if (!res || !res.ok) return toast((res && res.error) || 'Could not update YAML value.', 'error');
        ta.value = res.content;
        if (typeof edMarkDirty === 'function') edMarkDirty();
        if (typeof edRefreshView === 'function') edRefreshView();
        runLiveLint();
      });
    });
  }

  document.getElementById('edModeVisual')?.addEventListener('click', async () => {
    const ta = document.getElementById('edText');
    if (!ta || typeof edState === 'undefined' || !edState.rel) return;
    edVisualData = await window.observer.editorSchemaGet({ rel: edState.rel, content: ta.value });
    if (!edVisualData || !edVisualData.ok) return toast('Fix YAML syntax errors before switching to Visual mode.', 'error');
    renderVisualForm(edVisualData);
    setEdMode('visual');
  });
  document.getElementById('edModeRaw')?.addEventListener('click', () => setEdMode('raw'));

  async function refreshEditorHistory() {
    const panel = document.getElementById('edHistoryPanel');
    if (!panel || typeof edState === 'undefined' || !edState.rel) return;
    const r = await window.observer.editorHistoryList({ rel: edState.rel });
    const list = (r && r.ok && Array.isArray(r.snapshots)) ? r.snapshots : [];
    if (!list.length) {
      panel.innerHTML = '<div class="text-muted" style="font-size:12px">No previous edit snapshots for this file yet.</div>';
      return;
    }
    panel.innerHTML = list.map((s) => `<div class="ed-hist-row"><span>${esc(new Date(s.t).toLocaleString())} · ${fmtMB(s.size)}</span><div style="display:flex;gap:6px"><button type="button" class="btn secondary xs" data-ed-hist-diff="${s.t}">Diff</button><button type="button" class="btn primary xs" data-ed-hist-restore="${s.t}">Restore</button></div></div>`).join('') + '<div id="edHistDiffOut" class="v13-diff-result" hidden style="margin-top:6px;max-height:140px"></div>';

    panel.querySelectorAll('[data-ed-hist-diff]').forEach((btn) => {
      btn.onclick = async () => {
        const ta = document.getElementById('edText');
        const dr = await window.observer.editorHistoryDiff({ rel: edState.rel, t: Number(btn.dataset.edHistDiff), currentContent: ta?.value || '' });
        const out = document.getElementById('edHistDiffOut');
        if (!dr || !dr.ok || !out) return;
        const lines = dr.diff.lines.filter(l => l.type !== ' ').slice(0, 40);
        out.innerHTML = lines.length
          ? lines.map(l => `<div class="${l.type === '+' ? 'v13-diff-add' : 'v13-diff-rem'}">${esc(l.type + ' ' + l.text)}</div>`).join('')
          : '<div class="text-muted">Matches current editor text identically.</div>';
        out.hidden = false;
      };
    });

    panel.querySelectorAll('[data-ed-hist-restore]').forEach((btn) => {
      btn.onclick = async () => {
        const ok = await confirmDialog({ title: 'Restore config snapshot', body: 'Restore this saved version? The current file will be snapshotted first.', ok: 'Restore' });
        if (!ok) return;
        const rr = await window.observer.editorHistoryRestore({ rel: edState.rel, t: Number(btn.dataset.edHistRestore) });
        if (!rr || !rr.ok) return toast((rr && rr.error) || 'Restore failed.', 'error');
        const ta = document.getElementById('edText');
        if (ta) ta.value = rr.content;
        edState.mtime = rr.mtime;
        edState.content = rr.content;
        edState.dirty = false;
        if (typeof edUpdateStats === 'function') edUpdateStats();
        if (typeof edRefreshView === 'function') edRefreshView();
        runLiveLint();
        refreshEditorHistory();
        toast('Config snapshot restored.', 'success');
      };
    });
  }

  document.getElementById('edHistoryBtn')?.addEventListener('click', () => {
    const panel = document.getElementById('edHistoryPanel');
    if (!panel) return;
    panel.hidden = !panel.hidden;
    if (!panel.hidden) refreshEditorHistory();
  });

  window._v13OnEditorOpen = async (r) => {
    const histPanel = document.getElementById('edHistoryPanel');
    const modeSwitch = document.getElementById('edModeSwitch');
    if (histPanel) histPanel.hidden = true;
    setEdMode('raw');
    runLiveLint();
    edVisualData = await window.observer.editorSchemaGet({ rel: r.rel, content: r.content });
    if (modeSwitch) modeSwitch.hidden = !(edVisualData && edVisualData.supported);
  };
  window._v13OnEditorSave = () => {
    const panel = document.getElementById('edHistoryPanel');
    if (panel && !panel.hidden) refreshEditorHistory();
  };

  // =========================================================================
  // PILLAR 4: Player Inspector 3.1 — Visual Slot Editor Modal
  // =========================================================================
  const pseModal = document.getElementById('playerSlotEditModal');
  let pseCtx = null;

  function addEnchRow(id = '', level = 1) {
    const list = document.getElementById('pseEnchList');
    if (!list) return;
    const row = document.createElement('div');
    row.className = 'v13-ench-row';
    row.innerHTML = `<input type="text" placeholder="minecraft:sharpness" value="${esc(id)}"><input type="number" min="1" max="255" value="${Number(level) || 1}"><button type="button" class="btn danger xs">✕</button>`;
    row.querySelector('button').onclick = () => row.remove();
    list.appendChild(row);
  }

  function openSlotEditor(slotNum, slotLabel, itemObj) {
    if (!pseModal || typeof selectedPlayer === 'undefined' || !selectedPlayer?.uuid) return;
    pseCtx = { slot: Number(slotNum), uuid: selectedPlayer.uuid, name: selectedPlayer.name };
    document.getElementById('pseTitle').textContent = `Edit ${slotLabel}`;
    document.getElementById('pseSub').textContent = `${selectedPlayer.name || selectedPlayer.uuid} · Slot ${slotNum} (${state?.running ? 'Live /item replace' : 'Offline .dat + backup'})`;
    document.getElementById('pseItemId').value = itemObj?.id || '';
    document.getElementById('pseCount').value = itemObj?.count || 1;
    document.getElementById('pseDamage').value = itemObj?.durability ? Math.max(0, (itemObj.durability.max || 0) - (itemObj.durability.remaining || 0)) : (itemObj?.damage || 0);
    document.getElementById('pseCustomName').value = itemObj?.customName || '';

    const enchList = document.getElementById('pseEnchList');
    if (enchList) {
      enchList.innerHTML = '';
      for (const e of (itemObj?.enchantments || [])) addEnchRow(e.id, e.level ?? e.lvl ?? 1);
    }
    const pSel = document.getElementById('pseTrimPattern');
    const mSel = document.getElementById('pseTrimMaterial');
    if (pSel) { pSel.value = String(itemObj?.trim?.pattern || '').replace(/^minecraft:/, ''); pSel._olSync?.(); }
    if (mSel) { mSel.value = String(itemObj?.trim?.material || '').replace(/^minecraft:/, ''); mSel._olSync?.(); }
    openModalEl(pseModal);
  }

  const closePse = () => closeModalEl(pseModal);
  document.getElementById('pseClose')?.addEventListener('click', closePse);
  document.getElementById('pseCancel')?.addEventListener('click', closePse);
  wireBackdropAndEsc(pseModal, closePse);
  document.getElementById('pseAddEnchBtn')?.addEventListener('click', () => addEnchRow());
  document.querySelectorAll('[data-pse-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById('pseItemId');
      if (inp) inp.value = btn.dataset.psePick;
    });
  });

  // Click any 9x4 / Hotbar slot (empty or filled) to edit, OR double-click / click Armor/Offhand rail
  document.getElementById('pdPanelInventory')?.addEventListener('dblclick', (e) => {
    const cell = e.target.closest('.inv-cell[data-slot]');
    if (!cell || cell.dataset.source === 'ender' || cell.classList.contains('empty')) return;
    const slotNum = Number(cell.dataset.slot);
    const cur = (typeof lastInspectData !== 'undefined' && lastInspectData?.inventory)
      ? lastInspectData.inventory.find(x => Number(x.slot) === slotNum)
      : null;
    openSlotEditor(slotNum, `Inventory Slot ${slotNum}`, cur);
  });

  document.getElementById('pdPanelInventory')?.addEventListener('click', (e) => {
    const cell = e.target.closest('.inv-cell.empty[data-slot]');
    if (!cell || cell.dataset.source === 'ender') return;
    openSlotEditor(Number(cell.dataset.slot), `Inventory Slot ${cell.dataset.slot}`, null);
  });

  const RAIL_SLOT_MAP = {
    slotHelmet: [103, 'Helmet'],
    slotChestplate: [102, 'Chestplate'],
    slotLeggings: [101, 'Leggings'],
    slotBoots: [100, 'Boots'],
    slotOffhand: [-106, 'Offhand'],
  };
  for (const [elId, [slotNum, label]] of Object.entries(RAIL_SLOT_MAP)) {
    document.getElementById(elId)?.addEventListener('dblclick', () => {
      const d = typeof lastInspectData !== 'undefined' ? lastInspectData : null;
      const cur = slotNum === -106
        ? d?.offhand
        : (d?.armor || []).find(a => Number(a.slot) === slotNum || a.slot === label);
      openSlotEditor(slotNum, label, cur || null);
    });
  }

  async function submitSlotEdit(clearSlot) {
    if (!pseCtx) return;
    let item = null;
    if (!clearSlot) {
      const id = document.getElementById('pseItemId')?.value.trim();
      if (!id) return toast('Enter an item ID (e.g. minecraft:diamond_sword) or click Clear slot.', 'error');
      const enchantments = [];
      document.querySelectorAll('#pseEnchList .v13-ench-row').forEach((row) => {
        const eid = row.querySelector('input[type="text"]')?.value.trim();
        const lvl = Number(row.querySelector('input[type="number"]')?.value || 1);
        if (eid) enchantments.push({ id: eid, level: lvl });
      });
      const pat = document.getElementById('pseTrimPattern')?.value || '';
      const mat = document.getElementById('pseTrimMaterial')?.value || '';
      item = {
        id,
        count: Number(document.getElementById('pseCount')?.value || 1),
        damage: Number(document.getElementById('pseDamage')?.value || 0),
        customName: document.getElementById('pseCustomName')?.value.trim() || undefined,
        enchantments,
        trim: pat && mat ? { pattern: pat, material: mat } : null,
      };
    }
    const r = await window.observer.playerEditSlot({ uuid: pseCtx.uuid, name: pseCtx.name, slot: pseCtx.slot, item });
    if (!r || !r.ok) return toast((r && r.error) || 'Could not update slot.', 'error');
    toast(clearSlot ? `Cleared slot (${r.mode}).` : `Updated slot (${r.mode}).`, 'success');
    closePse();
    if (typeof openPlayerInspector === 'function') openPlayerInspector(pseCtx.uuid, pseCtx.name, { preserveTab: true });
  }
  document.getElementById('pseSaveBtn')?.addEventListener('click', () => submitSlotEdit(false));
  document.getElementById('pseClearBtn')?.addEventListener('click', () => submitSlotEdit(true));

  // =========================================================================
  // PILLAR 5: Lag Spike Timeline & Spark Profiler Hotspot Bar
  // =========================================================================
  window._v13LagSpikes = [];
  let sparkLinks = [];

  function renderSparkLinks() {
    const box = document.getElementById('perfSparkLinks');
    if (!box) return;
    if (!sparkLinks.length) {
      box.innerHTML = '<div class="text-muted" style="font-size:11.5px">Completed Spark profiler links (spark.lucko.me) will appear here automatically.</div>';
      return;
    }
    box.innerHTML = sparkLinks.map(s => `<button type="button" class="perf-spark-link-btn" data-spark-url="${esc(s.url)}">⚡ ${esc(s.url)} <span class="text-muted">(${esc(new Date(s.ts).toLocaleTimeString())})</span></button>`).join('');
    box.querySelectorAll('[data-spark-url]').forEach((btn) => {
      btn.onclick = () => window.observer.marketOpenExternal(btn.dataset.sparkUrl);
    });
  }

  function renderLagSpikes() {
    const listEl = document.getElementById('perfSpikesList');
    const cntEl = document.getElementById('perfSpikesCount');
    const detEl = document.getElementById('perfSpikeDetail');
    const spikes = window._v13LagSpikes || [];
    if (cntEl) cntEl.textContent = String(spikes.length);
    if (!listEl) return;
    if (!spikes.length) {
      listEl.innerHTML = '<div class="text-muted" style="font-size:12px">No lag spikes recorded (auto-captures when TPS &lt; 16 or MSPT &gt; 65ms).</div>';
      if (detEl) detEl.hidden = true;
      return;
    }
    listEl.innerHTML = spikes.slice(0, 20).map((sp) => {
      const dt = new Date(sp.ts).toLocaleTimeString();
      return `<div class="perf-spike-row" data-spike-id="${esc(sp.id)}"><span><b>${esc(sp.reason || 'Lag Spike')}</b> · ${sp.playerCount || 0} players</span><span class="text-muted">${esc(dt)}</span></div>`;
    }).join('');

    listEl.querySelectorAll('.perf-spike-row').forEach((row) => {
      row.onclick = () => {
        listEl.querySelectorAll('.perf-spike-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');
        const sp = spikes.find(x => x.id === row.dataset.spikeId);
        if (!sp || !detEl) return;
        const pList = (sp.players || []).map(p => p.name || p).join(', ') || 'None';
        const header = `[${new Date(sp.ts).toLocaleString()}] ${sp.reason}\nTPS: ${sp.tps ?? '—'} | MSPT: ${sp.mspt ?? '—'}ms | CPU: ${sp.cpu ?? '—'}% | RAM: ${sp.ram ?? '—'} MB\nOnline players (${sp.playerCount || 0}): ${pList}\n--- Recent Console Logs ---\n`;
        detEl.textContent = header + ((sp.logs || []).join('\n') || '(no recent logs captured)');
        detEl.hidden = false;
      };
    });
  }

  async function refreshLagSpikes() {
    if (typeof window.observer.perfLagSpikesList !== 'function') return;
    const r = await window.observer.perfLagSpikesList();
    if (!r || !r.ok) return;
    window._v13LagSpikes = r.spikes || [];
    sparkLinks = r.sparkReports || [];
    renderLagSpikes();
    renderSparkLinks();
  }

  document.querySelectorAll('[data-spark-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.sparkAction;
      const r = await window.observer.perfSparkRun({ action });
      if (!r || !r.ok) return toast((r && r.error) || 'Could not run Spark command.', 'error');
      toast(`Sent: /${r.command}`, 'success');
    });
  });

  document.getElementById('perfSpikesClearBtn')?.addEventListener('click', async () => {
    await window.observer.perfLagSpikesClear();
    window._v13LagSpikes = [];
    renderLagSpikes();
  });

  window.observer.onLagSpike?.((incident) => {
    window._v13LagSpikes = [incident, ...(window._v13LagSpikes || [])].slice(0, 50);
    renderLagSpikes();
  });
  window.observer.onSparkReport?.((entry) => {
    sparkLinks = [entry, ...sparkLinks.filter(x => x.url !== entry.url)].slice(0, 10);
    renderSparkLinks();
    toast('Spark profiler report ready!', 'success');
  });

  document.querySelector('.nav-item[data-tab="performance"]')?.addEventListener('click', refreshLagSpikes);
  refreshLagSpikes();
})();
