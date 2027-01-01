// 표를 여러 번 끌어 옮기기: 놓은 자리에 가고, 거리가 쌓이지 않고, 쪽을 되풀이해 나누지 않는다
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
const { TableOps } = await import('../src/edit/table-ops.js');
const { ObjectMove } = await import('../src/edit/object-move.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.5; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const J = JSON.parse, P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
let pass = 0;
const ok = (name, v) => { assert.ok(v, name); pass++; };
for (const textWrap of ['Square', 'TopAndBottom']) {
  const doc = new HwpDocument(blankBytes(HwpDocument, 'hwp')), ops = new DocOps(doc), tb = new TableOps(ops);
  // 한 줄 문단과 빈 문단이 섞인 두 쪽
  ops.insert(P(0), Array.from({ length: 80 }, (_, i) => (i % 3 ? `${i}번째 줄입니다` : '')).join('\n'));
  ops.table(P(12), 3, 5);
  const list = (page) => J(doc.getPageControlLayout(page)).controls.filter((c) => c.type === 'table').map((c) => ({ kind: 'table', page, sec: c.secIdx, para: c.paraIdx, ctrl: c.controlIdx, path: null, x: c.x, y: c.y, w: c.w, h: c.h }));
  const one = () => { for (let i = 0; i < doc.pageCount(); i++) if (list(i)[0]) return list(i)[0]; return null; };
  const inT = (o) => ({ sec: o.sec, para: 0, off: 0, cell: { ppi: o.para, path: [{ controlIndex: o.ctrl, cellIndex: 0, cellParaIndex: 0 }] } });
  let sets = 0;
  const setProps = (o, v) => { sets++; tb.setTableProps(inT(o), v); };
  const mv = new ObjectMove(ops, { props: (o) => tb.tableProps(inT(o)), setProps, list });
  setProps(one(), { treatAsChar: false, textWrap, vertRelTo: 'Para', vertAlign: 'Top', horzRelTo: 'Para', horzAlign: 'Left', horzOffset: 0, vertOffset: 0 });
  const text = () => Array.from({ length: ops.paraCount(P(0)) }, (_, i) => ops.text(P(i))).filter(Boolean).join('|'), before = text();
  for (const [dy, turn] of [[40, 0], [200, 0], [-150, 0], [300, 0], [-260, 0], [100, 1], [180, 0], [-120, -1], [60, 0], [-90, 0]]) {
    const o = one(), y = o.y + dy, page = o.page + turn; sets = 0;
    const at = mv.moveFloat(o, page, o.x, y), name = `${textWrap} ${dy} ${turn}`;
    ok(`${name}: 놓은 쪽 ${at?.page} = ${page}`, at?.page === page);
    ok(`${name}: 놓은 높이 ${at.y} = ${y}`, Math.abs(at.y - y) < 3);
    ok(`${name}: 자리 고치기 ${sets}번`, sets <= 24);
  }
  ok(`${textWrap} 글은 그대로`, text() === before);
  ok(`${textWrap} 표는 하나`, Array.from({ length: doc.pageCount() }, (_, i) => list(i).length).reduce((a, b) => a + b) === 1);
  doc.free();
}
console.log(`표 끌어 옮기기 시험 ${pass}가지 통과`);
