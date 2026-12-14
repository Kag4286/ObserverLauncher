// Regression tests for v13.2.0 Player List integrity fixes:
// - parseServerLine: rank prefixes, wrapped/empty `/list` when count > 0, chat spoofing guard,
//   formerly-known-as join, case-insensitive join/leave.
// - serverFiles: UUID->name resolution from ops/whitelist/banned before .dat 8-char stub fallback,
//   and usercache.json deduplication by newest expiresOn.
// - 03-players.js: no window.wm.players offline leak into liveList, UUID+name merge preferring
//   real username over 8-char hex stub, avatarSkin passes `name` + headAvatarEpoch.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { serverFiles, parseServerLine, cleanPlayerToken } = require('../src/main/server-files.js');

let pass = 0;
function ok(name, cond) {
  assert(cond, `FAIL: ${name}`);
  console.log(`PASS ${name}`);
  pass++;
}

// 1. cleanPlayerToken
ok('cleanPlayerToken strips rank tags & AFK suffix', cleanPlayerToken('[Admin] [VIP] TheBoxKag (AFK)') === 'TheBoxKag');
ok('cleanPlayerToken preserves Bedrock dot prefix', cleanPlayerToken('.BedrockPlayer') === '.BedrockPlayer');
ok('cleanPlayerToken strips pipe prefix', cleanPlayerToken('Admin | Steve') === 'Steve');
ok('cleanPlayerToken rejects empty/garbage', cleanPlayerToken('   ') === null);

// 2. parseServerLine
{
  const live = { players: [] };
  parseServerLine('[20:00:01] [Server thread/INFO]: There are 2 of a max of 20 players online: [Admin] TheBoxKag, Steve (AFK)', live);
  ok('parseServerLine /list cleans prefixes & dedups', JSON.stringify(live.players) === JSON.stringify(['TheBoxKag', 'Steve']));

  // Wrapped /list with count > 0 and blank tail must NOT wipe online list
  parseServerLine('[20:00:06] [Server thread/INFO]: There are 2 of a max of 20 players online:', live);
  ok('parseServerLine /list count>0 blank tail preserves online players', live.players.length === 2);

  // Chat spoofing must NOT add fake players
  parseServerLine('[20:00:08] [Server thread/INFO]: <Steve> FakeGuy joined the game', live);
  ok('parseServerLine ignores chat join spoofing', !live.players.includes('FakeGuy'));

  // Formerly known as join
  parseServerLine('[20:00:10] [Server thread/INFO]: Alex (formerly known as OldAlex) joined the game', live);
  ok('parseServerLine handles formerly-known-as join', live.players.includes('Alex') && !live.players.includes('OldAlex'));

  // Case-insensitive leave
  parseServerLine('[20:00:12] [Server thread/INFO]: theboxkag left the game', live);
  ok('parseServerLine removes player case-insensitively on leave', !live.players.some(p => p.toLowerCase() === 'theboxkag'));

  // Count == 0 clears list
  parseServerLine('[20:00:15] [Server thread/INFO]: There are 0 of a max of 20 players online:', live);
  ok('parseServerLine /list count==0 clears online players', live.players.length === 0);
}

// 3. serverFiles: ops/whitelist name resolution & usercache dedup
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-plist-'));
  try {
    const uuidA = '6c58c566-b3ab-3b57-bbe9-052a287aa179';
    const uuidB = '736fc3a2-9149-3f28-aa1b-63ea44324478';
    fs.mkdirSync(path.join(tmp, 'world', 'playerdata'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'world', 'playerdata', `${uuidA}.dat`), Buffer.from([0x1f, 0x8b]));
    fs.writeFileSync(path.join(tmp, 'world', 'playerdata', `${uuidB}.dat`), Buffer.from([0x1f, 0x8b]));
    // uuidA is NOT in usercache.json, only in ops.json; uuidB has 2 usercache entries (old + new name)
    fs.writeFileSync(path.join(tmp, 'ops.json'), JSON.stringify([{ uuid: uuidA, name: 'TheBoxKag', level: 4 }]));
    fs.writeFileSync(path.join(tmp, 'usercache.json'), JSON.stringify([
      { uuid: uuidB, name: 'OldName', expiresOn: '2026-01-01 00:00:00 +0000' },
      { uuid: uuidB, name: 'NewName', expiresOn: '2026-12-01 00:00:00 +0000' },
    ]));
    const info = serverFiles(tmp);
    const pA = info.knownPlayers.find(p => p.uuid === uuidA);
    const pBList = info.knownPlayers.filter(p => p.uuid === uuidB);
    ok('serverFiles resolves .dat UUID name from ops.json (not 8-char hex stub)', pA && pA.name === 'TheBoxKag' && pA.hasData === true);
    ok('serverFiles deduplicates usercache.json keeping newest expiresOn name', pBList.length === 1 && pBList[0].name === 'NewName');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// 4. 03-players.js buildPlayerRows & avatar skin handling
{
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', '03-players.js'), 'utf8');
  ok('03-players.js does not inject window.wm.players into liveList', !js.includes('for(const wp of window.wm.players)'));
  ok('03-players.js getHeadAvatarHtml passes name to playerSkin', js.includes('window.observer.playerSkin(uuid || name, name)'));
  ok('03-players.js tracks headAvatarEpoch in renderPlayers signature', js.includes('headAvatarEpoch++') && js.includes(',headAvatarEpoch,'));

  // Run buildPlayerRows in a lightweight VM sandbox to verify UUID+name merge & no wm leak
  const fnStart = js.indexOf('function isUuidHexStub(');
  const fnEnd = js.indexOf('function badgeHtml(');
  const snippet = js.slice(fnStart, fnEnd);
  const ctx = {
    state: {
      running: true,
      live: { players: ['TheBoxKag'] },
      files: {
        knownPlayers: [{ name: '6c58c566', uuid: '6c58c566-b3ab-3b57-bbe9-052a287aa179', hasData: true }],
        ops: [{ name: 'TheBoxKag', uuid: '6c58c566-b3ab-3b57-bbe9-052a287aa179' }],
        whitelist: [],
        banned: [],
      },
    },
    window: { wm: { players: [{ name: 'OfflineGuy', uuid: 'aaaaaaaa-bbbb-3ccc-dddd-eeeeeeeeeeee' }] } },
  };
  vm.runInNewContext(snippet + '\nthis.__rows = buildPlayerRows();', ctx);
  const rows = ctx.__rows;
  ok('buildPlayerRows merges 8-char stub + real name by UUID into 1 row', rows.length === 1 && rows[0].name === 'TheBoxKag' && rows[0].hasData === true && rows[0].online === true && rows[0].op === true);
  ok('buildPlayerRows does not mark window.wm.players offline user as online', !rows.some(r => r.name === 'OfflineGuy'));
}

console.log(`\nplayer-list-integrity: ${pass} passed, 0 failed`);
