// 새 엑셀·파워포인트: 만들고, 우리 엔진으로 열고, 고쳐 저장하고, 다시 연다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import initView, { Book } from '../vendor/openduru-sheet/sheet.js';
import initEdit, { EditBook } from '../vendor/openduru-sheet-edit/edit.js';
import initSlides, { Deck } from '../vendor/openduru-slides/slides.js';
import { blankSheet, blankSlides } from '../src/blank-office.js';
import { serve as serveSheet } from '../src/sheet/edit-jobs.js';
import { SheetEditor } from '../src/sheet/editor.js';
import { Sheet } from '../src/sheet/model.js';
import { serve } from '../src/slides/jobs.js';
import { DeckSession } from '../src/slides/session.js';
import { readZip } from '../src/tools/zip.js';

const load = (n) => ({ module_or_path: fs.readFileSync(`vendor/${n}`) });
await initView(load('openduru-sheet/sheet_bg.wasm')); await initEdit(load('openduru-sheet-edit/edit_bg.wasm')); await initSlides(load('openduru-slides/slides_bg.wasm'));
/** 꾸러미 안의 관계가 모두 있는 부품을 가리키고, 부품마다 종류가 적혀 있다 */
async function sound(bytes) {
  const parts = new Map((await readZip(bytes)).map((e) => [e.name, Buffer.from(e.data).toString('utf8')])), types = parts.get('[Content_Types].xml');
  for (const [name, xml] of parts) {
    if (!name.endsWith('.rels')) { if (name !== '[Content_Types].xml') assert.ok(types.includes(`PartName="/${name}"`), name); continue; }
    const base = name.replace(/_rels\/[^/]*$/, ''); for (const [, to] of xml.matchAll(/Target="([^"]+)"/g)) assert.ok(parts.has(new URL(to, `http://x/${base}`).pathname.slice(1)), `${name} → ${to}`);
  }
  return parts;
}

test('새 엑셀: 치고 저장한 뒤 다시 연다', async () => {
  const bytes = await blankSheet(); await sound(bytes); let sheets, names; const read = (b) => { const book = new Book(b); names = JSON.parse(book.sheets()).sheets.map((s) => s.name); sheets = names.map((_, i) => new Sheet(JSON.parse(book.sheet(i)))); };
  read(bytes); assert.deepEqual(names, ['Sheet1']); assert.equal(sheets[0].raw.cells.length, 0);
  const e = new SheetEditor({ file: bytes, ext: 'xlsx', names, sheetOf: (i) => sheets[i], reload: read, spawn: () => { const run = serveSheet(EditBook); return { ask: async (op, args) => structuredClone(run(op, structuredClone(args))), close() {} }; } });
  await e.type(0, [[0, 0, '자람'], [1, 0, '10'], [2, 0, '=A2*2']]); const out = await e.export(); await sound(out); read(out); assert.deepEqual([0, 1, 2].map((r) => sheets[0].cell(r, 0)?.t), ['자람', '10', '20']); e.dispose();
});
test('새 파워포인트: 제목 슬라이드 한 장, 배치 여섯 가지로 새 슬라이드를 넣고 저장한 뒤 다시 연다', async () => {
  const bytes = await blankSlides(); await sound(bytes); const make = () => { const run = serve(Deck); return { ask: async (op, args) => run(op, args), close() {} }; }, s = new DeckSession(make), r = await s.open(bytes.slice());
  assert.equal(r.deck.slides.length, 1); assert.deepEqual([r.deck.widthEmu, r.deck.heightEmu], [12192000, 6858000]); assert.equal(r.deck.slides[0].shapes.length, 2);
  const all = await s.call('layouts'); assert.deepEqual(all.map((l) => l.layoutType), ['title', 'obj', 'secHead', 'twoObj', 'titleOnly', 'blank']);
  for (const [i, l] of all.entries()) await s.call('addSlide', { at: i + 1, layout: l.partPath }); const out = await s.save(), again = new DeckSession(make), q = await again.open(out.slice()); assert.equal(q.deck.slides.length, 7);
});
