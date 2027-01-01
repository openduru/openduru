// 복구 사본: 묻는 창을 그냥 닫거나, 원본이 깨졌거나, 쓰다 실패하거나, 저장과 겹쳐도 저장하지 않은 내용을 잃지 않는다. main.js의 여는 함수를 그대로 떼어 돌린다
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { writeZip } from '../src/tools/zip.js';

const enc = (s) => new TextEncoder().encode(s), dec = (b) => b && new TextDecoder().decode(b);
const files = new Map(); let refuse = () => false, half = false, hold = null;
const api = {
  mkdir: async () => {}, exists: async (p) => files.has(p), remove: async (p) => { files.delete(p); }, readFile: async (p) => { if (!files.has(p)) throw new Error('없음'); return files.get(p); },
  writeFile: async (p, b) => { if (hold) await hold; if (refuse(p)) { if (half) files.set(p, b.slice(0, 1)); throw new Error('디스크가 가득 참'); } files.set(p, b.slice()); },
  rename: async (a, b) => { if (refuse(b)) throw new Error('쓸 수 없음'); files.set(b, files.get(a)); files.delete(a); },
};
globalThis.window = { __TAURI__: { path: { join: async (...a) => a.join('/'), appDataDir: async () => '/data' }, fs: api } };
const R = await import('../src/recovery.js'), P = 'D:\\일\\보고서.hwp', N = '보고서.hwp';
const kept = async (path = P, name = N) => dec((await R.findRecovery(path, name))?.bytes), left = () => [...files.keys()].filter((f) => f.startsWith('/data/recovery/') && !f.endsWith('list.json'));
const fresh = async () => { await R.recoveryIdle(); files.clear(); refuse = () => false; half = false; hold = null; };

test('새 사본을 쓰다 실패해도 앞의 사본이 남는다', async () => {
  for (const [what, bad] of [['문서', (p) => /\.hwp$/.test(p)], ['정보', (p) => /[0-9a-f]\.json/.test(p)], ['바꿔 끼우기', (p) => /[0-9a-f]\.json$/.test(p)]]) {
    await fresh(); const meta = { path: P, name: N, ext: 'hwp' };
    await R.writeRecovery(enc('하나'), meta); await R.writeRecovery(enc('둘'), meta);
    refuse = bad; half = true; await assert.rejects(R.writeRecovery(enc('셋'), meta), undefined, what); assert.equal(await kept(), '둘', what); assert.equal((await R.listRecovery()).length, 1);
    refuse = () => false; await R.writeRecovery(enc('넷'), meta); assert.equal(await kept(), '넷'); assert.equal(left().filter((f) => f.endsWith('.hwp')).length, 1, '쓰지 않는 사본은 치운다');
  }
  await fresh(); await R.writeRecovery(enc('하나'), { path: P, name: N, ext: 'hwp' }); refuse = (p) => p.includes('list.json'); half = true; await R.writeRecovery(enc('가'), { path: null, name: '새 문서 1.hwpx', ext: 'hwpx' }).catch(() => {});
  refuse = () => false; assert.deepEqual((await R.listRecovery()).map((r) => r.name), [N], '목록을 쓰다 멈춰도 앞의 목록이 남는다');
});
test('앞 판이 남긴 사본도 읽고, 지우면 형식마다 모두 지운다', async () => {
  for (const ext of ['hwp', 'hwpx', 'docx', 'xlsx', 'xlsm', 'pptx', 'pptm', 'ppsx', 'ppsm', 'potx']) {
    await fresh(); const path = `D:\\일\\가.${ext}`, name = `가.${ext}`; await R.writeRecovery(enc('하나'), { path, name, ext }); await R.writeRecovery(enc('둘'), { path, name, ext });
    await R.dropRecovery(path, name); assert.deepEqual(left(), [], ext); assert.deepEqual(await R.listRecovery(), []);
  }
  await fresh(); await R.writeRecovery(enc('하나'), { path: P, name: N, ext: 'hwp' }); const j = left().find((f) => f.endsWith('.json')), m = JSON.parse(dec(files.get(j))); delete m.file; files.set(j, enc(JSON.stringify(m)));
  assert.equal(await kept(), '하나'); await R.writeRecovery(enc('둘'), { path: P, name: N, ext: 'hwp' }); assert.equal(await kept(), '둘');
});
test('저장이나 닫기와 겹친 사본 쓰기는 버린다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] }); const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  try {
    for (const when of ['만드는 중', '쓰는 중']) {
      files.clear(); let go; const wait = new Promise((r) => { go = r; }), tab = { path: P, name: N, adapter: { dirty: true } };
      R.scheduleRecovery(tab, async () => { if (when === '만드는 중') await wait; return { bytes: enc('옛 내용'), ext: 'hwp' }; }, { idle: 30, every: 0 }); if (when === '쓰는 중') hold = wait;
      mock.timers.tick(30_000); await settle(); R.stopRecovery(tab); const gone = R.dropRecovery(P, N); tab.adapter.dirty = false; go(); await settle(); hold = null; await gone; assert.deepEqual(left(), [], when);
    }
    files.clear(); const said = [], tab = { path: P, name: N, adapter: { dirty: true } }; refuse = (p) => p.endsWith('.hwp'); R.scheduleRecovery(tab, async () => ({ bytes: enc('가'), ext: 'hwp' }), { idle: 30, every: 0, onFail: (e) => said.push(e.message) });
    for (const t of [30, 60, 60]) { mock.timers.tick(t * 1000); await settle(); } assert.equal(said.length, 1, '이어서 실패하면 한 번만 알린다');
    refuse = () => false; mock.timers.tick(60_000); await settle(); assert.equal(left().filter((f) => f.endsWith('.hwp')).length, 1, '스스로 다시 해 본다'); R.stopRecovery(tab);
  } finally { mock.timers.reset(); refuse = () => false; hold = null; }
});

// ---- 여는 쪽 ----
const main = fs.readFileSync('src/main.js', 'utf8').replace(/\r\n/g, '\n');
const cut = (from) => { const a = main.indexOf(from); assert.ok(a > 0, from); return main.slice(a, main.indexOf('\n}\n', a) + 3); };
const line = (from) => { const a = main.indexOf(from); assert.ok(a > 0, from); return main.slice(a, main.indexOf('\n', a) + 1); };
const code = [line('const askedOnce ='), line('const giveUp ='), ...['async function askRecovery(', 'async function openApart(', 'async function offerRecovery(', 'async function restoreLeft(', 'async function openSheetTab(', 'async function openBytes('].map(cut), line('async function soundZip(')].join('\n').replaceAll('import(', 'load(').replace('await (await load', 'await (await load');
/** 가짜 엔진: 'ok:'로 시작하는 문서만 열린다 */
class Doc {
  dirty = false; password = null; gone = false;
  constructor(bytes, name) { const s = dec(bytes).replace(/^PK[\s\S]*ok:/, 'ok:'); if (s === '암호') throw Object.assign(new Error('암호'), { needPassword: true }); if (!s.startsWith('ok:')) throw new Error('깨진 문서'); this.text = s; this.name = name; Doc.all.push(this); }
  static all = []; static async open(b, n) { return new Doc(b, n); }
  pageCount() { return 1; } dispose() { this.gone = true; }
}
const zipped = async (s) => { const z = await writeZip([{ name: '[Content_Types].xml', data: enc('<a/>') }]), t = enc(s), out = new Uint8Array(z.length + t.length); out.set(z); out.set(t, z.length); return out; };
async function app(answers = []) {
  Doc.all = []; const asked = [], said = [], tabs = [], recent = [];
  const mods = { './hwp-doc.js': { initHwp: async () => {}, HwpAdapter: Doc }, './word/word-doc.js': { WordAdapter: Doc }, './slides/slides-doc.js': { SlidesAdapter: Doc }, './write-lock.js': { readLock: async () => null, opens: async () => true }, './engine-guard.js': { ready: async () => {} }, './tools/tools-panel.js': { askPassword: async () => null }, './tools/zip.js': await import('../src/tools/zip.js'), './sheet/view.js': { setupSheetPage: () => ({}), openSheet: async ({ bytes, name }) => ({ editor: new Doc(bytes, name) }) }, './edit/auto-text.js': { refreshAuto() {} }, './edit/doc-ops.js': { DocOps: class {} } };
  const env = { readAt: () => 0, tabs, winKind: 'doc', showLeft() {}, routePaths: async () => true, routeBytes: async () => true, flatZoomed() {}, ...R, load: async (m) => mods[m], askChoice: async (q) => { asked.push(q); return answers.shift(); }, isApp: () => true, busy() {}, status() {}, notify: (t) => said.push(t), loadingOverHome() {}, formatReady: async () => true, isMedia: () => false, isArchive: () => false, isText: () => false, isSheet: (n) => /\.xls[xm]$/.test(n), isSlides: (n) => /\.pptx$/.test(n), applySubstitutes: async () => {}, hwpFlags: () => null, fingerprint: () => null, stoppable: (f) => f({}), openSteps: () => ({}),  fileOf: () => ({}), fmtErr: (e) => e.message, cannotOpen: () => '', saveTabView() {}, addRecent: (p) => recent.push(p), readPath: async (p) => api.readFile(p), console: { ...console, error() {}, warn() {} }, $: () => ({}), editing: {}, openUrl() {}, sheetEdited() {} };
  const fns = new Function('env', `with (env) { let activeTab = null, openings = 0, tabSeq = 0, newDocSeq = 0, sheetPage = null; const activateTab = (t) => { activeTab = t; }; ${code}; return { openBytes, offerRecovery }; }`)(env);
  return { ...fns, tabs, asked, said, recent };
}
const put = async (ext, bytes, text = 'ok:고친 것') => { await fresh(); const path = `D:\\일\\보고서.${ext}`; files.set(path, bytes); await R.writeRecovery(ext.startsWith('hwp') ? enc(text) : await zipped(text), { path, name: `보고서.${ext}`, ext }); return path; };
const ALL = ['hwp', 'hwpx', 'docx', 'xlsx', 'pptx'];
const tail = (s) => s?.slice(s.indexOf('ok:'));

test('묻는 창을 그냥 닫으면 열지 않고 사본은 그대로다', async () => {
  for (const ext of ALL) for (const a of ['cancel', undefined]) {
    const path = await put(ext, await zipped('ok:원본')), m = await app([a]); assert.equal(await m.openBytes(files.get(path), `보고서.${ext}`, path), false);
    assert.deepEqual([m.tabs.length, m.said.length, m.asked.length], [0, 0, 1], ext); assert.equal(m.asked[0].focus, 'restore', '엔터로 버리지 않는다'); assert.equal(tail(await kept(path, `보고서.${ext}`)), 'ok:고친 것'); assert.ok(Doc.all.every((d) => d.gone), `${ext}: 연 문서를 치운다`); await m.offerRecovery(); assert.equal(m.asked.length, 1, '앱을 켜며 바로 또 묻지 않는다');
  }
});
test('버리기는 원본을 다 연 뒤에 사본을 지운다', async () => {
  for (const ext of ALL) {
    let path = await put(ext, await zipped('ok:원본')), m = await app(['drop']); await m.openBytes(files.get(path), `보고서.${ext}`, path); await R.recoveryIdle(); assert.equal(m.tabs[0].adapter.text, 'ok:원본'); assert.equal(await kept(path, `보고서.${ext}`), undefined, ext);
    if (ext.startsWith('hwp')) continue;
    path = await put(ext, await zipped('깨짐')); m = await app(['drop']); await m.openBytes(files.get(path), `보고서.${ext}`, path); await R.recoveryIdle(); assert.equal(m.tabs.length, 0); assert.equal(tail(await kept(path, `보고서.${ext}`)), 'ok:고친 것', `${ext}: 원본을 못 열었으면 남긴다`);
  }
});
test('되살리면 원본 자리에 이어 저장할 수 있고 사본은 저장할 때까지 남는다', async () => {
  for (const ext of ALL) { const path = await put(ext, await zipped('ok:원본')), m = await app(['restore']); assert.equal(await m.openBytes(files.get(path), `보고서.${ext}`, path), true); const [t] = m.tabs; assert.deepEqual([t.path, t.adapter.dirty, t.adapter.text], [path, true, 'ok:고친 것'], ext); assert.equal(tail(await kept(path, `보고서.${ext}`)), 'ok:고친 것'); }
});
test('원본이 깨졌으면 사본을 자리 없는 새 문서로 연다. 원본은 건드리지 않고, 연 뒤에야 사본을 옮긴다', async () => {
  for (const ext of ALL) for (const start of [false, true]) {
    const path = await put(ext, enc('깨짐')), m = await app(['restore']); if (start) await m.offerRecovery(); else assert.equal(await m.openBytes(files.get(path), `보고서.${ext}`, path), true, ext); await R.recoveryIdle();
    const [t] = m.tabs; assert.deepEqual([m.tabs.length, t.path, t.name, t.adapter.dirty, t.adapter.text], [1, null, `보고서 (복구).${ext}`, true, 'ok:고친 것'], ext); assert.deepEqual(m.recent, []);
    assert.equal(dec(files.get(path)), '깨짐'); assert.equal(await kept(path, `보고서.${ext}`), undefined); const [now, ...more] = await R.listRecovery(); assert.deepEqual([more.length, now.name, now.path, now.key], [0, `보고서 (복구).${ext}`, null, R.copyKey(t)]); assert.equal(tail(dec((await R.findRecovery(null, null, now.key)).bytes)), 'ok:고친 것', '새 문서의 사본으로 남는다');
  }
});
test('이름이 같은 저장한 적 없는 문서들은 사본을 따로 가진다', async () => {
  await fresh(); const ext = 'hwpx', name = '새 문서 1.hwpx', meta = { path: null, name, ext }, texts = async () => { const out = []; for (const r of await R.listRecovery()) out.push(dec((await R.findRecovery(null, null, r.key)).bytes)); return out.sort(); };
  await R.writeRecovery(enc('ok:하나'), meta, undefined, R.newKey()); await R.writeRecovery(enc('ok:둘'), meta, undefined, R.newKey()); assert.deepEqual(await texts(), ['ok:둘', 'ok:하나']);
  const m = await app(['restore']); await m.offerRecovery(); await R.recoveryIdle(); assert.deepEqual(m.tabs.map((t) => t.adapter.text).sort(), ['ok:둘', 'ok:하나']); assert.deepEqual(await texts(), ['ok:둘', 'ok:하나'], '함께 되살려도 둘 다 남는다');
  // 되살린 뒤 고치면 저마다 제 사본에 이어 쓰고, 하나를 저장하거나 버려도 다른 것은 남는다
  const [a, b] = m.tabs, other = b.adapter.text; assert.notEqual(R.copyKey(a), R.copyKey(b)); mock.timers.enable({ apis: ['setTimeout'] });
  try { a.adapter.dirty = true; R.scheduleRecovery(a, async () => ({ bytes: enc('ok:더 고침'), ext }), { idle: 30, every: 0 }); mock.timers.tick(30_000); for (let i = 0; i < 60; i++) await Promise.resolve(); } finally { mock.timers.reset(); }
  assert.deepEqual(await texts(), ['ok:더 고침', other].sort()); await R.dropRecovery(a.path, a.name, R.copyKey(a)); assert.deepEqual(await texts(), [other]);
});
test('원본을 옮긴 문서의 사본은 새 문서의 것으로 바꾼다', async () => {
  const path = await put('hwp', enc('ok:원본')); files.delete(path); const m = await app(['restore']); await m.offerRecovery(); await R.recoveryIdle(); const list = await R.listRecovery();
  assert.deepEqual([m.tabs[0].path, m.tabs[0].adapter.text, list.length, list[0].path, list[0].key], [null, 'ok:고친 것', 1, null, R.copyKey(m.tabs[0])]); assert.equal(await kept(path, '보고서.hwp'), undefined);
});
test('원본도 사본도 열리지 않으면 사본을 지우지 않는다', async () => {
  for (const ext of ALL) { const path = await put(ext, enc('깨짐'), '이것도 깨짐'), m = await app(['restore']); assert.equal(await m.openBytes(files.get(path), `보고서.${ext}`, path), false); await R.recoveryIdle(); assert.equal(m.tabs.length, 0); assert.match(await kept(path, `보고서.${ext}`), /이것도 깨짐/, ext); }
  const path = await put('hwp', enc('깨짐')), m = await app(['cancel']); assert.equal(await m.openBytes(files.get(path), '보고서.hwp', path), false); assert.equal(m.asked[0].buttons.some((b) => b.a === 'drop'), false, '원본을 열 수 없으면 버리기를 권하지 않는다'); assert.equal(await kept(path, '보고서.hwp'), 'ok:고친 것');
});
test('암호를 묻다 그만두면 사본도 원본도 그대로다', async () => {
  const path = await put('hwp', enc('암호')), m = await app([]); await m.openBytes(files.get(path), '보고서.hwp', path); assert.deepEqual([m.tabs.length, m.asked.length], [0, 0]); assert.equal(await kept(path, '보고서.hwp'), 'ok:고친 것');
});
test('창을 닫기 전에 사본 정리가 끝나기를 기다린다', () => { const s = main.slice(main.indexOf('win.onCloseRequested(')); assert.ok(s.indexOf('await recoveryIdle();\n    await win.destroy()') > 0 && /sheetPage\.typing\(\)\)\) \{\n\s+await recoveryIdle\(\);[^}]+\} catch[^\n]+\n\s+return;/.test(s)); });

// ---- PDF와 손가락 기기 ----
test('PDF 사본은 원본과 고친 목록을 그대로 담고, 잘린 사본은 열지 않는다', async () => {
  const { pack, unpack } = await import('../src/pdf/snapshot.js');
  const doc = { entries: [{ src: 1, page: 0, rot: 90, marks: [{ type: 'rd', text: '가림' }] }], forms: { 0: { 이름: '도담' } }, sources: [{ name: '가.pdf', bytes: enc('하나'), took: true }, { name: '나.pdf', bytes: enc('둘둘'), took: false }], images: new Map([['p0', { bytes: enc('그림') }]]) };
  const b = pack(doc), r = unpack(b);
  assert.deepEqual([r.entries, r.forms], [doc.entries, doc.forms]); assert.deepEqual(r.sources.map((s) => [s.name, s.took, dec(s.bytes)]), [['가.pdf', true, '하나'], ['나.pdf', false, '둘둘']]); assert.deepEqual(r.images.map((v) => [v.id, dec(v.bytes)]), [['p0', '그림']]);
  for (const cut of [5, 20, b.length - 1]) assert.throws(() => unpack(b.subarray(0, cut)), /사본/); assert.throws(() => unpack(enc('%PDF-1.7 아무거나 아주 긴 글')), /사본/);
});
test('뒤로 갈 때는 기다리지 않고 바로 쓴다. 쉬지 않고 고쳐도 가벼운 문서는 30초마다 남긴다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] }); const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  try {
    files.clear(); refuse = () => false; hold = null; const tab = { path: P, name: N, adapter: { dirty: true } }, make = async () => ({ bytes: enc('가'), ext: 'hwp' }), count = () => left().filter((f) => f.endsWith('.hwp')).length;
    R.scheduleRecovery(tab, make); R.recoverNow(tab); await settle(); assert.equal(count(), 1); R.recoverNow(tab); R.recoverNow(null); R.recoverNow({});
    files.clear(); for (let t = 0; t < 32; t += 2) { R.scheduleRecovery(tab, make); mock.timers.tick(2000); await settle(); } assert.equal(count(), 1, '쉬지 않고 고치는 중');
    files.clear(); tab.recoveryCost = 5000; R.stopRecovery(tab); for (let t = 0; t < 60; t += 2) { R.scheduleRecovery(tab, make); mock.timers.tick(2000); await settle(); } assert.equal(count(), 0, '만드는 데 오래 걸리는 문서는 자주 만들지 않는다'); R.stopRecovery(tab);
  } finally { mock.timers.reset(); }
});
test('PDF만 고치던 모습으로 담고, 나머지는 제 형식으로 만든다', async () => {
  const a = (ext) => ({ defaultExt: () => ext, export: async (e) => `export ${e}`, snapshot: async () => 'snapshot' });
  for (const [kind, ext, want] of [['pdf', 'pdf', 'snapshot'], ['word', 'docx', 'export docx'], ['slides', 'pptx', 'export pptx'], ['hwp', 'hwp', 'export hwp'], ['sheet', 'xlsx', 'export xlsx'], ['text', 'txt', 'export txt']]) assert.deepEqual(await R.copyOf(kind, a(ext)), { bytes: want, ext });
});
