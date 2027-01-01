// 문서 열기: 오래 걸리면 취소할 수 있고 스스로 끊지는 않는다. 못 열면 엔진을 치우고, 여는 길마다 크기 제한이 같고, 이미 연 파일은 다시 읽지 않는다
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (/\/ui\/icons\.js$/.test(url) ? { format: 'module', source: fs.readFileSync(new URL(url), 'utf8').replace(/import\.meta\.glob\(.*\)/g, '{}'), shortCircuit: true } : url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, url.endsWith('.json') ? { ...ctx, importAttributes: { type: 'json' } } : ctx)) });
const main = fs.readFileSync('src/main.js', 'utf8').replace(/\r\n/g, '\n');
const cut = (from) => { const a = main.indexOf(from); assert.ok(a > 0, from); return main.slice(a, main.indexOf('\n}\n', a) + 3); };
const { MOST, readBlob, samePath, fits } = await import('../src/platform.js');
const settle = () => new Promise((r) => { setImmediate(r); });

function wait() {
  const b = { hidden: true, onclick: null }, giveUp = () => Object.assign(new Error('cancelled'), { cancelled: true });
  return { b, stoppable: new Function('$', 'giveUp', 'STOP_AFTER', `${cut('async function stoppable(')}; return stoppable;`)(() => b, giveUp, 8000) };
}
test('8초가 지나면 취소가 보이고, 누르지 않으면 끝까지 기다린다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { b, stoppable } = wait(); let done; const job = stoppable(() => new Promise((r) => { done = r; }));
    mock.timers.tick(7999); assert.equal(b.hidden, true); mock.timers.tick(1); assert.equal(b.hidden, false); mock.timers.tick(3_600_000); assert.equal(b.hidden, false, '한 시간이 지나도 스스로 끊지 않는다'); done('연 문서'); assert.equal(await job, '연 문서'); assert.deepEqual([b.hidden, b.onclick], [true, null]);
    await stoppable(async () => 1); mock.timers.tick(9000); assert.equal(b.hidden, true, '빨리 열리면 보이지 않는다');
    await assert.rejects(stoppable(async () => { throw new Error('깨짐'); }), /깨짐/); mock.timers.tick(9000); assert.equal(b.hidden, true);
  } finally { mock.timers.reset(); }
});
test('취소하면 바로 돌아오고, 늦게 열린 문서는 치운다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    for (const how of ['dispose', 'close']) {
      const { b, stoppable } = wait(); let done, cutOff = false, gone = 0; const job = stoppable((signal) => { signal.addEventListener('abort', () => { cutOff = true; }); return new Promise((r) => { done = r; }); });
      mock.timers.tick(8000); b.onclick(); await assert.rejects(job, (e) => e.cancelled); assert.ok(cutOff); assert.equal(b.hidden, true); done({ [how]() { gone++; } }); await settle(); assert.equal(gone, 1, how);
    }
  } finally { mock.timers.reset(); }
});
/** 답하지 않는 일꾼 */
const silent = []; globalThis.Worker = class { constructor() { this.on = true; silent.push(this); } postMessage() {} terminate() { this.on = false; } };
test('답하지 않는 엔진도 취소하면 끝난다', async () => {
  const { DeckSession } = await import('../src/slides/session.js'), { SlidesAdapter } = await import('../src/slides/slides-doc.js'), { openSheet } = await import('../src/sheet/view.js'), { WordSession } = await import('../src/word/session.js');
  assert.ok(DeckSession);
  for (const [name, open] of [['파워포인트', (signal) => SlidesAdapter.open(new Uint8Array([1]), '가.pptx', undefined, signal)], ['엑셀', (signal) => openSheet({ bytes: new Uint8Array([0x50, 0x4b, 3, 4]), name: '가.xlsx', path: null, busy() {}, signal })]]) {
    silent.length = 0; const c = new AbortController(), job = open(c.signal); job.catch(() => {}); await settle(); assert.equal(silent.filter((w) => w.on).length, 1, name); c.abort(); await assert.rejects(job); assert.equal(silent.filter((w) => w.on).length, 0, name);
  }
  // 워드 엔진이 뜨는 동안 취소해도 뜬 엔진을 남기지 않는다
  let up, closed = 0; const s = new WordSession(() => new Promise((r) => { up = r; })), job = s.open(new Uint8Array([0x50, 0x4b])); s.close(); up({ call: () => new Promise(() => {}), close: () => { closed++; } }); await assert.rejects(job); assert.equal(closed, 1);
});
test('여는 길마다 크기 제한이 같다', async () => {
  let read = 0; const file = (size) => ({ name: '큰.pdf', size, arrayBuffer: async () => { read++; return new ArrayBuffer(4); } });
  await assert.rejects(readBlob(file(MOST + 1)), (e) => e.tooBig); assert.equal(read, 0, '읽기 전에 막는다'); assert.equal((await readBlob(file(MOST))).length, 4); assert.throws(() => fits(MOST + 1), /1\.0GB까지/);
  const said = [], opened = [], openFile = new Function('env', `with (env) { ${cut('async function openFile(').replace('async function', 'return async function')} }`)({ isMedia: () => false, readBlob, notify: (t) => said.push(t), fmtErr: (e) => e.message, openBytes: async (b, n) => opened.push(n), busy() {}, loadingOverHome() {} });
  await openFile(file(MOST + 1)); await openFile(file(10)); assert.deepEqual([said.length, opened], [1, ['큰.pdf']]); assert.match(said[0], /너무 큽니다/);
});
test('이미 연 파일은 디스크에서 다시 읽지 않고 그 탭을 보인다', async () => {
  const tab = { path: 'D:\\일\\가.hwp' }, shown = [], env = { openings: 0, busy() {}, stoppable: (f) => f(), tabs: [tab], samePath, activateTab: (t) => shown.push(t), status() {}, formatReady: async () => true, isMedia: () => false, isArchive: () => false, isApp: () => true, deskApp: () => false, readPath: async () => { throw new Error('읽음'); }, openBytes() {} };
  const openPath = new Function('env', `with (env) { ${cut('async function openPath(').replace('async function', 'return async function')} }`)(env);
  await openPath('d:/일/가.HWP'); assert.deepEqual(shown, [tab]); await assert.rejects(openPath('D:\\일\\나.hwp'), /읽음/);
});
test('iOS 태블릿의 최근 문서(북마크)는 앱이 다시 연다', async () => {
  const asked = [], env = { window: { duruOpen: (u) => asked.push(u) } };
  const openPath = new Function('env', `with (env) { ${cut('async function openPath(').replace('async function', 'return async function')} }`)(env);
  globalThis.DuruApple = {}; try { await openPath('Ym9va21hcms/K3A='); } finally { delete globalThis.DuruApple; }
  assert.deepEqual(asked, ['Ym9va21hcms/K3A=']);
});
test('텍스트나 압축을 연 뒤에 홈이 뒤에 남지 않는다', () => {
  for (const [activeTab, hidden] of [[null, false], [{ kind: 'home' }, false], [{ kind: 'text' }, true], [{ kind: 'archive' }, true]]) {
    const el = { hidden: true, classList: { toggle() {} } };
    new Function('$', 'activeTab', `${cut('function loadingOverHome(')}; loadingOverHome(false);`)(() => el, activeTab); assert.equal(el.hidden, hidden, activeTab?.kind);
  }
});
