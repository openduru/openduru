// 저절로 바뀌는 글, 양식 개체, 숨은 설명, 각주↔미주
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { DocOps } from '../src/edit/doc-ops.js';
import { DATE_CODES, autoValue, dateText, formInfo, formItems, noteTexts, refreshAuto, setForm } from '../src/edit/auto-text.js';
import { FORMS, fieldRun, formRun, hiddenRun, insertPiece, makePiece, pageRun } from '../src/edit/hwpx-piece.js';
import { blankBytes } from '../src/sample-content.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const c of text) w += c.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
const dir = process.env.OD_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const engine = await import(pathToFileURL(`${dir}/rhwp.js`).href), { HwpDocument } = engine;
await engine.default({ module_or_path: fs.readFileSync(`${dir}/rhwp_bg.wasm`) });
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const HERE = { sec: 0, para: 0, off: 0, cell: null }, NOON = new Date(2026, 11, 26, 13, 5);
const fresh = () => new DocOps(new HwpDocument(blankBytes(HwpDocument, 'hwpx')));
const again = (ops) => ['exportHwp', 'exportHwpx'].map((k) => [k, new DocOps(new HwpDocument(ops.doc[k]()))]);

test('날짜 코드는 정품이 읽는 뜻과 같다', () => {
  assert.equal(dateText(':1년 2월 3일 6요일 7 4:5', NOON), '2026년 12월 26일 토요일 오후 1:05');
  assert.ok(DATE_CODES.every((c) => !/[089]/.test(c)));
  assert.equal(autoValue('date', '$Y-$M', {}, null, NOON), null, '모르는 코드는 그대로 둔다');
  assert.equal(autoValue('path', '$P$F', {}, { name: '가.hwpx', folder: 'D:\\나\\' }), 'D:\\나\\가.hwpx');
  assert.equal(autoValue('summary', '$title', { title: '제목' }), '제목');
});
test('새 문서에는 남의 이름과 옛 날짜가 없다', () => {
  for (const ext of ['hwp', 'hwpx']) { const s = parse(new HwpDocument(blankBytes(HwpDocument, ext)).getDocumentSummary()); assert.equal(s.author, ''); assert.equal(s.lastSavedBy, ''); assert.ok(Math.abs(new Date(s.createdAt) - Date.now()) < 60000); }
});
test('저절로 바뀌는 글을 글 가운데에 넣고, 열 때 지금 값으로 바꾼다', async () => {
  const ops = fresh();
  ops.doc.setDocumentSummary(JSON.stringify({ title: '자람 문집' }));
  let p = ops.insert(HERE, '앞뒤'); p = { ...p, off: 1 };
  p = insertPiece(ops, p, await makePiece(HwpDocument, fieldRun('SUMMERY', '$title', '옛 제목', { Property: '$title' }, 11)));
  p = insertPiece(ops, p, await makePiece(HwpDocument, fieldRun('DATE', ':1. 2. 3.', '2020. 1. 1.', { DateNation: 'KOR' }, 12)));
  insertPiece(ops, p, await makePiece(HwpDocument, pageRun(false)));
  assert.equal(ops.text(HERE).replace(/\uFFFC/g, '#'), '앞옛 제목2020. 1. 1. 뒤');
  for (const [k, o] of again(ops)) {
    assert.equal(refreshAuto(o, null, NOON), 2, k); assert.equal(o.text(HERE).replace(/\uFFFC/g, '#'), '앞자람 문집2026. 12. 26. 뒤', k);
    assert.equal(refreshAuto(o, null, NOON), 0, '두 번째는 바꿀 것이 없다');
  }
});
test('양식 개체 다섯 가지를 넣고 값을 바꿔도 남는다', async () => {
  const ops = fresh(); let p = ops.insert(HERE, '양식');
  for (const k of Object.keys(FORMS)) p = insertPiece(ops, p, await makePiece(HwpDocument, formRun(k, { name: `${k}1`, caption: '동의 & <합니다>', text: '처음', items: ['하나', '둘'], group: '가' })));
  const all = (o) => Array.from({ length: 16 }, (_, ctrl) => ({ sec: 0, para: 0, ctrl })).map((f) => ({ f, i: formInfo(o, f) })).filter((x) => x.i);
  assert.equal(all(ops).length, 5);
  for (const { f, i } of all(ops)) setForm(ops, f, { CheckBox: { value: 1 }, RadioButton: { value: 1 }, ComboBox: { text: '둘' }, Edit: { text: '고친 글' }, PushButton: { value: 0 } }[i.formType]);
  for (const [k, o] of again(ops)) {
    const by = Object.fromEntries(all(o).map(({ i }) => [i.formType, i]));
    assert.equal(by.CheckBox.value, 1, k); assert.equal(by.CheckBox.caption, '동의 & <합니다>'); assert.equal(by.RadioButton.value, 1); assert.equal(by.ComboBox.text, '둘'); assert.deepEqual(formItems(by.ComboBox), k === 'exportHwpx' ? ['하나', '둘'] : [], 'HWP에는 목록을 적을 자리가 없다'); assert.equal(by.Edit.text, '고친 글');
  }
});
test('숨은 설명을 넣고 고친다', async () => {
  const ops = fresh(), p = ops.insert(HERE, '본문');
  insertPiece(ops, p, await makePiece(HwpDocument, hiddenRun('첫 줄\n둘째 줄')));
  assert.equal(parse(ops.doc.getHiddenComments())[0].text, '첫 줄\n둘째 줄');
  ops.doc.setHiddenComment(0, '고친 설명');
  for (const [k, o] of again(ops)) assert.equal(parse(o.doc.getHiddenComments())[0].text, '고친 설명', k);
});
test('각주를 미주로 바꾸고, 주석을 차례대로 모은다', () => {
  const ops = fresh(); ops.insert(HERE, '가나다라');
  for (const [off, t] of [[2, '하나'], [4, '둘']]) { const r = parse(ops.doc.insertFootnote(0, 0, off)); ops.doc.insertTextInFootnote(0, 0, r.controlIdx, 0, 2, t); }
  ops.layoutChanged();
  assert.deepEqual(noteTexts(ops).map((n) => [n.kind, n.no, n.text]), [['footnote', 1, '하나'], ['footnote', 2, '둘']]);
  const first = Array.from({ length: 8 }, (_, c) => c).find((c) => { try { return parse(ops.doc.getNoteEditInfo(0, 0, c)).ok; } catch { return false; } });
  ops.doc.convertNote(0, 0, first); ops.layoutChanged();
  for (const [k, o] of again(ops)) assert.deepEqual(noteTexts(o).map((n) => [n.kind, n.no, n.text]), [['endnote', 1, '하나'], ['footnote', 1, '둘']], k);
});
