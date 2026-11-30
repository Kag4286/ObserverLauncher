// js/10-properties.js — split out of 08-shell.js; classic script, load AFTER 08-shell.js.
// Server properties tab: safe search highlight, group/modified filters, visual/raw mode,
// per-field revert, sticky dirty bar, inline validation, and saving active engine configs.
let propGroupFilter='all';

// Safe HTML-escaped plain-text highlighter — NEVER runs regex on innerHTML so searching for
// substrings like "class", "span", "small", or "<" cannot corrupt DOM structure.
function highlightPlainText(text,query){
  const str=String(text??'');
  if(!query)return esc(str);
  const re=new RegExp(String(query).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi');
  let out='',last=0,m;
  while((m=re.exec(str))!==null){
    if(m.index>last)out+=esc(str.slice(last,m.index));
    out+='<mark>'+esc(m[0])+'</mark>';
    last=re.lastIndex;
    if(!m[0].length)re.lastIndex++;
  }
  if(last<str.length)out+=esc(str.slice(last));
  return out;
}

function syncPropFilterChips(){
  $$('[data-prop-filter]').forEach(x=>{
    const on=x.dataset.propFilter===propGroupFilter;
    x.classList.toggle('active',on);
    x.setAttribute('aria-pressed',on?'true':'false');
  });
}

function syncPropFoldBtn(){
  const btn=$('#propToggleFoldBtn');if(!btn)return;
  const groups=$$('.prop-group').filter(g=>!g.hidden);
  const anyOpen=groups.some(g=>g.open);
  btn.textContent=anyOpen?t('prop.collapseAll'):t('prop.expandAll');
}

function updatePropsDirty(){
  const b=$('#saveProperties');if(b)b.classList.toggle('dirty',propsDirty);
  const raw=typeof isRawPropMode==='function'&&isRawPropMode();
  const diffKeys=raw?[]:(typeof getPropDiffKeys==='function'?getPropDiffKeys():[]);
  const diffSet=new Set(diffKeys);
  if(!raw){
    $$('[data-prop-row]').forEach(row=>{
      const k=row.dataset.propKey;
      const mod=diffSet.has(k);
      row.classList.toggle('is-modified',mod);
      const rev=row.querySelector('[data-prop-revert]');
      if(rev)rev.hidden=!mod;
    });
  }
  const modChip=$('#propModifiedChip');
  const modCnt=$('#propModifiedCount');
  if(modCnt)modCnt.textContent=String(diffKeys.length);
  if(modChip)modChip.hidden=raw||diffKeys.length===0;
  if(!raw&&propGroupFilter==='modified'&&diffKeys.length===0){
    propGroupFilter='all';
    syncPropFilterChips();
    applyPropFilters();
  }
  const sticky=$('#propStickyBar');
  if(sticky)sticky.hidden=!propsDirty;
  const dirtyText=$('#propDirtyCount');
  if(dirtyText){
    dirtyText.textContent=raw?t('prop.unsavedRaw'):t('prop.unsavedCount',{n:diffKeys.length||1});
  }
}

function recomputePropsDirty(){
  let cur=null;try{cur=snapshotPropsForm()}catch{}
  propsDirty=_propsBaseline===null?true:(cur!==_propsBaseline);
  updatePropsDirty();
}

function applyPropFilters(){
  const qRaw=($('#propertiesSearch')?.value||'').trim();
  const q=qRaw.toLowerCase();
  const onlyMod=propGroupFilter==='modified';
  $$('.prop-group').forEach(g=>{
    const passGroup=propGroupFilter==='all'||onlyMod||propGroupFilter===g.dataset.groupId;
    let anyVisible=false;
    g.querySelectorAll('[data-prop-row]').forEach(row=>{
      const matchSearch=!q||(row.dataset.propSearch||'').toLowerCase().includes(q);
      const matchMod=!onlyMod||row.classList.contains('is-modified');
      const visible=matchSearch&&matchMod;
      row.hidden=!visible;
      if(visible)anyVisible=true;
      const label=row.querySelector('.prop-label');
      if(label){
        const nameEl=label.querySelector('.prop-name');
        const keyEl=label.querySelector('.prop-key');
        const rawLabel=label.dataset.propLabel||'';
        const rawKey=label.dataset.propKeyText||'';
        if(nameEl)nameEl.innerHTML=(qRaw&&visible)?highlightPlainText(rawLabel,qRaw):esc(rawLabel);
        if(keyEl)keyEl.innerHTML=(qRaw&&visible)?highlightPlainText(rawKey,qRaw):esc(rawKey);
      }
      if(visible&&(q||onlyMod)){const det=row.closest('details');if(det)det.open=true;}
    });
    g.hidden=!passGroup||!anyVisible;
  });
  const noResults=$('#propertiesNoResults');
  if(noResults){
    const anyVisible=$$('.prop-group:not([hidden])').length>0;
    noResults.hidden=!q||anyVisible;
    const qEl=$('#propertiesNoResultsQuery');
    if(qEl)qEl.textContent=qRaw;
  }
  syncPropFoldBtn();
}

$('#propertiesSearch')?.addEventListener('input',applyPropFilters);
$$('[data-prop-filter]').forEach(c=>c.addEventListener('click',()=>{
  propGroupFilter=c.dataset.propFilter;
  syncPropFilterChips();
  applyPropFilters();
}));

$('#propToggleFoldBtn')?.addEventListener('click',()=>{
  const groups=$$('.prop-group').filter(g=>!g.hidden);
  const nextOpen=!groups.some(g=>g.open);
  groups.forEach(g=>{g.open=nextOpen});
  syncPropFoldBtn();
});

// Visual | Raw editor mode switch (available for Java, Pumpkin, Horizon; Velocity is always Raw).
$('#propModeSeg')?.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-prop-mode]');
  if(!btn||isProxyServer())return;
  const targetMode=btn.dataset.propMode==='raw'?'raw':'visual';
  if(targetMode===propViewMode)return;
  if(propsDirty){
    const ok=await confirmDialog({title:t('prop.switchModeTitle'),body:esc(t('prop.switchModeConfirm')),ok:t('prop.switchModeOk')});
    if(!ok)return;
    propsDirty=false;
  }
  propViewMode=targetMode;
  syncPropModeUI();
  if(targetMode==='raw')await refreshRawProperties();
  else renderProperties(state.files?.properties||{});
});

function setPropInputValue(el,val){
  const s=String(val??'');
  if(el.type==='checkbox')el.checked=(s==='true');
  else{
    el.value=s;
    el.closest('.ol-dd')?._olSync?.();
  }
  if(el.dataset?.property==='motd'){
    const pv=el.closest('[data-prop-row]')?.querySelector('[data-motd-preview]');
    if(pv)pv.innerHTML=renderMotdPreview(s);
  }
  const row=el.closest('[data-prop-row]');
  if(row){
    row.classList.remove('is-invalid');
    const errEl=row.querySelector('[data-prop-err]');
    if(errEl){errEl.textContent='';errEl.hidden=true;}
  }
}

function setPropRowError(row,msg){
  if(!row)return;
  row.classList.toggle('is-invalid',!!msg);
  const errEl=row.querySelector('[data-prop-err]');
  if(errEl){errEl.textContent=msg||'';errEl.hidden=!msg;}
}

// Listen to BOTH input and change so switches and ol-select dropdowns mark dirty reliably.
const markPropsDirty=e=>{
  const el=e.target;
  if(!el||!(el.closest?.('#propertiesGrid')||el.id==='propertiesRaw'))return;
  if(el.dataset?.property==='motd'){
    const pv=el.closest('[data-prop-row]')?.querySelector('[data-motd-preview]');
    if(pv)pv.innerHTML=renderMotdPreview(el.value);
  }
  if(el.closest?.('[data-prop-row]'))setPropRowError(el.closest('[data-prop-row]'),'');
  recomputePropsDirty();
};
document.addEventListener('input',markPropsDirty);
document.addEventListener('change',markPropsDirty);

// Delegated clicks inside Properties: MOTD color chips, per-field revert, secret mask toggle.
document.addEventListener('click',e=>{
  const chip=e.target.closest('[data-motd-code]');
  if(chip){
    const row=chip.closest('[data-prop-row]');
    const input=row?.querySelector('input[data-property="motd"]');
    if(!input)return;
    e.preventDefault();
    const code=chip.dataset.motdCode;
    const start=input.selectionStart??input.value.length;
    const end=input.selectionEnd??input.value.length;
    input.value=input.value.slice(0,start)+code+input.value.slice(end);
    input.selectionStart=input.selectionEnd=start+code.length;
    input.focus();
    input.dispatchEvent(new Event('input',{bubbles:true}));
    return;
  }
  const revBtn=e.target.closest('[data-prop-revert]');
  if(revBtn){
    e.preventDefault();
    const key=revBtn.dataset.propRevert;
    const row=revBtn.closest('[data-prop-row]');
    const input=row?.querySelector('[data-property]');
    if(!input)return;
    setPropInputValue(input,_propsBaselineMap[key]??'');
    recomputePropsDirty();
    if(propGroupFilter==='modified')applyPropFilters();
    return;
  }
  const secBtn=e.target.closest('[data-secret-toggle]');
  if(secBtn){
    e.preventDefault();
    const input=secBtn.closest('.prop-secret-wrap')?.querySelector('input');
    if(!input)return;
    const show=input.type==='password';
    input.type=show?'text':'password';
    secBtn.setAttribute('aria-pressed',show?'true':'false');
    const lbl=show?t('prop.hideSecret'):t('prop.showSecret');
    secBtn.title=lbl;
    secBtn.setAttribute('aria-label',lbl);
  }
});

$('#discardProperties')?.addEventListener('click',()=>{
  if(isRawPropMode()){
    const rawEl=$('#propertiesRaw');
    if(rawEl)rawEl.value=_rawBaseline;
  }else{
    $$('[data-property]').forEach(input=>{
      setPropInputValue(input,_propsBaselineMap[input.dataset.property]??'');
    });
  }
  propsDirty=false;
  updatePropsDirty();
  if(!isRawPropMode())applyPropFilters();
});
$('#savePropertiesSticky')?.addEventListener('click',()=>$('#saveProperties')?.click());

// Config snapshot history modal (engine-aware: server.properties, pumpkin.toml, server.toml, velocity.toml).
let _propHistSel=null;
function openPropHistory(){
  const m=$('#propHistoryModal');if(!m)return;m.hidden=false;void m.offsetWidth;trapFocus(m);
  _propHistSel=null;
  const title=$('#propHistoryTitle');
  if(title)title.textContent=t('prop.historyTitleFile',{f:activeConfigFileName()});
  const restore=$('#propHistoryRestore');if(restore)restore.disabled=true;
  const d=$('#propHistoryDiff');if(d){d.hidden=true;d.innerHTML=''}
  const list=$('#propHistoryList');if(list)list.innerHTML=`<p class="text-muted">${esc(t('prop.historyLoading'))}</p>`;
  window.observer.propertiesHistory().then(r=>{
    if(!list)return;
    if(!r||!r.ok){list.innerHTML=`<p class="text-muted">${esc((r&&r.error)||t('prop.historyEmpty'))}</p>`;return}
    const snaps=r.snapshots||[];
    if(!snaps.length){list.innerHTML=`<p class="text-muted">${esc(t('prop.historyEmpty'))}</p>`;return}
    list.innerHTML=snaps.map(s=>`<button type="button" class="prop-hist-row" data-t="${s.t}"><span>${esc(new Date(s.t).toLocaleString())}</span><small>${s.size} B</small></button>`).join('');
  }).catch(()=>{if(list)list.innerHTML=`<p class="text-muted">${esc(t('prop.historyEmpty'))}</p>`});
}
function closePropHistory(){const m=$('#propHistoryModal');if(!m||m.hidden)return;releaseFocus();m.hidden=true;}

// Save the current server config as a reusable template (detects Pumpkin & Horizon too).
$('#saveAsTemplateBtn')?.addEventListener('click',()=>withBusy($('#saveAsTemplateBtn'),async()=>{
  if(isProxyServer())return toast(t('prop.tplProxy'),'error');
  const name=await promptDialog({title:t('prop.saveAsTemplate'),placeholder:t('prop.tplNamePh')});
  if(!name)return;
  const properties=isRawPropMode()?{...(state.files?.properties||{})}:readPropsFormMap();
  const jar=(state.files&&state.files.jar)||'';
  const targetSw=(state.files?.target?.software||'').toLowerCase();
  const sw=targetSw&&targetSw!=='unknown'
    ? targetSw
    : (/paper/i.test(jar)?'paper':/purpur/i.test(jar)?'purpur':/fabric/i.test(jar)?'fabric':/neoforge/i.test(jar)?'neoforge':/forge/i.test(jar)?'forge':/leaf/i.test(jar)?'leaf':'vanilla');
  const r=await window.observer.templatesSave({name,software:sw,memoryGB:Number($('#memoryMaxInput')?.value)||4,port:Number(properties['server-port'])||25565,properties});
  if(!r||!r.ok)return toast((r&&r.error)||t('prop.tplFail'),'error');
  toast(t('prop.tplSaved',{n:name}),'success');
}));

$('#propHistoryBtn')?.addEventListener('click',openPropHistory);
$('#propHistoryClose')?.addEventListener('click',closePropHistory);
$('#propHistoryModal')?.addEventListener('click',e=>{if(e.target.id==='propHistoryModal')closePropHistory()});
$('#propHistoryList')?.addEventListener('click',async e=>{
  const b=e.target.closest('[data-t]');if(!b)return;
  const t0=Number(b.dataset.t);_propHistSel=t0;
  $$('#propHistoryList .prop-hist-row').forEach(x=>x.classList.toggle('active',x===b));
  const restore=$('#propHistoryRestore');if(restore)restore.disabled=false;
  const d=$('#propHistoryDiff');if(!d)return;
  d.hidden=false;d.innerHTML=`<p class="text-muted">${esc(t('prop.historyLoading'))}</p>`;
  try{
    const r=await window.observer.propertiesDiff(t0);
    if(!r||!r.ok){d.innerHTML=`<p class="text-muted">${esc((r&&r.error)||'—')}</p>`;return}
    const diff=r.diff;
    d.innerHTML=(diff.added||diff.removed?`<p class="text-muted">+${diff.added} / -${diff.removed}</p>`:'')+'<pre class="prop-hist-diff">'+diff.lines.map(l=>`<span class="dl ${l.type==='+'?'add':l.type==='-'?'del':''}">${esc(l.type+l.text)}</span>`).join('')+'</pre>';
  }catch{d.innerHTML=`<p class="text-muted">—</p>`}
});
$('#propHistoryRestore')?.addEventListener('click',()=>withBusy($('#propHistoryRestore'),async()=>{
  if(_propHistSel==null)return;
  if(!await confirmDialog({title:t('prop.historyRestore'),body:esc(t('prop.historyRestoreConfirm')),ok:t('prop.historyRestore'),danger:true}))return;
  const r=await window.observer.propertiesRestore(_propHistSel);
  if(!r||!r.ok)return toast((r&&r.error)||t('prop.historyRestoreFail'),'error');
  toast(t('prop.historyRestored'),'success');closePropHistory();
  if(typeof invalidateFilesCache==='function')invalidateFilesCache();
  propsDirty=false;
  if(r.files)state={...state,files:r.files};
  try{const s=await window.observer.getState();state={...state,...s};}catch{}
  refreshUI();
  if(isRawPropMode())await refreshRawProperties();
}));

$('#proxyServerAddForm')?.addEventListener('submit',async e=>{
  e.preventDefault();
  const name=($('#proxyServerName')?.value||'').trim();
  const address=($('#proxyServerAddr')?.value||'').trim();
  if(!name||!address)return;
  const r=await window.observer.proxyServerAdd({name,address});
  if(!r||!r.ok)return toast((r&&r.error)||'Failed','error');
  if($('#proxyServerName'))$('#proxyServerName').value='';
  if($('#proxyServerAddr'))$('#proxyServerAddr').value='';
  await refreshProxyProperties();
});

const PROP_INT_RANGE=(min,max,key)=>v=>{
  if(v==='')return key?t(key):null;
  const n=Number(v);
  if(!Number.isInteger(n)||n<min||n>max)return t(key);
  return null;
};
const PROP_VALIDATORS={
  'max-players':PROP_INT_RANGE(1,100000,'propErr.max-players'),
  'server-port':PROP_INT_RANGE(1,65535,'propErr.server-port'),
  'query.port':PROP_INT_RANGE(1,65535,'propErr.server-port'),
  'rcon.port':PROP_INT_RANGE(1,65535,'propErr.server-port'),
  'pumpkin.bedrock-port':PROP_INT_RANGE(1,65535,'propErr.server-port'),
  'view-distance':PROP_INT_RANGE(2,32,'propErr.view-distance'),
  'simulation-distance':PROP_INT_RANGE(2,32,'propErr.simulation-distance'),
  'spawn-protection':PROP_INT_RANGE(0,10000,'propErr.spawn-protection'),
  'network-compression-threshold':PROP_INT_RANGE(-1,65535,'propErr.compression'),
  'player-idle-timeout':PROP_INT_RANGE(0,100000,'propErr.idle-timeout'),
  'max-tick-time':PROP_INT_RANGE(-1,600000,'propErr.max-tick-time'),
  'max-world-size':PROP_INT_RANGE(1,29999984,'propErr.max-world-size'),
  'pumpkin.tps':v=>{const n=Number(v);if(!Number.isFinite(n)||n<1||n>100)return t('propErr.pumpkin-tps');return null;},
  'pumpkin.autosave-ticks':PROP_INT_RANGE(0,720000,'propErr.pumpkin-autosave'),
};

function notifySavedConfig(){
  const cfgName=activeConfigFileName();
  const msg=isProxyServer()
    ? t('toast.tomlSaved')
    : (cfgName==='server.properties'?t('toast.propsSaved'):t('toast.propsSavedFile',{f:cfgName}));
  const action=state.running?{label:t('top.restart'),fn:()=>$('#restartBtn')?.click()}:undefined;
  toast(msg,'success',action);
}

$('#saveProperties').onclick=()=>withBusy($('#saveProperties'),async()=>{
  if(isRawPropMode()){
    const raw=$('#propertiesRaw').value;
    if(raw.length>1024*1024)return toast(t('toast.tomlBig'),'error');
    const r=await window.observer.saveRawProperties(raw);
    if(!r||!r.ok)return toast((r&&r.error)||t('toast.propsFolder'),'error');
    if(typeof invalidateFilesCache==='function')invalidateFilesCache();
    if(r.files)state={...state,files:r.files};
    capturePropsBaseline();propsDirty=false;updatePropsDirty();loadConnectInfo();
    return notifySavedConfig();
  }
  const p={};let firstInvalid=null;let invalidCount=0;
  $$('[data-property]').forEach(input=>{
    const key=input.dataset.property;
    const val=input.type==='checkbox'?(input.checked?'true':'false'):input.value.trim();
    p[key]=val;
    const row=input.closest('[data-prop-row]');
    const fn=PROP_VALIDATORS[key];
    const err=fn?fn(val):null;
    setPropRowError(row,err);
    if(err){
      invalidCount++;
      if(!firstInvalid)firstInvalid=input;
    }
  });
  if(firstInvalid){
    const det=firstInvalid.closest('details');if(det)det.open=true;
    firstInvalid.scrollIntoView?.({behavior:'smooth',block:'center'});
    firstInvalid.focus();
    return toast(t('propErr.fixInvalid',{n:invalidCount}),'error');
  }
  const r=await window.observer.saveProperties(p);
  if(!r||!r.ok)return toast(friendlyError(r?.error)||t('toast.propsFolder'),'error');
  if(typeof invalidateFilesCache==='function')invalidateFilesCache();
  if(r.files){
    state={...state,files:r.files};
    // Sync back any backend-enforced invariants (e.g. pumpkin.encryption=true when online-mode=true)
    const persisted=r.files.properties||{};
    $$('[data-property]').forEach(input=>{
      const k=input.dataset.property;
      if(Object.prototype.hasOwnProperty.call(persisted,k))setPropInputValue(input,persisted[k]);
    });
  }else if(state.files){
    state.files.properties=p;
  }
  capturePropsBaseline();propsDirty=false;updatePropsDirty();loadConnectInfo();
  notifySavedConfig();
});
