// js/06-properties.js — split from app.js (lines 926-998); classic script, load in numeric order.
// Properties tab: server.properties / pumpkin.toml / server.toml / velocity.toml editors.
function isProxyServer(){
  const f=state.files||{};
  return /velocity/i.test(f.jar||'')||f.target?.software==='velocity'||f.configFile==='velocity.toml';
}
function activeConfigFileName(){
  const f=state.files||{};
  if(f.configFile)return f.configFile;
  if(isProxyServer())return 'velocity.toml';
  if(f.target?.software==='pumpkin'||f.hasPumpkinConfig||/pumpkin/i.test(f.nativeBinary||''))return 'pumpkin.toml';
  if(f.target?.software==='horizon'||f.hasHorizonConfig||/horizon/i.test(f.nativeBinary||''))return 'server.toml';
  return 'server.properties';
}
let propViewMode='visual';
function isRawPropMode(){return isProxyServer()||propViewMode==='raw'}

// v5.3.1 / v10.1: labels + hints are i18n keys ('prop.<name>.l' / 'prop.<name>.h'), resolved through
// t() at render time. Written as LITERALS so tests/i18n.test.js sees every key as used.
const PROPERTY_META={
  'motd':{l:'prop.motd.l',h:'prop.motd.h',g:'gameplay'},
  'max-players':{l:'prop.max-players.l',h:'prop.max-players.h',g:'gameplay'},
  'difficulty':{l:'prop.difficulty.l',h:'prop.difficulty.h',g:'gameplay'},
  'gamemode':{l:'prop.gamemode.l',h:'prop.gamemode.h',g:'gameplay'},
  'hardcore':{l:'prop.hardcore.l',h:'prop.hardcore.h',g:'gameplay'},
  'pvp':{l:'prop.pvp.l',h:'prop.pvp.h',g:'gameplay'},
  'force-gamemode':{l:'prop.force-gamemode.l',h:'prop.force-gamemode.h',g:'gameplay'},
  'allow-flight':{l:'prop.allow-flight.l',h:'prop.allow-flight.h',g:'gameplay'},
  'spawn-monsters':{l:'prop.spawn-monsters.l',h:'prop.spawn-monsters.h',g:'gameplay'},
  'spawn-animals':{l:'prop.spawn-animals.l',h:'prop.spawn-animals.h',g:'gameplay'},
  'spawn-npcs':{l:'prop.spawn-npcs.l',h:'prop.spawn-npcs.h',g:'gameplay'},
  'allow-nether':{l:'prop.allow-nether.l',h:'prop.allow-nether.h',g:'gameplay'},
  'allow-end':{l:'prop.allow-end.l',h:'prop.allow-end.h',g:'gameplay'},
  'player-idle-timeout':{l:'prop.player-idle-timeout.l',h:'prop.player-idle-timeout.h',g:'gameplay'},
  'level-name':{l:'prop.level-name.l',h:'prop.level-name.h',g:'world'},
  'level-seed':{l:'prop.level-seed.l',h:'prop.level-seed.h',g:'world'},
  'level-type':{l:'prop.level-type.l',h:'prop.level-type.h',g:'world'},
  'generate-structures':{l:'prop.generate-structures.l',h:'prop.generate-structures.h',g:'world'},
  'generator-settings':{l:'prop.generator-settings.l',h:'prop.generator-settings.h',g:'world'},
  'spawn-protection':{l:'prop.spawn-protection.l',h:'prop.spawn-protection.h',g:'world'},
  'max-world-size':{l:'prop.max-world-size.l',h:'prop.max-world-size.h',g:'world'},
  'view-distance':{l:'prop.view-distance.l',h:'prop.view-distance.h',g:'world'},
  'simulation-distance':{l:'prop.simulation-distance.l',h:'prop.simulation-distance.h',g:'world'},
  'entity-broadcast-range-percentage':{l:'prop.entity-broadcast-range-percentage.l',h:'prop.entity-broadcast-range-percentage.h',g:'world'},
  'max-tick-time':{l:'prop.max-tick-time.l',h:'prop.max-tick-time.h',g:'network'},
  'server-port':{l:'prop.server-port.l',h:'prop.server-port.h',g:'network'},
  'server-ip':{l:'prop.server-ip.l',h:'prop.server-ip.h',g:'network'},
  'network-compression-threshold':{l:'prop.network-compression-threshold.l',h:'prop.network-compression-threshold.h',g:'network'},
  'use-native-transport':{l:'prop.use-native-transport.l',h:'prop.use-native-transport.h',g:'network'},
  'prevent-proxy-connections':{l:'prop.prevent-proxy-connections.l',h:'prop.prevent-proxy-connections.h',g:'network'},
  'enable-jmx-monitoring':{l:'prop.enable-jmx-monitoring.l',h:'prop.enable-jmx-monitoring.h',g:'network'},
  'online-mode':{l:'prop.online-mode.l',h:'prop.online-mode.h',g:'security'},
  'white-list':{l:'prop.white-list.l',h:'prop.white-list.h',g:'security'},
  'enforce-whitelist':{l:'prop.enforce-whitelist.l',h:'prop.enforce-whitelist.h',g:'security'},
  'op-permission-level':{l:'prop.op-permission-level.l',h:'prop.op-permission-level.h',g:'security'},
  'function-permission-level':{l:'prop.function-permission-level.l',h:'prop.function-permission-level.h',g:'security'},
  'enable-command-block':{l:'prop.enable-command-block.l',h:'',g:'security'},
  'enable-rcon':{l:'prop.enable-rcon.l',h:'prop.enable-rcon.h',g:'security'},
  'rcon.port':{l:'prop.rcon.port.l',h:'',g:'security'},
  'rcon.password':{l:'prop.rcon.password.l',h:'',g:'security'},
  'broadcast-console-to-ops':{l:'prop.broadcast-console-to-ops.l',h:'',g:'security'},
  'broadcast-rcon-to-ops':{l:'prop.broadcast-rcon-to-ops.l',h:'',g:'security'},
  'enable-query':{l:'prop.enable-query.l',h:'prop.enable-query.h',g:'security'},
  'query.port':{l:'prop.query.port.l',h:'',g:'security'},
  'resource-pack':{l:'prop.resource-pack.l',h:'',g:'security'},
  'resource-pack-sha1':{l:'prop.resource-pack-sha1.l',h:'',g:'security'},
  'resource-pack-prompt':{l:'prop.resource-pack-prompt.l',h:'',g:'security'},
  'require-resource-pack':{l:'prop.require-resource-pack.l',h:'prop.require-resource-pack.h',g:'security'},
  // Native PumpkinMC settings (pumpkin.toml)
  'pumpkin.tps':{l:'prop.pumpkin-tps.l',h:'prop.pumpkin-tps.h',g:'engine'},
  'pumpkin.autosave-ticks':{l:'prop.pumpkin-autosave.l',h:'prop.pumpkin-autosave.h',g:'engine'},
  'pumpkin.chunk-format':{l:'prop.pumpkin-chunk.l',h:'prop.pumpkin-chunk.h',g:'engine'},
  'pumpkin.encryption':{l:'prop.pumpkin-encryption.l',h:'prop.pumpkin-encryption.h',g:'engine'},
  'pumpkin.compression-enabled':{l:'prop.pumpkin-compression.l',h:'prop.pumpkin-compression.h',g:'engine'},
  'pumpkin.bedrock-enabled':{l:'prop.pumpkin-bedrock.l',h:'prop.pumpkin-bedrock.h',g:'engine'},
  'pumpkin.bedrock-port':{l:'prop.pumpkin-bedrock-port.l',h:'prop.pumpkin-bedrock-port.h',g:'engine'},
  // Native Horizon settings (server.toml)
  'horizon.restart-on-crash':{l:'prop.horizon-restart.l',h:'prop.horizon-restart.h',g:'engine'},
  'horizon.backups-every':{l:'prop.horizon-backups-every.l',h:'prop.horizon-backups-every.h',g:'engine'},
  'horizon.backups-keep':{l:'prop.horizon-backups-keep.l',h:'prop.horizon-backups-keep.h',g:'engine'},
  'horizon.panel-allow-public':{l:'prop.horizon-panel-public.l',h:'prop.horizon-panel-public.h',g:'engine'},
};
const PROPERTY_GROUPS=[
  {id:'gameplay',i18n:'prop.group.gameplay'},
  {id:'world',i18n:'prop.group.world'},
  {id:'network',i18n:'prop.group.network'},
  {id:'security',i18n:'prop.group.security'},
  {id:'engine',i18n:'prop.group.engine'},
];
const PROP_ENUMS={
  difficulty:['peaceful','easy','normal','hard'],
  gamemode:['survival','creative','adventure','spectator'],
  'level-type':['minecraft:normal','minecraft:flat','minecraft:large_biomes','minecraft:amplified','minecraft:single_biome_surface'],
  'op-permission-level':['0','1','2','3','4'],
  'function-permission-level':['1','2','3','4'],
  'pumpkin.chunk-format':['anvil','linear'],
};
const PROP_BOOLEANS=new Set([
  'hardcore','pvp','force-gamemode','allow-flight','spawn-monsters','spawn-animals','spawn-npcs',
  'allow-nether','allow-end','generate-structures','use-native-transport','prevent-proxy-connections',
  'enable-jmx-monitoring','online-mode','white-list','enforce-whitelist','enable-command-block',
  'enable-rcon','broadcast-console-to-ops','broadcast-rcon-to-ops','enable-query','require-resource-pack',
  'pumpkin.encryption','pumpkin.compression-enabled','pumpkin.bedrock-enabled',
  'horizon.restart-on-crash','horizon.panel-allow-public',
]);
const PROP_SECRETS=new Set(['rcon.password']);

function propRow(k,v){
  const meta=PROPERTY_META[k];
  const val=String(v??'');
  const isBool=val==='true'||val==='false'||(PROP_BOOLEANS.has(k)&&val==='');
  const isSecret=PROP_SECRETS.has(k);
  const label=meta?.l?t(meta.l):k, hint=meta?.h?t(meta.h):'';
  const search=esc(label+' '+k+' '+hint), title=esc(hint||k);
  let ctl;
  if(isBool)ctl=`<span class="prop-ctl"><label class="switch"><input type="checkbox" data-property="${esc(k)}" aria-label="${esc(label)}" ${val==='true'?'checked':''}><span class="slider"></span></label></span>`;
  else if(PROP_ENUMS[k])ctl=`<span class="prop-ctl"><select class="ol-select" data-property="${esc(k)}" aria-label="${esc(label)}">${(PROP_ENUMS[k].includes(val)?PROP_ENUMS[k]:[...PROP_ENUMS[k],val]).map(o=>`<option ${o===val?'selected':''}>${esc(o)}</option>`).join('')}</select></span>`;
  else if(isSecret)ctl=`<span class="prop-ctl prop-secret-wrap"><input type="password" autocomplete="new-password" data-property="${esc(k)}" value="${esc(val)}" aria-label="${esc(label)}" placeholder="${esc(hint)}" spellcheck="false"><button type="button" class="prop-secret-toggle" data-secret-toggle aria-pressed="false" title="${esc(t('prop.showSecret'))}" aria-label="${esc(t('prop.showSecret'))}">👁</button></span>`;
  else ctl=`<span class="prop-ctl"><input data-property="${esc(k)}" value="${esc(val)}" aria-label="${esc(label)}" placeholder="${esc(hint)}" spellcheck="false"></span>`;
  const preview=k==='motd'?`<div class="motd-palette" data-motd-palette><button type="button" class="motd-chip" data-motd-code="§0" title="Black (§0)" style="background:#000000"></button><button type="button" class="motd-chip" data-motd-code="§1" title="Dark Blue (§1)" style="background:#0000AA"></button><button type="button" class="motd-chip" data-motd-code="§2" title="Dark Green (§2)" style="background:#00AA00"></button><button type="button" class="motd-chip" data-motd-code="§3" title="Dark Aqua (§3)" style="background:#00AAAA"></button><button type="button" class="motd-chip" data-motd-code="§4" title="Dark Red (§4)" style="background:#AA0000"></button><button type="button" class="motd-chip" data-motd-code="§5" title="Dark Purple (§5)" style="background:#AA00AA"></button><button type="button" class="motd-chip" data-motd-code="§6" title="Gold (§6)" style="background:#FFAA00"></button><button type="button" class="motd-chip" data-motd-code="§7" title="Gray (§7)" style="background:#AAAAAA"></button><button type="button" class="motd-chip" data-motd-code="§8" title="Dark Gray (§8)" style="background:#555555"></button><button type="button" class="motd-chip" data-motd-code="§9" title="Blue (§9)" style="background:#5555FF"></button><button type="button" class="motd-chip" data-motd-code="§a" title="Green (§a)" style="background:#55FF55"></button><button type="button" class="motd-chip" data-motd-code="§b" title="Aqua (§b)" style="background:#55FFFF"></button><button type="button" class="motd-chip" data-motd-code="§c" title="Red (§c)" style="background:#FF5555"></button><button type="button" class="motd-chip" data-motd-code="§d" title="Light Purple (§d)" style="background:#FF55FF"></button><button type="button" class="motd-chip" data-motd-code="§e" title="Yellow (§e)" style="background:#FFFF55"></button><button type="button" class="motd-chip" data-motd-code="§f" title="White (§f)" style="background:#FFFFFF"></button><span class="motd-palette-sep"></span><button type="button" class="motd-chip fmt" data-motd-code="§l" title="Bold (§l)" style="font-weight:bold">B</button><button type="button" class="motd-chip fmt" data-motd-code="§o" title="Italic (§o)" style="font-style:italic">I</button><button type="button" class="motd-chip fmt" data-motd-code="§n" title="Underline (§n)" style="text-decoration:underline">U</button><button type="button" class="motd-chip fmt" data-motd-code="§r" title="Reset (§r)">✕</button></div><span class="prop-motd-preview" data-motd-preview>${renderMotdPreview(val)}</span>`:'';
  return `<div data-prop-row data-prop-key="${esc(k)}" data-prop-search="${search}" title="${title}" class="prop-row${isBool?' is-bool':''}"><span class="prop-label" data-prop-label="${esc(label)}" data-prop-key-text="${esc(k)}"><span class="prop-name">${esc(label)}</span><small class="prop-key">${esc(k)}</small>${hint?`<small class="prop-desc">${esc(hint)}</small>`:''}</span><span class="prop-ctl-wrap">${ctl}<button type="button" class="prop-revert-btn" data-prop-revert="${esc(k)}" hidden title="${esc(t('prop.revertField'))}" aria-label="${esc(t('prop.revertField'))}">↺</button></span><span class="prop-err" data-prop-err hidden></span>${preview}</div>`;
}

// 5.4.0 / v10.1: unsaved-changes tracking + per-field baseline map.
let _propsBaseline=null;
let _propsBaselineMap={};
let _rawBaseline='';
function readPropsFormMap(){
  const o={};
  $$('[data-property]').forEach(input=>{o[input.dataset.property]=input.type==='checkbox'?(input.checked?'true':'false'):input.value.trim()});
  return o;
}
function getPropDiffKeys(){
  if(isRawPropMode())return [];
  const cur=readPropsFormMap();
  const changed=[];
  for(const k of Object.keys(cur)){
    if(cur[k]!==(_propsBaselineMap[k]??''))changed.push(k);
  }
  return changed;
}
function snapshotPropsForm(){
  if(isRawPropMode())return $('#propertiesRaw')?.value??'';
  return JSON.stringify(readPropsFormMap());
}
function capturePropsBaseline(){
  try{
    _propsBaseline=snapshotPropsForm();
    if(isRawPropMode()) _rawBaseline=$('#propertiesRaw')?.value??'';
    else _propsBaselineMap=readPropsFormMap();
  }catch{_propsBaseline=null;_propsBaselineMap={};_rawBaseline='';}
}
function syncPropModeUI(){
  const proxy=isProxyServer();
  const raw=isRawPropMode();
  const cfgName=activeConfigFileName();
  const badge=$('#propConfigFileBadge');if(badge)badge.textContent=cfgName;
  const seg=$('#propModeSeg');
  if(seg){
    seg.hidden=proxy;
    seg.querySelectorAll('[data-prop-mode]').forEach(b=>{
      const on=(b.dataset.propMode===(raw?'raw':'visual'));
      b.classList.toggle('active',on);
      b.setAttribute('aria-selected',on?'true':'false');
    });
  }
  const grid=$('#propertiesGrid');if(grid)grid.hidden=raw;
  const rawEl=$('#propertiesRaw');if(rawEl)rawEl.hidden=!raw;
  const rawHead=$('#proxyRawHead');if(rawHead)rawHead.hidden=!raw;
  const rawTitle=$('#propRawTitle');if(rawTitle)rawTitle.textContent=proxy?t('prx.rawTitle'):t('prop.rawTitle',{f:cfgName});
  const rawSub=$('#propRawSub');if(rawSub)rawSub.textContent=proxy?t('prx.rawSub'):t('prop.rawSub',{f:cfgName});
  const prxPanel=$('#proxyServersPanel');if(prxPanel)prxPanel.hidden=!proxy;
  const tb=$('#propToolbar');if(tb)tb.hidden=raw;
  const noRes=$('#propertiesNoResults');if(noRes&&raw)noRes.hidden=true;
  const saveBtn=$('#saveProperties');if(saveBtn)saveBtn.textContent=proxy?'Save velocity.toml':t('prop.apply');
  const hint=$('#propertiesHint');if(hint)hint.textContent=proxy?t('prop.proxySub'):t('prop.subFile',{f:cfgName});
  const runBanner=$('#propRunningNotice');if(runBanner)runBanner.hidden=!state.running;
}
function renderProperties(props){
  const keys=Object.keys(props||{});
  const byGroup={};PROPERTY_GROUPS.forEach(g=>byGroup[g.id]=[]);const advanced=[];
  keys.forEach(k=>{const meta=PROPERTY_META[k];if(meta)byGroup[meta.g].push(k);else advanced.push(k)});
  const engChip=$('#propEngineChip');if(engChip)engChip.hidden=byGroup.engine.length===0;
  const advChip=$('#propAdvancedChip');if(advChip)advChip.hidden=advanced.length===0;
  if(typeof propGroupFilter!=='undefined'){
    if((propGroupFilter==='engine'&&byGroup.engine.length===0)||(propGroupFilter==='advanced'&&advanced.length===0)){
      propGroupFilter='all';
      $$('[data-prop-filter]').forEach(x=>{const on=x.dataset.propFilter==='all';x.classList.toggle('active',on);x.setAttribute('aria-pressed',on?'true':'false')});
    }
  }
  const group=(id,label,arr,advancedG)=>arr.length?`<details class="prop-group${advancedG?' prop-advanced':''}" data-group-id="${id}" ${advancedG?'':'open'}><summary>${esc(label)}<span class="prop-count">${arr.length}</span><i class="prop-chevron">▸</i></summary><div class="properties-grid">${arr.map(k=>propRow(k,props[k])).join('')}</div></details>`:'';
  $('#propertiesGrid').innerHTML=PROPERTY_GROUPS.map(g=>group(g.id,t(g.i18n),byGroup[g.id])).join('')+group('advanced',t('prop.advanced'),advanced,true);
  // Enhance <select class="ol-select"> into animated dropdowns (keep exact call for motion-lite test).
  if(window.enhanceAllSelects)try{window.enhanceAllSelects($('#propertiesGrid'))}catch{}
  capturePropsBaseline();
  if(typeof updatePropsDirty==='function')updatePropsDirty();
  if(typeof applyPropFilters==='function')applyPropFilters();
  if(typeof syncPropFoldBtn==='function')syncPropFoldBtn();
}
async function renderProxyServers(){
  const box=$('#proxyServersList');if(!box)return;
  try{
    const r=await window.observer.proxyServerGet();
    if(!r||!r.ok){box.innerHTML='';return}
    const entries=Object.entries(r.servers||{});
    const trySet=new Set(r.try||[]);
    const emptyEl=$('#proxyServersEmpty');if(emptyEl)emptyEl.hidden=entries.length>0;
    if(!entries.length){box.innerHTML='';return}
    box.innerHTML=entries.map(([name,addr])=>`<div class="proxy-srv-row"><b>${esc(name)}</b><code>${esc(addr)}</code>${trySet.has(name)?'<span class="badge">try</span>':''}<button type="button" class="btn sm danger-ghost" data-proxy-rm="${esc(name)}">${esc(t('wld.delete'))}</button></div>`).join('');
    box.querySelectorAll('[data-proxy-rm]').forEach(b=>b.onclick=async()=>{
      const rm=await window.observer.proxyServerRemove({name:b.dataset.proxyRm});
      if(!rm||!rm.ok)return toast((rm&&rm.error)||'Failed','error');
      await refreshProxyProperties();
    });
  }catch{box.innerHTML=''}
}
async function refreshRawProperties(){
  const r=await window.observer.readRawProperties();
  if(r&&r.ok){
    const rawEl=$('#propertiesRaw');
    if(rawEl)rawEl.value=r.content||'';
    capturePropsBaseline();
    if(typeof updatePropsDirty==='function')updatePropsDirty();
  }
}
async function refreshProxyProperties(){
  await refreshRawProperties();
  if(isProxyServer())await renderProxyServers();
}
