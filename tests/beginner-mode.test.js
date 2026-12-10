// 5.2.0 Beginner mode: source-level guards (the feature is mostly CSS/HTML wiring + a settings
// flag, so we assert the wiring exists and the defaults are safe).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (n, c) => c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n));

// settings default
const settings = fs.readFileSync(path.join(root, 'src', 'main', 'settings.js'), 'utf8');
check('settings has beginnerMode default false', /beginnerMode:\s*false/.test(settings));

// getSettings carries it (so it persists on save)
const ov = fs.readFileSync(path.join(root, 'src', 'renderer', 'js', '07-overview.js'), 'utf8');
check('getSettings includes beginnerMode', /beginnerMode:\$\('#beginnerModeInput'\)/.test(ov));
check('refreshUI syncs the toggle', /beginnerModeInput'\)\)\$\('#beginnerModeInput'\)\.checked/.test(ov));

// shell wiring
const sh = fs.readFileSync(path.join(root, 'src', 'renderer', 'js', '08-shell.js'), 'utf8');
check('applyBeginnerMode defined', /function applyBeginnerMode\(/.test(sh));
check('BEGINNER_TABS has 5 tabs (incl. properties)', /BEGINNER_TABS=new Set\(\['overview','console','players','properties','settings'\]\)/.test(sh));
// 5.2.0: the onboarding now has an explicit mode picker; obFinish() persists the chosen mode.
check('onboarding mode picker exists', /obModeBeginner/.test(sh) && /obModeAdvanced/.test(sh));
check('obFinish persists the picked mode', /saveBeginnerMode\(obMode==='beginner'\)/.test(sh));
check('create-new calls obFinish', /obCreateNew'\).onclick=async\(\)=>\{[\s\S]*?obFinish\(\)/.test(sh));
check('onboarding has language select', /obLangSelect/.test(sh));
check('show-all button wired', /railShowAll'\)\.onclick=async\(\)=>\{if\(await saveBeginnerMode\(false\)\)/.test(sh));
check('show-beginner button wired', /railShowBeginner'\)\.onclick=\(\)=>saveBeginnerMode\(true\)/.test(sh));
check('updateBeginnerShareCard unhides hint wrap & toggles copy disabled', /hintWrap\.hidden=false/.test(sh) && /copyBtn\.disabled=!canCopy/.test(sh));
check('updateBeginnerEssentials wired for backup & RAM presets', /function updateBeginnerEssentials\(/.test(sh) && /bQuickBackupBtn/.test(sh) && /bRamPresets/.test(sh));
check('refreshFromState updates connect info', /refreshFromState\(\)[\s\S]*?loadConnectInfo\(\)/.test(sh));

// CSS hides the advanced tabs under body.beginner-mode
const css = fs.readFileSync(path.join(root, 'src', 'renderer', 'css', '02-shell.css'), 'utf8');
['performance', 'content', 'marketplace', 'worlds', 'worldmap'].forEach(tab => {
  check('CSS hides tab ' + tab, new RegExp('body\\.beginner-mode \\.nav-item\\[data-tab="' + tab + '"\\]').test(css));
});
// Server properties must STAY visible in beginner mode (configuring the server is core, not advanced).
check('CSS does NOT hide properties tab', !/body\.beginner-mode \.nav-item\[data-tab="properties"\]/.test(css));
check('CSS hides ov-adv', /body\.beginner-mode \.ov-adv\{display:none\}/.test(css));
check('CSS hides content group', /body\.beginner-mode \.nav-group\[data-grp="content"\]/.test(css));
check('CSS hides Integrations, AI, Discord, and advanced settings in beginner mode',
  /body\.beginner-mode \.settings-nav \.seg-switch-btn\[data-set-view="integrations"\]/.test(css) &&
  /body\.beginner-mode \.settings-nav \.seg-switch-btn\[data-set-view="discord"\]/.test(css) &&
  /body\.beginner-mode \.settings-nav \.seg-switch-btn\[data-set-view="ai"\]/.test(css));
check('CSS declutters Properties raw/history/template controls in beginner mode',
  /body\.beginner-mode #propModeSeg/.test(css) &&
  /body\.beginner-mode #propHistoryBtn/.test(css) &&
  /body\.beginner-mode #saveAsTemplateBtn/.test(css));
check('applyBeginnerMode redirects away from hidden discord/integrations panes & raw prop mode',
  /curPane\.dataset\.setPane==='integrations'/.test(sh) &&
  /curPane\.dataset\.setPane==='discord'/.test(sh) &&
  /isRawPropMode\(\)/.test(sh));

// HTML wiring
const html = fs.readFileSync(path.join(root, 'src', 'renderer', 'index.html'), 'utf8');
check('HTML has beginnerModeInput', /id="beginnerModeInput"/.test(html));
check('HTML has railShowAll', /id="railShowAll"/.test(html));
check('HTML has railShowBeginner', /id="railShowBeginner"/.test(html));
check('HTML has beginnerShare', /id="beginnerShare"/.test(html));
check('HTML has beginnerShareAddr', /id="beginnerShareAddr"/.test(html));
check('HTML has beginnerShareTabs', /id="beginnerShareTabs"/.test(html));
check('HTML has dedicated Discord settings nav and pane with stacked webhook events',
  /data-set-view="discord"/.test(html) &&
  /data-set-pane="discord"/.test(html) &&
  /<div class="set-item-row col">\s*<div class="sir-info">\s*<div class="sir-title" data-i18n="wh\.events">/.test(html));
check('content group has data-grp', /data-grp="content"/.test(html));

check('HTML has beginnerEssentials (backup + RAM)', /id="beginnerEssentials"/.test(html) && /id="bQuickBackupBtn"/.test(html) && /id="bRamPresets"/.test(html));
// Rail shows Show-all pill in Beginner mode, keeps Show-beginner hidden in Pro mode
check('CSS shows railShowAll pill & hides railShowBeginner', /\.rail-showall\{/.test(css) && /\.rail-showbeginner\{display:none !important\}/.test(css));
check('applyBeginnerMode unhides railShowAll when beginner mode is on', /if\(sa\)sa\.hidden=!on_/.test(sh));

// Player inspector mini stats unpacking
const p03 = fs.readFileSync(path.join(root, 'src', 'renderer', 'js', '03-players.js'), 'utf8');
check('mini stats unpacks stats.stats custom', /stats\.stats\?\.\['minecraft:custom'\]/.test(p03));
check('renderPlayers deselects missing player on instance switch', /still\.hasData\)[\s\S]*?deselectPlayer\(\)/.test(p03));

// resetInstanceViews deselects missing player
check('resetInstanceViews deselects missing player', /resetInstanceViews\(\)\{[\s\S]*?deselectPlayer\(\)/.test(sh));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
