// PDF → HWP(고치기 쉽게) 시험: 여기서 만든 PDF의 문단·표·쪽 번호·두 단이 진짜 문단과 표로 되살아나는지 본다.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { initSync, HwpDocument } from '@rhwp/core';
import { pdfToHwpx } from '../src/convert/pdf-to-hwp/index.js';
import { measurer } from '../src/convert/pdf-to-hwp/measure.js';
import { blankBytes } from '../src/sample-content.js';
import { readZip } from '../src/tools/zip.js';

globalThis.measureTextWidth ||= (font, text) => { const px = Number(/([\d.]+)px/.exec(font)?.[1] || 10); let w = 0; for (const c of text) w += /[\u1100-\uffdc]/.test(c) ? 1 : 0.5; return w * px; };
initSync({ module: fs.readFileSync(new URL('../node_modules/@rhwp/core/rhwp_bg.wasm', import.meta.url)) });
const blank = blankBytes(HwpDocument, 'hwpx');

async function convert(make, opts = {}) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  await make(doc, font, bold);
  const base = new URL('../node_modules/pdfjs-dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const pdf = await pdfjs.getDocument({ data: await doc.save(), verbosity: 0, standardFontDataUrl: `${base}standard_fonts/`, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, fontExtraProperties: true }).promise;
  const r = await pdfToHwpx(pdf, pdfjs.OPS, { blank, measure: measurer(HwpDocument), ...opts }); await pdf.loadingTask.destroy();
  const xml = (await readZip(r.bytes)).filter((f) => /section\d+\.xml/.test(f.name)).map((f) => new TextDecoder().decode(f.data)).join('');
  const hwp = new HwpDocument(r.bytes);
  const paras = Array.from({ length: hwp.getParagraphCount(0) }, (_, i) => hwp.getTextRange(0, i, 0, hwp.getParagraphLength(0, i)));
  return { r, xml, hwp, paras };
}
const wrap = (font, text, size, width) => { const out = []; let l = ''; for (const w of text.split(' ')) { const t = l ? `${l} ${w}` : w; if (font.widthOfTextAtSize(t, size) > width) { out.push(l); l = w; } else l = t; } return [...out, l]; };
const A = 'The quick brown fox jumps over the lazy dog while the band plays on and everybody in the town square claps along until the lamps go out one by one.';
const B = 'A second paragraph follows the first one and it also has to come back as one paragraph that can be edited without fixing every single line by hand.';

{
  const { hwp, paras, xml } = await convert((doc, font, bold) => {
    const p = doc.addPage([595, 842]); let y = 760;
    p.drawText('Report of the day', { x: 200, y, size: 20, font: bold, color: rgb(1, 0, 0) }); y -= 40;
    for (const t of [A, B]) { for (const l of wrap(font, t, 11, 450)) { p.drawText(l, { x: 72, y, size: 11, font }); y -= 18; } y -= 12; }
  });
  assert.ok(paras.includes(A), '첫 문단이 하나로 이어진다'); assert.ok(paras.includes(B), '둘째 문단이 하나로 이어진다');
  assert.equal(hwp.pageCount(), 1); assert.ok(!/<hp:rect|<hp:tbl/.test(xml), '글상자나 표로 만들지 않는다');
  console.log('  ✓ 여러 줄을 문단 하나로');
}
{
  const { xml, hwp } = await convert((doc, font) => {
    const p = doc.addPage([595, 842]), xs = [72, 200, 330, 460], ys = [700, 670, 640, 610], line = (a, b, c, d) => p.drawLine({ start: { x: a, y: b }, end: { x: c, y: d }, thickness: 0.7 });
    ys.forEach((y, i) => line(i === 1 ? 72 : 72, y, 460, y)); xs.forEach((x, i) => line(x, i === 1 ? 670 : 700, x, 610)); // 첫 줄 왼쪽 두 칸은 합친 칸
    [['Name', 90, 680], ['Score', 350, 680], ['a1', 90, 650], ['b1', 220, 650], ['c1', 350, 650], ['a2', 90, 620], ['b2', 220, 620], ['c2', 350, 620]].forEach(([t, x, y]) => p.drawText(t, { x, y, size: 11, font }));
  });
  const m = /rowCnt="(\d+)" colCnt="(\d+)"/.exec(xml); assert.deepEqual([m[1], m[2]], ['3', '3']);
  assert.equal((xml.match(/<hp:tc /g) || []).length, 8); assert.ok(/colSpan="2"/.test(xml), '합친 칸');
  const again = new HwpDocument(hwp.exportHwp()); assert.equal(again.pageCount(), 1); again.free();
  console.log('  ✓ 선 있는 표와 합친 칸, HWP로 저장해 다시 열기');
}
{
  // 신청서처럼 옆이 트인 같은 폭의 표가 글 없는 얇은 줄을 사이에 두고 이어지면 표 하나, 옆이 막힌 표나 사이에 글이 있으면 따로다
  const make = (shut, text, word) => (doc, font) => {
    doc.setProducer(word ? 'Word' : 'Hancom PDF'); const p = doc.addPage([595, 842]), line = (a, b, c, d) => p.drawLine({ start: { x: a, y: b }, end: { x: c, y: d }, thickness: 0.7 });
    for (const [top, bottom, mid] of [[700, 640, 200], [text ? 600 : 630, text ? 540 : 570, 300]]) {
      for (const y of [top, (top + bottom) / 2, bottom]) line(72, y, 460, y);
      for (const x of shut ? [72, mid, 460] : [mid]) line(x, top, x, bottom);
      for (const [x, y] of [[90, top - 20], [mid + 20, top - 20], [90, bottom + 10], [mid + 20, bottom + 10]]) p.drawText(`t${x}`, { x, y, size: 11, font });
    }
    if (text) p.drawText('Between', { x: 90, y: 615, size: 11, font });
  };
  const shapes = async (...a) => [...(await convert(make(...a))).xml.matchAll(/rowCnt="(\d+)" colCnt="(\d+)"/g)].map((m) => `${m[1]}x${m[2]}`);
  assert.deepEqual(await shapes(false, false), ['5x3']); assert.deepEqual(await shapes(false, true), ['2x2', '2x2']); assert.deepEqual(await shapes(true, false), ['2x2', '2x2']);
  assert.deepEqual(await shapes(false, false, true), ['2x2', '2x2'], '한글이 만들지 않은 PDF는 잇지 않는다');
  console.log('  ✓ 빈 줄로 나뉜 서식 표는 하나로, 다른 표는 따로');
}
for (const turn of [90, 180, 270]) {
  // 글이 누운 쪽(돌려 스캔한 쪽)은 바로 세워 바꾼다
  const { paras, hwp } = await convert((doc, font) => {
    const p = doc.addPage([595, 842]); p.setRotation(degrees(turn)); let y = 760;
    for (const t of [A, B]) { for (const l of wrap(font, t, 11, 450)) { p.drawText(l, { x: 72, y, size: 11, font }); y -= 18; } y -= 12; }
  });
  assert.ok(paras.includes(A) && paras.includes(B), `${turn}도 누운 쪽`); assert.equal(hwp.pageCount(), 1); const g = JSON.parse(hwp.getPageInfo(0)); assert.ok(g.height > g.width, '세로 쪽'); hwp.free();
}
console.log('  ✓ 옆으로 눕거나 뒤집힌 쪽');
{
  const { xml, hwp } = await convert((doc, font) => { for (let i = 1; i <= 3; i++) { const p = doc.addPage([595, 842]); p.drawText(`Body of page ${i}`, { x: 72, y: 700, size: 11, font }); p.drawText(`- ${i} -`, { x: 288, y: 40, size: 10, font }); } });
  assert.ok(/<hp:pageNum pos="BOTTOM_CENTER"/.test(xml), '쪽 번호로 되살린다'); assert.ok(!/- 2 -/.test(xml), '쪽 번호 글은 본문에서 뺀다'); assert.equal(hwp.pageCount(), 3);
  console.log('  ✓ 쪽 번호와 쪽 나눔');
}
{
  const { xml } = await convert((doc, font) => {
    const p = doc.addPage([595, 842]);
    [72, 310].forEach((x, k) => { let y = 760; for (let n = 0; n < 4; n++) { for (const l of wrap(font, k ? B : A, 10, 210)) { p.drawText(l, { x, y, size: 10, font }); y -= 15; } y -= 8; } });
  });
  assert.ok(/colCount="2"/.test(xml), '두 단'); assert.ok(xml.indexOf('quick brown') < xml.indexOf('second paragraph') && xml.lastIndexOf('quick brown') < xml.indexOf('second paragraph'), '왼쪽 단을 다 읽고 오른쪽 단');
  console.log('  ✓ 두 단으로 짠 글의 차례');
}
{
  const C = 'The third column closes the page and it should come after the other two columns no matter how the lines happen to sit next to each other.';
  const { xml, hwp } = await convert((doc, font) => {
    const p = doc.addPage([842, 595]); p.drawText('A heading that runs across the whole width of the page above every single one of the columns below it', { x: 60, y: 540, size: 13, font });
    [60, 310, 560].forEach((x, k) => { let y = 500; for (let n = 0; n < 3; n++) { for (const l of wrap(font, [A, B, C][k], 10, 222)) { p.drawText(l, { x, y, size: 10, font }); y -= 15; } y -= 8; } });
  });
  assert.ok(/colCount="3"/.test(xml), '세 단'); assert.ok(xml.indexOf('heading that') < xml.indexOf('quick brown') && xml.lastIndexOf('quick brown') < xml.indexOf('second paragraph') && xml.lastIndexOf('second paragraph') < xml.indexOf('third column'), '왼쪽 단부터 차례로'); assert.equal(hwp.pageCount(), 1);
  console.log('  ✓ 세 단으로 짠 글의 차례');
}
{
  const make = (first) => (doc, font) => {
    const p = doc.addPage([595, 842]); let y = 760; for (const l of wrap(font, A, 11, 450)) { p.drawText(l, { x: 72, y, size: 11, font }); y -= 18; }
    const x = 72 + font.widthOfTextAtSize('A body line with a note', 11); p.drawText('A body line with a note', { x: 72, y: 600, size: 11, font }); p.drawText(String(first), { x, y: 604, size: 6, font });
    p.drawLine({ start: { x: 72, y: 120 }, end: { x: 216, y: 120 }, thickness: 0.7 }); p.drawText(String(first), { x: 72, y: 104, size: 6, font }); p.drawText('The note text lives down here.', { x: 78, y: 100, size: 9, font });
  };
  const one = await convert(make(1)); assert.equal(one.r.stats.footnotes, 1); assert.match(one.xml, /with a note<\/hp:t>.*?<hp:footNote [\s\S]*?numType="FOOTNOTE"[\s\S]*?The note text lives down here\.[\s\S]*?<\/hp:footNote>/s); assert.equal(one.hwp.pageCount(), 1);
  assert.equal((await convert(make(4))).r.stats.footnotes, 0, '번호가 1부터가 아니면 글로 둔다');
  console.log('  ✓ 쪽 아래 글을 각주로');
}
{
  const { dingbat } = await import('../src/convert/pdf-to-hwp/read.js');
  assert.equal(dingbat('è'), '\uf0e8'); assert.equal(dingbat('Ÿ'), '\uf09f'); assert.equal(dingbat('가'), '가'); assert.equal(dingbat(' '), ' ');
  const { findTables } = await import('../src/convert/pdf-to-hwp/grid.js');
  const clip = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 }), page = (clips) => ({ w: 595, h: 842, lines: [], fills: [], clips }), at = (cl) => (t) => cl.filter((c) => (c.x0 + c.x1) / 2 > t.x0 && (c.x0 + c.x1) / 2 < t.x1 && (c.y0 + c.y1) / 2 > t.y0 && (c.y0 + c.y1) / 2 < t.y1).length;
  const find = (cl) => findTables(page(cl), { useClips: true, textAt: at(cl) }).tables.map((t) => `${t.rows}x${t.cols}`);
  const head = [clip(60, 60, 200, 90), clip(200, 60, 400, 90), clip(400, 60, 535, 90)];
  assert.deepEqual(find([...head, clip(260, 89.7, 300, 110), clip(300, 89.7, 534, 110)]), ['1x3', '1x2'], '조금 겹치고 옆선이 다르면 다른 표');
  assert.deepEqual(find([...head, clip(60, 90, 200, 120), clip(200, 90, 535, 120)]), ['2x3'], '맞닿은 줄은 한 표');
  assert.deepEqual(find([clip(60, 60, 200, 90), clip(200, 60, 535, 90), clip(60, 400, 300, 430), clip(300, 400, 535, 430)]), ['3x3'], '옆선이 꼭 맞고 사이에 글이 없으면 멀어도 한 표');
  console.log('  ✓ 그림 글꼴, 붙은 표 가르기, 빈칸 너머 잇기');
}
{
  const { hwp, r } = await convert((doc) => { doc.addPage([595, 842]); });
  assert.equal(hwp.pageCount(), 1); assert.equal(r.pages, 1);
  console.log('  ✓ 빈 쪽');
}
console.log('PDF → HWP 시험 9개 통과');
