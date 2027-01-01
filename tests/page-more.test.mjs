// 쪽 복사·지우기, 머리말 마당, 단 너비와 방향, 홀짝 쪽 테두리
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { DocOps } from '../src/edit/doc-ops.js';
import * as M from '../src/edit/page-more.js';
import { setColumns } from '../src/edit/page-ops.js';
import { blankBytes } from '../src/sample-content.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const c of text) w += c.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
const dir = process.env.OD_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const engine = await import(pathToFileURL(`${dir}/rhwp.js`).href), { HwpDocument } = engine;
await engine.default({ module_or_path: fs.readFileSync(`${dir}/rhwp_bg.wasm`) });
const HERE = { sec: 0, para: 0, off: 0, cell: null };
const fresh = () => new DocOps(new HwpDocument(blankBytes(HwpDocument, 'hwpx')));
const again = (ops) => ['exportHwp', 'exportHwpx'].map((k) => [k, new DocOps(new HwpDocument(ops.doc[k]()))]);
const save = (name, ops) => { if (process.env.OUT) for (const k of ['hwp', 'hwpx']) fs.writeFileSync(`${process.env.OUT}/${name}.${k}`, k === 'hwp' ? ops.doc.exportHwp() : ops.doc.exportHwpx()); };
const all = (ops) => Array.from({ length: ops.doc.getParagraphCount(0) }, (_, i) => ops.text({ ...HERE, para: i }));
/** 문단 n개. brk: 이 문단들 앞에서 쪽을 나눈다 */
function pages(n, brk = [], long = () => 1) {
  const ops = fresh(); let p = HERE;
  for (let i = 0; i < n; i++) {
    if (brk.includes(i)) { ops.doc.insertPageBreak(p.sec, p.para, p.off); p = { ...p, para: p.para + 1, off: 0 }; } else if (i) p = ops.split(p);
    p = ops.insert(p, '가나다라마바사 '.repeat(long(i)) + i);
  }
  return ops;
}

test('쪽 나누기로 나뉜 쪽을 지우면 앞뒤 쪽은 그대로다', () => {
  for (const [i, left] of [[0, ['2', '3', '4', '5']], [1, ['0', '1', '4', '5']], [2, ['0', '1', '2', '3']]]) {
    const ops = pages(6, [2, 4]); assert.equal(ops.doc.pageCount(), 3);
    M.deletePage(ops, i); assert.deepEqual(all(ops).map((t) => t.split(' ').pop()), left, `쪽 ${i}`); assert.equal(ops.doc.pageCount(), 2, `쪽 ${i}`);
    for (const [k, o] of again(ops)) { assert.equal(o.doc.pageCount(), 2, k); assert.deepEqual(all(o), all(ops)); }
  }
});
test('문단이 쪽에 걸쳐 있으면 그 쪽에 보이던 글만 지운다', () => {
  const ops = pages(60, [], (i) => (i % 4) * 6 + 1), n = ops.doc.pageCount(), whole = all(ops).join('\n'), [a, b] = M.pageRange(ops, 1);
  assert.ok(a.off > 0 || b.off > 0, '걸친 문단이 있는 문서여야 한다');
  const cut = ops.copy(a, b).replace(/\r/g, ''); M.deletePage(ops, 1);
  assert.equal(ops.doc.pageCount(), n - 1); assert.equal([...all(ops).join('')].length, [...whole.replace(/\n/g, '')].length - [...cut.replace(/\n/g, '')].length);
});
test('쪽을 복사하면 바로 뒤에 같은 쪽이 생긴다', () => {
  for (const i of [0, 1, 2]) {
    const ops = pages(6, [2, 4]), was = all(ops); M.copyPage(ops, i); save(`copy${i}`, ops);
    const want = [...was]; want.splice(i * 2 + 2, 0, ...was.slice(i * 2, i * 2 + 2)); assert.deepEqual(all(ops), want, `쪽 ${i}`); assert.equal(ops.doc.pageCount(), 4, `쪽 ${i}`);
    for (const [k, o] of again(ops)) assert.equal(o.doc.pageCount(), 4, k);
  }
});
test('머리말 마당 여덟 가지가 저장되고 다시 열린다', () => {
  for (const [i, h] of M.HEADS.entries()) {
    const ops = fresh(); ops.insert(HERE, '본문');
    M.wearHead(ops, 0, true, 0, h, '도담 이야기', 42520); M.wearHead(ops, 0, false, 0, h, '도담 이야기', 42520); M.wearHead(ops, 0, false, 0, h, '도담 이야기', 42520); save(`head${i}`, ops);
    for (const [k, o] of again(ops)) for (const top of [true, false]) { const t = JSON.parse(o.doc.getHeaderFooterParaInfo(0, top, 0, 0)); assert.equal(t.paraCount, 1); assert.equal(t.text.includes('도담 이야기'), M.usesTitle(h), `${h[0]} ${k}`); }
  }
});
test('단마다 다른 너비와 방향', () => {
  const ops = pages(60, [], (i) => (i % 4) * 3 + 1); setColumns(ops, 0, { count: 2, spacing: 2000, scope: 'sec' });
  M.setColumnShape(ops, 0, 0, { direction: 1, widths: [13000, 27520], gaps: [2000] }); save('cols', ops);
  for (const [k, o] of again(ops)) { const c = M.columnShape(o, 0, 0, 42520); assert.equal(c.direction, 1, k); assert.ok(Math.abs(c.widths[0] - 13000) < 5 && Math.abs(c.gaps[0] - 2000) < 5, JSON.stringify(c)); }
  M.setColumnShape(ops, 0, 0, {}); assert.deepEqual(M.columnShape(ops, 0, 0, 42520).widths, []);
});
test('홀수 쪽과 짝수 쪽의 테두리를 따로 정한다', () => {
  const ops = pages(6, [2, 4]), line = (color) => ({ type: 1, width: 6, color }), box = (c) => ({ borderLeft: line(c), borderRight: line(c), borderTop: line(c), borderBottom: line(c) });
  M.setBorderOf(ops, 0, box('#ff0000'), 1); M.setBorderOf(ops, 0, box('#0000ff'), 2); save('sides', ops);
  for (const [k, o] of [['지금', ops], ...again(ops)]) { assert.equal(M.borderOf(o, 0, 1).borderLeft.color, '#ff0000', k); assert.match(o.doc.renderPageSvg(0), /#0000ff/i); assert.match(o.doc.renderPageSvg(1), /#ff0000/i); assert.doesNotMatch(o.doc.renderPageSvg(1), /#0000ff/i); }
});
