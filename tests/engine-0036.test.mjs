// 한글 엔진 0036: HWPX를 HWP로 저장해도 문서 정보가 남는지, 새 명령의 결과가 저장하고 다시 열어도 같은지
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const parse = JSON.parse, both = (d) => [d.exportHwp(), d.exportHwpx()].map((b) => new HwpDocument(b));

// 문서 정보 스트림의 이름은 U+0005로 시작한다. 빠지면 정품 한글이 제목과 지은이를 읽지 못한다
const NAME = Buffer.from('\u0005HwpSummaryInformation', 'utf16le');
for (const kind of ['hwp', 'hwpx']) {
  const d = new HwpDocument(blankBytes(HwpDocument, kind)); d.setDocumentSummary(JSON.stringify({ title: '자람 문집', author: '도담' }));
  assert.ok(Buffer.from(d.exportHwp()).includes(NAME), kind);
  const again = new HwpDocument(new HwpDocument(d.exportHwpx()).exportHwp()), s = parse(again.getDocumentSummary()); // HWPX로 연 것을 그대로 HWP로
  assert.equal(s.title, '자람 문집', kind); assert.equal(s.author, '도담', kind);
  assert.ok(Buffer.from(again.exportHwp()).includes(NAME) && !Buffer.from(again.exportHwp()).includes(Buffer.from('edward', 'utf16le')), '본보기 문서의 지은이가 남지 않는다');
}

// 각주를 미주로 바꾸고, 각주의 새 번호를 넣는다
{
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); d.insertText(0, 0, 0, '가나다라');
  const r = parse(d.insertFootnote(0, 0, 2)); d.insertTextInFootnote(0, 0, r.controlIdx, 0, 2, '풀이'); d.convertNote(0, 0, r.controlIdx);
  for (const o of both(d)) assert.match(Buffer.from(o.exportHwpx()).length ? o.getNoteEditInfo(0, 0, r.controlIdx) : '', /endnote/i);
}

// 단마다 다른 너비, 홀수 쪽과 짝수 쪽의 테두리
{
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); d.insertText(0, 0, 0, '본문');
  d.setPageBorderFillOf(0, JSON.stringify({ borderLeft: { type: 1, width: 6, color: '#ff0000' } }), 1);
  for (const o of both(d)) { assert.equal(parse(o.getPageBorderFillOf(0, 1)).borderLeft.color, '#ff0000'); assert.notEqual(parse(o.getPageBorderFillOf(0, 2)).borderLeft?.color, '#ff0000'); }
}
// 차트의 방향과 쌓는 방식을 알려 준다
{
  const { addChart, charts, chartData } = await import('../src/edit/chart-ops.js'), { DocOps } = await import('../src/edit/doc-ops.js');
  const ops = new DocOps(new HwpDocument(blankBytes(HwpDocument, 'hwpx')));
  addChart(ops, { sec: 0, para: 0, off: 0, cell: null }, { type: 'bar', title: '', legend: 'r', labels: ['1월', '2월'], series: [{ name: '자람', values: ['1', '2'] }] }, 20000, 10000);
  const g = chartData(ops, { sec: 0, para: 0, ctrl: charts(ops)[0].control }).shape; assert.equal(g.barDir, 'bar'); assert.equal(g.grouping, 'clustered'); assert.equal(g.is3d, false);
}
console.log('엔진 0036 통과');
