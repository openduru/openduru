// 엑셀 정렬과 찾아 바꾸기: 차례, 식, 모양, 하지 않는 곳, 되돌리기, 저장
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import initView, { Book } from '../vendor/openduru-sheet/sheet.js';
import initEdit, { EditBook } from '../vendor/openduru-sheet-edit/edit.js';
import { serve } from '../src/sheet/edit-jobs.js';
import { SheetEditor } from '../src/sheet/editor.js';
import { Sheet } from '../src/sheet/model.js';
import { compare, shiftRow, swap } from '../src/sheet/sort.js';

await initView({ module_or_path: fs.readFileSync('vendor/openduru-sheet/sheet_bg.wasm') }); await initEdit({ module_or_path: fs.readFileSync('vendor/openduru-sheet-edit/edit_bg.wasm') });
const spawn = () => { const run = serve(EditBook); return { ask: async (op, args) => structuredClone(run(op, structuredClone(args))), close() {} }; };
function open(name) {
  const bytes = new Uint8Array(fs.readFileSync(`tests/fixtures/office/xlsx/${name}`)), me = {}, read = (b) => { const book = new Book(b); me.names = JSON.parse(book.sheets()).sheets.map((s) => s.name); me.sheets = me.names.map((_, i) => new Sheet(JSON.parse(book.sheet(i)))); };
  read(bytes); me.e = new SheetEditor({ file: bytes, ext: 'xlsx', names: me.names, sheetOf: (i) => me.sheets[i], reload: (b) => { read(b); me.e.names = me.names; }, spawn }); me.read = read;
  me.rows = (r1, r2, c1, c2) => Array.from({ length: r2 - r1 + 1 }, (_, i) => Array.from({ length: c2 - c1 + 1 }, (_, k) => me.sheets[0].cell(r1 + i, c1 + k)?.t ?? '')); return me;
}
const box = (r1, c1, r2, c2) => ({ r1, c1, r2, c2 });

test('차례: 수, 글(영문·한글), 참거짓, 빈칸은 늘 끝', () => {
  const n = (v) => ({ kind: 'n', v, t: String(v) }), t = (s) => ({ kind: 't', t: s }), all = [t(''), t('나'), n(10), t('apple'), { kind: 'b', t: 'TRUE' }, t('가'), n(9), t('Banana')];
  assert.deepEqual([...all].sort((a, b) => compare(a, b)).map((x) => x.t), ['9', '10', 'apple', 'Banana', '가', '나', 'TRUE', '']); assert.equal([...all].sort((a, b) => compare(a, b, true)).at(-1).t, '');
});
test('식의 줄 번호', () => {
  const a = { r1: 1, r2: 9 }, go = (f) => shiftRow(f, 2, 5, a);
  assert.equal(go('B3*C3+$D3'), 'B6*C6+$D6'); assert.equal(go('IF(B3="B3",LOG10(B3),$F$20)'), 'IF(B6="B3",LOG10(B6),$F$20)'); assert.equal(go("VLOOKUP(A3,'목 록'!$A$1:$B$9,2,0)"), "VLOOKUP(A6,'목 록'!$A$1:$B$9,2,0)"); assert.equal(go('SUM(B3:E3)'), 'SUM(B6:E6)'); assert.equal(go('RANK(B3,$B$2:$B$10)'), 'RANK(B6,$B$2:$B$10)'); assert.equal(go('COUNTIF(A:A,A3)'), 'COUNTIF(A:A,A6)');
  for (const f of ['B2+1', 'SUM(B2:B9)', 'B3/$B$5', 'SUM($B$2:B3)', 'SUM($B$2:$B$5)', '시트2!A3', 'SUM(3:3)', '표1[값]']) assert.equal(go(f), null, f);
});
test('바꿀 글', () => { assert.equal(swap('가나가', '가', '다'), '다나다'); assert.equal(swap('Abc abc', 'ABC', 'x'), 'x x'); assert.equal(swap('Abc', 'abc', 'x', { exact: true }), null); assert.equal(swap('가나', '가', 'x', { whole: true }), null); assert.equal(swap('a.b', '.', ''), 'ab'); assert.equal(swap('가', '', 'x'), null); });
test('정렬: 줄이 통째로 옮겨 가고, 모양과 식이 따라오고, 한 번에 되돌아온다', async () => {
  const b = open('01-edit-basic.xlsx'), e = b.e; await e.type(0, [[0, 6, '점수'], [0, 7, '곱']]); await e.type(0, [[1, 6, '30'], [2, 6, '10'], [3, 6, '20'], [1, 7, '=G2*2'], [2, 7, '=G3*2'], [3, 7, '=G4*2']]); await e.style(0, box(2, 6, 2, 6), { fillColor: '#ffff00', bold: true }); await e.form(0, box(2, 6, 2, 6), '0.00');
  const a = await e.sortArea(0, box(2, 6, 2, 6)); assert.deepEqual([a.r1, a.c1, a.r2, a.c2, a.head], [1, 6, 3, 7, true]); const old = b.rows(1, 3, 6, 7); await e.sort(0, a, [{ c: 6 }]);
  assert.deepEqual(b.rows(1, 3, 6, 7), [['10.00', '20'], ['20', '40'], ['30', '60']]); assert.equal(b.sheets[0].cell(1, 7).f, 'G2*2'); assert.equal(b.sheets[0].look(1, 6, b.sheets[0].cell(1, 6)).fill, '#ffff00'); assert.ok(!b.sheets[0].look(2, 6, b.sheets[0].cell(2, 6)).fill);
  b.read(await e.export()); assert.deepEqual(b.rows(1, 3, 6, 7)[0], ['10.00', '20'], '저장한 파일도'); assert.equal(b.sheets[0].look(1, 6, b.sheets[0].cell(1, 6)).fill, '#ffff00');
  await e.undo(); assert.deepEqual(b.rows(1, 3, 6, 7), old); assert.ok(!b.sheets[0].look(1, 6, b.sheets[0].cell(1, 6)).fill); await e.redo(); assert.equal(b.rows(1, 1, 6, 6)[0][0], '10.00');
  await e.type(0, [[1, 6, '99']]); assert.equal(b.rows(1, 1, 7, 7)[0][0], '198', '옮긴 식이 새 줄을 쓴다'); await e.sort(0, a, [{ c: 6, down: true }]); assert.deepEqual(b.rows(1, 3, 6, 6).flat(), ['99.00', '30', '20']);
});
test('처음부터 있던 표도 정렬한다', async () => {
  const b = open('01-edit-basic.xlsx'), a = await b.e.sortArea(0, box(1, 0, 1, 0)), rows = b.rows(a.r1, a.r2, a.c1, a.c2), look = (r) => JSON.stringify(b.sheets[0].look(r, a.c1 + 1, b.sheets[0].cell(r, a.c1 + 1))), was = rows.map((_, i) => look(a.r1 + i)); assert.ok(a.head && rows.length > 2);
  await b.e.sort(0, a, [{ c: a.c1, down: true }]); const now = b.rows(a.r1, a.r2, a.c1, a.c2); assert.deepEqual([...now].sort(), [...rows].sort()); assert.ok(now[0][0] >= now[1][0]); assert.deepEqual(rows.map((_, i) => look(a.r1 + i)).sort(), was.sort());
});
test('어긋날 곳은 정렬하지 않고 까닭을 알린다', async () => {
  const b = open('01-edit-basic.xlsx'), e = b.e; await e.type(0, [[0, 6, '3'], [1, 6, '1'], [2, 6, '=SUM(G1:G2)']]); const n = e.edits; await assert.rejects(e.sort(0, box(0, 6, 2, 6), [{ c: 6 }]), /G3 칸의 식이 다른 줄/); assert.equal(e.edits, n); assert.deepEqual(b.rows(0, 2, 6, 6).flat(), ['3', '1', '4']);
  await e.ops(0, [{ type: 'mergeCells', sheet: 0, range: box(0, 8, 1, 8) }]); await assert.rejects(e.sort(0, box(0, 8, 3, 8), [{ c: 8 }]), /합친 칸/); await assert.rejects(e.sort(0, box(0, 6, 0, 6), [{ c: 6 }]), /두 줄 이상/);
});
test('모양이 없는 칸과 셈하지 않은 식이 든 파일', async () => {
  const b = open('01-edit-basic.xlsx'), e = b.e;
  await e.type(0, [[20, 9, '3'], [21, 9, '1'], [22, 9, '2'], [20, 10, '=J21*2'], [21, 10, '=J22*2'], [22, 10, '=RANK(J23,$J$21:$J$23)']]); await e.sort(0, box(20, 9, 22, 10), [{ c: 9 }]); assert.deepEqual(b.rows(20, 22, 9, 10), [['1', '2'], ['2', '2'], ['3', '6']]);
});
test('찾아 바꾸기: 글, 수, 날짜. 식은 건너뛰고 007은 글로 남는다', async () => {
  const b = open('01-edit-basic.xlsx'), e = b.e; await e.type(0, [[0, 6, '사과 1'], [1, 6, "'007"], [2, 6, '1007'], [3, 6, '=G1&"사과"'], [4, 6, '2026-03-05']]); const a = box(0, 6, 4, 6);
  assert.deepEqual(await e.replace(0, a, '사과', '배'), { done: 1, formulas: 1 }); assert.deepEqual(b.rows(0, 4, 6, 6).flat(), ['배 1', '007', '1007', '배 1사과', '2026-03-05']);
  assert.equal((await e.replace(0, a, '07', '08')).done, 2); assert.deepEqual([b.sheets[0].cell(1, 6).kind, b.sheets[0].cell(1, 6).t, b.sheets[0].cell(2, 6).v], ['t', '008', 1008]); assert.equal((await e.replace(0, a, '-03-', '-04-')).done, 1); assert.equal(b.rows(4, 4, 6, 6)[0][0], '2026-04-05');
  await e.undo(); await e.undo(); await e.undo(); assert.deepEqual(b.rows(0, 2, 6, 6).flat(), ['사과 1', '007', '1007']);
});
