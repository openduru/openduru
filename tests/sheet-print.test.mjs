// 엑셀 인쇄: 파일에 적힌 설정, 쪽 나누기, 머리말 부호
import test from 'node:test';
import assert from 'node:assert/strict';
import { Axis } from '../src/sheet/model.js';
import { cut, headRuns, inked, layout, noSetup, printRefs, readSetup, readSetups } from '../src/sheet/pages.js';
import { lineHigh, printSize } from '../src/sheet/print-size.js';
import { writeZip } from '../src/tools/zip.js';

const enc = (s) => new TextEncoder().encode(s), even = (n, px) => new Axis(n, () => px);
const xml = (tail, head = '') => `<worksheet>${head}<sheetData><row/></sheetData>${tail}</worksheet>`;

test('인쇄 설정 읽기', async () => {
  const s = readSetup(xml('<printOptions horizontalCentered="1" gridLines="1"/><pageMargins left="0.5" right="0.5" top="1" bottom="1" header="0.3" footer="0.3"/><pageSetup paperSize="8" scale="80" orientation="landscape" pageOrder="overThenDown"/><headerFooter differentFirst="1"><oddHeader>&amp;C가 &amp;P</oddHeader><firstHeader>표지</firstHeader></headerFooter><rowBreaks count="1"><brk id="20" max="16383" man="1"/></rowBreaks>'));
  assert.deepEqual([s.own, s.paper, s.wide, s.scale, s.over, s.centerH, s.grid, s.margin.left, s.breaks.rows], [true, [297, 420], true, 0.8, true, true, true, 0.5, [20]]); assert.deepEqual(s.head, { odd: '&C가 &P', even: '&C가 &P', first: '표지' });
  assert.deepEqual(readSetup(xml('<pageSetup fitToHeight="0"/>', '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')).fit, [1, 0]); assert.equal(readSetup(xml('')).own, false);
  assert.deepEqual(printRefs("'가 나'!$B$2:$H$40,'가 나'!$1:$3,시트!$A:$C").map((r) => [r.r1, r.c1, r.r2, r.c2, r.only]), [[1, 1, 39, 7, undefined], [0, 0, 2, Infinity, 'rows'], [0, 0, Infinity, 2, 'cols']]);
  const zip = await writeZip([{ name: 'xl/workbook.xml', data: enc('<workbook xmlns:r="r"><sheets><sheet name="가 &amp; 나" sheetId="1" r:id="rId7"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">\'가 &amp; 나\'!$A:$A,\'가 &amp; 나\'!$1:$2</definedName><definedName name="_xlnm.Print_Area" localSheetId="0">\'가 &amp; 나\'!$A$1:$C$9</definedName></definedNames></workbook>') }, { name: 'xl/_rels/workbook.xml.rels', data: enc('<Relationships><Relationship Id="rId7" Target="worksheets/sheet3.xml"/></Relationships>') }, { name: 'xl/worksheets/sheet3.xml', data: enc(xml('<pageSetup/>')) }]);
  const got = (await readSetups(zip)).get('가 & 나'); assert.deepEqual([got.rows, got.cols, got.areas.length], [[0, 1], [0, 0], 1]); assert.equal((await readSetups(enc('아님'))).size, 0);
});
test('쪽 나누기: 자리, 정한 나눔, 되풀이할 줄, 숨긴 줄, 종이보다 큰 줄', () => {
  assert.deepEqual(cut(even(20, 10), 0, 9, 40).map((x) => x.slice(0, 2)), [[0, 40], [40, 80], [80, 100]]); assert.deepEqual(cut(even(20, 10), 0, 9, 40, [2]).map((x) => x.slice(0, 2)), [[0, 20], [20, 60], [60, 100]]);
  assert.deepEqual(cut(even(20, 10), 0, 9, 40, [], [0, 0]), [[0, 40, false], [40, 70, true], [70, 100, true]]);
  assert.deepEqual(cut(new Axis(5, (i) => (i === 1 ? 0 : 10)), 0, 4, 20).map((x) => x.slice(0, 2)), [[0, 20], [20, 40]]); assert.deepEqual(cut(new Axis(2, () => 100), 0, 0, 40).map((x) => x.slice(0, 2)), [[0, 40], [40, 80], [80, 100]]);
});
test('한 폭에 맞추기와 설정이 없는 시트', () => {
  const used = { r1: 0, c1: 0, r2: 99, c2: 19 }, rows = even(200, 20), cols = even(40, 70), fit = layout({ rows, cols }, { ...noSetup(), own: true, fit: [1, 0] }, used);
  assert.ok(fit.pages.every((p) => p.x[0] === 0 && p.x[1] === 1400) && fit.scale < 0.5 && fit.scale > 0.4); assert.ok(fit.width < fit.height);
  const auto = layout({ rows, cols }, noSetup(), used); assert.ok(auto.width > auto.height, '넓으면 가로로'); assert.ok(auto.pages.every((p) => p.x[1] === 1400)); assert.equal(auto.pages.at(-1).y[1], 2000);
  const small = layout({ rows, cols }, noSetup(), { r1: 0, c1: 0, r2: 3, c2: 3 }); assert.equal(small.scale, 1); assert.equal(small.pages.length, 1); assert.equal(layout({ rows, cols }, noSetup(), null).pages.length, 0);
  const two = { ...noSetup(), own: true }, down = layout({ rows, cols }, two, used), over = layout({ rows, cols }, { ...two, over: true }, used); assert.equal(down.pages[1].x[0], 0); assert.ok(over.pages[1].x[0] > 0 && down.pages.length === over.pages.length);
});
test('맨 끝의 빈 쪽은 찍지 않는다', () => {
  const cell = (t) => ({ t }), sheet = { rows: new Map([[0, new Map([[0, cell('가')], [9, cell('나')]])], [99, new Map([[0, cell('다')]])]]), merges: [], raw: { looks: [], draws: [] }, cell: () => null }, used = inked(sheet), rows = even(200, 20), cols = even(40, 70), set = { ...noSetup(), own: true };
  const m = layout({ rows, cols }, set, used), down = layout({ rows, cols }, set, { ...used, low: null }); assert.ok(down.pages.length === 6 && m.pages.length === 4, `${down.pages.length} → ${m.pages.length}`); // 왼쪽 세 쪽은 가운데가 비어도 찍고, 오른쪽은 첫 쪽만
  assert.equal(layout({ rows, cols }, { ...set, areas: [{ r1: 0, c1: 0, r2: 99, c2: 9 }] }, used).pages.length, 6, '인쇄 영역을 정했으면 그대로');
});
test('머리말 부호', () => {
  const r = headRuns('&L&"맑은 고딕,Bold"&14제목&C&P / &N&R&A && &F&K010203!', { page: 2, pages: 5, file: '가.xlsx', sheet: '나' });
  assert.deepEqual(r.L, [{ s: '제목', size: 14, font: '맑은 고딕', bold: true, italic: false }]); assert.equal(r.C.map((x) => x.s).join(''), '2 / 5'); assert.deepEqual(r.R.map((x) => x.s), ['나 & 가.xlsx', '!']); assert.equal(r.R[1].ink, '#010203');
});

test('인쇄할 때의 줄 높이와 숫자 폭: 정품 엑셀이 만든 PDF의 표 선에서 잰 점(600dpi)', () => {
  const dots = (px) => Math.round(px * 600 / 96), of = (font, size, high) => { const p = printSize(font, size, () => 0.5, high); return [p.digit, ...[high, 60, 30, 12].map((pt) => dots(p.row(pt)))]; };
  assert.deepEqual(of('맑은 고딕', 11, 17.4), [51, 139, 479, 239, 95]); assert.deepEqual(of('굴림', 11, 14.4), [53, 113, 470, 235, 94]); assert.deepEqual(of('Calibri', 11, 14.4).slice(1), [121, 504, 252, 100]); assert.deepEqual(of('Arial', 10, 13.2).slice(1), [103, 468, 234, 93]);
  assert.equal(dots(printSize('맑은 고딕', 11, () => 0.5, 16.5).row(16.5)), 139, '화면 배율이 100%인 PC에서 만든 파일도 인쇄 높이는 같다');
  assert.ok(Math.abs(lineHigh('맑은 고딕', 11) - 22.24) < 0.01); assert.ok(lineHigh('모르는 글꼴', 10) > 13);
});
