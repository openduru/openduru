// PDF 편집·주석 시험: 저장한 PDF를 pdf-lib와 pdf.js로 다시 읽어 확인한다.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFName, PDFDict, PDFHexString, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { buildPdf } from '../src/pdf-build.js';
import { takeMarks } from '../src/pdf/save-marks.js';
import { checkMark, frame, apply, pageBox, shift, touches, thin, smooth } from '../src/pdf/marks.js';
import { pieces, quadOf, joinQuads, findIn, flat, toPieces, readScore, pickTurn, unturn } from '../src/pdf/text.js';
import { PageList } from '../src/page-list.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const a = new Uint8Array(fs.readFileSync(new URL('./fixtures/test-a.pdf', import.meta.url)));
const ttf = new Uint8Array(fs.readFileSync(new URL('../node_modules/pretendard/dist/public/static/alternative/Pretendard-Regular.ttf', import.meta.url)));
const font = () => ttf;
const open = (b) => pdfjs.getDocument({ data: b.slice(), verbosity: 0 }).promise;
/** 2×1 PNG(빨강, 반투명 파랑) */
function png() {
  const crcT = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([l, b, e]); };
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', Buffer.from([0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0])), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0, 255, 0, 0, 255, 128]))), chunk('IEND', Buffer.alloc(0))]));
}
const all = [
  { type: 'hl', color: '#ffe066', quads: [[100, 700, 200, 700, 100, 685, 200, 685]], text: '자람' },
  { type: 'ul', color: '#dc2626', quads: [[100, 660, 200, 660, 100, 645, 200, 645]] },
  { type: 'st', color: '#dc2626', quads: [[100, 640, 200, 640, 100, 625, 200, 625]] },
  { type: 'note', color: '#ffd43b', x: 300, y: 700, text: '도담의 메모\n둘째 줄' },
  { type: 'ink', color: '#1d4ed8', w: 2, paths: [[50, 50, 60, 70, 80, 60], [90, 90]] },
  { type: 'text', color: '#111827', x: 100, y: 500, rot: 0, size: 14, text: '한글 값 abc' },
  { type: 'shape', shape: 'check', color: '#dc2626', x: 200, y: 400, rot: 90, size: 20 },
  { type: 'img', color: '#000000', x: 100, y: 300, rot: 0, w: 60, h: 30, img: 'k1' },
];
const one = (marks, more = {}) => [0, 1, 2, 3].map((page) => ({ src: 0, page, rot: 0, ...(page ? {} : { marks, ...more }) }));
let saved;
await ok('여덟 가지 표시를 표준 주석으로 저장하고 다른 엔진이 읽음', async () => {
  saved = await buildPdf([a], one(all), { images: new Map([['k1', png()]]), font });
  const l = await (await (await open(saved)).getPage(1)).getAnnotations();
  assert.deepEqual(l.map((x) => x.subtype), ['Highlight', 'Underline', 'StrikeOut', 'Text', 'Ink', 'FreeText', 'Stamp', 'Stamp']);
  assert.equal(l[3].contentsObj.str, '도담의 메모\n둘째 줄'); assert.ok(l.every((x) => x.hasAppearance)); assert.ok(l[0].quadPoints);
});
await ok('저장한 표시를 떼어 다시 고칠 수 있음(그림도 그대로)', async () => {
  const t = await takeMarks(saved, 'x'); assert.equal(t.pages[0].length, 8); assert.equal((await (await (await open(t.bytes)).getPage(1)).getAnnotations()).length, 0);
  const { img: _, ...want } = all[7], { img, ...got } = t.pages[0][7]; assert.deepEqual(got, want); assert.deepEqual(t.images.get(img), png());
  assert.deepEqual(t.pages[0].slice(0, 7), all.slice(0, 7));
  const again = await buildPdf([t.bytes], one(t.pages[0]), { images: t.images, font }); assert.equal((await takeMarks(again)).pages[0].length, 8);
});
await ok('표시가 없는 PDF는 건드리지 않음', async () => { assert.equal(await takeMarks(a), null); });
await ok('쪽 번호는 주석이 아니라 쪽의 글로 새기고 글로도 읽힘', async () => {
  const b = await buildPdf([a], one([{ ...all[5], bake: true, text: '- 3 -', angle: 0 }]), { font }), p = await (await open(b)).getPage(1);
  assert.equal((await p.getAnnotations()).length, 0); assert.ok((await p.getTextContent()).items.some((i) => i.str.includes('- 3 -')));
});
await ok('여백 자르기와 쪽 순서 바꾸기에도 표시가 따라감', async () => {
  const e = one(all.slice(0, 1), { crop: [50, 100, 500, 750] }), b = await buildPdf([a], [e[2], e[0]], { font }), d = await open(b);
  assert.equal(d.numPages, 2); const p = await d.getPage(2); assert.deepEqual(p.view, [50, 100, 500, 750]); assert.equal((await p.getAnnotations()).length, 1);
});
await ok('글꼴에 없는 글자는 그림으로 만들어 넣음', async () => {
  let asked = 0; const b = await buildPdf([a], one([{ ...all[5], text: '漢字' }]), { font, raster: async () => { asked++; return png(); } });
  assert.equal(asked, 1); assert.equal((await takeMarks(b)).pages[0][0].text, '漢字');
});
await ok('스캔에서 읽은 글을 보이지 않는 글로 저장해 찾을 수 있음', async () => {
  const ocr = [{ s: '자람 학교 ', x: 100, y: 500, ux: 1, uy: 0, vx: 0, vy: 1, size: 12, w: 80, eol: false }, { s: '漢도담', x: 180, y: 500, ux: 1, uy: 0, vx: 0, vy: 1, size: 12, w: 40, eol: true }];
  const p = await (await open(await buildPdf([a], [{ src: 0, page: 0, rot: 0, ocr }], { font }))).getPage(1), l = pieces(await p.getTextContent()), h = findIn(l, { q: '도담' }, 9, (s) => s.length);
  assert.equal(h.length, 1); assert.ok(Math.abs(h[0].quads[0][1] - 510.3) < 1 && h[0].quads[0][0] > 180 && h[0].quads[0][2] < 222, h[0].quads[0].join());
});
await ok('윈도우가 읽은 낱말 → 쪽의 글 자리(그림 200dpi, 돌린 쪽도)', () => {
  const k = 72 / 200, words = [['자람', 200, 100, 60, 28], ['학교', 270, 102, 58, 25]], l = toPieces([words, [['끝', 200, 160, 28, 27]]], (x, y) => [x * k, 842 - y * k]);
  assert.deepEqual(l.map((p) => p.s), ['자람 ', '학교', '끝']); assert.deepEqual(l.map((p) => p.eol), [false, true, true]); assert.ok(Math.abs(l[0].w - 70 * k) < 0.02); assert.equal(l[0].y, l[1].y);
  const h = findIn(l, { q: '자람 학교' }, 9, (s) => s.length); assert.equal(h[0].quads.length, 1); assert.ok(h[0].quads[0][1] > 842 - 100 * k - 3 && h[0].quads[0][5] < 842 - 125 * k + 1);
  const r = toPieces([words], (x, y) => [y * k, x * k]); assert.deepEqual([r[0].ux, r[0].uy, r[0].vx], [0, 1, -1]);
});
await ok('누운 스캔: 읽을 방향 고르기와 자리 되돌리기', () => {
  const say = (...w) => [w.map((s) => [s, 0, 0, 1, 1])], good = { turn: 90, ...readScore(say('자람이는', '다음과', '같이', '체험', '학습을')) }, junk = { turn: 0, ...readScore(say('싯。', '4(0', 'ㅓ', '이I')) };
  assert.ok(good.sure && !junk.sure); assert.equal(pickTurn([junk, good]).turn, 90); assert.equal(pickTurn([{ turn: 0, han: 10, word: 12 }, { turn: 90, han: 12, word: 40 }]).turn, 0);
  // 100×200 그림의 (10,20)을 돌린 자리에서 되찾는다
  for (const [t, x, y] of [[0, 10, 20], [90, 180, 10], [180, 90, 180], [270, 20, 90]]) assert.deepEqual(unturn(x, y, t, 100, 200), [10, 20]);
});
await ok('이상한 표시는 받지 않음', () => {
  for (const m of [null, 1, {}, { type: 'x' }, { type: 'text', x: 1, y: 1, size: 3 }, { type: 'text', x: NaN, y: 1, size: 3, text: 'a' }, { type: 'ink', paths: [[1, 2, 3]], w: 1 }, { type: 'hl', quads: [[1]] }, { type: 'note', x: 1, y: 1, color: 'red' }, { type: 'img', x: 0, y: 0, w: -1, h: 3 }]) assert.equal(checkMark(m), null, JSON.stringify(m));
});
// 양식
const doc = await PDFDocument.create(), pg = doc.addPage([400, 400]), fm = doc.getForm();
const tx = fm.createTextField('이름'); tx.addToPage(pg, { x: 50, y: 300, width: 200, height: 24 });
const few = fm.createTextField('짧은칸'); few.setMaxLength(3); few.addToPage(pg, { x: 50, y: 270, width: 100, height: 20 });
const cb = fm.createCheckBox('동의'); cb.addToPage(pg, { x: 50, y: 240, width: 15, height: 15 });
const rg = fm.createRadioGroup('학년'); rg.addOptionToPage('1', pg, { x: 50, y: 200, width: 15, height: 15 }); rg.addOptionToPage('2', pg, { x: 80, y: 200, width: 15, height: 15 });
const dd = fm.createDropdown('과목'); dd.addOptions(['국어', '수학']); dd.addToPage(pg, { x: 50, y: 160, width: 100, height: 20 });
doc.addPage([400, 400]); const formPdf = new Uint8Array(await doc.save({ updateFieldAppearances: false }));
const radio = (await (await (await open(formPdf)).getPage(1)).getAnnotations()).filter((x) => x.radioButton).map((x) => x.buttonValue);
const vals = { 이름: '자람 kim', 짧은칸: '가나다라', 동의: true, 학년: radio[1], 과목: '수학' };
await ok('양식 채우기: 글·체크·라디오·목록', async () => {
  const b = await buildPdf([formPdf], [{ src: 0, page: 0, rot: 0 }, { src: 0, page: 1, rot: 0 }], { forms: { 0: vals }, font }), f = (await PDFDocument.load(b)).getForm();
  assert.equal(f.getTextField('이름').getText(), '자람 kim'); assert.equal(f.getTextField('짧은칸').getText(), '가나다'); assert.ok(f.getCheckBox('동의').isChecked()); assert.equal(f.getRadioGroup('학년').getSelected(), '2'); assert.deepEqual(f.getDropdown('과목').getSelected(), ['수학']);
  const l = await (await (await open(b)).getPage(1)).getAnnotations(); assert.equal(l.find((x) => x.fieldName === '이름').fieldValue, '자람 kim'); assert.ok(l.every((x) => x.hasAppearance));
});
await ok('고른 쪽만 떼어 내면 양식 값이 글로 남음', async () => {
  const warn = [], b = await buildPdf([formPdf], [{ src: 0, page: 0, rot: 0 }], { forms: { 0: vals }, font, apart: true, onWarn: (m) => warn.push(m) }), p = await (await open(b)).getPage(1);
  assert.deepEqual(warn, []); assert.equal((await p.getAnnotations()).length, 0); assert.ok((await p.getTextContent()).items.map((i) => i.str).join('').includes('자람 kim'));
});
await ok('쪽 차례가 그대로면 책갈피가 남음', async () => {
  const d = await PDFDocument.load(a); d.catalog.set(PDFName.of('Outlines'), d.context.register(d.context.obj({ Type: 'Outlines', Count: 0 })));
  const b = await buildPdf([new Uint8Array(await d.save())], one([])); assert.ok((await PDFDocument.load(b)).catalog.lookup(PDFName.of('Outlines')) instanceof PDFDict);
});
// 쪽마다 글·양식 칸·책갈피가 있고, 쪽 크기는 쪽 묶음에서 물려받는 네 쪽짜리
async function rich() {
  const d = await PDFDocument.create(), h = await d.embedFont('Helvetica'), c = d.context, N = (s) => PDFName.of(s), fm = d.getForm(), root = c.nextRef(), refs = [0, 1, 2, 3].map(() => c.nextRef()), S = (t) => PDFHexString.fromText(t);
  for (let i = 0; i < 4; i++) { const p = d.addPage([300 + i, 400]); p.drawText(`page-${i} secret-${i}`, { x: 20, y: 300, size: 12, font: h }); const f = fm.createTextField(`칸${i}`); f.setText(`val${i}`); f.addToPage(p, { x: 20, y: 200, width: 100, height: 20, font: h }); }
  const pg = d.getPages(), link = c.register(c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [20, 100, 80, 120], Dest: [pg[2].ref, 'Fit'] })); pg[3].node.Annots().push(link);
  // 0 › (1), 2, 3. 3은 이름 붙인 자리로
  c.assign(refs[0], c.obj({ Title: S('영'), Parent: root, Dest: [pg[0].ref, 'Fit'], Next: refs[2], First: refs[1], Last: refs[1], Count: 1 })); c.assign(refs[1], c.obj({ Title: S('일'), Parent: refs[0], Dest: [pg[1].ref, 'Fit'] }));
  c.assign(refs[2], c.obj({ Title: S('이'), Parent: root, A: { S: 'GoTo', D: [pg[2].ref, 'Fit'] }, Prev: refs[0], Next: refs[3] })); c.assign(refs[3], c.obj({ Title: S('삼'), Parent: root, Dest: S('셋'), Prev: refs[2] })); c.assign(root, c.obj({ Type: 'Outlines', First: refs[0], Last: refs[3], Count: 4 }));
  d.catalog.set(N('Outlines'), root); d.catalog.set(N('Names'), c.obj({ Dests: { Names: [S('둘'), [pg[2].ref, 'Fit'], S('셋'), [pg[3].ref, 'Fit']] } })); d.setTitle('제목'); await d.attach(new Uint8Array([1, 2, 3]), 'a.bin');
  return new Uint8Array(await d.save({ useObjectStreams: false }));
}
const at = (list) => list.map((page) => ({ src: 0, page, rot: 0 })), marksOf = async (b) => { const p = await open(b), out = []; const walk = async (l, d) => { for (const x of l || []) { const to = typeof x.dest === 'string' ? await p.getDestination(x.dest) : x.dest; out.push(`${'>'.repeat(d)}${x.title}:${to ? await p.getPageIndex(to[0]) : '-'}`); await walk(x.items, d + 1); } }; await walk(await p.getOutline(), 0); return out.join(' '); };
await ok('쪽 차례를 바꿔도 책갈피·양식·링크·붙인 파일이 남고, 책갈피는 옮긴 쪽을 가리킴', async () => {
  const src = await rich(), b = await buildPdf([src], at([3, 2, 1, 0]), { forms: { 0: { 칸1: '새 값' } }, font }), p = await open(b), d = await PDFDocument.load(b);
  assert.equal(await marksOf(src), '영:0 >일:1 이:2 삼:3'); assert.equal(await marksOf(b), '영:3 >일:2 이:1 삼:0'); assert.deepEqual(d.getPages().map((x) => x.getWidth()), [303, 302, 301, 300]);
  assert.deepEqual(d.getForm().getFields().map((f) => `${f.getName()}=${f.getText()}`), ['칸0=val0', '칸1=새 값', '칸2=val2', '칸3=val3']); assert.ok((await (await p.getPage(4)).getAnnotations()).some((x) => x.fieldName === '칸0'));
  const l = (await (await p.getPage(1)).getAnnotations()).find((x) => x.subtype === 'Link'); assert.equal(await p.getPageIndex(l.dest[0]), 1); assert.ok((await p.getAttachments()).size ?? Object.keys(await p.getAttachments()).length); assert.equal(d.getTitle(), '제목');
});
await ok('고치지 않은 PDF는 다른 이름으로 저장해도 바이트가 그대로라 전자 서명이 산다', async () => {
  const { registerHooks } = await import('node:module'); registerHooks({ load: (u, c, next) => (/\.(ttf|otf|woff2?|css)$/.test(u) ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(u, c)), resolve: (id, c, next) => (id === './pdfjs.js' ? { url: 'data:text/javascript,export const pdfjs = globalThis.pdfjsForTest', shortCircuit: true } : id.includes('?') ? { url: 'data:text/javascript,export default ""', shortCircuit: true } : next(id, c)) });
  globalThis.pdfjsForTest = pdfjs; const src = await rich(), { PdfAdapter } = await import('../src/pdf-doc.js'), x = await PdfAdapter.open(src.slice(), 'a.pdf'); assert.deepEqual(await x.export('pdf'), src); x.rotate([0], 90); assert.notDeepEqual(await x.export('pdf'), src); x.undo(); assert.deepEqual(await x.export('pdf'), src); assert.equal(x.dirty, false); x.dispose();
});
await ok('지운 쪽은 내용·양식 칸·책갈피까지 파일에서 없어지고 나머지는 남음', async () => {
  const src = await rich(), b = await buildPdf([src], at([3, 1])), d = await PDFDocument.load(b), p = await open(b); assert.equal(await marksOf(b), '영:- >일:1 삼:0'); assert.deepEqual(d.getForm().getFields().map((f) => f.getName()), ['칸1', '칸3']);
  let text = ''; for (const [, o] of d.context.enumerateIndirectObjects()) text += o instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(o).decode()).toString('latin1') : o.toString(); const hex = (s) => Buffer.from(s).toString('hex').toUpperCase();
  for (const i of [0, 2]) assert.ok(!text.includes(hex(`page-${i}`)) && !text.includes(`page-${i}`), `${i}쪽의 글`); assert.ok(text.includes(hex('page-1')) || text.includes('page-1')); assert.ok(b.length < src.length); assert.equal((await p.getPageLabels()), null);
  assert.equal(await marksOf(await buildPdf([src], at([0]))), '영:0'); assert.equal(await marksOf(await buildPdf([src], at([2]))), '이:0');
});
await ok('다른 PDF의 쪽을 끼우거나 같은 쪽을 두 번 넣어도 연 파일의 것은 남음', async () => {
  const src = await rich(), b = await buildPdf([src, src], [...at([0]), { src: 1, page: 2, rot: 90 }, ...at([1, 2, 3, 0])]), d = await PDFDocument.load(b); assert.equal(await marksOf(b), '영:0 >일:2 이:3 삼:4'); assert.equal(d.getPageCount(), 6); assert.equal(d.getPage(1).getRotation().angle, 90);
  assert.equal(d.getForm().getFields().length, 4); const p = await open(b); assert.ok((await (await p.getPage(2)).getTextContent()).items.map((i) => i.str).join('').includes('val2'), '끼운 쪽의 양식은 글로');
});
await ok('줄여 넣은 글꼴의 글자 윤곽이 원래 글꼴과 같음', async () => {
  const { embedFont } = await import('../src/pdf/embed-font.js'), kit = (await import('@pdf-lib/fontkit')).default, text = '체험 학습 신청서 자람이는 다음과 같이 도담 뷁 (1/3) 가각간갇갈';
  const d = await PDFDocument.create(), f = await embedFont(d, ttf), p = d.addPage([600, 200]); p.drawText(text, { x: 10, y: 100, size: 20, font: f }); await d.save();
  const obj = d.context.lookup(d.context.lookup(d.context.lookup(f.ref).get(PDFName.of('DescendantFonts'))).lookup(0).get(PDFName.of('FontDescriptor'))).lookup(PDFName.of('FontFile2')), sub = kit.create(decodePDFRawStream(obj).decode()), whole = kit.create(ttf);
  const run = whole.layout(text).glyphs, seen = []; for (const g of run) if (!seen.includes(g.id)) seen.push(g.id);
  let i = 0; for (const id of seen) { for (let g = i + 1; ; g++) { assert.ok(g < sub.numGlyphs, `${id}번 글자가 빠짐`); if (sub.getGlyph(g).path.toSVG() === whole.getGlyph(id).path.toSVG()) { i = g; break; } } }
});
// 셈
await ok('돌린 쪽에서도 글이 똑바로 보이는 방향', () => {
  const t = frame({ x: 0, y: 0, rot: 90 }); assert.deepEqual(apply(t, 1, 0).map(Math.round), [0, 1]); assert.deepEqual(apply(t, 0, 1).map(Math.round), [-1, 0]);
});
await ok('옮기기·닿기·줄 다듬기', () => {
  const m = shift(all[4], 10, 5); assert.deepEqual(m.paths[1], [100, 95]); assert.deepEqual(all[4].paths[1], [90, 90]);
  assert.ok(touches(all[4], 55, 60, null, 2)); assert.ok(!touches(all[4], 55, 45, null, 2)); assert.deepEqual(pageBox(all[7]), [100, 270, 160, 300]);
  assert.deepEqual(thin([0, 0, 1, 0.01, 2, 0, 3, 5]), [0, 0, 2, 0, 3, 5]); assert.equal(smooth([1, 1]).curves.length, 1);
});
const w = (s) => s.length, item = (str, x, y, more = {}) => ({ str, transform: [10, 0, 0, 10, x, y], width: str.length * 10, height: 10, fontName: 'f', hasEOL: false, ...more });
await ok('찾기: 조각을 넘어서, 줄이 바뀐 곳도, 자리는 한 네모로', () => {
  const l = pieces({ items: [item('나는 자', 0, 100), item('람이', 40, 100, { hasEOL: true }), item('학교에 간다', 0, 80)], styles: {} });
  assert.equal(flat(l).s, '나는 자람이\n학교에 간다');
  const h = findIn(l, { q: '자람이 학교' }, 10, w); assert.equal(h.length, 1); assert.equal(h[0].quads.length, 2); assert.deepEqual([h[0].quads[0][0], h[0].quads[0][2]], [30, 60]);
  assert.equal(findIn(l, { q: '자람', word: true }, 10, w).length, 0); assert.equal(findIn(l, { q: '자 람', spaces: true }, 10, w).length, 1);
});
await ok('형광펜 네모 잇기: 한 줄은 하나로, 다른 줄은 따로', () => {
  const q = (x, y) => quadOf({ s: 'ab', x, y, ux: 1, uy: 0, vx: 0, vy: 1, size: 10, w: 20 }, 0, 2, w); assert.equal(joinQuads([q(0, 0), q(23, 0), q(0, 20)]).length, 2); assert.equal(joinQuads([q(0, 0), q(200, 0)]).length, 2);
});
await ok('되돌리기: 표시와 양식 값, 저장한 때의 모습', () => {
  const L = new PageList(); L.entries = [{ src: 0, page: 0, rot: 0 }]; L.dirty = false;
  L.patch(new Map([[0, { marks: [all[0]] }]])); L.change(() => { L.forms = { 0: { 이름: '도담' } }; }); assert.ok(L.dirty);
  L.undo(); assert.deepEqual(L.forms, {}); assert.equal(L.entries[0].marks.length, 1); L.undo(); assert.equal(L.entries[0].marks, undefined); assert.equal(L.dirty, false); L.redo(); L.redo(); assert.equal(L.forms[0].이름, '도담');
  L.patch(new Map([[0, { marks: [] }]])); assert.ok(!('marks' in L.entries[0]));
});
console.log(`PDF 표시 시험 ${n}개 통과`);
