// js/01b-editor.js — split out of 01-content.js; classic script, load AFTER 01-content.js and
// BEFORE 02-worldmap.js (which calls openEd/edState at runtime).
// In-place file editor for the Content tab: bays ↔ browser ↔ editor, the collapsible folder tree,
// syntax highlighting and JSON validation.
// ============ FILE EDITOR (Content tab, in-place: bays ↔ browser ↔ editor) ============
let edState={rel:null,content:'',mtime:0,readOnly:false,dirty:false,wrap:false,from:'bays',conflict:false,files:[],fbOpen:new Set(),fbCat:'all',lastErrLine:null};
function edIsJsonLike(rel){const s=String(rel||'').toLowerCase();return s.endsWith('.json')||s.endsWith('.mcmeta')}
function edIsDatapackPath(rel){return /(^|\/)datapacks\//i.test(String(rel||''))}
function edShow(view){$('#contentBays').hidden=view!=='bays';$('#fileBrowser').hidden=view!=='browser';$('#fileEditor').hidden=view!=='editor'}
function edFmtBytes(n){if(!n&&n!==0)return'—';if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(1)+' KB';return (n/1048576).toFixed(2)+' MB'}
function edUpdateStats(){
  const v=$('#edText').value;
  const lines=v===''?0:v.split('\n').length;
  const bytes=new TextEncoder().encode(v).length;
  $('#edStats').textContent=v===''?t('ed.emptyFile'):t('ed.lines',{a:lines,b:edFmtBytes(bytes)});
  const info=$('#edSavedInfo');
  if(edState.dirty){info.textContent=t('ed.unsaved');info.className='ed-savedinfo ed-dirty'}
  else{info.textContent=t('ed.saved');info.className='ed-savedinfo ed-clean'}
  $('#edDot').hidden=!edState.dirty;
  $('#edSave').disabled=edState.readOnly||!edState.dirty;
}
function edMarkDirty(){edState.dirty=true;edUpdateStats()}
async function openEd(rel,from){
  const r=await window.observer.editorOpen(rel);
  if(!r||!r.ok){
    if(r&&r.error==='tooBig')toast(t('ed.tooBig',{a:edFmtBytes(r.size)}),'error');
    else if(r&&r.error==='binary')toast(t('ed.binary'),'error');
    else toast(t('ed.notFound'),'error');
    return;
  }
  edState={...edState,rel:r.rel,content:r.content,mtime:r.mtime,readOnly:!!r.readOnly,dirty:false,from,conflict:false,lastErrLine:null};
  const ta=$('#edText');ta.value=r.content;ta.readOnly=edState.readOnly;
  ta.classList.toggle('wrap-on',edState.wrap);ta.setAttribute('wrap',edState.wrap?'soft':'off');
  $('#edPath').textContent=r.rel;
  $('#edExt').textContent=(r.rel.split('.').pop()||'txt').toUpperCase();
  $('#edReadOnly').hidden=!edState.readOnly;
  $('#edSave').hidden=edState.readOnly;
  $('#edFormat').hidden=!(edIsJsonLike(r.rel)&&!edState.readOnly);
  const dpBtn=$('#edReloadDp');if(dpBtn)dpBtn.hidden=!(edIsDatapackPath(r.rel)&&state.running);
  $('#edRunning').hidden=!state.running;
  $('#edConflict').hidden=true;
  const fb=$('#edFindBar');if(fb)fb.hidden=true;
  edUpdateStats();
  edRefreshView();
  edShow('editor');
  if (typeof window._v13OnEditorOpen === 'function') window._v13OnEditorOpen(r);
  ta.scrollTop=0;ta.focus();
}
async function closeEd(){
  if(edState.dirty&&!await confirmDialog({title:t('ed.title'),body:t('ed.confirmCloseDirty'),ok:t('ed.back')}))return;
  edShow(edState.from==='browser'?'browser':'bays');
  edState={...edState,rel:null,dirty:false,conflict:false};
}
async function saveEd(allowInvalid = false){
  if(edState.readOnly||!edState.rel)return;
  const r=await window.observer.editorSave({rel:edState.rel,content:$('#edText').value,baseMtime:edState.mtime,force:edState.conflict,allowInvalid:allowInvalid===true});
  if(!r||!r.ok){
    if(r&&r.syntaxError){
      if (typeof window._v13ShowEditorLint === 'function') window._v13ShowEditorLint({ ok: false, errors: r.errors || [{ message: r.error }] });
      toast(r.error || 'Syntax error detected. Fix before saving or click Save anyway.','error');
      return;
    }
    if(r&&r.conflict){edState.conflict=true;$('#edConflict').hidden=false;toast(t('ed.conflict'),'error');return}
    if(r&&r.error==='tooBigSave'){toast(t('ed.tooBigSave'),'error');return}
    toast(t('ed.notFound'),'error');return;
  }
  edState.mtime=r.mtime;edState.conflict=false;edState.content=$('#edText').value;
  $('#edConflict').hidden=true;
  edState.dirty=false;edUpdateStats();
  if (typeof window._v13OnEditorSave === 'function') window._v13OnEditorSave();
  toast(t('ed.saved'),'success');
}
function formatEd(){
  if(!edState.rel||!edIsJsonLike(edState.rel))return;
  const ta=$('#edText');
  try{ta.value=JSON.stringify(JSON.parse(ta.value),null,2);edMarkDirty();edScheduleView();ta.scrollTop=0}
  catch{toast(t('ed.invalidJson'),'error')}
}
async function reloadEd(){
  if(edState.dirty&&!await confirmDialog({title:t('ed.reload'),body:t('ed.confirmReloadDirty'),ok:t('ed.reload')}))return;
  edState.conflict=false;$('#edConflict').hidden=true;
  openEd(edState.rel,edState.from);
}
async function openFileBrowser(opts = {}){
  edShow('browser');
  $('#fbList').innerHTML='<li class="empty"><span>…</span></li>';
  if (opts.cat) {
    edState.fbCat = opts.cat;
    $$('#fbQuickChips .filter-chip').forEach(c => c.classList.toggle('active', c.dataset.fbCat === opts.cat));
  }
  if (typeof opts.search === 'string' && $('#fbSearch')) $('#fbSearch').value = opts.search;
  const r=await window.observer.editorList();
  edState.files=(r&&r.files)||[];
  if (opts.expandPrefix) {
    const segs = String(opts.expandPrefix).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    let acc = '';
    for (const seg of segs) {
      acc = acc ? `${acc}/${seg}` : seg;
      edState.fbOpen.add(acc);
    }
  }
  renderFbList();
}
window.openFileBrowser = openFileBrowser;
// Build a nested tree from the flat {path,size} list so the browser shows collapsible folders
// instead of one enormous flat list (a real server folder can have 500+ editable files).
function buildFileTree(files){
  const root={name:'',dirs:new Map(),files:[]};
  for(const f of files){
    const parts=f.path.split('/');
    let node=root;
    for(let i=0;i<parts.length-1;i++){
      const seg=parts[i];
      if(!node.dirs.has(seg))node.dirs.set(seg,{name:seg,dirs:new Map(),files:[]});
      node=node.dirs.get(seg);
    }
    node.files.push({name:parts[parts.length-1],rel:f.path,size:f.size});
  }
  return root;
}
// v4.0.0: a small colored type badge so the browser is not a wall of plain text. Maps a file name
// to {cls, label}; unknown extensions fall back to a neutral 3-char tag.
function fileBadge(name){
  const n=String(name||'').toLowerCase();
  const ext=(n.split('.').pop()||'').replace(/[^a-z0-9]/g,'').slice(0,4);
  if(/\.disabled$/.test(n))return {cls:'off',label:'off'};
  if(ext==='json')return {cls:'json',label:'{ }'};
  if(ext==='yml'||ext==='yaml')return {cls:'yml',label:'yml'};
  if(ext==='toml')return {cls:'toml',label:'tml'};
  if(ext==='properties'||ext==='conf'||ext==='config'||ext==='cfg'||ext==='ini')return {cls:'cfg',label:'cfg'};
  if(ext==='mcfunction'||ext==='snbt')return {cls:'fn',label:'ƒ'};
  if(ext==='md'||ext==='txt')return {cls:'txt',label:'¶'};
  if(ext==='log'||ext==='logs')return {cls:'log',label:'log'};
  if(ext==='jar')return {cls:'jar',label:'jar'};
  if(ext==='zip')return {cls:'zip',label:'zip'};
  if(!ext)return {cls:'txt',label:'§'};
  return {cls:'gen',label:ext.slice(0,3)};
}
function fbDirRow(node,prefix,depth,reveal){
  const open=edState.fbOpen.has(prefix);
  const count=countTreeFiles(node);
  return `<div class="fb-row fb-dir${open?' open':''}${reveal?' fb-reveal':''}" data-dir="${esc(prefix)}" style="padding-left:${8+depth*16}px"><span class="fb-caret">${open?'▾':'▸'}</span><span class="fb-ico fb-ico-dir" aria-hidden="true"></span><span class="file-name">${esc(node.name)}</span><span class="fb-size">${count}</span></div>`;
}
function countTreeFiles(node){
  let n=node.files.length;
  for(const c of node.dirs.values())n+=countTreeFiles(c);
  return n;
}
function renderTree(node,depth,prefix,out,revealPrefix){
  // folders first (alphabetical), then files. When revealPrefix is set, every row that lives UNDER
  // that just-opened folder gets the .fb-reveal class so it animates out once (card-open feel).
  const dirs=[...node.dirs.values()].sort((a,b)=>a.name.localeCompare(b.name));
  const files=node.files.slice().sort((a,b)=>a.name.localeCompare(b.name));
  const underReveal = !!revealPrefix && (prefix===revealPrefix || (prefix||'').startsWith(revealPrefix+'/'));
  for(const d of dirs){
    const p=prefix?prefix+'/'+d.name:d.name;
    out.push(fbDirRow(d,p,depth,underReveal));
    if(edState.fbOpen.has(p))renderTree(d,depth+1,p,out,revealPrefix);
  }
  for(const f of files){
    const b=fileBadge(f.name);
    out.push(`<div class="fb-row${underReveal?' fb-reveal':''}" data-rel="${esc(f.rel)}" title="${esc(f.rel)}" style="padding-left:${8+(depth+1)*16}px"><span class="fb-ico fb-ico-${b.cls}" aria-hidden="true">${esc(b.label)}</span><span class="file-name">${esc(f.name)}</span><span class="fb-size">${edFmtBytes(f.size)}</span><button type="button" class="fb-del-btn" data-del-rel="${esc(f.rel)}" title="${esc(t('cnt.delete'))}" aria-label="${esc(t('cnt.delete'))}">✕</button></div>`);
  }
}
let fbRevealPrefix=null; // set to the folder path when it is EXPANDED, so its children animate in
function fbFilterByCat(files){
  const cat=edState.fbCat||'all';
  if(cat==='datapacks')return files.filter(f=>edIsDatapackPath(f.path));
  if(cat==='mcfunction')return files.filter(f=>f.path.toLowerCase().endsWith('.mcfunction'));
  if(cat==='configs')return files.filter(f=>/\.(yml|yaml|toml|properties|cfg|conf|ini|json)$/i.test(f.path)&&!edIsDatapackPath(f.path));
  return files;
}
function renderFbList(){
  const q=$('#fbSearch').value.trim().toLowerCase();
  const box=$('#fbList');
  const pool=fbFilterByCat(edState.files);
  if(q){
    // Search stays flat: show every matching path in full so a known filename is one glance away.
    const list=pool.filter(f=>f.path.toLowerCase().includes(q));
    $('#fbCount').textContent=t('ed.filesCount',{a:list.length});
    box.innerHTML=list.length?list.map(f=>{const b=fileBadge(f.path);return `<div class="fb-row" data-rel="${esc(f.path)}" title="${esc(f.path)}"><span class="fb-ico fb-ico-${b.cls}" aria-hidden="true">${esc(b.label)}</span><span class="file-name">${esc(f.path)}</span><span class="fb-size">${edFmtBytes(f.size)}</span><button type="button" class="fb-del-btn" data-del-rel="${esc(f.path)}" title="${esc(t('cnt.delete'))}" aria-label="${esc(t('cnt.delete'))}">✕</button></div>`}).join(''):`<li class="empty"><span>${t('ed.noFiles')}</span></li>`;
  } else {
    $('#fbCount').textContent=t('ed.filesCount',{a:pool.length});
    // Defensive: if fbOpen was ever lost (edState rebuilt) or a file has an odd path, fall back
    // to the flat list instead of leaving the browser stuck on the loading placeholder.
    if(!(edState.fbOpen instanceof Set))edState.fbOpen=new Set();
    let out=[];
    try { renderTree(buildFileTree(pool),0,'',out,fbRevealPrefix); }
    catch(e){ console.error('file tree render failed, falling back to flat list:',e); out=[]; }
    fbRevealPrefix=null; // one-shot: only the render right after an expand animates
    box.innerHTML=out.length?out.join(''):(pool.length
      ? pool.map(f=>`<div class="fb-row" data-rel="${esc(f.path)}" title="${esc(f.path)}"><span class="file-name">${esc(f.path)}</span><span class="fb-size">${edFmtBytes(f.size)}</span></div>`).join('')
      : `<li class="empty"><span>${t('ed.noFiles')}</span></li>`);
  }
  box.querySelectorAll('.fb-del-btn').forEach(btn=>btn.onclick=async(e)=>{
    e.stopPropagation();
    const rel=btn.dataset.delRel;
    if(!rel)return;
    if(!await confirmDialog({title:t('cnt.delete'),body:t('ed.confirmDelete',{p:esc(rel)}),ok:t('cnt.delete'),danger:true}))return;
    const r=await window.observer.editorDelete({rel});
    if(!r||!r.ok)return toast((r&&r.error)||t('ed.notFound'),'error');
    edState.files=edState.files.filter(f=>f.path!==rel);
    renderFbList();
    toast(t('ed.deleted',{p:rel}),'success');
  });
  box.querySelectorAll('.fb-row[data-rel]').forEach(row=>row.onclick=()=>openEd(row.dataset.rel,'browser'));
  box.querySelectorAll('.fb-row[data-dir]').forEach(row=>row.onclick=()=>{
    const d=row.dataset.dir;
    if(edState.fbOpen.has(d)){edState.fbOpen.delete(d);fbRevealPrefix=null;}
    else {edState.fbOpen.add(d);fbRevealPrefix=d;}
    renderFbList();
  });
}
$$('#fbQuickChips .filter-chip').forEach(btn=>btn.onclick=()=>{
  edState.fbCat=btn.dataset.fbCat||'all';
  $$('#fbQuickChips .filter-chip').forEach(c=>c.classList.toggle('active',c===btn));
  renderFbList();
});
$('#fbNewFile')?.addEventListener('click',async()=>{
  const defPath=edState.fbCat==='datapacks'||edState.fbCat==='mcfunction'
    ?'world/datapacks/my_pack/data/my_ns/function/main.mcfunction'
    :'config/custom.yml';
  const rel=await promptDialog({title:t('ed.newFileTitle'),body:t('ed.newFileBody'),value:defPath,ok:t('ed.create')});
  if(!rel||!rel.trim())return;
  const clean=rel.trim().replace(/\\/g,'/').replace(/^\/+/,'');
  let tmpl='';
  if(clean.toLowerCase().endsWith('pack.mcmeta')) tmpl='{\n  "pack": {\n    "pack_format": 48,\n    "description": "Custom datapack"\n  }\n}\n';
  else if(clean.toLowerCase().endsWith('.mcfunction')) tmpl='# Minecraft datapack function\n';
  else if(clean.toLowerCase().endsWith('.json')) tmpl='{\n  \n}\n';
  const r=await window.observer.editorCreate({rel:clean,content:tmpl});
  if(!r||!r.ok){
    if(r&&r.error==='exists')toast(t('ed.fileExists'),'error');
    else if(r&&r.error==='notAllowed')toast(t('ed.extNotAllowed'),'error');
    else toast((r&&r.error)||t('ed.createFail'),'error');
    return;
  }
  const lr=await window.observer.editorList();
  if(lr&&lr.files)edState.files=lr.files;
  openEd(r.rel,'browser');
});
$('#edReloadDp')?.addEventListener('click',async()=>{
  if(edState.dirty){
    await saveEd();
    if(edState.dirty)return;
  }
  if(typeof command==='function'){
    command('reload');
    toast(t('ed.reloadedDp'),'success');
  }
});
$('#edBrowse').onclick=openFileBrowser;
$('#edBrowse').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openFileBrowser()}});
$('#fbBack').onclick=()=>edShow('bays');
$('#fbSearch').addEventListener('input',renderFbList);
$('#edBack').onclick=closeEd;
$('#edSave').onclick=saveEd;
$('#edFormat').onclick=formatEd;
$('#edReload').onclick=reloadEd;
$('#edReload2').onclick=reloadEd;
$('#edOverwrite').onclick=()=>{edState.conflict=true;$('#edConflict').hidden=true;saveEd()};
$('#edWrap').onclick=()=>{edState.wrap=!edState.wrap;const ta=$('#edText');ta.classList.toggle('wrap-on',edState.wrap);$('#edHl').classList.toggle('wrap-on',edState.wrap);ta.setAttribute('wrap',edState.wrap?'soft':'off');edRefreshView()};
$('#edText').addEventListener('input',()=>{edMarkDirty();edScheduleView()});
$('#edText').addEventListener('scroll',edSyncScroll);
$('#edText').addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();saveEd();return}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();edOpenFind(false);return}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='h'){e.preventDefault();edOpenFind(true);return}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='g'){e.preventDefault();edPromptGotoLine();return}
  if((e.ctrlKey||e.metaKey)&&e.key==='/'){e.preventDefault();edToggleComment();return}
  if(e.key==='Tab'){e.preventDefault();const ta=e.target,s=ta.selectionStart,en=ta.selectionEnd;ta.setRangeText('  ',s,en,'end');edMarkDirty();edScheduleView()}
});
function edGotoLine(lineNo){
  const ta=$('#edText');if(!ta||!lineNo||lineNo<1)return;
  const lines=ta.value.split('\n');
  const clamped=Math.min(Math.max(1,lineNo),lines.length);
  let pos=0;for(let i=0;i<clamped-1;i++)pos+=lines[i].length+1;
  ta.focus();
  ta.setSelectionRange(pos,pos+lines[clamped-1].length);
  const lineH=parseFloat(getComputedStyle(ta).lineHeight)||19;
  ta.scrollTop=Math.max(0,(clamped-4)*lineH);
  edSyncScroll();
}
async function edPromptGotoLine(){
  const max=($('#edText')?.value||'').split('\n').length;
  const ans=await promptDialog({title:t('ed.gotoLine'),body:t('ed.gotoLineBody',{max}),value:'1',ok:t('ed.gotoBtn')});
  const n=Number(ans);if(Number.isFinite(n)&&n>=1)edGotoLine(Math.floor(n));
}
function edToggleComment(){
  if(edState.readOnly)return;
  const ta=$('#edText');if(!ta)return;
  const ext=(edState.rel||'').split('.').pop().toLowerCase();
  const pfx=ext==='js'?'// ':'# ';
  const v=ta.value,s=ta.selectionStart,en=ta.selectionEnd;
  const lineStart=v.lastIndexOf('\n',s-1)+1;
  const lineEndIdx=v.indexOf('\n',en);
  const lineEnd=lineEndIdx<0?v.length:lineEndIdx;
  const block=v.slice(lineStart,lineEnd);
  const lines=block.split('\n');
  const allCom=lines.every(l=>l.trim()===''||l.trimStart().startsWith(pfx.trim()));
  const next=lines.map(l=>{
    if(l.trim()==='')return l;
    if(allCom)return l.replace(new RegExp('^(\\s*)'+pfx.trim().replace('/','\\/')+' ?'),'$1');
    return pfx+l;
  }).join('\n');
  ta.setRangeText(next,lineStart,lineEnd,'select');
  edMarkDirty();edScheduleView();
}
// --- Find & Replace ---
function edOpenFind(focusReplace){
  const bar=$('#edFindBar');if(!bar)return;
  bar.hidden=false;
  const fi=$('#edFindInput');
  const ta=$('#edText');
  if(ta&&ta.selectionEnd>ta.selectionStart&&ta.selectionEnd-ta.selectionStart<120){
    const sel=ta.value.slice(ta.selectionStart,ta.selectionEnd);
    if(!sel.includes('\n'))fi.value=sel;
  }
  edUpdateFindCount();
  (focusReplace?$('#edReplaceInput'):fi)?.focus();
  (focusReplace?$('#edReplaceInput'):fi)?.select();
}
function edFindMatches(){
  const q=$('#edFindInput')?.value||'';
  if(!q)return [];
  const v=($('#edText')?.value||'').toLowerCase(),lq=q.toLowerCase();
  const out=[];let i=0;
  while((i=v.indexOf(lq,i))!==-1){out.push(i);i+=lq.length}
  return out;
}
function edUpdateFindCount(){
  const c=$('#edFindCount');if(!c)return;
  const m=edFindMatches();
  c.textContent=m.length?`${m.length}`:'0';
}
function edJumpMatch(dir){
  const q=$('#edFindInput')?.value||'';const ta=$('#edText');
  const m=edFindMatches();if(!m.length||!ta)return;
  const cur=dir>0?ta.selectionEnd:ta.selectionStart-1;
  let idx=dir>0?m.findIndex(p=>p>=cur):[...m].reverse().findIndex(p=>p<=cur);
  if(idx<0)idx=dir>0?0:m.length-1;
  else if(dir<0)idx=m.length-1-idx;
  const pos=m[idx];
  ta.focus();ta.setSelectionRange(pos,pos+q.length);
  const lineNo=ta.value.slice(0,pos).split('\n').length;
  const lineH=parseFloat(getComputedStyle(ta).lineHeight)||19;
  ta.scrollTop=Math.max(0,(lineNo-4)*lineH);
  edSyncScroll();
}
$('#edFindBtn')?.addEventListener('click',()=>edOpenFind(false));
$('#edFindClose')?.addEventListener('click',()=>{$('#edFindBar').hidden=true;$('#edText')?.focus()});
$('#edFindInput')?.addEventListener('input',edUpdateFindCount);
$('#edFindInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();edJumpMatch(e.shiftKey?-1:1)}else if(e.key==='Escape'){$('#edFindBar').hidden=true;$('#edText')?.focus()}});
$('#edFindNext')?.addEventListener('click',()=>edJumpMatch(1));
$('#edFindPrev')?.addEventListener('click',()=>edJumpMatch(-1));
$('#edReplaceOne')?.addEventListener('click',()=>{
  if(edState.readOnly)return;
  const q=$('#edFindInput')?.value||'',rep=$('#edReplaceInput')?.value??'',ta=$('#edText');
  if(!q||!ta)return;
  const sel=ta.value.slice(ta.selectionStart,ta.selectionEnd);
  if(sel.toLowerCase()===q.toLowerCase()){
    ta.setRangeText(rep,ta.selectionStart,ta.selectionEnd,'end');
    edMarkDirty();edScheduleView();edUpdateFindCount();
  }
  edJumpMatch(1);
});
$('#edReplaceAll')?.addEventListener('click',()=>{
  if(edState.readOnly)return;
  const q=$('#edFindInput')?.value||'',rep=$('#edReplaceInput')?.value??'',ta=$('#edText');
  if(!q||!ta)return;
  const m=edFindMatches();if(!m.length)return;
  const re=new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi');
  ta.value=ta.value.replace(re,rep);
  edMarkDirty();edScheduleView();edUpdateFindCount();
  toast(t('ed.replacedAll',{n:m.length}),'success');
});
// --- highlight / gutter / json validity ---
function edEsc(s){return s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
function edHlJson(code){
  let out='',last=0,m;
  const re=/("(?:[^"\\]|\\.)*")(\s*:)?|\b-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\btrue\b|\bfalse\b|\bnull\b/g;
  while((m=re.exec(code))){
    out+=edEsc(code.slice(last,m.index));
    if(m[1])out+=m[2]?`<span class="tok-key">${edEsc(m[1])}</span>${edEsc(m[2])}`:`<span class="tok-str">${edEsc(m[1])}</span>`;
    else out+=`<span class="tok-num">${edEsc(m[0])}</span>`;
    last=re.lastIndex;
  }
  return out+edEsc(code.slice(last));
}
function edHlValue(v){
  const t=v.trim();
  if(/^(true|false|yes|no|on|off|null|~)$/i.test(t))return `<span class="tok-bool">${edEsc(v)}</span>`;
  if(/^-?\d+(\.\d+)?$/.test(t))return `<span class="tok-num">${edEsc(v)}</span>`;
  if(/^".*"$/.test(t)||/^'.*'$/.test(t))return `<span class="tok-str">${edEsc(v)}</span>`;
  return edEsc(v);
}
function edHlLine(code,mode){
  return code.split('\n').map(line=>{
    const t=line.trim();
    if(!t)return edEsc(line);
    if(t.startsWith('#')||t.startsWith('!'))return `<span class="tok-com">${edEsc(line)}</span>`;
    if(mode==='toml'&&/^\[[^\]]*\]$/.test(t))return `<span class="tok-sec">${edEsc(line)}</span>`;
    const kv=line.match(/^(\s*-?\s*)([^:#=\[]{1,120}?)(\s*[:=]\s*)(.*)$/);
    if(kv)return `${edEsc(kv[1])}<span class="tok-key">${edEsc(kv[2])}</span>${edEsc(kv[3])}${edHlValue(kv[4])}`;
    if(mode==='yaml'&&/^\s*-\s/.test(line)){const i=line.indexOf('-')+1;return `<span class="tok-punc">${edEsc(line.slice(0,i))}</span>${edHlValue(line.slice(i))}`}
    return edEsc(line);
  }).join('\n');
}
function edHlJs(code){
  let out='',last=0,m;
  const re=/(\/\/.*$)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(const|let|var|function|return|if|else|for|while|true|false|null|new|class|import|export|from|await|async)\b/gm;
  while((m=re.exec(code))){
    out+=edEsc(code.slice(last,m.index));
    if(m[1])out+=`<span class="tok-com">${edEsc(m[1])}</span>`;
    else if(m[2])out+=`<span class="tok-str">${edEsc(m[2])}</span>`;
    else out+=`<span class="tok-kw">${edEsc(m[3])}</span>`;
    last=re.lastIndex;
  }
  return out+edEsc(code.slice(last));
}
const MCFUNC_ROOT_CMDS=new Set(['execute','function','scoreboard','data','summon','particle','playsound','stopsound','tp','teleport','effect','tag','title','tellraw','schedule','return','setblock','fill','clone','item','attribute','damage','bossbar','gamerule','kill','give','clear','advancement','loot','spreadplayers','weather','time','say','msg','tell','w','team','trigger','forceload','worldborder','ride','rotate','tick','random','xp','experience','gamemode','difficulty','spawnpoint','setworldspawn','enchant','recipe','spectate','dialog','waypoint','playsound','place','fillbiome','jfr','perf','debug','reload']);
const MCFUNC_SUB_CMDS=new Set(['as','at','in','if','unless','store','result','success','positioned','rotated','facing','align','anchored','on','run','entity','block','blocks','score','predicate','biome','dimension','loaded','storage','bossbar','players','objectives','set','add','remove','get','merge','modify','append','prepend','insert','operation','matches','replace','with','from','to']);
function edHlMcfunction(code){
  return code.split('\n').map(line=>{
    const trimmed=line.trim();
    if(!trimmed)return edEsc(line);
    if(trimmed.startsWith('#'))return `<span class="tok-com">${edEsc(line)}</span>`;
    let out='',last=0,m;
    const re=/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\$\([a-zA-Z0-9_]+\))|(@[paersn]\b)|(#?[a-z0-9_.-]+:[a-z0-9_./-]+)|([~^]-?\d*(?:\.\d+)?|\b-?\d+(?:\.\d+)?[bslfdBSLFD]?\b)|(\b(?:true|false)\b)|(\b[a-z_][a-z0-9_]*\b)/g;
    let firstWord=true;
    if(trimmed.startsWith('$')){
      const di=line.indexOf('$');
      out+=edEsc(line.slice(0,di))+`<span class="tok-sec">$</span>`;
      last=di+1;
      re.lastIndex=last;
    }
    while((m=re.exec(line))){
      out+=edEsc(line.slice(last,m.index));
      if(m[1])out+=`<span class="tok-str">${edEsc(m[1])}</span>`;
      else if(m[2])out+=`<span class="tok-sec">${edEsc(m[2])}</span>`;
      else if(m[3])out+=`<span class="tok-sec">${edEsc(m[3])}</span>`;
      else if(m[4])out+=`<span class="tok-key">${edEsc(m[4])}</span>`;
      else if(m[5])out+=`<span class="tok-num">${edEsc(m[5])}</span>`;
      else if(m[6])out+=`<span class="tok-bool">${edEsc(m[6])}</span>`;
      else if(m[7]){
        if(firstWord&&MCFUNC_ROOT_CMDS.has(m[7]))out+=`<span class="tok-kw">${edEsc(m[7])}</span>`;
        else if(MCFUNC_SUB_CMDS.has(m[7])||MCFUNC_ROOT_CMDS.has(m[7]))out+=`<span class="tok-kw">${edEsc(m[7])}</span>`;
        else out+=edEsc(m[7]);
        firstWord=false;
      }
      last=re.lastIndex;
    }
    return out+edEsc(line.slice(last));
  }).join('\n');
}
function edHlSnbt(code){
  let out='',last=0,m;
  const re=/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')(\s*:)?|\b([a-zA-Z0-9_.-]+)(\s*:)|\b-?\d+(?:\.\d+)?[bslfdBSLFD]?\b|\b(?:true|false)\b/g;
  while((m=re.exec(code))){
    out+=edEsc(code.slice(last,m.index));
    if(m[1])out+=m[2]?`<span class="tok-key">${edEsc(m[1])}</span>${edEsc(m[2])}`:`<span class="tok-str">${edEsc(m[1])}</span>`;
    else if(m[3])out+=`<span class="tok-key">${edEsc(m[3])}</span>${edEsc(m[4])}`;
    else if(/^(true|false)$/.test(m[0]))out+=`<span class="tok-bool">${edEsc(m[0])}</span>`;
    else out+=`<span class="tok-num">${edEsc(m[0])}</span>`;
    last=re.lastIndex;
  }
  return out+edEsc(code.slice(last));
}
function edHighlightSrc(code,ext){
  if(ext==='json'||ext==='mcmeta'||ext==='json5')return edHlJson(code);
  if(ext==='mcfunction')return edHlMcfunction(code);
  if(ext==='snbt')return edHlSnbt(code);
  if(ext==='yml'||ext==='yaml')return edHlLine(code,'yaml');
  if(ext==='properties'||ext==='conf'||ext==='cfg'||ext==='ini'||ext==='lang')return edHlLine(code,'props');
  if(ext==='toml')return edHlLine(code,'toml');
  if(ext==='js')return edHlJs(code);
  return edEsc(code);
}
// 3.2.5: rAF-coalesce via the shared core helper (was a local copy — same idiom as the world map).
const edScheduleView=rafCoalesce(()=>edRefreshView());
function edRefreshView(){
  const ta=$('#edText');
  const ext=(edState.rel||'').split('.').pop().toLowerCase();
  $('#edHl').innerHTML=edHighlightSrc(ta.value,ext)+(ta.value.endsWith('\n')?'\n':'');
  const lines=ta.value===''?0:ta.value.split('\n').length;
  let g='';for(let i=1;i<=lines;i++)g+=i+'\n';
  const gu=$('#edGutter');gu.textContent=g||'1';gu.style.display=edState.wrap?'none':'';
  edSyncScroll();
  edJsonCheck();
}
function edSyncScroll(){const ta=$('#edText'),hl=$('#edHl'),gu=$('#edGutter');hl.scrollTop=ta.scrollTop;hl.scrollLeft=ta.scrollLeft;gu.scrollTop=ta.scrollTop}
let edJsonTimer=0;
function edJsonCheck(){
  const el=$('#edJsonState');if(!el)return;
  clearTimeout(edJsonTimer);
  const rel=(edState.rel||'').toLowerCase();
  const isJson=rel.endsWith('.json')||rel.endsWith('.mcmeta');
  const isToml=rel.endsWith('.toml');
  const isMcfunc=rel.endsWith('.mcfunction');
  if(!rel||(!isJson&&!isToml&&!isMcfunc)){el.hidden=true;return}
  edJsonTimer=setTimeout(async()=>{
    const v=$('#edText').value;
    edState.lastErrLine=null;
    if(isMcfunc&&window.observer&&typeof window.observer.editorValidate==='function'){
      const res=await window.observer.editorValidate({rel:edState.rel,content:v});
      if(res&&res.ok){
        const wc=(res.warnings||[]).length;
        el.textContent=wc?`⚠ MCFUNCTION · ${wc} warn`:'✓ MCFUNCTION';
        el.className=wc?'ed-json warn':'ed-json ok';
        el.title=(res.warnings||[]).map(w=>w.message).join('\n');
        edState.lastErrLine=wc?(res.warnings[0]?.line||null):null;
        el.hidden=false;
      }else if(res){
        const err=(res.errors||[])[0];
        edState.lastErrLine=err?.line||null;
        el.textContent=`✗ MCFUNCTION${err?.line?` · L${err.line}`:''}`;
        el.className='ed-json bad';
        el.title=(res.errors||[]).map(e=>e.message).join('\n');
        el.hidden=false;
      }
      return;
    }
    if(isJson){
      try{JSON.parse(v);el.textContent=rel.endsWith('.mcmeta')?'✓ MCMETA':'✓ JSON';el.className='ed-json ok';el.title='';el.hidden=false}
      catch(e){
        let line='?';
        const pm=/position (\d+)/.exec(e.message);
        const lm=/line (\d+)/.exec(e.message);
        if(lm)line=lm[1];else if(pm)line=v.slice(0,+pm[1]).split('\n').length;
        edState.lastErrLine=Number(line)||null;
        el.textContent=`✗ JSON · L${line}`;el.className='ed-json bad';el.title=e.message;el.hidden=false;
      }
    }else if(isToml){
      const lines=v.split(/\r?\n/);
      let badLine=null;
      for(let i=0;i<lines.length;i++){
        const raw=lines[i].trim();
        if(!raw||raw.startsWith('#'))continue;
        if(/^\[\[?[a-zA-Z0-9_.-]+(\.[a-zA-Z0-9_.-]+)*\]\]?$/.test(raw))continue;
        if(/^[a-zA-Z0-9_.-]+\s*=\s*.+$/.test(raw))continue;
        badLine=i+1;break;
      }
      if(!badLine){el.textContent='✓ TOML';el.className='ed-json ok';el.title='';el.hidden=false}
      else{edState.lastErrLine=badLine;el.textContent=`✗ TOML · L${badLine}`;el.className='ed-json bad';el.title='';el.hidden=false}
    }
  },280);
}
$('#edJsonState')?.addEventListener('click',()=>{if(edState.lastErrLine)edGotoLine(edState.lastErrLine)});
// external-change watcher: auto-reload when clean, conflict banner when dirty. Lives with the
// editor that owns edState/openEd (was misplaced at the end of 02-worldmap.js).
window.observer.onEditorExternal(r=>{
  if($('#fileEditor').hidden||!edState.rel)return;
  if(r.mtime===edState.mtime)return;
  if(!edState.dirty){openEd(edState.rel,edState.from).then(()=>toast(t('ed.reloadedExternal')))}
  else{edState.conflict=true;$('#edConflict').hidden=false}
});
