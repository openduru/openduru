// 워드 ↔ 한글에서 선·도형·글상자와 폭이 다른 단이 옮겨지는지
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initSync, HwpDocument } from '@rhwp/core';
import { blankBytes } from '../src/sample-content.js';
import { readDocx } from '../src/convert/doc/read-docx.js';
import { readHwpx } from '../src/convert/doc/read-hwpx.js';
import { writeDocx } from '../src/convert/doc/write-docx.js';
import { writeHwpx } from '../src/convert/doc/write-hwpx.js';
import { shapeSvg, turn } from '../src/convert/doc/shapes.js';
import { parseXml } from '../src/convert/doc/xml.js';
import { readZip, writeZip } from '../src/tools/zip.js';

globalThis.measureTextWidth ||= (font, text) => { const px = Number(/([\d.]+)px/.exec(font)?.[1] || 10); let w = 0; for (const c of text) w += /[\u1100-\uffdc]/.test(c) ? 1 : 0.5; return w * px; };
initSync({ module: fs.readFileSync(new URL('../node_modules/@rhwp/core/rhwp_bg.wasm', import.meta.url)) });
const blank = blankBytes(HwpDocument, 'hwpx'), enc = new TextEncoder(), dec = new TextDecoder(), REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const near = (a, b, d = 0.6) => assert.ok(Math.abs(a - b) <= d, `${a} ≠ ${b}`), E = (v) => Math.round(v * 12700);
async function docx(body, sect = '') {
  return readDocx(await writeZip(Object.entries({
    '[Content_Types].xml': '<Types/>', '_rels/.rels': `<Relationships><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<w:document><w:body>${body}<w:sectPr>${sect}<w:pgSz w:w="12000" w:h="16000"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440" w:header="720" w:footer="720"/></w:sectPr></w:body></w:document>`,
  }).map(([name, s]) => ({ name, data: enc.encode(s) }))));
}
const anchor = (w, h, x, y, wsp) => `<w:p><w:r><w:drawing><wp:anchor behindDoc="0"><wp:positionH relativeFrom="page"><wp:posOffset>${E(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${E(y)}</wp:posOffset></wp:positionV><wp:extent cx="${E(w)}" cy="${E(h)}"/><wp:wrapNone/><wp:docPr id="1" name="x"/><a:graphic><a:graphicData><wps:wsp>${wsp}</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r><w:r><w:t>글</w:t></w:r></w:p>`;
const geom = (prst, more = '', xf = '') => `<wps:spPr><a:xfrm${xf}/><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${more}</wps:spPr>`, RED = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>';
const draws = (d) => d.sections.flatMap((s) => s.blocks).flatMap((b) => (b.runs || []).filter((r) => r.draw).map((r) => r.draw)), boxes = (d) => d.sections.flatMap((s) => s.blocks).filter((b) => b.box);
const text = (d) => d.sections.flatMap((s) => s.blocks).filter((b) => b.t === 'p').map((b) => b.runs.map((r) => r.text || '').join('')).join('');

test('워드의 선·네모·타원·화살표가 한글을 거쳐 워드로 돌아온다', async () => {
  const d = await docx(anchor(100, 0, 50, 60, geom('line', `<a:ln w="25400">${RED}<a:prstDash val="dash"/><a:tailEnd type="triangle"/></a:ln>`)) + anchor(80, 40, 50, 100, geom('roundRect', `${RED}<a:ln><a:noFill/></a:ln>`)) + anchor(60, 60, 50, 200, geom('ellipse', `<a:noFill/><a:ln w="12700">${RED}</a:ln>`)) + anchor(60, 30, 50, 300, geom('rightArrow', `${RED}<a:ln w="12700">${RED}</a:ln>`)));
  const check = (x) => { const [l, r, o, a] = draws(x); assert.deepEqual([l, r, o, a].map((s) => s.kind), ['line', 'rect', 'ellipse', 'poly']); near(l.line.w, 2); assert.ok(l.line.dash); assert.equal(l.line.tail, 'arrow'); assert.equal(l.line.color, '#FF0000'); assert.equal(r.line, null); assert.equal(r.fill, '#FF0000'); assert.ok(r.round > 10); assert.equal(o.fill, null); assert.equal(a.points.length, 7); near(l.float.x, 50); near(l.float.y, 60); near(r.w, 80); near(r.h, 40); };
  check(d); assert.equal(d.lost.map.size, 0); const h = await readHwpx(await writeHwpx(d, blank)); check(h); const w = await readDocx(await writeDocx(h)); check(w); assert.equal(text(w), '글글글글');
});
test('뒤집은 선과 돌린 도형은 점의 자리로', async () => {
  const [l] = draws(await docx(anchor(100, 50, 0, 0, geom('line', `<a:ln>${RED}</a:ln>`, ' flipV="1"')))); assert.deepEqual(l.points, [[0, 50], [100, 0]]);
  const t = turn({ kind: 'rect', w: 100, h: 20 }, 90); assert.deepEqual([t.w, t.h, t.dx, t.dy], [20, 100, 40, -40]);
  const s = turn({ kind: 'rect', w: 100, h: 100 }, 45); assert.equal(s.kind, 'poly'); near(s.w, 141.4); near(s.dx, -20.7);
});
test('옛 방식(VML)의 선과 도형', async () => {
  const v = (x) => `<w:p><w:r><w:pict>${x}</w:pict></w:r></w:p>`, d = await docx(v('<v:line style="position:absolute" from="10pt,20pt" to="110pt,20pt" strokecolor="red" strokeweight="1.5pt"/>') + v('<v:oval style="position:absolute;margin-left:5pt;margin-top:6pt;width:30pt;height:20pt" filled="f"/>') + v('<v:shape style="position:absolute;margin-left:0;margin-top:0;width:20pt;height:20pt" coordsize="100,100" path="m0,0l100,50,0,100xe" fillcolor="#0f0"/>'));
  const [l, o, p] = draws(d); near(l.w, 100); near(l.float.x, 10); near(l.float.y, 20); assert.equal(l.line.color, '#FF0000'); assert.equal(o.kind, 'ellipse'); assert.equal(o.fill, null); assert.deepEqual(p.points, [[0, 0], [20, 10], [0, 20]]); assert.ok(p.closed); assert.equal(p.fill, '#00FF00');
});
test('글상자는 두 쪽 모두에서 진짜 글상자로', async () => {
  const d = await docx(anchor(120, 60, 70, 80, `${geom('roundRect', `${RED}<a:ln w="12700">${RED}</a:ln>`)}<wps:txbx><w:txbxContent><w:p><w:r><w:t>상자 속</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr anchor="ctr" lIns="0"/>`));
  const check = (x) => { const [b] = boxes(x), c = b.cells[0]; near(b.widths[0], 120); near(b.heights[0], 60); assert.ok(b.round > 10); assert.equal(c.fill, '#FF0000'); assert.equal(c.valign, 'center'); near(c.margin.l, 0); near(b.float.x, 70); assert.equal(c.blocks[0].runs[0].text, '상자 속'); assert.equal(text(x), '글'); };
  check(d); const bytes = await writeHwpx(d, blank), xml = dec.decode((await readZip(bytes)).find((f) => f.name === 'Contents/section0.xml').data); assert.match(xml, /<hp:rect [\s\S]*<hp:drawText/); assert.doesNotMatch(xml, /<hp:tbl /);
  const eng = new HwpDocument(bytes); assert.equal(eng.pageCount(), 1); assert.match(eng.renderPageSvg(0).replace(/<[^>]*>|\s/g, ''), /상자속/); eng.free();
  const h = await readHwpx(bytes); check(h); const out = await writeDocx(h), doc = dec.decode((await readZip(out)).find((f) => f.name === 'word/document.xml').data); assert.match(doc, /<wps:txbx>/); parseXml(enc.encode(doc)); check(await readDocx(out));
});
test('글상자 안에 띄운 도형이 있으면 워드에는 한 칸 표로', async () => {
  const d = await docx(anchor(20, 20, 0, 0, geom('ellipse', RED))), inner = d.sections[0].blocks, box = { t: 'table', box: true, widths: [100], heights: [50], split: false, cells: [{ row: 0, col: 0, rs: 1, cs: 1, valign: 'top', margin: { l: 0, r: 0, t: 0, b: 0 }, blocks: inner }] };
  const doc = dec.decode((await readZip(await writeDocx({ ...d, sections: [{ ...d.sections[0], blocks: [box] }] }))).find((f) => f.name === 'word/document.xml').data); assert.match(doc, /<w:tbl>/); assert.doesNotMatch(doc, /<wps:txbx>/);
});
test('폭이 서로 다른 세 단', async () => {
  const d = await docx('<w:p><w:r><w:t>글</w:t></w:r></w:p>', '<w:cols w:num="3" w:equalWidth="0"><w:col w:w="2000" w:space="500"/><w:col w:w="3000" w:space="620"/><w:col w:w="3000"/></w:cols>');
  const check = (x) => { const c = x.sections[0].cols; assert.equal(c.n, 3); [100, 25, 150, 31, 150].forEach((v, i) => near(c.share[i], v, 1)); };
  check(d); const h = await readHwpx(await writeHwpx(d, blank)); check(h); check(await readDocx(await writeDocx(h)));
});
test('웹 문서에는 SVG로', () => { assert.match(shapeSvg({ kind: 'line', w: 10, h: 0, points: [[0, 0], [10, 0]], line: { w: 1, color: '#000000' } }), /<polyline points="0,0 10,0"/); });
test('글맵시가 줄바꿈까지 두 쪽을 오간다', async () => {
  const d = await docx('<w:p><w:r><w:pict><v:shape type="#_x0000_t136" style="position:absolute;margin-left:10pt;margin-top:20pt;width:150pt;height:60pt" fillcolor="#1f5fa8" stroked="f"><v:textpath style="font-family:&quot;돋움&quot;;font-weight:bold" string="자람&#xa;도담"/></v:shape></w:pict></w:r><w:r><w:t>글</w:t></w:r></w:p>');
  const check = (x) => { const { art } = x.sections[0].blocks[0].runs.find((r) => r.art); assert.equal(art.text, '자람\n도담'); assert.equal(art.font, '돋움'); assert.ok(art.bold); assert.equal(art.fill, '#1F5FA8'); assert.equal(art.line, null); near(art.w, 150); near(art.h, 60); near(art.float.y, 20); assert.equal(text(x), '글'); assert.equal(x.lost.list.length, 0); };
  check(d); const bytes = await writeHwpx(d, blank), eng = new HwpDocument(bytes); eng.renderPageSvg(0); assert.equal(JSON.parse(JSON.parse(eng.getMissingTextArts())[0]).text, '자람\r도담'); eng.free(); const h = await readHwpx(bytes); check(h); check(await readDocx(await writeDocx(h)));
});
