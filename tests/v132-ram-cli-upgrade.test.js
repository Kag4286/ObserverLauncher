// Regression tests for v13.2.0: RAM/JVM UX helpers, CLI/Headless fixes, Server Upgrade fixes, NOTICE parity.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0;
function ok(name, cond) {
  assert(cond, `FAIL: ${name}`);
  console.log(`PASS ${name}`);
  pass++;
}

const root = path.join(__dirname, '..');

// 1. Pure RAM/JVM helpers in 00-core.js
{
  const coreJs = fs.readFileSync(path.join(root, 'src', 'renderer', 'js', '00-core.js'), 'utf8');
  const start = coreJs.indexOf('function syncXmsXmxInArgs(');
  const end = coreJs.indexOf('function friendlyError(');
  const ctx = {};
  vm.runInNewContext(coreJs.slice(start, end) + '\nthis.syncXmsXmxInArgs=syncXmsXmxInArgs;this.analyzeJvmConfig=analyzeJvmConfig;', ctx);

  ok('syncXmsXmxInArgs updates -Xms and -Xmx in place', ctx.syncXmsXmxInArgs('-Xms2G -Xmx4G -XX:+UseG1GC', 8, 8) === '-Xms8G -Xmx8G -XX:+UseG1GC');
  ok('syncXmsXmxInArgs keeps empty string empty', ctx.syncXmsXmxInArgs('', 4, 4) === '');

  const okRes = ctx.analyzeJvmConfig({ minGB: 4, maxGB: 4, sysGB: 16, javaVersion: 21, jvmArgs: '-Xms4G -Xmx4G -Dusing.aikars.flags=x' });
  ok('analyzeJvmConfig healthy 4/16GB + Aikar detected', okRes.level === 'ok' && okRes.activePreset === 'aikar' && okRes.warnings.length === 0);

  const zgcBad = ctx.analyzeJvmConfig({ minGB: 6, maxGB: 6, sysGB: 16, javaVersion: 17, jvmArgs: '-Xms6G -Xmx6G -XX:+UseZGC' });
  ok('analyzeJvmConfig flags ZGC on Java 17 as bad', zgcBad.level === 'bad' && zgcBad.warnings.includes('zgc_java') && zgcBad.activePreset === 'zgc');

  const tight = ctx.analyzeJvmConfig({ minGB: 14, maxGB: 14, sysGB: 16, javaVersion: 21, jvmArgs: '' });
  ok('analyzeJvmConfig flags tight RAM headroom', tight.level === 'warn' && tight.warnings.includes('ram_tight'));

  const crit = ctx.analyzeJvmConfig({ minGB: 16, maxGB: 16, sysGB: 16, javaVersion: 21, jvmArgs: '' });
  ok('analyzeJvmConfig flags critical RAM exhaustion', crit.level === 'bad' && crit.warnings.includes('ram_crit'));

  const dupXmx = ctx.analyzeJvmConfig({ minGB: 4, maxGB: 4, sysGB: 16, javaVersion: 21, jvmArgs: '-Xmx4G -Xmx8G -XX:+UseG1GC' });
  ok('analyzeJvmConfig flags duplicate -Xmx', dupXmx.warnings.includes('dup_xmx'));
}

// 2. Headless & CLI fixes
{
  const headlessSrc = fs.readFileSync(path.join(root, 'src', 'headless.js'), 'utf8');
  ok('headless.js passes ctx to stopAllPinggy(ctx)', headlessSrc.includes('stopAllPinggy(ctx)') && !headlessSrc.includes('stopAllPinggy()'));
  ok('headless.js clears background timers on stop', headlessSrc.includes('clearInstHandles') && headlessSrc.includes('autoBackupTimer'));

  const cli = require('../src/cli.js');
  ok('cli COMMANDS includes content and updates', !!cli.COMMANDS.content && !!cli.COMMANDS.updates);
  ok('cli USAGE documents props, tunnel, headless', cli.USAGE.includes('props') && cli.USAGE.includes('tunnel') && cli.USAGE.includes('headless'));
}

// 3. Server Upgrade fixes
{
  const ovJs = fs.readFileSync(path.join(root, 'src', 'renderer', 'js', '07-overview.js'), 'utf8');
  const jiSrc = fs.readFileSync(path.join(root, 'src', 'main', 'java-installer.js'), 'utf8');
  ok('07-overview.js resets preflight on #upgVersionSelect change', ovJs.includes("$('#upgVersionSelect')?.addEventListener('change'") && ovJs.includes('_upgState.preflight=null'));
  ok('07-overview.js passes r.javaRequired to javaAutoInstall', ovJs.includes('window.observer.javaAutoInstall(r.javaRequired||undefined)'));
  ok('07-overview.js blocks closeUpgradeModal while _upgRunning', ovJs.includes('if(_upgRunning)return;'));
  ok('07-overview.js surfaces partial upgrade errors', ovJs.includes("t('upg.partialWarn'"));
  ok('java-installer.js accepts requestedMajor parameter', jiSrc.includes('async function autoInstallJava(ctx, requestedMajor)'));
}

// 4. NOTICE completeness & no em-dash
{
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const notice = fs.readFileSync(path.join(root, 'NOTICE'), 'utf8');
  for (const dep of Object.keys(pkg.dependencies || {})) {
    ok(`NOTICE documents dependency ${dep}`, notice.toLowerCase().includes(dep.toLowerCase()));
  }
  ok('NOTICE has zero em-dashes', !notice.includes('\u2014'));
}

console.log(`\nv132-ram-cli-upgrade: ${pass} passed, 0 failed`);
