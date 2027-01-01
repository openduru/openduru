// 버전을 적는 자리 다섯 곳이 모두 같은가. 하나를 빠뜨리면 설치 파일이 옛 번호로 나온다.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'), json = (p) => JSON.parse(read(p)).version, want = json('package.json');
test('앱의 버전이 어디서나 같다', () => {
  const got = { 'package-lock.json': json('package-lock.json'), 'tauri.conf.json': json('src-tauri/tauri.conf.json'), 'tauri.android.conf.json': json('src-tauri/tauri.android.conf.json'), 'Cargo.toml': /^version = "(.+)"/m.exec(read('src-tauri/Cargo.toml'))[1], 'Cargo.lock': /name = "openduru"\nversion = "(.+)"/.exec(read('src-tauri/Cargo.lock'))[1] };
  for (const [name, v] of Object.entries(got)) assert.equal(v, want, name);
});
test('엔진의 버전이 어디서나 같다', () => { const lock = JSON.parse(read('package-lock.json')).packages['vendor/rhwp-core']; assert.equal(lock.version, json('vendor/rhwp-core/package.json')); });
// 시험판은 정식판보다 올림 번호가 작아야 플레이에 정식판을 올릴 수 있다. 정식판에서는 적어 둔 번호를 지운다
test('안드로이드의 올림 번호', () => {
  const code = JSON.parse(read('src-tauri/tauri.android.conf.json')).bundle?.android?.versionCode, [a, b, c] = want.split('-')[0].split('.').map(Number), full = a * 1e6 + b * 1e3 + c;
  if (want.includes('-')) assert.ok(code < full && code > full - 100, `시험판은 ${full - 99}~${full - 1}`); else assert.equal(code, undefined, '정식판에서는 versionCode를 지운다');
});
