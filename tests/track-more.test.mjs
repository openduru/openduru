// 변경 내용 추적(엔진 0048): 머리말·꼬리말·각주·미주·바탕쪽의 글, 표·그림·도형·수식을 통째로 넣고 지운 것.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js'), { TrackOps, reach } = await import('../src/edit/track-ops.js'), { at } = await import('../src/edit/doc-ops.js'), { TableOps } = await import('../src/edit/table-ops.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const J = JSON.parse, O = { sec: 0, para: 0, off: 0, cell: null }, pos = (para, off) => ({ ...O, para, off });
let pass = 0; const same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };
const made = (text, who = '자람') => { const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')), ops = new TrackOps(d, () => who); ops.insert(O, text); return ops; };
const look = (ops) => ops.changes().map((c) => `${c.a ? '' : '?'}${c.a?.box ? `[${c.a.box.kind}] ` : ''}${c.kind === 'insert' ? '+' : '-'}${c.text.replaceAll('\uFFFC', '')}${c.objects.length ? `<${c.objects}>` : ''}`);
const texts = (ops, q) => Array.from({ length: ops.paraCount(q) }, (_, k) => ops.text(at(q, k, 0)).replaceAll('\uFFFC', '')).join('|');
const kinds = (ops, para = 0) => J(ops.doc.trackObjects(0, para, '')).filter(Boolean).join();
const saves = (ops) => [['hwp', ops.doc.exportHwp()], ['hwpx', ops.doc.exportHwpx()]];
const again = (bytes) => new TrackOps(HwpDocument.openKeepingTracks(bytes, undefined, 540));
/** 저장했다 열어도 기록이 같고, 앱에서 정리한 것과 파일을 정리해 연 것이 모두 want(ops)와 같다 */
function ends(ops, see, yes, no, note) {
  const now = look(ops);
  for (const [ext, bytes] of saves(ops)) for (const all of [true, false]) {
    const k = again(bytes); same(look(k), now, `${note} ${ext} 다시 열기`);
    k.resolve(k.changes(), all); same([see(k), look(k), k.tracked], [all ? yes : no, [], false], `${note} ${ext} 앱 ${all}`); k.doc.free();
    const ids = all ? J(HwpDocument.trackedChanges(bytes)).map((c) => c.id) : [], d = HwpDocument.openTrackedChoice(bytes, undefined, JSON.stringify(ids)), f = new TrackOps(d); same(see(f), all ? yes : no, `${note} ${ext} 파일 ${all}`); d.free();
  }
}

for (const header of [true, false]) { // 머리말과 꼬리말
  const ops = made('본문 글'); let p = ops.side.openHeader(0, header, 0); p = ops.insert(p, '우리 학교\n둘째 줄'); ops.setRecording(true);
  p = ops.replaceShort(at(p, 0, 3), 2, '초등학교'); same([p.para, p.off, texts(ops, p)], [0, 7, '우리 초등학교학교|둘째 줄']);
  p = ops.insert(at(p, 1, 4), '!'); p = ops.replaceShort(at(p, 1, 5), 0, '?'); p = ops.replaceShort(at(p, 1, 4), 1, ''); // 방금 넣은 것은 정말 지운다
  ops.split(at(p, 0, 3));
  same(ops.mergeBack(at(p, 2, 0)).para, 1);
  const k = header ? '[header]' : '[footer]'; same(look(ops), [`${k} +¶초등학교`, `${k} -학교¶`, `${k} +?`]);
  same(ops.shownText(at(p, 1, 0)).replaceAll('\uFFFC', ''), '초등학교');
  const hf = (o) => { const q = o.side.openHeader(0, header, 0); return texts(o, q); };
  ends(ops, hf, '우리 |초등학교둘째 줄?', '우리 학교|둘째 줄', '머리말');
  same(reach(ops, ops.changes()[0].a).box.page, 0); ops.doc.free();
}
for (const kind of ['footnote', 'endnote']) { // 각주와 미주: 번호 자리는 건드리지 않는다
  const ops = made('본문 글입니다'); let p = ops.side.insertNote(pos(0, 2), kind); p = ops.insert(p, '첫 설명'); const min = ops.side.min(at(p, 0, 0)); ops.setRecording(true);
  ops.deleteRange(at(p, 0, 0), at(p, 0, min + 1)); ops.insert(at(p, 0, min), '새'); ops.insert(at(p, 0, ops.len(at(p, 0, 0))), '\n끝');
  same(look(ops), [`[${kind}] +새`, `[${kind}] -첫`, `[${kind}] +¶끝`]);
  const note = (o) => { const q = o.side.openNote(0, 0, J(o.doc.trackObjects(0, 0, '')).indexOf(kind)); return texts(o, q).slice(min); };
  ends(ops, note, '새 설명|끝', '첫 설명', kind);
  const c = reach(ops, ops.changes()[0].a); same([c.box.page, c.box.min], [0, min]); ops.doc.free();
}
{ // 바탕쪽
  const ops = made('본문'), slot = J(ops.doc.createMasterPage(0, JSON.stringify({ applyTo: 0 }))).applyTo, p = { ...O, box: { kind: 'header', apply: slot, page: 0, master: 0 } };
  ops.insert(p, '바탕 글'); ops.setRecording(true); ops.deleteRange(at(p, 0, 0), at(p, 0, 2)); ops.insert(at(p, 0, 4), '!'); same(look(ops), ['[header] -바탕', '[header] +!']);
  ends(ops, (o) => texts(o, p), ' 글!', '바탕 글', '바탕쪽'); same(reach(ops, ops.changes()[0].a).box.master, 0); ops.doc.free();
}
{ // 각주를 새로 넣기와 지우기: 본문의 번호와 안의 글이 함께
  const ops = made('본문 글'); ops.setRecording(true); ops.insert(ops.side.insertNote(pos(0, 2), 'footnote'), '새 각주');
  same(look(ops)[0], '+<footnote>'); ends(ops, (o) => `${texts(o, O)}/${kinds(o)}`, '본문 글/footnote', '본문 글/', '각주 넣기'); ops.doc.free();
  const o = made('본문 글'); o.insert(o.side.insertNote(pos(0, 2), 'footnote'), '있던 각주'); o.setRecording(true); same(o.deleteForward(pos(0, 2), 1).off, 3); same(look(o), ['-<footnote>']);
  ends(o, (x) => `${texts(x, O)}/${kinds(x)}`, '본문 글/', '본문 글/footnote', '각주 지우기'); o.doc.free();
}
const T = (ops) => new TableOps(ops), tableAt = (ops, n = 0) => { for (let k = 0; k < ops.paraCount(O); k++) { const l = J(ops.doc.trackObjects(0, k, '')); for (let c = 0; c < l.length; c++) if (l[c] === 'table' && !n--) return { ...pos(0, 0), cell: { ppi: k, path: [{ controlIndex: c, cellIndex: 0, cellParaIndex: 0 }] } }; } return null; };
{ // 표를 넣기와 지우기, 칸 안의 글
  const ops = made('앞 문단\n뒤 문단'); ops.setRecording(true); const q = ops.table(pos(0, 4), 2, 2); ops.insert(q, '칸 글'); same([look(ops)[0].includes('<table>'), look(ops)[1]], [true, '+칸 글']);
  const see = (o) => { const t = tableAt(o); return `${texts(o, O)}/${t ? o.text(t) : '표 없음'}`; }; ends(ops, see, `${texts(ops, O)}/칸 글`, '앞 문단|뒤 문단/표 없음', '표 넣기');
  const c = tableAt(ops); T(ops).deleteTable(c); same(tableAt(ops), null, '내가 넣은 표는 정말 지운다'); ops.doc.free();
  const o = made('앞 문단\n뒤 문단'); const r = o.table(pos(0, 4), 2, 2), t0 = texts(o, O); o.insert(r, '있던 글'); o.setRecording(true); const back = T(o).deleteTable(tableAt(o)); same([back.cell, look(o)], [null, ['-<table>']]);
  same([...o.markedObjects().values()], ['delete']); ends(o, see, `${t0}/표 없음`, `${t0}/있던 글`, '표 지우기'); o.doc.free();
}
{ // 떠 있는 도형 둘 가운데 하나, 표 안의 표, 수식
  const ops = made('도형 글'), shape = () => J(ops.doc.createShapeControl(JSON.stringify({ sectionIdx: 0, paraIdx: 0, charOffset: 1, width: 6000, height: 4000, horzOffset: 3000, vertOffset: 9000, shapeType: 'rectangle', treatAsChar: false })));
  shape(); ops.setRecording(true); shape(); same([kinds(ops), look(ops)], ['shape,shape', ['+<shape>']]); ends(ops, kinds, 'shape,shape', 'shape', '도형 넣기');
  const i = J(ops.doc.trackObjects(0, 0, '')).map((k, n) => [k, n]).filter(([k]) => k === 'shape').map(([, n]) => n), was = i.filter((n) => !J(ops.doc.trackOfControl(0, 0, '', n)).ins)[0]; same(ops.strike({ sec: 0, para: 0, ctrl: was }), true); same(ops.strike({ sec: 0, para: 0, ctrl: i.find((n) => n !== was) }), false); same(look(ops).sort(), ['+<shape>', '-<shape>']); ops.doc.free();
  const o = made('겹표'); let q = o.table(pos(0, 2), 1, 1); o.insert(q, '가나'); o.setRecording(true); q = o.table(at(q, 0, 1), 1, 1); same([q.cell.path.length, look(o)], [2, ['+<table>']]); same(T(o).deleteTable(q).cell.path.length, 1); same(look(o), []); o.doc.free();
  const e = made('수식 글'); e.setRecording(true); e.doc.insertEquation(0, 0, 2, '1 over 2', 1000, 0); same(look(e), ['+<equation>']); ends(e, kinds, 'equation', '', '수식'); e.doc.free();
}
{ // 추적을 끈 뒤에 넣은 개체는 옆 글의 기록을 물려받지 않는다. 떠 있는 개체 붙여 넣기
  const ops = made('가나'); ops.setRecording(true); ops.insert(pos(0, 1), '다라'); ops.setRecording(false); ops.doc.insertEquation(0, 0, 2, 'x', 1000, 0); same(look(ops), ['+다', '+라']); ops.doc.free();
  const o = made('가나'); const r = J(o.doc.createShapeControl(JSON.stringify({ sectionIdx: 0, paraIdx: 0, charOffset: 1, width: 6000, height: 4000, shapeType: 'rectangle', treatAsChar: false }))); o.doc.copyControl(0, 0, '', r.controlIdx); o.setRecording(true); o.pasteInternal(pos(0, 2)); same([kinds(o), look(o)], ['shape,shape', ['+<shape>']]); o.doc.free();
}
console.log(`track-more: ${pass}개 통과`);
