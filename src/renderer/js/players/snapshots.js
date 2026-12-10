// js/players/snapshots.js — Player Inspector 3.0 Stage Controls, Bidirectional Hover, & Inventory Snapshots UI (v12.0.0)
(function initPlayerInspector30() {
  if (typeof document === 'undefined') return;

  function activeStage() {
    const cv = document.getElementById('pd3dCanvas');
    return cv && cv._playerRenderer ? cv._playerRenderer : null;
  }

  // 1. 3D Pose animation & Outer Layer controls
  document.getElementById('pd3dPoseSelect')?.addEventListener('change', (e) => {
    const stage = activeStage();
    if (stage && typeof stage.setAnimation === 'function') {
      stage.setAnimation(e.target.value);
    }
  });

  document.getElementById('pd3dOuterToggle')?.addEventListener('click', (e) => {
    const stage = activeStage();
    if (stage && typeof stage.setOuterLayer === 'function') {
      const on = stage.setOuterLayer();
      e.currentTarget.classList.toggle('active', on);
    }
  });

  // 2. Bidirectional Hover: equipment rail slots highlight matching 3D armor/held meshes
  document.querySelectorAll('#pdRailArmor .pd-slot-wrap, #pdRailHands .pd-slot-wrap').forEach((wrap) => {
    const slotKey = wrap.dataset.slotKey;
    if (!slotKey) return;
    wrap.addEventListener('mouseenter', () => {
      const stage = activeStage();
      if (stage && typeof stage.highlightSlot === 'function') stage.highlightSlot(slotKey);
    });
    wrap.addEventListener('mouseleave', () => {
      const stage = activeStage();
      if (stage && typeof stage.highlightSlot === 'function') stage.highlightSlot(null);
    });
  });

  function renderDiffHtml(diff, labelA, labelB) {
    const parts = [];
    if (labelA && labelB) parts.push(`<div class="text-muted" style="margin-bottom:4px">Comparing <b>${esc(labelA)}</b> → <b>${esc(labelB)}</b></div>`);
    if (diff.removed.length) parts.push(`<div style="color:var(--danger)"><b>Lost (${diff.removed.length}):</b> ${diff.removed.slice(0, 12).map(x => `${esc(x.id.replace(/^minecraft:/, ''))} ×${x.count}`).join(', ')}</div>`);
    if (diff.added.length) parts.push(`<div style="color:var(--success)"><b>Added (${diff.added.length}):</b> ${diff.added.slice(0, 12).map(x => `${esc(x.id.replace(/^minecraft:/, ''))} ×${x.count}`).join(', ')}</div>`);
    if (diff.changed.length) parts.push(`<div style="color:var(--warn)"><b>Count changed (${diff.changed.length}):</b> ${diff.changed.slice(0, 10).map(x => `${esc(x.id.replace(/^minecraft:/, ''))} ${x.beforeCount}→${x.afterCount}`).join(', ')}</div>`);
    if (!parts.length || (labelA && parts.length === 1)) parts.push('<div class="text-muted">Inventories match identically.</div>');
    return parts.join('');
  }

  // 3. Inventory Snapshots & 2-Point Timeline Diff / Restore
  async function refreshPlayerSnapshots(uuid, name) {
    const listEl = document.getElementById('pdSnapshotsList');
    const diffBox = document.getElementById('pdSnapDiffBox');
    const timelineBar = document.getElementById('pdSnapTimelineBar');
    const baseSel = document.getElementById('pdSnapBaseSelect');
    const targetSel = document.getElementById('pdSnapTargetSelect');
    const cmpBtn = document.getElementById('pdSnapCompareBtn');
    if (!listEl || !window.observer || typeof window.observer.playerSnapshotsList !== 'function') return;
    if (diffBox) { diffBox.hidden = true; diffBox.innerHTML = ''; }
    if (!uuid) { listEl.innerHTML = ''; if (timelineBar) timelineBar.hidden = true; return; }
    try {
      const res = await window.observer.playerSnapshotsList({ uuid });
      if (!res || !res.ok || !Array.isArray(res.snapshots) || !res.snapshots.length) {
        if (timelineBar) timelineBar.hidden = true;
        listEl.innerHTML = '<div class="text-muted" style="font-size:12px;padding:6px 0">No inventory snapshots saved yet. Click Capture Snapshot before boss fights or events.</div>';
        return;
      }

      if (timelineBar && baseSel && targetSel && cmpBtn) {
        const optsHtml = res.snapshots.map((s) => {
          const dt = s.createdAt ? new Date(s.createdAt).toLocaleTimeString() : s.id;
          return `<option value="${esc(s.id)}">${esc(s.label || 'Snapshot')} (${esc(dt)})</option>`;
        }).join('');
        baseSel.innerHTML = optsHtml;
        targetSel.innerHTML = `<option value="">Current inventory</option>${optsHtml}`;
        if (res.snapshots.length > 1) baseSel.value = res.snapshots[1].id;
        timelineBar.hidden = false;
        if (typeof baseSel._olSync === 'function') baseSel._olSync();
        if (typeof targetSel._olSync === 'function') targetSel._olSync();
        cmpBtn.onclick = async () => {
          const snapId = baseSel.value;
          const targetSnapId = targetSel.value || undefined;
          const r = await window.observer.playerSnapshotsDiff({ uuid, name, snapId, targetSnapId });
          if (!r || !r.ok) return toast((r && r.error) || 'Could not compare snapshots.', 'error');
          if (!diffBox) return;
          const lblA = r.snapshot?.label || snapId;
          const lblB = r.targetSnapshot ? (r.targetSnapshot.label || targetSnapId) : 'Current';
          diffBox.innerHTML = renderDiffHtml(r.diff, lblA, lblB);
          diffBox.hidden = false;
        };
      }

      listEl.innerHTML = res.snapshots.map((s) => {
        const dt = s.createdAt ? new Date(s.createdAt).toLocaleString() : s.id;
        return `<div class="pd-backup-row" data-snap-id="${esc(s.id)}">
          <div class="pd-backup-info"><b>${esc(s.label || 'Snapshot')}</b><small>${esc(dt)} · ${Number(s.itemCount || 0)} items</small></div>
          <div class="pd-backup-actions" style="display:flex;gap:6px">
            <button type="button" class="btn secondary xs" data-snap-diff="${esc(s.id)}">Diff</button>
            <button type="button" class="btn primary xs" data-snap-restore="${esc(s.id)}">Restore</button>
            <button type="button" class="btn danger xs" data-snap-del="${esc(s.id)}">✕</button>
          </div>
        </div>`;
      }).join('');

      listEl.querySelectorAll('[data-snap-diff]').forEach((btn) => {
        btn.onclick = async () => {
          const snapId = btn.dataset.snapDiff;
          const r = await window.observer.playerSnapshotsDiff({ uuid, name, snapId });
          if (!r || !r.ok) return toast((r && r.error) || 'Could not diff snapshot.', 'error');
          if (!diffBox) return;
          diffBox.innerHTML = renderDiffHtml(r.diff, r.snapshot?.label || snapId, 'Current');
          diffBox.hidden = false;
        };
      });

      listEl.querySelectorAll('[data-snap-restore]').forEach((btn) => {
        btn.onclick = async () => {
          const snapId = btn.dataset.snapRestore;
          const ok = await confirmDialog({
            title: 'Restore Inventory Snapshot',
            body: `Restore snapshot for ${name || uuid}? A pre-restore backup snapshot is saved automatically.`,
            ok: 'Restore',
          });
          if (!ok) return;
          const r = await window.observer.playerSnapshotsRestore({ uuid, name, snapId });
          if (!r || !r.ok) return toast((r && r.error) || 'Restore failed.', 'error');
          toast(`Restored ${r.restored || 0} slot(s) (${r.mode}).`, 'success');
          if (typeof openPlayerInspector === 'function') openPlayerInspector(uuid, name, { preserveTab: true });
        };
      });

      listEl.querySelectorAll('[data-snap-del]').forEach((btn) => {
        btn.onclick = async () => {
          const snapId = btn.dataset.snapDel;
          await window.observer.playerSnapshotsDelete({ uuid, snapId });
          refreshPlayerSnapshots(uuid, name);
        };
      });
    } catch {}
  }

  document.getElementById('pdSnapCaptureBtn')?.addEventListener('click', async () => {
    if (typeof selectedPlayer === 'undefined' || !selectedPlayer || !selectedPlayer.uuid) {
      return toast('Select a player first.', 'error');
    }
    const r = await window.observer.playerSnapshotsCapture({
      uuid: selectedPlayer.uuid,
      name: selectedPlayer.name,
      label: 'Manual snapshot',
    });
    if (!r || !r.ok) return toast((r && r.error) || 'Could not capture snapshot.', 'error');
    toast('Inventory snapshot saved.', 'success');
    refreshPlayerSnapshots(selectedPlayer.uuid, selectedPlayer.name);
  });

  window.refreshPlayerSnapshots = refreshPlayerSnapshots;
})();
