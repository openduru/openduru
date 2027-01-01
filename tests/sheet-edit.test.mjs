// 엑셀 고치기: 친 글 알아보기, 셈, 모양, 되돌리기, 줄·칸·시트, 붙여넣기, 저장해도 다른 내용이 남는지, 엔진이 멈췄을 때
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { inflateRawSync } from 'node:zlib';
import initView, { Book } from '../vendor/openduru-sheet/sheet.js';
import initEdit, { EditBook } from '../vendor/openduru-sheet-edit/edit.js';
import { serve } from '../src/sheet/edit-jobs.js';
import { MOST, PART, SheetEditor } from '../src/sheet/editor.js';
import { Axis, Sheet, cutShort } from '../src/sheet/model.js';
import { readZip, writeZip } from '../src/tools/zip.js';
import { koreanEntry, pasteArea, pasteCells, series, splitCells, wantsRef } from '../src/sheet/typed.js';

await initView({ module_or_path: fs.readFileSync('vendor/openduru-sheet/sheet_bg.wasm') }); await initEdit({ module_or_path: fs.readFileSync('vendor/openduru-sheet-edit/edit_bg.wasm') });
const DIR = 'tests/fixtures/office/xlsx/', file = (n) => new Uint8Array(fs.readFileSync(n.includes('/') ? n : DIR + n));
const spawn = () => { const run = serve(EditBook); return { ask: async (op, args) => structuredClone(run(op, structuredClone(args))), close() {} }; };
/** 앱의 엑셀 탭처럼 보기 엔진과 고치기 엔진을 함께 띄운다 */
function open(bytes, more = {}) {
  const me = { reloads: 0 }, read = (b) => { const book = new Book(b), names = JSON.parse(book.sheets()).sheets.map((s) => s.name); Object.assign(me, { names, sheets: names.map((_, i) => new Sheet(JSON.parse(book.sheet(i)))) }); };
  read(bytes); me.editor = new SheetEditor({ file: bytes, ext: 'xlsx', names: me.names, sheetOf: (i) => me.sheets[i], reload: (b) => { me.reloads++; read(b); me.editor.names = me.names; }, spawn, ...more });
  me.t = (at, name) => me.sheets[at].cell(...rc(name))?.t ?? ''; me.look = (at, name) => { const [r, c] = rc(name); return me.sheets[at].look(r, c, me.sheets[at].cell(r, c)); };
  return me;
}
const rc = (n) => { const m = /^([A-Z]+)(\d+)$/.exec(n); return [m[2] - 1, [...m[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1]; }, put = (...list) => list.map(([n, t]) => [...rc(n), t]);
const area = (n) => { const [a, b] = n.split(':'), [r1, c1] = rc(a), [r2, c2] = rc(b || a); return { r1, c1, r2, c2 }; };
/** ZIP 속 부품 → Map(이름 → 내용) */
function parts(b) { const d = Buffer.from(b), out = new Map(), end = d.lastIndexOf('PK\x05\x06', undefined, 'latin1'); let n = d.readUInt16LE(end + 10), p = d.readUInt32LE(end + 16); while (n--) { const l = d.readUInt16LE(p + 28), name = d.toString('utf8', p + 46, p + 46 + l), at = d.readUInt32LE(p + 42), size = d.readUInt32LE(p + 20), from = at + 30 + d.readUInt16LE(at + 26) + d.readUInt16LE(at + 28), raw = d.subarray(from, from + size); out.set(name, d.readUInt16LE(p + 10) ? inflateRawSync(raw) : raw); p += 46 + l + d.readUInt16LE(p + 30) + d.readUInt16LE(p + 32); } return out; }

test('친 글 알아보기', () => {
  assert.deepEqual(koreanEntry('3월 5일', 2026), { as: '2026-03-05', form: 'm"월" d"일"' }); assert.deepEqual(koreanEntry('2026년 12월 28일').as, '2026-12-28'); assert.equal(koreanEntry('2월 30일', 2026), null);
  assert.deepEqual(koreanEntry('오후 3:30'), { as: '15:30', form: 'h:mm AM/PM' }); assert.deepEqual(koreanEntry('오후 3시 30분'), { as: '15:30', form: 'h"시" mm"분"' }); assert.equal(koreanEntry('오전 12:10').as, '0:10'); assert.deepEqual(koreanEntry('2026/3/5'), { as: '2026-03-05', form: 'yyyy-mm-dd' }); assert.deepEqual(koreanEntry('3/15', 2026), { as: '2026-03-15', form: 'mm"월" dd"일"' });
  assert.deepEqual(koreanEntry('₩12,000'), { as: '12000', form: '"₩"#,##0' }); for (const t of ['3월', '25:30', '13/40', '1,000원', '월요일', '3시쯤', '=A1', '']) assert.equal(koreanEntry(t), null, t);
  assert.deepEqual(splitCells('가\t나\r\n"줄\n둘"\t"큰 ""따옴표"""\r\n'), [['가', '나'], ['줄\n둘', '큰 "따옴표"']]); assert.deepEqual(splitCells('5"'), [['5"']]); assert.deepEqual(splitCells('a\t\n\tb'), [['a', ''], ['', 'b']]);
  assert.deepEqual(series([1, 3], 5), [1, 3, 5, 7, 9]); assert.deepEqual(series([0.1, 0.2], 4), [0.1, 0.2, 0.3, 0.4]); assert.equal(series([1, 2, 4], 5), null); assert.equal(series([5], 3), null);
  assert.ok(wantsRef('=SUM(', 5) && wantsRef('=A1+', 4) && wantsRef('=', 1) && !wantsRef('=A1', 3) && !wantsRef('A1+', 3));
});
test('치자마자 저장하거나 닫아도 고친 것으로 안다', async () => {
  // 첫 고치기는 엔진이 뜨는 동안 기다린다. 그사이에 저장하면 '원본 남기고 저장'을 묻지 않고 덮어썼다
  const e = open(file('01-edit-basic.xlsx')).editor, job = e.type(0, put(['G1', '10'])); assert.deepEqual([e.dirty, e.busy], [false, true]);
  await e.idle(); assert.deepEqual([e.dirty, e.busy], [true, false]); await job;
  const main = fs.readFileSync('src/main.js', 'utf8'), at = (t) => main.indexOf(t, main.indexOf('async function saveTab(')); assert.ok(at('a.idle?.()') > 0 && at('a.idle?.()') < at('원본 남기고 저장'));
});
test('칸에 치면 그 칸과 그 칸을 쓰는 식이 함께 바뀐다', async () => {
  const b = open(file('01-edit-basic.xlsx')), e = b.editor; assert.equal(e.dirty, false);
  await e.type(0, put(['G1', '10'], ['G2', '=G1*2'], ['G3', '=합계']));
  assert.deepEqual([b.t(0, 'G1'), b.t(0, 'G2'), b.t(0, 'G3')], ['10', '20', '#NAME?']); assert.ok(e.dirty && e.canUndo);
  const seen = await e.type(0, put(['G1', '1,234.5'])); assert.deepEqual(seen.map((x) => x.join()).sort(), ['0,0,6', '0,1,6']); assert.equal(b.t(0, 'G2'), '2469'); assert.equal(b.sheets[0].cell(1, 6).f, 'G1*2');
  await e.type(0, put(['H1', '3월 5일'], ['H2', '50%'], ['H3', '2026-03-15'], ['H4', "'007"], ['H5', '첫 줄\n둘째 줄'], ['H6', '₩1,500'])); assert.deepEqual(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'].map((n) => b.t(0, n)), ['3월 5일', '50%', '2026-03-15', '007', '첫 줄\n둘째 줄', '₩1,500']); assert.equal(b.look(0, 'H5').wrap, true);
  assert.equal(await e.input(0, 1, 6), '=G1*2'); assert.equal(await e.input(0, 2, 7), '2026-03-15'); assert.equal(await e.input(0, 1, 7), '50%'); assert.equal(await e.input(0, 3, 7), "'007");
  await e.type(0, put(['H2', '7.5'])); assert.equal(b.sheets[0].cell(1, 7).v, 0.075); assert.equal(await e.input(0, 1, 7), '7.5%');
  await e.type(0, put(['G1', ''])); assert.equal(b.t(0, 'G2'), '0'); assert.equal(b.sheets[0].cell(0, 6)?.t ?? '', '');
});
test('되돌리기와 다시 하기', async () => {
  const b = open(file('01-edit-basic.xlsx')), e = b.editor, before = ['A1', 'B2', 'C2'].map((n) => b.t(0, n)), look = structuredClone(b.look(0, 'B2'));
  await e.type(0, put(['A1', '바뀜'], ['B2', '3월 5일'])); await e.style(0, area('B2:C3'), { bold: true, fillColor: '#ffff00' }); assert.deepEqual([b.look(0, 'B2').bold, b.look(0, 'C3').fill], [true, '#ffff00']);
  await e.form(0, area('B3'), '0.00'); assert.match(b.t(0, 'B3'), /^\d+\.\d\d$/);
  await e.undo(); await e.undo(); assert.deepEqual(b.look(0, 'B2').bold ?? null, look.bold ?? null); const r = await e.undo(); assert.equal(r.at, 0); assert.deepEqual(['A1', 'B2', 'C2'].map((n) => b.t(0, n)), before); assert.deepEqual(b.look(0, 'B2'), look); assert.equal(await e.undo(), null);
  await e.redo(); assert.equal(b.t(0, 'A1'), '바뀜'); await e.redo(); assert.equal(b.look(0, 'B2').fill, '#ffff00'); await e.type(0, put(['A1', '또'])); assert.equal(e.canRedo, false); assert.equal(await e.redo(), null);
});
test('줄·칸 넣고 지우기, 합치기, 너비, 시트', async () => {
  const b = open(file('02-formula.xlsx')), e = b.editor, s0 = b.sheets[0], f = [...s0.rows].flatMap(([r, row]) => [...row].filter(([, x]) => x.f).map(([c]) => [r, c])), old = f.map(([r, c]) => s0.cell(r, c).t);
  await e.ops(0, [{ type: 'insertRows', sheet: 0, at: 1, count: 2 }]); assert.equal(b.reloads, 1); assert.deepEqual(f.map(([r, c]) => b.sheets[0].cell(r >= 1 ? r + 2 : r, c).t), old, '줄을 넣어도 식의 값은 그대로다'); await e.undo(); assert.deepEqual(f.map(([r, c]) => b.sheets[0].cell(r, c).t), old);
  await e.type(0, put(['H1', '가'], ['I1', '나'])); await e.ops(0, [{ type: 'mergeCells', sheet: 0, range: area('H1:I2') }], { clear: [[0, 0, 8, 0, 8]] }); assert.deepEqual(b.sheets[0].merge(0, 7), [0, 7, 1, 8]); assert.deepEqual([b.t(0, 'H1'), b.t(0, 'I1')], ['가', '']); await e.undo(); assert.equal(b.t(0, 'I1'), '나'); assert.equal(b.sheets[0].merge(0, 7), null);
  const c = open(file('01-edit-basic.xlsx')); await c.editor.ops(0, [{ type: 'insertRows', sheet: 0, at: 1, count: 1 }], { like: { sheet: 0, rows: [0, 1, 1] } }); assert.deepEqual([c.look(0, 'A2').fill, c.t(0, 'A2')], [c.look(0, 'A1').fill, ''], '넣은 줄은 윗줄의 모양을 따른다'); await c.editor.undo(); assert.equal(c.t(0, 'A2'), '가상 노트 A'); assert.equal(c.editor.canUndo, false);
  await e.ops(0, [{ type: 'setColWidth', sheet: 0, col: 1, width: 30 }]); assert.equal(b.sheets[0].raw.widths[1], 30);
  await e.ops(0, [{ type: 'addSheet', index: 1, name: '새 시트' }]); assert.equal(b.names[1], '새 시트'); await e.type(1, put(['A1', '=1+1'])); assert.equal(b.t(1, 'A1'), '2'); await e.ops(1, [{ type: 'renameSheet', sheet: 1, name: '이름' }]); assert.equal(b.names[1], '이름'); assert.equal(b.t(1, 'A1'), '2');
  await assert.rejects(e.ops(1, [{ type: 'renameSheet', sheet: 1, name: b.names[0] }]), /이름/); await e.ops(1, [{ type: 'removeSheet', index: 1 }]); assert.equal(b.names.includes('이름'), false); await e.undo(); assert.equal(b.names[1], '이름'); assert.equal(b.t(1, 'A1'), '2');
});
test('붙여넣기와 채우기', async () => {
  const b = open(file('01-edit-basic.xlsx')), e = b.editor; await e.type(0, put(['G1', '1'], ['G2', '2'], ['H1', '=G1*10'])); await e.style(0, area('H1'), { italic: true });
  await e.copy([0, 0, 7, 0, 7], [0, 1, 7, 3, 7]); assert.deepEqual([b.sheets[0].cell(1, 7).f, b.t(0, 'H2'), b.t(0, 'H4'), b.look(0, 'H2').italic], ['G2*10', '20', '0', true]); await e.undo(); assert.equal(b.t(0, 'H2'), ''); assert.equal(b.look(0, 'H2').italic, undefined); await e.redo();
  await e.copy([0, 0, 6, 1, 6], [0, 0, 6, 4, 6], { put: [[2, 6, 3], [3, 6, 4], [4, 6, 5]] }); assert.deepEqual(['G3', 'G5', 'H3'].map((n) => b.t(0, n)), ['3', '5', '30']);
  await e.copy([0, 0, 7, 0, 7], [0, 0, 9, 0, 9], { what: 'values' }); assert.equal(b.t(0, 'J1'), '10'); assert.equal(b.sheets[0].cell(0, 9).f, undefined); assert.equal(b.look(0, 'J1').italic, undefined);
  await e.type(0, put(['K1', '=G1'])); await e.move([0, 0, 6, 0, 6], 5, 6); assert.deepEqual([b.t(0, 'G1'), b.t(0, 'G6'), b.sheets[0].cell(0, 10).f], ['', '1', 'G6'], '오려 붙인 칸을 쓰던 식이 따라온다');
});
test('저장해도 고치지 않은 것은 그대로 남는다', async () => {
  const from = file('03-keep.xlsx'), b = open(from), e = b.editor, want = JSON.parse(fs.readFileSync(`${DIR}03-keep.saved-by-excel.json`, 'utf8').replace(/^\ufeff/, '')).sheets[0].cells, was = JSON.parse(fs.readFileSync(`${DIR}03-keep.json`, 'utf8').replace(/^\ufeff/, '')).sheets[0].cells;
  assert.deepEqual(Buffer.from(await e.export()), Buffer.from(from), '고치지 않았으면 원본 그대로'); const did = want.filter((c) => !c.hasFormula && String(c.value) !== String(was.find((w) => w.address === c.address)?.value)); assert.ok(did.length, '엑셀에서 고친 칸');
  await e.type(0, did.map((c) => [c.row - 1, c.col - 1, String(c.value)])); for (const c of want.filter((x) => x.hasFormula)) assert.equal(b.t(0, c.address), c.text, c.address);
  const a = parts(from), out = await e.export(), z = parts(out); for (const [k, v] of a) { assert.ok(z.has(k) || k === 'xl/calcChain.xml', `${k}이 남아 있다`); if (/chart|drawing|comments|theme|styles|vbaProject/.test(k)) assert.ok(z.get(k).equals(v), `${k}은 바뀌지 않는다`); }
  const again = open(out); for (const c of want) assert.equal(again.t(0, c.address), b.t(0, c.address), c.address); assert.equal(again.sheets[0].notes.size, b.sheets[0].notes.size); assert.equal(again.sheets[0].raw.conds.length, b.sheets[0].raw.conds.length); const f = open(file('02-formula.xlsx')); await f.editor.type(0, put(['A1', '1'])); assert.match(parts(await f.editor.export()).get('xl/workbook.xml').toString(), /fullCalcOnLoad="1"/, '엑셀이 열 때 다시 셈한다');
});
test('매크로가 든 XLSM을 고쳐 저장해도 매크로와 단추·차트가 그대로다', async () => {
  // 진짜 매크로 파일들로 견준 것과 같은 자리를 본다. 파일을 저장소에 두지 않으려고 여기서 만든다
  const T = (b) => Buffer.from(b).toString('utf8'), all = (await readZip(file('03-keep.xlsx'))).filter((f) => !f.name.endsWith('/')), edit = (name, f) => { const x = all.find((y) => y.name === name), was = T(x.data), now = f(was); assert.notEqual(now, was, name); x.data = new TextEncoder().encode(now); };
  edit('[Content_Types].xml', (t) => t.replace('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'application/vnd.ms-excel.sheet.macroEnabled.main+xml').replace('</Types>', '<Override PartName="/xl/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/><Override PartName="/xl/vbaProjectSignature.bin" ContentType="application/vnd.ms-office.vbaProjectSignature"/></Types>'));
  edit('xl/_rels/workbook.xml.rels', (t) => t.replace('</Relationships>', '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>'));
  edit('xl/workbook.xml', (t) => t.replace(/<workbookPr\b/, '<workbookPr codeName="현재_통합_문서"')); const code = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) >> 3 & 255), rels = new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProjectSignature" Target="vbaProjectSignature.bin"/></Relationships>');
  const from = await writeZip([...all, { name: 'xl/vbaProject.bin', data: code }, { name: 'xl/vbaProjectSignature.bin', data: code.slice(0, 900) }, { name: 'xl/_rels/vbaProject.bin.rels', data: rels }].map(({ name, data }) => ({ name, data })));
  const b = open(from, { ext: 'xlsm' }); await b.editor.type(0, put(['K30', '시험'])); await b.editor.style(0, area('K30'), { bold: true });
  const a = parts(from), z = parts(await b.editor.export()); for (const [k, v] of a) { if (k === 'xl/calcChain.xml') continue; assert.ok(z.has(k), `${k}이 남아 있다`); if (/vbaProject|chart|drawing|comments|media|theme/.test(k)) assert.ok(z.get(k).equals(v), `${k}은 바뀌지 않는다`); }
  assert.match(T(z.get('[Content_Types].xml')), /sheet\.macroEnabled\.main/); assert.match(T(z.get('[Content_Types].xml')), /ms-office\.vbaProjectSignature/); assert.match(T(z.get('xl/_rels/workbook.xml.rels')), /relationships\/vbaProject"/); assert.match(T(z.get('xl/workbook.xml')), /codeName="현재_통합_문서"/);
});
/** 시트 둘: '긴 표'의 A열에 같은 글 rows개, '뒤'의 A1에 777. 글이 길면 칸이 적어도 보기 엔진의 한도를 넘는다 */
async function long(rows, text) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', P = 'http://schemas.openxmlformats.org/package/2006/', O = 'application/vnd.openxmlformats-officedocument.spreadsheetml.', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const type = (p, t) => `<Override PartName="/xl/${p}.xml" ContentType="${O}${t}+xml"/>`, sheet = (r) => `${X}<worksheet ${M}><sheetData>${r}</sheetData></worksheet>`, rel = (i, t, to) => `<Relationship Id="rId${i}" Type="${R}${t}" Target="${to}"/>`, rels = (l) => `${X}<Relationships xmlns="${P}relationships">${l.join('')}</Relationships>`;
  return writeZip(Object.entries({
    '[Content_Types].xml': `${X}<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('workbook', 'sheet.main')}${type('worksheets/sheet1', 'worksheet')}${type('worksheets/sheet2', 'worksheet')}${type('sharedStrings', 'sharedStrings')}</Types>`,
    '_rels/.rels': rels([rel(1, 'officeDocument', 'xl/workbook.xml')]), 'xl/_rels/workbook.xml.rels': rels([rel(1, 'worksheet', 'worksheets/sheet1.xml'), rel(2, 'worksheet', 'worksheets/sheet2.xml'), rel(3, 'sharedStrings', 'sharedStrings.xml')]),
    'xl/workbook.xml': `${X}<workbook ${M}><sheets><sheet name="긴 표" sheetId="1" r:id="rId1"/><sheet name="뒤" sheetId="2" r:id="rId2"/></sheets></workbook>`, 'xl/sharedStrings.xml': `${X}<sst ${M}><si><t>${text}</t></si></sst>`,
    'xl/worksheets/sheet1.xml': sheet(Array.from({ length: rows }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="s"><v>0</v></c></row>`).join('')), 'xl/worksheets/sheet2.xml': sheet('<row r="1"><c r="A1"><v>777</v></c></row>'),
  }).map(([name, t]) => ({ name, data: new TextEncoder().encode(t) })));
}
test('숨긴 시트까지 다 읽었는지 본다', () => {
  const book = (...more) => ({ sheets: () => JSON.stringify({ sheets: more.map((_, at) => ({ at, hidden: at > 0 })) }), sheet: (at) => JSON.stringify({ cells: [[0, 0, '"more":true']], more: more[at] }) });
  assert.equal(cutShort(book(false, false)), false); assert.equal(cutShort(book(false, true)), true);
});
test('칸이 너무 많아 다 읽지 못한 파일은 고치지 않아, 안 보이는 값이 남는다', async () => {
  registerHooks({ load: (u, c, next) => (/\.css$/.test(u) ? { format: 'module', source: '', shortCircuit: true } : next(u, c)), resolve: (id, c, next) => (/(edit-ui|tools-panel|icons)\.js$/.test(id) ? { url: 'data:text/javascript,export const icon = () => "", askPassword = 0, esc = 0, setupEdit = 0, toolsHtml = 0', shortCircuit: true } : next(id, c)) }); // 화면은 쓰지 않는다
  let swap = null, cut = false, asked = 0; globalThis.Worker = class { postMessage({ id, op, bytes, at }) { if (op === 'open') this.book = new Book(swap || bytes); if (op === 'partial') { asked++; setTimeout(() => this.onmessage({ data: cut === 'broken' ? { id, error: { code: 'damaged', message: '' } } : { id, ok: cut || cutShort(this.book) } })); return; } const ok = JSON.parse(op === 'open' ? this.book.sheets() : this.book.sheet(at)); setTimeout(() => this.onmessage({ data: { id, ok } })); } terminate() {} };
  const { openSheet } = await import('../src/sheet/view.js'), show = (bytes) => openSheet({ bytes, name: 'a.xlsx', path: null, busy() {} }), short = await show(await long(100, '가')); assert.ok(short.editor && !short.part);
  const big = await long(9000, '가'.repeat(11000)), me = await show(big); assert.deepEqual([!!me.editor, me.part, me.whyNot], [false, true, '칸이 너무 많아 일부만 표시하며, 고칠 수 없습니다.']); assert.equal(JSON.parse(new Book(big).sheet(1)).cells.length, 0, '보기 엔진은 뒤 시트를 비워 준다');
  // 풀어서 256MB를 넘는 부품은 엔진이 알리지도 않고 비운다. 목록에 적힌 크기만 키워 본다
  const lie = await long(100, '가'), dv = new DataView(lie.buffer), end = lie.length - 22; let p2 = 0; for (let k = dv.getUint16(end + 10, true), p = dv.getUint32(end + 16, true); k--; p += 46 + dv.getUint16(p + 28, true) + dv.getUint16(p + 30, true)) if (new TextDecoder().decode(lie.subarray(p + 46, p + 46 + dv.getUint16(p + 28, true))).endsWith('sheet2.xml')) dv.setUint32(p2 = p + 24, 300 * 1048576, true);
  swap = await long(100, '가'); const hid = await show(lie); assert.deepEqual([!!hid.editor, hid.part], [false, true]);
  // 처음 보이는 시트는 멀쩡하고 다른 시트만 한도를 넘었다고 엔진이 알릴 때. 큰 부품이 있을 때만 묻는다
  dv.setUint32(p2, 40 * 1048576, true); const fine = await show(lie); assert.deepEqual([!!fine.editor, fine.part, asked], [true, false, 1]);
  cut = true; const back = await show(lie); assert.deepEqual([!!back.editor, back.part, back.sheets.get(0).raw.more, back.whyNot], [false, true, false, PART]);
  cut = 'broken'; const unsure = await show(lie); assert.equal(unsure.editor, undefined); assert.match(unsure.whyNot, /확인하지 못해/); // 확인에 실패하면 고치지 않는다
  const torn = await long(100, '가'); torn[torn.length - 22 + 16] ^= 0xff; const lost = await show(torn); assert.equal(lost.editor, undefined); assert.match(lost.whyNot, /확인하지 못해/);
  // 고치다가 한도를 넘으면 그때부터 막고, 저장한 파일에는 안 보이는 값까지 다 있다
  const e = short.editor = new SheetEditor({ file: big, ext: 'xlsx', names: ['긴 표', '뒤'], sheetOf: () => null, reload() {}, spawn }); await e.type(0, put(['C1', '고침'])); e.part = PART; await assert.rejects(e.type(1, put(['A1', '덮기'])), /고칠 수 없습니다/);
  const z = parts(await e.export()); assert.match(z.get('xl/worksheets/sheet2.xml').toString(), /<c r="A1"[^>]*><v>777<\/v>/); assert.equal(z.get('xl/worksheets/sheet1.xml').toString().match(/<c r="A\d+"/g).length, 9000);
});
test('5만 칸이 넘으면 앞의 것만 바꾸지 않고 그만둔다', async () => {
  const b = open(file('01-edit-basic.xlsx')), e = b.editor, was = b.t(0, 'A1'), cells = (n) => Array.from({ length: n }, (_, i) => [i, 0, '']);
  const col = (n) => ({ r1: 0, c1: 0, r2: n - 1, c2: 0 }); assert.equal(pasteCells([['7']], col(MOST + 1), MOST), null, '값 하나를 넓은 곳에'); assert.equal(pasteCells([['7']], col(MOST), MOST).length, MOST); assert.deepEqual(pasteCells([['1', '2'], ['3']], { r1: 2, c1: 1, r2: 9, c2: 9 }, MOST), [[2, 1, '1'], [2, 2, '2'], [3, 1, '3']]); assert.equal(pasteCells(cells(MOST + 1).map(() => ['1']), col(1), MOST), null);
  await assert.rejects(e.type(0, cells(MOST + 1)), /5만 칸/); assert.equal(b.t(0, 'A1'), was); assert.equal(e.dirty, false); await e.type(0, cells(MOST)); assert.equal(b.t(0, 'A1'), '');
});
test('줄이나 열을 통째로 고르고 붙이면 글이 있는 끝까지 채운다', () => {
  const no = { rows: false, cols: false }, last = { lastRow: 9, lastCol: 4 }, go = (pick, h, w, all) => pasteArea(pick, h, w, { ...no, ...all }, last);
  assert.deepEqual(go({ r1: 0, c1: 2, r2: 59, c2: 2 }, 1, 1, { cols: true }), { r2: 9, c2: 2, cut: true }, '열 하나에 한 칸'); assert.deepEqual(go({ r1: 3, c1: 0, r2: 3, c2: 25 }, 1, 1, { rows: true }), { r2: 3, c2: 4, cut: true }, '줄 하나에 한 칸');
  assert.deepEqual(go({ r1: 0, c1: 0, r2: 59, c2: 0 }, 4, 1, { cols: true }), { r2: 11, c2: 0, cut: true }, '네 줄씩 되풀이'); assert.deepEqual(go({ r1: 0, c1: 0, r2: 59, c2: 0 }, 3, 1, { cols: true }), { r2: 2, c2: 0, cut: false }, '나누어떨어지지 않으면 한 번만');
  assert.deepEqual(go({ r1: 2, c1: 1, r2: 5, c2: 1 }, 2, 1), { r2: 5, c2: 1, cut: false }); assert.deepEqual(go({ r1: 2, c1: 1, r2: 2, c2: 1 }, 3, 2), { r2: 4, c2: 2, cut: false }); assert.deepEqual(pasteArea({ r1: 0, c1: 0, r2: 59, c2: 0 }, 1, 1, { rows: false, cols: true }, { lastRow: -1, lastCol: -1 }), { r2: 0, c2: 0, cut: true }, '빈 시트');
});
test('빈 글로 보이는 수식도 내용으로 센다', async () => {
  const b = open(file('01-edit-basic.xlsx')), e = b.editor; await e.type(0, put(['H1', '=IF(1=1,"","가")'], ['H2', '나'])); assert.equal(b.t(0, 'H1'), '');
  assert.deepEqual(b.sheets[0].used(area('H1:J3')).sort(), [rc('H1'), rc('H2')]); await e.type(0, put(['H1', ''])); assert.deepEqual(b.sheets[0].used(area('H1:J3')), [rc('H2')]);
  const saved = new Book(await e.export()), s = new Sheet(JSON.parse(saved.sheet(0))); assert.deepEqual(s.used(area('H1:J3')), [rc('H2')]);
});
test('엔진이 멈춰도 고친 것이 남는다', async () => {
  let born = 0, kill = false; const spawn2 = () => { born++; const run = serve(EditBook); return { ask: async (op, args) => { if (kill) { kill = false; throw Object.assign(new Error('멈춤'), { code: 'crash' }); } return structuredClone(run(op, args)); }, close() {} }; };
  const b = open(file('01-edit-basic.xlsx'), { spawn: spawn2 }), e = b.editor; await e.type(0, put(['G1', '7'])); await e.type(0, put(['G2', '=G1+1'])); await e.undo(); kill = true; await e.type(0, put(['G3', '=G1+2'])); assert.equal(born, 2); assert.equal(b.t(0, 'G3'), '9'); assert.equal(b.t(0, 'G2'), ''); await e.undo(); await e.undo(); assert.equal(b.t(0, 'G1'), ''); assert.equal(e.canUndo, false);
});
test('못 하는 일은 이유를 알리고 아무것도 바꾸지 않는다', async () => {
  const b = open(file('01-edit-basic.xlsx')), e = b.editor, bad = new SheetEditor({ file: file('01-edit-basic.xlsx'), ext: 'xlsx', names: ['다른 이름'], sheetOf: () => null, reload() {}, spawn });
  await assert.rejects(bad.type(0, put(['A1', '가'])), /보기만/); assert.equal(bad.dirty, false); await assert.rejects(e.copy([0, 0, 0, 0, 0], [0, 0, 0, 99999, 9]), /5만 칸/); await assert.rejects(open(file('03-keep.xlsx')).editor.ops(0, [{ type: 'insertRows', sheet: 0, at: 2, count: 1 }]), /차트/); assert.equal(e.dirty, false); assert.equal(e.canUndo, false);
});
test('저장이 안 되는 시트는 첫 고치기를 되돌리고 알린다', async () => {
  let said = ''; const deaf = () => { const run = serve(EditBook); let n = 0; return { ask: async (op, args) => { if (op === 'call' && ['edit', 'ops'].includes(args.name)) n++; if (op === 'call' && args.name === 'undo') n--; if (op === 'save' && n > 0) throw { code: 'refused', message: 'would drop' }; return structuredClone(run(op, args)); }, close() {} }; };
  const b = open(file('01-edit-basic.xlsx'), { spawn: deaf, onBad: (m) => { said = m; } }), e = b.editor, was = b.t(0, 'A1'); await e.type(0, put(['A1', '바뀜'])); await e.export(); assert.match(said, /보기만/); assert.equal(b.t(0, 'A1'), was); assert.deepEqual([e.dirty, e.canUndo], [false, false]);
  await assert.rejects(e.ops(0, [{ type: 'insertRows', sheet: 0, at: 0, count: 1 }])); assert.equal(b.t(0, 'A1'), was); assert.equal(e.dirty, false);
});
test('줄 높이와 칸 너비의 자리를 다시 셈한다', () => {
  const a = new Axis(5, () => 10); a.resize(new Map([[1, 30]]), 7, () => 5); assert.deepEqual([...a.at], [0, 10, 40, 50, 60, 70, 75, 80]); assert.equal(a.hit(45), 2); assert.equal(a.n, 7);
});

const TRUTH = {
  'A1:A12': '- ccffcc - ccffcc - ccffcc - ccffcc - ccffcc - ccffcc',
  'B1:B12': 'ff9999 - - ff9999 - - ff9999 - - - ff9999 -',
  'G1:G4': '- - - -',
  'I1:I8': '99ccff - c0c0c0 99ccff c0c0c0 99ccff - 99ccff',
  'K1:K8': '- - - - - - - -',
  'M1:M6': '- - - 33ff33 33ff33 33ff33',
};
test('식으로 된 조건부 서식과 점선 테두리는 정품 엑셀과 같다', async () => {
  const b = open(file('tests/fixtures/sheet/선과 조건.xlsx')), s = b.sheets[1], line = (r) => b.sheets[0].look(r, 2).bt;
  assert.deepEqual(Array.from({ length: 13 }, (_, i) => [line(1 + i * 2)[0], line(1 + i * 2)[2] || '']), [[1, ''], [1, 'hair'], [1, 'dotted'], [1, 'dashed'], [1, 'dashDot'], [1, 'dashDotDot'], [2, ''], [2, 'mediumDashed'], [2, 'dashDot'], [2, 'dashDotDot'], [2, 'slantDashDot'], [3, ''], [4, '']]);
  assert.ok(s.skipped > 0 && s.asks); assert.equal(await b.editor.conds(1), true); assert.equal(s.skipped, 0); assert.equal(b.editor.dirty, false, '셈만 하고 고친 것으로 보지 않는다');
  // 정품 엑셀이 칸마다 보여 준 바탕색(DisplayFormat)
  const fills = (a) => { const { r1, c1, r2, c2 } = area(a), out = []; for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(s.cond(r, c)?.fill?.slice(1) || '-'); return out.join(' '); };
  for (const [a, want] of Object.entries(TRUTH)) assert.equal(fills(a), want, a);
  const at = (n) => s.cond(...rc(n)) || {}; assert.ok(at('B2').bold === undefined || at('B2').bold); assert.deepEqual([at('M1').strike, at('M5').strike], [true, undefined]);
  // 값을 고치면 그 값을 쓰는 규칙도 다시 셈한다
  await b.editor.type(1, put(['E1', '100'])); await b.editor.conds(1); assert.equal(fills('B1:B12'), Array(12).fill('-').join(' ')); await b.editor.undo(); await b.editor.conds(1); assert.equal(fills('B1:B12'), TRUTH['B1:B12']);
});
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64'));
test('틀 고정, 메모, 그림을 넣고 되돌린다', async () => {
  const b = open(file('01-edit-basic.xlsx')), e = b.editor, note = (n) => b.sheets[0].notes.get(rc(n).join())?.text, pics = () => b.sheets[0].raw.draws.filter((d) => d.kind === 'image');
  await e.type(0, put(['H1', '앞']));
  await e.ops(0, [{ type: 'setFreezePane', sheet: 0, pane: { rows: 1, cols: 2, top_left: { row: 1, col: 2 } } }]); assert.deepEqual(b.sheets[0].raw.freeze, [1, 2]);
  await e.note(0, 1, 1, '첫 메모\n<둘째> & 줄'); await e.note(0, 4, 2, '지울 메모'); assert.deepEqual([note('B2'), note('C5')], ['첫 메모\n<둘째> & 줄', '지울 메모']);
  await e.note(0, 1, 1, '바꾼 메모'); await e.note(0, 4, 2, null); assert.deepEqual([note('B2'), note('C5'), b.sheets[0].notes.size], ['바꾼 메모', undefined, 1]);
  await e.addPicture(0, { r: 3, c: 4, x: 5, y: 2, w: 100, h: 50 }, { bytes: PNG, type: 'image/png' }); assert.deepEqual([pics().length, pics()[0].from, pics()[0].size], [1, [3, 4], [952500, 476250]]);
  await e.ops(0, [{ type: 'insertRows', sheet: 0, at: 0, count: 2 }]); assert.deepEqual([note('B4'), pics()[0].from], ['바꾼 메모', [5, 4]], '줄을 넣으면 메모와 그림도 내려간다');
  await e.setPicture(0, pics()[0], { r: 8, c: 1, x: 0, y: 0, w: 40, h: 20 }); assert.deepEqual([pics()[0].from, pics()[0].size], [[8, 1], [381000, 190500]]);
  await e.type(0, put(['H3', '뒤'])); const all = await e.export(); assert.equal(b.t(0, 'H3'), '뒤');
  await e.setPicture(0, pics()[0], null); assert.equal(pics().length, 0); assert.ok(![...parts(await e.export()).keys()].some((n) => n.startsWith('xl/media/')), '쓰지 않는 그림 파일은 남기지 않는다');
  await e.undo(); assert.equal(pics().length, 1); await e.undo(); assert.equal(b.t(0, 'H3'), '앞'); await e.undo(); assert.deepEqual(pics()[0].from, [5, 4]); await e.undo(); assert.deepEqual([pics()[0].from, note('B2')], [[3, 4], '바꾼 메모']);
  while (e.canUndo) await e.undo(); assert.deepEqual([b.t(0, 'H1'), b.sheets[0].notes.size, pics().length, b.sheets[0].raw.freeze], ['', 0, 0, null]);
  while (e.canRedo) await e.redo(); assert.deepEqual([b.t(0, 'H3'), note('B4'), pics().length], ['뒤', '바꾼 메모', 0]);
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, all);
});
test('마지막 메모를 지우면 메모 부품이 남지 않는다', async () => {
  const from = file('01-edit-basic.xlsx'), b = open(from), e = b.editor; await e.note(0, 0, 0, '가'); await e.note(0, 0, 0, null); const names = (z) => [...parts(z).keys()].sort(); assert.deepEqual(names(await e.export()).filter((n) => !/rels$/.test(n)), names(from).filter((n) => !/rels$/.test(n)));
});
