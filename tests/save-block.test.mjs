// 블록 저장: 고른 부분만 새 문서로
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const { DocOps } = await import('../src/edit/doc-ops.js');
const { clipToBytes } = await import('../src/edit/repeat-ops.js');
const { trimBlock, keepRange } = await import('../src/edit/block-ops.js');
const J2 = JSON.parse;

// 블록 저장: 고른 두 문단만, 글자 모양 그대로
{
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwp')), o = new DocOps(d), P = (para, off) => ({ sec: 0, para, off, cell: null });
  o.insert(P(0, 0), '첫 문단\n둘째 문단\n셋째 문단\n넷째'); o.applyChar(P(1, 0), P(1, 2), { bold: true });
  o.copy(P(1, 0), P(2, 2));
  const n = new HwpDocument(clipToBytes(HwpDocument, o, blankBytes(HwpDocument, 'hwp'), (x) => { trimBlock(x); return x.exportHwpx(); })), q = new DocOps(n);
  assert.deepEqual([0, 1].map((i) => q.text(P(i, 0))), ['둘째 문단', '셋째']); assert.equal(n.getParagraphCount(0), 2); assert.equal(q.charShape(P(0, 1)).bold ?? J2(n.getCharPropertiesAt(0, 0, 1)).bold, true);
}

// 고른 글만 남기면 머리말·바탕쪽·용지가 따라온다. 앞뒤 순서를 바꿔 골라도 같다
{
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwp')), o = new DocOps(d), P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
  o.insert(P(0), '가\n나나나\n다다다\n라라라\n마'); o.applyChar(P(2, 0), P(2, 2), { bold: true }); o.insert(o.side.openHeader(0, true), '머리말'); d.createMasterPage(0, JSON.stringify({ applyTo: 0 }));
  const before = d.exportHwpx().length;
  for (const pair of [[P(1, 1), P(3, 2)], [P(3, 2), P(1, 1)]]) {
    const n = new HwpDocument(keepRange(HwpDocument, o, ...pair)), q = new DocOps(n);
    assert.deepEqual([0, 1, 2].map((i) => q.text(P(i))), ['나나', '다다다', '라라']); assert.equal(n.getParagraphCount(0), 3); assert.equal(q.charProps(P(1, 1)).bold, true); assert.equal(q.charProps(P(0, 0)).bold, false);
    assert.equal(J2(n.getHeaderFooter(0, true, 0)).text, '머리말'); assert.equal(J2(n.getMasterPages(0)).masterPages.length, 1); n.free();
  }
  const one = new HwpDocument(keepRange(HwpDocument, o, P(2, 1), P(2, 2))); assert.equal(new DocOps(one).text(P(0)), '다'); assert.equal(one.getParagraphCount(0), 1);
  assert.equal(d.exportHwpx().length, before, '원래 문서는 그대로');
  assert.equal(keepRange(HwpDocument, o, { ...P(0), cell: { ppi: 0, path: [] } }, P(0)), null);
}
console.log('블록 저장 통과');
