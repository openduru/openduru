// 여러 쪽에 걸친 표 안의 겹친 표에 글자를 칠 때: 쪽 나누기를 미뤄도 바로 나눈 것과 그림·커서·칸 자리가 같아야 한다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
const { TableOps } = await import('../src/edit/table-ops.js');
globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const at = (p, off) => ({ ...p, off });

/** 세 쪽쯤 되는 칸 안에 작은 표를 넣은 문서와, 그 작은 표의 첫 칸 */
function make(ext) {
  const doc = new HwpDocument(blankBytes(HwpDocument, ext)), ops = new DocOps(doc), T = new TableOps(ops);
  const outer = ops.cellStart(ops.table({ sec: 0, para: 0, off: 0, cell: null }, 2, 2), 0);
  ops.insert(outer, Array.from({ length: 70 }, (_, i) => `${i}번째 줄`).join('\n'));
  const inner = ops.cellStart(ops.table({ ...outer, para: 60, off: 0, cell: { ...outer.cell, path: [{ ...outer.cell.path[0], cellParaIndex: 60 }] } }, 2, 3), 0);
  assert.equal(inner.cell.path.length, 2);
  return { doc, ops, T, p: inner };
}
/** 앱이 글자 하나를 치는 차례(editor의 #run). fast가 거짓이면 바로 넣고 바로 쪽을 나눈다 */
function type(o, p, count, text, fast) {
  const fit = o.T.beginFit(p);
  let next;
  o.ops.steady = false; o.ops.hold = fast;
  if (fast) next = o.ops.replaceShort(p, count, text);
  else { if (count) o.ops.deleteRange(p, at(p, p.off + count)); next = text ? o.ops.insert(p, text) : p; }
  const steady = o.ops.steady;
  o.T.endFit(fit, false, false, steady);
  o.ops.settleFlow(); o.ops.layoutChanged();
  return { next, steady };
}
const pages = (o) => Array.from({ length: o.doc.pageCount() }, (_, i) => o.doc.renderPageSvg(i));
let pass = 0;
for (const ext of ['hwp', 'hwpx']) {
  const a = make(ext), b = make(ext);
  assert.ok(a.doc.pageCount() > 1, '여러 쪽');
  let p = a.p, waited = 0, flowed = 0;
  for (const s of [...'가나다 라마바사아 자차카타파하 거너더러 ', null, null, ...'끝말']) {
    const from = s ? p : at(p, p.off - 1), n = s ? 0 : 1;
    const x = type(a, from, n, s || '', false), y = type(b, from, n, s || '', true);
    y.steady ? waited++ : flowed++;
    assert.deepEqual(y.next, x.next);
    const r = b.ops.rect(y.next);
    assert.deepEqual(r, a.ops.rect(x.next), `${ext} ${JSON.stringify(s)}: 커서`);
    assert.ok(a.doc.renderPageSvg(r.pageIndex) === b.doc.renderPageSvg(r.pageIndex), `${ext} ${JSON.stringify(s)}: 쪽 그림`);
    assert.deepEqual(b.T.boxesOn(y.next, r.pageIndex), a.T.boxes(x.next).filter((c) => c.pageIndex === r.pageIndex), `${ext}: 칸 자리`);
    p = y.next;
  }
  assert.ok(waited > flowed && flowed > 0, `미룬 것 ${waited}, 바로 나눈 것 ${flowed}`);
  b.ops.settle();
  assert.deepEqual(pages(b), pages(a), `${ext}: 마친 뒤`);
  // 표가 없는 쪽은 빈 목록
  assert.deepEqual(b.T.boxesOn(p, 0), []);
  pass++;
}
console.log(`겹친 표에 글자 치기 시험 ${pass}개 통과`);
