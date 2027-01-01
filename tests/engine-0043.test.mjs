// 엔진 0043: 글꼴 폭, 글자 배경의 차례, 글상자 자르기, 묶은 글상자와 칸 안 그림 누르기
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const J = JSON.parse;
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; }, same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };
const made = (text) => { const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); if (text) d.insertText(0, 0, 0, text); return d; };
const font = (d, name, from, to) => d.applyCharFormat(0, 0, from, to, JSON.stringify({ fontId: d.findOrCreateFontId(name), fontSize: 2000 }));
const glyphs = (d) => [...d.renderPageSvg(0).matchAll(/<text ([^>]*)>([^<]+)<\/text>/g)].map((m) => ({ c: m[2], a: m[1], x: +(/(?:^| )x="([-\d.]+)/.exec(m[1])?.[1] ?? /translate\(([-\d.]+)/.exec(m[1])?.[1]) }));

// 폭 표에 있는 글꼴은 묻지 않고, 없는 글꼴은 잰 폭을 받는다
for (const known of ['함초롬바탕', '맑은 고딕', '한컴 윤체 L', 'HY헤드라인M']) same(HwpDocument.fontChainWithoutWidths(known), '', known);
const NAME = '오픈두루 없는 글꼴';
ok(HwpDocument.fontChainWithoutWidths(NAME).includes(NAME));
const row = Array(95).fill(500); row['I'.charCodeAt(0) - 32] = 300; row['M'.charCodeAt(0) - 32] = 900;
const widths = JSON.stringify({ name: NAME, regular: [[32, row]], bold: null, hangul: 1000 });
same(HwpDocument.registerFontWidths(widths), true);
same(HwpDocument.registerFontWidths(widths), false, '두 번은 받지 않는다');
for (const bad of ['', '{}', '{"name":"x","regular":[[32,[99999]]]}', '{"name":"x","regular":[[4294967295,[1,2]]]}', `{"name":"x","regular":[[32,[${Array(5000).fill(1)}]]]}`]) same(HwpDocument.registerFontWidths(bad), false, bad.slice(0, 30));
const w = made('MIM가'); font(w, NAME, 0, 4);
const at = glyphs(w), px = 2000 / 75;
ok(Math.abs(at[1].x - at[0].x - 0.9 * px) < 0.5 && Math.abs(at[2].x - at[1].x - 0.3 * px) < 0.5, 'M은 넓고 I는 좁다');
w.free();

// 글자 배경은 앞 조각의 글자를 덮지 않는다
const s = made('찾는다는건');
s.applyCharFormat(0, 0, 0, 3, JSON.stringify({ shadeColor: '#ffceb0' })); s.applyCharFormat(0, 0, 3, 5, JSON.stringify({ shadeColor: '#ffceb0', bold: true }));
const svg = s.renderPageSvg(0), shades = [...svg.matchAll(/<rect [^>]*fill="#ffceb0"/g)].map((m) => m.index);
ok(shades.length >= 2 && shades.at(-1) < svg.indexOf('<text '), '배경을 모두 그린 뒤 글자를 그린다');
s.free();

// 묶은 글상자를 누르면 그 안의 글로 들어간다
const g = made('본문'), box = (x) => J(g.createShapeControl(JSON.stringify({ sectionIdx: 0, paraIdx: 0, charOffset: 0, width: 15000, height: 6000, horzOffset: x, vertOffset: 6000, treatAsChar: false, textWrap: 'InFrontOfText', shapeType: 'textbox' })));
const boxes = [box(2000), box(20000)];
g.insertTextInCell(0, boxes[1].paraIdx, boxes[1].controlIdx, 0, 0, 0, '도담의 글상자');
g.groupShapes(JSON.stringify({ sectionIdx: 0, targets: boxes.map((b) => ({ paraIdx: b.paraIdx, controlIdx: b.controlIdx })) }));
const seen = glyphs(g).find((t) => t.c === '담'), y = +(/ y="([\d.]+)/.exec(seen.a)[1]);
const hit = J(g.hitTest(0, seen.x + 2, y - 3));
ok(hit.isTextBox && hit.parentParaIndex === 0 && hit.cellPath?.length === 1, JSON.stringify(hit));
same(hit.cellIndex, 1, '둘째 글상자');
g.insertTextInCellByPath(0, 0, JSON.stringify(hit.cellPath), 1, '람');
ok(glyphs(g).some((t) => t.c === '람'), '묶은 채로 고친다');
g.free();
// 줄·칸 수를 꾸민 표는 멈추지 않고 셀이 놓인 데까지만 센다
{
  const { readZip, writeZip } = await import('../src/tools/zip.js');
  const t = made('표'); t.createTable(0, 0, 0, 2, 2);
  const files = await readZip(t.exportHwpx()); t.free();
  for (const [rows, cols, span] of [['x', '2', '1'], ['65535', '65535', '1'], ['65535', '65535', '65535'], ['2', '65535', '65535']]) {
    const bytes = await writeZip(files.map((f) => ({ name: f.name, data: /section0/.test(f.name) ? new TextEncoder().encode(new TextDecoder().decode(f.data).replace(/rowCnt="\d+"/, `rowCnt="${rows}"`).replace(/colCnt="\d+"/, `colCnt="${cols}"`).replace(/(col|row)Span="\d+"/g, `$1Span="${span}"`)) : f.data })));
    const started = Date.now(), d = new HwpDocument(bytes); d.renderPageSvg(0); d.free();
    ok(Date.now() - started < 8000, `${rows}×${cols} ${span}`);
  }
}
console.log(`engine-0043: ${pass} 통과`);
