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

  // 3. Inventory Snapshots & 1-Click Diff / Restore
  async function refreshPlayerSnapshots(uuid, name) {
    const listEl = document.getElementById('pdSnapshotsList');
    const diffBox = document.getElementById('pdSnapDiffBox');
    if (!listEl || !window.observer || typeof window.observer.playerSnapshotsList !== 'function') return;
    if (diffBox) { diffBox.hidden = true; diffBox.innerHTML = ''; }
    if (!uuid) { listEl.innerHTML = ''; return; }
    try {
      const res = await window.observer.playerSnapshotsList({ uuid });
      if (!res || !res.ok || !Array.isArray(res.snapshots) || !res.snapshots.length) {
        listEl.innerHTML = '<div class="text-muted" style="font-size:12px;padding:6px 0">No inventory snapshots saved yet. Click Capture Snapshot before boss fights or events.</div>';
        return;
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
          const d = r.diff;
          const parts = [];
          if (d.removed.length) parts.push(`<div style="color:var(--danger)"><b>Lost (${d.removed.length}):</b> ${d.removed.slice(0, 8).map(x => `${esc(x.id.replace(/^minecraft:/, ''))} ×${x.count}`).join(', ')}</div>`);
          if (d.added.length) parts.push(`<div style="color:var(--success)"><b>Added (${d.added.length}):</b> ${d.added.slice(0, 8).map(x => `${esc(x.id.replace(/^minecraft:/, ''))} ×${x.count}`).join(', ')}</div>`);
          if (d.changed.length) parts.push(`<div style="color:var(--warn)"><b>Count changed (${d.changed.length}):</b> ${d.changed.slice(0, 6).map(x => `${esc(x.id.replace(/^minecraft:/, ''))} ${x.beforeCount}→${x.afterCount}`).join(', ')}</div>`);
          if (!parts.length) parts.push('<div class="text-muted">Inventory matches this snapshot identically.</div>');
          diffBox.innerHTML = parts.join('');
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
