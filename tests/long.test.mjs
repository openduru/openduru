// 긴 문서 시험: 차례, 상호 참조, 바탕쪽, 각주/미주 모양, 개요 번호, 줄 번호, 구역 합치기. 저장한 뒤 다시 열어서도 본다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps, at } = await import('../src/edit/doc-ops.js');
const L = await import('../src/edit/long-ops.js'), I = await import('../src/edit/insert-ops.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

let pass = 0;
const J = JSON.parse, P = (para, off = 0, sec = 0) => ({ sec, para, off, cell: null });
const ok = (name, got, want = true) => { assert.deepEqual(got === undefined ? null : got, want, name); pass++; };
const make = (lines, ext) => { const doc = new HwpDocument(blankBytes(HwpDocument, ext)), ops = new DocOps(doc); let c = P(0); lines.forEach((t, i) => { if (i) c = ops.split(c); c = ops.insert(c, t) || at(c, c.para, t.length); }); return { doc, ops }; };
const again = (d, ext) => { const doc = new HwpDocument(new Uint8Array(ext === 'hwp' ? d.exportHwp() : d.exportHwpx())); return { doc, ops: new DocOps(doc) }; };
const lines = (o, n = o.doc.getParagraphCount(0)) => Array.from({ length: n }, (_, i) => o.text(P(i)));

for (const ext of ['hwpx', 'hwp']) {
  // ---------------- 차례 ----------------
  const { doc, ops } = make(['', '머리 제목', '본문', '작은 제목', '본문', '끝 제목', '마지막'], ext);
  ops.pageBreak(P(5)); // 끝 제목은 다음 쪽으로(앞에 빈 문단이 하나 생긴다)
  for (const [k, lv] of [[1, 0], [3, 1], [6, 0]]) ops.applyPara(P(k), P(k), { headType: 'Outline', numberingId: 0, paraLevel: lv });
  const heads = L.targets(ops).filter((t) => t.kind === 'outline');
  ok(`${ext} 개요 셋`, heads.map((t) => t.text), ['머리 제목', '작은 제목', '끝 제목']);
  const end = L.makeToc(ops, P(0), { levels: 3, title: true, leader: 3 });
  ok(`${ext} 차례 줄`, lines(ops, 5), ['<제목 차례>', '1. 머리 제목\t1', '가. 작은 제목\t1', '2. 끝 제목\t2', '머리 제목']);
  ok(`${ext} 차례 끝`, [end.para, end.off], [3, ops.len(P(3))]);
  ok(`${ext} 본문은 그대로`, ops.paraProps(P(4)).headType, 'Outline');
  ok(`${ext} 차례는 개요가 아니다`, L.targets(ops).filter((t) => t.kind === 'outline').length, 3);
  ok(`${ext} 수준만큼 들여 쓴다`, ops.paraProps(P(2)).marginLeft > ops.paraProps(P(1)).marginLeft);
  // 제목이 뒤로 밀리면 쪽 번호가 바뀐다
  ops.applyPara(P(4), P(4), { pageBreakBefore: true });
  ok(`${ext} 바꿀 것`, L.refreshReferences(ops).changed, 3);
  ok(`${ext} 새 쪽 번호`, lines(ops, 4).slice(1).map((t) => t.split('\t')[1]), ['2', '2', '3']);
  {
    const r = again(doc, ext);
    ok(`${ext} 다시 열어도 차례`, lines(r.ops, 4), lines(ops, 4));
    ok(`${ext} 다시 열어도 바꿀 것 없음`, L.refreshReferences(r.ops), { changed: 0, lost: 0 });
    ok(`${ext} 차례 자리를 안다`, L.tocAt(r.ops), { sec: 0, from: 1, to: 3 });
    const n = r.doc.getParagraphCount(0);
    L.remakeToc(r.ops, L.tocAt(r.ops), { levels: 1, title: true, leader: 3 });
    ok(`${ext} 한 수준만 다시`, lines(r.ops, 3).map((t) => t.split('\t')[0]), ['<제목 차례>', '1. 머리 제목', '2. 끝 제목']);
    ok(`${ext} 줄이 하나 줄었다`, r.doc.getParagraphCount(0), n - 1);
  }
}

// ---------------- 상호 참조 ----------------
for (const ext of ['hwpx', 'hwp']) {
  const { doc, ops } = make(['앞 ', '본문 글', '가운데', '뒤 '], ext);
  ops.side.insertNote(P(1, 2), 'footnote');
  I.addBookmark(ops, P(2, 0), '표시');
  ops.applyPara(P(2), P(2), { headType: 'Outline', numberingId: 0, paraLevel: 0 });
  const t = (k) => L.targets(ops).find((x) => x.kind === k);
  let e = L.addReference(ops, P(0, 2), t('footnote'), 1);
  e = L.addReference(ops, e, t('outline'), 2);
  L.addReference(ops, e, t('bookmark'), 3);
  L.addReference(ops, P(3, 2), t('bookmark'), 3);
  ok(`${ext} 참조 글`, [ops.text(P(0)), ops.text(P(3))], ['앞 1가운데아래', '뒤 위']);
  const r = again(doc, ext);
  ok(`${ext} 저장한 참조`, L.references(r.ops).map((x) => [x.ref.kind, x.ref.content, x.ref.link]), [['footnote', 1, true], ['outline', 2, true], ['bookmark', 3, true], ['bookmark', 3, true]]);
  r.ops.insert(P(2, r.ops.len(P(2))), ' 제목');
  ok(`${ext} 제목이 바뀌면`, [L.refreshReferences(r.ops), r.ops.text(P(0))], [{ changed: 1, lost: 0 }, '앞 1가운데 제목아래']);
  ok(`${ext} 가리키는 곳`, L.referenceAt(r.ops, P(3, 3))?.pos?.para, 2);
}

// ---------------- 바탕쪽·각주 모양·개요 번호·줄 번호·구역 ----------------
for (const ext of ['hwpx', 'hwp']) {
  const { doc, ops } = make(['가', '나', '다', '라'], ext);
  let m = L.openMaster(ops, 0, 0, 0);
  m = ops.insert(m, '바탕 글');
  ops.applyChar(at(m, 0, 0), m, { bold: true });
  ok(`${ext} 바탕쪽 글`, ops.text(at(m, 0, 0)), '바탕 글');
  ok(`${ext} 또 열면 같은 것`, L.openMaster(ops, 0, 0, 0).box.apply, m.box.apply);
  ok(`${ext} 쪽에 보인다`, doc.renderPageSvg(0).includes('바'));
  L.setNoteShape(ops, 0, false, { numberFormat: 'circledDigit', numbering: 'restartPage', separatorMarginTop: 1000 });
  L.setOutlineNumbering(ops, 0, 1);
  L.setLineNumbers(ops, 0, { on: true, restart: 1, every: 5, distance: 850, start: 3 });
  let { ops: o, doc: d } = again(doc, ext);
  ok(`${ext} 저장한 바탕쪽`, [L.masterPages(o, 0).length, o.text(L.openMaster(o, 0, 0, 0))], [1, '바탕 글']);
  const f = L.noteShape(o, 0, false);
  ok(`${ext} 저장한 각주 모양`, [f.numberFormat, f.numbering, f.separatorMarginTop], ['circledDigit', 'restartPage', 1000]);
  ok(`${ext} 저장한 개요 번호`, L.outlineNumbering(o, 0).index, 1);
  ok(`${ext} 저장한 줄 번호`, L.lineNumbers(o, 0), { on: true, restart: 1, every: 5, distance: 850, start: 3 });
  L.deleteMaster(o, 0, L.MASTER);
  ok(`${ext} 바탕쪽 지우기`, L.masterPages(o, 0).length, 0);
  const s = I.splitSection(o, P(2));
  L.setLineNumbers(o, 1, { on: false, restart: 0, every: 1, distance: 0, start: 1 });
  ok(`${ext} 구역마다 따로`, [L.lineNumbers(o, 0).on, L.lineNumbers(o, 1).on, s.sec], [true, false, 1]);
  ({ ops: o, doc: d } = again(d, ext));
  const j = L.joinSection(o, 1);
  ok(`${ext} 구역 합치기`, [d.getSectionCount(), j.para, lines(o)], [1, 2, ['가', '나', '다', '라']]);
}
console.log(`긴 문서 ${pass}개 통과`);
