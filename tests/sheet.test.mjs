// 엑셀 보기: 읽은 값과 모양, 조건부 서식, 찾기·합계·복사, 차트 값, 웹 표, 줄과 칸의 자리
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { Book } from '../vendor/openduru-sheet/sheet.js';
import { Axis, cellName, chartData, general, parseRef, Sheet, ticks } from '../src/sheet/model.js';
import { decodeHtml, isHtmlTable, sheetOfRows } from '../src/sheet/html-table.js';
import { isSheet } from '../src/sheet/names.js';

await init({ module_or_path: fs.readFileSync('vendor/openduru-sheet/sheet_bg.wasm') });
const file = (n) => fs.readFileSync(`tests/fixtures/sheet/${n}`), book = new Book(file('성적표.xlsx')), one = new Sheet(JSON.parse(book.sheet(0))), two = new Sheet(JSON.parse(book.sheet(1)));

test('칸 이름', () => {
  assert.deepEqual([cellName(0, 0), cellName(9, 25), cellName(0, 26), cellName(0, 16383)], ['A1', 'Z10', 'AA1', 'XFD1']);
  assert.deepEqual(parseRef("'그림과 ''차트'!$B$2:$A$7"), { sheet: "그림과 '차트", r1: 1, c1: 0, r2: 6, c2: 1 });
  assert.deepEqual(parseRef('C5'), { sheet: null, r1: 4, c1: 2, r2: 4, c2: 2 }); assert.equal(parseRef('SUM(A1)'), null);
  assert.ok(['가.xlsx', '가.XLS', '가.ods'].every(isSheet) && !isSheet('가.csv') && !isSheet('xlsx'));
});
test('값과 모양', () => {
  assert.equal(one.cell(4, 1).t, '김하늘'); assert.equal(one.look(3, 0).fill, '#4472c4'); assert.deepEqual(one.merge(0, 5), [0, 0, 0, 7]);
  assert.equal(one.cell(15, 2).k, '#ff0000', '[Red] 형식의 음수'); assert.equal(one.notes.get('4,1').text, '칭찬 도장 10개'); assert.ok(one.lastRow >= 15 && one.lastCol >= 7);
});
test('일반 형식의 수', () => {
  assert.deepEqual([general(21428.42857142857), general(0.1 + 0.2), general(-5), general(1 / 3), general(123456789012), general(1e-10), general(100), general(0)], ['21428.42857', '0.3', '-5', '0.333333333', '1.23457E+11', '1E-10', '100', '0']);
  assert.deepEqual([general(21428.42857, 7), general(21428.42857, 5), general(21428.7, 5)], ['21428.4', '21428', '21429']);
});
test('조건부 서식', () => {
  assert.deepEqual(one.cond(4, 3), { ink: '#9c0006', fill: '#ffc7ce' }); assert.equal(one.cond(5, 3), null, '73점은 70보다 작지 않다'); assert.equal(one.cond(0, 0), null);
  const low = one.cond(4, 6), high = one.cond(7, 6); assert.equal(low.fill, '#f8696b'); assert.equal(high.fill, '#63be7b');
  const bar = one.cond(7, 5).bar; assert.equal(bar.from, 0); assert.equal(bar.to, 1); assert.equal(one.skipped, 0);
  const make = (conds, cells) => new Sheet({ ...sheetOfRows([[]], '가'), looks: [{}], cells, conds }), n = (r, v) => [r, 0, String(v), 0, 'n', { v }], at = [0, 0, 9, 0];
  const top = make([{ at, rule: { k: 'top', n: 2, fill: '#00ff00' } }, { at, rule: { k: 'formula', a: 'A1>1', fill: '#ff0000' } }], [1, 5, 3, 9].map((v, r) => n(r, v)));
  assert.deepEqual([0, 1, 2, 3].map((r) => !!top.cond(r, 0)), [false, true, false, true]); assert.equal(top.skipped, 1);
  const twice = make([{ at, rule: { k: 'twice', unique: false, fill: '#00ff00' } }], [[0, 0, '가', 0, 't'], [1, 0, '나', 0, 't'], [2, 0, '가', 0, 't']]); assert.deepEqual([0, 1, 2].map((r) => !!twice.cond(r, 0)), [true, false, true]);
  const first = make([{ at, order: 2, rule: { k: 'is', op: '>', a: '1', fill: '#0000ff' } }, { at, order: 1, stop: true, rule: { k: 'is', op: 'between', a: '4', b: '6', fill: '#ff0000' } }], [n(0, 5), n(1, 9)]); assert.equal(first.cond(0, 0).fill, '#ff0000'); assert.equal(first.cond(1, 0).fill, '#0000ff');
});
test('찾기, 합계, 복사', () => {
  assert.deepEqual([...one.find('이바다')], [5, 1]); const a = one.find('8', [4, 3]), b = one.find('8', a, true); assert.ok(a.of > 3 && b); assert.equal(one.find('없는 글'), null); assert.equal(one.find(' '), null);
  assert.deepEqual(one.sum({ r1: 4, c1: 1, r2: 6, c2: 2 }), { count: 6, nums: 3, sum: 70 + 77 + 84 });
  assert.equal(one.text({ r1: 4, c1: 0, r2: 5, c2: 2 }), '1\t김하늘\t70\n2\t이바다\t77'); assert.equal(one.text({ r1: 8, c1: 7, r2: 8, c2: 7 }), '"줄을\n바꾼 글"');
  assert.equal(one.text({ r1: 4, c1: 0, r2: 5, c2: 2 }, { rows: new Set([5]), cols: new Set([1]) }), '1\t70');
});
test('차트: 두 단 이름, 숨긴 줄, 고친 뒤의 값', () => {
  const m = new Sheet(JSON.parse(new Book(fs.readFileSync('tests/fixtures/office/xlsx/03-keep.xlsx')).sheet(0))), c = m.raw.charts[0], d = m.raw.draws.find((x) => x.kind === 'chart'), get = (sheet = m) => chartData(c, d, () => sheet)[0];
  assert.deepEqual(get().cats, ['가상 항목 1 진행중', '가상 항목 2 완료', '가상 항목 3 보류', '가상 항목 5 완료']); assert.deepEqual(get().vals, [85, 62, 94, 88]); assert.deepEqual(get(null).vals, [85, 62, 94, 88]);
  m.change(2, 2, { t: '70', kind: 'n', v: 70 }); assert.deepEqual(get().vals, [85, 70, 94, 88]);
});
test('차트는 시트의 값을 읽는다', () => {
  const [bar, , pie] = two.raw.charts, d = chartData(bar, two.raw.draws[0], (n) => (n === '그림과 차트' ? two : null));
  assert.deepEqual(d.map((s) => s.name), ['책 읽은 수', '걸은 수']); assert.deepEqual(d[0].cats.slice(0, 2), ['3월', '4월']); assert.deepEqual(d[0].vals.slice(0, 2), [41, 25]); assert.equal(pie.kind, 'pie');
  assert.deepEqual(chartData({ series: [{ name: null, cats: null, vals: '없는시트!A1:A3' }] }, null, () => null)[0].vals, []);
  const [lo, hi, step] = ticks(0, 41); assert.deepEqual([lo, hi, step], [0, 50, 10]); assert.ok(ticks(5, 5)[1] > ticks(5, 5)[0]);
});
test('숨긴 줄은 자리를 차지하지 않는다', () => {
  const a = new Axis(5, (i) => (i === 2 ? 0 : 10)); assert.equal(a.total, 40); assert.equal(a.hit(0), 0); assert.equal(a.hit(19), 1); assert.equal(a.hit(20), 3); assert.equal(a.hit(999), 4);
});
test('이름만 .xls인 웹 표', () => {
  const b = file('웹표.xls'); assert.ok(isHtmlTable(b)); assert.ok(!isHtmlTable(file('옛엑셀.xls')) && !isHtmlTable(file('성적표.xlsx'))); assert.match(decodeHtml(b), /학생 명단/);
  const s = new Sheet(sheetOfRows([[[{ text: '명단', cols: 2, head: true }, { text: '전화' }], [{ text: '6-1', rows: 2 }, { text: '김하늘' }, { text: '0101', asText: true }], [{ text: '이바다' }, { text: '1,200' }]]], '가'));
  assert.deepEqual(s.merges, [[0, 0, 0, 1], [1, 0, 2, 0]]); assert.equal(s.cell(2, 1).t, '이바다'); assert.equal(s.cell(1, 2).kind, 't'); assert.equal(s.cell(2, 2).v, 1200);
});
