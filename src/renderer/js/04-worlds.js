// js/04-worlds.js — split from app.js (lines 704-725); classic script, load in numeric order.
// Worlds tab: world list + backup list rendering.
function renderWorlds(worlds){
  const n=$('#worldsList');if(!n)return;
  if(!worlds.length){
    n.innerHTML=`<div class="wld-none"><img src="./assets/icons/ui/grid.svg" alt=""><div><b>${t('wld.noneT')}</b><span>${t('wld.noneS')}</span></div><button class="btn secondary sm" data-open-world=".">${t('wld.openFolder')} ↗</button></div>`;
  } else {
    const kindOf=x=>/_the_end$/i.test(x)?{tag:t('wld.tagEnd'),cls:'end'}:/_nether$/i.test(x)?{tag:t('wld.tagNether'),cls:'nether'}:{tag:t('wld.tagOverworld'),cls:'over'};
    const dims=Array.isArray(state.files?.worldDimensions)?state.files.worldDimensions:[];
    const layoutTag=l=>l==='modern-26'?'MC 26.x':l==='split'?'Split':l==='classic-dim'?'DIM':l==='custom'?'Modded':'Classic';
    const dimsBar=dims.length?`<div class="wld-dims">${dims.map(d=>`<span class="wld-dim-pill dim-${esc(d.dimension)}" title="${esc(d.relPath)}"><b>${esc(d.label)}</b><small>${esc(layoutTag(d.layout))}${d.chunkFormat&&d.chunkFormat!=='anvil'?' · '+esc(d.chunkFormat.toUpperCase()):''}${d.sizeBytes?' · '+esc(fmtBytes(d.sizeBytes)):''}</small><button type="button" class="wld-dim-bk" data-backup-dim="${esc(d.id)}" title="Backup only ${esc(d.label)}">Backup</button></span>`).join('')}</div>`:'';
    const firstOverIdx=worlds.findIndex(w=>!/_(the_end|nether)$/i.test(w));
    const dimsTargetIdx=firstOverIdx>=0?firstOverIdx:0;
    n.innerHTML=worlds.map((x,idx)=>{
      const k=kindOf(x);
      const isSub=/_the_end$/i.test(x)||/_nether$/i.test(x);
      const extraBtns=isSub?'':`<button class="btn sm secondary" data-rename-world="${esc(x)}">${t('wld.renameBtn')}</button><button class="btn sm secondary" data-clone-world="${esc(x)}">${t('wld.cloneBtn')}</button><button class="btn sm secondary" data-seed-world="${esc(x)}">${t('wld.seedTitle')}</button><button class="btn sm danger-ghost" data-reset-dim="${esc(x)}">${t('wld.resetDimBtn')}</button>`;
      return `<div class="entity-card wld-card" title="${esc(x)}"><span class="entity-avatar accent">◫</span><div class="entity-body"><div class="entity-title">${esc(x)}</div><div class="entity-meta"><span class="badge wld-tag-${k.cls}">${esc(k.tag)}</span></div>${idx===dimsTargetIdx?dimsBar:''}</div><div class="entity-actions">${extraBtns}<button class="btn sm secondary" data-open-world="${esc(x)}">${t('wld.open')}</button></div></div>`;
    }).join('');
    $$('[data-backup-dim]').forEach(b=>b.onclick=async()=>{
      const dimId=b.dataset.backupDim;
      if(!dimId)return;
      b.disabled=true;
      try{
        const r=await window.observer.createBackup({scope:'world',dimensions:[dimId]});
        if(!r||!r.ok)return toast((r&&r.error)||'Backup failed','error');
        if(r.files)state.files=r.files;
        refreshUI();
        toast(`Dimension backup saved: ${r.name}`,'success');
      }finally{b.disabled=false;}
    });
  }
  $$('[data-open-world]').forEach(b=>b.onclick=()=>window.observer.openFiles(b.dataset.openWorld));
  $$('[data-rename-world]').forEach(b=>b.onclick=async()=>{
    if(state.running)return toast(t('wld.cantRunning'));
    const curr=b.dataset.renameWorld;
    const next=await promptDialog({title:t('wld.renameTitle'),value:curr,ok:t('wld.renameBtn')});
    if(!next||next===curr)return;
    const r=await window.observer.worldRename(curr,next);
    if(!r.ok)return toast(r.error||'Failed');
    toast(t('wld.renamedSuccess'));
    state.files=r.files;refreshUI();
  });
  $$('[data-clone-world]').forEach(b=>b.onclick=async()=>{
    if(state.running)return toast(t('wld.cantRunning'));
    const curr=b.dataset.cloneWorld;
    const choice=await openWorldCloneModal(curr);
    if(!choice||!choice.next)return;
    if(!choice.targetPath&&choice.next===curr)return;
    const r=await window.observer.worldClone(curr,choice.targetPath,choice.next);
    if(!r.ok)return toast(r.error||'Failed','error');
    if(choice.targetPath){
      toast(t('wld.clonedCross',{s:choice.targetLabel||choice.targetPath}),'success');
    }else{
      toast(t('wld.clonedSuccess'),'success');
      if(r.files)state.files=r.files;
      refreshUI();
    }
  });
  $$('[data-seed-world]').forEach(b=>b.onclick=async()=>{
    if(state.running)return toast(t('wld.cantRunning'));
    const w=b.dataset.seedWorld;
    const nextSeed=await promptDialog({title:t('wld.seedTitle'),placeholder:t('wld.seedPlaceholder'),ok:t('wld.seedSave')});
    if(nextSeed===null||nextSeed===undefined||!nextSeed.trim())return;
    const r=await window.observer.worldSetSeed(w,nextSeed.trim());
    if(!r.ok)return toast(r.error||'Failed');
    toast(t('wld.seedSuccess',{s:r.seed}));
  });
  $$('[data-reset-dim]').forEach(b=>b.onclick=async()=>{
    if(state.running)return toast(t('wld.cantRunning'));
    const w=b.dataset.resetDim;
    const choice=await promptDialog({title:t('wld.resetDimTitle'),placeholder:'nether or end',ok:t('wld.resetDimBtn')});
    if(!choice)return;
    const dim=choice.toLowerCase().trim();
    if(dim!=='nether'&&dim!=='end')return toast(t('wld.invalidDim'));
    if(!await confirmDialog({title:t('wld.resetDimTitle'),body:t('wld.resetDimConfirm',{d:esc(dim)}),ok:t('wld.resetDimBtn'),danger:true}))return;
    const r=await window.observer.worldDeleteDimension(w,dim);
    if(!r.ok)return toast(r.error||'Failed');
    toast(t('wld.resetDimSuccess'));
    refreshUI();
  });
  const wc=$('#worldsCountPill'); if(wc) wc.textContent=String(worlds.length);
}
function fmtBytes(n){if(!n)return '0 MB';const mb=n/1024/1024;return mb>=1024?`${(mb/1024).toFixed(2)} GB`:`${mb.toFixed(1)} MB`}
function fmtBackupDate(mtime){if(!mtime)return t('wld.unknownDate');const d=new Date(mtime);return d.toLocaleDateString(undefined,{day:'numeric',month:'short'})+', '+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})}
function fmtBackupAge(mtime){
  if(!mtime)return '';
  const diff=Math.max(0,Date.now()-Number(mtime));
  const mins=Math.floor(diff/60000);
  if(mins<1)return t('wld.ageJustNow');
  if(mins<60)return t('wld.ageMins',{n:mins});
  const hrs=Math.floor(mins/60);
  if(hrs<48)return t('wld.ageHours',{n:hrs});
  return t('wld.ageDays',{n:Math.floor(hrs/24)});
}
function renderBackups(items){
  const n=$('#backupsList');if(!n)return;
  const be=$('#backupEmpty');if(be)be.hidden=items.length>0;
  const totalEl=$('#backupsTotal');
  if(totalEl){ if(items.length){ totalEl.hidden=false; totalEl.textContent=t('wld.backupsTotal',{n:items.length,s:fmtBytes(items.reduce((s,x)=>s+(x.size||0),0))}); } else { totalEl.hidden=true; totalEl.textContent=''; } }
  // Timeline rows, newest first (server-files sorts desc). First entry gets the LATEST treatment.
  n.innerHTML=items.length?items.map((x,i)=>{
    const isFull=/^full-snapshot-/i.test(String(x.name||''));
    const isAuto=/^world-backup-auto-/i.test(String(x.name||''));
    const age=fmtBackupAge(x.mtime);
    const typeTag=isFull
      ? `<span class="badge bk-type full">Full Snapshot</span>`
      : `<span class="badge bk-type ${isAuto?'auto':'manual'}">${esc(isAuto?t('wld.typeAuto'):t('wld.typeManual'))}</span>`;
    return `<div class="bk-row${i===0?' latest':''}"><span class="bk-dot"></span><div class="bk-main"><b>${esc(fmtBackupDate(x.mtime))}${age?` <small class="bk-age">· ${esc(age)}</small>`:''}</b><small title="${esc(x.name)}">${esc(x.name)}</small></div>${typeTag}${i===0?`<em class="bk-flag">${t('wld.latest')}</em>`:''}<span class="bk-size">${esc(fmtBytes(x.size))}</span><div class="bk-actions"><button class="btn sm secondary" data-reveal-backup="${esc(x.name)}" title="${esc(t('wld.openFolder'))}" aria-label="${esc(t('wld.openFolder'))}">↗</button><button class="btn sm secondary" data-restore="${esc(x.name)}">${t('wld.restore')}</button><button class="btn sm danger-ghost" data-delete="${esc(x.name)}">${t('wld.delete')}</button></div></div>`;
  }).join(''):'';
  $$('[data-reveal-backup]').forEach(b=>b.onclick=()=>window.observer.revealFile?window.observer.revealFile(`observerlauncher-backups/${b.dataset.revealBackup}`):window.observer.openFiles('observerlauncher-backups'));
  $$('[data-restore]').forEach(b=>b.onclick=async()=>{if(!await confirmDialog({title:t('wld.restore'),body:t('toast.confirmRestore',{n:esc(b.dataset.restore)}),ok:t('wld.restore')}))return;const r=await window.observer.restoreBackup(b.dataset.restore);if(!r.ok)return toast(r.error,'error');state.files=r.files;refreshUI();toast(t('toast.backupRestored'),'success')});
  $$('[data-delete]').forEach(b=>b.onclick=async()=>{if(!await confirmDialog({title:t('wld.delete'),body:t('wld.confirmDelete'),ok:t('wld.delete'),danger:true}))return;const r=await window.observer.deleteBackup(b.dataset.delete);if(!r.ok)return toast(r.error,'error');state.files=r.files;refreshUI();toast(t('toast.backupDeleted'),'success')});
}
// The empty state's own Create button routes to the same handler as the header one.
$$('[data-create-backup]').forEach(b=>b.onclick=()=>$('#createBackup')?.click());
$('#createFullSnapshot')?.addEventListener('click',async(e)=>{
  const btn=e.currentTarget;
  btn.disabled=true;
  try{
    const r=await window.observer.createBackup({scope:'full'});
    if(!r||!r.ok)return toast((r&&r.error)||'Snapshot failed','error');
    if(r.files)state.files=r.files;
    refreshUI();
    toast(`Full snapshot saved: ${r.name}`,'success');
  }finally{btn.disabled=false;}
});

// v9.1.0 C1: Cross-instance World Clone modal controller.
let _wcResolve=null;
function closeWorldCloneModal(res){
  const m=$('#worldCloneModal');if(!m||m.hidden)return;
  m.classList.remove('show');m.hidden=true;
  if(typeof releaseFocus==='function')releaseFocus(m);
  if(_wcResolve){const r=_wcResolve;_wcResolve=null;r(res||null);}
}
function openWorldCloneModal(worldName){
  const m=$('#worldCloneModal'),inp=$('#wcNameInput'),sel=$('#wcTargetSelect');
  if(!m||!inp||!sel){
    return promptDialog({title:t('wld.cloneTitle'),value:`${worldName}_copy`,ok:t('wld.cloneBtn')})
      .then(v=>v?{next:v,targetPath:'',targetLabel:''}:null);
  }
  inp.value=`${worldName}_copy`;
  const curPath=(state.settings&&state.settings.serverPath)||'';
  const insts=Array.isArray(state.instances)?state.instances:[];
  const opts=[`<option value="">${esc(t('wld.cloneSameServer'))}</option>`];
  for(const inst of insts){
    if(!inst||!inst.serverPath||inst.serverPath===curPath)continue;
    const lbl=inst.name||inst.serverPath.split(/[\\/]/).filter(Boolean).pop()||inst.serverPath;
    opts.push(`<option value="${esc(inst.serverPath)}">${esc(lbl)}</option>`);
  }
  sel.innerHTML=opts.join('');
  sel.value='';
  if(typeof window.enhanceSelect==='function')window.enhanceSelect(sel);
  sel.closest('.ol-dd')?._olSync?.();
  m.hidden=false;void m.offsetWidth;m.classList.add('show');
  if(typeof trapFocus==='function')trapFocus(m);
  setTimeout(()=>{inp.focus();inp.select();},20);
  return new Promise(resolve=>{_wcResolve=resolve;});
}
function _wcSubmit(){
  const inp=$('#wcNameInput'),sel=$('#wcTargetSelect');
  const next=(inp?.value||'').trim();
  if(!next)return closeWorldCloneModal(null);
  const targetPath=(sel?.value||'').trim();
  const targetLabel=sel&&sel.selectedOptions&&sel.selectedOptions[0]?sel.selectedOptions[0].textContent:'';
  closeWorldCloneModal({next,targetPath,targetLabel});
}
$('#wcOk')?.addEventListener('click',_wcSubmit);
$('#wcCancel')?.addEventListener('click',()=>closeWorldCloneModal(null));
$('#worldCloneModal')?.addEventListener('click',e=>{if(e.target.id==='worldCloneModal')closeWorldCloneModal(null);});
$('#wcNameInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();_wcSubmit();}});
document.addEventListener('keydown',e=>{const m=$('#worldCloneModal');if(!m||m.hidden)return;if(e.key==='Escape'){if(typeof e.stopImmediatePropagation==='function')e.stopImmediatePropagation();closeWorldCloneModal(null);}});
