// 여러 칸·문단을 한 번에 고칠 때 쪽 나누기를 끝에서 한 번만 한다. 하나씩 고친 것과 저장본·쪽 그림이 같아야 한다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
const { TableOps } = await import('../src/edit/table-ops.js');
const { replaceHits, findAll } = await import('../src/edit/find-ops.js');
const { takeFormat, giveBody } = await import('../src/edit/format-copy.js');
globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
const LONG = '동해물과 백두산이 마르고 닳도록 하느님이 보우하사 우리나라 만세';

/** 글 60문단과 10×6 표가 든 문서 */
function make(ext) {
  const doc = new HwpDocument(blankBytes(HwpDocument, ext)), ops = new DocOps(doc);
  ops.insert(P(0), Array.from({ length: 60 }, (_, i) => `${i} ${LONG}`).join('\n'));
  ops.applyChar(P(1), P(1, 4), { bold: true, fontSize: 1400 }); ops.applyPara(P(1), P(1), { alignment: 'center', lineSpacing: 130 });
  const p = ops.table(P(20), 10, 6), T = new TableOps(ops), cells = T.cells(p);
  for (const c of cells) ops.insert(ops.cellStart(p, c.cellIdx), `${c.row}행 ${c.col}칸`);
  return { doc, ops, T, p, g: { r0: 0, c0: 0, r1: 9, c1: 5, cells: T.cells(p) } };
}
const WORK = {
  '모양 복사': [({ ops, T, p, g }) => {
    const caret = P(1), f = takeFormat({ ops, table: T, caret, cellPos: null, char: ops.charProps(caret) }, { body: 'both', cell: {}, target: 'both' });
    for (const c of g.cells) giveBody(f, ops, ...T.content(p, c.cellIdx));
  }],
  '셀 속성': [({ T, p, g }) => T.setProps(p, g, { paddingLeft: 700, paddingTop: 500, applyInnerMargin: true, verticalAlign: 1 }), true],
  '줄 다섯 넣기': [({ T, p, g }) => T.insertRows(p, { ...g, r1: 0 }, true, 5), true],
  '셀 합치기': [({ T, p }) => T.merge(p, T.region(p, 0, 7)), true],
  '셀 지우기': [({ T, p, g }) => T.clear(p, g), true],
  '칸마다 붙이기': [({ T, p }) => T.fill(p, 1, 1, [['자람', '도담'], ['1', '2']])],
  '모두 바꾸기': [({ ops }) => replaceHits(ops, findAll(ops, { q: '마르고', cond: {} }, Infinity), '마르고 또 마르고')],
  '여러 줄 붙이기': [({ ops }) => ops.insert(P(3, 5), Array.from({ length: 80 }, (_, i) => `붙인 줄 ${i}`).join('\n'))],
  '본문 문단 모양': [({ ops }) => ops.applyPara(P(0), P(50), { lineSpacing: 200, marginLeft: 1000 })],
  '본문 스타일': [({ ops }) => ops.applyStyle(P(0), P(40), 2)],
};
let pass = 0;
for (const ext of ['hwp', 'hwpx']) for (const [name, [fn, structure = false]] of Object.entries(WORK)) {
  const [one, many] = [false, true].map((batch) => {
    const o = make(ext), fit = o.T.beginFit(o.p);
    if (batch) o.doc.beginBatch();
    try { fn(o); } finally { if (batch) o.doc.endBatch(); }
    o.T.endFit(fit, structure);
    o.ops.settle();
    const n = o.doc.pageCount();
    return { n, svg: Array.from({ length: n }, (_, i) => o.doc.renderPageSvg(i)).join(''), text: Array.from({ length: o.doc.getParagraphCount(0) }, (_, i) => o.ops.text(P(i))).join('\n') };
  });
  assert.equal(many.n, one.n, `${ext} ${name}: 쪽 수`);
  assert.equal(many.text, one.text, `${ext} ${name}: 글`);
  assert.ok(many.svg === one.svg, `${ext} ${name}: 쪽 그림`);
  pass++;
}
console.log(`한꺼번에 고치기 시험 ${pass}개 통과`);
