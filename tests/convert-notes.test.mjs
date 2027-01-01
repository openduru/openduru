// 워드 ↔ 한글에서 메모와 수식이 옮겨지는지
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initSync, HwpDocument } from '@rhwp/core';
import { blankBytes } from '../src/sample-content.js';
import { fromScript, parseOmml, toMathml, toOmml, toScript, measure } from '../src/convert/doc/equation.js';
import { readDocx } from '../src/convert/doc/read-docx.js';
import { readHwpx } from '../src/convert/doc/read-hwpx.js';
import { writeDocx } from '../src/convert/doc/write-docx.js';
import { writeHwpx } from '../src/convert/doc/write-hwpx.js';
import { parseXml } from '../src/convert/doc/xml.js';
import { readZip, writeZip } from '../src/tools/zip.js';

globalThis.measureTextWidth ||= (font, text) => { const px = Number(/([\d.]+)px/.exec(font)?.[1] || 10); let w = 0; for (const c of text) w += /[\u1100-\uffdc]/.test(c) ? 1 : 0.5; return w * px; };
initSync({ module: fs.readFileSync(new URL('../node_modules/@rhwp/core/rhwp_bg.wasm', import.meta.url)) });
const blank = blankBytes(HwpDocument, 'hwpx'), enc = new TextEncoder(), dec = new TextDecoder(), REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pack = async (files) => readDocx(await writeZip(Object.entries(files).map(([name, s]) => ({ name, data: enc.encode(s) }))));
const docx = (body, comments = '') => pack({ '_rels/.rels': `<Relationships><Relationship Id="r" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`, 'word/_rels/document.xml.rels': `<Relationships><Relationship Id="c" Type="${REL}/comments" Target="comments.xml"/></Relationships>`, 'word/comments.xml': `<w:comments>${comments}</w:comments>`, 'word/document.xml': `<w:document><w:body>${body}<w:sectPr><w:pgSz w:w="12000" w:h="16000"/></w:sectPr></w:body></w:document>` });
const T = (s) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`, C = (id, s) => `<w:comment w:id="${id}" w:author="자람" w:date="2026-03-02T09:30:00Z"><w:p>${T(s)}</w:p></w:comment>`;
const paras = (d) => d.sections.flatMap((s) => s.blocks).filter((b) => b.t === 'p'), shape = (d) => paras(d).map((p) => p.runs.map((r) => (r.memo ? `[${r.memo.blocks[0].runs.map((x) => x.text).join('')}|` : r.memoEnd !== undefined ? ']' : r.eq !== undefined ? `<${r.eq}>` : r.text)).join('')), memos = (d) => paras(d).flatMap((p) => p.runs.filter((r) => r.memo).map((r) => r.memo));

const EQS = ['x= {-b +- sqrt {b^{2} -4 ac}} over {2 a}', 'sum_{i=1}^{n} a_{i}^{2} + int_{0}^{inf} e^{-x} dx', 'lim_{x -> 0} {sin x} over {x} =1', 'LEFT ( {a} over {b} RIGHT )', 'pmatrix{a & b # c & d}', 'cases{x+1 # y-2}', 'root {3} of {x+y} times alpha DELTA', 'vec {AB} cdot bar {x}', '금액`=`4억원 times {가액} over {합계액}', 'rm{NaCl} + H_{2} O'];
test('한글 수식 글 → 워드 수식 → 한글 수식 글', () => { for (const s of EQS) { const x = toOmml(fromScript(s)); assert.equal(toScript(parseOmml(x)), s); parseXml(x); } });
test('이미 쓰인 낱말과 섞이는 글은 따옴표로', () => { const x = parseOmml('<m:oMath><m:r><m:t>over</m:t></m:r></m:oMath>'); assert.equal(toScript(x), '"over"'); assert.equal(fromScript('"over"')[0].t, 'over'); });
test('깨진 수식 글에도 멈추지 않는다', () => { for (const s of ['', '}}} over {', '{{{', 'LEFT', 'root', 'pile{#', '^^__', 'matrix{&&#', '{'.repeat(40)]) { const l = fromScript(s); toOmml(l); toScript(l); assert.ok(measure(l).w >= 0); } assert.throws(() => fromScript('{'.repeat(500))); });
test('수식의 크기를 어림한다', () => { const m = measure(fromScript('공제금액`=`4억원`+`(5억원` TIMES ` {거주주택`가액} over {주택가액`합계액} )')); assert.ok(Math.abs(m.w - 22.3) < 2, m.w); assert.ok(Math.abs(m.up + m.down - 2.3) < 0.1); });
test('웹 문서에는 MathML로', () => assert.match(toMathml(fromScript('{a} over {2}')), /<mfrac><mrow><mi>a<\/mi><\/mrow><mrow><mn>2<\/mn><\/mrow><\/mfrac>/));
test('문서 속 수식이 두 쪽을 오간다', async () => {
  const d = await docx(`<w:p>${T('식 ')}${toOmml(fromScript('{a} over {b}'))}${T(' 끝')}</w:p><w:p><m:oMathPara>${toOmml(fromScript('x^{2}'))}</m:oMathPara></w:p>`), want = ['식 <{a} over {b}> 끝', '<x^{2}>'];
  assert.deepEqual(shape(d), want); assert.equal(paras(d)[1].shape.align, 'center'); assert.equal(d.lost.list.length, 0);
  const bytes = await writeHwpx(d, blank), eng = new HwpDocument(bytes); assert.equal(eng.pageCount(), 1); assert.equal(JSON.parse(eng.getEquationsAt(JSON.stringify({ section: 0, para: 0, cellPath: [] })))[0].script, '{a} over {b}'); eng.free();
  const h = await readHwpx(bytes); assert.deepEqual(shape(h), want); assert.deepEqual(shape(await readDocx(await writeDocx(h))), want);
});
test('함수 이름의 첨자와 수식 줄의 높이', async () => {
  assert.equal(toScript(parseOmml(toOmml(fromScript('log_{2} 4')))), 'log_{2} 4');
  const f = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>', d = await docx(`<w:p>${T('가나')}${toOmml(fromScript('x_{2}'), f)}</w:p>`); assert.ok(paras(d)[0].shape.line.pct < 200);
});
test('메모가 달린 자리와 만든 사람, 때', async () => {
  const d = await docx(`<w:p>${T('가나')}<w:commentRangeStart w:id="4"/>${T('다라')}<w:commentRangeEnd w:id="4"/><w:r><w:commentReference w:id="4"/></w:r>${T('마바')}</w:p><w:p>${T('자리만')}<w:r><w:commentReference w:id="5"/></w:r></w:p>`, C(4, '첫 메모') + C(5, '둘째 메모')), want = ['가나[첫 메모|다라]마바', '[둘째 메모|자리만]'];
  const check = (x) => { assert.deepEqual(shape(x), want); assert.equal(memos(x)[0].author, '자람'); assert.equal(memos(x)[0].date, new Date('2026-03-02T09:30:00').toISOString().replace('.000Z', 'Z')); assert.equal(x.lost.list.length, 0); };
  check(d); const bytes = await writeHwpx(d, blank), eng = new HwpDocument(bytes); assert.equal(eng.pageCount(), 1); eng.free(); const h = await readHwpx(bytes); check(h);
  const out = await writeDocx(h), xml = dec.decode((await readZip(out)).find((f) => f.name === 'word/comments.xml').data); assert.match(xml, /w:date="2026-03-02T09:30:00Z"/); check(await readDocx(out));
});
test('문단을 넘는 메모는 첫 문단의 끝에서 닫는다', async () => { const d = await docx(`<w:p>${T('가')}<w:commentRangeStart w:id="1"/>${T('나')}</w:p><w:p>${T('다')}<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r></w:p>`, C(1, '메모')); assert.deepEqual(shape(d), ['가[메모|나]', '다']); });
