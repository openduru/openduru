// 문서끼리 바꾸기: 가운데 자료를 워드·한글로 썼다가 다시 읽어도 글·표·번호·각주·머리말이 그대로인지
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { initSync, HwpDocument } from '@rhwp/core';
import { blankBytes } from '../src/sample-content.js';
import { Lost, paragraphs, wholeGrid, solveTracks } from '../src/convert/doc/model.js';
import { writeDocx } from '../src/convert/doc/write-docx.js';
import { writeHwpx } from '../src/convert/doc/write-hwpx.js';
import { readDocx } from '../src/convert/doc/read-docx.js';
import { readHwpx } from '../src/convert/doc/read-hwpx.js';
import { readOdt } from '../src/convert/doc/read-odt.js';
import { writeOdt } from '../src/convert/doc/write-odt.js';
import { fromOdt, toOdt } from '../src/convert/doc/odt.js';
import { odtParas } from '../src/search/doc-text.js';
import { convertDoc } from '../src/convert/doc/index.js';
import { Counter, numberText } from '../src/convert/doc/numbers.js';
import { parseXml } from '../src/convert/doc/xml.js';
import { readZip } from '../src/tools/zip.js';
import { pdfToHwpx } from '../src/convert/pdf-to-hwp/index.js';
import { measurer } from '../src/convert/pdf-to-hwp/measure.js';

globalThis.measureTextWidth ||= (font, text) => { const px = Number(/([\d.]+)px/.exec(font)?.[1] || 10); let w = 0; for (const c of text) w += /[\u1100-\uffdc]/.test(c) ? 1 : 0.5; return w * px; };
initSync({ module: fs.readFileSync(new URL('../node_modules/@rhwp/core/rhwp_bg.wasm', import.meta.url)) });
const blank = blankBytes(HwpDocument, 'hwpx'), dec = new TextDecoder();
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP8z8DAwMDAxMDAwMAAAA4GAQFx3kY0AAAAAElFTkSuQmCC', 'base64'));

const c = { font: '바탕', latin: 'Arial', size: 11, color: '#000000' }, line = { pct: 160 };
const p = (runs, shape = {}) => ({ t: 'p', shape: { align: 'left', left: 0, right: 0, indent: 0, before: 0, after: 0, line, ...shape }, runs: typeof runs === 'string' ? [{ text: runs, char: c }] : runs, mark: c });
const edge = { w: 0.5, color: '#000000' }, cell = (row, col, text, more = {}) => ({ row, col, rs: 1, cs: 1, left: edge, right: edge, top: edge, bottom: edge, margin: { l: 5, r: 5, t: 1, b: 1 }, valign: 'center', blocks: [p(text)], ...more });
const levels = [{ fmt: 'decimal', text: '%1.', start: 1 }, { fmt: 'ganada', text: '%2)', start: 1 }], num = (level) => ({ list: { kind: 'number', id: 'n', level, levels }, left: 20 + level * 20, indent: -20 });
const sample = () => ({
  lost: new Lost(),
  sections: [{
    page: { w: 595, h: 842, left: 70, right: 70, top: 90, bottom: 80, head: 40, foot: 40, start: 0 }, cols: { n: 1, gap: 0 },
    heads: [{ kind: 'header', on: 'both', blocks: [p('머리말 글')] }, { kind: 'footer', on: 'both', blocks: [p([{ field: 'page', char: c }], { align: 'center' })] }],
    blocks: [
      p('자람 학교 <안내> & "글"', { align: 'center', after: 10 }),
      p([{ text: '굵은 글', char: { ...c, bold: true, color: '#FF0000' } }, { text: ' 보통\t탭\n다음 줄', char: c }, { note: { end: false, blocks: [p('각주 내용')] }, char: c }]),
      p('첫째', num(0)), p('가지', num(1)), p('가지 둘', num(1)), p('둘째', num(0)), p('점', { list: { kind: 'bullet', id: 'b', level: 0, text: '•' }, left: 20, indent: -20 }),
      { t: 'table', widths: [100, 80, 120], heights: [30, 30, 30], cells: [cell(0, 0, '합친 칸', { cs: 2, fill: '#DDEEFF' }), cell(0, 2, '세로', { rs: 3 }), cell(1, 0, '가'), cell(1, 1, '나'), cell(2, 0, '다'), cell(2, 1, '라')], align: 'center', split: true },
      p([{ text: '漢字', ruby: '한자', char: c }, { text: ' 이어서 ', char: c }, { text: '누리집', char: { ...c, link: 'https://example.com/a?b=1&c=2' } }]),
      p([{ image: { bytes: PNG, ext: 'png', w: 40, h: 40, alt: '점 네 개' }, char: c }]),
      { ...p('새 쪽'), pageBreak: true },
    ],
  }],
});
const flat = (d) => d.sections.flatMap((s) => s.blocks), textOf = (q) => q.runs.map((r) => r.text ?? '').join(''), texts = (bs) => [...paragraphs(bs)].map(textOf).filter(Boolean);

function same(d, how) {
  const want = flat(sample()), got = flat(d);
  assert.deepEqual(texts(got), texts(want), `${how}: 글과 차례`);
  const t = got.find((b) => b.t === 'table'), o = want.find((b) => b.t === 'table');
  assert.deepEqual(t.cells.map((x) => [x.row, x.col, x.rs, x.cs, x.fill || null]).sort(), o.cells.map((x) => [x.row, x.col, x.rs, x.cs, x.fill || null]).sort(), `${how}: 표 구조`);
  t.widths.forEach((w, i) => assert.ok(Math.abs(w - o.widths[i]) < 0.5, `${how}: 칸 너비`)); assert.equal(t.align, 'center');
  const ps = got.filter((b) => b.t === 'p'), by = (s) => ps.find((q) => textOf(q).startsWith(s)), bold = by('굵은').runs[0].char;
  assert.ok(bold.bold && bold.color === '#FF0000' && bold.font === '바탕' && bold.latin === 'Arial' && bold.size === 11, `${how}: 글자 모양`);
  assert.equal(by('자람').shape.align, 'center'); assert.ok(by('새 쪽').pageBreak, `${how}: 쪽 나누기`);
  const n = new Counter(), marks = ps.map((q) => n.next(q.shape.list)).filter(Boolean); assert.deepEqual(marks, ['1.', '가)', '나)', '2.', '•'], `${how}: 번호`);
  const ruby = ps.flatMap((q) => q.runs).find((r) => r.ruby); assert.deepEqual([ruby.text, ruby.ruby], ['漢字', '한자'], `${how}: 윗주`);
  assert.equal(ps.flatMap((q) => q.runs).find((r) => r.char?.link)?.char.link, 'https://example.com/a?b=1&c=2', `${how}: 링크`);
  const im = ps.flatMap((q) => q.runs).find((r) => r.image)?.image; assert.ok(im && Math.abs(im.w - 40) < 0.5 && im.bytes.length === PNG.length, `${how}: 그림`);
  const pg = d.sections[0].page; for (const [k, v] of Object.entries({ w: 595, h: 842, left: 70, right: 70, top: 90, bottom: 80, head: 40, foot: 40 })) assert.ok(Math.abs(pg[k] - v) < 0.6, `${how}: 용지 ${k} ${pg[k]}`);
  assert.deepEqual(d.sections[0].heads.map((h) => h.kind).sort(), ['footer', 'header']); assert.equal(texts(d.sections[0].heads.find((h) => h.kind === 'header').blocks)[0], '머리말 글');
  assert.ok(d.sections[0].heads.find((h) => h.kind === 'footer').blocks[0].runs.some((r) => r.field === 'page'), `${how}: 쪽 번호`);
}

test('워드로 썼다가 다시 읽기', async () => same(await readDocx(await writeDocx(sample())), '워드'));
test('한글로 썼다가 다시 읽기', async () => same(await readHwpx(await writeHwpx(sample(), blank)), '한글'));
for (const hancom of [true, false]) {
  test(`ODT로 썼다가 다시 읽기(${hancom ? '한컴' : '그 밖'}의 뜻)`, async () => { const d = await readOdt(await writeOdt(sample(), { hancom })); same(d, 'ODT'); assert.equal(d.hancom, hancom); assert.ok(Math.abs(flat(d)[0].shape.line.pct - 160) <= 1, '줄 간격'); });
}
test('ODT → 한글 → 고친 뒤 ODT: 글자처럼 놓은 표, 쪽 아래에 붙인 표, 책갈피, 칸 보호가 남는다', async () => {
  const d = sample(), T = (more) => ({ t: 'table', widths: [120, 60], heights: [20], cells: [cell(0, 0, '자람', { protect: true }), cell(0, 1, '도담', { left: { ...edge, double: true } })], split: false, ...more });
  d.sections[0].heads = []; d.sections[0].blocks = [p([{ text: '앞 ', char: c }, { table: T({ inline: true }), char: c }, { text: ' 뒤', char: c }]), p([{ bookmark: 'body', char: c }, { text: '본문', char: c }]), p([{ table: T({ float: { x: 0, y: 0, relX: 'margin', relY: 'margin', alignX: 'center', alignY: 'bottom', wrap: 'top' } }), char: c }])];
  const { bytes, hancom } = await fromOdt(await writeOdt(d)), h = new HwpDocument(bytes); assert.ok(hancom); h.insertText(0, 1, 0, '새 '); const out = await toOdt(h.exportHwpx()); h.free(); assert.deepEqual(out.lost, []);
  const r = await readOdt(out.bytes), [a, b, z] = flat(r), ta = a.runs.find((x) => x.table).table, tz = z.runs.find((x) => x.table).table;
  assert.ok(ta.inline && ta.cells[0].protect && !ta.cells[1].protect && ta.cells[1].left.double, '글자처럼 놓은 표'); assert.deepEqual([textOf(a), textOf(b)], ['앞  뒤', '새 본문']);
  assert.deepEqual([tz.float.relY, tz.float.alignX, tz.float.alignY], ['margin', 'center', 'bottom']); assert.equal(b.runs.find((x) => x.bookmark)?.bookmark, 'body');
  assert.ok(odtParas(dec.decode((await readZip(out.bytes)).find((f) => f.name === 'content.xml').data)).includes('새 본문'), '폴더에서 찾기');
});
test('한컴의 ODT: 줄 간격은 글꼴 줄 높이의 배수, 빈칸 뒤의 표는 넘기지 않는다', async () => {
  const c = { font: '굴림체', latin: '굴림체', size: 12, color: '#000000' }, d = sample(), t = { t: 'table', widths: [440], heights: [20], inline: true, cells: [cell(0, 0, '표')] };
  d.sections = [{ ...d.sections[0], heads: [], pageNum: null, blocks: [{ t: 'p', shape: { align: 'left', line: { pct: 160 } }, runs: [{ text: '글', char: c }] }, { t: 'p', shape: { align: 'left', right: 0, line: { pct: 160 } }, runs: [{ text: '   ', char: c }, { table: t, char: c }] }] }];
  const b = await writeOdt(d, { hancom: true }), x = new TextDecoder().decode((await readZip(b)).find((f) => f.name === 'content.xml').data); assert.match(x, /fo:line-height="123%"/);
  const r = await readOdt(b), [p, q] = r.sections[0].blocks; assert.equal(p.shape.line.pct, 160); assert.equal(q.shape.right, -18);
  const again = new TextDecoder().decode((await readZip(await writeOdt(r, { hancom: true }))).find((f) => f.name === 'content.xml').data); assert.ok(!/fo:margin-right="-/.test(again));
});
test('ODT: 공개 표준에 맞는 파일(맨 앞에 압축하지 않은 형식 이름), 줄어든 빈칸, 암호와 엉뚱한 파일', async () => {
  const d = sample(); d.sections[0].blocks = [p('  둘   셋')]; const b = await writeOdt(d); assert.equal(dec.decode(b.subarray(30, 77)), 'mimetypeapplication/vnd.oasis.opendocument.text'); assert.equal(textOf(flat(await readOdt(b))[0]), '  둘   셋');
  for (const f of await readZip(b)) if (f.name.endsWith('.xml')) assert.ok(parseXml(f.data), f.name);
  const { writeZip } = await import('../src/tools/zip.js'), enc = (s) => new TextEncoder().encode(s), files = (await readZip(b)).map((f) => (f.name.startsWith('META') ? { ...f, data: enc('<manifest:manifest><manifest:encryption-data/></manifest:manifest>') } : f));
  await assert.rejects(readOdt(await writeZip(files)), /암호/); await assert.rejects(readOdt(await writeZip([{ name: 'a.txt', data: enc('a') }])), /ODT 문서가 아닙니다/);
});
test('워드 → 한글 → 워드로 돌아와도 같고, 엔진이 연다', async () => {
  const a = await convertDoc(await writeDocx(sample()), 'docx', 'hwpx', { blank: () => blank }), h = new HwpDocument(a.bytes); assert.equal(h.pageCount(), 2); const again = h.exportHwpx(); h.free();
  same(await readDocx((await convertDoc(again, 'hwpx', 'docx')).bytes), '돌아온 것');
});
test('만든 XML은 모두 바르다', async () => { for (const b of [await writeDocx(sample()), await writeHwpx(sample(), blank)]) for (const f of await readZip(b)) if (/\.(xml|rels|hpf)$/.test(f.name)) assert.ok(parseXml(f.data), f.name); });
test('텍스트: 번호·표·각주', async () => {
  const t = dec.decode((await convertDoc(await writeDocx(sample()), 'docx', 'txt')).bytes).replace(/^\ufeff/, '').split('\r\n');
  for (const l of ['자람 학교 <안내> & "글"', '1. 첫째', '가) 가지', '• 점', '가\t나', '漢字(한자) 이어서 누리집', '[1] 각주 내용']) assert.ok(t.includes(l), l); assert.ok(t.includes('합친 칸\t\t세로'));
});
test('웹 문서: 글을 태그로 읽지 않고, 위험한 주소는 잇지 않는다', async () => {
  const d = sample(); d.sections[0].blocks.push(p([{ text: '나쁜 주소', char: { ...c, link: 'javascript:alert(1)' } }, { text: '<script>x</script>', char: { ...c, font: "a';}</style><b>" } }]));
  const { writeHtml } = await import('../src/convert/doc/write-html.js'), h = dec.decode(writeHtml(d, '<제목>'));
  assert.ok(h.includes('&lt;안내&gt;') && h.includes('<title>&lt;제목&gt;</title>') && h.includes('rowspan="3"') && h.includes('data:image/png;base64,') && h.includes('<ruby>'));
  assert.ok(!/<script|javascript:|<\/style><b>/i.test(h)); assert.ok(h.includes('href="https://example.com/a?b=1&amp;c=2"'));
});
test('PDF → 워드', async () => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), pg = doc.addPage([595, 842]); pg.drawText('Hello from a page', { x: 72, y: 760, size: 12, font });
  for (const x of [72, 200, 330]) pg.drawLine({ start: { x, y: 600 }, end: { x, y: 540 } }); for (const y of [600, 570, 540]) pg.drawLine({ start: { x: 72, y }, end: { x: 330, y } }); for (const [t, x, y] of [['A1', 80, 580], ['B1', 210, 580], ['A2', 80, 550], ['B2', 210, 550]]) pg.drawText(t, { x, y, size: 11, font });
  const pdf = await pdfjs.getDocument({ data: await doc.save(), verbosity: 0, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, fontExtraProperties: true }).promise, r = await pdfToHwpx(pdf, pdfjs.OPS, { blank, measure: measurer(HwpDocument) }); await pdf.loadingTask.destroy();
  const d = await readDocx((await convertDoc(r.bytes, 'hwpx', 'docx')).bytes), t = flat(d).find((b) => b.t === 'table'); assert.ok(texts(flat(d)).includes('Hello from a page')); assert.deepEqual(t.cells.map((x) => texts(x.blocks)[0]), ['A1', 'B1', 'A2', 'B2']);
});
test('빈 자리가 있는 표는 채우고, 칸이 시작하지 않는 줄은 합친다', () => {
  const a = wholeGrid({ widths: [10, 10, 10], heights: [5, 5], cells: [cell(0, 0, 'x'), cell(1, 1, 'y', { cs: 5, rs: 9 })] }); assert.deepEqual(a.cells.map((x) => [x.row, x.col, x.rs, x.cs]), [[0, 0, 1, 1], [1, 1, 1, 2], [0, 1, 1, 2], [1, 0, 1, 1]]);
  const b = wholeGrid({ widths: [10], heights: [5, 6, 7], cells: [cell(0, 0, 'x', { rs: 3 })] }); assert.deepEqual([b.heights, b.cells[0].rs], [[18], 1]);
  assert.deepEqual(solveTracks(3, [{ at: 0, n: 2, size: 30 }, { at: 0, n: 1, size: 10 }, { at: 2, n: 1, size: 5 }]), [10, 20, 5]);
});
test('번호를 글자로', () => { assert.deepEqual([numberText(4, 'upperRoman'), numberText(27, 'lowerLetter'), numberText(15, 'ganada'), numberText(21, 'decimalEnclosedCircle'), numberText(20, 'koreanCounting'), numberText(0, 'decimal')], ['IV', 'aa', '가가', '㉑', '이십', '0']); });

const rowsOf = async (blocks, page = {}) => { const d = sample(); d.sections = [{ ...d.sections[0], heads: [], pageNum: null, ...page, blocks }]; const f = (await readZip(await writeDocx(d))).find((x) => x.name === 'word/document.xml'); return new TextDecoder().decode(f.data ?? f.bytes ?? f.body); };
const say = (text, size, pct, more = {}) => ({ t: 'p', shape: { align: 'left', line: { pct } }, runs: [{ text, char: { font: '바탕', size, color: '#000000' } }], rows: 1, ...more });
const oneCell = (blocks, h, more = {}) => ({ t: 'table', widths: [200], heights: [h], split: true, cells: [{ row: 0, col: 0, rs: 1, cs: 1, margin: { l: 1, r: 1, t: 2, b: 2 }, blocks }], ...more });
test('한글 → 워드: 표 줄 높이에서 칸 여백을 빼고, 넘칠 칸은 줄을 조인다', async () => {
  const x = await rowsOf([oneCell([say('가', 10, 160)], 14), say('끝', 10, 160)]);
  assert.match(x, /<w:trHeight w:val="200"/); // 14 - 2 - 2 = 10포인트
  assert.match(x.slice(0, x.indexOf('</w:tbl>')), /w:line="200" w:lineRule="exact"/); // 160%면 16포인트라 칸이 커진다
  assert.match((await rowsOf([oneCell([say('가', 10, 160)], 40), say('끝', 10, 160)])).split('</w:tbl>')[0], /w:line="320" w:lineRule="atLeast"/); // 넉넉하면 그대로
});
test('한글 → 워드: 표 위아래의 빈 자리를 앞뒤 문단과 표 사이에 둔다', async () => {
  const x = await rowsOf([say('앞', 10, 160), oneCell([say('가', 10, 160)], 40, { over: 3, under: 9 }), say('뒤', 10, 160)]), [a, b] = x.split('<w:tbl>');
  assert.match(a, /w:after="60"/); assert.match(b.split('</w:tbl>')[1], /w:before="180"/);
  const y = await rowsOf([oneCell([say('가', 10, 160)], 40, { over: 3, under: 9 }), oneCell([say('나', 10, 160)], 40, { over: 3 }), say('뒤', 10, 160)]);
  assert.match(y.split('</w:tbl>')[1], /w:line="240" w:lineRule="exact"/);
});
