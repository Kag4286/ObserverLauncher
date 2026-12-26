// js/03-players.js — split from app.js (lines 539-703); classic script, load in numeric order.
// Players tab: roster, badges, inspector, OP/whitelist/ban.
// TEXT-ONLY item display — no textures, just readable labels. Keeps the same IDs so save logic is untouched.
function itemLabel(id){
  const raw=String(id||'');
  if(!raw)return t('ply.unknownItem');
  const isVanilla=!raw.includes(':')||raw.startsWith('minecraft:');
  if(!isVanilla){
    const i=raw.indexOf(':');
    const ns=raw.slice(0,i);
    const nm=raw.slice(i+1);
    return (ns+' '+nm).replace(/[_.]/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  }
  return raw.replace(/^minecraft:/,'').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())||t('ply.unknownItem');
}
// Durability bar colour follows the game's own convention: green -> yellow -> red.
function durColor(d){const r=d.remaining/d.max;return r>0.5?'var(--success)':r>0.25?'#e2b93b':'#e05a4a'}
const ROMAN=['','I','II','III','IV','V','VI','VII','VIII','IX','X'];
const romanNum=n=>ROMAN[n]||String(n);
// Hover text: real item name (or the anvil name), enchantments in roman numerals, remaining
// durability, and the raw id so a mod item can be looked up.
function itemTooltip(x,label){
  const lines=[label];
  if(x.customName&&x.customName!==label)lines.push(itemLabel(x.id));
  for(const e of x.enchantments||[])lines.push(`✨ ${itemLabel(e.id)} ${romanNum(e.level)}`);
  for(const e of x.storedEnchantments||[])lines.push(`✨ ${itemLabel(e.id)} ${romanNum(e.level)}`);
  if(x.durability)lines.push(`Durability: ${x.durability.remaining} / ${x.durability.max}`);
  if(Array.isArray(x.contents)&&x.contents.length)lines.push(t('pd.containerContents',{n:x.contents.length}));
  lines.push(`×${x.count} · ${x.id}`);
  return esc(lines.join('\n'));
}
function itemTooltipSpec(x,label){
  const enchs=[...(x.enchantments||[]),...(x.storedEnchantments||[])]
    .map(e=>`✨ ${itemLabel(e.id)} ${romanNum(e.level)}`);
  const spec={title:String(label||''),count:x.count,id:x.id};
  if(x.customName&&x.customName!==label) spec.sub=itemLabel(x.id);
  if(enchs.length) spec.enchs=enchs;
  if(Array.isArray(x.contents)&&x.contents.length){
    spec.sub=(spec.sub?spec.sub+' · ':'')+t('pd.containerContents',{n:x.contents.length});
  }
  if(x.durability){
    const pct=Math.round(x.durability.remaining/x.durability.max*100);
    spec.dur={remaining:x.durability.remaining,max:x.durability.max,pct,col:durColor(x.durability)};
  }
  return JSON.stringify(spec);
}
// ONE place decides which tex:// URL an item id maps to. The inventory grid used to carry this
// logic inline while the equipment row did not, so a mod item worn as armor fell through to the
// initials badge even though the mod jar had the texture. Both call this now.
let iconEpoch = 0;
function itemIconUrl(idOrItem){
  const s=typeof idOrItem==='object'&&idOrItem?String(idOrItem.itemModel||idOrItem.id||''):String(idOrItem||'');
  if(!s) return null;
  const q=iconEpoch?`?e=${iconEpoch}`:'';
  const vanilla=!s.includes(':')||s.startsWith('minecraft:');
  if(vanilla){
    const idNoPrefix=s.replace(/^minecraft:/,'').replace(/[^a-z0-9_]/g, '');
    return `tex://auto/item/${idNoPrefix}.png${q}`;
  }
  // tex:// path segments cannot hold a slash, so pack `<namespace>~<name>` and split it in main.
  // The tilde is not valid in a resource location, so it can never collide with an underscore
  // that lives inside either the namespace or the item name (cofh_core_wrench).
  const [ns, ...rest]=s.split(':');
  const nm=rest.join(':').replace(/\.png$/,'');
  return (ns&&nm)?`tex://auto/itemmod/${encodeURIComponent(ns)}~${encodeURIComponent(nm)}.png${q}`:null;
}
function getInitials(label){
  const words=String(label||'').trim().split(/\s+/).filter(Boolean);
  if(words.length>=2) return (words[0][0]+words[1][0]).toUpperCase();
  return (String(label||'').replace(/[^A-Za-z0-9]/g,'').slice(0,2)||'?').toUpperCase();
}
// tex:// answers a cache miss with a 1x1 transparent PNG and HTTP 200, so onerror never fires.
// Detect that placeholder in onload and swap in the readable label instead of a blank cell.
const isoBlockCache = new Map();

function isBlockItem(id) {
  if (!id || typeof id !== 'string') return false;
  const name = id.includes(':') ? id.split(':')[1] : id;
  if (/(?:_ingot|_nugget|_sword|_pickaxe|_axe|_shovel|_hoe|_spear|_helmet|_chestplate|_leggings|_boots|_horse_armor|_nautilus_armor|_wolf_armor|_harness|_cushion|_shelf|straw_bed|_bucket|_bottle|_potion|_stew|_soup|_dust|_shard|_seeds?|_egg|_spawn_egg|_disc|_rod|_arrow|_apple|_bow|_book|_fish|_meat)$/.test(name)) return false;
  if (/^(?:redstone|glowstone_dust|clay_ball|amethyst_shard|prismarine_shard|prismarine_crystals|honeycomb|brick|nether_brick|stick|string|feather|flint|coal|charcoal|diamond|emerald|iron_nugget|gold_nugget|copper_ingot|iron_ingot|gold_ingot|netherite_ingot|netherite_scrap|slime_ball|ender_pearl|eye_of_ender|blaze_powder|ghast_tear|magma_cream|sugar|paper|book|name_tag|lead|saddle|compass|clock|bread|cookie)$/.test(name)) return false;
  if (/(?:sapling|flower|tulip|rose|orchid|daisy|allium|dandelion|poppy|lily_pad|sugar_cane|bamboo|cactus|torch|lantern|rail|lever|tripwire_hook|door|trapdoor|carpet|bed|sign|banner|chain|cauldron|hopper|bell|brewing_stand)$/.test(name)) return false;
  if (/(?:^anvil|_anvil)$/.test(name)) return true;
  if (/(?:_block|_ore|_log|_wood|_stem|_hyphae|_planks|_bricks|_leaves|_wool|_terracotta|_concrete(?:_powder)?|_pillar|_crate|_casing|_cobblestone|_stone|waystone)$/.test(name)) return true;
  return /^(?:stone|cobblestone|mossy_cobblestone|smooth_stone|deepslate|cobbled_deepslate|polished_deepslate|blackstone|polished_blackstone|granite|polished_granite|diorite|polished_diorite|andesite|polished_andesite|dirt|coarse_dirt|rooted_dirt|podzol|mycelium|mud|packed_mud|sand|red_sand|gravel|clay|sandstone|red_sandstone|bedrock|obsidian|crying_obsidian|tnt|crafting_table|furnace|smoker|blast_furnace|dispenser|dropper|observer|sponge|wet_sponge|glowstone|sea_lantern|shroomlight|netherrack|soul_sand|soul_soil|basalt|smooth_basalt|end_stone|ice|packed_ice|blue_ice|sculk|sculk_catalyst|bookshelf|chiseled_bookshelf|beehive|bee_nest|prismarine|dark_prismarine|calcite|tuff|lodestone|target|respawn_anchor|grass_block|hay_block|melon|carved_pumpkin|jack_o_lantern|loom|smithing_table|cartography_table|fletching_table|stonecutter|jukebox|note_block|composter|barrel|ancient_debris)$/.test(name);
}

function drawCubeFace(ctx, img, poly, matrix, tint) {
  const w = img.naturalWidth || 16;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(poly[0], poly[1]);
    for (let i = 2; i < poly.length; i += 2) ctx.lineTo(poly[i], poly[i + 1]);
    ctx.closePath();
  };
  ctx.save();
  path();
  ctx.clip();
  ctx.transform(...matrix);
  ctx.drawImage(img, 0, 0, w, w, 0, 0, w, w);
  if (tint) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    path();
    ctx.fillStyle = tint;
    ctx.fill();
  }
  ctx.restore();
}

function createIsoCanvas(size = 32) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function renderIsometricBlock(img) {
  const { canvas, ctx } = createIsoCanvas(64);
  if (!ctx) return null;
  const w = img.naturalWidth || 16;
  drawCubeFace(ctx, img, [32, 6, 56, 18, 32, 30, 8, 18], [24 / w, 12 / w, -24 / w, 12 / w, 32, 6], null);
  drawCubeFace(ctx, img, [8, 18, 32, 30, 32, 56, 8, 44], [24 / w, 12 / w, 0, 26 / w, 8, 18], 'rgba(0,0,0,0.16)');
  drawCubeFace(ctx, img, [32, 30, 56, 18, 56, 44, 32, 56], [24 / w, -12 / w, 0, 26 / w, 32, 30], 'rgba(0,0,0,0.36)');
  return canvas.toDataURL();
}

function renderIsometricAnvil(id) {
  const { canvas, ctx } = createIsoCanvas(32);
  if (!ctx) return null;
  ctx.fillStyle = '#4a4a4a';
  ctx.beginPath(); ctx.moveTo(16, 17); ctx.lineTo(25, 21.5); ctx.lineTo(16, 26); ctx.lineTo(7, 21.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3a3a3a';
  ctx.beginPath(); ctx.moveTo(7, 21.5); ctx.lineTo(16, 26); ctx.lineTo(16, 29); ctx.lineTo(7, 24.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2b2b2b';
  ctx.beginPath(); ctx.moveTo(16, 26); ctx.lineTo(25, 21.5); ctx.lineTo(25, 24.5); ctx.lineTo(16, 29); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#343434';
  ctx.beginPath(); ctx.moveTo(13, 16.5); ctx.lineTo(16, 18); ctx.lineTo(16, 23); ctx.lineTo(13, 21.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#262626';
  ctx.beginPath(); ctx.moveTo(16, 18); ctx.lineTo(19, 16.5); ctx.lineTo(19, 21.5); ctx.lineTo(16, 23); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#424242';
  ctx.beginPath(); ctx.moveTo(4, 9); ctx.lineTo(16, 15); ctx.lineTo(16, 20); ctx.lineTo(4, 14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2c2c2c';
  ctx.beginPath(); ctx.moveTo(16, 15); ctx.lineTo(29, 8.5); ctx.lineTo(29, 12); ctx.lineTo(20, 16.5); ctx.lineTo(16, 20); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a5a5a';
  ctx.beginPath(); ctx.moveTo(16, 3); ctx.lineTo(29, 8.5); ctx.lineTo(16, 15); ctx.lineTo(4, 9); ctx.closePath(); ctx.fill();
  if (id && id.includes('chipped')) {
    ctx.strokeStyle = '#222222'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(14, 8); ctx.lineTo(18, 10); ctx.lineTo(16, 12); ctx.stroke();
  } else if (id && id.includes('damaged')) {
    ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(12, 7); ctx.lineTo(17, 10); ctx.lineTo(15, 13);
    ctx.moveTo(20, 8); ctx.lineTo(24, 10); ctx.stroke();
  }
  return canvas.toDataURL();
}

function cropAnimatedSpriteIfNeeded(img) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return false;
  if (img.naturalHeight > img.naturalWidth && img.naturalHeight % img.naturalWidth === 0 && !img.dataset.frameCropped) {
    try {
      const w = img.naturalWidth;
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = w;
      const cx = cv.getContext('2d');
      if (cx) {
        cx.imageSmoothingEnabled = false;
        cx.drawImage(img, 0, 0, w, w, 0, 0, w, w);
        img.dataset.frameCropped = '1';
        img.src = cv.toDataURL();
        return true;
      }
    } catch (_) {}
  }
  return false;
}

function isSolidBlockTile(img) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return false;
  if (img.naturalWidth !== img.naturalHeight) return false;
  try {
    const { canvas, ctx } = createIsoCanvas(16);
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 16, 16);
    const idata = ctx.getImageData(0, 0, 16, 16).data;
    const cornerIndices = [0, 15 * 4, (15 * 16) * 4, (15 * 16 + 15) * 4];
    for (const idx of cornerIndices) {
      if (idata[idx + 3] < 200) return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

function isPreRenderedIcon(img) {
  return !isSolidBlockTile(img);
}

function applyIsometricBlockIfNeeded(img) {
  if (!img || img.dataset.iso === '1' || !isBlockItem(img.dataset.id)) return;
  // Pre-rendered in-game inventory assets (e.g. 256x256 from Owen1212055/mc-assets) are already
  // authentic 3D renders; never distort or re-cube them.
  if ((img.naturalWidth || 0) >= 64) {
    img.dataset.iso = '1';
    return;
  }
  try {
    const origSrc = img.src;
    const cached = isoBlockCache.get(origSrc);
    if (cached) {
      img.dataset.iso = '1';
      img.src = cached;
      return;
    }
    const id = img.dataset.id;
    const isAnvil = id && (id.includes('anvil') || id.endsWith('anvil'));
    if (!isAnvil && !isSolidBlockTile(img)) {
      img.dataset.iso = '1';
      return;
    }
    const dataUrl = isAnvil ? renderIsometricAnvil(id) : renderIsometricBlock(img);
    if (dataUrl) {
      lruSet(isoBlockCache, origSrc, dataUrl, 256);
      img.dataset.iso = '1';
      img.src = dataUrl;
    }
  } catch (_) {}
}

function scanAndApplyIsoBlocks(container) {
  if (!container) return;
  const imgs = container.querySelectorAll ? container.querySelectorAll('img[data-id]:not([data-iso="1"])') : [];
  for (const img of imgs) {
    if (img.complete && img.naturalWidth > 1) {
      if (cropAnimatedSpriteIfNeeded(img)) continue;
      applyIsometricBlockIfNeeded(img);
    }
  }
}

function itemCellInner(iconUrl, label, id) {
  const initials = getInitials(label);
  if (!iconUrl) return `<span class="inv-initial">${esc(initials)}</span>`;
  const cached = isoBlockCache.get(iconUrl);
  const src = cached || iconUrl;
  const isIso = cached ? ' data-iso="1"' : '';
  const idAttr = id ? ` data-id="${esc(id)}"` : '';
  return `<img src="${esc(src)}" data-tex-src="${esc(iconUrl)}" alt="" crossorigin="anonymous" data-fb="${esc(initials)}"${idAttr}${isIso}>`;
}
// A load event that resolves to the 1x1 placeholder means the texture is not on the mirror (or not
// in the mod jar). Mark the parent cell so CSS shows the initials badge, and clear the mark when a
// real texture arrives on a re-render. Do NOT swap the img for text: that change is what made a
// long label stretch the whole row.
function markCellIcon(e, missing) {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.dataset || img.dataset.fb === undefined) return;
  const cell = img.closest && img.closest('.inv-cell');
  if (!cell) return;
  if (!missing && img.naturalWidth > 1) {
    cell.classList.remove('icon-missing');
    if (cropAnimatedSpriteIfNeeded(img)) return;
    applyIsometricBlockIfNeeded(img);
    return;
  }
  cell.classList.add('icon-missing');
  cell.setAttribute('data-initial', img.dataset.fb);
}
document.addEventListener('load', e => markCellIcon(e, false), true);
document.addEventListener('error', e => markCellIcon(e, true), true);
// v4.0.0: config-driven grid so hotbar (0-8) / main inventory (9-35) / ender chest (0-26)
// share one renderer. base = first slot index, slots = how many.
const GRID_CFG={
  '#hotbarList':{slots:9,base:0,count:'#hotbarCount',bar:null,getQ:()=>'',getShow:()=>invShowEmpty,getSort:()=>invSortBy},
  '#inventoryList':{slots:27,base:9,count:'#invCount',bar:'#invBar',getQ:()=>invSearchQuery,getShow:()=>invShowEmpty,getSort:()=>invSortBy},
  '#enderChestList':{slots:27,base:0,count:'#ecCount',bar:'#ecBar',getQ:()=>ecSearchQuery,getShow:()=>ecShowEmpty,getSort:()=>ecSortBy},
};
function parseMinecraftColors(str){
  if(!str||typeof str!=='string') return '';
  if(!str.includes('§')) return esc(str);
  const colorMap={'0':'#000000','1':'#0000aa','2':'#00aa00','3':'#00aaaa','4':'#aa0000','5':'#aa00aa','6':'#ffaa00','7':'#aaaaaa','8':'#555555','9':'#5555ff','a':'#55ff55','b':'#55ffff','c':'#ff5555','d':'#ff55ff','e':'#ffff55','f':'#ffffff'};
  const parts=str.split(/(§[0-9a-fk-or])/gi);
  let curColor=''; let bold=false; let italic=false; let underline=false; let strike=false; let out='';
  for(const p of parts){
    if(!p) continue;
    if(p.startsWith('§')){
      const code=p[1].toLowerCase();
      if(colorMap[code]){ curColor=colorMap[code]; }
      else if(code==='l') bold=true;
      else if(code==='o') italic=true;
      else if(code==='n') underline=true;
      else if(code==='m') strike=true;
      else if(code==='r'){ curColor=''; bold=false; italic=false; underline=false; strike=false; }
    } else {
      let styles=[];
      if(curColor) styles.push(`color:${curColor}`);
      if(bold) styles.push('font-weight:700');
      if(italic) styles.push('font-style:italic');
      if(underline&&strike) styles.push('text-decoration:underline line-through');
      else if(underline) styles.push('text-decoration:underline');
      else if(strike) styles.push('text-decoration:line-through');
      out+=`<span${styles.length?` style="${styles.join(';')}"`:''}>${esc(p)}</span>`;
    }
  }
  return out;
}

function calculateDefensePoints(armor){
  if(!Array.isArray(armor)) return 0;
  let total=0;
  const BASE_DEF={
    netherite_helmet:3,diamond_helmet:3,iron_helmet:2,copper_helmet:2,golden_helmet:2,chainmail_helmet:2,turtle_helmet:2,leather_helmet:1,
    netherite_chestplate:8,diamond_chestplate:8,iron_chestplate:6,copper_chestplate:4,golden_chestplate:5,chainmail_chestplate:5,leather_chestplate:3,
    netherite_leggings:6,diamond_leggings:6,iron_leggings:5,copper_leggings:3,golden_leggings:3,chainmail_leggings:4,leather_leggings:2,
    netherite_boots:3,diamond_boots:3,iron_boots:2,copper_boots:1,golden_boots:1,chainmail_boots:1,leather_boots:1
  };
  for(const it of armor){
    if(!it||!it.id) continue;
    const cleanId=it.id.replace(/^minecraft:/,'').toLowerCase();
    if(BASE_DEF[cleanId]){ total+=BASE_DEF[cleanId]; }
    else {
      const slot=it.slot||(/(?:helmet|cap|hood|crown|hat)/.test(cleanId)?'Helmet':/(?:chestplate|cuirass|tunic|robe|vest)/.test(cleanId)?'Chestplate':/(?:leggings|greaves|pants)/.test(cleanId)?'Leggings':/(?:boots|sabatons|shoes)/.test(cleanId)?'Boots':'');
      const isHighTier=/dragon|diamond|netherite|black|scale/i.test(cleanId);
      if(slot==='Helmet') total+=isHighTier?3:2;
      else if(slot==='Chestplate') total+=isHighTier?8:6;
      else if(slot==='Leggings') total+=isHighTier?6:5;
      else if(slot==='Boots') total+=isHighTier?3:2;
      else total+=2;
    }
  }
  return total;
}

function populateSlotCell(el, it, defaultLabel){
  if(!el) return;
  const isEnch=it&&(it.enchantments?.length||it.storedEnchantments?.length);
  const enchCls=isEnch?' enchanted':'';
  if(it&&it.id){
    let dur='';
    if(it.durability){
      dur=`<span class="inv-dur" style="width:${Math.max(2,Math.round(it.durability.remaining/it.durability.max*100))}%;background:${durColor(it.durability)}"></span>`;
    }
    const cBadge=(Array.isArray(it.contents)&&it.contents.length)?`<span class="inv-container-badge">${it.contents.length}</span>`:'';
    el.className=`inv-cell${enchCls}`;
    const iconRef=it.itemModel||it.id;
    el.innerHTML=itemCellInner(itemIconUrl(iconRef),itemLabel(it.id),iconRef)+cBadge+dur;
    const tipSpec=itemTooltipSpec(it,itemLabel(it.id));
    const tip=itemTooltip(it,itemLabel(it.id));
    el.setAttribute('data-tip', tip);
    if(tipSpec) el.setAttribute('data-tip-spec', tipSpec); else el.removeAttribute('data-tip-spec');
    el.onclick=()=>{ pdSetTab('inventory'); showInvItemDetail(it); };
  } else {
    el.className='inv-cell empty';
    el.innerHTML='';
    el.setAttribute('data-tip', `${defaultLabel} (${t('ply.emptySlot')})`);
    el.removeAttribute('data-tip-spec');
    el.onclick=null;
  }
}

function resetInvItemDetail(){
  const d=$('#invItemDetail');if(!d)return;
  d.hidden=false;
  d.innerHTML=`<div class="inv-detail-placeholder">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
    <span>${esc(t('pd.itemDetailPlaceholder'))}</span>
  </div>`;
}

function showInvItemDetail(x, parentStack = []){
  const d=$('#invItemDetail');if(!d)return;
  const rawLabel=x.customName||itemLabel(x.id);
  const formattedLabel=parseMinecraftColors(rawLabel);
  const iconRef=x.itemModel||x.id;
  const iconUrl=itemIconUrl(iconRef);
  const enchs=[...(x.enchantments||[]),...(x.storedEnchantments||[])];
  const enchHtml=enchs.length?`<div class="inv-item-detail-enchs">${enchs.map(e=>`<span class="pd-ench-pill">✨ ${esc(itemLabel(e.id))} ${romanNum(e.level)}</span>`).join('')}</div>`:'';
  const durHtml=x.durability?`<div class="inv-item-detail-meta"><span style="color:${durColor(x.durability)}">Durability: ${x.durability.remaining} / ${x.durability.max} (${Math.round(x.durability.remaining/x.durability.max*100)}%)</span></div>`:'';
  let loreHtml='';
  if(Array.isArray(x.lore)&&x.lore.length){
    loreHtml=`<div class="inv-item-lore">${x.lore.map(l=>`<div class="inv-lore-line">${parseMinecraftColors(l)}</div>`).join('')}</div>`;
  }
  const backHtml=parentStack.length?`<button type="button" class="btn sm secondary inv-detail-back" data-inv-detail-back>${esc(t('pd.backToContainer',{name:parentStack[parentStack.length-1].customName||itemLabel(parentStack[parentStack.length-1].id)}))}</button>`:'';
  let nestedHtml='';
  if(Array.isArray(x.contents)&&x.contents.length){
    const cells=x.contents.map((sub,idx)=>{
      const subLabel=sub.customName||itemLabel(sub.id);
      const subIconRef=sub.itemModel||sub.id;
      const subEnch=(sub.enchantments?.length||sub.storedEnchantments?.length)?' enchanted':'';
      const subDur=sub.durability?`<span class="inv-dur" style="width:${Math.max(2,Math.round(sub.durability.remaining/sub.durability.max*100))}%;background:${durColor(sub.durability)}"></span>`:'';
      const subBadge=(Array.isArray(sub.contents)&&sub.contents.length)?`<span class="inv-container-badge">${sub.contents.length}</span>`:'';
      return `<div class="inv-cell${subEnch}" data-nested-idx="${idx}" data-tip="${itemTooltip(sub,subLabel)}" data-tip-spec="${esc(itemTooltipSpec(sub,subLabel))}" tabindex="0">${itemCellInner(itemIconUrl(subIconRef),subLabel,subIconRef)}${subBadge}${subDur}<span class="inv-count">${sub.count>1?sub.count:''}</span></div>`;
    }).join('');
    nestedHtml=`<div class="inv-nested-wrap"><div class="inv-nested-head"><span class="inv-nested-title">${esc(t('pd.containerContents',{n:x.contents.length}))}</span></div><div class="inv-nested-grid">${cells}</div></div>`;
  }
  const slotMeta=x.slot!==undefined&&x.slot!==null?`<span>Slot ${esc(String(x.slot))}</span>`:'';
  d.hidden=false;
  d.innerHTML=`${backHtml}<div class="inv-item-detail-icon">${itemCellInner(iconUrl,rawLabel,iconRef)}</div><div class="inv-item-detail-info"><div class="inv-item-detail-title"><b>${formattedLabel}</b> ${x.count>1?`<span class="inv-count-tag">×${x.count}</span>`:''}</div>${x.customName&&x.customName!==itemLabel(x.id)?`<div class="tip-sub">${esc(itemLabel(x.id))}</div>`:''}${loreHtml}${enchHtml}${durHtml}<div class="inv-item-detail-meta">${slotMeta}<span>${esc(x.id)}</span></div></div><button type="button" class="btn sm secondary" data-inv-detail-clear aria-label="Clear selection">✕</button>${nestedHtml}`;
  const clrBtn=d.querySelector('[data-inv-detail-clear]');
  if(clrBtn) clrBtn.onclick=()=>resetInvItemDetail();
  const backBtn=d.querySelector('[data-inv-detail-back]');
  if(backBtn&&parentStack.length){
    backBtn.onclick=()=>showInvItemDetail(parentStack[parentStack.length-1],parentStack.slice(0,-1));
  }
  if(Array.isArray(x.contents)&&x.contents.length){
    d.querySelectorAll('[data-nested-idx]').forEach(el=>{
      el.onclick=e=>{
        e.stopPropagation();
        const sub=x.contents[Number(el.dataset.nestedIdx)];
        if(sub) showInvItemDetail(sub,[...parentStack,x]);
      };
    });
  }
  scanAndApplyIsoBlocks(d);
}

const LEGACY_STAT_MAP = {
  'stat.playOneMinute': 'minecraft:play_one_minute',
  'stat.timeSinceDeath': 'minecraft:time_since_death',
  'stat.deaths': 'minecraft:deaths',
  'stat.mobKills': 'minecraft:mob_kills',
  'stat.playerKills': 'minecraft:player_kills',
  'stat.damageDealt': 'minecraft:damage_dealt',
  'stat.damageTaken': 'minecraft:damage_taken',
  'stat.walkOneCm': 'minecraft:walk_one_cm',
  'stat.sprintOneCm': 'minecraft:sprint_one_cm',
  'stat.crouchOneCm': 'minecraft:crouch_one_cm',
  'stat.flyOneCm': 'minecraft:fly_one_cm',
  'stat.swimOneCm': 'minecraft:swim_one_cm',
  'stat.climbOneCm': 'minecraft:climb_one_cm',
  'stat.fallOneCm': 'minecraft:fall_one_cm',
  'stat.boatOneCm': 'minecraft:boat_one_cm',
  'stat.horseOneCm': 'minecraft:horse_one_cm',
  'stat.aviateOneCm': 'minecraft:aviate_one_cm',
  'stat.jump': 'minecraft:jump',
  'stat.drop': 'minecraft:drop',
  'stat.leaveGame': 'minecraft:leave_game',
  'stat.sneakTime': 'minecraft:sneak_time',
  'stat.chestOpened': 'minecraft:open_chest',
  'stat.enderchestOpened': 'minecraft:open_enderchest',
  'stat.craftingTableInteraction': 'minecraft:interact_with_crafting_table',
  'stat.furnaceInteraction': 'minecraft:interact_with_furnace',
  'stat.talkedToVillager': 'minecraft:talked_to_villager',
  'stat.tradedWithVillager': 'minecraft:traded_with_villager',
};
function extractCustomStats(stats){
  if(!stats || typeof stats !== 'object') return null;
  const nested = stats.stats?.['minecraft:custom'];
  if(nested && Object.keys(nested).length) return nested;
  if(stats['minecraft:custom'] && Object.keys(stats['minecraft:custom']).length){
    return stats['minecraft:custom'];
  }
  // Legacy MC 1.8–1.12.2 flat stats JSON: { "stat.playOneMinute": 1234, ... }
  const out = {};
  for(const [k, v] of Object.entries(stats)){
    if(typeof v !== 'number') continue;
    if(LEGACY_STAT_MAP[k]) out[LEGACY_STAT_MAP[k]] = v;
    else if(k.startsWith('stat.')){
      const snake = k.slice(5).replace(/([A-Z])/g, '_$1').toLowerCase();
      out[`minecraft:${snake}`] = v;
    }
  }
  return Object.keys(out).length ? out : null;
}

function renderPdMiniStats(stats){
  const el=$('#pdStatsMiniGrid');if(!el)return;
  const custom=extractCustomStats(stats);
  if(!custom){
    el.innerHTML=[
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('ply.colPlaytime')}</span><b class="pd-stat-num">—</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('ply.colMobs')}</span><b class="pd-stat-num">—</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('ply.colDeaths')} (K/D)</span><b class="pd-stat-num">—</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('pd.statDistance')}</span><b class="pd-stat-num">—</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('pd.statDamage')}</span><b class="pd-stat-num">—</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('pd.statJumps')}</span><b class="pd-stat-num">—</b></div>`,
    ].join('');
  } else {
    const playtimeTicks=Number(custom['minecraft:play_time'] ?? custom['minecraft:play_one_minute'] ?? custom['minecraft:total_world_time'] ?? 0);
    const mobKills=Number(custom['minecraft:mob_kills'] ?? 0);
    const playerKills=Number(custom['minecraft:player_kills'] ?? 0);
    const totalKills=mobKills+playerKills;
    const deaths=Number(custom['minecraft:deaths'] ?? 0);
    const walkCm=Number(custom['minecraft:walk_one_cm'] ?? 0);
    const sprintCm=Number(custom['minecraft:sprint_one_cm'] ?? 0);
    const crouchCm=Number(custom['minecraft:crouch_one_cm'] ?? 0);
    const totalWalkCm=walkCm+sprintCm+crouchCm;
    const totalWalkM=Math.round(totalWalkCm/100);
    const dmgDealt=Number(custom['minecraft:damage_dealt'] ?? 0);
    const jumps=Number(custom['minecraft:jump'] ?? 0);

    const fmtPlay=typeof formatTicks==='function'?formatTicks(playtimeTicks):`${Math.round(playtimeTicks/20/60)}m`;
    const fmtDist=typeof formatDistance==='function'?formatDistance(totalWalkCm):(totalWalkM>=1000?`${(totalWalkM/1000).toFixed(2)} km`:`${totalWalkM} m`);
    const kd=deaths>0?(totalKills/deaths).toFixed(1):(totalKills>0?`${totalKills}.0`:'0.0');

    el.innerHTML=[
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('ply.colPlaytime')}</span><b class="pd-stat-num">${esc(fmtPlay)}</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('ply.colMobs')}</span><b class="pd-stat-num">${esc(mobKills.toLocaleString())}</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('ply.colDeaths')} (K/D)</span><b class="pd-stat-num">${esc(kd)} <small>(${deaths} d)</small></b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('pd.statDistance')}</span><b class="pd-stat-num">${esc(fmtDist)}</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('pd.statDamage')}</span><b class="pd-stat-num">${esc(dmgDealt.toLocaleString())}</b></div>`,
      `<div class="pd-mini-stat"><span class="pd-stat-label">${t('pd.statJumps')}</span><b class="pd-stat-num">${esc(jumps.toLocaleString())}</b></div>`,
    ].join('');
  }
  const viewAllBtn = $('#pdViewAllStatsBtn');
  if(viewAllBtn){
    viewAllBtn.onclick = () => {
      const statsTab = $('[data-pd-tab="stats"]');
      if(statsTab) statsTab.click();
    };
  }
}
function itemMatchesQuery(x, q){
  if(!x||x.empty) return false;
  if(String(x.id||'').toLowerCase().includes(q)) return true;
  if(x.customName && String(x.customName).toLowerCase().includes(q)) return true;
  if(Array.isArray(x.contents)) return x.contents.some(sub=>itemMatchesQuery(sub, q));
  return false;
}
function renderItemGrid(id,items){
  const n=$(id);if(!n)return;
  const cfg=GRID_CFG[id];if(!cfg)return;
  const source=id==='#enderChestList'?'ender':'inv';
  const q=String(cfg.getQ()||'').trim().toLowerCase();
  const showEmpty=cfg.getShow();
  const sortBy=cfg.getSort();
  const raw=(items||[]).filter(x=>x&&x.id&&x.id!=='minecraft:air'&&x.slot>=cfg.base&&x.slot<cfg.base+cfg.slots);
  const totalSlots=cfg.slots;
  const used=raw.length;
  const countEl=$(cfg.count);
  if(countEl){
    if(id==='#inventoryList'&&Array.isArray(lastInspectData?.inventory)){
      const usedTotal=(lastInspectData.inventory||[]).filter(x=>x&&x.id&&x.id!=='minecraft:air'&&x.slot>=0&&x.slot<=35).length;
      countEl.textContent=`${usedTotal} / 36`;
    }else{
      countEl.textContent=`${used} / ${totalSlots}`;
    }
  }
  const bar=cfg.bar?$(cfg.bar):null; if(bar) bar.style.width=`${Math.round(used/totalSlots*100)}%`;
  if(!used && !showEmpty){n.innerHTML=`<div class="inv-empty"><b>${esc(t('pd.emptyInv'))}</b><span>${esc(t('pd.emptyInvSub'))}</span></div>`;return}
  let list;
  if(showEmpty){
    const bySlot=new Map(raw.map(x=>[x.slot,x]));
    list=[];
    for(let s=cfg.base;s<cfg.base+totalSlots;s++){const it=bySlot.get(s);list.push(it||{slot:s,id:null,count:0,empty:true})}
  }else{list=[...raw]}
  if(q) list=list.filter(x=>itemMatchesQuery(x, q));
  if(sortBy==='name') list.sort((a,b)=>String(a.id||'').localeCompare(String(b.id||'')));
  else if(sortBy==='count') list.sort((a,b)=>(b.count||0)-(a.count||0));
  else list.sort((a,b)=>a.slot-b.slot);
  if(!list.length){n.innerHTML=`<div style="grid-column:1/-1" class="inv-empty"><b>${esc(t('pd.noMatch'))}</b><span>${esc(t('pd.noMatchSub'))}</span></div>`;return}
  n.innerHTML=list.map((x)=>{
    if(x.empty) return `<div class="inv-cell empty" data-source="${source}" data-slot="${x.slot}" data-tip="Slot ${x.slot} (Click to add item)" tabindex="0"></div>`;
    const label=x.customName||itemLabel(x.id);
    const iconRef=x.itemModel||x.id;
    const iconUrl=itemIconUrl(iconRef);
    const tip=itemTooltip(x,label);
    const tipSpec=itemTooltipSpec(x,label);
    const ench=x.enchantments?.length||x.storedEnchantments?.length?' enchanted':'';
    const dur=x.durability?`<span class="inv-dur" style="width:${Math.max(2,Math.round(x.durability.remaining/x.durability.max*100))}%;background:${durColor(x.durability)}"></span>`:'';
    const cBadge=(Array.isArray(x.contents)&&x.contents.length)?`<span class="inv-container-badge">${x.contents.length}</span>`:'';
    return `<div class="inv-cell${ench}" data-tip="${tip}" data-tip-spec="${esc(tipSpec)}" data-source="${source}" data-slot="${x.slot}" tabindex="0">${itemCellInner(iconUrl,label,iconRef)}${cBadge}${dur}<span class="inv-count">${x.count>1?x.count:''}</span></div>`;
  }).join('');
  scanAndApplyIsoBlocks(n);
}
function renderEquipment(armor,offhand,mainhand){
  const slots=[...(armor||[]),...(offhand?[{slot:'Offhand',...offhand}]:[])];
  const helm=slots.find(x=>x.slot==='Helmet');
  const chest=slots.find(x=>x.slot==='Chestplate');
  const legs=slots.find(x=>x.slot==='Leggings');
  const feet=slots.find(x=>x.slot==='Boots');
  const off=slots.find(x=>x.slot==='Offhand')||offhand;
  const main=mainhand||null;

  populateSlotCell($('#slotHelmet'), helm, 'Helmet');
  populateSlotCell($('#slotChestplate'), chest, 'Chestplate');
  populateSlotCell($('#slotLeggings'), legs, 'Leggings');
  populateSlotCell($('#slotBoots'), feet, 'Boots');
  populateSlotCell($('#slotOffhand'), off, 'Offhand');
  populateSlotCell($('#slotMainhand'), main, 'Mainhand');

  const defVal=$('#pdDefenseValue');
  if(defVal) defVal.textContent=calculateDefensePoints(armor);

  const n=$('#equipmentGrid');
  if(n){
    const order=['Helmet','Chestplate','Leggings','Boots','Offhand'];
    n.innerHTML=order.map(label=>{
      const it=slots.find(x=>x.slot===label);
      let cell='';
      const isEnch=it&&(it.enchantments?.length||it.storedEnchantments?.length);
      const enchCls=isEnch?' enchanted':'';
      let dur='';
      let enchList='';
      if(it&&it.id){
        const iconRef=it.itemModel||it.id;
        cell=itemCellInner(itemIconUrl(iconRef),itemLabel(it.id),iconRef);
        if(it.durability){
          dur=`<span class="inv-dur" style="width:${Math.max(2,Math.round(it.durability.remaining/it.durability.max*100))}%;background:${durColor(it.durability)}"></span>`;
        }
        const enchs=[...(it.enchantments||[]),...(it.storedEnchantments||[])];
        if(enchs.length){
          const show=enchs.slice(0,2);
          const rem=enchs.length-show.length;
          const allTip=esc(enchs.map(e=>`${itemLabel(e.id)} ${romanNum(e.level)}`).join(', '));
          enchList=`<div class="pd-equip-ench-list">${show.map(e=>`<span class="pd-ench-pill" title="${esc(itemLabel(e.id))} ${romanNum(e.level)}">${esc(itemLabel(e.id))} ${romanNum(e.level)}</span>`).join('')}${rem>0?`<span class="pd-ench-pill" title="${allTip}">+${rem} more</span>`:''}</div>`;
        }
      }
      const tipSpec=it&&it.id?itemTooltipSpec(it,itemLabel(it.id)):'';
      const tip=it&&it.id?itemTooltip(it,itemLabel(it.id)):t('ply.emptySlot');
      return `<div class="pd-equip">
        <div class="inv-cell${it&&it.id?'':' empty'}${enchCls}" data-tip="${tip}" ${tipSpec?`data-tip-spec="${esc(tipSpec)}"`:''} tabindex="0">${cell}${dur}</div>
        <span class="pd-equip-slot">${esc(label)}</span>
        ${it&&it.id?`<span class="pd-equip-name" title="${esc(it.customName||itemLabel(it.id))}">${esc(it.customName||itemLabel(it.id))}</span>`:''}
        ${enchList}
      </div>`;
    }).join('');
  }
  const stage=$('.pd-stage-overview');
  if(stage) scanAndApplyIsoBlocks(stage);
  if(n) scanAndApplyIsoBlocks(n);
}

function jumpToPlayerMap(x,z,dim){
  if(typeof switchTab==='function') switchTab('worldmap');
  setTimeout(()=>{
    if(dim&&typeof wmSwitchDim==='function'){
      const dimKey=dim.includes('nether')?'nether':(dim.includes('the_end')||/(^|:)end$/.test(dim))?'end':'overworld';
      wmSwitchDim(dimKey);
    }
    if(typeof wmJump==='function'){
      wmJump(Math.round(x),Math.round(z));
    }
  },120);
}
let playerFilter='online';
let userSelectedFilter=false;
const PLAYERS_PAGE_SIZE=14;
let playerPage=0;
let playerSearchQuery='';
// FEATURE: merges 4 sources (live online players, usercache/playerdata, whitelist.json,
// banned-players.json, ops.json) into one deduplicated model keyed by BOTH UUID and lowercase name.
// NOTE: never inject window.wm.players (World Map's disk playerdata list) into liveList, because
// those include offline players and falsely marked offline players as Online.
function isUuidHexStub(name, uuid) {
  if (!name || !uuid) return false;
  const n = String(name).trim().toLowerCase();
  const u = String(uuid).trim().toLowerCase();
  return n.length === 8 && /^[0-9a-f]{8}$/.test(n) && u.startsWith(n);
}
function buildPlayerRows(){
  const liveList=(state.running?(state.live?.players||[]):[]).slice();
  const online=liveList.map(p=>typeof p==='string'?{name:p}:p).filter(p=>p&&p.name);
  const known=state.files?.knownPlayers||[]; const whitelist=state.files?.whitelist||[]; const banned=state.files?.banned||[]; const ops=state.files?.ops||[];
  const rows=[];
  const byName=new Map();
  const byUuid=new Map();
  const upsert=(rawName,patch={})=>{
    const name=String(rawName||'').trim();
    const uuid=patch.uuid?String(patch.uuid).trim():null;
    const nKey=name?name.toLowerCase():'';
    const uKey=uuid?uuid.toLowerCase():'';
    let row=(uKey&&byUuid.get(uKey))||(nKey&&byName.get(nKey))||null;
    if(!row){
      row={name:name||(uuid?uuid.slice(0,8):'Unknown')};
      rows.push(row);
    }
    // Prefer a real username over an 8-char hex UUID stub (e.g. replace "6c58c566" with "TheBoxKag")
    if(name && (!row.name || (isUuidHexStub(row.name, row.uuid||uuid) && !isUuidHexStub(name, row.uuid||uuid)))){
      row.name=name;
    }
    if(uuid && !row.uuid) row.uuid=uuid;
    if(patch.online) row.online=true;
    if(patch.hasData) row.hasData=true;
    if(patch.whitelisted) row.whitelisted=true;
    if(patch.banned){ row.banned=true; if(patch.banReason) row.banReason=patch.banReason; }
    if(patch.op) row.op=true;
    if(row.name) byName.set(row.name.toLowerCase(), row);
    if(nKey) byName.set(nKey, row);
    if(row.uuid) byUuid.set(row.uuid.toLowerCase(), row);
  };
  known.forEach(p=>upsert(p.name,{uuid:p.uuid,hasData:!!p.hasData}));
  ops.forEach(p=>upsert(p.name,{uuid:p.uuid,op:true}));
  whitelist.forEach(p=>upsert(p.name,{uuid:p.uuid,whitelisted:true}));
  banned.forEach(p=>upsert(p.name,{uuid:p.uuid,banned:true,banReason:p.reason}));
  online.forEach(p=>upsert(p.name,{online:true,uuid:p.uuid,hasData:p.hasData}));
  rows.sort((a,b)=>(b.online?1:0)-(a.online?1:0)||String(a.name||'').localeCompare(String(b.name||''),undefined,{sensitivity:'base'}));
  return rows;
}
function badgeHtml(p){const b=[];if(p.op)b.push('<span class="player-badge op">OP</span>');if(p.whitelisted)b.push('<span class="player-badge whitelisted">WL</span>');if(p.banned)b.push(`<span class="player-badge banned">${t('ply.bannedBadge')}</span>`);return b.join('')}
function rowActionBtn(action,label,active,cls='',extra=''){return `<button class="row-action ${cls} ${active?'active':''}" data-row-action="${action}" ${extra}>${label}</button>`}
let lastPlayersSig='';
let headAvatarEpoch=0;
// v6.0.0 Track B: local avatar cache to avoid CSP-blocked external images.
const headAvatarCache = (window.headAvatarCache = window.headAvatarCache || {});
const pendingHeadFetches = new Set();
// A colored square with the player's initial, used whenever no Mojang skin is available
// (offline UUID, failed fetch). This replaces the faint generic person icon so the roster
// and inspector header always show a stable, visible face.
function cropPlayerHead(dataUri, onHeadReady, onError){
  if(!dataUri){ if(typeof onError==='function') onError(); return; }
  const img = new Image();
  img.onload = () => {
    try {
      const s = (img.naturalWidth || img.width || 64) / 64;
      const canvas = document.createElement('canvas');
      canvas.width = 64; canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 8 * s, 8 * s, 8 * s, 8 * s, 0, 0, 64, 64);
      ctx.drawImage(img, 40 * s, 8 * s, 8 * s, 8 * s, 0, 0, 64, 64);
      onHeadReady(canvas.toDataURL('image/png'));
    } catch { if(typeof onError==='function') onError(); }
  };
  img.onerror = () => { if(typeof onError==='function') onError(); };
  img.src = dataUri;
}
function playerInitialsAvatar(name) {
  const initial = String(name || '?').trim().charAt(0).toUpperCase() || '?';
  let hash = 0;
  for (const c of String(name || '?')) hash = (hash * 31 + c.charCodeAt(0)) & 0xffffffff;
  const hue = Math.abs(hash) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="6" fill="hsl(${hue},32%,24%)"/><text x="32" y="34" dominant-baseline="central" text-anchor="middle" font-family="system-ui,sans-serif" font-size="28" font-weight="700" fill="hsl(${hue},60%,75%)">${esc(initial)}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function avatarCacheKey(uuid, name) {
  const u = uuid ? String(uuid).trim().toLowerCase() : '';
  if (u) return u;
  const n = name ? String(name).trim().toLowerCase() : '';
  return n ? `name:${n}` : '';
}
function cacheHeadAvatar(key, uuid, name, headUri) {
  if (key) headAvatarCache[key] = headUri;
  if (uuid) headAvatarCache[uuid] = headUri;
  if (name) headAvatarCache[`name:${String(name).toLowerCase()}`] = headUri;
  headAvatarEpoch++;
  if (selectedPlayer && ((uuid && selectedPlayer.uuid && String(selectedPlayer.uuid).toLowerCase() === String(uuid).toLowerCase()) || (name && selectedPlayer.name && String(selectedPlayer.name).toLowerCase() === String(name).toLowerCase()))) {
    const el = $('#inspectAvatar'); if (el) el.src = headUri;
  }
  try { renderPlayers(); } catch {}
}
function getHeadAvatarHtml(uuid, name) {
  const fallback = `<img class="player-avatar" src="${playerInitialsAvatar(name)}" alt="">`;
  const key = avatarCacheKey(uuid, name);
  if (!key) return fallback;
  const cached = headAvatarCache[key] || (uuid && headAvatarCache[uuid]) || (name && headAvatarCache[`name:${String(name).toLowerCase()}`]);
  if (cached) return `<img class="player-avatar" src="${cached}" alt="">`;
  if (!pendingHeadFetches.has(key)) {
    pendingHeadFetches.add(key);
    window.observer.playerSkin(uuid || name, name).then(res => {
      if (res && res.ok && res.dataUri) {
        cropPlayerHead(res.dataUri, headUri => {
          pendingHeadFetches.delete(key);
          cacheHeadAvatar(key, uuid, name, headUri);
        }, () => { pendingHeadFetches.delete(key); });
      } else {
        // Transient failure (network, timeout): allow the next render to retry.
        pendingHeadFetches.delete(key);
      }
    }).catch(() => { pendingHeadFetches.delete(key); });
  }
  return fallback;
}
window.getHeadAvatarHtml = getHeadAvatarHtml;
window.playerInitialsAvatar = playerInitialsAvatar;
function renderPlayers(){
  const n=$('#playersList');if(!n)return;
  const all=buildPlayerRows();
  // On initial load when stopped, auto-switch default filter to 'offline' so known players show up
  // rather than presenting a blank list. But NEVER override an explicit user click.
  if (!userSelectedFilter && playerFilter === 'online' && !all.some(p => p.online) && all.length > 0) {
    playerFilter = 'offline';
    $$('[data-player-filter]').forEach(x => {
      const on = x.dataset.playerFilter === 'offline';
      x.classList.toggle('active', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  if(selectedPlayer && all.length > 0 && !_playerInspectLoading){
    const still=all.find(p=>(selectedPlayer.uuid&&p.uuid===selectedPlayer.uuid)||(selectedPlayer.name&&String(p.name).toLowerCase()===String(selectedPlayer.name).toLowerCase()));
    if(!still || (!still.online && !still.hasData)){
      deselectPlayer();
    }
  }
  const filterCounts = {
    online: all.filter(p => p.online).length,
    offline: all.filter(p => !p.online).length,
    whitelist: all.filter(p => p.whitelisted).length,
    banned: all.filter(p => p.banned).length,
    ops: all.filter(p => p.op).length,
    all: all.length,
  };
  $$('.player-filters [data-player-filter]').forEach(btn => {
    const key = btn.dataset.playerFilter;
    const badge = btn.querySelector('.chip-count');
    if (!badge || !(key in filterCounts)) return;
    const val = String(filterCounts[key]);
    if (badge.textContent !== val) badge.textContent = val;
    badge.hidden = false;
  });
  let list=playerFilter==='online'?all.filter(p=>p.online):playerFilter==='offline'?all.filter(p=>!p.online):playerFilter==='whitelist'?all.filter(p=>p.whitelisted):playerFilter==='banned'?all.filter(p=>p.banned):playerFilter==='ops'?all.filter(p=>p.op):all;
  const q=playerSearchQuery.trim().toLowerCase();
  if(q) list=list.filter(p=>String(p.name).toLowerCase().includes(q));
  const totalPages=Math.max(1,Math.ceil(list.length/PLAYERS_PAGE_SIZE));
  playerPage=Math.min(playerPage,totalPages-1);
  const page=list.slice(playerPage*PLAYERS_PAGE_SIZE,(playerPage+1)*PLAYERS_PAGE_SIZE);
  // Signature guard: refreshUI() (server:files / server:state / live) can call this many times a
  // second. Rebuilding innerHTML each time restarts the row stagger animation -> visible flicker.
  // If the page content is unchanged, leave the DOM alone.
  // BUGFIX: include the avatar cache size in the signature. getHeadAvatarHtml() fetches the skin
  // asynchronously and then calls renderPlayers() to swap the placeholder for the real face, but the
  // signature did not change, so the early-return below left every row on person.svg forever.
  const sig=JSON.stringify([currentLocale,playerPage,playerFilter,q,totalPages,list.length,headAvatarEpoch,selectedPlayer?.name,page.map(p=>[p.name,p.uuid,p.online,p.hasData,p.op,p.whitelisted,p.banned])]);
  if(sig===lastPlayersSig)return;
  lastPlayersSig=sig;
  const pager=$('#playersPager');
  const countEl=$('#rosterCount'); if(countEl) countEl.textContent=t('ply.count',{a:list.length,b:all.filter(p=>p.online).length});
  if(pager){pager.hidden=totalPages<=1;$('#playersPageLabel').textContent=`${t('ply.page')} ${playerPage+1} / ${totalPages}`;$('#playersPrevPage').disabled=playerPage<=0;$('#playersNextPage').disabled=playerPage>=totalPages-1}
  if(!page.length){n.innerHTML=`<div class="player-empty"><b>${t('ply.empty')}</b><span>${t('ply.emptySub')}</span></div>`}else{n.innerHTML=page.map(p=>{
    const attrs=`data-player="${esc(p.name)}" data-uuid="${esc(p.uuid||'')}"`;
    const avatar = getHeadAvatarHtml(p.uuid, p.name);
    const meta=[
      p.online ? `<span class="ply-online-txt">${t('ply.online')}</span>` : `<span class="ply-offline-txt">${t('ply.offline')}</span>`,
      p.online ? (p.hasData ? `<span>${t('ply.hasData')}</span>` : null) : `<span>${p.hasData ? t('ply.hasData') : t('ply.noData')}</span>`,
      p.banned && p.banReason ? `<span class="ply-ban-reason" title="${esc(p.banReason)}">${esc(String(p.banReason).slice(0,32))}</span>` : null,
      p.uuid ? `<span class="ply-uuid-snip">UUID ${esc(p.uuid.slice(0,8))}…</span>` : null
    ].filter(Boolean).join('<span class="ply-meta-dot">•</span>');
    const isSelected = selectedPlayer && (selectedPlayer.name === p.name || (selectedPlayer.uuid && selectedPlayer.uuid === p.uuid));
    const rowCls = `player-row ${p.online?'online':''} ${isSelected?'is-selected':''}`.trim();
    return `<div class="${rowCls}" tabindex="0" role="listitem" ${attrs} data-tip="${p.online?t('ply.inspectHint'):(p.hasData?t('ply.inspectHint'):t('ply.noDataHint'))}">
      <div class="player-avatar-wrap">
        ${avatar}
        <i class="player-status-dot ${p.online?'online':'offline'}"></i>
      </div>
      <div class="player-main">
        <div class="player-name">
          <b title="${esc(p.name)}">${esc(p.name)}</b>
          ${badgeHtml(p)}
        </div>
        <div class="player-meta">${meta}</div>
      </div>
      <div class="player-row-select" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
      </div>
    </div>`;
  }).join('')}
}
async function togglePlayerOp(p,on){const bad=playerNameError(p.name);if(bad)return toast(bad);if(!p.uuid&&!state.running)return toast(t('toast.noUuid'));const r=await window.observer.playerOpToggle({uuid:p.uuid,name:p.name,op:on});if(!r.ok)return toast(r.error);state.files=r.files;refreshUI();toast(t(on?'toast.nowOp':'toast.noLongerOp',{n:p.name}))}
async function togglePlayerWhitelist(p,add){const bad=playerNameError(p.name);if(bad)return toast(bad);if(!p.uuid&&!state.running)return toast(t('toast.noUuid'));const r=await window.observer.playerWhitelistToggle({uuid:p.uuid,name:p.name,add});if(!r.ok)return toast(r.error);state.files=r.files;refreshUI();toast(t(add?'toast.addedWl':'toast.removedWl',{n:p.name}))}
async function promptBanReason(name){
  if(typeof promptDialog==='function'){
    return promptDialog({
      title:t('ply.ban'),
      body:t('ply.confirmBan',{n:esc(name)}),
      placeholder:t('ply.banReasonPh'),
      ok:t('ply.ban'),
      danger:true,
      allowEmpty:true,
      maxLength:190,
    });
  }
  const ok=await confirmDialog({title:t('ply.ban'),body:t('ply.confirmBan',{n:esc(name)}),ok:t('ply.ban'),danger:true});
  return ok?'':null;
}
async function togglePlayerBan(p,ban,reason){const bad=playerNameError(p.name);if(bad)return toast(bad);if(!p.uuid&&!state.running)return toast(t('toast.noUuid'));const payload={uuid:p.uuid,name:p.name,ban};if(ban&&reason)payload.reason=String(reason).trim();const r=await window.observer.playerBanToggle(payload);if(!r.ok)return toast(r.error);state.files=r.files;refreshUI();toast(t(ban?'toast.banned':'toast.unbanned',{n:p.name}))}
function openPlayerInspectModal(){
  const m=$('#playerInspectModal'); if(m){ m.classList.remove('closing'); m.hidden=false; }
  const insp=$('#playerInspector');
  if(window.enhanceAllSelects&&insp)try{window.enhanceAllSelects(insp)}catch{}
}
function deselectPlayer(){
  selectedPlayer=null;
  const cv=$('#pd3dCanvas'); if(cv&&cv._playerRenderer&&typeof cv._playerRenderer.destroy==='function') cv._playerRenderer.destroy();
  const form=$('#playerDataForm'), empty=$('#playerDataEmpty'), err=$('#playerDataError');
  if(form) form.hidden=true;
  if(empty) empty.hidden=false;
  if(err) err.textContent=t('ply.emptyInspectSub');
  $$('#playersList .player-row').forEach(r=>r.classList.remove('is-selected'));
  const headerName=$('#inspectName'); if(headerName) headerName.textContent='Player';
}
function closePlayerInspectModal(){ deselectPlayer(); }
// ============ PLAYER INSPECTOR (3-tab rework) ============
// Overview (always read-only) · Live actions (console commands while the server runs) ·
// Saved data (edit the .dat — server must be stopped). Separating these keeps reading, live
// admin and risky file edits apart, so a read never sits next to a destructive checkbox.
let pdActiveTab='overview';
function pdSetTab(tab){
  pdActiveTab=tab;
  $$('.inspect-tab').forEach(b=>{const on=b.dataset.pdTab===tab;b.classList.toggle('active',on);b.setAttribute('aria-selected',on?'true':'false')});
  $$('.inspect-panel').forEach(p=>p.classList.toggle('active',p.id==='pdPanel'+tab.charAt(0).toUpperCase()+tab.slice(1)));
}
function pdIsOnline(name,uuid){
  if(!state.running)return false;
  const live=(state.live?.players||[]).map(p=>typeof p==='string'?{name:p}:p);
  const n=String(name||'').toLowerCase();
  return live.some(p=>String(p.name||'').toLowerCase()===n||(uuid&&p.uuid&&String(p.uuid).toLowerCase()===String(uuid).toLowerCase()));
}
function fmtNum(val, fallback = '—') {
  if (val === null || val === undefined || val === '' || val === 'undefined' || val === 'null') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Number.isInteger(num) ? String(num) : (Math.round(num * 10) / 10).toFixed(1).replace(/\.0$/, '');
}
function renderPdReadout(d,isOnline){
  const gm=['Survival','Creative','Adventure','Spectator'][d.gameType??0]||'—';
  const gmClass=['gm-survival','gm-creative','gm-adventure','gm-spectator'][d.gameType??0]||'';
  const dim=String(d.dimension||'');
  const dimKey = dim.includes('nether') ? 'nether' : (dim.includes('the_end') || /(^|:)end$/.test(dim)) ? 'end' : dim.includes('overworld') ? 'overworld' : 'other';

  // Tint 3D container
  const cont=$('#pd3dContainer'); if(cont) cont.dataset.dim=dimKey;

  // 1. Deck Head: Status, Gamemode, Dimension Pills
  const headEl=$('#pdDeckHead');
  if(headEl){
    const statePill=`<span class="pd-pill ${isOnline?'online':'offline'}"><i class="pd-dot"></i>${isOnline?t('pd.stateOnline'):t('pd.stateOffline')}</span>`;
    const gmPill=`<span class="pd-pill ${gmClass}">${esc(gm)}</span>`;
    const dimPill=`<span class="pd-pill pd-dim-${dimKey}">${esc(dim||t('ply.unknownDim'))}</span>`;
    headEl.innerHTML=`${statePill}${gmPill}${dimPill}`;
  }

  // 2. Gauges Grid: Precision Health & Food
  const gaugesEl=$('#pdGaugesGrid');
  if(gaugesEl){
    const max=20, segments=10;
    // Health
    const hasHp = d.health !== null && d.health !== undefined && d.health !== '' && d.health !== 'undefined' && d.health !== 'null' && Number.isFinite(Number(d.health));
    const hpVal = hasHp ? Number(d.health) : 0;
    const hpFilled = hasHp ? Math.max(0, Math.min(segments, Math.round((hpVal / max) * segments))) : 0;
    const hpSegs = Array.from({length: segments}, (_, i) => `<i class="${i < hpFilled ? 'hp' : ''}"></i>`).join('');
    const hpDisp = hasHp ? fmtNum(hpVal) : '—';

    // Food
    const hasFood = d.food !== null && d.food !== undefined && d.food !== '' && d.food !== 'undefined' && d.food !== 'null' && Number.isFinite(Number(d.food));
    const foodVal = hasFood ? Number(d.food) : 0;
    const foodFilled = hasFood ? Math.max(0, Math.min(segments, Math.round((foodVal / max) * segments))) : 0;
    const foodSegs = Array.from({length: segments}, (_, i) => `<i class="${i < foodFilled ? 'food' : ''}"></i>`).join('');
    const foodDisp = hasFood ? fmtNum(foodVal) : '—';
    const satDisp = d.saturation != null && Number.isFinite(Number(d.saturation)) ? fmtNum(d.saturation) : '0';

    gaugesEl.innerHTML = [
      `<div class="pd-gauge-item">
        <div class="pd-gauge-header"><span class="pd-gauge-name">${esc(t('pd.health'))}</span><b class="pd-gauge-value">${esc(hpDisp)} <small>/ 20 HP</small></b></div>
        <div class="pd-meter" role="meter" aria-valuemin="0" aria-valuemax="20" aria-valuenow="${hpVal}">${hpSegs}</div>
      </div>`,
      `<div class="pd-gauge-item">
        <div class="pd-gauge-header"><span class="pd-gauge-name">${esc(t('pd.food'))}</span><b class="pd-gauge-value">${esc(foodDisp)} <small>(Sat: ${esc(satDisp)})</small></b></div>
        <div class="pd-meter" role="meter" aria-valuemin="0" aria-valuemax="20" aria-valuenow="${foodVal}">${foodSegs}</div>
      </div>`
    ].join('');
  }

  // 3. XP Deck
  const xpEl=$('#pdXpDeck');
  if(xpEl){
    const lvl = d.xpLevel ?? 0;
    const tot = (d.xpTotal ?? 0).toLocaleString();
    const fillPct = Math.min(100, Math.max(0, lvl > 0 ? 100 : 0));
    xpEl.innerHTML = `<div class="pd-xp-left">
      <span class="pd-xp-lvl-tag">${esc(t('pd.xp'))}</span>
      <span class="pd-xp-lvl-num">Level ${esc(String(lvl))}</span>
    </div>
    <div class="pd-xp-bar-wrap"><div class="pd-xp-bar-fill" style="width:${fillPct}%"></div></div>
    <span class="pd-xp-total-text">${esc(tot)} ${esc(t('pd.totalXp'))}</span>`;
  }

  // Legacy element preservation for zero dead keys
  const vitals=$('#pdVitals');
  if(vitals) vitals.innerHTML=`<span>${esc(t('pd.stateLabel'))}</span><span>${esc(t('pd.gamemode'))}</span>`;
  const support=$('#pdSupport');
  if(support) support.innerHTML=`<span>${esc(t('pd.dimension'))}</span><span>${esc(t('pd.saturation'))}</span>`;
  const el=$('#pdReadout');
  if(el) el.innerHTML=`<span>${esc(t('pd.allStats'))}</span>`;
}
// v4.0.0: header badges (OP / WL / banned) from the roster model, so the inspector shows role at a glance.
function renderPdBadges(name){
  const el=$('#inspectBadges');if(!el)return;
  const all=buildPlayerRows();
  const p=all.find(x=>String(x.name).toLowerCase()===String(name).toLowerCase())||{};
  el.innerHTML=badgeHtml(p);
}
// v4.0.0: active effects (from NBT). Empty when the player has none.
function renderPdEffects(effects){
  const sec=$('#pdEffectsSec'),list=$('#pdEffectsList');if(!list)return;
  const arr=effects||[];
  if(!arr.length){if(sec)sec.hidden=true;return}
  if(sec)sec.hidden=false;
  const cnt=$('#pdEffectsCount');if(cnt)cnt.textContent=`${arr.length} active`;
  list.innerHTML=arr.map((e,i)=>`<div class="inv-row" style="animation-delay:${i*18}ms"><span class="slot">${esc((e.name||'?').replace(/^minecraft:/,''))}</span><span class="item-name">${esc(e.name||'')}</span><span class="count">${e.amplifier!==undefined?`Lv ${(e.amplifier||0)+1}`:''}${e.duration?` · ${Math.round(e.duration/20)}s`:''}</span></div>`).join('');
}
// v4.0.0: Stats tab — pulled from the world save stats (see backend). Hidden-friendly when missing.
// v6.1.7: Stats tab rework — friendly labels, ticks/distance/damage formatters, category filtering & Hero KPIs.
const STAT_FRIENDLY_NAMES = {
  'minecraft:play_time': 'Total Playtime',
  'minecraft:play_one_minute': 'Total Playtime',
  'minecraft:total_world_time': 'Total World Time',
  'minecraft:deaths': 'Deaths',
  'minecraft:time_since_death': 'Time Since Death',
  'minecraft:time_since_rest': 'Time Since Rest',
  'minecraft:sleep_in_bed': 'Slept in Bed',
  'minecraft:leave_game': 'Sessions Left',
  'minecraft:eat_cake_slice': 'Cake Slices Eaten',
  'minecraft:mob_kills': 'Mob Kills',
  'minecraft:player_kills': 'Player Kills',
  'minecraft:damage_dealt': 'Damage Dealt',
  'minecraft:damage_taken': 'Damage Taken',
  'minecraft:damage_blocked_by_shield': 'Damage Blocked (Shield)',
  'minecraft:damage_resisted': 'Damage Resisted',
  'minecraft:damage_absorbed': 'Damage Absorbed',
  'minecraft:damage_dealt_absorbed': 'Damage Dealt (Absorbed)',
  'minecraft:damage_dealt_resisted': 'Damage Dealt (Resisted)',
  'minecraft:raid_trigger': 'Raids Triggered',
  'minecraft:raid_win': 'Raids Won',
  'minecraft:target_hit': 'Targets Hit',
  'minecraft:walk_one_cm': 'Walking Distance',
  'minecraft:sprint_one_cm': 'Sprinting Distance',
  'minecraft:fly_one_cm': 'Flying Distance',
  'minecraft:climb_one_cm': 'Climbing Distance',
  'minecraft:crouch_one_cm': 'Crouching Distance',
  'minecraft:swim_one_cm': 'Swimming Distance',
  'minecraft:fall_one_cm': 'Fall Distance',
  'minecraft:jump': 'Jumps',
  'minecraft:sneak_time': 'Sneak Time',
  'minecraft:boat_one_cm': 'Boat Distance',
  'minecraft:horse_one_cm': 'Horse Distance',
  'minecraft:aviate_one_cm': 'Elytra Distance',
  'minecraft:pig_one_cm': 'Pig Distance',
  'minecraft:strider_one_cm': 'Strider Distance',
  'minecraft:minecart_one_cm': 'Minecart Distance',
  'minecraft:walk_on_water_one_cm': 'Water Walk Distance',
  'minecraft:walk_under_water_one_cm': 'Underwater Walk',
  'minecraft:open_chest': 'Chests Opened',
  'minecraft:open_enderchest': 'Ender Chests Opened',
  'minecraft:open_shulker_box': 'Shulker Boxes Opened',
  'minecraft:open_barrel': 'Barrels Opened',
  'minecraft:interact_with_crafting_table': 'Crafting Table Used',
  'minecraft:interact_with_furnace': 'Furnace Used',
  'minecraft:interact_with_blast_furnace': 'Blast Furnace Used',
  'minecraft:interact_with_smoker': 'Smoker Used',
  'minecraft:interact_with_anvil': 'Anvil Used',
  'minecraft:interact_with_grindstone': 'Grindstone Used',
  'minecraft:interact_with_smithing_table': 'Smithing Table Used',
  'minecraft:interact_with_loom': 'Loom Used',
  'minecraft:interact_with_stonecutter': 'Stonecutter Used',
  'minecraft:interact_with_brewingstand': 'Brewing Stand Used',
  'minecraft:interact_with_beacon': 'Beacon Used',
  'minecraft:interact_with_lectern': 'Lectern Used',
  'minecraft:interact_with_campfire': 'Campfire Used',
  'minecraft:talked_to_villager': 'Talked to Villagers',
  'minecraft:traded_with_villager': 'Traded with Villagers',
  'minecraft:drop': 'Items Dropped',
  'minecraft:bell_ring': 'Bells Rung',
  'minecraft:inspect_dispenser': 'Dispensers Inspected',
  'minecraft:inspect_dropper': 'Droppers Inspected',
  'minecraft:inspect_hopper': 'Hoppers Inspected',
  'minecraft:play_record': 'Music Discs Played',
  'minecraft:play_noteblock': 'Note Blocks Played',
  'minecraft:tune_noteblock': 'Note Blocks Tuned',
  'minecraft:pot_flower': 'Plants Potted',
  'minecraft:trigger_trapped_chest': 'Trapped Chests Triggered',
  'minecraft:clean_armor': 'Armor Washed',
  'minecraft:clean_banner': 'Banners Washed',
  'minecraft:clean_shulker_box': 'Shulker Boxes Washed',
  'minecraft:waystone_activated': 'Waystones Activated'
};

const STAT_ORDER = [
  'minecraft:play_time', 'minecraft:play_one_minute',
  'minecraft:deaths', 'minecraft:mob_kills', 'minecraft:player_kills',
  'minecraft:damage_dealt', 'minecraft:damage_taken', 'minecraft:damage_blocked_by_shield',
  'minecraft:walk_one_cm', 'minecraft:sprint_one_cm', 'minecraft:fly_one_cm', 'minecraft:jump',
  'minecraft:open_chest', 'minecraft:blocks_mined'
];

let currentPdStats = null;
let pdStatsCat = 'all';
let pdStatsSearchQuery = '';

function friendlyStatName(k) {
  if (STAT_FRIENDLY_NAMES[k]) return STAT_FRIENDLY_NAMES[k];
  return String(k).replace(/^[a-z0-9_-]+:/i, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
function statLabel(k) { return friendlyStatName(k); }

function getStatCategory(k) {
  const raw = String(k).replace(/^[a-z0-9_-]+:/i, '');
  if (/^(play_time|play_one_minute|total_world_time|deaths|time_since_death|time_since_rest|sleep_in_bed|leave_game|eat_cake_slice)$/.test(raw)) {
    return 'survival';
  }
  if (/^(mob_kills|player_kills|damage_|killed_|raid_|target_hit)/.test(raw)) {
    return 'combat';
  }
  if (/(_one_cm|jump|sneak_time|time_since_sneak|walk_|sprint_|fly_|swim_|climb_|fall_|crouch_|boat_|horse_|aviate_)/.test(raw)) {
    return 'movement';
  }
  return 'interaction';
}

function formatTicks(ticks) {
  if (typeof ticks !== 'number' || isNaN(ticks) || ticks < 0) return '0s';
  const totalSec = Math.floor(ticks / 20);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `${mins}m ${secs}s`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return `${hours}h ${remMins}m`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return `${days}d ${remHours}h`;
}

function formatDistance(cm) {
  const m = (Number(cm) || 0) / 100;
  if (m >= 1000) return `${(m / 1000).toFixed(2)} km`;
  return `${Math.round(m).toLocaleString()} m`;
}

function fmtStat(k, v) {
  const raw = String(k).replace(/^[a-z0-9_-]+:/i, '');
  if (/^(play_time|play_one_minute|total_world_time|time_since_death|time_since_rest|sneak_time|time_since_sneak)$/.test(raw)) {
    return formatTicks(v);
  }
  if (raw.endsWith('_one_cm')) {
    return formatDistance(v);
  }
  if (typeof v === 'number') {
    return v.toLocaleString();
  }
  return String(v);
}

function renderPdHeroKpis(custom) {
  const heroEl = $('#pdStatsHero');
  if (!heroEl) return;
  if (!custom || !Object.keys(custom).length) {
    heroEl.hidden = true;
    return;
  }
  heroEl.hidden = false;

  // 1. Playtime
  const playTicks = custom['minecraft:play_time'] ?? custom['minecraft:play_one_minute'] ?? 0;
  const sessions = custom['minecraft:leave_game'] || 0;
  const ptEl = $('#pdHeroPlaytime'); if (ptEl) ptEl.textContent = formatTicks(playTicks);
  const ptSub = $('#pdHeroPlaytimeSub'); if (ptSub) ptSub.textContent = `${sessions.toLocaleString()} ${sessions === 1 ? 'session' : 'sessions'}`;

  // 2. Combat & K/D
  const mobKills = custom['minecraft:mob_kills'] || 0;
  const playerKills = custom['minecraft:player_kills'] || 0;
  const totalKills = mobKills + playerKills;
  const deaths = custom['minecraft:deaths'] || 0;
  const kd = deaths === 0 ? (totalKills > 0 ? '∞' : '0.0') : (totalKills / deaths).toFixed(1);
  const kdEl = $('#pdHeroKd'); if (kdEl) kdEl.textContent = `K/D ${kd}`;
  const kdSub = $('#pdHeroCombatSub'); if (kdSub) kdSub.textContent = `${totalKills.toLocaleString()} kills · ${deaths.toLocaleString()} deaths`;

  // 3. Travel
  let travelCm = 0;
  for (const [k, v] of Object.entries(custom)) {
    if (k.endsWith('_one_cm') && typeof v === 'number') travelCm += v;
  }
  const walkCm = custom['minecraft:walk_one_cm'] || 0;
  const sprintCm = custom['minecraft:sprint_one_cm'] || 0;
  const trEl = $('#pdHeroTravel'); if (trEl) trEl.textContent = formatDistance(travelCm);
  const trSub = $('#pdHeroTravelSub'); if (trSub) trSub.textContent = `${formatDistance(walkCm)} walk · ${formatDistance(sprintCm)} sprint`;

  // 4. Damage
  const dealt = custom['minecraft:damage_dealt'] || 0;
  const taken = custom['minecraft:damage_taken'] || 0;
  const blocked = custom['minecraft:damage_blocked_by_shield'] || 0;
  const dmgEl = $('#pdHeroDamage'); if (dmgEl) dmgEl.textContent = dealt.toLocaleString();
  const dmgSub = $('#pdHeroDamageSub'); if (dmgSub) dmgSub.textContent = `${taken.toLocaleString()} taken · ${blocked.toLocaleString()} blocked`;
}

function filterAndRenderStatsGrid() {
  const g = $('#pdStatsGrid');
  const toolbar = $('#pdStatsToolbar');
  if (!g) return;

  const custom = extractCustomStats(currentPdStats);
  if (!custom || !Object.keys(custom).length) {
    if (toolbar) toolbar.hidden = true;
    g.innerHTML = `<div class="inv-empty"><b>${esc(t('pd.noStats'))}</b><span>${esc(t('pd.noStatsSub'))}</span></div>`;
    return;
  }
  if (toolbar) toolbar.hidden = false;

  const allKeys = Object.keys(custom);
  
  // Category counts
  const counts = { all: allKeys.length, survival: 0, combat: 0, movement: 0, interaction: 0 };
  for (const k of allKeys) {
    const cat = getStatCategory(k);
    if (counts[cat] !== undefined) counts[cat]++;
  }
  const cAll = $('#pdCatCountAll'); if (cAll) cAll.textContent = counts.all;
  const cSurv = $('#pdCatCountSurvival'); if (cSurv) cSurv.textContent = counts.survival;
  const cComb = $('#pdCatCountCombat'); if (cComb) cComb.textContent = counts.combat;
  const cMove = $('#pdCatCountMovement'); if (cMove) cMove.textContent = counts.movement;
  const cInt = $('#pdCatCountInteraction'); if (cInt) cInt.textContent = counts.interaction;

  // Filter by category
  let filtered = allKeys;
  if (pdStatsCat !== 'all') {
    filtered = filtered.filter(k => getStatCategory(k) === pdStatsCat);
  }

  // Filter by search query
  if (pdStatsSearchQuery) {
    filtered = filtered.filter(k => {
      const friendly = friendlyStatName(k).toLowerCase();
      const raw = k.toLowerCase();
      return friendly.includes(pdStatsSearchQuery) || raw.includes(pdStatsSearchQuery);
    });
  }

  // Update counter
  const cntEl = $('#pdStatsCount');
  if (cntEl) {
    if (filtered.length === allKeys.length) {
      cntEl.textContent = t('pd.statsShowingCount', { n: allKeys.length });
    } else {
      cntEl.textContent = t('pd.statsShowingFiltered', { m: filtered.length, n: allKeys.length });
    }
  }

  if (!filtered.length) {
    g.innerHTML = `<div class="inv-empty"><b>${esc(t('pd.noStatsMatch'))}</b><span>${esc(t('pd.noStatsMatchSub'))}</span></div>`;
    return;
  }

  // Sort: priority first, then alphabetically
  filtered.sort((a, b) => {
    const ia = STAT_ORDER.indexOf(a);
    const ib = STAT_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return friendlyStatName(a).localeCompare(friendlyStatName(b));
  });

  g.innerHTML = filtered.map((k, i) => {
    const v = custom[k];
    const cat = getStatCategory(k);
    const raw = String(k).replace(/^[a-z0-9_-]+:/i, '');
    const isTime = /^(play_time|play_one_minute|total_world_time|time_since_death|time_since_rest|sneak_time|time_since_sneak)$/.test(raw);
    const isDist = raw.endsWith('_one_cm');
    const isDmg = raw.startsWith('damage_');
    const extra = (isDmg && typeof v === 'number')
      ? `<span class="pd-stat-extra"><svg class="pd-stat-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>${(v / 2).toFixed(1)}</span>`
      : '';
    let tip = '';
    if (isTime && typeof v === 'number') tip = `${v.toLocaleString()} ticks (${(v / 20).toFixed(1)}s)`;
    else if (isDist && typeof v === 'number') tip = `${Math.round(v / 100).toLocaleString()} m (${v.toLocaleString()} cm)`;
    else if (typeof v === 'number') tip = `${k}: ${v.toLocaleString()}`;

    return `<div class="pd-stat cat-${cat}" style="animation-delay:${Math.min(i * 16, 280)}ms"${tip ? ` data-tip="${esc(tip)}"` : ''}>` +
      `<div class="pd-stat-top">` +
        `<span class="pd-stat-label">${esc(friendlyStatName(k))}</span>` +
        `<span class="pd-stat-badge">${esc(cat.toUpperCase())}</span>` +
      `</div>` +
      `<div class="pd-stat-val-row">` +
        `<b class="pd-stat-val">${esc(fmtStat(k, v))}</b>${extra}` +
      `</div>` +
    `</div>`;
  }).join('');
}

function renderPdStats(stats) {
  currentPdStats = stats;
  const custom = extractCustomStats(stats);
  renderPdHeroKpis(custom);
  filterAndRenderStatsGrid();
}

// ---- Overview: Spawn Point & Last Death Location ----
function renderPdLocations(d, hasDiskData) {
  const sec = $('#pdLocationsSec');
  const grid = $('#pdLocationsGrid');
  if (!sec || !grid) return;
  if (!hasDiskData && !d?.spawnPoint && !d?.lastDeathLocation) {
    sec.hidden = true;
    return;
  }
  sec.hidden = false;
  const mapSvg = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>`;
  const copySvg = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  const buildCard = (kind, label, loc, emptyText) => {
    if (!loc) {
      return `<div class="pd-loc-item"><div class="pd-loc-body"><span class="pd-loc-label">${esc(label)}</span><span class="pd-loc-coords is-empty">${esc(emptyText)}</span></div></div>`;
    }
    const coords = `${Math.round(loc.x)} ${Math.round(loc.y)} ${Math.round(loc.z)}`;
    const dim = loc.dimension || 'minecraft:overworld';
    return `<div class="pd-loc-item" data-loc-kind="${kind}">` +
      `<div class="pd-loc-body">` +
        `<span class="pd-loc-label">${esc(label)}</span>` +
        `<b class="pd-loc-coords">X ${Math.round(loc.x)}  Y ${Math.round(loc.y)}  Z ${Math.round(loc.z)}</b>` +
        `<span class="pd-loc-dim">${esc(dim)}</span>` +
      `</div>` +
      `<div class="pd-loc-actions">` +
        `<button type="button" class="btn icon-btn xs pd-map-jump-btn" data-loc-copy="${esc(coords)}" title="${esc(t('pd.copyCoords'))}" aria-label="${esc(t('pd.copyCoords'))}">${copySvg}</button>` +
        `<button type="button" class="btn icon-btn xs pd-map-jump-btn" data-loc-map-x="${Math.round(loc.x)}" data-loc-map-z="${Math.round(loc.z)}" data-loc-map-dim="${esc(dim)}" title="View on map" aria-label="View on map">${mapSvg}</button>` +
      `</div>` +
    `</div>`;
  };
  grid.innerHTML =
    buildCard('spawn', t('pd.spawnPoint'), d?.spawnPoint || null, t('pd.notSet')) +
    buildCard('death', t('pd.lastDeath'), d?.lastDeathLocation || null, t('pd.noneRecorded'));
}
$('#pdLocationsGrid')?.addEventListener('click', async e => {
  const copyBtn = e.target.closest('[data-loc-copy]');
  if (copyBtn) {
    const val = copyBtn.dataset.locCopy || '';
    try { await navigator.clipboard.writeText(val); toast(t('pd.coordsCopied'), 'success'); } catch { toast(val); }
    return;
  }
  const mapBtn = e.target.closest('[data-loc-map-x]');
  if (mapBtn) {
    jumpToPlayerMap(Number(mapBtn.dataset.locMapX), Number(mapBtn.dataset.locMapZ), mapBtn.dataset.locMapDim || 'minecraft:overworld');
  }
});

// ---- Stats Tab: Advancements View ----
let currentPdAdv = { total: 0, done: 0, entries: [] };
let pdAdvCat = 'all';
let pdAdvStatus = 'all';
let pdAdvSearchQuery = '';

function friendlyAdvancementName(id) {
  const raw = String(id || '');
  const slug = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : (raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw);
  return slug.replace(/[_.-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || raw;
}
function filterAndRenderAdvancements() {
  const listEl = $('#pdAdvList');
  const progRow = $('#pdAdvProgressRow');
  const toolbar = $('#pdAdvToolbar');
  if (!listEl) return;
  const entries = Array.isArray(currentPdAdv?.entries) ? currentPdAdv.entries : [];
  const total = entries.length;
  const doneCount = entries.filter(e => e.done).length;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  const tabCount = $('#pdAdvTabCount');
  if (tabCount) tabCount.textContent = `${doneCount} / ${total}`;
  const sumEl = $('#pdAdvSummary');
  if (sumEl) sumEl.textContent = t('pd.advProgress', { done: doneCount, total, pct });
  const barEl = $('#pdAdvBar');
  if (barEl && barEl.style) barEl.style.width = `${pct}%`;

  if (!total) {
    if (progRow) progRow.hidden = true;
    if (toolbar) toolbar.hidden = true;
    listEl.innerHTML = `<div class="inv-empty"><b>${esc(t('pd.noAdvancements'))}</b><span>${esc(t('pd.noAdvancementsSub'))}</span></div>`;
    return;
  }
  if (progRow) progRow.hidden = false;
  if (toolbar) toolbar.hidden = false;

  const counts = { all: total, story: 0, nether: 0, end: 0, adventure: 0, husbandry: 0, modded: 0 };
  for (const e of entries) { if (counts[e.category] !== undefined) counts[e.category]++; }
  const setCnt = (id, v) => { const el = $(id); if (el) el.textContent = String(v); };
  setCnt('#pdAdvCountAll', counts.all);
  setCnt('#pdAdvCountStory', counts.story);
  setCnt('#pdAdvCountNether', counts.nether);
  setCnt('#pdAdvCountEnd', counts.end);
  setCnt('#pdAdvCountAdventure', counts.adventure);
  setCnt('#pdAdvCountHusbandry', counts.husbandry);
  setCnt('#pdAdvCountModded', counts.modded);

  let filtered = entries;
  if (pdAdvCat !== 'all') filtered = filtered.filter(e => e.category === pdAdvCat);
  if (pdAdvStatus === 'done') filtered = filtered.filter(e => e.done);
  else if (pdAdvStatus === 'progress') filtered = filtered.filter(e => !e.done);
  if (pdAdvSearchQuery) {
    filtered = filtered.filter(e => {
      const title = friendlyAdvancementName(e.id).toLowerCase();
      return title.includes(pdAdvSearchQuery) || String(e.id).toLowerCase().includes(pdAdvSearchQuery);
    });
  }
  if (!filtered.length) {
    listEl.innerHTML = `<div class="inv-empty"><b>${esc(t('pd.noAdvMatch'))}</b></div>`;
    return;
  }
  listEl.innerHTML = filtered.map(e => {
    const title = friendlyAdvancementName(e.id);
    const dateStr = e.completedAt ? String(e.completedAt).slice(0, 10) : '';
    const statusCls = e.done ? ' is-done' : '';
    const statusTxt = e.done ? t('pd.advDone') : t('pd.advInProgress');
    return `<div class="pd-adv-row">` +
      `<div class="pd-adv-main">` +
        `<span class="pd-adv-title">${esc(title)}</span>` +
        `<span class="pd-adv-id">${esc(e.id)}</span>` +
      `</div>` +
      `<div class="pd-adv-meta">` +
        `<span class="pd-adv-cat">${esc(e.category)}</span>` +
        `${dateStr ? `<span class="pd-adv-date">${esc(dateStr)}</span>` : ''}` +
        `<span class="pd-adv-status${statusCls}">${esc(statusTxt)}</span>` +
      `</div>` +
    `</div>`;
  }).join('');
}
function renderPdAdvancements(adv) {
  currentPdAdv = (adv && Array.isArray(adv.entries)) ? adv : { total: 0, done: 0, entries: [] };
  filterAndRenderAdvancements();
}
function setStatsSubView(view) {
  const isAdv = view === 'advancements';
  $('#statsSwitchStats')?.classList.toggle('active', !isAdv);
  $('#statsSwitchStats')?.setAttribute?.('aria-selected', String(!isAdv));
  $('#statsSwitchAdv')?.classList.toggle('active', isAdv);
  $('#statsSwitchAdv')?.setAttribute?.('aria-selected', String(isAdv));
  const sv = $('#pdStatsView'); if (sv) sv.hidden = isAdv;
  const av = $('#pdAdvView'); if (av) av.hidden = !isAdv;
}
$('#statsSwitchStats')?.addEventListener('click', () => setStatsSubView('stats'));
$('#statsSwitchAdv')?.addEventListener('click', () => setStatsSubView('advancements'));
$('#pdAdvChips')?.addEventListener('click', e => {
  const chip = e.target.closest('[data-adv-cat]');
  if (!chip) return;
  pdAdvCat = chip.dataset.advCat || 'all';
  $$('#pdAdvChips .pd-stat-chip').forEach(c => { const on = c === chip; c.classList.toggle('is-active', on); c.setAttribute('aria-pressed', String(on)); });
  filterAndRenderAdvancements();
});
$('#pdAdvStatus')?.addEventListener('change', e => { pdAdvStatus = e.target.value || 'all'; filterAndRenderAdvancements(); });
$('#pdAdvSearch')?.addEventListener('input', e => { pdAdvSearchQuery = (e.target.value || '').trim().toLowerCase(); filterAndRenderAdvancements(); });

// ---- Live Actions: Vanilla Give Item Autocomplete & Multi-Target Teleport ----
const VANILLA_GIVE_ITEMS = [
  'minecraft:diamond', 'minecraft:emerald', 'minecraft:gold_ingot', 'minecraft:iron_ingot', 'minecraft:copper_ingot', 'minecraft:netherite_ingot', 'minecraft:netherite_scrap', 'minecraft:coal', 'minecraft:redstone', 'minecraft:lapis_lazuli', 'minecraft:quartz', 'minecraft:amethyst_shard',
  'minecraft:diamond_sword', 'minecraft:diamond_pickaxe', 'minecraft:diamond_axe', 'minecraft:diamond_shovel', 'minecraft:diamond_hoe',
  'minecraft:netherite_sword', 'minecraft:netherite_pickaxe', 'minecraft:netherite_axe', 'minecraft:netherite_shovel', 'minecraft:netherite_hoe',
  'minecraft:diamond_helmet', 'minecraft:diamond_chestplate', 'minecraft:diamond_leggings', 'minecraft:diamond_boots',
  'minecraft:netherite_helmet', 'minecraft:netherite_chestplate', 'minecraft:netherite_leggings', 'minecraft:netherite_boots',
  'minecraft:bow', 'minecraft:crossbow', 'minecraft:arrow', 'minecraft:spectral_arrow', 'minecraft:trident', 'minecraft:mace', 'minecraft:shield',
  'minecraft:elytra', 'minecraft:firework_rocket', 'minecraft:totem_of_undying', 'minecraft:ender_pearl', 'minecraft:ender_eye',
  'minecraft:golden_apple', 'minecraft:enchanted_golden_apple', 'minecraft:golden_carrot', 'minecraft:cooked_beef', 'minecraft:bread', 'minecraft:chorus_fruit',
  'minecraft:shulker_box', 'minecraft:ender_chest', 'minecraft:chest', 'minecraft:barrel', 'minecraft:bundle', 'minecraft:crafting_table', 'minecraft:furnace', 'minecraft:anvil', 'minecraft:enchanting_table', 'minecraft:beacon', 'minecraft:conduit',
  'minecraft:oak_log', 'minecraft:spruce_log', 'minecraft:cobblestone', 'minecraft:stone', 'minecraft:obsidian', 'minecraft:crying_obsidian', 'minecraft:glowstone', 'minecraft:sea_lantern', 'minecraft:torch', 'minecraft:lantern', 'minecraft:tnt', 'minecraft:flint_and_steel',
  'minecraft:water_bucket', 'minecraft:lava_bucket', 'minecraft:milk_bucket', 'minecraft:bucket', 'minecraft:compass', 'minecraft:recovery_compass', 'minecraft:clock', 'minecraft:spyglass', 'minecraft:lead', 'minecraft:name_tag', 'minecraft:saddle', 'minecraft:fishing_rod', 'minecraft:shears',
  'minecraft:experience_bottle', 'minecraft:enchanted_book', 'minecraft:book', 'minecraft:nether_star', 'minecraft:dragon_egg', 'minecraft:heart_of_the_sea', 'minecraft:heavy_core', 'minecraft:wind_charge', 'minecraft:sponge', 'minecraft:scaffolding', 'minecraft:command_block'
];
const VANILLA_DIMENSIONS = ['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end'];
function attachArchitecturalAutocomplete(input, candidates) {
  if (!input || typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) return;
  let panel = null;
  let activeIdx = -1;
  let currentList = [];

  const close = () => {
    if (panel) { panel.remove(); panel = null; }
    activeIdx = -1;
    currentList = [];
  };
  const selectVal = val => {
    input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  };
  const render = () => {
    const q = String(input.value || '').trim().toLowerCase();
    currentList = candidates.filter(c => !q || c.toLowerCase().includes(q)).slice(0, 14);
    if (!currentList.length || (currentList.length === 1 && currentList[0] === q)) { close(); return; }
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'ol-ac-panel';
      panel.setAttribute('role', 'listbox');
      document.body.appendChild(panel);
    }
    const r = input.getBoundingClientRect();
    panel.style.left = `${Math.max(8, r.left)}px`;
    panel.style.width = `${Math.max(180, r.width)}px`;
    const spaceBelow = window.innerHeight - r.bottom - 12;
    panel.style.top = spaceBelow >= 140 ? `${r.bottom + 4}px` : `${Math.max(8, r.top - Math.min(220, currentList.length * 30 + 10) - 4)}px`;
    panel.innerHTML = currentList.map((v, i) =>
      `<button type="button" class="ol-ac-opt${i === activeIdx ? ' is-active' : ''}" role="option" data-ac-v="${esc(v)}">${esc(v)}</button>`
    ).join('');
    panel.querySelectorAll('.ol-ac-opt').forEach(btn => {
      btn.addEventListener('mousedown', e => { e.preventDefault(); selectVal(btn.dataset.acV); });
    });
  };
  input.addEventListener('focus', render);
  input.addEventListener('input', () => { activeIdx = -1; render(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', e => {
    if (!panel || !currentList.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % currentList.length; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = activeIdx <= 0 ? currentList.length - 1 : activeIdx - 1; render(); }
    else if (e.key === 'Enter' && activeIdx >= 0) { e.preventDefault(); selectVal(currentList[activeIdx]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
}
try {
  attachArchitecturalAutocomplete($('#liveGiveId'), VANILLA_GIVE_ITEMS);
  attachArchitecturalAutocomplete($('#pdDimension'), VANILLA_DIMENSIONS);
} catch {}

function syncLiveTpControls() {
  const modeSel = $('#liveTpMode');
  const mode = modeSel ? (modeSel.value || 'coords') : 'coords';
  const coordsInput = $('#liveTp');
  const playerWrap = $('#liveTpPlayerWrap');
  const playerSel = $('#liveTpPlayer');
  const infoEl = $('#liveTpTargetInfo');
  if (coordsInput) coordsInput.hidden = mode !== 'coords';
  if (playerWrap) playerWrap.hidden = mode !== 'player';
  if (infoEl) infoEl.hidden = mode !== 'spawn' && mode !== 'death';

  if (mode === 'player' && playerSel) {
    const others = buildPlayerRows().filter(p => p.online && String(p.name || '').toLowerCase() !== String(selectedPlayer?.name || '').toLowerCase());
    if (others.length) {
      playerSel.innerHTML = others.map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
    } else {
      playerSel.innerHTML = `<option value="" disabled>${esc(t('pd.tpNoOtherPlayers'))}</option>`;
    }
  } else if (mode === 'spawn' && infoEl) {
    const sp = lastInspectData?.spawnPoint;
    if (sp) {
      const dimNote = sp.dimension && sp.dimension !== lastInspectData?.dimension ? ` · ${t('pd.tpCrossDimNote', { dim: sp.dimension })}` : '';
      infoEl.textContent = `X ${sp.x}  Y ${sp.y}  Z ${sp.z}${dimNote}`;
    } else {
      infoEl.textContent = t('pd.tpNoSpawn');
    }
  } else if (mode === 'death' && infoEl) {
    const ld = lastInspectData?.lastDeathLocation;
    if (ld) {
      const dimNote = ld.dimension && ld.dimension !== lastInspectData?.dimension ? ` · ${t('pd.tpCrossDimNote', { dim: ld.dimension })}` : '';
      infoEl.textContent = `X ${ld.x}  Y ${ld.y}  Z ${ld.z}${dimNote}`;
    } else {
      infoEl.textContent = t('pd.tpNoDeath');
    }
  }
}
$('#liveTpMode')?.addEventListener('change', syncLiveTpControls);

function buildTeleportCmd(name, targetLoc, currentDim) {
  const x = Math.round(targetLoc.x), y = Math.round(targetLoc.y), z = Math.round(targetLoc.z);
  const dim = targetLoc.dimension;
  if (dim && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/i.test(dim) && dim !== currentDim) {
    return `execute in ${dim} run tp ${name} ${x} ${y} ${z}`;
  }
  return `tp ${name} ${x} ${y} ${z}`;
}

async function pdLiveAction(action){
  const name=selectedPlayer?.name;if(!name)return;
  if(!state.running)return toast(t('pd.needServer'),'error');
  const send=cmd=>{try{command(cmd)}catch(e){toast(e?.message||String(e),'error')}};
  if(action==='gamemode'){send(`gamemode ${$('#liveGameType').value} ${name}`)}
  else if(action==='xp'){const n=Number($('#liveXp').value);if(!Number.isFinite(n)||n<0)return toast(t('pd.badNumber'),'error');send(`xp set ${name} ${Math.floor(n)}`)}
  else if(action==='give'){const id=String($('#liveGiveId').value||'').trim();if(!/^[a-z0-9_:.]+$/i.test(id))return toast(t('pd.badItem'),'error');const c=Math.max(1,Math.min(6400,Math.floor(Number($('#liveGiveCount').value)||1)));send(`give ${name} ${id} ${c}`)}
  else if(action==='heal'){send(`effect give ${name} minecraft:instant_health 1 10 true`)}
  else if(action==='feed'){send(`effect give ${name} minecraft:saturation 1 10 true`)}
  else if(action==='effect-give'){
    const eff=String($('#liveEffectId')?.value||'').trim();
    if(!/^[a-z0-9_.:-]+$/i.test(eff))return toast(t('pd.badItem'),'error');
    const dur=Math.max(1,Math.min(1000000,Math.floor(Number($('#liveEffectDur')?.value)||60)));
    const lvl=Math.max(1,Math.min(255,Math.floor(Number($('#liveEffectAmp')?.value)||1)));
    send(`effect give ${name} ${eff} ${dur} ${lvl-1}`);
  }
  else if(action==='effect-clear'){send(`effect clear ${name}`)}
  else if(action==='clear'){if(await confirmDialog({title:t('pd.clearInvBtn'),body:t('pd.confirmClear',{n:esc(name)}),ok:t('pd.clearInvBtn'),danger:true}))send(`clear ${name}`)}
  else if(action==='kick'){if(await confirmDialog({title:t('ply.kick'),body:t('ply.confirmKick',{n:esc(name)}),ok:t('ply.kick'),danger:true}))send(`kick ${name}`)}
  else if(action==='tp'){
    const mode=$('#liveTpMode')?.value||'coords';
    if(mode==='player'){
      const target=String($('#liveTpPlayer')?.value||'').trim();
      const bad=target?playerNameError(target):t('pd.tpNoOtherPlayers');
      if(bad)return toast(bad,'error');
      send(`tp ${name} ${target}`);
    }else if(mode==='spawn'){
      const sp=lastInspectData?.spawnPoint;
      if(!sp)return toast(t('pd.tpNoSpawn'),'error');
      send(buildTeleportCmd(name, sp, lastInspectData?.dimension));
    }else if(mode==='death'){
      const ld=lastInspectData?.lastDeathLocation;
      if(!ld)return toast(t('pd.tpNoDeath'),'error');
      send(buildTeleportCmd(name, ld, lastInspectData?.dimension));
    }else{
      const parts=String($('#liveTp').value||'').trim().split(/\s+/).map(Number);
      if(parts.length<3||parts.some(n=>!Number.isFinite(n)))return toast(t('pd.badCoords'),'error');
      send(`tp ${name} ${parts[0]} ${parts[1]} ${parts[2]}`);
    }
  }
}

// ---- Saved Data: .dat Backups History & 1-Click Restore ----
function fmtBytesSimple(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}
async function renderPlayerBackups(uuid, name) {
  const listEl = $('#pdBackupsList');
  const cntEl = $('#pdBackupsCount');
  if (!listEl) return;
  if (!window.observer || typeof window.observer.playerBackups !== 'function') {
    listEl.innerHTML = `<div class="pd-backups-empty">${esc(t('pd.backupsEmpty'))}</div>`;
    if (cntEl) cntEl.textContent = '0';
    return;
  }
  let res;
  try { res = await window.observer.playerBackups({ uuid: uuid || null, name }); } catch { res = { ok: false, backups: [] }; }
  const rows = (res && res.ok && Array.isArray(res.backups)) ? res.backups : [];
  if (cntEl) cntEl.textContent = String(rows.length);
  if (!rows.length) {
    listEl.innerHTML = `<div class="pd-backups-empty">${esc(t('pd.backupsEmpty'))}</div>`;
    return;
  }
  listEl.innerHTML = rows.map(b => {
    let timeStr = b.createdAt || b.name;
    try { const dt = new Date(b.createdAt || b.mtime); if (!isNaN(dt.getTime())) timeStr = dt.toLocaleString(); } catch {}
    return `<div class="pd-backup-row">` +
      `<div class="pd-backup-info">` +
        `<span class="pd-backup-time">${esc(timeStr)}</span>` +
        `<span class="pd-backup-meta">${esc(b.name)} · ${esc(fmtBytesSimple(b.size))}</span>` +
      `</div>` +
      `<button type="button" class="btn secondary sm" data-pd-restore="${esc(b.name)}"${state.running ? ' disabled' : ''}>${esc(t('pd.restoreBtn'))}</button>` +
    `</div>`;
  }).join('');
}
$('#pdBackupsList')?.addEventListener('click', async e => {
  const btn = e.target.closest('[data-pd-restore]');
  if (!btn || btn.disabled || !selectedPlayer) return;
  if (state.running) return toast(t('ply.stopBeforeEdit'), 'error');
  const backupName = btn.dataset.pdRestore;
  const ok = await confirmDialog({
    title: t('pd.confirmRestoreTitle'),
    body: t('pd.confirmRestoreBody', { name: esc(backupName), player: esc(selectedPlayer.name) }),
    ok: t('pd.restoreBtn'),
    danger: true,
  });
  if (!ok) return;
  await withBusy(btn, async () => {
    const r = await window.observer.playerRestoreBackup({ uuid: selectedPlayer.uuid, name: selectedPlayer.name, backupName });
    if (!r || !r.ok) return toast(r?.error || 'Restore failed.', 'error');
    toast(t('pd.restoredToast', { name: backupName }), 'success');
    await openPlayerInspector(selectedPlayer.uuid, selectedPlayer.name, { preserveTab: true });
    refreshUI();
  });
});

$$('.inspect-tab').forEach(b=>b.onclick=()=>pdSetTab(b.dataset.pdTab));
$('#pdPanelLive')?.addEventListener('click',e=>{const b=e.target.closest('[data-live-cmd]');if(b&&!b.disabled)pdLiveAction(b.dataset.liveCmd)});
$('#pdPanelInventory')?.addEventListener('click',e=>{
  const cell=e.target.closest('.inv-cell');
  if(!cell||cell.classList.contains('empty')||cell.dataset.slot===undefined)return;
  const slotNum=Number(cell.dataset.slot);
  const src=cell.dataset.source||(cell.closest('#enderChestList')?'ender':'inv');
  const pool=src==='ender'?(lastInspectData?.enderChest||[]):(lastInspectData?.inventory||[]);
  const item=pool.find(x=>x.slot===slotNum);
  if(item)showInvItemDetail(item);
});
$('#pdStatsChips')?.addEventListener('click', e => {
  const chip = e.target.closest('.pd-stat-chip');
  if (!chip || !chip.dataset.cat) return;
  pdStatsCat = chip.dataset.cat;
  $$('#pdStatsChips .pd-stat-chip').forEach(c => { const on = c === chip; c.classList.toggle('is-active', on); c.setAttribute('aria-pressed', String(on)); });
  filterAndRenderStatsGrid();
});
$('#pdStatsSearch')?.addEventListener('input', e => {
  pdStatsSearchQuery = (e.target.value || '').trim().toLowerCase();
  filterAndRenderStatsGrid();
});

// Build (or rebuild) the 3D model in the inspector. Extracted from openPlayerInspector so the
// icons:update handler can call it again: tex:// serves a 1x1 placeholder on a cache miss, and
// that <img> has already fired onload by the time the real armor texture is fetched, so without
// a rebuild the armor would stay invisible for the rest of the session.
function build3dEquipmentObj(armor, curData){
  let equipment={};
  if(armor&&armor.length>0){
    equipment.helmet=armor.find(x=>x.slot==='Helmet');
    equipment.chest=armor.find(x=>x.slot==='Chestplate');
    equipment.legs=armor.find(x=>x.slot==='Leggings');
    equipment.boots=armor.find(x=>x.slot==='Boots');
  }
  if(curData&&curData.offhand) equipment.offhand=curData.offhand;
  if(curData&&curData.mainhand){
    equipment.mainhand=curData.mainhand;
  }else if(curData&&Array.isArray(curData.inventory)){
    const selSlot=Number(curData.selectedItemSlot||0);
    const mh=curData.inventory.find(x=>Number(x.slot)===selSlot);
    if(mh) equipment.mainhand=mh;
  }
  const hasArmor=!!(equipment.helmet||equipment.chest||equipment.legs||equipment.boots);
  const hasAnyEquip=hasArmor||!!equipment.mainhand||!!equipment.offhand;
  return { equipment: hasAnyEquip ? equipment : null, hasArmor };
}
let _render3dSeq=0;
async function renderPlayer3D(canvas,status,uuid,name,armor){
  const req3d=++_render3dSeq;
  const noticeEl=$('#pd3dNotice');
  if(noticeEl){noticeEl.hidden=true;noticeEl.textContent='';noticeEl.removeAttribute('title');}
  if(!canvas||!status)return;
  const playerKey=String(uuid||name||'');
  const alreadyMounted=canvas._playerRenderer&&canvas._playerKey===playerKey;
  if(!alreadyMounted){
    status.hidden=false;
    status.textContent=t('pd.loadingSkin');
    canvas.style.opacity='0';
  }
  let skinRes;
  try{ skinRes=await window.observer.playerSkin(uuid||name, name); }catch{ skinRes=null; }
  if(req3d!==_render3dSeq)return null;
  const srcBadge=$('#pd3dSkinSource');
  if(srcBadge){
    const srcLabels={fabrictailor:'FabricTailor',skinsrestorer:'SkinsRestorer',skinrestorer:'SkinRestorer',mojang:'Mojang'};
    const lbl=skinRes&&skinRes.ok?(srcLabels[skinRes.source]||(skinRes.fallback?'Default':'')):'';
    srcBadge.textContent=lbl;
    srcBadge.hidden=!lbl;
  }
  if(skinRes&&skinRes.ok&&skinRes.dataUri){
    status.hidden=true;
    canvas.style.opacity='1';
    const curData=typeof lastInspectData!=='undefined'?lastInspectData:null;
    const { equipment, hasArmor }=build3dEquipmentObj(armor, curData);
    const toggleBtn=$('#pd3dToggleArmor');
    if(toggleBtn){
      toggleBtn.hidden=!hasArmor;
      toggleBtn.classList.add('active');
    }
    if(alreadyMounted&&typeof canvas._playerRenderer.setEquipment==='function'){
      await canvas._playerRenderer.setEquipment(equipment||{});
      return skinRes.dataUri;
    }
    const armorIssues=new Map();
    const slotLabels={helmet:'Helm',chest:'Chest',legs:'Legs',boots:'Boots'};
    const onArmorStatus=(slotKey,st)=>{
      if(!noticeEl)return;
      if(st==='missing'||st==='custom-geo'||st==='nonstandard-uv'||st==='unsupported') armorIssues.set(slotKey,st);
      else armorIssues.delete(slotKey);
      if(armorIssues.size>0){
        const slots=[...armorIssues.keys()].map(k=>slotLabels[k]||k).join(', ');
        const reasons=new Set(armorIssues.values());
        let msg='';
        if(reasons.has('custom-geo')||reasons.has('nonstandard-uv')) msg=t('pd.armorCustomModelSlots',{slots});
        else if(reasons.has('missing')) msg=t('pd.armorMissingSlots',{slots});
        else msg=t('pd.armorUnsupportedSlots',{slots});
        noticeEl.textContent=msg;
        noticeEl.title=msg;
        noticeEl.hidden=false;
      }else{
        noticeEl.hidden=true;
      }
    };
    try{
      const dimKey=$('#pd3dContainer')?.dataset?.dim||'overworld';
      const rModel=createPlayerRenderer(canvas,skinRes.dataUri,skinRes.model==='slim',equipment,{onArmorStatus,dimension:dimKey,capeUrl:skinRes.capeDataUri||null});
      if(!rModel)throw new Error('WebGL not supported');
      canvas._playerKey=playerKey;
      const poseSel=$('#pd3dPoseSelect'); if(poseSel) poseSel.value='idle';
      const outerBtn=$('#pd3dOuterToggle'); if(outerBtn) outerBtn.classList.add('active');
      if(toggleBtn&&hasArmor){
        toggleBtn.onclick=()=>{
          if(rModel&&typeof rModel.toggleArmor==='function'){
            const on=rModel.toggleArmor();
            toggleBtn.classList.toggle('active',on);
          }
        };
      }
      return skinRes.dataUri;
    }catch(e){ status.hidden=false; status.textContent=t('pd.renderFail'); }
  }else{
    const toggleBtn=$('#pd3dToggleArmor');
    if(toggleBtn)toggleBtn.hidden=true;
    status.innerHTML=`<div style="padding:20px;text-align:center;color:var(--text-muted)"><b>${esc(t('pd.no3dTitle'))}</b><br><span style="font-size:11px;opacity:0.8">${esc(t('pd.no3dSub'))}</span></div>`;
  }
  return null;
}
let _playerInspectSeq=0;
let _playerInspectLoading=false;
async function openPlayerInspector(uuid,name,opts){
  const splitEl=$('#playersSplitLayout');
  if(splitEl&&splitEl.classList.contains('roster-expanded')){
    splitEl.classList.remove('roster-expanded');
    const tb=$('#playersToggleInspector');if(tb)tb.textContent='Expand list';
  }
  const reqSeq=++_playerInspectSeq;
  _playerInspectLoading=true;
  opts=opts||{};
  if (!name && uuid) {
    const p = buildPlayerRows().find(x => x.uuid && String(x.uuid).toLowerCase() === String(uuid).toLowerCase());
    name = p?.name || (uuid.length >= 8 ? uuid.slice(0, 8) : uuid);
  }
  if (!uuid && name) {
    const p = buildPlayerRows().find(x => x.name && String(x.name).toLowerCase() === String(name).toLowerCase());
    if (p && p.uuid) uuid = p.uuid;
  }
  selectedPlayer={uuid:uuid||null,name};
  openPlayerInspectModal();
  if(!opts.preserveTab) pdSetTab('overview');
  $$('#playersList .player-row').forEach(r => {
    const isThis = r.dataset.player === name || (uuid && r.dataset.uuid === uuid);
    r.classList.toggle('is-selected', isThis);
  });

  const isOnline=pdIsOnline(name,uuid);
  const stEl=$('#inspectState');
  if(stEl){stEl.textContent=isOnline?t('pd.stateOnline'):t('pd.stateOffline');stEl.className='inspect-badge '+(isOnline?'online':'offline')}
  // Live tab needs a running server; offline edit needs it stopped. Gate both clearly.
  $$('#pdPanelLive [data-live-cmd]').forEach(b=>b.disabled=!state.running);
  const saveBtn=$('#savePlayerData');
  const offHint=$('#pdOfflineHint');
  if(saveBtn){saveBtn.disabled=state.running;if(state.running)saveBtn.setAttribute('data-tip',t('ply.stopBeforeEdit'));else saveBtn.removeAttribute('data-tip')}
  if(offHint)offHint.textContent=state.running?t('pd.stopToEdit'):'';
  const formEl=$('#playerDataForm');
  const alreadyVisible=formEl&&!formEl.hidden;
  if(!opts.preserveTab&&!alreadyVisible){
    formEl.hidden=true;$('#playerDataEmpty').hidden=false;$('#playerDataError').textContent=t('ply.loadingData');
  }else if(formEl){
    formEl.classList.add('is-loading');
  }

  // Header quick action toolbar bindings
  const f = state.files || {};
  const pName = String(name || '').toLowerCase();
  const isOp = pName ? (f.ops || []).some(x => String(typeof x==='string'?x:x?.name||'').toLowerCase() === pName) : false;
  const isWl = pName ? (f.whitelist || []).some(x => String(typeof x==='string'?x:x?.name||'').toLowerCase() === pName) : false;
  const refreshBtn = $('#inspectHeaderRefreshBtn');
  if (refreshBtn) {
    refreshBtn.onclick = () => withBusy(refreshBtn, () => {
      const k = avatarCacheKey(uuid, name);
      if (k) { delete headAvatarCache[k]; pendingHeadFetches.delete(k); }
      if (uuid) { delete headAvatarCache[uuid]; delete headAvatarCache[String(uuid).toLowerCase()]; pendingHeadFetches.delete(uuid); }
      if (name) { const nk = `name:${String(name).toLowerCase()}`; delete headAvatarCache[nk]; pendingHeadFetches.delete(nk); }
      headAvatarEpoch++;
      return openPlayerInspector(uuid, name, { preserveTab: true });
    });
  }
  const opBtn = $('#inspectHeaderOpBtn');
  if (opBtn) {
    opBtn.textContent = isOp ? t('ply.removeOp') : t('ply.makeOp');
    opBtn.classList.toggle('active', isOp);
    opBtn.onclick = () => withBusy(opBtn, () => togglePlayerOp({ uuid, name }, !isOp));
  }
  const wlBtn = $('#inspectHeaderWlBtn');
  if (wlBtn) {
    wlBtn.textContent = isWl ? t('ply.unwhitelist') : t('ply.whitelist');
    wlBtn.classList.toggle('active', isWl);
    wlBtn.onclick = () => withBusy(wlBtn, () => togglePlayerWhitelist({ uuid, name }, !isWl));
  }
  const kickBtn = $('#inspectHeaderKickBtn');
  if (kickBtn) {
    kickBtn.disabled = !state.running || !isOnline;
    kickBtn.setAttribute('data-tip', isOnline ? '' : t('ply.kickHint'));
    kickBtn.onclick = () => withBusy(kickBtn, async () => {
      const bad = playerNameError(name);
      if (bad) return toast(bad);
      if (await confirmDialog({ title: t('ply.kick'), body: t('ply.confirmKick', { n: esc(name) }), ok: t('ply.kick'), danger: true })) {
        command(`kick ${name}`);
      }
    });
  }
  const isBanned = pName ? (f.banned || []).some(x => String(typeof x==='string'?x:x?.name||'').toLowerCase() === pName) : false;
  const banBtn = $('#inspectHeaderBanBtn');
  if (banBtn) {
    banBtn.textContent = isBanned ? t('ply.unban') : t('ply.ban');
    banBtn.classList.toggle('active', isBanned);
    banBtn.onclick = () => withBusy(banBtn, async () => {
      const bad = playerNameError(name);
      if (bad) return toast(bad);
      if (!isBanned) {
        const reason = await promptBanReason(name);
        if (reason === null) return;
        return togglePlayerBan({ uuid, name }, true, reason);
      }
      return togglePlayerBan({ uuid, name }, false);
    });
  }
  const closeBtn = $('#playerInspectClose');
  if (closeBtn) closeBtn.onclick = deselectPlayer;

  let r;
  try{r=await window.observer.playerRead(uuid, name)}catch(e){ r={ ok: false, error: t('ply.readError', { m: e?.message || e }) }; }
  if (reqSeq !== _playerInspectSeq || !selectedPlayer || selectedPlayer.name !== name) return;
  if((!r||!r.ok) && !isOnline){
    _playerInspectLoading=false;
    $('#playerDataForm')?.classList.remove('is-loading');
    $('#playerDataForm').hidden=true;$('#playerDataEmpty').hidden=false;
    if(!uuid){ const uuidEl=$('#inspectUuid'); if(uuidEl){ uuidEl.textContent=t('ply.uuidUnknown'); uuidEl.hidden=false; uuidEl.setAttribute('data-tip', t('ply.uuidNone')); uuidEl.onclick=null; } $('#playerDataError').textContent=t('ply.noUuidLong',{n:name}); }
    else { $('#playerDataError').textContent=r?.error||t('ply.unknownReadError'); }
    return;
  }
  const hasDiskData = !!(r && r.ok && r.data);
  if (r && r.ok && !r.data && !isOnline) { _playerInspectLoading=false; $('#playerDataForm')?.classList.remove('is-loading'); $('#playerDataForm').hidden=true; $('#playerDataEmpty').hidden=false; $('#playerDataError').textContent=t('ply.corrupt'); return; }
  let livePos = [];
  let liveDim = 'minecraft:overworld';
  let liveHp = 20;
  if (typeof window.wm !== 'undefined' && Array.isArray(window.wm.players)) {
    const liveP = window.wm.players.find(x => (uuid && x.uuid === uuid) || (name && String(x.name).toLowerCase() === String(name).toLowerCase()));
    if (liveP) {
      if (liveP.pos) livePos = [liveP.pos.x, liveP.pos.y, liveP.pos.z];
      if (liveP.dim) liveDim = liveP.dim;
      if (liveP.health != null) liveHp = liveP.health;
    }
  }

  const d = hasDiskData ? r.data : {
    dimension: liveDim,
    health: liveHp,
    food: 20,
    saturation: 5,
    xpLevel: 0,
    xpTotal: 0,
    gameType: 0,
    pos: livePos,
    spawnPoint: null,
    lastDeathLocation: null,
    armor: [],
    offhand: null,
    inventory: [],
    enderChest: [],
    effects: [],
    stats: {},
    advancements: { total: 0, done: 0, entries: [] }
  };
  if (!hasDiskData) {
    if (saveBtn) { saveBtn.disabled = true; saveBtn.setAttribute('data-tip', t('ply.noDataHint')); }
    if (offHint && !state.running) offHint.textContent = t('ply.noDataHint');
  }

  if (!opts.preserveTab) {
    invSearchQuery='';ecSearchQuery='';invShowEmpty=true;ecShowEmpty=true;invSortBy='slot';ecSortBy='slot';
    pdStatsCat='all';pdStatsSearchQuery='';
    pdAdvCat='all';pdAdvStatus='all';pdAdvSearchQuery='';
    const invS=$('#invSearch');if(invS)invS.value='';const ecS=$('#ecSearch');if(ecS)ecS.value='';
    const pdS=$('#pdStatsSearch');if(pdS)pdS.value='';
    const advS=$('#pdAdvSearch');if(advS)advS.value='';
    const advSt=$('#pdAdvStatus');if(advSt)advSt.value='all';
    $$('#pdStatsChips .pd-stat-chip').forEach(c=>{const on=c.dataset.cat==='all';c.classList.toggle('is-active',on);c.setAttribute('aria-pressed',String(on));});
    $$('#pdAdvChips .pd-stat-chip').forEach(c=>{const on=c.dataset.advCat==='all';c.classList.toggle('is-active',on);c.setAttribute('aria-pressed',String(on));});
    const invCb=$('#invShowEmpty');if(invCb)invCb.checked=true;const ecCb=$('#ecShowEmpty');if(ecCb)ecCb.checked=true;
    const invSel=$('#invSort');if(invSel)invSel.value='slot';const ecSel=$('#ecSort');if(ecSel)ecSel.value='slot';
    setStatsSubView('stats');
  }
  if(reqSeq!==_playerInspectSeq)return;
  _playerInspectLoading=false;
  $('#playerDataForm')?.classList.remove('is-loading');
  $('#playerDataEmpty').hidden=true;$('#playerDataForm').hidden=false;
  if (!opts.preserveTab) {
    $('#invSwitchInv')?.classList.add('active');$('#invSwitchInv')?.setAttribute('aria-selected','true');$('#invSwitchEnder')?.classList.remove('active');$('#invSwitchEnder')?.setAttribute('aria-selected','false');
    const _vm=$('#invViewMain');if(_vm)_vm.hidden=false;const _ve=$('#invViewEnder');if(_ve)_ve.hidden=true;
  }
  // BUGFIX: the header avatar used an external mc-heads.net URL, which shows a broken image when
  // offline or when that request is slow. Reuse the 8x8 face we already cached for the roster, then
  // the full skin data URI, then the local placeholder, so the header never shows a broken image.
  const avKey = avatarCacheKey(uuid, name);
  const cachedAv = (avKey && headAvatarCache[avKey]) || (uuid && headAvatarCache[uuid]) || (name && headAvatarCache[`name:${String(name).toLowerCase()}`]);
  $('#inspectAvatar').src = cachedAv || playerInitialsAvatar(name);
  if (!cachedAv) {
    window.observer.playerSkin(uuid || name, name).then(res => {
      if (reqSeq !== _playerInspectSeq) return;
      if (res && res.ok && res.dataUri) {
        cropPlayerHead(res.dataUri, headUri => {
          if (reqSeq !== _playerInspectSeq) return;
          cacheHeadAvatar(avKey, uuid, name, headUri);
        });
      }
    }).catch(() => {});
  }
  $('#inspectName').textContent=name;$('#inspectDim').textContent=d.dimension||t('ply.unknownDim');
  renderPdBadges(name);
  const updEl=$('#inspectUpdatedAt');
  if(updEl){
    const now=new Date();
    const hh=String(now.getHours()).padStart(2,'0'),mm=String(now.getMinutes()).padStart(2,'0'),ss=String(now.getSeconds()).padStart(2,'0');
    updEl.textContent=t('pd.updatedAt',{t:`${hh}:${mm}:${ss}`});
    updEl.hidden=false;
  }
  const posEl=$('#inspectPos');
  const mapJump=$('#inspectMapJumpBtn');
  const p=d.pos||[];
  if(p.length>=3){
    if(posEl){posEl.hidden=false;posEl.textContent=`X ${Math.round(p[0])}  Y ${Math.round(p[1])}  Z ${Math.round(p[2])}`}
    if(mapJump){mapJump.hidden=false;mapJump.onclick=()=>jumpToPlayerMap(p[0],p[2],d.dimension)}
  }else{
    if(posEl)posEl.hidden=true;
    if(mapJump)mapJump.hidden=true;
  }
  renderPdReadout(d,isOnline);
  renderPdLocations(d,hasDiskData);
  renderPdMiniStats(d.stats);
  resetInvItemDetail();
  const uuidEl=$('#inspectUuid');
  if(uuidEl){
    if(uuid){
      uuidEl.hidden=false;
      uuidEl.textContent=t('ply.uuidLabel',{v:uuid});
      uuidEl.setAttribute('data-tip', `${uuid} — ${t('ply.copyUuidHint')}`);
      uuidEl.onclick=async()=>{ try{ await navigator.clipboard.writeText(uuid); uuidEl.classList.add('copied'); uuidEl.textContent=t('toast.uuidCopied'); toast(t('toast.uuidCopied'),'success'); setTimeout(()=>{ uuidEl.textContent=t('ply.uuidLabel',{v:uuid}); uuidEl.classList.remove('copied'); }, 1200); }catch{ toast(uuid)} };
    } else {
      uuidEl.hidden=false;
      uuidEl.textContent=t('ply.uuidUnknown');
      uuidEl.setAttribute('data-tip', t('ply.uuidNone'));
      uuidEl.onclick=null;
    }
  }
  $('#pdHealth').value=d.health!=null&&Number.isFinite(Number(d.health))?fmtNum(d.health,''):(d.health??'');$('#pdFood').value=d.food??'';$('#pdSaturation').value=d.saturation!=null&&Number.isFinite(Number(d.saturation))?fmtNum(d.saturation,''):(d.saturation??'');$('#pdXpLevel').value=d.xpLevel??0;$('#pdXpTotal').value=d.xpTotal??0;$('#pdGameType').value=d.gameType??0;$('#pdClearInventory').checked=false;
  const pxEl=$('#pdPosX'),pyEl=$('#pdPosY'),pzEl=$('#pdPosZ'),dimEl=$('#pdDimension');
  if(pxEl)pxEl.value=p.length>=3&&Number.isFinite(Number(p[0]))?fmtNum(p[0],''):'';
  if(pyEl)pyEl.value=p.length>=3&&Number.isFinite(Number(p[1]))?fmtNum(p[1],''):'';
  if(pzEl)pzEl.value=p.length>=3&&Number.isFinite(Number(p[2]))?fmtNum(p[2],''):'';
  if(dimEl)dimEl.value=d.dimension||'minecraft:overworld';
  iconEpoch++;
  const selSlot=d.selectedItemSlot??0;
  const mainhand=(d.inventory||[]).find(x=>x.slot===selSlot)||null;
  lastInspectData={armor:d.armor,offhand:d.offhand,inventory:d.inventory,enderChest:d.enderChest,mainhand,selectedItemSlot:selSlot,spawnPoint:d.spawnPoint||null,lastDeathLocation:d.lastDeathLocation||null,dimension:d.dimension||'minecraft:overworld',pos:p,advancements:d.advancements||{total:0,done:0,entries:[]}};
  renderEquipment(d.armor,d.offhand,mainhand);
  renderItemGrid('#hotbarList',d.inventory);renderItemGrid('#inventoryList',d.inventory);renderItemGrid('#enderChestList',d.enderChest);
  renderPdEffects(d.effects);
  renderPdStats(d.stats);
  renderPdAdvancements(d.advancements);
  syncLiveTpControls();
  renderPlayerBackups(uuid,name);
  if(typeof window.refreshPlayerSnapshots==='function') window.refreshPlayerSnapshots(uuid,name);

  // v6.0.0 Track B: Render 3D Player non-blockingly so slow skin fetches never stall data inspection
  renderPlayer3D($('#pd3dCanvas'),$('#pd3dStatus'),uuid,name,d.armor).then(uri => {
    if (reqSeq !== _playerInspectSeq) return;
    if (uri && (!avKey || !headAvatarCache[avKey])) {
      cropPlayerHead(uri, headUri => {
        if (reqSeq !== _playerInspectSeq) return;
        cacheHeadAvatar(avKey, uuid, name, headUri);
        const el = $('#inspectAvatar'); if (el) el.src = headUri;
      });
    }
  }).catch(() => {});
}
// v6.0.0 Track B - B2: Leaderboard toggle
// BUGFIX: the toggle added `primary` on top of `secondary`. Both rules have the same specificity
// and `secondary` comes later in the cascade, so `background:transparent` won while `color` came
// from `primary` (--brand-ink, near black) -> dark text on a dark button, invisible. The active
// state is its own class now (`is-active`) with a single, unambiguous style.
let showLeaderboard = false;
$('#toggleLeaderboardBtn')?.addEventListener('click', () => {
  showLeaderboard = !showLeaderboard;
  $('#toggleLeaderboardBtn').classList.toggle('is-active', showLeaderboard);
  $('#toggleLeaderboardBtn').setAttribute('aria-pressed', showLeaderboard ? 'true' : 'false');
  $('#playersList').hidden = showLeaderboard;
  $('#playersPager').hidden = showLeaderboard || $('#playersPager').hidden;
  $('#playersLeaderboard').hidden = !showLeaderboard;
  // The filter row belongs to the roster; hide it too while the leaderboard is showing.
  const toolbar = document.querySelector('.roster-toolbar'); if (toolbar) toolbar.hidden = showLeaderboard;
  if (showLeaderboard) renderLeaderboard();
  else renderPlayers();
});

async function renderLeaderboard() {
  const tbody = $('#leaderboardBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="6" class="text-muted" style="text-align:center;padding:20px">${esc(t('pd.loadingStats'))}</td></tr>`;
  const r = await window.observer.playerAnalytics();
  if (!r || !r.ok) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-muted" style="text-align:center;padding:20px;color:var(--danger)">${esc(r?.error || 'Failed to load leaderboard')}</td></tr>`;
    return;
  }
  if (!r.rows || !r.rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-muted" style="text-align:center;padding:20px">${esc(t('pd.noStats'))}</td></tr>`;
    return;
  }
  tbody.innerHTML = r.rows.map((p, i) => {
    const h = Math.floor(p.playTimeSec / 3600);
    const m = Math.floor((p.playTimeSec % 3600) / 60);
    const time = h > 0 ? `${h}h ${m}m` : `${m}m`;
    return `<tr>
      <td>${i + 1}</td>
      <td>${esc(p.name)}</td>
      <td>${time}</td>
      <td>${p.deaths}</td>
      <td>${p.mobKills}</td>
      <td>${p.blocksMined}</td>
    </tr>`;
  }).join('');
}

$('#playersList').addEventListener('click',async e=>{
  const btn=e.target.closest('[data-row-action]');
  if(btn){
    if(btn.disabled)return;
    const action=btn.dataset.rowAction,name=btn.dataset.player,uuid=btn.dataset.uuid||null,p={uuid,name};
    // UX (2.6.0): disable the row button for the duration of the async action so a double-click
    // cannot fire op/whitelist/ban/kick twice against the server files or the console.
    if(action==='op')return withBusy(btn,()=>togglePlayerOp(p,btn.dataset.value==='on'));
    if(action==='whitelist')return withBusy(btn,()=>togglePlayerWhitelist(p,btn.dataset.value==='on'));
    if(action==='ban')return withBusy(btn,async()=>{
      if(btn.dataset.value==='on'){
        const reason=await promptBanReason(name);
        if(reason===null)return;
        return togglePlayerBan(p,true,reason);
      }
      return togglePlayerBan(p,false);
    });
    if(action==='kick')return withBusy(btn,async()=>{const bad=playerNameError(name);if(bad)return toast(bad);if(await confirmDialog({title:t('ply.kick'),body:t('ply.confirmKick',{n:esc(name)}),ok:t('ply.kick'),danger:true}))command(`kick ${name}`)});
    if(action==='inspect')return openPlayerInspector(uuid,name);
  }
  const row=e.target.closest('.player-row');
  if(row){
    const name=row.dataset.player,uuid=row.dataset.uuid||null;
    if(name) openPlayerInspector(uuid,name);
  }
});
$('#invSearch')?.addEventListener('input',e=>{
  invSearchQuery=e.target.value;ecSearchQuery=e.target.value;
  renderItemGrid('#inventoryList',lastInspectData?.inventory||[]);
  renderItemGrid('#enderChestList',lastInspectData?.enderChest||[]);
});
// v4.0.0: the hotbar shares invShowEmpty + invSort, so a change re-renders both grids.
const rerenderInv=()=>{renderItemGrid('#hotbarList',lastInspectData?.inventory||[]);renderItemGrid('#inventoryList',lastInspectData?.inventory||[])};
$('#invShowEmpty')?.addEventListener('change',e=>{
  invShowEmpty=e.target.checked;ecShowEmpty=e.target.checked;
  rerenderInv();
  renderItemGrid('#enderChestList',lastInspectData?.enderChest||[]);
});
$('#invSort')?.addEventListener('change',e=>{
  invSortBy=e.target.value;ecSortBy=e.target.value;
  rerenderInv();
  renderItemGrid('#enderChestList',lastInspectData?.enderChest||[]);
});
$('#ecSearch')?.addEventListener('input',e=>{ecSearchQuery=e.target.value;renderItemGrid('#enderChestList',lastInspectData?.enderChest||[])});
$('#ecShowEmpty')?.addEventListener('change',e=>{ecShowEmpty=e.target.checked;renderItemGrid('#enderChestList',lastInspectData?.enderChest||[])});
$('#ecSort')?.addEventListener('change',e=>{ecSortBy=e.target.value;renderItemGrid('#enderChestList',lastInspectData?.enderChest||[])});
$('#invSwitchInv')?.addEventListener('click',()=>{
  $('#invSwitchInv')?.classList.add('active');$('#invSwitchInv')?.setAttribute('aria-selected','true');$('#invSwitchEnder')?.classList.remove('active');$('#invSwitchEnder')?.setAttribute('aria-selected','false');
  const vm=$('#invViewMain');if(vm)vm.hidden=false;const ve=$('#invViewEnder');if(ve)ve.hidden=true;
});
$('#invSwitchEnder')?.addEventListener('click',()=>{
  $('#invSwitchEnder')?.classList.add('active');$('#invSwitchEnder')?.setAttribute('aria-selected','true');$('#invSwitchInv')?.classList.remove('active');$('#invSwitchInv')?.setAttribute('aria-selected','false');
  const vm=$('#invViewMain');if(vm)vm.hidden=true;const ve=$('#invViewEnder');if(ve)ve.hidden=false;
});$('#playerInspectClose').onclick=closePlayerInspectModal;
$$('[data-player-filter]').forEach(b=>b.onclick=()=>{
  userSelectedFilter=true;
  playerFilter=b.dataset.playerFilter;playerPage=0;
  $$('[data-player-filter]').forEach(x=>{ const on=x===b; x.classList.toggle('active',on); x.setAttribute('aria-pressed', on?'true':'false'); });
  renderPlayers();
});
// UX (2.6.0) a11y: arrow keys move focus between roster rows (like the rail nav). Enter/Space on a
// focused row is left to the inner action buttons; the row itself is a focus target only.
$('#playersList')?.addEventListener('keydown',e=>{
  if((e.key==='Enter'||e.key===' ')&&e.target.classList.contains('player-row')){
    e.preventDefault();
    const name=e.target.dataset.player,uuid=e.target.dataset.uuid||null;
    if(name) openPlayerInspector(uuid,name);
    return;
  }
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
  const rows=[...$$('#playersList .player-row')]; if(!rows.length)return;
  const cur=rows.indexOf(document.activeElement); if(cur<0)return;
  e.preventDefault();
  const next=e.key==='ArrowDown'?Math.min(rows.length-1,cur+1):Math.max(0,cur-1);
  rows[next].focus();
});
$('#playersPrevPage').onclick=()=>{if(playerPage>0){playerPage--;renderPlayers();$('#playersList')?.scrollIntoView({block:'start'})}};
$('#playersNextPage').onclick=()=>{playerPage++;renderPlayers();$('#playersList')?.scrollIntoView({block:'start'})};
// BUGFIX: this file loads BEFORE 08-shell.js (where debounce() is defined), so calling
// debounce() here at load time threw ReferenceError and the search box never got a
// listener. Use an inline debounce so this file is self-contained.
let playerSearchTimer=null;
$('#playerSearch')?.addEventListener('input', e=>{ clearTimeout(playerSearchTimer); playerSearchTimer=setTimeout(()=>{ playerSearchQuery=e.target.value; playerPage=0; renderPlayers(); }, 200); });
// BUGFIX: "Refresh list" used to be a generic [data-command="list"] button, which only sends the
// console command "list" to a RUNNING server — it never re-read usercache.json/playerdata from disk,
// so a player who joined (recorded on disk) then left could click this forever and never see a working
// UUID/"has data" for themselves. This now actually re-fetches the file listing; it also still sends
// "list" when the server is running, since that's a legitimately faster way to refresh online status.
$('#refreshPlayersBtn').onclick=async()=>{
  $('#refreshPlayersBtn').disabled=true;
  const r=await window.observer.getFiles();
  if(r.ok){state.files=r.files;refreshUI()}else toast(r.error,'error');
  if(state.running)command('list');
  $('#refreshPlayersBtn').disabled=false;
};
// icons:update — a placeholder icon or 256px mc-asset just landed on disk.
// Update ONLY matching/placeholder <img> elements in place (zero DOM teardown, zero flicker)
// and NEVER rebuild the 3D WebGL stage unless an armor/trim texture itself updated.
let _iconUpdateTimer = null;
const _pendingIconRels = new Set();
const ARMOR_REL_RE = /\/(armor|armorlegs|armormod|armormodlegs|trim|trimlegs|rawitem|rawblock)\//i;
window.observer.onIconsUpdate((payload) => {
  if (payload && payload.rel) _pendingIconRels.add(String(payload.rel));
  else _pendingIconRels.add('*');
  if (_iconUpdateTimer) clearTimeout(_iconUpdateTimer);
  _iconUpdateTimer = setTimeout(() => {
    _iconUpdateTimer = null;
    const rels = [..._pendingIconRels];
    _pendingIconRels.clear();
    iconEpoch++;

    const updatedFiles = new Set();
    let needs3dRebuild = false;
    for (const r of rels) {
      if (r === '*' || ARMOR_REL_RE.test(r)) needs3dRebuild = true;
      const base = r.split('/').pop();
      if (base && base !== '*') updatedFiles.add(base.toLowerCase());
    }

    // Surgical in-place <img> refresh across Player Inspector + Item Picker suggestions
    const imgs = $$('#playerDataForm img[src^="tex://"], #playerDataForm img[data-tex-src^="tex://"], #pseItemSuggestions img[src^="tex://"]');
    for (const img of imgs) {
      const rawSrc = img.dataset.texSrc || img.getAttribute('src') || '';
      const baseSrc = rawSrc.split('?')[0];
      const file = baseSrc.split('/').pop()?.toLowerCase() || '';
      const isPlaceholder = img.complete && img.naturalWidth <= 1;
      if (isPlaceholder || updatedFiles.has(file) || rels.includes('*')) {
        delete img.dataset.iso;
        delete img.dataset.frameCropped;
        img.src = `${baseSrc}?e=${iconEpoch}`;
      }
    }

    // Smoothly refresh 3D equipment IN PLACE (zero WebGL destroy/flicker!) when armor, trim, or held item arrives
    const has3dEquip = !!(lastInspectData?.armor?.length || lastInspectData?.mainhand || lastInspectData?.offhand);
    if (needs3dRebuild && selectedPlayer && !$('#playerDataForm')?.hidden && has3dEquip) {
      const cv = $('#pd3dCanvas');
      if (cv && cv._playerRenderer && typeof cv._playerRenderer.setEquipment === 'function') {
        const { equipment } = build3dEquipmentObj(lastInspectData.armor, lastInspectData);
        cv._playerRenderer.setEquipment(equipment || {});
      } else if (selectedPlayer.uuid) {
        renderPlayer3D(cv, $('#pd3dStatus'), selectedPlayer.uuid, selectedPlayer.name, lastInspectData.armor);
      }
    }
  }, 240);
});

// v15.0.0: Resizable Player Roster split-pane + Expand List / Inspector toggle
(function initPlayerSplitResize(){
  const layout=$('#playersSplitLayout'), handle=$('#playersSplitHandle'), toggleBtn=$('#playersToggleInspector');
  if(!layout)return;
  const KEY='olPlayersRosterWidth';
  const applyW=(px)=>{
    const maxW=Math.max(420,Math.floor((layout.clientWidth||1100)*0.62));
    const clamped=Math.max(320,Math.min(maxW,Math.round(px)));
    layout.style.setProperty('--players-roster-w',clamped+'px');
    try{localStorage.setItem(KEY,String(clamped));}catch{}
  };
  try{
    const saved=Number(localStorage.getItem(KEY));
    if(Number.isFinite(saved)&&saved>=320&&saved<=900)layout.style.setProperty('--players-roster-w',saved+'px');
  }catch{}
  if(toggleBtn){
    toggleBtn.addEventListener('click',()=>{
      const expanded=layout.classList.toggle('roster-expanded');
      toggleBtn.textContent=expanded?'Show inspector':'Expand list';
    });
  }
  if(handle){
    handle.addEventListener('dblclick',()=>{
      layout.style.removeProperty('--players-roster-w');
      try{localStorage.removeItem(KEY);}catch{}
    });
    handle.addEventListener('keydown',e=>{
      if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
      e.preventDefault();
      const pane=layout.querySelector('.players-roster-pane');
      const cur=pane?pane.getBoundingClientRect().width:420;
      applyW(cur+(e.key==='ArrowRight'?24:-24));
    });
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      e.preventDefault();
      handle.classList.add('is-dragging');
      handle.setPointerCapture?.(e.pointerId);
      const startX=e.clientX;
      const pane=layout.querySelector('.players-roster-pane');
      const startW=pane?pane.getBoundingClientRect().width:420;
      const onMove=ev=>applyW(startW+(ev.clientX-startX));
      const onUp=()=>{
        handle.classList.remove('is-dragging');
        window.removeEventListener('pointermove',onMove);
        window.removeEventListener('pointerup',onUp);
        window.removeEventListener('pointercancel',onUp);
      };
      window.addEventListener('pointermove',onMove);
      window.addEventListener('pointerup',onUp);
      window.addEventListener('pointercancel',onUp);
    });
  }
})();

try{ window.deselectPlayer=deselectPlayer; window.closePlayerInspectModal=closePlayerInspectModal; window.openPlayerInspector=openPlayerInspector; window.buildPlayerRows=buildPlayerRows; window.promptBanReason=promptBanReason; window.resetPlayersSig=()=>{ lastPlayersSig=''; }; window.resetUserSelectedFilter=()=>{ userSelectedFilter=false; }; }catch{}
