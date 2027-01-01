// 저장의 흐름: 다른 이름으로 저장한 뒤의 Ctrl+S, 원본 남기기, 임시 파일. main.js의 저장 함수를 그대로 떼어 메모리 파일로 돌린다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';


const enc = (s) => new TextEncoder().encode(s), same = (p) => p.replace(/\//g, '\\').toLowerCase();
/** 윈도우처럼 대소문자를 가리지 않는 메모리 디스크 */
class Disk {
  files = new Map(); refuse = () => false;
  get(p) { const f = this.files.get(same(p)); return f && new TextDecoder().decode(f); }
  put(p, s) { this.files.set(same(p), enc(s)); }
  names() { return [...this.files.keys()].filter((n) => !n.includes('\\backup\\')).sort(); }
  api() {
    const stop = (p) => { if (this.refuse(same(p))) throw new Error('쓸 수 없음'); };
    return { mkdir: async () => {}, exists: async (p) => this.files.has(same(p)), remove: async (p) => { this.files.delete(same(p)); }, readFile: async (p) => { const f = this.files.get(same(p)); if (!f) throw new Error('없음'); return f; },
      writeFile: async (p, b, o = {}) => { stop(p); if (o.createNew && this.files.has(same(p))) throw new Error('이미 있음'); this.files.set(same(p), o.append ? Buffer.concat([this.files.get(same(p)), b]) : b.slice()); }, rename: async (a, b) => { stop(b); this.files.set(same(b), this.files.get(same(a))); this.files.delete(same(a)); } };
  }
}
let disk = new Disk();
globalThis.window = { __TAURI__: { path: { join: async (...a) => a.join('\\'), appDataDir: async () => 'C:\\data' }, get fs() { return disk.api(); } } };
const platform = await import('../src/platform.js'), main = fs.readFileSync('src/main.js', 'utf8').replace(/\r\n/g, '\n');
const cut = (from) => { const a = main.indexOf(from); assert.ok(a > 0, from); return main.slice(a, main.indexOf('\n}\n', a) + 3); };
const DOC = {
  sheet: { ext: 'xlsx', what: '엑셀' }, word: { ext: 'docx', what: '워드' }, slides: { ext: 'pptx', what: '파워포인트' }, hwp: { ext: 'hwp' }, hwpx: { ext: 'hwpx', kind: 'hwp' }, pdf: { ext: 'pdf' },
};
/** 문서 탭 하나를 연 앱. answers: 묻는 창에 차례로 할 대답 */
function app(type, { path = `D:\\일\\보고서.${DOC[type].ext}`, text = '원본', answers = [] } = {}) {
  const d = DOC[type], kind = d.kind || type, asked = [], said = [], recent = []; disk = new Disk(); if (path) disk.put(path, text);
  const a = { text, dirty: false, edits: 0, defaultExt: () => d.ext, saveFormats: () => (kind === 'hwp' ? ['hwp', 'hwpx'] : [d.ext]).map((ext) => ({ ext })), export: async (ext) => enc(ext === d.ext ? a.text : `${ext}:${a.text}`) };
  const tab = { id: 1, adapter: a, kind, name: path ? path.split('\\').pop() : `새 문서 1.${d.ext}`, path, bytes: enc(text), disk: platform.fingerprint(enc(text)), hwpSaveAsked: kind === 'hwp' }, tabs = [tab], state = { ...tab, adapter: a };
  const env = { hasPages: (t) => !!t.adapter && t.kind !== 'sheet', tabs, state, settings: {}, sheetPage: { settle: async () => true }, editing: { word: { settle: async () => {} }, staleToc: () => '' }, hwpFlags: () => null, DOC_END: /\.(hwpx?|pdf|docx|pptx|xlsx|xlsm)$/i, webSaves: () => false, webFiles: null, busy() {}, status: (t) => said.push(t), notify: (t) => said.push(t), fmtErr: (e) => e.message, updateTitle() {}, addRecent: (p) => recent.push(p), stopRecovery() {}, dropRecovery: async () => {}, copyKey: () => null, renderTabs() {}, exportPdfBytes: async (_, { adapter }) => enc(`pdf:${adapter.text}`), openBytes: async (bytes, name, path) => { const b = { ...a, text: new TextDecoder().decode(bytes), defaultExt: () => 'hwpx', dirty: false }; tabs.push({ id: 9, adapter: b, kind, name, path, bytes }); }, closeTab: (t) => tabs.splice(tabs.indexOf(t), 1), askChoice: async (q) => { asked.push(q.title); return answers.shift(); }, ...platform, isApp: () => true, pickSavePath: async () => answers.shift(), window: globalThis.window };
  const f = new Function('env', `with (env) { let activeTab = tabs[0]; ${main.match(/^const madeAlso = .*$/m)[0]}\n${['webPlace', 'saveTab', 'saveAlso', 'saveEditedAsHwpx', ...(main.includes('async function convertToHwpx(') ? ['convertToHwpx'] : [])].map((n) => cut(`async function ${n}(`)).join('')}${cut('function tookPlace(')}
    return { saveTab, saveAlso, bar: () => ${main.match(/go\.onclick = \(\) => (\w+)\(tab\)/)[1]}(tabs[0]) }; }`)(env), { saveTab } = f;
  return { a, tab, tabs, state, asked, said, recent, edit: (t) => { a.text = t; a.dirty = true; a.edits++; }, save: (ext, p) => saveTab(tab, ext, p), path, env, saveAlso: f.saveAlso, bar: f.bar };
}

for (const type of Object.keys(DOC)) test(`${type}: 다른 이름으로 저장하면 그 사본이 지금 문서가 되고, 이어서 Ctrl+S를 눌러도 원본은 그대로다`, async () => {
  const m = app(type), ext = DOC[type].ext, copy = `D:\\일\\사본.${ext}`; m.edit('고침'); await m.save(ext, copy);
  assert.equal(disk.get(copy), '고침'); assert.equal(disk.get(m.path), '원본'); assert.deepEqual([m.tab.path, m.tab.name, m.state.path, m.state.name, m.a.dirty], [copy, `사본.${ext}`, copy, `사본.${ext}`, false]);
  await m.save(); assert.equal(disk.get(m.path), '원본', '고치지 않고 Ctrl+S'); m.edit('또 고침'); await m.save(); assert.equal(disk.get(m.path), '원본', '고치고 Ctrl+S'); assert.equal(disk.get(copy), '또 고침'); assert.deepEqual(m.asked, [], '사본은 우리가 만든 파일이라 묻지 않는다');
});

test('다른 형식으로 내보내면 지금 문서는 저장하지 않은 채로 남는다', async () => {
  const m = app('hwpx'); m.edit('고침'); await m.save('hwp', 'D:\\일\\사본.hwp'); assert.equal(disk.get('D:\\일\\사본.hwp'), 'hwp:고침'); assert.deepEqual([m.tab.path, m.a.dirty], [m.path, true]);
  assert.match(main, /if \(path && ext === 'hwpx'[^\n]*saveEditedAsHwpx\(activeTab, path\)/, 'HWP를 HWPX로 저장하면 그 HWPX가 지금 문서가 된다'); assert.match(main, /ext === 'pdf' && state\.kind !== 'pdf'\) return exportPdf/, 'PDF는 다른 이름으로 저장');
});
test('고치지 않고 Ctrl+S를 누르면 쓰지 않는다. 파일이 없어졌으면 다시 쓴다', async () => {
  for (const type of Object.keys(DOC)) { const m = app(type); disk.put(m.path, '다른 프로그램이 고침'); await m.save(); assert.equal(disk.get(m.path), '다른 프로그램이 고침', type); assert.deepEqual([m.asked, m.said], [[], ['변경 내용 없음']]); }
  const m = app('sheet', { answers: ['over'] }); disk.files.clear(); await m.save(); assert.equal(disk.get(m.path), '원본');
});
test('다른 탭에 열려 있는 파일 위에는 저장하지 않는다', async () => {
  const m = app('sheet'), other = 'D:\\일\\다른.xlsx'; disk.put(other, '남의 것'); m.tabs.push({ path: 'd:/일/다른.XLSX' }); m.edit('고침'); await m.save('xlsx', other); assert.equal(disk.get(other), '남의 것'); assert.match(m.said[0], /열려 있습니다/); assert.equal(m.a.dirty, true);
});
test("'원본 남기고 저장'은 이번 원본을 꼭 남긴다", async () => {
  for (const type of ['sheet', 'word', 'slides']) {
    const ext = DOC[type].ext, was = (n = '') => `D:\\일\\보고서 (고치기 전${n}).${ext}`, m = app(type, { answers: ['keep'] }); disk.put(was(), '옛 원본'); m.edit('고침'); await m.save();
    assert.deepEqual([disk.get(m.path), disk.get(was()), disk.get(was(' 2'))], ['고침', '옛 원본', '원본'], type); m.edit('또'); await m.save(); assert.equal(m.asked.length, 1, '탭마다 한 번'); assert.equal(disk.get(was(' 3')), undefined);
    const same = app(type, { answers: ['keep'] }); disk.put(was(), '원본'); same.edit('고침'); await same.save(); assert.equal(disk.get(was(' 2')), undefined, '같은 내용이 이미 있으면 하나 더 만들지 않는다');
  }
  const m = app('sheet', { answers: ['keep'] }); disk.refuse = (p) => p.includes('고치기 전'); m.edit('고침'); await m.save(); assert.equal(disk.get(m.path), '원본', '남기지 못하면 저장하지 않는다'); assert.equal(m.a.dirty, true);
});
test('저장에 실패하면 원본과 고친 것이 남고, 다음에 다시 묻는다', async () => {
  for (const bad of [(p) => p.endsWith('-tmp'), (p) => p === 'd:\\일\\보고서.xlsx']) {
    const m = app('sheet', { answers: ['over', 'cancel'] }); m.edit('고침'); disk.refuse = bad; await m.save(); disk.refuse = () => false; assert.deepEqual([disk.get(m.path), m.a.dirty, disk.names().length], ['원본', true, 1], '임시 파일도 치운다'); await m.save(); assert.equal(m.asked.length, 2); assert.equal(disk.get(m.path), '원본');
  }
});
test('임시 파일은 있던 파일과 겹치지 않고, 두 창이 함께 저장해도 섞이지 않는다', async () => {
  const m = app('sheet', { answers: ['over'] }), tmp = `${m.path}.openduru-tmp`; disk.put(tmp, '남의 파일'); m.edit('고침'); await m.save(); assert.deepEqual([disk.get(m.path), disk.get(tmp), disk.names().length], ['고침', '남의 파일', 2]);
  const used = new Set(), api = disk.api.bind(disk); disk.api = () => { const f = api(), w = f.writeFile; return { ...f, writeFile: async (p, b, o) => { if (p.endsWith('-tmp')) used.add(p); await w(p, b, o); } }; }; await Promise.all([platform.writeToPath(m.path, enc('하나')), platform.writeToPath(m.path, enc('둘'))]); assert.equal(used.size, 2); assert.ok(['하나', '둘'].includes(disk.get(m.path)));
});
test('내용을 들고 있지 않은 탭(PDF)도 처음 덮어쓸 때 원본을 백업 폴더에 남긴다', async () => {
  const m = app('pdf', { path: 'D:\\일\\가정통신문.pdf' }); m.tab.bytes = m.state.bytes = null; m.edit('고침'); await m.save();
  const kept = [...disk.files.keys()].filter((p) => p.includes('\\backup\\')); assert.equal(disk.get(m.path), '고침'); assert.deepEqual(kept.map((p) => disk.get(p)), ['원본']);
});
test('이름이 같은 다른 문서의 동시 저장 파일은 묻지 않고 덮지 않는다', async () => {
  const m = app('hwp', { path: 'D:\\1반\\평가표.hwp', answers: ['no', 'number', 'ok'] }), out = (n = '') => disk.get(`D:\\모음\\평가표${n}.pdf`), other = { kind: 'hwp', adapter: { ...m.a, text: '2반' } }, two = 'D:\\2반\\평가표.hwp'; m.env.settings.save = { also: 'pdf', alsoDir: 'D:\\모음' };
  await m.saveAlso(m.tab, 'hwp', m.path); m.a.text = '1반'; await m.saveAlso(m.tab, 'hwp', m.path); assert.deepEqual([out(), m.asked.length], ['pdf:1반', 0], '같은 문서는 다시 묻지 않는다');
  assert.equal(await m.saveAlso(other, 'hwp', two), ''); assert.deepEqual([out(), m.asked.length], ['pdf:1반', 1], '다른 문서는 묻는다');
  assert.match(await m.saveAlso(other, 'hwp', two), /평가표 \(2\)\.pdf/); other.adapter.text = '2반 고침'; await m.saveAlso(other, 'hwp', two); assert.deepEqual([out(), out(' (2)'), m.asked.length], ['pdf:1반', 'pdf:2반 고침', 2]);
  await m.saveAlso({ ...other, kind: 'word' }, 'docx', 'D:\\3반\\평가표.docx'); assert.equal(out(), 'pdf:2반 고침'); await m.saveAlso(m.tab, 'hwp', m.path); assert.equal(m.asked.length, 4, '남에게 넘어간 파일은 처음 문서도 다시 묻는다'); assert.equal(out(), 'pdf:2반 고침');
});
test("띠의 'HWPX로 변환해 저장'은 지금 내용을 담고, 같은 이름의 HWPX가 있으면 번호를 붙인다", async () => {
  const was = 'D:\\일\\보고서.hwpx', two = 'D:\\일\\보고서 (2).hwpx', m = app('hwp'); disk.put(was, '따로 고친 것'); m.edit('고침'); await m.save(); assert.equal(m.a.dirty, false);
  const api = disk.api.bind(disk); disk.api = () => { const f = api(), w = f.writeFile; return { ...f, writeFile: async (p, b, o) => { if (p.includes('hwpx')) { await w(p, b.slice(0, 3), o); throw new Error('디스크가 가득 참'); } return w(p, b, o); } }; };
  await m.bar(); assert.equal(disk.get(was), '따로 고친 것'); assert.equal(m.tabs[0], m.tab, '실패하면 HWP 탭이 남는다'); disk.api = api;
  await m.bar(); assert.deepEqual([disk.get(was), disk.get(two), m.asked.length], ['따로 고친 것', 'hwpx:고침', 0], '묻지 않고, 있던 파일은 그대로다'); assert.equal(disk.get(m.path), '고침'); assert.deepEqual(m.tabs.map((t) => t.path), [two]);
});
test('저장한 뒤에는 도구가 쓰는 내용과 글꼴 바꾸기도 저장한 문서를 본다', async () => {
  const m = app('hwp'); m.edit('고침'); await m.save(); assert.deepEqual([m.tab.bytes, m.state.bytes].map((b) => new TextDecoder().decode(b)), ['고침', '고침']); assert.match(fs.readFileSync('src/hwp-doc.js', 'utf8'), /if \(!this\.edits && this\.bytes\)/);
});
test('연 뒤에 다른 프로그램이 바꾼 파일은 묻고, 덮어써도 그 내용을 백업에 남긴다', async () => {
  const kept = () => [...disk.files.keys()].filter((p) => p.includes('\\backup\\')).map((p) => disk.get(p)).sort();
  for (const type of Object.keys(DOC)) {
    const m = app(type, { path: `D:\\밖\\${type}.${DOC[type].ext}`, answers: ['cancel', 'over', 'over', 'over'] }); if (type === 'pdf') m.tab.bytes = m.state.bytes = null; m.edit('고침'); disk.put(m.path, '남이 고침'); await m.save(); assert.deepEqual([disk.get(m.path), m.a.dirty, m.asked], ['남이 고침', true, ['다른 프로그램에서 바뀐 파일']], type);
    await m.save(); assert.equal(disk.get(m.path), '고침'); assert.ok(kept().includes('남이 고침'), type); const n = m.asked.length; m.edit('또'); await m.save(); assert.equal(m.asked.length, n, '우리가 저장한 뒤에는 묻지 않는다');
    m.edit('셋'); disk.put(m.path, '또 남이'); m.env.askChoice = async () => 'over'; await m.save(); assert.ok(kept().includes('또 남이'), '원본을 이미 남긴 파일이어도');
  }
  const m = app('sheet', { answers: ['as', 'D:\\일\\내 것.xlsx'] }); m.edit('고침'); disk.put(m.path, '남이 고침'); await m.save(); assert.deepEqual([disk.get(m.path), disk.get('D:\\일\\내 것.xlsx'), m.tab.name], ['남이 고침', '고침', '내 것.xlsx']);
});
test('시각만 바뀌었거나 원드라이브가 문서 정보만 끼워 넣은 파일은 묻지 않는다', async () => {
  const { writeZip } = await import('../src/tools/zip.js'), zip = (o) => writeZip(Object.entries(o).map(([name, t]) => ({ name, data: enc(t) }))), body = { '[Content_Types].xml': 'a', 'word/document.xml': '본문', 'word/_rels/document.xml.rels': 'r' }, was = await zip(body), mark = platform.fingerprint(was); disk = new Disk(); const p = 'D:\\a.docx', put = async (o) => disk.files.set(same(p), await zip(o));
  await put(body); assert.equal(await platform.changedOutside(p, mark, was), null); await put({ ...body, '[Content_Types].xml': 'b', 'word/_rels/document.xml.rels': 's', 'docProps/custom.xml': 'x', 'customXml/item1.xml': 'y' }); assert.equal(await platform.changedOutside(p, mark, was), null);
  await put({ ...body, 'word/document.xml': '남이 고친 본문' }); assert.ok(await platform.changedOutside(p, mark, was)); disk.files.clear(); assert.equal(await platform.changedOutside(p, mark, was), null, '파일이 없어졌으면 묻지 않고 다시 쓴다');
});
test('64MB가 넘는 문서는 나누어 쓰고, 어디서 끊겨도 원본과 백업은 온전하며 반쪽 파일이 남지 않는다', async () => {
  const { permissions } = JSON.parse(fs.readFileSync('src-tauri/capabilities/default.json', 'utf8')), ends = (id) => permissions.find((p) => p.identifier === `fs:allow-${id}`).allow.map((a) => a.path).filter((p) => p.startsWith('**/*')).map((p) => p.slice(4));
  const may = (id, p) => assert.ok(ends(id).some((e) => same(p).endsWith(e)), `권한 없음: ${id} ${p}`), old = new Uint8Array(70 << 20).fill(1), fresh = new Uint8Array(70 << 20).fill(2), is = (f, n) => f?.length === 70 << 20 && f[0] === n && f.at(-1) === n;
  for (const [ext, own] of [['pdf', false], ['hwp', true], ['hwpx', true], ['xlsx', true]]) for (const beside of [true, false]) for (let stopAt = 0, done = false; !done; stopAt++) {
    const p = `D:\\큰 것\\${ext}${beside}${stopAt}.${ext}`; disk = new Disk(); if (beside) disk.files.set(same(p), old);
    const real = disk.api(), files = disk.files; let n = 0, parts = 0; // 쓰기와 이름 바꾸기를 하나씩 끊어 본다. 쓰다 끊기면 앞의 절반만 남는다
    disk.api = () => ({ ...real, remove: async (q) => { may('remove', q); return real.remove(q); }, rename: async (a, b) => { may('rename', a); may('rename', b); if (n++ === stopAt) throw new Error('끊김'); return real.rename(a, b); }, writeFile: async (q, b, o) => { may('write-file', q); assert.ok(b.length <= 32 << 20, '나누어 쓴다'); parts++; if (n++ === stopAt) { await real.writeFile(q, b.subarray(0, b.length >> 1), o); throw new Error('끊김'); } return real.writeFile(q, b, o); } });
    try { await platform.writeToPath(p, fresh, { originalPath: p, originalBytes: own && beside ? old : null, bak: beside }); done = n <= stopAt; } catch (e) { assert.equal(e.message, '끊김'); }
    const now = files.get(same(p)); if (done) assert.ok(is(now, 2) && parts >= 3); else assert.ok(is(now, 2) || (beside ? is(now, 1) : !now), `${p} ${stopAt}`);
    for (const [q, f] of files) assert.ok(!q.endsWith('.openduru-tmp') && (is(f, 1) || is(f, 2)), `반쪽 ${q} ${stopAt}`);
    if (beside && is(now, 2)) assert.ok([...files].some(([q, f]) => q.includes('\\backup\\') && is(f, 1)), '백업');
  }
});
test('여러 문서를 PDF로 바꾸거나 쪽을 그림으로 저장하다 끊겨도 있던 파일은 그대로고 반쪽이 남지 않는다', async () => {
  const { createIo } = await import('../src/convert/platform-io.js');
  for (const [what, write] of [['PDF 변환', async (p, b) => { window.__TAURI__.core = {}; try { await createIo({}).writePath(p, b); } finally { delete window.__TAURI__.core; } }], ['그림', platform.writeOver]]) for (const step of ['write', 'rename', null]) for (const had of [true, false]) {
    disk = new Disk(); const p = 'D:\\일\\보고서.pdf', real = disk.api(); if (had) disk.put(p, '옛것');
    disk.api = () => ({ ...real, writeFile: async (q, b, o) => { if (step === 'write') { await real.writeFile(q, b.subarray(0, 1), o); throw new Error('끊김'); } return real.writeFile(q, b, o); }, rename: async (a, b) => { if (step === 'rename') throw new Error('열려 있음'); return real.rename(a, b); } });
    if (step) await assert.rejects(write(p, enc('새것'))); else await write(p, enc('새것'));
    assert.deepEqual([disk.get(p), disk.names().length], [step ? (had ? '옛것' : undefined) : '새것', had || !step ? 1 : 0], `${what} ${step} ${had}`);
  }
  // 파일을 제 이름으로 바로 쓰는 곳이 다시 생기지 않게
  const direct = []; for (const f of fs.readdirSync('src', { recursive: true })) if (f.endsWith('.js')) fs.readFileSync(`src/${f}`, 'utf8').split('\n').forEach((l, i) => { if (/fs\.writeFile\(/.test(l) && !/platform\.js$|recovery\.js$/.test(f) && !l.includes('item.file.arrayBuffer')) direct.push(`${f}:${i + 1}`); }); assert.deepEqual(direct, []);
});
test('파일 오류를 알아볼 말로 알린다', () => {
  const { diskWhy } = platform;
  assert.match(diskWhy('failed to rename old path: C:\\a.hwpx.12.openduru-tmp to new path: C:\\a.hwpx with error: 액세스가 거부되었습니다. (os error 5)'), /사용 중이거나 읽기 전용/);
  assert.match(diskWhy('failed to open file at path: C:\\Windows\\a (os error 5)'), /쓸 수 없는/);
  assert.match(diskWhy('... (os error 32)'), /사용 중/); assert.match(diskWhy('... (os error 112)'), /공간/);
  assert.match(diskWhy('forbidden path: C:\\a'), /허용되지 않은/); assert.equal(diskWhy('엔진이 멈췄습니다.'), '');
});
/** 웹(크롬·엣지)에서 파일을 연 탭. 파일은 손잡이로만 안다 */
function web(type, answers = [], allow = true) {
  const m = app(type, { path: null, answers }), ext = DOC[type].ext, file = (name, text) => ({ name, text, async isSameEntry(o) { return o === this; } }), h = file(`보고서.${ext}`, '원본'), made = [];
  Object.assign(m.tab, { handle: h, name: h.name }); m.state.name = h.name;
  Object.assign(m.env, { isApp: () => false, webSaves: () => true, webFiles: { readNow: async (x) => enc(x.text), mayWrite: async () => allow, pickSave: async (name) => { const f = file(name, ''); made.push(f); return f; }, writeTo: async (x, b) => { x.text = new TextDecoder().decode(b); } } });
  return Object.assign(m, { h, made });
}
test('웹: 원래 파일은 한 번 묻고 덮어쓴다', async () => {
  for (const type of Object.keys(DOC)) {
    const m = web(type, ['over']); m.edit('고침'); await m.save(); assert.equal(m.h.text, '고침', type); assert.equal(m.a.dirty, false);
    m.edit('또'); await m.save(); assert.deepEqual([m.h.text, m.asked.length, m.made.length], ['또', 1, 0]);
  }
});
test('웹: 그만두거나 허락받지 못하면 원래 파일을 그대로 둔다', async () => {
  const no = web('word', ['cancel']); no.edit('고침'); await no.save(); assert.deepEqual([no.h.text, no.a.dirty], ['원본', true]);
  const shut = web('word', ['over'], false); shut.edit('고침'); await shut.save(); assert.deepEqual([shut.h.text, shut.a.dirty], ['원본', true]); assert.match(shut.said[0], /허용하지 않았습니다/);
});
test('웹: 새 파일로 저장하면 그 파일이 지금 문서가 된다', async () => {
  const m = web('sheet', ['as']); m.edit('고침'); await m.save(); assert.deepEqual([m.h.text, m.made[0].text, m.tab.handle === m.made[0]], ['원본', '고침', true]);
  m.edit('또'); await m.save(); assert.deepEqual([m.h.text, m.made[0].text, m.asked.length], ['원본', '또', 1]);
});
test('웹: 다른 프로그램이 바꾼 파일은 다시 묻는다', async () => {
  const m = web('hwpx', ['over', 'cancel']); m.edit('고침'); await m.save(); m.h.text = '남이 고침'; m.edit('또'); await m.save(); assert.equal(m.h.text, '남이 고침'); assert.match(m.asked[1], /바뀐 파일/);
});
/** 안드로이드 태블릿에서 연 탭. over: 그 자리에 쓸 수 있는가 */
function tablet(type, answers = [], over = 'content://1') {
  const m = app(type, { path: null, answers }), ext = DOC[type].ext, at = { 'content://1': '원본' }, text = (b) => new TextDecoder().decode(b); m.look = 'same';
  Object.assign(m.tab, { over, name: `보고서.${ext}` }); m.state.name = m.tab.name;
  Object.assign(m.env, { isApp: () => false, webSaves: () => false, window: { duruOver: { look: () => m.look, save: async (b, uri) => { at[uri] = text(b); return { uri }; } } }, saveBytes: async (b, name) => { at['content://2'] = text(b); return { uri: 'content://2', name, kept: true }; } });
  return Object.assign(m, { at });
}
test('태블릿: 연 파일의 자리에 저장한다. 덮어쓰기는 한 번만 묻는다', async () => {
  for (const type of Object.keys(DOC)) {
    const m = tablet(type, ['over']); m.edit('고침'); await m.save(); assert.deepEqual([m.at['content://1'], m.a.dirty], ['고침', false], type);
    m.edit('또'); await m.save(); assert.deepEqual([m.at['content://1'], m.at['content://2'], m.asked.length], ['또', undefined, 1]);
  }
});
test('태블릿: 쓸 수 없는 파일은 새 파일로 저장하고, 다음부터는 그 파일에 쓴다', async () => {
  const m = tablet('sheet', [], ''); m.edit('고침'); await m.save(); assert.deepEqual([m.at['content://1'], m.at['content://2'], m.tab.over], ['원본', '고침', 'content://2']);
  m.edit('또'); await m.save(); assert.deepEqual([m.at['content://1'], m.at['content://2'], m.asked.length], ['원본', '또', 0]);
});
test('태블릿: 다른 앱이 바꾼 파일은 다시 묻고, 없어진 파일은 새 파일로', async () => {
  const m = tablet('hwpx', ['over', 'cancel']); m.edit('고침'); await m.save(); m.look = 'changed'; m.edit('또'); await m.save(); assert.deepEqual([m.at['content://1'], m.a.dirty], ['고침', true]); assert.match(m.asked[1], /바뀐 파일/);
  const g = tablet('hwpx'); g.look = 'gone'; g.edit('고침'); await g.save(); assert.deepEqual([g.at['content://1'], g.at['content://2']], ['원본', '고침']);
});
