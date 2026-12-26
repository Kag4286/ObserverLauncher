const assert = require('assert');
const {
  getHorizonPlatform,
  isHorizonServerRelease,
  isOfficialHorizonUrl,
  parseSignedReleasesIndex,
  extractVersionsFromReleases,
  listVersions,
  HORIZON_REPO,
} = require('../src/main/adapters/horizon.js');

let pass = 0;
function ck(name, cond) {
  assert(cond, name);
  pass++;
  console.log(`PASS ${name}`);
}

// 1. Official host allowlist (blocks impersonator/malware domains)
ck('HORIZON_REPO points to horizon-rust/horizon', HORIZON_REPO === 'horizon-rust/horizon');
ck('allows dl.playhorizon.dev HTTPS', isOfficialHorizonUrl('https://dl.playhorizon.dev/dist/releases.json'));
ck('allows github.com HTTPS', isOfficialHorizonUrl('https://github.com/horizon-rust/horizon/releases/download/nightly/horizon-windows-x86_64.zip'));
ck('allows Mojang piston-data HTTPS', isOfficialHorizonUrl('https://piston-data.mojang.com/v1/objects/abc/server.jar'));
ck('blocks impersonator horizonlauncher.net', !isOfficialHorizonUrl('https://horizonlauncher.net/download/horizon.exe'));
ck('blocks non-HTTPS http://dl.playhorizon.dev', !isOfficialHorizonUrl('http://dl.playhorizon.dev/dist/releases.json'));
ck('blocks arbitrary attacker domain', !isOfficialHorizonUrl('https://evil.example.com/horizon.zip'));

// 2. Platform resolution
const winX64 = getHorizonPlatform({ platform: 'win32', arch: 'x64' });
ck('win32 x64 supported with horizon-windows-x64.zip', winX64.supported && winX64.assetName === 'horizon-windows-x64.zip' && winX64.binaryName === 'horizon-server.exe');

const winArm = getHorizonPlatform({ platform: 'win32', arch: 'arm64' });
ck('win32 arm64 supported', winArm.supported && winArm.assetName === 'horizon-windows-arm64.zip');

const macArm = getHorizonPlatform({ platform: 'darwin', arch: 'arm64' });
ck('darwin arm64 supported', macArm.supported && macArm.assetName === 'horizon-macos-arm64.zip' && macArm.binaryName === 'horizon-server');

const linuxX64 = getHorizonPlatform({ platform: 'linux', arch: 'x64' });
ck('linux x64 supported', linuxX64.supported && linuxX64.assetName === 'horizon-server-linux-x86_64.tar.gz');

const linuxArm = getHorizonPlatform({ platform: 'linux', arch: 'arm64' });
ck('linux arm64 explicitly unsupported with reason', linuxArm.supported === false && /arm64/i.test(linuxArm.unsupportedReason || ''));

// 3. Signed releases.json parsing
const mockIndex = {
  payload: JSON.stringify({
    releases: [
      {
        tag: 'nightly-2026-12-21-abc1234',
        published_at: '2026-12-21T01:00:00Z',
        assets: [
          { name: 'horizon-windows-x64.zip', url: 'https://dl.playhorizon.dev/dist/nightly/horizon-windows-x64.zip', sha256: 'a'.repeat(64) },
          { name: 'horizon-evil.zip', url: 'https://horizonlauncher.net/bad.zip', sha256: 'b'.repeat(64) },
        ],
      },
    ],
  }),
};
const parsedIdx = parseSignedReleasesIndex(mockIndex);
ck('parseSignedReleasesIndex extracts nightly release', parsedIdx.length === 1 && parsedIdx[0].tag_name === 'nightly-2026-12-21-abc1234');
ck('parseSignedReleasesIndex drops untrusted host assets', parsedIdx[0].assets.length === 1 && parsedIdx[0].assets[0].name === 'horizon-windows-x64.zip');
ck('isHorizonServerRelease recognizes server release', isHorizonServerRelease(parsedIdx[0]));
ck('isHorizonServerRelease rejects launcher-only release', !isHorizonServerRelease({ tag_name: 'launcher@1.0.0', assets: [{ name: 'horizon-launcher.exe' }] }));

// 4. Version ordering (rolling nightly -> newest immutable nightlies -> legacy stable)
const vers = extractVersionsFromReleases([
  { tag_name: 'v0.2.97', prerelease: false, assets: [{ name: 'horizon-windows-x86_64.zip' }] },
  { tag_name: 'nightly-2026-12-19-111', prerelease: true, assets: [{ name: 'horizon-windows-x86_64.zip' }] },
  { tag_name: 'nightly-2026-12-21-222', prerelease: true, assets: [{ name: 'horizon-windows-x86_64.zip' }] },
  { tag_name: 'nightly', prerelease: true, assets: [{ name: 'horizon-windows-x86_64.zip' }] },
]);
ck('extractVersionsFromReleases orders nightly first, then newest immutable nightly, then legacy v0.2.97',
  vers[0] === 'nightly' && vers[1] === 'nightly-2026-12-21-222' && vers[2] === 'nightly-2026-12-19-111' && vers[3] === 'v0.2.97');

const fallbackVers = listVersions();
ck('listVersions returns non-empty array with nightly', Array.isArray(fallbackVers) && fallbackVers.includes('nightly'));

console.log(`\n${pass} passed, 0 failed`);
