// 단을 채우는 어울림 표의 자리와 제목 차례 표시(엔진 패치 0028). 자리는 정품 한글로 만든 PDF에서 잰 것과 견준다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
const { setColumns } = await import('../src/edit/page-ops.js');
const { readZip, writeZip } = await import('../src/tools/zip.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.5; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const P = (para, off = 0) => ({ sec: 0, para, off, cell: null }), J = JSON.parse;
const at = (d) => { for (let i = 0; i < d.pageCount(); i++) { const c = J(d.getPageControlLayout(i)).controls.find((v) => v.type === 'table'); if (c) return { page: i, ...c }; } return null; };
const near = (name, got, want, by = 1.5) => { assert.ok(Math.abs(got - want) <= by, `${name}: ${got} ≠ ${want}`); pass++; };
const make = () => {
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwp')), o = new DocOps(d);
  o.insert(P(0), Array.from({ length: 30 }, (_, i) => `${i} 동해물과 백두산이 마르고 닳도록 하느님이 보우하사`).join('\n'));
  o.insert(P(5), '\n');
  o.table(P(5), 3, 5);
  return { d, o, set: (v) => { const a = at(d); d.setTableProperties(0, a.paraIdx, a.controlIdx, JSON.stringify(v)); return at(d); } };
};
const base = { treatAsChar: false, vertRelTo: 'Para', vertAlign: 'Top', horzRelTo: 'Para', horzAlign: 'Left', horzOffset: 0, restrictInPage: true };
for (const textWrap of ['Square', 'TopAndBottom']) {
  const { d, set } = make(), y0 = set({ ...base, textWrap, vertOffset: 0 }).y;
  for (const v of [3000, 9000]) {
    near(`${textWrap} 거리 ${v}`, set({ vertOffset: v }).y - y0, v / 75);
    for (const [ext, bytes] of [['hwp', d.exportHwp()], ['hwpx', d.exportHwpx()]]) { const n = new HwpDocument(bytes); near(`${textWrap} ${ext} 다시 열기`, at(n).y - y0, v / 75); n.free(); }
  }
  // 쪽 아래로 넘치면 나누지 않고 통째로 다음 쪽 맨 위
  const a = at(d), low = Math.round((J(d.getPageInfo(0)).footerArea.y - y0 - a.h / 2) * 75), b = set({ vertOffset: low, pageBreak: 0 });
  assert.equal(b.page, 1, `${textWrap} 다음 쪽`); pass++;
  near(`${textWrap} 표 높이 그대로`, b.h, a.h);
  assert.equal(J(d.getTableProperties(0, b.paraIdx, b.controlIdx)).textWrap, textWrap, '문서의 배치는 그대로'); pass++;
  d.free();
}
{ // 제목 끝에서 엔터: 차례 표시는 제목에 남고, 새 빈 문단에 표를 옮길 수 있다
  const { d, o } = make(), z = await readZip(d.exportHwpx());
  const files = z.map((f) => (/section0\.xml$/.test(f.name) ? { ...f, data: new TextEncoder().encode(new TextDecoder().decode(f.data).replace(/(<hp:t>0 동해물과[^<]*)<\/hp:t>/, '$1<hp:titleMark ignore="0"/></hp:t>')) } : f));
  d.free();
  const n = new HwpDocument(await writeZip(files)), p = new DocOps(n), mark = async () => (new TextDecoder().decode((await readZip(n.exportHwpx())).find((f) => /section0\.xml$/.test(f.name)).data).match(/<hp:p [\s\S]*?<\/hp:p>/g) || []).findIndex((s) => s.includes('titleMark'));
  assert.equal(await mark(), 0, '차례 표시를 읽음'); pass++;
  p.split(P(0, p.len(P(0))));
  assert.equal(await mark(), 0, '나눈 뒤에도 제목에'); pass++;
  const f = at(n);
  n.setTableProperties(0, f.paraIdx, f.controlIdx, JSON.stringify({ treatAsChar: true }));
  const t = at(n);
  n.moveInlineControl(JSON.stringify({ owner: { kind: 'body', sectionIndex: 0, paragraphIndex: t.paraIdx, cellPath: [] }, controlIndex: t.controlIdx }), JSON.stringify({ owner: { kind: 'body', sectionIndex: 0, paragraphIndex: 1, cellPath: [] }, charOffset: 0 }));
  assert.equal(at(n).paraIdx, 1, '새 문단에 표'); pass++;
  n.free();
}
const tops = (d, n = d.getParagraphCount(0)) => Array.from({ length: n }, (_, i) => J(d.getCursorRect(0, i, 0)).y), both = (d) => [['그대로', d], ...['Hwp', 'Hwpx'].map((k) => [k, new HwpDocument(d[`export${k}`]())])];
const fresh = (lines) => { const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')), o = new DocOps(d); let p = P(0); lines.forEach((t, i) => { if (i) p = o.split(p); if (t) p = o.insert(p, t) || p; }); return { d, o }; };
const float = (d, para, textWrap) => d.createShapeControl(JSON.stringify({ sectionIdx: 0, paraIdx: para, charOffset: 0, width: 6000, height: 5000, horzOffset: 20000, vertOffset: 400, treatAsChar: false, textWrap, shapeType: 'rectangle' }));
// 빈 문단에 떠 있는 도형이 있어도 그 문단의 줄은 남는다: 바로 아래 표가 올라오지 않는다(정품과 같음)
for (const wrap of ['InFrontOfText', 'BehindText', 'Square']) {
  const { d, o } = fresh(['앞 글', '', '']); o.table(P(2), 2, 2); const y = at(d).y; float(d, 1, wrap);
  for (const [k, n] of both(d)) near(`${wrap} 도형 아래 표 ${k}`, at(n).y, y);
}
{ // 고른 글만 두 단: 떠 있는 도형도, 아래의 넓은 표도 위의 글을 밀지 않는다
  const L = ['첫 줄', '까치와 사과를 나눠 먹은 자람이의 하루를 적어요. '.repeat(3), '나비가 날아와 도담이 옆에 앉았어요. '.repeat(3), '하나', '둘'];
  const two = (d) => { d.setColumnDefAt(0, 3, 0, 1, 0, 0, 0, 0, true); d.setColumnDefAt(0, 1, 0, 2, 0, 2268, 0, 0, true); }, plain = fresh(L); two(plain.d); const want = tops(plain.d, 5);
  assert.ok(Math.abs(want[1] - want[2]) < 1, '두 단이 나란히'); pass++;
  for (const para of [0, 1, 2, 3]) { const { d } = fresh(L); float(d, para, 'InFrontOfText'); two(d); for (const [k, n] of both(d)) tops(n, 5).forEach((y, i) => near(`도형 ${para} 문단 ${i} ${k}`, y, want[i])); }
  const { d, o } = fresh([...L, '']); o.table(P(5), 2, 2); two(d);
  for (const [k, n] of both(d)) tops(n, 5).forEach((y, i) => near(`아래 표 문단 ${i} ${k}`, y, want[i]));
}
{ // 옆 자리가 넓은 어울림 표: 넣고, 치고, 옮긴 뒤에도 옆의 글이 표를 비켜 간다
  const { d, o, set } = make(), a = at(d), cells = J(d.getTableDimensions(0, a.paraIdx, a.controlIdx)).cellCount;
  d.resizeTableCells(0, a.paraIdx, a.controlIdx, JSON.stringify(Array.from({ length: cells }, (_, cellIdx) => ({ cellIdx, widthDelta: -3400 }))));
  const clear = (name) => {
    const t = at(d), body = J(d.getPageTextLayout(0)).runs.filter((r) => r.text.trim() && r.cellIdx === undefined), beside = body.filter((r) => r.y + r.h > t.y + 1 && r.y < t.y + t.h - 1);
    assert.ok(beside.length, `${name}: 옆에 글이 있음`); assert.ok(beside.every((r) => r.x >= t.x + t.w - 1), `${name}: 겹치지 않음`); pass += 2;
  };
  set({ ...base, textWrap: 'Square', vertOffset: 0 }); clear('어울림');
  for (let i = 0; i < 20; i++) o.insert(P(a.paraIdx + 1, 3), '가나 '); clear('옆 글을 치면');
  set({ vertOffset: 3000 }); clear('표를 옮기면'); d.free();
}
console.log(`어울림 표와 제목 표시 시험 ${pass}가지 통과`);
