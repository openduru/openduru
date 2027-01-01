// PDF에 있는 글 고치기와 완전히 가리기. 시험 PDF는 여기서 만든다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { PDFDocument, PDFHexString, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, degrees, rgb } from 'pdf-lib';
import { walkPage } from '../src/pdf/content.js';
import { applyEdits, blockQuad, blocksOf, exactQuad, fontHas, glyphsOf, retext } from '../src/pdf/retext.js';
import { check, redact } from '../src/pdf/redact.js';
import { embedFont } from '../src/pdf/embed-font.js';
import { buildPdf } from '../src/pdf-build.js';

const file = (p) => new Uint8Array(fs.readFileSync(new URL(`../${p}`, import.meta.url)));
const sans = file('node_modules/pretendard/dist/public/static/alternative/Pretendard-Regular.ttf'), font = async (k) => (k?.startsWith('serif') ? file('public/fonts/subst/OpenDuruMyeongjo08-Regular.woff2') : sans);
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
async function sample() {
  const d = await PDFDocument.create(), f = await embedFont(d, sans), h = await d.embedFont(StandardFonts.Helvetica), p = d.addPage([400, 500]), im = await d.embedPng(PNG);
  p.drawText('자람이의 전화번호는 010-0000-1234 입니다', { x: 40, y: 440, size: 12, font: f });
  ['one two three four five six', 'seven eight nine ten eleven', 'twelve'].forEach((t, i) => p.drawText(t, { x: 40, y: 380 - i * 18, size: 12, font: h }));
  p.drawText('옆으로 선 글', { x: 350, y: 200, size: 12, font: f, rotate: degrees(90), color: rgb(1, 0, 0) });
  p.drawImage(im, { x: 40, y: 200, width: 50, height: 50 }); p.drawImage(im, { x: 200, y: 200, width: 50, height: 50 }); d.addPage([400, 500]).drawText('둘째 쪽 010-0000-1234', { x: 40, y: 440, size: 12, font: f });
  d.setTitle('자람이 010-0000-1234'); d.setAuthor('도담'); await d.attach(PNG, 'a.png', {}); return PDFDocument.load(await d.save({ useObjectStreams: false }), { updateMetadata: false });
}
const words = (doc, i = 0) => glyphsOf(doc, doc.getPage(i)).list.map((g) => g.u).join('');
const again = async (doc) => PDFDocument.load(await doc.save({ updateFieldAppearances: false }), { updateMetadata: false });
const edit = async (doc, find, to, move) => { const { list, rules } = glyphsOf(doc, doc.getPage(0)), b = blocksOf(list, rules).find((x) => x.text.includes(find)), r = retext(b, to ?? b.text, { has: fontHas(list), measure: () => 0.9, move }); if (r) await applyEdits(doc, doc.getPage(0), [r.edit], { font }); return r; };

test('글자마다 자리를 알고 줄과 문단으로 묶는다', async () => {
  const d = await sample(), { list, rules } = glyphsOf(d, d.getPage(0)), b = blocksOf(list, rules); assert.deepEqual(b.map((x) => x.text).sort(), ['one two three four five six seven eight nine ten eleven twelve', '옆으로 선 글', '자람이의 전화번호는 010-0000-1234 입니다'].sort());
  const side = b.find((x) => x.text === '옆으로 선 글'); assert.ok(Math.abs(side.sin - 1) < 1e-6); assert.equal(b.find((x) => x.lines.length === 3).left, 40);
});
test('고친 글은 원래 글꼴로 적고, 없는 글자만 비슷한 글꼴로 적는다', async () => {
  const d = await sample(), r = await edit(d, '전화번호', '자람이의 번호는 010-0000-1234 입니다'); assert.deepEqual(r.other, []); let back = await again(d); assert.match(words(back), /자람이의 번호는 010-0000-1234 입니다/); assert.doesNotMatch(words(back), /전화/);
  const r2 = await edit(back, '번호는', '도담이의 번호는 010-0000-1234 입니다'); assert.deepEqual(r2.other, ['도', '담']); back = await again(back); assert.ok(blocksOf(glyphsOf(back, back.getPage(0)).list).some((b) => b.text === '도담이의 번호는 010-0000-1234 입니다'), '거듭 고쳐도 한 줄로 읽힌다');
});
test('길어지면 그 문단만 줄을 다시 나누고, 바뀌지 않은 앞줄은 그대로 둔다', async () => {
  const d = await sample(), was = glyphsOf(d, d.getPage(0)).list.filter((g) => g.m[5] === 380).map((g) => g.m[4]), r = await edit(d, 'seven', 'one two three four five six seven five eight nine ten eleven twelve'); const { list } = glyphsOf(d, d.getPage(0)), b = blocksOf(list).find((x) => x.text.includes('seven'));
  assert.equal(b.text, 'one two three four five six seven five eight nine ten eleven twelve'); assert.deepEqual(list.filter((g) => g.m[5] === 380).map((g) => g.m[4]), was); assert.equal(r.lines, 0); assert.ok(b.lines.every((l) => l.right < 40 + 160));
});
test('옮기기와 지우기', async () => {
  const d = await sample(), pos = () => glyphsOf(d, d.getPage(0)).list.filter((g) => g.st.fill.some((c) => c.args?.[0] === 1)).map((g) => [g.m[4], g.m[5]]), was = pos(); await edit(d, '옆으로', null, [10, -20]); pos().forEach((p, i) => { assert.ok(Math.abs(p[0] - was[i][0] - 10) < 0.02); assert.ok(Math.abs(p[1] - was[i][1] + 20) < 0.02); });
  await edit(d, '옆으로', ''); assert.doesNotMatch(words(await again(d)), /옆/);
  const { list } = glyphsOf(d, d.getPage(0)); assert.equal(retext(blocksOf(list)[0], blocksOf(list)[0].text, { has: fontHas(list), measure: () => 1 }), null, '달라진 것이 없으면 고침도 없다');
});
test('쪽 목록의 고침이 저장한 파일에 들어간다', async () => {
  const d = await sample(), { list, rules } = glyphsOf(d, d.getPage(0)), b = blocksOf(list, rules).find((x) => x.text.includes('seven')), e = retext(b, 'one', { has: fontHas(list), measure: () => 1 }).edit, src = await d.save();
  for (const entries of [[{ src: 0, page: 0, rot: 0, edits: [e] }, { src: 0, page: 1, rot: 0 }], [{ src: 0, page: 1, rot: 0 }, { src: 0, page: 0, rot: 90, edits: [e] }]]) { const out = await PDFDocument.load(await buildPdf([src], entries, { like: font })); assert.doesNotMatch(words(out, entries[0].page ? 1 : 0), /seven|twelve/); }
});

const raster = async () => ({ bytes: PNG, jpg: false });
const everything = (doc) => doc.context.enumerateIndirectObjects().map(([, o]) => (o instanceof PDFRawStream ? Buffer.from((() => { try { return decodePDFRawStream(o).decode(); } catch { return o.contents; } })()).toString('latin1') : '') + o.toString()).join('\n');
test('가린 글자·그림·정보는 파일에 남지 않는다', async () => {
  const d = await sample(), { list } = glyphsOf(d, d.getPage(0)), at = list.findIndex((g) => g.u === '0'), hit = list.slice(at, at + 13), q = [hit[0].box[0], 452, hit[12].box[2], 452, hit[0].box[0], 437, hit[12].box[2], 437], pic = [195, 255, 255, 255, 195, 195, 255, 195], spots = new Map([[0, [q, pic]]]);
  const r = await redact(d, spots, { raster, font }); assert.deepEqual(r.words, ['010-0000-1234']); assert.deepEqual(r.images, []); assert.deepEqual(r.again, [1], '다른 쪽에 남은 같은 글을 알린다');
  const bytes = await d.save(), back = await PDFDocument.load(bytes, { updateMetadata: false }); assert.match(words(back), /자람이의 전화번호는  입니다/); assert.equal(back.getTitle(), undefined); assert.equal(back.getAuthor(), undefined); assert.ok(!back.catalog.lookup(PDFName.of('Names'))?.has(PDFName.of('EmbeddedFiles')));
  let pics = 0; walkPage(back, back.getPage(0), { image: () => { pics++; return false; } }); assert.equal(pics, 1); assert.equal(await check(PDFDocument, bytes, spots, r, async () => []), null);
  assert.match(await check(PDFDocument, bytes, new Map([[0, [[40, 452, 100, 452, 40, 437, 100, 437]]]]), r, async () => []), /남아 있습니다/, '남은 글자가 있으면 까닭을 준다');
  assert.match(await check(PDFDocument, bytes, spots, r, async () => [{ s: '010', x: hit[0].box[0], y: 440, ux: 1, uy: 0, w: 30, size: 12 }]), /남아 있습니다/, '다른 읽개가 찾아도 막는다');
});
test('그림의 일부를 가리면 쪽 전체를 그림으로 바꾸고, 남는 글은 보이지 않는 글로 둔다', async () => {
  const d = await sample(), before = d.getPage(0).node.Resources().lookup(PDFName.of('XObject')).values()[0], spots = new Map([[0, [[45, 240, 60, 240, 45, 210, 60, 210]]]]), r = await redact(d, spots, { raster, font }); assert.deepEqual(r.images, [0]);
  const back = await again(d); assert.ok(glyphsOf(back, back.getPage(0)).list.every((g) => g.st.tr === 3)); assert.match(words(back).replace(/\s/g, ''), /자람이의전화번호는/); assert.equal(back.context.lookup(before), undefined, '원래 그림은 남지 않는다');
});
test('책갈피와 메모에 든 같은 글도 없앤다', async () => {
  const d = await sample(), c = d.context, item = c.obj({ Title: PDFHexString.fromText('번호 010-0000-1234') }), ir = c.register(item); d.catalog.set(PDFName.of('Outlines'), c.register(c.obj({ First: ir, Last: ir, Count: 1 })));
  d.getPage(1).node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 20, 20], Contents: PDFHexString.fromText('010-0000-1234에 전화') }))); d.getPage(0).node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 435, 300, 455], A: { S: 'URI' } })));
  const r = await redact(d, new Map([[0, [[30, 455, 380, 455, 30, 435, 380, 435]]], [1, [[30, 455, 380, 455, 30, 435, 380, 435]]]]), { raster, font }); assert.equal(r.places, 2); assert.deepEqual(r.again, []); const back = await again(d); assert.doesNotMatch(everything(back), new RegExp(Buffer.from('010-0000-1234').toString('hex'))); assert.doesNotMatch(everything(back), /Subtype \/Link/);
});
test('찾은 글의 자리를 글자대로 잰다', async () => {
  const d = await sample(), { list } = glyphsOf(d, d.getPage(0)), s = 'one two three four five six', line = list.filter((g) => g.m[5] === 380), p = { s, x: 40, y: 380, ux: 1, uy: 0, vx: 0, vy: 1, size: 12, w: line[line.length - 1].box[2] - 40 }, q = exactQuad(list, p, 4, 7); assert.ok(Math.abs(q[0] - line[4].box[0]) < 0.02 && Math.abs(q[2] - line[6].box[2]) < 0.02); assert.equal(exactQuad(list, { ...p, s: '다른 글' }, 0, 1), null);
  assert.equal(blockQuad(blocksOf(list)[0]).length, 8);
});
test('앱에 든 글꼴(WOFF2)로 띄어쓰기가 든 글을 넣는다', async () => {
  const d = await PDFDocument.create(), f = await embedFont(d, file('public/fonts/subst/OpenDuruGothic09-Regular.woff2'));
  d.addPage([400, 200]).drawText('자람이와 도담이 1 2', { x: 40, y: 100, size: 12, font: f });
  assert.equal(words(await PDFDocument.load(await d.save())), '자람이와 도담이 1 2');
});
