// 테두리 선 모양과 쪽 배경 무늬(엔진 패치 0032). 굵기 비율은 정품 한글이 만든 PDF에서 잰 것이다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

const COLOR = '#c01234', UNIT = 96 / 600;
/** 문단 위쪽에 선 하나를 넣고 저장·다시 열기를 거쳐 그 색으로 그린 가로선의 굵기(1/600인치 칸)를 위에서부터 */
function widths(type, width, ext) {
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwp')), o = new DocOps(d), none = { type: 0, width: 0, color: '#000000' };
  const end = o.insert({ sec: 0, para: 0, off: 0, cell: null }, '가나다');
  o.applyPara({ sec: 0, para: 0, off: 0, cell: null }, end, { borderTop: { type, width, color: COLOR }, borderBottom: none, borderLeft: none, borderRight: none });
  const n = new HwpDocument(ext === 'hwp' ? d.exportHwp() : d.exportHwpx());
  const lines = [...n.renderPageSvg(0).matchAll(/<line [^>]*>/g)].map((m) => m[0]).filter((l) => l.includes(COLOR));
  const get = (l, k) => Number(new RegExp(` ${k}="([^"]+)"`).exec(l)[1]);
  n.free(); d.free();
  return lines.sort((a, b) => get(a, 'y1') - get(b, 'y1')).map((l) => Math.round(get(l, 'stroke-width') / UNIT));
}
for (const ext of ['hwp', 'hwpx']) {
  // 굵기 번호 10은 1mm = 24칸. 이중선은 4분의 1, 삼중선은 6분의 1이 가는 선이다
  assert.deepEqual(widths(9, 10, ext), [6, 12], `${ext} 가는 선과 굵은 선`);
  assert.deepEqual(widths(10, 10, ext), [12, 6], `${ext} 굵은 선과 가는 선`);
  assert.deepEqual(widths(11, 10, ext), [4, 8, 4], `${ext} 삼중선`);
}

// 쪽 배경의 무늬는 본문보다 먼저 그린다
const d = new HwpDocument(blankBytes(HwpDocument, 'hwp'));
new DocOps(d).insert({ sec: 0, para: 0, off: 0, cell: null }, '가나다');
const plain = d.renderPageSvg(0);
assert.ok(!plain.includes('<pattern'));
d.setPageBorderFill(0, JSON.stringify({ basis: 'paper', fillType: 'solid', fillColor: '#e8f4ff', patternType: 4, patternColor: '#008000', fillArea: 'paper' }));
for (const bytes of [d.exportHwp(), d.exportHwpx()]) {
  const n = new HwpDocument(bytes), svg = n.renderPageSvg(0), use = svg.search(/fill="url\(#/);
  assert.ok(svg.includes('<pattern') && use > 0, '무늬');
  assert.ok(use < svg.indexOf('<text'), '무늬가 글 아래에 있다');
  n.free();
}
console.log('테두리 선 모양과 쪽 배경 무늬 통과');
