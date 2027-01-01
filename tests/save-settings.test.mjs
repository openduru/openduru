// 저장 설정: 백업 파일(.bak), 쉴 때·무조건 자동 저장(복구 사본). 앱의 파일 기능은 메모리로 흉내 낸다.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });

const files = new Map(), enc = (s) => new TextEncoder().encode(s), text = (p) => new TextDecoder().decode(files.get(p));
let refuse = null;
globalThis.window = { __TAURI__: {
  path: { join: async (...a) => a.join('/'), appDataDir: async () => '/data' },
  fs: {
    mkdir: async () => {}, exists: async (p) => files.has(p), remove: async (p) => { files.delete(p); },
    readFile: async (p) => files.get(p), writeFile: async (p, b) => { if (p === refuse) throw new Error('쓸 수 없음'); files.set(p, b); },
    rename: async (a, b) => { if (b === refuse) throw new Error('쓸 수 없음'); files.set(b, files.get(a)); files.delete(a); },
  },
} };
const { writeToPath } = await import('../src/platform.js');

// 백업 파일은 바로 앞의 것 하나만 남는다
const P = '/doc/문서.hwp';
assert.equal((await writeToPath(P, enc('1'), { bak: true })).bak, undefined, '새 파일이면 남길 것이 없다');
assert.ok(!files.has(`${P}.bak`));
assert.equal((await writeToPath(P, enc('2'), { bak: true })).bak, true);
await writeToPath(P, enc('3'), { bak: true });
assert.equal(text(P), '3'); assert.equal(text(`${P}.bak`), '2');
await writeToPath(P, enc('4'));
assert.equal(text(`${P}.bak`), '2', '꺼 두면 건드리지 않는다');
refuse = `${P}.bak`;
assert.equal((await writeToPath(P, enc('5'), { bak: true })).bak, false, '백업을 못 만들어도 저장은 한다');
assert.equal(text(P), '5'); refuse = null;

// 자동 저장
mock.timers.enable({ apis: ['setTimeout'] });
const { scheduleRecovery, stopRecovery, findRecovery, dropRecovery, writeRecovery, listRecovery } = await import('../src/recovery.js');
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
let wrote = 0;
const tab = { path: P, name: '문서.hwp', adapter: { dirty: true } }, make = async () => { wrote++; return { bytes: enc(`사본${wrote}`), ext: 'hwp' }; };
const go = async (sec) => { mock.timers.tick(sec * 1000); await settle(); };
const opt = { idle: 30, every: 1 };
scheduleRecovery(tab, make, opt); await go(29); assert.equal(wrote, 0);
await go(1); assert.equal(wrote, 1, '30초 조용하면 쓴다');
assert.equal(new TextDecoder().decode((await findRecovery(P, '문서.hwp')).bytes), '사본1');
for (let i = 0; i < 13; i++) { scheduleRecovery(tab, make, opt); await go(10); }
assert.equal(wrote, 3, '10초마다 고쳐도 1분에 한 번은 쓴다');
stopRecovery(tab); await go(600); assert.equal(wrote, 3, '저장하면 멈춘다');
scheduleRecovery(tab, make, { idle: 0, every: 0 }); await go(6000); assert.equal(wrote, 3, '둘 다 끄면 쓰지 않는다');
scheduleRecovery({ ...tab, noRecovery: true }, make, opt); await go(600); assert.equal(wrote, 3, '암호 문서는 쓰지 않는다');
await dropRecovery(P, '문서.hwp'); assert.equal(await findRecovery(P, '문서.hwp'), null);

// 앱을 켤 때 보여 줄 목록: 저장한 적 없는 문서도 들어간다
await Promise.all([writeRecovery(enc('가'), { path: null, name: '새 문서 1.hwpx', ext: 'hwpx' }), writeRecovery(enc('나'), { path: P, name: '문서.hwp', ext: 'hwp' })]);
const left = await listRecovery();
assert.deepEqual(left.map((r) => [r.path, r.name]).sort(), [[P, '문서.hwp'], [null, '새 문서 1.hwpx']].sort());
const first = left.find((r) => !r.path);
assert.equal(new TextDecoder().decode((await findRecovery(null, null, first.key)).bytes), '가');
// 앱을 다시 켜면 같은 이름의 새 문서가 앞의 사본을 덮지 않는다
await new Promise((r) => { const t = Date.now(); while (Date.now() === t); r(); });
const again = await import('../src/recovery.js?again');
await again.writeRecovery(enc('다'), { path: null, name: '새 문서 1.hwpx', ext: 'hwpx' });
assert.equal((await listRecovery()).length, 3);
await again.dropRecovery(null, null, first.key); await dropRecovery(P, '문서.hwp');
assert.deepEqual((await again.listRecovery()).map((r) => r.name), ['새 문서 1.hwpx']);
files.set('/data/recovery/list.json', enc('깨진 파일')); assert.deepEqual(await listRecovery(), []);

// 설정의 처음 값
const { baseOf, SETTINGS } = await import('../src/ui/settings-page.js');
assert.deepEqual(['save.bak', 'save.idle', 'save.every', 'save.also'].map(baseOf), [false, '30', 'auto', 'none']);
for (const i of SETTINGS.find((g) => g.id === 'save').items.filter((v) => v.kind === 'select')) assert.ok(i.options.some(([v]) => v === i.base), i.title);
console.log('저장 설정 통과');
process.exit(0);
