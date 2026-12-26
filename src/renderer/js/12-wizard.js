// js/12-wizard.js — split out of 08-shell.js; classic script, load AFTER 08-shell.js.
// Guided 5-step wizard that DOUBLES as the "Add instance" flow: step 1 picks the folder, then
// software/version/memory, then Review creates a NEW instance (fresh id, made active) for that
// folder and runs the download there. It never overwrites another instance's settings. Calls
// getSettings/toast/switchTab/debounce/esc/t/formatBytes (defined in 08-shell.js or earlier) at
// click time, so loading after 08 is safe.
let nsw={step:1,software:'vanilla',folder:'',baseFolder:'',subfolder:''};
function nswResolveFolder(){
  const sub=($('#nswSubfolderInput')?.value||'').trim();
  nsw.subfolder=sub;
  if(!nsw.baseFolder){nsw.folder='';return}
  if(!sub){nsw.folder=nsw.baseFolder;return}
  const sep=nsw.baseFolder.includes('/')?'/':'\\';
  const cleanBase=nsw.baseFolder.replace(/[\\/]+$/,'');
  const cleanSub=sub.replace(/^[\\/]+/,'');
  nsw.folder=cleanBase+sep+cleanSub;
}
// Real-time version data for the wizard — loaded live from each software's official API
// (wizard:versions IPC) instead of hardcoded chips that drifted out of date.
let nswVersions={software:null,list:[],latest:null,raw:false,loading:false,failed:false,error:'',annotated:[]};
// 2.2.0: Forge/NeoForge need MC-first selection (their version list spans every MC + betas).
let nswMc=null;   // chosen Minecraft version for forge/neoforge
const NSW_MC_FIRST={forge:true,neoforge:true};
const isMcFirst=()=>!!NSW_MC_FIRST[nsw.software];
const NSW_SOFTWARE_LABEL={vanilla:'Vanilla',paper:'Paper',purpur:'Purpur',leaf:'Leaf',fabric:'Fabric',neoforge:'NeoForge',forge:'Forge',folia:'Folia',spigot:'Spigot',velocity:'Velocity',pumpkin:'Pumpkin',horizon:'Horizon'};
const isNativeSoftware=s=>s==='pumpkin'||s==='horizon';
// D3 (v3.0.0): server templates. A template pre-fills the wizard (software + memory); its plugin and
// config steps are shown as a plan the user can act on after creation. Loaded once from the main
// process (templates:list) and cached. Degrades silently when the IPC is unavailable.
let nswTemplates=null;
// v4.0.0: set when a template pre-filled the wizard -> shown as a banner on the Review step.
let nswTplBanner=null;
async function loadNswTemplates(){
  const box=$('#nswTemplates'),chips=$('#nswTemplateChips');
  if(!box||!chips)return;
  if(nswTemplates){renderNswTemplates();return}
  try{const r=await window.observer.templatesList();nswTemplates=(r&&r.ok&&Array.isArray(r.templates))?r.templates:[];}catch{nswTemplates=[];}
  renderNswTemplates();
}
function renderNswTemplates(){
  const box=$('#nswTemplates'),chips=$('#nswTemplateChips');if(!box||!chips)return;
  const list=nswTemplates||[];
  box.hidden=list.length===0;
  chips.innerHTML=list.map(tp=>{
    const delBtn=tp.user?`<span role="button" tabindex="0" class="nsw2-tpl-del" data-delete-template="${esc(tp.id)}" title="${esc(t('nsw.tplDelete'))}" aria-label="${esc(t('nsw.tplDelete'))}">&times;</span>`:'';
    return `<button type="button" class="nsw2-row" data-template="${esc(tp.id)}"><div class="nsw2-rowbody"><b>${esc(tp.name)}</b><span>${esc(tp.description||'')}</span><small class="nsw2-req">${esc(tp.software)} · ${esc(String(tp.memoryGB))} GB</small></div>${delBtn}</button>`;
  }).join('');
}
$('#nswTemplateChips')?.addEventListener('click',async e=>{
  const del=e.target.closest('[data-delete-template]');
  if(del){
    e.preventDefault();e.stopPropagation();
    const id=del.dataset.deleteTemplate;
    const tp=(nswTemplates||[]).find(x=>x.id===id);
    if(!tp||!tp.user)return;
    if(!await confirmDialog({title:t('nsw.tplDelete'),body:esc(t('nsw.tplDeleteConfirm',{n:tp.name})),ok:t('wld.delete'),danger:true}))return;
    const r=await window.observer.templatesDelete(id);
    if(!r||!r.ok)return toast((r&&r.error)||'Failed','error');
    nswTemplates=(nswTemplates||[]).filter(x=>x.id!==id);
    renderNswTemplates();
    toast(t('nsw.tplDeleted'),'success');
    return;
  }
  const b=e.target.closest('[data-template]');if(!b)return;
  const id=b.dataset.template;
  const tp=(nswTemplates||[]).find(x=>x.id===id);if(!tp)return;
  // v4.0.0: a template pre-fills software + VERSION + memory, so jump straight to Review with a
  // banner instead of making the user walk through steps that are already answered.
  nsw.software=tp.software;
  nswVersions={software:null,list:[],latest:null,raw:false,loading:false,failed:false,error:'',annotated:[]};
  nswMc=null;
  $$('[data-software]').forEach(x=>x.classList.toggle('active',x.dataset.software===tp.software));
  // version: 'latest' -> latest mode; a pinned version -> specific mode + input pre-filled.
  const pin=(tp.version&&tp.version!=='latest')?String(tp.version):null;
  $$('input[name="nswVersionMode"]').forEach(r=>r.checked=r.value===(pin?'specific':'latest'));
  $$('.nsw-radio-card').forEach(c=>c.classList.toggle('active', c.querySelector('input')?.checked));
  $('#nswVersionPicker').hidden=!pin;
  $('#nswVersionInput').disabled=!pin;
  $('#nswVersionInput').value=pin||'';$('#nswVersionClear').hidden=!pin;
  $('#nswLatestLabel').textContent=t('nsw.resolvingLatest');
  const mem=Math.max(1,Math.min(64,Number(tp.memoryGB)||4));
  const sl=$('#nswMemorySlider'); if(sl){sl.value=mem;const mv=$('#nswMemoryValue');if(mv)mv.textContent=String(mem);nswUpdateMemory()}
  let extra=0,installSteps=[];
  try{const pr=await window.observer.templatesPlan(id);if(pr&&pr.ok&&pr.plan&&pr.plan.steps){installSteps=pr.plan.steps.filter(s=>s.step==='install_content');extra=installSteps.length;}}catch{}
  // Banner on the Review step so the user knows it is pre-filled and can just Create (or Back to edit).
  nswTplBanner={id:tp.id,name:tp.name,extra,installSteps};
  nsw.step=5;nswRender();
});
async function loadNswVersions(software){
  // BUGFIX (2.2.0): re-entering step 3 for the same software returned early WITHOUT repainting the
  // chips, so the version picker looked empty ('biến mất') after going Back from a later step.
  // Repaint from cache on the early return.
  if(nswVersions.software===software){
    if(!nswVersions.loading) renderNswChips($('#nswVersionInput')?.value.trim()||'');
    return;
  }
  nswVersions={software,list:[],latest:null,raw:false,loading:true,failed:false,error:'',annotated:[]};
  if(!NSW_MC_FIRST[software])nswMc=null; // MC-first only applies to forge/neoforge
  renderNswChips('');
  $('#nswLatestLabel').textContent=t('nsw.latestSub');
  if(isNativeSoftware(software)){const jc=$('#nswJavaCheck');if(jc)jc.hidden=true;}
  const r=await window.observer.wizardVersions(software);
  if(nswVersions.software!==software)return; // user switched software mid-request
  nswVersions.loading=false;
  if(!r||!r.ok){nswVersions.failed=true;nswVersions.error=r?.error||t('nsw.apiFail');}
  else{nswVersions.list=r.versions||[];nswVersions.latest=r.latest||null;nswVersions.raw=!!r.raw;nswVersions.note=r.note||'';nswVersions.annotated=Array.isArray(r.annotated)?r.annotated:[];nswVersions.stableLatest=r.stableLatest||null;nswVersions.status=Array.isArray(r.status)?r.status:[];}
  _nswChipsAnimPending=true; // fresh list -> animate once
  renderNswChips($('#nswVersionInput')?.value.trim()||'');
  // BUGFIX: this used to prefix the resolved version with t('nsw.latest') ("Use the latest version"),
  // which duplicated the card's own <b> title. Show just the version number now.
  $('#nswLatestLabel').textContent=nswVersions.latest?(/^v/i.test(nswVersions.latest)?nswVersions.latest:`v${nswVersions.latest}`):'';
  const mode=$$('input[name="nswVersionMode"]').find(r=>r.checked)?.value;
  if(nswVersions.latest&&mode!=='specific')checkNswJava(isMcFirst()?nswMc:nswVersions.latest);
}
// 2.2.0 (NeoForge option a): distinct Minecraft versions present in the forge/neoforge maven list,
// newest first, with whether that MC line has a non-prerelease build. Drives the MC-first picker.
function mcChoices(){
  const seen=new Map();
  for(const a of nswVersions.annotated){
    if(!a.mc)continue;
    const cur=seen.get(a.mc);
    if(cur){ if(!cur.stable&&a.stable)cur.stable=true; }
    else seen.set(a.mc,{mc:a.mc,stable:!!a.stable});
  }
  // Sort newest-first by numeric MC parts (26.3 > 1.21.1).
  const rank=m=>m.split('.').map(Number);
  return [...seen.values()].sort((a,b)=>{const x=rank(a.mc),y=rank(b.mc);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(y[i]||0)-(x[i]||0);if(d)return d;}return 0});
}
// Builds for ONE MC (forge/neoforge), newest first, prereleases last.
function buildsForMc(mc){
  return nswVersions.annotated.filter(a=>a.mc===mc).sort((a,b)=>{
    if(a.stable!==b.stable)return a.stable?-1:1;
    const x=a.v.split('.').map(Number),y=b.v.split('.').map(Number);
    for(let i=0;i<Math.max(x.length,y.length);i++){const d=(y[i]||0)-(x[i]||0);if(d)return d;}return 0;
  });
}
// v4.0.0: only run the chip entrance stagger when a FRESH list loads — not on every filter
// keystroke or step repaint (that replayed the animation and looked like 'loading' jitter).
let _nswChipsAnimPending=false;
function chipDelay(i){ return _nswChipsAnimPending ? ` style="animation-delay:${Math.min(i*18,400)}ms"` : ''; }
function renderNswChips(filter){
  const box=$('#nswVersionChips');if(!box)return;
  const anim=_nswChipsAnimPending;_nswChipsAnimPending=false;
  if(nswVersions.loading){box.innerHTML=`<span class="nsw2-chiploading">${t('nsw.loadingVersions')}</span>`;return}
  if(nswVersions.failed){box.innerHTML=`<span class="nsw2-chiploading">${esc(nswVersions.error)} — ${t('nsw.typeManually')}</span>`;return}
  // 2.2.0 NeoForge/Forge (option a): pick Minecraft FIRST, then a build for that MC.
  if(isMcFirst()){
    if(!nswMc){
      const choices=mcChoices().filter(c=>!filter||c.mc.toLowerCase().includes(filter.toLowerCase()));
      box.innerHTML=choices.length
        ? choices.map((c,i)=>`<button class="version-chip"${chipDelay(i)} data-mc="${esc(c.mc)}"${c.stable?'':' data-soft="1"'}>${esc(c.mc)}${c.stable?'':' <em class="nsw2-tag warn">beta</em>'}</button>`).join('')
        : `<span class="nsw2-chiploading">${t('nsw.noMatches')}</span>`;
      return;
    }
    // A MC is chosen -> show a breadcrumb with a BACK button so the user can pick another MC.
    // Without this the build list was a dead end (the reported UX bug).
    const list=buildsForMc(nswMc).filter(b=>!filter||b.v.toLowerCase().includes(filter.toLowerCase()));
    const back=`<button type="button" class="version-chip version-back" data-mc-back="1">← ${esc(t('nsw.changeMc'))}</button>`;
    const crumb=`<span class="nsw2-crumb">${esc(t('nsw.mcLabel'))}: <b>${esc(nswMc)}</b></span>`;
    const chips=list.length
      ? list.map((b,i)=>`<button class="version-chip"${chipDelay(i)} data-version="${esc(b.v)}"${b.stable?'':' data-soft="1"'}>${esc(b.v)}${b.stable?'':' <em class="nsw2-tag warn">beta</em>'}</button>`).join('')
      : `<span class="nsw2-chiploading">${t('nsw.noBuilds')}</span>`;
    box.innerHTML=back+crumb+chips;
    return;
  }
  const q=(filter||'').toLowerCase();
  const list=q?nswVersions.list.filter(v=>v.toLowerCase().includes(q)):nswVersions.list;
  // P2b (2.2.0): Paper/Folia return per-version stability in `status` (ALPHA/BETA versions have no
  // stable build). Mark those so a user can see which pick will actually install. Other software
  // (vanilla/fabric/purpur/leaf) has no status -> every chip is normal.
  const statusMap=new Map((nswVersions.status||[]).map(s=>[s.version,s]));
  if(!list.length){box.innerHTML=`<span class="nsw2-chiploading">${t('nsw.noMatches')}</span>`;return}
  box.innerHTML=list.map((v,i)=>{
    const st=statusMap.get(v);
    const soft=st&&st.stable===false;
    let tag=soft?` <em class="nsw2-tag warn">${esc((st.channel||'beta').toLowerCase())}</em>`:(st&&st.stable?'':'');
    if(nsw.software==='pumpkin'||nsw.software==='horizon'){
      const isNightly=/nightly|canary|dev/i.test(v);
      tag=isNightly?` <em class="nsw2-tag warn">${esc(v==='canary'?'canary':t('nsw.tagNightly'))}</em>`:` <em class="nsw2-tag accent">${esc(t('nsw.tagStable'))}</em>`;
    }
    return `<button class="version-chip"${chipDelay(i)} data-version="${esc(v)}"${soft?' data-soft="1"':''}>${esc(v)}${tag}</button>`;
  }).join('');
}
// v4.0.0: the old single-line validation text is now a COLOURED STATUS BADGE (ok / pending / warn /
// bad) with a clickable "Use <v>" suggestion, so the user can see at a glance whether the typed
// version is valid, still loading, or plainly not in the official list for this software.
function versionStatus(v){
  if(!v)return null;
  if(nswVersions.loading)return {cls:'pending',text:t('nsw.checkingList')};
  if(nswVersions.failed)return {cls:'pending',text:t('nsw.listUnavailable')};
  if(v==='latest')return null;
  const sw=NSW_SOFTWARE_LABEL[nsw.software]||nsw.software;
  if(nswVersions.list.includes(v))return {cls:'ok',text:t('nsw.available',{v,s:sw})};
  const near=nswVersions.list.find(x=>x.startsWith(v));
  return near?{cls:'warn',text:t('nsw.didYouMean',{v,n:near}),suggest:near}:{cls:'bad',text:t('nsw.notInList',{v,s:sw})};
}
function setVersionHint(txt){const el=$('#nswVersionInfo');if(!el)return;el.className='nsw-version-info';el.textContent=txt||'';}
function renderVersionStatus(v){
  const el=$('#nswVersionInfo');if(!el)return;
  const st=versionStatus(v);
  if(!st){setVersionHint(v?'':t('nsw.pickChip'));return}
  el.className='nsw-version-info vstat '+st.cls;
  // the badge already shows a coloured dot via ::before, so strip the redundant leading ✗/✓/⚠ icon.
  const txt=String(st.text).replace(/^[✗✓⚠]\s*/,'');
  el.innerHTML=`<span class="vstat-text">${esc(txt)}</span>${st.suggest?`<button type="button" class="vstat-use" data-use="${esc(st.suggest)}">${esc(t('nsw.useIt',{v:st.suggest}))}</button>`:''}`;
  const ub=el.querySelector('[data-use]');
  if(ub)ub.onclick=()=>{const s=ub.dataset.use;$('#nswVersionInput').value=s;$('#nswVersionClear').hidden=false;renderNswChips(s);renderVersionStatus(s);checkNswJava(s);nswRender();};
}
function nswValidateVersion(v){
  if(!v)return'';
  if(nswVersions.loading)return t('nsw.checkingList');
  if(nswVersions.failed)return t('nsw.listUnavailable');
  if(v==='latest')return'';
  const sw=NSW_SOFTWARE_LABEL[nsw.software]||nsw.software;
  if(nswVersions.list.includes(v))return t('nsw.available',{v,s:sw});
  const near=nswVersions.list.find(x=>x.startsWith(v));
  return near?t('nsw.didYouMean',{v,n:near}):t('nsw.notInList',{v,s:sw});
}
// HARD-SYNC Java requirement: asks Mojang's manifest (via wizard:java-check) for the authoritative
// javaVersion of the selected MC version instead of trusting the static mapping. Result is shown
// live in step 2 and repeated as a "Java" row in the step 4 summary.
let nswJava={version:'',java:null,exact:false};
// javaMajorOf lives in 00-core.js (used by 07-overview.js during boot).
function renderNswJava(){
  const el=$('#nswJavaCheck');if(!el)return;
  if(!nswJava.java){el.hidden=true;return}
  const jm=state.java&&state.java.ok?javaMajorOf(state.java.version):null;
  const tooOld=jm!=null&&jm<nswJava.java;
  el.hidden=false;
  el.className='nsw-java '+(tooOld?'warn':'ok');
  el.textContent=(nswJava.exact?t('nsw.javaRunsOn',{v:nswJava.java}):t('nsw.javaEstimated',{v:nswJava.java}))+(nswJava.exact?t('nsw.javaVerified'):'+')+(tooOld?t('nsw.javaTooOld',{v:jm}):tooOld===false&&jm!=null?t('nsw.javaReady',{v:jm}):'');
}
function checkNswJava(v){
  if(isNativeSoftware(nsw.software)){
    nswJava={version:v||'',java:null,exact:true};
    const el=$('#nswJavaCheck');if(el){el.hidden=true;el.textContent='';}
    return;
  }
  if(!v||v==='latest'){nswJava={version:'',java:null,exact:false};const el=$('#nswJavaCheck');if(el)el.hidden=true;return}
  const el=$('#nswJavaCheck');
  if(el){el.hidden=false;el.className='nsw-java loading';el.textContent=t('nsw.checkingJava')}
  window.observer.wizardJavaCheck({software:nsw.software,version:v}).then(r=>{
    if(isNativeSoftware(nsw.software)){
      nswJava={version:v,java:null,exact:true};
      if(el){el.hidden=true;el.textContent='';}
      return;
    }
    if(r&&r.ok&&r.java){nswJava={version:v,java:r.java,exact:!!r.exact}}
    else{nswJava={version:v,java:null,exact:false}}
    renderNswJava();
  }).catch(()=>{nswJava={version:v,java:null,exact:false};const e2=$('#nswJavaCheck');if(e2)e2.hidden=true});
}
function nswRender(){
  $$('.nsw-step').forEach(s=>s.classList.toggle('active',Number(s.dataset.step)===nsw.step));
  $$('.nsw2-step').forEach(d=>{const n=Number(d.dataset.dot);d.classList.toggle('active',n===nsw.step);d.classList.toggle('done',n<nsw.step)});
  $('#nswStepLabel').textContent=t('nsw.step',{a:nsw.step,b:5});
  $('#nswBack').hidden=nsw.step===1;
  $('#nswNext').textContent=nsw.step===5?t('nsw.create'):t('nsw.next');
  const versionMode=$$('input[name="nswVersionMode"]').find(r=>r.checked)?.value;
  // 2.2.0 NeoForge/Forge: show "MC <mc> · <build>" once chosen; else a hint to pick MC first.
  let version;
  if(isMcFirst()){
    const build=$('#nswVersionInput').value.trim();
    version=nswMc?(build?`${nswMc} · ${build}`:t('nsw.mcPicked',{mc:nswMc})):t('nsw.pickMcWord');
  } else {
    version=versionMode==='specific'?($('#nswVersionInput').value.trim()||'—'):(nswVersions.latest||t('nsw.latestWord'));
  }
  const folderName=nsw.folder?nsw.folder.split(/[\\/]/).filter(Boolean).pop():t('nsw.noFolder');
  const folderSub=$('#nswRailFolderSub'); if(folderSub)folderSub.textContent=folderName;
  const fp=$('#nswFolderPath'); if(fp)fp.textContent=nsw.folder||t('nsw.noFolder');
  if(nsw.step===1){const nb=$('#nswNext');if(nb)nb.disabled=!nsw.folder;}
  $('#nswRailSub1').textContent=NSW_SOFTWARE_LABEL[nsw.software]||nsw.software;
  $('#nswRailSub2').textContent=version;
  $('#nswRailSub3').textContent=nsw.software==='pumpkin'?'~100 MB':nsw.software==='horizon'?'~200 MB':`${$('#nswMemorySlider').value} GB`;
  if(nsw.step===2){loadNswTemplates()}
  if(nsw.step===3){
    loadNswVersions(nsw.software);
    // 2.2.0: Forge/NeoForge use MC-first — hide the latest/specific radios, always show the picker.
    const mcFirst=isMcFirst();
    const vc=$('#nswVersionCards');if(vc)vc.hidden=mcFirst;
    const lead=$('#nswVersionLead');if(lead)lead.hidden=mcFirst;
    const leadMc=$('#nswMcFirstLead');if(leadMc)leadMc.hidden=!mcFirst;
    const picker=$('#nswVersionPicker');if(picker)picker.hidden=mcFirst?false:picker.hidden;
    if(mcFirst){$('#nswVersionInput').disabled=false;}
    // BUGFIX (2.2.0): ALWAYS repaint the chip box when step 3 is shown. loadNswVersions() may
    // early-return (cache hit / already loading), which previously left the picker empty - the
    // reported 'NeoForge version picker disappears'. Repainting here is idempotent and cheap.
    if(!nswVersions.loading) renderNswChips($('#nswVersionInput')?.value.trim()||'');
  }
  if(nsw.step===4){
    const isNat=isNativeSoftware(nsw.software);
    const jWrap=$('#nswJavaMemoryWrap');
    const nWrap=$('#nswNativeMemoryWrap');
    if(jWrap) jWrap.hidden=isNat;
    if(nWrap) nWrap.hidden=!isNat;
    if(isNat){
      const isPumpkin=nsw.software==='pumpkin';
      const numEl=$('#nswNativeMemNum');if(numEl)numEl.textContent=isPumpkin?'~100':'~200';
      const badgeEl=$('#nswNativeMemBadge');if(badgeEl)badgeEl.textContent=isPumpkin?t('nsw.nativeNoJvmPumpkin'):t('nsw.noJvmNeeded');
      const explainEl=$('#nswNativeMemExplain');if(explainEl)explainEl.textContent=isPumpkin?t('nsw.nativeMemExplainPumpkin'):t('nsw.nativeMemExplainHorizon');
    } else {
      if(state.systemMemoryGB){$('#nswMemorySlider').max=Math.max(2,state.systemMemoryGB-1);$('#nswRamHint').textContent=t('nsw.ramHint',{n:state.systemMemoryGB})}
      nswUpdateMemory();
    }
  }
  if(nsw.step===5){
    // v4.0.0: show a template banner + it also carries the plan step count (plugins/mod config).
    const tb=$('#nswTplBanner');
    if(tb){if(nswTplBanner){tb.hidden=false;tb.innerHTML=`<b>${esc(t('nsw.tplBannerT',{n:nswTplBanner.name}))}</b><span>${esc(t('nsw.tplBannerD',{x:nswTplBanner.extra}))}</span>`}else{tb.hidden=true;tb.innerHTML=''}}
    const memory=$('#nswMemorySlider').value;
    // P2d (2.2.0): the review shows the download source + where it lands + Java readiness, so the
    // user knows what is about to happen before pressing Create.
    const srcMap={vanilla:t('nsw.srcVanilla'),paper:t('nsw.srcPaper'),purpur:t('nsw.srcPurpur'),leaf:t('nsw.srcLeaf'),fabric:t('nsw.srcFabric'),forge:t('nsw.srcForge'),neoforge:t('nsw.srcForge'),folia:t('nsw.srcPaper'),spigot:t('nsw.srcSpigot'),velocity:t('nsw.srcPaper'),pumpkin:t('nsw.srcPumpkin'),horizon:t('nsw.srcHorizon')};
    const src=srcMap[nsw.software]||'';
    const jm=state.java&&state.java.ok?javaMajorOf(state.java.version):null;
    const javaNeed=nswJava.java;
    const javaBad=javaNeed&&jm!=null&&jm<javaNeed;
    const javaRow=isNativeSoftware(nsw.software)?`<div class="nsw2-kv"><span>${t('nsw.engine')}</span><b>${t('nsw.nativeEngine')}</b></div>`:(javaNeed?`<div class="nsw2-kv"><span>${t('nsw.sumJava')}</span><b>${`Java ${javaNeed}${nswJava.exact?' (verified)':'+'}`}</b></div>`:`<div class="nsw2-kv"><span>${t('nsw.sumJava')}</span><b>—</b></div>`);
    const rows=[
      `<div class="nsw2-kv"><span>${t('nsw.sumFolder')}</span><b>${esc(nsw.folder||'—')}</b></div>`,
      `<div class="nsw2-kv"><span>${t('nsw.sumSoftware')}</span><b>${esc(NSW_SOFTWARE_LABEL[nsw.software]||nsw.software)}</b></div>`,
      `<div class="nsw2-kv"><span>${t('nsw.sumVersion')}</span><b>${esc(version)}</b></div>`,
      src?`<div class="nsw2-kv"><span>${t('nsw.sumSource')}</span><b>${esc(src)}</b></div>`:'',
      javaRow,
      isNativeSoftware(nsw.software)
        ? `<div class="nsw2-kv"><span>${t('nsw.sumMemory')}</span><b>${esc(t('nsw.nativeDirectRam'))}</b></div>`
        : `<div class="nsw2-kv"><span>${t('nsw.sumMemory')}</span><b>${esc(memory)} GB</b></div>`,
    ].join('');
    const warn=javaBad?`<p class="proxy-notice">${esc(t('nsw.javaTooOld',{v:jm}))}</p>`:'';
    $('#nswSummary').innerHTML=rows+warn;
  }
  const spigotHint=$('#nswSpigotHint'); if(spigotHint) spigotHint.hidden=!(nsw.step===5&&nsw.software==='spigot');
  // v6.0.0 A3: crossplay note on Review for the software Geyser ships for (plugins on Bukkit-family,
  // mods on Fabric/Forge/NeoForge). Velocity is a proxy with no world, so it is excluded.
  const cp=$('#nswCrossplayHint');
  if(cp){const geyserOk=['vanilla','paper','purpur','leaf','folia','spigot','fabric','forge','neoforge'].includes(nsw.software);cp.hidden=!(nsw.step===5&&geyserOk);}
}
$$('[data-software]').forEach(c=>c.onclick=()=>{
  if(nsw.software===c.dataset.software)return;
  nsw.software=c.dataset.software;
  $$('[data-software]').forEach(x=>x.classList.toggle('active',x===c));
  // Invalidate and reset all version & Java check state for the newly selected software
  nswVersions={software:null,list:[],latest:null,raw:false,loading:false,failed:false,error:'',annotated:[]};
  nswMc=null;
  nswJava={version:'',java:null,exact:false};
  const vi=$('#nswVersionInput'); if(vi){vi.value=''; vi.disabled=true;}
  const vc=$('#nswVersionClear'); if(vc) vc.hidden=true;
  $$('input[name="nswVersionMode"]').forEach(r=>r.checked=(r.value==='latest'));
  const vp=$('#nswVersionPicker'); if(vp) vp.hidden=true;
  const ll=$('#nswLatestLabel'); if(ll) ll.textContent=t('nsw.latestSub');
  const jc=$('#nswJavaCheck'); if(jc){jc.hidden=true; jc.textContent=''; jc.className='nsw-java';}
  setVersionHint(t('nsw.verInfo'));
  if(nsw.step===3)loadNswVersions(nsw.software);
  nswRender();
});
// v4.0.0 W1: per-software info in a popover (the ⓘ on each card). Explains what Leaf/NeoForge/…
// actually is + links the OFFICIAL source, so nobody has to search the web. URLs are not i18n.
const NSW_INFO={
  vanilla:{url:'https://www.minecraft.net/en-us/download/server',for:'nsw.inf.vanilla',b:['nsw.inf.vanilla.b1','nsw.inf.vanilla.b2']},
  paper:{url:'https://papermc.io/',for:'nsw.inf.paper',b:['nsw.inf.paper.b1','nsw.inf.paper.b2']},
  purpur:{url:'https://purpurmc.org/',for:'nsw.inf.purpur',b:['nsw.inf.purpur.b1','nsw.inf.purpur.b2']},
  leaf:{url:'https://www.leafmc.one/',for:'nsw.inf.leaf',b:['nsw.inf.leaf.b1','nsw.inf.leaf.b2']},
  folia:{url:'https://papermc.io/software/folia',for:'nsw.inf.folia',b:['nsw.inf.folia.b1','nsw.inf.folia.b2']},
  spigot:{url:'https://www.spigotmc.org/',for:'nsw.inf.spigot',b:['nsw.inf.spigot.b1','nsw.inf.spigot.b2']},
  fabric:{url:'https://fabricmc.net/',for:'nsw.inf.fabric',b:['nsw.inf.fabric.b1','nsw.inf.fabric.b2']},
  neoforge:{url:'https://neoforged.net/',for:'nsw.inf.neoforge',b:['nsw.inf.neoforge.b1','nsw.inf.neoforge.b2']},
  forge:{url:'https://files.minecraftforge.net/',for:'nsw.inf.forge',b:['nsw.inf.forge.b1','nsw.inf.forge.b2']},
  velocity:{url:'https://papermc.io/software/velocity',for:'nsw.inf.velocity',b:['nsw.inf.velocity.b1','nsw.inf.velocity.b2']},
  pumpkin:{url:'https://github.com/Pumpkin-MC/Pumpkin',for:'nsw.inf.pumpkin',b:['nsw.inf.pumpkin.b1','nsw.inf.pumpkin.b2']},
  horizon:{url:'https://github.com/horizon-rust/horizon',for:'nsw.inf.horizon',b:['nsw.inf.horizon.b1','nsw.inf.horizon.b2']},
};
function nswCloseInfo(){const pop=$('#nswInfoPop');if(pop)pop.hidden=true;_nswInfoAnchor=null}
// A position:fixed popover drifts when the wizard body scrolls — close it instead.
window.addEventListener('resize',nswCloseInfo);
document.addEventListener('scroll',()=>{const pop=$('#nswInfoPop');if(pop&&!pop.hidden)nswCloseInfo()},true);
function nswShowInfo(id,anchor){
  const pop=$('#nswInfoPop');if(!pop)return;
  const info=NSW_INFO[id];const wrap=anchor.closest('.nsw2-cardwrap');
  if(!info||!wrap){pop.hidden=true;return}
  const label=NSW_SOFTWARE_LABEL[id]||id;
  pop.innerHTML=`<h4>${esc(label)}</h4><p>${esc(t(info.for))}</p><ul>${info.b.map(k=>`<li>${esc(t(k))}</li>`).join('')}</ul><button type="button" class="nsw-info-link" data-info-url="${esc(info.url)}">${esc(t('nsw.infoOfficial'))} ↗</button>`;
  // PORTAL to <body> + position:fixed under the i button (escapes the .nsw2-main scroll clip).
  document.body.appendChild(pop);
  const r=anchor.getBoundingClientRect();
  pop.hidden=false;
  const pw=pop.offsetWidth,ph=pop.offsetHeight;
  let left=Math.max(8,Math.min(r.right-pw,window.innerWidth-pw-8));
  let top=r.bottom+6; if(top+ph>window.innerHeight-8)top=Math.max(8,r.top-ph-6);
  pop.style.left=left+'px'; pop.style.top=top+'px';
  pop.querySelector('[data-info-url]')?.addEventListener('click',()=>window.observer.marketOpenExternal(info.url));
}
let _nswInfoAnchor=null;
$$('.nsw-info').forEach(b=>b.onclick=e=>{
  e.stopPropagation();
  const pop=$('#nswInfoPop');
  const open=pop&&!pop.hidden&&_nswInfoAnchor===b;
  if(open){nswCloseInfo()}else{_nswInfoAnchor=b;nswShowInfo(b.dataset.info,b)}
});
// Click anywhere else closes the info popover.
document.addEventListener('click',e=>{const pop=$('#nswInfoPop');if(pop&&!pop.hidden&&!e.target.closest('.nsw-info')&&!e.target.closest('#nswInfoPop'))nswCloseInfo()});
$$('input[name="nswVersionMode"]').forEach(r=>r.onchange=()=>{
  const isSpecific=$$('input[name="nswVersionMode"]').find(x=>x.checked)?.value==='specific';
  $('#nswVersionInput').disabled=!isSpecific;
  const picker=$('#nswVersionPicker'); if(picker) picker.hidden=!isSpecific;
  $$('.nsw-radio-card').forEach(c=>c.classList.toggle('active', c.querySelector('input')?.checked));
  if(isSpecific){renderNswChips($('#nswVersionInput').value.trim());$('#nswVersionInput')?.focus()}
  checkNswJava(isSpecific?$('#nswVersionInput').value.trim():nswVersions.latest);
  nswRender();
});
// Chips are rendered live from the API (renderNswChips), so bind once via delegation.
$('#nswVersionChips').addEventListener('click',e=>{
  const chip=e.target.closest('.version-chip');if(!chip)return;
  // 2.2.0 NeoForge/Forge: the BACK button clears the chosen MC so the MC list returns.
  if(chip.dataset.mcBack!==undefined){
    nswMc=null;
    $('#nswVersionInput').value='';
    $('#nswVersionClear').hidden=true;
    renderNswChips('');
    setVersionHint(t('nsw.pickMc'));
    nswRender();
    return;
  }
  // 2.2.0 NeoForge/Forge: first click picks the MC version, then we show that MC's builds.
  if(chip.dataset.mc!==undefined){
    nswMc=chip.dataset.mc;
    $('#nswVersionInput').value='';
    $('#nswVersionClear').hidden=true;
    renderNswChips('');
    setVersionHint(t('nsw.pickBuild',{mc:nswMc}));
    nswRender();
    return;
  }
  const v=chip.dataset.version;
  $('#nswVersionInput').value=v;
  $('#nswVersionClear').hidden=false;
  $$('input[name="nswVersionMode"]').forEach(r=>r.checked=r.value==='specific');
  $('#nswVersionInput').disabled=false;
  $$('.nsw-radio-card').forEach(c=>c.classList.toggle('active', c.querySelector('input')?.checked));
  renderVersionStatus(v);
  checkNswJava(v);
  nswRender();
});
const debouncedNswValidate=debounce(()=>{
  const v=$('#nswVersionInput').value.trim();
  $('#nswVersionClear').hidden=!v;
  renderNswChips(v);
  renderVersionStatus(v);
  checkNswJava(v);
  nswRender();
},250);
$('#nswVersionInput')?.addEventListener('input',debouncedNswValidate);
$('#nswVersionClear')?.addEventListener('click',()=>{
  $('#nswVersionInput').value='';
  $('#nswVersionClear').hidden=true;
  renderNswChips('');
  setVersionHint(t('nsw.pickChip'));
  $('#nswVersionInput').focus();
});
// Memory step: one updater drives the big readout, slider fill, preset chips and the rail.
function nswUpdateMemory(){
  const s=$('#nswMemorySlider');
  const v=Number(s.value)||4,min=Number(s.min)||1,max=Number(s.max)||16;
  $('#nswMemoryValue').textContent=v;
  s.style.setProperty('--p',Math.round((v-min)/(max-min)*100)+'%');
  const desc=$('#nswRamDesc');
  if(desc){
    const memDesc=v<=2?t('nsw.mem1'):v<=4?t('nsw.mem2'):v<=8?t('nsw.mem3'):t('nsw.mem4');
    desc.textContent=memDesc;
    desc.className='nsw2-memory-desc '+(v<=4?'ok':v<=8?'warn':'bad');
  }
  $$('.nsw2-mempresets .filter-chip').forEach(c=>c.classList.toggle('active',Number(c.dataset.mem)===v));
  $('#nswRailSub3').textContent=`${v} GB`;
}
$$('.nsw2-mempresets .filter-chip').forEach(b=>b.onclick=()=>{$('#nswMemorySlider').value=b.dataset.mem;nswUpdateMemory()});
$('#nswMemorySlider').addEventListener('input',nswUpdateMemory);
$('#nswBack').onclick=()=>{nsw.step=Math.max(1,nsw.step-1);nswRender()};
$('#nswCancel').onclick=async()=>{
  const btn=$('#nswCancel');btn.disabled=true;
  try{ await window.observer.wizardCancel(); }catch{}
  btn.disabled=false;
};
// FEATURE: real byte progress for the wizard's download step — registered once here (same pattern as
// onLog/onState/onFiles above) rather than subscribed per-click, so repeated wizard runs don't stack
// up duplicate listeners. Harmless to keep receiving events when the modal isn't open; the elements
// just sit updated and hidden.
// P2e (2.2.0): track speed + ETA. A short EMA over recent deltas so the number is readable, not
// jittery. Reset whenever a new download starts (received drops below the last seen value).
let _nswSpeed={lastBytes:0,lastAt:0,ema:0};
function nswEta(total,received){
  if(!(_nswSpeed.ema>0))return '';
  const remain=(total-received)/_nswSpeed.ema;
  if(!Number.isFinite(remain)||remain<0||remain>86400)return '';
  const s=Math.round(remain);
  const txt=s<60?`${s}s`:(s<3600?`${Math.floor(s/60)}m ${s%60}s`:`${Math.floor(s/3600)}h ${Math.floor((s%3600)/60)}m`);
  return `${t('nsw.eta')} ${txt}`;
}
window.observer.onWizardProgress(({received,total})=>{
  const fill=$('#nswProgressFill'),label=$('#nswProgressLabel');if(!fill)return;
  const now=Date.now();
  if(received<_nswSpeed.lastBytes)_nswSpeed={lastBytes:0,lastAt:0,ema:0}; // new download -> reset
  if(_nswSpeed.lastAt&&now>_nswSpeed.lastAt){
    const inst=(received-_nswSpeed.lastBytes)/((now-_nswSpeed.lastAt)/1000);
    if(Number.isFinite(inst)&&inst>=0)_nswSpeed.ema=_nswSpeed.ema?_nswSpeed.ema*0.7+inst*0.3:inst;
  }
  _nswSpeed.lastBytes=received;_nswSpeed.lastAt=now;
  const speed=_nswSpeed.ema>0?` · ${formatBytes(_nswSpeed.ema)}/s`:'';
  if(total>0){
    const pct=Math.min(100,Math.round(received/total*100));
    fill.classList.remove('indeterminate');fill.style.width=pct+'%';
    const eta=nswEta(total,received);
    label.textContent=`${formatBytes(received)} / ${formatBytes(total)} (${pct}%)${speed}${eta?' · '+eta:''}`;
  } else { fill.classList.add('indeterminate');label.textContent=`${formatBytes(received)} downloaded…${speed}`; }
});
// Returns an error string when the version step is not valid to proceed, else null.
// Catches: "specific" chosen but empty, or a version that is definitively not in the live list.
function nswVersionError(){
  const mode=$$('input[name="nswVersionMode"]').find(r=>r.checked)?.value;
  // 2.2.0 NeoForge/Forge (option a): must pick a Minecraft version AND a build.
  if(isMcFirst()){
    if(!nswMc)return t('nsw.pickMc');
    const v=$('#nswVersionInput').value.trim();
    if(!v)return t('nsw.pickBuildErr',{mc:nswMc});
    return null;
  }
  if(mode!=='specific')return null;
  const v=$('#nswVersionInput').value.trim();
  if(!v)return t('nsw.typeVersion');
  // Only hard-block when the live list loaded successfully and clearly lacks this version.
  if(!nswVersions.loading&&!nswVersions.failed&&nswVersions.list.length&&!nswVersions.list.includes(v)){
    const near=nswVersions.list.find(x=>x.startsWith(v));
    return near?t('nsw.notAvailableDid',{v,n:near}):t('nsw.notInOfficial',{v,s:NSW_SOFTWARE_LABEL[nsw.software]||nsw.software});
  }
  return null;
}
// P2f (2.2.0): turn a raw download/install error into an actionable message. Falls back to the
// original text when nothing matches, so no information is lost.
function nswFriendlyError(msg){
  const m=String(msg||'');
  if(/no stable .* build/i.test(m))return t('nsw.errNoStable')+ (m.includes('newest stable')? ' '+m.slice(m.indexOf('The newest stable')) : '');
  if(/timed out|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(m))return t('nsw.errNetwork');
  if(/checksum|sha-?256/i.test(m))return t('nsw.errChecksum');
  if(/Git is not installed|BuildTools/i.test(m))return t('nsw.errGit');
  if(/JDK|javac/i.test(m))return t('nsw.errJdk');
  if(/Java is required|Java not/i.test(m))return t('nsw.errJava');
  if(/already contains a server jar|already has a server jar/i.test(m)){
    // 2.2.0 debug: surface the EXACT backend text (which now includes the checked folder + instance
    // id) so a wrong-instance bug is visible instead of being masked by a generic translation.
    return m.replace(/^This folder already contains/, 'That folder already has');
  }
  if(/disk|ENOSPC|no space/i.test(m))return t('nsw.errDisk');
  return m||t('toast.startUnknown');
}
$('#nswNext').onclick=async()=>{
  if(nsw.step<5){
    if(nsw.step===1&&!nsw.folder)return toast(t('nsw.pickFolder'),'error');
    if(nsw.step===3){const verr=nswVersionError();if(verr)return toast(verr,'error');}
    nsw.step++;nswRender();return
  }
  if(!nsw.folder)return toast(t('nsw.pickFolder'),'error');
  const software=nsw.software;
  const versionMode=$$('input[name="nswVersionMode"]').find(r=>r.checked)?.value;
  // 2.2.0 NeoForge/Forge: the chosen build for the chosen MC. Others: specific version or 'latest'.
  const version=isMcFirst()?$('#nswVersionInput').value.trim():(versionMode==='specific'?$('#nswVersionInput').value.trim():'');
  const memory=Number($('#nswMemorySlider').value)||4;
  $('#nswNext').disabled=true;$('#nswNext').textContent=t('nsw.downloading');$('#nswBack').disabled=true;
  $('#nswProgress').hidden=false;$('#nswProgressFill').style.width='0%';$('#nswProgressFill').classList.add('indeterminate');$('#nswProgressLabel').textContent=t('nsw.startingDownload');
  $('#nswCancel').hidden=false;
  const resetBtn=()=>{$('#nswNext').disabled=false;$('#nswNext').textContent=t('nsw.create');$('#nswBack').disabled=false;$('#nswProgress').hidden=true;$('#nswCancel').hidden=true};
  // 1) Create a NEW instance for the chosen folder and make it active. The wizard download then
  //    runs inside that instance (ctx.currentServerPath follows the switch). This is what makes
  //    the wizard additive instead of replacing the active server's folder.
  const add=await window.observer.instanceAdd({serverPath:nsw.folder});
  if(!add||!add.ok){toast((add&&add.error)||t('toast.startUnknown'),'error');resetBtn();return}
  const sw=await window.observer.instanceSwitch(add.id);
  if(!sw||!sw.ok){toast((sw&&sw.error)||t('toast.startUnknown'),'error');resetBtn();return}
  try{const s=await window.observer.getState();state={...state,...s}}catch{}
  // CRITICAL (2.2.0): getSettings() reads serverPath from #serverFolderInput (the ACTIVE instance's
  // folder input, which is still STALE right after instanceSwitch). Saving it verbatim would
  // overwrite the NEW instance's folder with the PREVIOUS instance's path - the exact 'wizard sees
  // another server's purpur.jar' bug. Force serverPath to the folder the wizard actually chose.
  const settingsNext={...getSettings(),serverPath:nsw.folder,memoryMin:Math.max(1,Math.floor(memory/2)),memoryMax:memory};
  const sr=await window.observer.saveSettings(settingsNext);if(!sr||!sr.ok){toast((sr&&sr.error)||t('toast.startUnknown'),'error');resetBtn();return}state={...state,settings:settingsNext,java:sr.java};
  // 2.2.0 CRITICAL: pass the TARGET instance id so the main process runs the folder check +
  // download in THIS instance, not whatever the IPC proxy pinned as active (the 'wizard sees
  // another server's purpur.jar' bug).
  const r=await window.observer.wizardCreate({software,version,instance:add.id});
  resetBtn();
  if(!r.ok){
    if(/cancel/i.test(r.error||'')){ toast(t('toast.downloadCancelled')); return; }
    // BUGFIX (2.2.0): the instance was added BEFORE wizard:create, so every failed attempt left an
    // empty orphan instance behind (the reported 'a pile of McMod instances'). Undo the add on a
    // real failure (a cancel keeps it — the user may resume). Removing never touches the folder.
    try { await window.observer.instanceRemove(add.id); } catch {}
    try { const s=await window.observer.getState(); state={...state,...s}; } catch {}
    toast(nswFriendlyError(r.error),'error');
    // P2f: if the failure was "no stable build", jump back to the version step so the user can retry.
    if(/no stable .* build/i.test(r.error||'')){ nsw.step=3; }
    nswRender();
    return;
  }
  const pendingExtras=(nswTplBanner&&Array.isArray(nswTplBanner.installSteps)&&nswTplBanner.installSteps.length)?nswTplBanner.installSteps.slice():[];
  const _nm=$('#newServerModal'); if(_nm){_nm.hidden=true; if(typeof releaseFocus==='function')releaseFocus(_nm);}
  nsw={step:1,software:'vanilla',folder:''};nswVersions={software:null,list:[],latest:null,raw:false,loading:false,failed:false,error:''};nswTplBanner=null;
  try{const s2=await window.observer.getState();state={...state,...s2}}catch{}
  if(r.building){toast(t('nsw.building',{n:r.name}));switchTab('console');return}
  state.files=r.files;refreshUI();switchTab('overview');
  toast(t('nsw.ready'),'success');
  // v9.1.0 C2: offer 1-click install of the template's recommended plugins/mods right after creation.
  if(pendingExtras.length && window.observer && window.observer.marketInstall){
    const go=await confirmDialog({title:t('nsw.tplExtrasTitle'),body:esc(t('nsw.tplExtrasBody',{n:pendingExtras.length})),ok:t('nsw.tplExtrasOk')});
    if(go){
      let installed=0;
      for(const step of pendingExtras){
        const a=step&&step.args||{};
        if(!a.id)continue;
        try{
          const ir=await window.observer.marketInstall({id:a.id,source:a.source||'modrinth',kind:a.kind||'plugin'});
          if(ir&&ir.ok){installed++;if(ir.files)state.files=ir.files;}
        }catch{}
      }
      refreshUI();
      if(installed>0)toast(t('nsw.tplExtrasDone',{n:installed}),'success');
    }
  }
};
// The Add-instance flow (also used by the welcome / onboarding "Create a new server" buttons).
function openNewServerWizard(folder){
  nsw={step:1,software:'vanilla',folder:folder||'',baseFolder:folder||'',subfolder:''};
  const subIn=$('#nswSubfolderInput'); if(subIn) subIn.value='';
  const resHint=$('#nswResolvedFolderHint'); if(resHint) resHint.textContent=folder||'';
  nswVersions={software:null,list:[],latest:null,raw:false,loading:false,failed:false,error:'',annotated:[]};
  nswMc=null;
  nswTplBanner=null;
  nswJava={version:'',java:null,exact:false};
  const jc=$('#nswJavaCheck');if(jc)jc.hidden=true;
  const _tb=$('#nswTplBanner');if(_tb){_tb.hidden=true;_tb.innerHTML=''}
  $$('[data-software]').forEach(x=>x.classList.toggle('active',x.dataset.software==='vanilla'));
  $('#nswVersionInput').disabled=true;
  $$('input[name="nswVersionMode"]').forEach(r=>r.checked=r.value==='latest');
  $$('.nsw-radio-card').forEach(c=>c.classList.toggle('active', c.querySelector('input')?.value==='latest'));
  $('#nswVersionPicker').hidden=true;
  $('#nswVersionInput').value='';$('#nswVersionClear').hidden=true;
  $('#nswLatestLabel').textContent=t('nsw.resolvingLatest');
  $('#nswMemorySlider').value=4;$('#nswMemoryValue').textContent='4';
  $('#nswProgress').hidden=true;
  $$('#nswSoftwareFilters .nsw-filter-chip').forEach(c=>c.classList.toggle('active',c.dataset.filter==='all'));
  $$('#nswCards .nsw2-cardwrap').forEach(w=>{ w.hidden=false; });
  $$('#nswCards .nsw2-group').forEach(g=>{ g.hidden=false; });
  const _nb=$('#nswNext');if(_nb)_nb.disabled=!nsw.folder;
  nswRender();const _m=$('#newServerModal');_m.hidden=false;trapFocus(_m);
}
// Step 1: pick the folder for the new instance. Uses pickFolder directly (NOT chooseFolder),
// because chooseFolder saves serverPath onto the ACTIVE instance — the wizard must not touch it.
$('#nswChooseFolder')?.addEventListener('click',async()=>{
  let f;
  try{ f=await window.observer.pickFolder({suggestNew:true,title:t('nsw.pickFolder')}); }catch{ f=null; }
  if(!f)return;
  // Q3: if the folder ALREADY holds a Minecraft server, offer to import it as-is instead of
  // downloading a fresh one. Import = the existing add-existing-folder flow (no download).
  let probe=null;
  try{ probe=await window.observer.instanceProbe(f); }catch{ probe=null; }
  if(probe&&probe.ok&&probe.looksLikeServer){
    const name=probe.jar||probe.launchScript||'server';
    const importIt=await confirmDialog({title:t('nsw.foundServer'),body:esc(t('nsw.foundServerBody',{n:name})),ok:t('nsw.importIt'),cancel:t('nsw.downloadFresh')});
    if(importIt){
      const _nm=$('#newServerModal'); if(_nm){_nm.hidden=true; if(typeof releaseFocus==='function')releaseFocus(_nm);}
      await addExistingInstance(f);
      return;
    }
  }
  nsw.baseFolder=f;
  nswResolveFolder();
  const resHint=$('#nswResolvedFolderHint'); if(resHint) resHint.textContent=nsw.folder;
  const nextBtn=$('#nswNext'); if(nextBtn) nextBtn.disabled=!nsw.folder;
  nswRender();
});

// Step 1: Subfolder input
$('#nswSubfolderInput')?.addEventListener('input',()=>{
  const val=$('#nswSubfolderInput')?.value||'';
  const trimmed=val.trim();
  const invalidChars=/[\/\\:*?"<>|]/;
  const isReserved=/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(trimmed);
  const badPath=invalidChars.test(val)||/^\.\.?$/.test(trimmed)||/[. ]$/.test(trimmed)||isReserved;
  const nextBtn=$('#nswNext');
  const resHint=$('#nswResolvedFolderHint');
  if(badPath){
    if(resHint){resHint.textContent=t('wiz.invalidName');resHint.classList.add('error');}
    if(nextBtn&&nsw.step===1)nextBtn.disabled=true;
    return;
  }
  if(resHint)resHint.classList.remove('error');
  nswResolveFolder();
  if(resHint)resHint.textContent=nsw.folder;
  const fp=$('#nswFolderPath'); if(fp)fp.textContent=nsw.folder||t('nsw.noFolder');
  const folderName=nsw.folder?nsw.folder.split(/[\\/]/).filter(Boolean).pop():t('nsw.noFolder');
  const folderSub=$('#nswRailFolderSub'); if(folderSub)folderSub.textContent=folderName;
  if(nextBtn&&nsw.step===1)nextBtn.disabled=!nsw.folder;
});

// Rail clickable completed steps
$$('.nsw2-step').forEach(d=>{
  d.addEventListener('click',()=>{
    const n=Number(d.dataset.dot);
    if(n<nsw.step){ nsw.step=n; nswRender(); }
  });
});

// Step 2: Software category filters
$('#nswSoftwareFilters')?.addEventListener('click',e=>{
  const chip=e.target.closest('.nsw-filter-chip');
  if(!chip)return;
  $$('#nswSoftwareFilters .nsw-filter-chip').forEach(c=>c.classList.toggle('active',c===chip));
  const filter=chip.dataset.filter||'all';
  const cards=$$('#nswCards .nsw2-cardwrap');
  cards.forEach(wrap=>{
    if(filter==='all'){
      wrap.hidden=false;
    }else{
      const groups=(wrap.dataset.groups||'').split(/\s+/);
      wrap.hidden=!groups.includes(filter);
    }
  });
  $$('#nswCards .nsw2-group').forEach(grp=>{
    const grid=grp.nextElementSibling;
    if(grid&&grid.classList.contains('nsw2-grid')){
      const hasVisible=[...grid.querySelectorAll('.nsw2-cardwrap')].some(w=>!w.hidden);
      grp.hidden=!hasVisible;
    }
  });
});
$$('#nswCards .nsw2-row img[data-fallback]').forEach(img=>{
  const apply=()=>{const fb=img.getAttribute('data-fallback');if(fb&&img.getAttribute('src')!==fb)img.src=fb;};
  if(img.complete&&img.naturalWidth===0) apply();
  else img.addEventListener('error',apply,{once:true});
});
// 5.4.0: the rail now has ONE "Add server" button that opens a choice modal (see 08-shell.js);
// the 'create new' choice calls openNewServerWizard() from there.
