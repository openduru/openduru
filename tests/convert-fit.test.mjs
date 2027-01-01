// 워드 → 한글에서 줄 높이·간격·표 줄 높이·첫 쪽 머리말을 워드의 규칙대로 옮기는지
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initSync, HwpDocument } from '@rhwp/core';
import { blankBytes } from '../src/sample-content.js';
import { readDocx } from '../src/convert/doc/read-docx.js';
import { writeHwpx } from '../src/convert/doc/write-hwpx.js';
import { lineHeight, standIns } from '../src/convert/doc/line-height.js';
import { parseXml } from '../src/convert/doc/xml.js';
import { readZip, writeZip } from '../src/tools/zip.js';

globalThis.measureTextWidth ||= (font, text) => { const px = Number(/([\d.]+)px/.exec(font)?.[1] || 10); let w = 0; for (const c of text) w += /[\u1100-\uffdc]/.test(c) ? 1 : 0.5; return w * px; };
initSync({ module: fs.readFileSync(new URL('../node_modules/@rhwp/core/rhwp_bg.wasm', import.meta.url)) });
const blank = blankBytes(HwpDocument, 'hwpx'), enc = new TextEncoder(), dec = new TextDecoder();
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const STYLES = '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="맑은 고딕"/><w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="li"><w:basedOn w:val="a"/><w:pPr><w:ind w:leftChars="400" w:left="700"/></w:pPr></w:style>';
async function docx(body, { sect = '', parts = {}, numbering = '' } = {}) {
  const files = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    '_rels/.rels': `<Relationships><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<Relationships><Relationship Id="s" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="n" Type="${REL}/numbering" Target="numbering.xml"/>${Object.keys(parts).map((k) => `<Relationship Id="${k}" Type="${REL}/${k.replace(/\d/, '')}" Target="${k}.xml"/>`).join('')}</Relationships>`,
    'word/styles.xml': `<w:styles ${NS}>${STYLES}</w:styles>`, 'word/numbering.xml': `<w:numbering ${NS}>${numbering}</w:numbering>`,
    'word/document.xml': `<w:document ${NS}><w:body>${body}<w:sectPr>${sect}<w:pgSz w:w="12000" w:h="16000"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440" w:header="720" w:footer="720"/></w:sectPr></w:body></w:document>`,
    ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [`word/${k}.xml`, v])),
  };
  return readDocx(await writeZip(Object.entries(files).map(([name, s]) => ({ name, data: enc.encode(s) }))));
}
const para = (text, ppr = '', rpr = '') => `<w:p><w:pPr>${ppr}</w:pPr>${text ? `<w:r><w:rPr>${rpr}</w:rPr><w:t>${text}</w:t></w:r>` : ''}</w:p>`, near = (a, b, d = 0.6) => assert.ok(Math.abs(a - b) <= d, `${a} ≠ ${b}`);

test('글꼴마다 다른 한 줄 높이', () => {
  assert.deepEqual([lineHeight('Arial', 0), lineHeight('맑은 고딕', 1), lineHeight('MS Mincho', 1)], [1.15, 1.73, 1.73]);
  const stand = standIns(parseXml(`<w:fonts ${NS}><w:font w:name="없는 글꼴"><w:charset w:val="81"/><w:family w:val="roman"/></w:font></w:fonts>`)); assert.ok(lineHeight('없는 글꼴', 1, stand) > 1);
});
test('앞 문단의 뒤 간격과 다음 문단의 앞 간격은 큰 쪽만', async () => {
  const d = await docx(para('가', '<w:spacing w:after="200"/>') + para('나', '<w:spacing w:before="300"/>') + para('다', '<w:spacing w:before="100"/>')), b = d.sections[0].blocks;
  near(b[0].shape.after + b[1].shape.before, 15); near(b[1].shape.after + b[2].shape.before, 5);
});
test("'적어도 몇 pt'가 글보다 작으면 글의 높이", async () => {
  const d = await docx(para('Large', '<w:spacing w:line="20" w:lineRule="atLeast"/>') + para('Large', '<w:spacing w:line="800" w:lineRule="atLeast"/>')), b = d.sections[0].blocks;
  assert.equal(b[0].shape.line.pt, undefined); near(b[0].shape.line.pct, 115, 2); near(b[1].shape.line.pt, 40);
});
test('글자 단위의 0만 적힌 들여쓰기는 번호의 길이를 지우지 않는다', async () => {
  const numbering = '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="760" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
  const d = await docx(para('가', '<w:pStyle w:val="li"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:ind w:leftChars="0"/>') + para('나', '<w:pStyle w:val="li"/><w:ind w:leftChars="0"/>') + para('다', '<w:pStyle w:val="li"/>') + para('라', '<w:pStyle w:val="li"/><w:ind w:leftChars="0" w:left="0"/>'), { numbering }), b = d.sections[0].blocks;
  [38, 35, 40, 0].forEach((v, i) => near(b[i].shape.left, v));
});
test('표의 줄 높이에는 칸 여백과 윗선이 더해지고, 표 뒤의 빈 문단은 자리가 없다', async () => {
  const tbl = (inner, h) => `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="8"/><w:bottom w:val="single" w:sz="8"/><w:insideH w:val="single" w:sz="8"/></w:tblBorders><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>${`<w:tr><w:trPr><w:trHeight w:val="${h}"/></w:trPr><w:tc><w:tcPr/>${inner}</w:tc></w:tr>`.repeat(2)}</w:tbl>`;
  const d = await docx(tbl(para('가'), 1000)), t = d.sections[0].blocks.find((b) => b.t === 'table'); near(t.heights[0], 56, 0.1); near(t.heights[1], 57, 0.1);
  const n = (await docx(tbl(tbl(para('가'), 600) + para(''), 200))).sections[0].blocks.find((b) => b.t === 'table').cells[0].blocks; assert.equal(n[0].t, 'table'); assert.deepEqual(n[1].shape.line, { pt: 1, exact: true });
});
test('첫 쪽만 다른 머리말은 첫 쪽에만 놓이고, 둘째 쪽부터는 제 머리말이 나온다', async () => {
  const hd = (t) => `<w:hdr ${NS}>${para(t)}</w:hdr>`, tall = `<w:hdr ${NS}>${para('첫쪽머리') + para('').repeat(8)}</w:hdr>`;
  const d = await docx(para('본문') + para('둘째 쪽', '<w:pageBreakBefore/>'), { sect: '<w:headerReference w:type="default" r:id="header1"/><w:headerReference w:type="first" r:id="header2"/><w:titlePg/>', parts: { header1: hd('보통머리'), header2: tall } });
  near(d.sections[0].page.top, 72); const bytes = await writeHwpx(d, blank), x = (await readZip(bytes)).filter((z) => /section0\.xml/.test(z.name)).map((z) => dec.decode(z.data)).join(''); assert.match(x, /hideFirstHeader="1"/); assert.ok(!d.lost.map.size);
  const h = new HwpDocument(bytes), text = (p) => [...h.renderPageSvg(p).matchAll(/>([^<]+)<\/text>/g)].map((m) => m[1]).join(''); assert.equal(h.pageCount(), 2);
  assert.ok(/첫쪽머리/.test(text(0)) && !/보통머리/.test(text(0)), text(0)); assert.ok(/보통머리/.test(text(1)) && !/첫쪽머리/.test(text(1)), text(1)); h.free();
});
test('띄운 그림은 쪽 안으로 끌어들이지 않는다', async () => {
  const c = { font: '바탕', size: 10, color: '#000000' }, png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP8z8DAwMDAxMDAwMAAAA4GAQFx3kY0AAAAAElFTkSuQmCC', 'base64')), d = await docx(para('가'));
  d.sections[0].blocks[0].runs.push({ image: { bytes: png, ext: 'png', w: 40, h: 40, float: { x: 0, y: -20, relX: 'column', relY: 'para', wrap: 'square' } }, char: c });
  const x = (await readZip(await writeHwpx(d, blank))).filter((z) => /section0\.xml/.test(z.name)).map((z) => dec.decode(z.data)).join(''); assert.match(x, /flowWithText="0" allowOverlap="1"[^>]*vertRelTo="PARA"/);
});
