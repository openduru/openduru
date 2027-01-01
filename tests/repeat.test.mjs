// 되풀이하는 일(문서 끼워 넣기·상용구·메일 머지·라벨) 시험. 저장한 뒤 다시 열어서도 본다. OUT을 주면 견본을 남긴다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps, at } = await import('../src/edit/doc-ops.js');
const { TableOps } = await import('../src/edit/table-ops.js');
const { writeZip } = await import('../src/tools/zip.js');
const I = await import('../src/edit/insert-ops.js'), R = await import('../src/edit/repeat-ops.js'), D = await import('../src/edit/records.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const P = (para, off = 0, sec = 0) => ({ sec, para, off, cell: null });
const ok = (name, got, want = true) => { assert.deepEqual(got === undefined ? null : got, want, name); pass++; };
const keep = (name, bytes) => { if (process.env.OUT) fs.writeFileSync(`${process.env.OUT}/${name}`, bytes); };
const J = JSON.parse;

// ---------------- 자료 읽기 ----------------
const enc = new TextEncoder();
ok('CSV', D.parseCsv('이름,한마디\r\n자람,"안녕, ""반가워"""\n도담,"두\n줄"'), [['이름', '한마디'], ['자람', '안녕, "반가워"'], ['도담', '두\n줄']]);
ok('탭으로 나눔', D.parseCsv('가\t나,다\n1\t2'), [['가', '나,다'], ['1', '2']]);
ok('CP949', D.decodeText(Uint8Array.from([0xc0, 0xcc, 0xb8, 0xa7])), '이름');
ok('UTF-8 표식', (await D.readData(enc.encode('\uFEFF이름,반\n자람,1\n,\n도담,2'), 'a.csv'))[0], { name: 'a.csv', names: ['이름', '반'], list: [['자람', '1'], ['도담', '2']] });
ok('이름 겹침', D.toRecords([['가', '가', ''], ['1', '2', '3']]).names, ['가', '가 (2)', '항목 3']);
ok('엑셀 날짜', [D.excelDate(46023, 'date'), D.excelDate(46023.5, 'both'), D.excelDate(0.75, 'time')], ['2026-01-01', '2026-01-01 12:00', '18:00']);
const x = (s) => enc.encode(s);
const xlsx = await writeZip([
  { name: 'xl/workbook.xml', data: x('<workbook><sheets><sheet name="명단 &amp; 표" sheetId="1" r:id="rId1"/><sheet name="숨김" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>') },
  { name: 'xl/_rels/workbook.xml.rels', data: x('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
  { name: 'xl/sharedStrings.xml', data: x('<sst><si><t>이름</t></si><si><r><t>자</t></r><r><t>람</t></r><rPh sb="0" eb="1"><t>x</t></rPh></si></sst>') },
  { name: 'xl/styles.xml', data: x('<styleSheet><numFmts><numFmt numFmtId="170" formatCode="#,##0&quot;원&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/></cellXfs></styleSheet>') },
  { name: 'xl/worksheets/sheet1.xml', data: x('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>날</t></is></c><c r="D1" t="str"><v>돈</v></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="1"><v>46023</v></c><c r="C3"/><c r="D3" s="2"><v>12500</v></c></row></sheetData></worksheet>') },
]);
ok('XLSX', await D.readData(xlsx, 'a.xlsx'), [{ name: '명단 & 표', names: ['이름', '날', '항목 3', '돈'], list: [['자람', '2026-01-01', '', '12,500']] }]);
await assert.rejects(D.readData(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0]), 'a.xls'), /XLSX/); pass++;

const all = (ops) => Array.from({ length: ops.doc.getSectionCount() }, (_, s) => Array.from({ length: ops.doc.getParagraphCount(s) }, (_, k) => ops.text(P(k, 0, s))));
for (const ext of ['hwpx', 'hwp']) {
  const blank = blankBytes(HwpDocument, ext), make = () => { const d = new HwpDocument(blank); return [d, new DocOps(d)]; };
  const again = (d, f) => { for (const e of ['hwpx', 'hwp']) { const n = new HwpDocument(e === 'hwp' ? d.exportHwp() : d.exportHwpx()); f(new DocOps(n), e); n.free(); } };

  // ---------------- 끼워 넣기 ----------------
  const [src, so] = make();
  so.insert(P(0), '첫째\n둘째'); so.applyChar(P(1), P(1, 2), { bold: true });
  {
    const [d, ops] = make();
    ops.insert(P(0), '앞뒤');
    const end = R.insertDocument(ops, P(0, 1), src, { keepCharShape: true, keepParaShape: true }, '자료');
    ok(`${ext} 글 가운데`, [all(ops), [end.para, end.off]], [[['앞첫째', '둘째뒤']], [1, 2]]);
    ok(`${ext} 서식 유지`, [ops.charProps(P(1, 1)).bold, !!ops.charProps(P(1, 3)).bold], [true, false]);
    R.insertDocument(ops, end, src, {}, '자료');
    ok(`${ext} 책갈피`, I.bookmarks(ops).map((b) => b.name), ['자료', '자료 (2)']);
    again(d, (n, e) => ok(`${ext}→${e} 끼운 글`, all(n)[0].length, 3));
  }
  {
    const [d, ops] = make();
    ops.insert(P(0), '앞');
    J(d.setPageDef(0, JSON.stringify({ ...J(d.getPageDef(0)), landscape: true })) || '{}');
    const end = R.insertDocument(ops, P(0, 1), src, { keepCharShape: true, keepParaShape: true, keepPageShape: true });
    ok(`${ext} 쪽 모양 유지`, [d.getSectionCount() >= 2, J(d.getPageDef(1)).landscape, end.sec >= 1], [true, false, true]);
  }

  // ---------------- 상용구 ----------------
  {
    const [, ops] = make();
    ops.insert(P(0), '받는 사람');
    const t = ops.table(at(P(0), 0, 5), 2, 2);
    ops.insert(ops.cellStart(t, 0), '칸');
    const last = P(ops.doc.getParagraphCount(0) - 1);
    ops.copy(P(0), at(last, last.para, ops.len(last)));
    const bytes = R.clipToBytes(HwpDocument, ops, blank), clip = new HwpDocument(bytes);
    const [d2, o2] = make();
    o2.insert(P(0), '이');
    R.insertDocument(o2, P(0, 1), clip);
    ok(`${ext} 본문 상용구`, [o2.text(P(0)).startsWith('이받는 사람'), J(d2.getCursorModel()).lists.filter((l) => l.isCell).length], [true, 4]);
  }

  // ---------------- 메일 머지 ----------------
  const [tpl, to] = make();
  to.insert(P(0), '{{이름}} 님께, {{ 반 }}반 {{이름}}');
  to.applyChar(P(0), P(0, 6), { bold: true });
  const tt = to.table(P(0, to.len(P(0))), 1, 2);
  to.insert(to.cellStart(tt, 1), '점수 {{점수}}');
  I.addField(to, P(0, 0), { guide: '날짜를 넣으세요', name: '날짜' });
  ok(`${ext} 표시 이름`, [...R.mergeNames(to)].sort(), ['날짜', '반', '이름', '점수'].sort());
  ok(`${ext} 라벨 아님`, R.labelSheet(to), null);
  const recs = [{ 이름: '자람', 반: '1', 점수: '90', 날짜: '3월 2일' }, { 이름: '도담', 반: '', 점수: '1\n2', 날짜: '3월 3일' }, { 이름: '아주 긴 이름을 가진 자람', 반: '3' }];
  const steps = [];
  const out = await R.mergeDocuments(HwpDocument, tpl.exportHwpx(), recs, { onStep: (i, n) => { steps.push(`${i}/${n}`); } });
  const see = (ops) => {
    const firsts = all(ops).map((s) => s.find((t) => /님께/.test(t)));
    assert.match(firsts[0], /자람 님께, 1반 자람/); assert.match(firsts[1], /도담 님께, 반 도담/); assert.match(firsts[2], /아주 긴 이름을 가진 자람 님께, 3반 아주 긴 이름을 가진 자람/);
    return true;
  };
  ok(`${ext} 머지`, [steps, out.getSectionCount(), see(new DocOps(out)), out.pageCount()], [['1/3', '2/3', '3/3'], 3, true, 3]);
  ok(`${ext} 쪽 번호`, [0, 1, 2].map((s) => J(out.getSectionDef(s)).pageNum), [1, 1, 1]);
  ok(`${ext} 누름틀`, J(out.getFieldList()).map((f) => f.value).slice(0, 2), ['3월 2일', '3월 3일']);
  again(out, (n, e) => { ok(`${ext}→${e} 머지`, [n.doc.getSectionCount(), see(n), n.doc.pageCount()], [3, true, 3]); });
  keep(`merge-${ext}.hwpx`, out.exportHwpx()); keep(`merge-${ext}.hwp`, out.exportHwp());
  ok(`${ext} 그만두기`, await R.mergeDocuments(HwpDocument, tpl.exportHwpx(), recs, { onStep: (i) => i < 2 }), null);

  // ---------------- 라벨 ----------------
  for (const l of R.LABELS) assert.ok(R.labelFits(l), l.name);
  for (const [k, l] of [[0, R.LABELS[0]], [8, R.LABELS[8]]]) {
    const [d, ops] = make();
    const p = R.makeLabels(ops, l, k === 8), t = new TableOps(ops);
    ok(`${ext} ${l.name} 한 쪽`, [d.pageCount(), t.boxes(p).every((b) => b.pageIndex === 0)], [1, true]);
    const box = t.boxes(p), a = box.find((b) => b.row === 0 && b.col === 0), z = box.at(-1), px = 96 / 25.4;
    ok(`${ext} ${l.name} 자리`, [a.x / px - l.left, a.y / px - l.top, a.w / px - l.w, a.h / px - l.h, (z.x + z.w) / px - (210 - l.left), (z.y + z.h) / px - (297 - l.top)].map((v) => Math.abs(v) < 0.4), Array(6).fill(true));
    const q = ops.insert(p, '{{이름}} 귀하');
    ops.applyChar(at(q, 0, 0), at(q, 0, 6), { bold: true });
    ok(`${ext} 라벨 칸`, R.labelSheet(ops).cells.length, l.cols * l.rows);
    const n = l.cols * l.rows + 3, lab = await R.mergeDocuments(HwpDocument, d.exportHwpx(), Array.from({ length: n }, (_, i) => ({ 이름: `자람${i + 1}` })), { label: true });
    const texts = (doc) => { const o = new DocOps(doc), r = []; for (const f of J(doc.getCursorModel()).lists.filter((c) => c.isCell)) r.push(o.text({ sec: f.sectionIndex, para: 0, off: 0, cell: { ppi: f.hostPara, path: [{ controlIndex: f.controlIndex, cellIndex: f.cellIndex, cellParaIndex: 0 }] } })); return r.filter((s) => s); };
    ok(`${ext} ${l.name} 채움`, [lab.pageCount(), texts(lab)], [2, Array.from({ length: n }, (_, i) => `자람${i + 1} 귀하`)]);
    again(lab, (o, e) => ok(`${ext}→${e} 라벨`, [o.doc.pageCount(), texts(o.doc).length], [2, n]));
    keep(`label${k}-${ext}.hwp`, lab.exportHwp()); keep(`label${k}-${ext}.hwpx`, lab.exportHwpx());
  }
}
ok('준말', [R.findAbbr([{ key: 'ㅎㄱ' }, { key: '우리ㅎㄱ' }], '저는 우리ㅎㄱ', 7)?.start, R.findAbbr([{ key: 'ab' }], 'grab', 4), R.findAbbr([{ key: 'ab' }], '은ab', 3)?.start], [3, null, 1]);

// ---------------- 문서마당 ----------------
{
  const M = await import('../src/edit/madang.js'), empty = blankBytes(HwpDocument, 'hwpx');
  for (const t of M.TEMPLATES) {
    const bytes = M.buildTemplate(HwpDocument, t, empty), d = new HwpDocument(bytes), guides = JSON.stringify(t.body).match(/\[\[[^"\[\]]+\]\]/g)?.length || 0;
    ok(`서식 ${t.id}`, [d.pageCount(), J(d.getFieldList()).length], [1, guides]);
    const h = new HwpDocument(d.exportHwp()); ok(`서식 ${t.id} HWP`, [h.pageCount(), J(h.getFieldList()).length], [1, guides]);
    keep(`madang-${t.id}.hwpx`, bytes); h.free(); d.free();
  }
  // 줄 높이를 바꾼 표는 적어 둔 높이가 줄 높이의 합이어야 다음 쪽으로 밀리지 않는다(엔진 패치 0027)
  for (const [n, h] of [[19, 32], [21, 28], [16, 40]]) {
    const d = new HwpDocument(empty), o = new DocOps(d), p = o.table(o.split(o.insert(P(0), '제목')), n, 2), t = new TableOps(o);
    d.resizeTableCellsByPath(0, p.cell.ppi, JSON.stringify(p.cell.path), JSON.stringify(t.cells(p).map((c) => ({ cellIdx: c.cellIdx, heightDelta: h * 75 - t.props(p, c.cellIdx).height }))));
    ok(`표 ${n}줄 한 쪽`, d.pageCount(), 1); d.free();
  }
  // 글을 모두 지워도 글자 크기가 남는다
  const d = new HwpDocument(empty), o = new DocOps(d); let e = o.insert(P(0), '가나'); o.applyChar(P(0), e, { fontSize: 2200 }); o.deleteRange(P(0), e); o.insert(P(0), '다');
  ok('지운 뒤 글자 크기', J(d.getCharPropertiesAt(0, 0, 0)).fontSize, 2200); d.free();
}
console.log(`repeat: ${pass}개 통과`);

{ // 다듬은 서식이 없어도 문서마당 단추는 남긴다. 눌렀을 때 비어 있다고 알린다
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  for (const [f, id] of [['index.html', 'btn-madang-big'], ['mobile.html', 'm-madang']]) assert.ok(new RegExp(`id="${id}"`).test(read(f)) && !new RegExp(`id="${id}"[^>]* hidden`).test(read(f)), f);
  for (const f of ['src/edit/repeat-dialogs.js', 'src/mobile/main.js']) assert.ok(read(f).includes('서식은 준비 중입니다.'), f);
}
