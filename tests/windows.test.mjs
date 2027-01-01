// 종류별 창의 화면 쪽: 여기서 열지 묻고, 다른 창의 것은 내용까지 건네고, 열어 둔 파일이 바뀔 때만 알린다. 어느 창인지 정하는 규칙은 src-tauri/src/wins.rs의 시험이 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const calls = [], answer = {}, tauri = { core: { invoke: async (cmd, args, more) => { calls.push([cmd, args, more]); const a = answer[cmd]; if (a instanceof Error) throw a; return a; } } };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Windows' }, configurable: true });
globalThis.document = { documentElement: { dataset: {} } }; globalThis.location = { search: '' }; globalThis.window = { __TAURI__: tauri };
const w = await import('../src/ui/windows.js'), names = () => calls.splice(0).map((c) => c[0]);

test('창의 종류를 받아 색을 바꾸고, 홈은 문서 창에 맡긴다', async () => {
  assert.equal(await w.homeHere(), true); assert.deepEqual(names(), [], '문서 창은 묻지 않는다');
  answer.window_start = { kind: 'archive', items: [] }; await w.startWindow(); assert.equal(document.documentElement.dataset.win, 'archive'); assert.equal(w.winKind, 'archive');
  answer.window_home = false; assert.equal(await w.homeHere(), false);
  answer.window_start = { kind: 'doc', items: [] }; await w.startWindow(); assert.equal('win' in document.documentElement.dataset, false); names();
});
test('여기서 열 것은 내용을 넘기지 않고, 다른 창의 것은 이름까지 온전히 건넨다', async () => {
  const b = new Uint8Array([1, 2]);
  answer.window_route = true; assert.equal(await w.routeBytes(b, '가.hwp'), true); assert.deepEqual(names(), ['window_route']);
  answer.window_route = false; assert.equal(await w.routeBytes(b, '가 “나”.hwp', { fresh: true }), false);
  const [, bytes, more] = calls.splice(0)[1], head = more.headers['x-what']; assert.equal(bytes, b); assert.match(head, /^[\x20-\x7e]+$/); assert.deepEqual(JSON.parse(head), { name: '가 “나”.hwp', none: false, opts: { fresh: true } });
  await w.routeBytes(null, '새 문서 1.docx', { fresh: true, blank: true }); assert.equal(JSON.parse(calls.splice(0)[1][2].headers['x-what']).none, true);
});
test('묻거나 건네지 못하면 잃지 않고 보던 창에서 연다', async () => {
  answer.window_route = new Error('x'); assert.equal(await w.routePaths(['C:\\가.hwp']), true); assert.equal(await w.routeBytes(new Uint8Array(1), '가.hwp'), true);
  answer.window_route = false; answer.window_give = new Error('x'); const warn = console.warn; console.warn = () => {}; assert.equal(await w.routeBytes(new Uint8Array(1), '가.hwp'), true); console.warn = warn; names();
});
test('열어 둔 파일이 바뀔 때만 알린다', () => {
  const home = { kind: 'home', path: null }, doc = { kind: 'hwp', path: 'C:\\가.hwp' };
  w.tellTabs([home]); w.tellTabs([home]); w.tellTabs([home, doc]); assert.deepEqual(calls.splice(0).map((c) => c[1]), [{ files: [], empty: true }, { files: ['C:\\가.hwp'], empty: false }]);
  w.tellTabs([home, doc], true); assert.equal(names().length, 1);
});
test('웹과 안드로이드는 늘 한 창이다', async () => {
  delete globalThis.window.__TAURI__; assert.equal(await w.routePaths(['/가.zip']), true); assert.equal(await w.routeBytes(new Uint8Array(1), '가.zip'), true); assert.equal(await w.startWindow(), null); w.tellTabs([]); assert.deepEqual(calls, []); globalThis.window.__TAURI__ = tauri;
});
test('새 창에도 앱 창의 권한이 있다', () => {
  const { windows } = JSON.parse(fs.readFileSync('src-tauri/capabilities/default.json', 'utf8')); assert.deepEqual(windows, ['main', 'w*']);
  assert.match(fs.readFileSync('src-tauri/src/wins.rs', 'utf8'), /format!\("w\{\}"/);
});
