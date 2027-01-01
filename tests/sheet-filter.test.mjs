// 엑셀 필터: 걸고, 고르고, 되돌리고, 저장한 파일을 다시 읽는다. 숨은 줄을 빼는 셈(SUBTOTAL)과 줄 숨기기도
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import initView, { Book } from '../vendor/openduru-sheet/sheet.js';
import initEdit, { EditBook } from '../vendor/openduru-sheet-edit/edit.js';
import { serve } from '../src/sheet/edit-jobs.js';
import { SheetEditor } from '../src/sheet/editor.js';
import { Sheet } from '../src/sheet/model.js';
import { choices, gaps, readFilter, visible } from '../src/sheet/filter.js';
import { readZip } from '../src/tools/zip.js';

await initView({ module_or_path: fs.readFileSync('vendor/openduru-sheet/sheet_bg.wasm') }); await initEdit({ module_or_path: fs.readFileSync('vendor/openduru-sheet-edit/edit_bg.wasm') });
const spawn = () => { const run = serve(EditBook); return { ask: async (op, args) => structuredClone(run(op, structuredClone(args))), close() {} }; };
function open(bytes = new Uint8Array(fs.readFileSync('tests/fixtures/office/xlsx/05-filter.xlsx'))) {
  const me = {}, read = (b) => { const book = new Book(b); me.names = JSON.parse(book.sheets()).sheets.map((s) => s.name); me.sheets = me.names.map((_, i) => new Sheet(JSON.parse(book.sheet(i)))); };
  read(bytes); me.e = new SheetEditor({ file: bytes, ext: 'xlsx', names: me.names, sheetOf: (i) => me.sheets[i], reload: (b) => { read(b); me.e.names = me.names; }, spawn });
  me.left = () => [1, 2, 3, 4, 5, 6, 7].filter((r) => !me.sheets[0].hidden.has(r)); me.sums = () => [0, 1, 2, 3, 4].map((r) => me.sheets[0].cell(r, 6)?.t); me.xml = async () => new TextDecoder().decode((await readZip(await me.e.export(), (n) => n === 'xl/worksheets/sheet1.xml'))[0].data); return me;
}
const at = (r, c) => ({ r1: r, c1: c, r2: r, c2: c }), some = (values, blank = false) => ({ values: new Set(values), days: [], blank }), names = (me, c, f) => choices(me.sheets[0], [0, 0, 7, 4], f?.columns || new Map(), c).map((x) => `${x.t || '-'}${x.n}${x.on ? '' : '×'}`);

test('걸고 고르고 없애기', async () => {
  const me = open(); await me.e.setFilter(0, at(3, 1)); assert.deepEqual(me.sheets[0].raw.filter, [0, 0, 7, 4]); assert.deepEqual(me.left(), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(names(me, 0), ['Lee2', '구름1', '도담1', '바다1', '자람1', '하늘1']); assert.equal(names(me, 1).at(-1), '-1'); assert.deepEqual(names(me, 2), ['601', '702', '85.52', '902']);
  assert.deepEqual(await me.e.filterBy(0, 1, some(['서울', '부산 & "광역"'], true)).then(({ shown, of }) => [shown, of]), [4, 7]); assert.deepEqual(me.left(), [1, 2, 3, 4]);
  await me.e.filterBy(0, 2, some(['90'])); assert.deepEqual(me.left(), [1, 4]);
  const f = await me.e.filterOf(0); assert.deepEqual([...f.columns.keys()], [1, 2]); assert.deepEqual(names(me, 1, f), ['서울1', '-1']); // 다른 열이 남긴 줄의 값만
  await me.e.filterBy(0, 1); assert.deepEqual(me.left(), [1, 4]); await me.e.filterBy(0, null); assert.equal(me.left().length, 7); assert.ok(me.sheets[0].raw.filter);
  await me.e.filterBy(0, 2, some(['60'])); await me.e.setFilter(0, null); assert.equal(me.sheets[0].raw.filter ?? null, null); assert.equal(me.left().length, 7); assert.doesNotMatch(await me.xml(), /autoFilter|hidden="1"/);
});
test('되돌리기 한 번에', async () => {
  const me = open(), first = ['551', '7', '551', '551', '1102']; await me.e.setFilter(0, at(0, 0)); await me.e.filterBy(0, 1, some(['대전'])); const was = me.sums(); assert.deepEqual(me.left(), [5, 7]);
  await me.e.undo(); assert.equal(me.left().length, 7); assert.deepEqual(me.sums(), first); assert.equal((await me.e.filterOf(0)).columns.size, 0); await me.e.redo(); assert.deepEqual(me.left(), [5, 7]); assert.deepEqual(me.sums(), was); await me.e.undo(); await me.e.undo(); assert.equal(me.sheets[0].raw.filter ?? null, null); assert.equal(me.e.canUndo, false);
});
test('날짜는 연·월·일로 적고 다시 읽는다', async () => {
  const me = open(); await me.e.setFilter(0, at(0, 0)); await me.e.filterBy(0, 3, some(['2026-03-05'], true)); assert.deepEqual(me.left(), [1, 2, 4, 7]);
  const xml = await me.xml(); assert.match(xml, /<filters blank="1"><dateGroupItem year="2026" month="3" day="5" dateTimeGrouping="day"\/><dateGroupItem year="2026" month="3" day="5" hour="13" minute="30" second="0" dateTimeGrouping="second"\/><\/filters>/); assert.doesNotMatch(xml, /ht="0"/);
  const again = open(await me.e.export()), f = await again.e.filterOf(0); assert.deepEqual(f.at, [0, 0, 7, 4]); assert.deepEqual(names(again, 3, f), ['2025-12-311×', '2026-03-053', '2026-03-061×', '2026-04-011×', '-1']); await again.e.filterBy(0, 1, some(['대전'])); assert.deepEqual(again.left(), [7]);
});
test('걸러진 줄은 SUBTOTAL에서 빠지고, 손으로 숨긴 줄은 100번대에서만 빠진다', async () => {
  const me = open(); await me.e.ops(0, [{ type: 'setRowsVisibility', sheet: 0, row: 1, count: 1, hidden: true }]); assert.ok(me.sheets[0].hidden.has(1)); assert.deepEqual(me.sums(), ['551', '6', '461', '551', '1102']);
  await me.e.undo(); await me.e.setFilter(0, { r1: 0, c1: 0, r2: 7, c2: 4 }); await me.e.filterBy(0, 1, some(['서울'])); assert.deepEqual(me.sums(), ['160', '2', '160', '551', '320']);
});
test('아래에 이어 친 줄도 거른다. 한 줄만 고르면 그 아래 표에 건다', async () => {
  const me = open(); await me.e.setFilter(0, { r1: 0, c1: 0, r2: 0, c2: 4 }); assert.deepEqual(me.sheets[0].raw.filter, [0, 0, 7, 4]); await me.e.type(0, [[8, 0, '나무'], [8, 1, '광주']]); await me.e.filterBy(0, 1, some(['광주'])); assert.deepEqual(me.left(), []); assert.ok(!me.sheets[0].hidden.has(8)); assert.deepEqual(me.sheets[0].raw.filter, [0, 0, 8, 4]);
});
test('걸러진 줄을 뺀 조각', async () => {
  const me = open(); await me.e.setFilter(0, at(0, 0)); await me.e.filterBy(0, 1, some(['서울'])); await me.e.filterOf(0); const s = me.sheets[0], a = { r1: 0, c1: 0, r2: 9, c2: 1 };
  assert.deepEqual(visible(s, a).map((x) => [x.r1, x.r2]), [[0, 1], [3, 3], [8, 9]]); assert.deepEqual(gaps(s, a), [[2, 1], [4, 4]]); assert.deepEqual(visible(s, { ...a, r1: 4, r2: 5 }), []);
  await me.e.style(0, visible(s, { ...a, r2: 7 }), { bold: true }); assert.ok(s.look(3, 0, s.cell(3, 0)).bold); assert.ok(!s.look(4, 0, s.cell(4, 0)).bold);
  await me.e.copy([0, 1, 2, 1, 2], [0, 1, 2, 7, 2], { skip: gaps(s, { r1: 1, c1: 2, r2: 7, c2: 2 }) }); assert.deepEqual([1, 2, 3, 4].map((r) => s.cell(r, 2).t), ['90', '85.5', '90', '90']); assert.equal(s.cell(5, 2).t, '60');
});
test('다루지 못하는 조건과 걸 수 없는 곳', async () => {
  const me = open(); await assert.rejects(me.e.setFilter(0, at(30, 20)), /표 안의 칸/); await me.e.setFilter(0, at(0, 0)); await me.e.filterBy(0, 2, some(['60']));
  const zip = await me.e.export(); assert.equal((await readFilter(zip, '빈 시트')).at, null); assert.equal((await readFilter(zip, '자료')).odd, false); await assert.rejects(me.e.filterBy(1, 0), /필터가 없습니다/);
});
