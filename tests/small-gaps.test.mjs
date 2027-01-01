// 작은 빈틈: 날짜·받침 정렬, 자리 기억, 넣은 인용의 방식 바꾸기
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { orderBy, dateIn } = await import('../src/edit/text-tools.js');
const { DocOps, at } = await import('../src/edit/doc-ops.js');
const { placeStore, forgetPlaces } = await import('../src/edit/place-store.js');
const { places } = await import('../src/edit/privacy-ops.js');
const C = await import('../src/edit/cite-ops.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

// ── 날짜 ──
for (const s of ['2026. 3. 5.', '2026-03-05', '2026년 3월 5일', '20260305', "'26.3.5.", '26.3.5.', '접수 2026/3/5 (목)']) assert.equal(dateIn(s), dateIn('2026-3-5'), s);
for (const s of ['없음', '', '3학년 2반', '2026. 13. 5.', '010-1234-5678', '1,234원', '전화 063-123-4567']) assert.equal(dateIn(s), null, s);
assert.ok(dateIn('2026. 3. 5. 오후 2:30') > dateIn('2026. 3. 5. 14:29')); assert.equal(dateIn('2026. 3. 5. 오후 2:30'), dateIn('2026. 3. 5. 14시 30분')); assert.ok(dateIn('2026. 3. 5. 오전 12:10') < dateIn('2026. 3. 5. 1:00'));
assert.ok(dateIn('2026년 3월') < dateIn('2026년 3월 1일')); assert.ok(dateIn('2025년') < dateIn('2026년')); assert.ok(dateIn('98.3.5.') < dateIn('2001.1.1.')); assert.ok(dateIn('3월 5일') < dateIn('12월 1일'));
const D = (l, by, opt = {}, desc = false) => orderBy(l.map((x) => [x]), [{ at: 0, by, desc }], opt).map((i) => l[i]);
assert.deepEqual(D(['2026. 12. 1.', '미정', '2026-2-10', '2025년 12월 31일'], 'date'), ['2025년 12월 31일', '2026-2-10', '2026. 12. 1.', '미정']);
assert.deepEqual(D(['2026. 12. 1.', '미정', '2026-2-10'], 'date', {}, true), ['2026. 12. 1.', '2026-2-10', '미정'], '날짜가 없는 것은 늘 뒤로');
// ── 받침부터 ──
assert.deepEqual(D(['강', '간', '가', '각', '나'], 'end'), ['가', '나', '각', '간', '강']);
assert.deepEqual(D(['바람', '사랑', '구름', '노래'], 'end', { back: true }), ['노래', '바람', '구름', '사랑'], '뒤에서부터 견주면 끝소리가 같은 말끼리');

// ── 자리 기억 ──
{
  const box = new Map(), st = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) }; let f = { name: '가.hwpx', folder: 'D:\\문서\\' };
  const s = placeStore(() => f, st), p = { sec: 0, para: 3, off: 2, cell: null }, c = at({ sec: 0, para: 0, off: 0, cell: { ppi: 1, path: [{ controlIndex: 0, cellIndex: 2, cellParaIndex: 0 }] } }, 1, 4);
  s.save({ 1: p, 2: c }); assert.deepEqual(s.load(), { 1: p, 2: c }); f = { name: '나.hwpx', folder: 'D:\\문서\\' }; assert.deepEqual(s.load(), {});
  f = { name: '저장 전', folder: '' }; s.save({ 1: p }); assert.deepEqual(s.load(), {}, '저장하지 않은 문서는 남기지 않는다');
  f = { name: '가.HWPX', folder: 'd:\\문서\\' }; assert.deepEqual(s.load()[1], p); forgetPlaces('D:\\문서\\가.hwpx', st); assert.deepEqual(s.load(), {});
  for (let i = 0; i < 60; i++) { f = { name: `${i}.hwpx`, folder: 'D:\\' }; s.save({ 1: p }); } assert.equal(Object.keys(JSON.parse([...box.values()][0])).length, 50);
  for (const bad of ['', '[]', '{"d:\\\\59.hwpx":{"places":{"1":{"sec":-1},"x":1,"2":{"sec":0,"para":0,"off":0,"cell":{"ppi":0,"path":[]}}}}}']) { box.set([...box.keys()][0], bad); assert.deepEqual(s.load(), {}); }
}

// ── 넣은 인용의 방식 ──
{
  const list = [{ kind: 'article', authors: '김자람; 이도담', year: '2023', title: '첫째 논문', journal: '학회지', volume: '3', issue: '2', pages: '5-9' }, { kind: 'book', authors: 'Doe, Jane A.', year: '2024', title: 'On X', publisher: 'P' }].map(C.cleanSource), t = C.tails(list);
  const doc = HwpDocument.createEmpty(); doc.createBlankDocument(); const ops = new DocOps(doc), P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
  ops.insert(P(0), `앞 글 ${C.cite(list[0], 'date', { page: '12' })} 가운데 ${C.cite(list[1], 'date', { page: '3-5' })} 끝 (김자람, 2023).\n`);
  C.putList(ops, P(1), list, { style: 'date', title: '참고 문헌', tails: t });
  const before = [0, 1, 2, 3].map((i) => ops.text(P(i)));
  const n = C.restyle(ops, list, 'korean', places(ops)); assert.deepEqual(n, { cites: 2, rows: 2 });
  assert.equal(ops.text(P(0)), `앞 글 ${C.cite(list[0], 'korean', { page: '12' })} 가운데 ${C.cite(list[1], 'korean', { page: '3-5' })} 끝 (김자람, 2023).`);
  assert.equal(ops.text(P(1)), '참고 문헌'); assert.equal(ops.text(P(2)), C.plain(C.entry(C.sorted(list)[0], 'korean'))); assert.equal(ops.charProps(P(2, 12)).italic, false);
  assert.deepEqual(C.restyle(ops, list, 'korean', places(ops)), { cites: 0, rows: 0 }, '두 번 하면 바뀌지 않는다');
  C.restyle(ops, list, 'date', places(ops)); assert.deepEqual([0, 1, 2, 3].map((i) => ops.text(P(i))), before, '되바꾸면 처음과 같다');
  const i = before[2].indexOf('학회지'); assert.equal(ops.charProps(P(2, i + 1)).italic, true); assert.equal(ops.charProps(P(2, 1)).italic, false);
  // 각주에 넣은 것
  let q = ops.side.insertNote(P(0, 3), 'footnote', 3); q = ops.insert(q, `${C.plain(C.entry(list[0]))} 12쪽.`);
  assert.equal(C.restyle(ops, list, 'korean', places(ops)).rows, 3); const note = places(ops).find((x) => x.where === '각주'); assert.ok(note.text.endsWith(`${C.plain(C.entry(list[0], 'korean'))} 12쪽.`), note.text);
  doc.free();
}
// ── 문서 비교: 표의 줄·칸, 합친 칸, 개체 ──
{
  const { partsOf, markParts, tableDiff } = await import('../src/edit/compare-parts.js'), { TableOps } = await import('../src/edit/table-ops.js'), { paragraphs, compareParagraphs, markLooks, countDiff } = await import('../src/edit/compare-ops.js');
  const make = (change) => {
    const doc = HwpDocument.createEmpty(); doc.createBlankDocument(); const ops = new DocOps(doc), P = (para) => ({ sec: 0, para, off: 0, cell: null }); ops.insert(P(0), '머리글\n\n꼬리글');
    const r = JSON.parse(doc.createTable(0, 1, 0, 3, 3)), t = new TableOps(ops), cell = { sec: 0, para: 0, off: 0, cell: { ppi: r.paraIdx, path: [{ controlIndex: r.controlIdx, cellIndex: 0, cellParaIndex: 0 }] } };
    t.fill(cell, 0, 0, [['이름', '반', '점수'], ['자람', '1반', '90'], ['도담', '2반', '85']]);
    const last = doc.getParagraphCount(0) - 1, s = (x, w = 6000) => doc.createShapeControl(JSON.stringify({ sectionIdx: 0, paraIdx: last, charOffset: 0, width: w, height: 4000, horzOffset: x, vertOffset: 40000, shapeType: 'rectangle', treatAsChar: false, textWrap: 'InFrontOfText' }));
    s(0); change?.({ doc, ops, t, cell, s });
    const out = { paras: paragraphs(ops, true), parts: partsOf(ops) }; doc.free(); return out;
  };
  const A = make(), see = (B) => { const rows = markParts(markLooks(compareParagraphs(A.paras, B.paras)), A.parts, B.parts); return { rows, n: countDiff(rows), what: rows.flatMap((r) => r.what || []) }; };
  assert.equal(see(make()).n.all, 0, '같은 문서는 다른 곳이 없다');
  let r = see(make(({ t, cell }) => { t.insertRows(cell, t.region(cell, 3), true, 1); t.fill(cell, 2, 0, [['새롬', '3반', '70']]); })); assert.ok(r.what.includes('표의 3번째 줄이 더해짐'), r.what); assert.equal(r.rows.filter((x) => x.kind === 'add').length, 3);
  r = see(make(({ t, cell }) => t.deleteCols(cell, t.region(cell, 1)))); assert.ok(r.what.some((x) => x.startsWith('표의 2번째 칸이 빠짐')), r.what);
  r = see(make(({ t, cell }) => t.merge(cell, t.region(cell, 0, 1)))); assert.ok(r.what.some((x) => x.startsWith('합친 칸이 다름: 1번째 줄 1번째 칸')), r.what);
  r = see(make(({ s }) => s(20000))); assert.deepEqual(r.rows.filter((x) => x.kind === 'add').map((x) => x.b.text), ['[도형 21×14mm]']); assert.ok(r.rows.find((x) => x.kind === 'add').b.p);
  assert.deepEqual(tableDiff(A.parts.tables[0], A.parts.tables[0]), []);
}
console.log('작은 빈틈 통과');
