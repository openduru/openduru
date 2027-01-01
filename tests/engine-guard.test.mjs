// 엔진이 멈춰도 고친 내용이 남는지. 멈춤은 odEngine.breakWhen으로 흉내 낸다(엔진을 부르기 바로 앞에서 던진다).
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init, { HwpDocument, odEngine } from '@rhwp/core';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });
const { guard, guarded, ready, LOST_ONE } = await import('../src/engine-guard.js'), { DocOps, History } = await import('../src/edit/doc-ops.js');
await ready(); console.error = () => {};

const blank = (() => { const d = HwpDocument.createEmpty(); d.createBlankDocument(); const b = d.exportHwpx(); d.free(); return b; })();
const openIt = (H, b) => H.openKeepingTracks(b, undefined, 540);
const make = (hooks) => { const d = openIt(HwpDocument, blank); guard(d, blank, openIt, hooks); return d; };
const at = (off, para = 0) => ({ sec: 0, para, off, cell: null });
const text = (d) => { let s = ''; for (let i = 0; i < d.getParagraphCount(0); i++) s += `${JSON.parse(`"${d.getTextRange(0, i, 0, d.getParagraphLength(0, i))}"`)}\n`; return s; };
const pic = (d) => d.renderPageSvg(0);
/** f를 하는 동안 이름이 맞는 부름에서 times번 멈춘다 */
const breaking = (re, f, times = 1) => { let n = 0; odEngine.breakWhen((name) => re.test(name) && n < times && !!++n); try { return f(); } finally { odEngine.breakWhen(null); } };
const spare = () => odEngine.prepare();
const tick = () => new Promise((r) => setTimeout(r, 0));

test('치다가 멈추면 방금 한 것만 빠지고, 이어서 고치고 되돌릴 수 있다', async () => {
  const said = []; let fresh = 0; const d = make({ onFresh: () => fresh++, onRevive: (i) => said.push(i) }), ops = new DocOps(d), h = new History(ops);
  const step = (s) => { const e = h.begin(at(d.getParagraphLength(0, 0))); ops.insert(at(d.getParagraphLength(0, 0)), s); h.end(e, at(d.getParagraphLength(0, 0))); };
  for (let i = 0; i < 20; i++) step(`${i}번째 `);
  h.undo(at(0)); h.undo(at(0)); h.redo(at(0));
  const was = text(d), svg = pic(d), epoch = odEngine.epoch;
  assert.throws(() => breaking(/^hwpdocument_insertText/, () => ops.insert(at(0), '빠질 글')), (e) => e.engineStopped && e.message === LOST_ONE);
  assert.equal(odEngine.epoch, epoch + 1); assert.equal(text(d), was); assert.equal(pic(d), svg); assert.equal(fresh, 1); await tick(); assert.deepEqual(said, [{ lost: false }]);
  h.undo(at(0)); assert.ok(!text(d).includes('18번째') && text(d).includes('17번째')); h.redo(at(0)); assert.equal(text(d), was);
  for (let i = 0; i < 18; i++) h.undo(at(0)); assert.equal(text(d).trim(), '0번째'); step('뒤에도 고친다'); assert.ok(text(d).includes('뒤에도 고친다')); d.free();
});
test('여러 부름으로 된 고치기가 가운데서 멈추면 그 고치기 앞으로 간다', async () => {
  await spare(); const d = make(), st = guarded(d), ops = new DocOps(d), first = ops.snapshot(); d.insertText(0, 0, 0, '이어 친 글'); const m = st.mark(), late = ops.snapshot(); d.insertText(0, 0, 0, '반쯤 ');
  assert.equal(st.back(m), false, '엔진이 살아 있으면 되돌리기를 쓴다');
  assert.throws(() => breaking(/^hwpdocument_applyCharFormat$/, () => d.applyCharFormat(0, 0, 0, 2, '{"bold":true}')), /마지막에 고친/); assert.equal(st.back(m), true); assert.equal(st.knows(first), true); assert.equal(st.knows(late), false); assert.equal(text(d).trim(), '이어 친 글'); assert.equal(st.has(first), true); d.free();
});
test('그리다 한 번 멈추면 다시 그린다', async () => {
  await spare(); const d = make(); d.insertText(0, 0, 0, '가나다'); const svg = pic(d), epoch = odEngine.epoch;
  assert.equal(breaking(/renderPageSvg$/, () => pic(d)), svg); assert.equal(odEngine.epoch, epoch + 1); d.free();
});
test('마지막 고치기 때문에 그릴 수 없으면 그것만 뺀다', async () => {
  await spare(); const said = [], d = make({ onRevive: (i) => said.push(i) }), ops = new DocOps(d);
  ops.snapshot(); d.insertText(0, 0, 0, '좋은 글'); const snap = ops.snapshot(); d.insertText(0, 0, 0, '나쁜 글');
  // '나쁜 글'이 든 문서는 그릴 때마다 멈춘다: 새로 연 뒤 insertText를 두 번 부르면 나쁜 문서다
  let bad = false; odEngine.breakWhen((n) => { if (/_openKeepingTracks$/.test(n)) bad = false; if (/_insertText$/.test(n)) { bad = bad === 1 ? true : 1; return false; } return /renderPageSvg$/.test(n) && bad === true; }); bad = true;
  const svg = pic(d); odEngine.breakWhen(null);
  assert.ok(svg.includes('<svg')); assert.equal(text(d).trim(), '좋은 글'); await tick(); assert.deepEqual(said, [{ lost: true }]); assert.equal(guarded(d).has(snap), false); d.free();
});
test('고치기와 상관없이 그릴 수 없는 쪽이면 고친 것은 두고 그 쪽만 그만둔다', async () => {
  await spare(); const d = make(), ops = new DocOps(d); ops.snapshot(); d.insertText(0, 0, 0, '지킬 글');
  let n = 0; odEngine.breakWhen((name) => /renderPageSvg$/.test(name) && !!++n);
  assert.throws(() => pic(d), /표시하지 못한/); const tries = n; assert.throws(() => pic(d), /표시하지 못한/); assert.equal(n, tries); // 두 번째는 엔진을 부르지 않는다
  // 쉬었다가 한 번만 더 해 본다. 되돌리면 바로 다시 그린다
  const now = Date.now; Date.now = () => now() + 60_000; try { await spare(); const before = n; assert.throws(() => pic(d), /표시하지 못한/); assert.equal(n, before + 1); } finally { Date.now = now; }
  odEngine.breakWhen(null); assert.equal(text(d).trim(), '지킬 글'); const s = ops.snapshot(); d.insertText(0, 0, 0, '더 '); assert.throws(() => pic(d), /표시하지 못한/); ops.restore(s); assert.ok(pic(d).includes('<svg')); assert.equal(text(d).trim(), '지킬 글'); d.free();
});
test('늘 멈추는 쪽에서 새 엔진을 기다리느라 처음부터 되풀이하지 않는다', async () => {
  await spare(); const d = make(), ops = new DocOps(d); ops.snapshot(); d.insertText(0, 0, 0, '지킬 글'); const I = WebAssembly.Instance; WebAssembly.Instance = function () { throw new RangeError('8MB'); }; let n = 0;
  try { odEngine.breakWhen((name) => /renderPageSvg$/.test(name) && !!++n); for (let i = 0; i < 12; i++) { assert.throws(() => pic(d), (e) => e.engineStopped); await spare(); await tick(); } } finally { odEngine.breakWhen(null); WebAssembly.Instance = I; }
  assert.ok(n <= 3, `${n}번`); assert.equal(text(d).trim(), '지킬 글'); d.free();
});
test('함께 연 다른 문서도 이어 쓴다. 지키지 않은 문서는 까닭을 알리고 끝난다', async () => {
  await spare(); const a = make(), b = make(), loose = openIt(HwpDocument, blank); a.insertText(0, 0, 0, '가 문서'); b.insertText(0, 0, 0, '나 문서'); const svg = pic(b);
  assert.throws(() => breaking(/^hwpdocument_deleteText$/, () => a.deleteText(0, 0, 0, 1)), /마지막에 고친/);
  assert.equal(pic(b), svg); assert.equal(text(b).trim(), '나 문서'); assert.throws(() => loose.pageCount(), /멈췄습니다/); loose.free(); a.free(); b.free();
});
test('바이트로 새 처음을 삼은 뒤에도 되살리고, 그 앞의 되돌리기도 된다', async () => {
  await spare(); const d = make(), ops = new DocOps(d), st = guarded(d); d.insertText(0, 0, 0, '처음'); const old = ops.snapshot(); d.setTrackRecording?.(false);
  for (let i = 0; i < 601; i++) d.insertText(0, 0, 0, String(i % 10));
  assert.ok(st.log.length > 600); st.format === 'hwp' ? d.exportHwp() : d.exportHwpx(); assert.ok(st.log.length <= 1); d.insertText(0, 0, 0, '뒤 '); const was = text(d), svg = pic(d);
  assert.throws(() => breaking(/^hwpdocument_splitParagraph$/, () => d.splitParagraph(0, 0, 1)), /마지막에 고친/); assert.equal(text(d), was); assert.equal(pic(d), svg);
  assert.equal(st.has(old), false); assert.throws(() => ops.restore(old), /되돌릴 내용이 없습니다/);
  const e = make(), eo = new DocOps(e), first = eo.snapshot(); for (let i = 0; i < 601; i++) e.insertText(0, 0, 0, 'x'); e.exportHwpx(); eo.restore(first); assert.equal(text(e).trim(), ''); await spare();
  assert.throws(() => breaking(/^hwpdocument_insertText$/, () => e.insertText(0, 0, 0, 'y')), /마지막에 고친/); assert.equal(text(e).trim(), ''); d.free(); e.free();
});
test('다른 문서와 그림을 넣은 일도 다시 한다. 예비 엔진 없이 잇달아 멈춰도 된다', async () => {
  const { insertDocument } = await import('../src/edit/repeat-ops.js'), src = openIt(HwpDocument, blank); src.insertText(0, 0, 0, '넣은 문서');
  const d = make(), ops = new DocOps(d); d.insertText(0, 0, 0, '받는 문서'); insertDocument(ops, at(2), src, { keepCharShape: false, keepParaShape: false }); src.free();
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)); ops.picture(at(0), png, 3000, 3000, 1, 1, 'png');
  const was = text(d), svg = pic(d); assert.ok(was.includes('넣은 문서') && svg.includes('<image'));
  for (let i = 0; i < 4; i++) { assert.throws(() => breaking(/^hwpdocument_insertText$/, () => d.insertText(0, 0, 0, 'x')), /마지막에 고친/); assert.equal(text(d), was); assert.equal(pic(d), svg); }
  d.free();
});
test('다시 하다가 또 멈추면 처음부터 한 번 더 하고, 늘 멈추는 자리면 그 앞까지 살린다', async () => {
  await spare(); const said = [], d = make({ onRevive: (i) => said.push(i) }); d.insertText(0, 0, 0, '하나'); d.splitParagraph(0, 0, 2); d.insertText(0, 1, 0, '둘'); const was = text(d);
  assert.throws(() => breaking(/^hwpdocument_deleteText$/, () => d.deleteText(0, 0, 0, 1)), /마지막에 고친/); assert.equal(breaking(/^hwpdocument_splitParagraph$/, () => text(d)), was);
  await spare(); assert.throws(() => breaking(/^hwpdocument_deleteText$/, () => d.deleteText(0, 0, 0, 1)), /마지막에 고친/); said.length = 0; assert.equal(breaking(/^hwpdocument_splitParagraph$/, () => text(d), 2).trim(), '하나'); await tick(); assert.ok(said.some((i) => i.lost)); d.free();
});
test('새 엔진을 바로 띄울 수 없으면(크롬의 화면) 알리고, 뜬 뒤에 잇는다', async () => {
  const d = make(); d.insertText(0, 0, 0, '기다린다'); const I = WebAssembly.Instance; WebAssembly.Instance = function () { throw new RangeError('8MB'); };
  try { for (let i = 0; i < 3 && odEngine.ready; i++) assert.throws(() => breaking(/^hwpdocument_splitParagraph$/, () => d.splitParagraph(0, 0, 1)), /다시 시작했습니다/); assert.equal(odEngine.ready, false); assert.throws(() => text(d), /다시 시작하는 중/); await spare(); await tick(); } finally { WebAssembly.Instance = I; }
  assert.equal(odEngine.ready, true); assert.equal(text(d).trim(), '기다린다'); d.free();
});
test('앱이 잰 글꼴 폭을 새 엔진도 안다', async () => {
  const name = '되살린 글꼴'; HwpDocument.registerFontWidths(JSON.stringify({ name, regular: [[32, Array(95).fill(700)]], bold: null, hangul: 1000 })); const d = make();
  assert.throws(() => breaking(/^hwpdocument_insertText$/, () => d.insertText(0, 0, 0, 'x')), /마지막에 고친/); assert.equal(HwpDocument.fontChainWithoutWidths(name), ''); d.free();
});
test('변경 기록(엔진 0048)도 되살린다: 머리말·각주의 글, 넣고 지운 표', async () => {
  await spare(); const { TrackOps } = await import('../src/edit/track-ops.js'), d = make(), ops = new TrackOps(d, () => '자람'), look = () => JSON.stringify(ops.changes().map((c) => [c.a?.box?.kind, c.kind, c.text, c.objects]));
  ops.insert(at(0), '본문 글\n둘째'); ops.table(at(2, 1), 2, 2); ops.setRecording(true); ops.insert(at(0), '새 '); ops.insert(ops.side.openHeader(0, true, 0), '머리말'); ops.insert(ops.side.insertNote(at(1), 'footnote'), '각주');
  ops.table(at(0), 1, 2); const n = guarded(d).log.length, was = look(), svg = pic(d); ops.markedObjects(); look(); assert.equal(guarded(d).log.length, n, '묻기만 한 것은 적지 않는다'); assert.ok(/header/.test(was) && /footnote/.test(was) && /table/.test(was), was);
  // 표를 넣고 기록을 다는 사이에 멈춰도, 고치기 앞으로 가면 기록 없는 표가 남지 않는다
  const m = guarded(d).mark(); assert.throws(() => breaking(/^hwpdocument_trackMarkControl$/, () => ops.table(at(0), 1, 1)), (e) => e.engineStopped); guarded(d).back(m);
  assert.equal(look(), was); assert.equal(pic(d), svg); ops.resolve(ops.changes(), false); assert.equal(ops.changes().length, 0); assert.ok(!text(d).includes('새')); d.free();
});
