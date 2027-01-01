// 표 안의 표 나누기·붙이기, 합친 셀이 있는 표 뒤집기, 소수 자리, 표 높이, 차트
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { DocOps } from '../src/edit/doc-ops.js';
import { TableOps } from '../src/edit/table-ops.js';
import * as C from '../src/edit/chart-ops.js';
import { blankBytes } from '../src/sample-content.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const c of text) w += c.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
const dir = process.env.OD_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const engine = await import(pathToFileURL(`${dir}/rhwp.js`).href), { HwpDocument } = engine;
await engine.default({ module_or_path: fs.readFileSync(`${dir}/rhwp_bg.wasm`) });
const HERE = { sec: 0, para: 0, off: 0, cell: null };
const fresh = () => new DocOps(new HwpDocument(blankBytes(HwpDocument, 'hwpx')));
const save = (name, ops) => { if (process.env.OUT) for (const k of ['hwp', 'hwpx']) fs.writeFileSync(`${process.env.OUT}/${name}.${k}`, k === 'hwp' ? ops.doc.exportHwp() : ops.doc.exportHwpx()); };
const again = (ops) => ['exportHwp', 'exportHwpx'].map((k) => [k, new DocOps(new HwpDocument(ops.doc[k]()))]);
/** 칸마다 '줄칸'을 적은 표. 아무 칸 안의 자리 */
function table(ops, at, rows, cols) {
  const p = ops.table(at, rows, cols), t = new TableOps(ops);
  ops.layoutChanged();
  for (const c of t.cells(p)) ops.insert(ops.cellStart(p, c.cellIdx), `${c.row}${c.col}`);
  return { p, t };
}
const grid = (t, p) => t.cells(p).map((c) => `${c.row},${c.col},${c.rowSpan},${c.colSpan}:${t.text(p, c.cellIdx)}`);

test('표 안의 표를 나누고 다시 붙인다', () => {
  const ops = fresh(), out = table(ops, HERE, 2, 2), inner = table(ops, ops.cellStart(out.p, 0), 4, 2), before = grid(inner.t, inner.p);
  const back = inner.t.splitTable(inner.p, 1);
  assert.deepEqual(grid(inner.t, inner.p), ['0,0,1,1:00', '0,1,1,1:01']);
  assert.deepEqual(grid(inner.t, back), ['0,0,1,1:10', '0,1,1,1:11', '1,0,1,1:20', '1,1,1,1:21', '2,0,1,1:30', '2,1,1,1:31']);
  assert.equal(out.t.cells(out.p).length, 4);
  save('nested-split', ops);
  for (const [k, o] of again(ops)) assert.deepEqual(grid(new TableOps(o), back), grid(inner.t, back), k);
  inner.t.joinNext(inner.p);
  assert.deepEqual(grid(inner.t, inner.p), before);
  save('nested-join', ops);
  assert.ok(ops.doc.renderPageSvg(0).includes('</svg>'));
});

test('합친 셀이 있는 표를 뒤집으면 합친 모양도 함께 돌고, 두 번이면 처음과 같다', () => {
  const ops = fresh(), { p, t } = table(ops, HERE, 3, 4);
  t.merge(p, t.region(p, 0, 2)); // 첫 줄 앞 세 칸
  const row = t.cells(p).filter((c) => c.col === 3);
  t.merge(p, t.region(p, row[1].cellIdx, row[2].cellIdx)); // 마지막 칸 아래 두 줄
  const before = grid(t, p);
  t.transpose(p);
  assert.deepEqual([ops.tableDims(p).rowCount, ops.tableDims(p).colCount], [4, 3]);
  const now = t.cells(p);
  assert.deepEqual([now[0].rowSpan, now[0].colSpan], [3, 1]);
  assert.ok(now.some((c) => c.row === 3 && c.col === 1 && c.colSpan === 2));
  save('transpose', ops);
  for (const [k, o] of again(ops)) assert.deepEqual(grid(new TableOps(o), p), grid(t, p), k);
  t.transpose(p);
  assert.deepEqual(grid(t, p), before);
});

test('소수 자리를 늘리고 줄인다', () => {
  const ops = fresh(), { p, t } = table(ops, HERE, 1, 5), put = ['1,234.565', '-0.95', '7', '글', '99.96'];
  for (const [i, s] of put.entries()) { const [a, b] = t.content(p, i); ops.insert(ops.deleteRange(a, b), s); }
  const all = () => put.map((_, i) => t.text(p, i)), g = t.region(p, 0, 4);
  assert.equal(t.decimals(p, g, false), 3);
  assert.deepEqual(all(), ['1,234.57', '-1.0', '7', '글', '100.0']);
  assert.equal(t.decimals(p, g, true), 4);
  assert.deepEqual(all(), ['1,234.570', '-1.00', '7.0', '글', '100.00']);
});

test('표 높이를 적으면 그 높이가 된다', () => {
  const ops = fresh(), { p, t } = table(ops, HERE, 4, 3);
  t.setTableSize(p, null, 30000);
  assert.ok(Math.abs(t.tableProps(p).tableHeight - 30000) < 10);
  assert.ok(Math.abs(t.cells(p)[0].h * 75 - 7500) < 80);
});

const DATA = { labels: ['1반', '2반', '3반'], series: [{ name: '국어', values: ['80', '92', '75'] }, { name: '수학', values: ['70', '65', '88'] }] };
test('차트 종류마다 그려지고, 저장하고 다시 열어도 값이 같다', () => {
  for (const [type] of C.CHARTS) {
    const ops = fresh();
    C.addChart(ops, HERE, { type, ...DATA, title: '성적', x: '반', y: '점수', values: true, palette: 1, back: '#fff7e6' }, 30000, 18000);
    for (const [k, o] of [['처음', ops], ...again(ops)]) {
      const svg = o.doc.renderPageSvg(0), c = C.charts(o)[0];
      assert.ok(!svg.includes('미지원') && svg.includes('hwp-ooxml-chart'), `${type} ${k}`);
      const got = C.chartData(o, { sec: c.section, para: c.paragraph, ctrl: c.control });
      assert.deepEqual([got.labels, got.series.map((s) => s.values.map(Number))], [DATA.labels, DATA.series.map((s) => s.values.map(Number))], `${type} ${k}`);
    }
  }
});

test('범례가 없으면 그리지 않고, 줄과 칸을 바꾼 값은 다시 바꾸면 같다', () => {
  const draw = (legend) => { const ops = fresh(); C.addChart(ops, HERE, { type: 'column', ...DATA, legend }, 30000, 18000); return ops.doc.renderPageSvg(0); };
  assert.ok(draw('l').includes('수학') && draw('t').includes('수학') && !draw('').includes('수학'));
  assert.match(C.chartPicture(HwpDocument, { type: 'pie', ...DATA }, 30000, 18000), /^<svg [^>]*>[\s\S]*<path[\s\S]*<\/svg>$/);
});

test('표 모양을 뽑아 다른 표에 입히면 같은 옷이 된다', async () => {
  const { LOOKS, dress, wear, take } = await import('../src/edit/table-looks.js');
  const worn = (t, p) => t.cells(p).map((c) => { const x = t.props(p, c.cellIdx); return [x.fillType === 'solid' ? x.fillColor : '', ...['Top', 'Bottom', 'Left', 'Right'].map((k) => { const b = x[`border${k}`]; return b.type ? `${b.type}/${b.width}/${b.color}` : '0'; })].join(' '); });
  for (const id of ['teal', 'rows-blue', 'soft', 'frame', 'three']) for (const parts of [{ head: true, side: false, total: false, band: false }, { head: true, side: true, total: true, band: true }]) {
    const a = table(fresh(), HERE, 6, 4), b = table(fresh(), HERE, 6, 4);
    wear(a.t, a.p, LOOKS.find((l) => l.id === id), parts);
    const got = take(a.t, a.p);
    wear(b.t, b.p, got.look, got.parts);
    assert.deepEqual(worn(b.t, b.p), worn(a.t, a.p), `${id} ${JSON.stringify(parts)}`);
    assert.ok(dress(got.look, got.parts, { row: 0, col: 0, rowSpan: 1, colSpan: 1 }, 2, 2));
  }
});

test('내 자동 채우기 목록과 라벨 여러 쪽', async () => {
  const { series } = await import('../src/edit/table-ops.js'), { LABELS, makeLabels } = await import('../src/edit/repeat-ops.js');
  const box = { 'openduru-fill-lists': JSON.stringify([['국어', '수학', '사회'], ['혼자']]) };
  globalThis.localStorage = { getItem: (k) => box[k] ?? null };
  assert.deepEqual([1, 2, 3].map(series(['국어'])), ['수학', '사회', '국어']);
  delete globalThis.localStorage;
  assert.deepEqual([1, 2].map(series(['월'])), ['화', '수']);
  for (const l of LABELS) { const ops = fresh(); makeLabels(ops, l, true, 3); assert.equal(ops.doc.pageCount(), 3, l.name); }
});

test('원고지: 종류마다 만들어지고, 글이 칸마다 하나씩 놓인다', async () => {
  const M = await import('../src/edit/manuscript.js');
  for (const s of M.SHEETS) {
    const ops = new DocOps(new HwpDocument(await M.manuscript(HwpDocument, s)));
    ops.insert(HERE, '가'.repeat(s.cols + 1));
    const x = (off) => JSON.parse(ops.doc.getCursorRect(0, 0, off));
    assert.equal(ops.doc.pageCount(), 1);
    assert.ok(Math.abs(x(4).x - x(3).x - (x(3).x - x(2).x)) < 0.5, s.name);
    assert.ok(x(s.cols + 1).y > x(1).y + 10, `${s.name}: 줄이 바뀐다`);
    const full = new DocOps(new HwpDocument(await M.manuscript(HwpDocument, s)));
    let p = HERE;
    for (let i = 0; i <= s.rows; i++) p = full.split(full.insert(p, '줄'));
    const page = (i) => JSON.parse(full.doc.getCursorRect(0, i, 0)).pageIndex;
    assert.deepEqual([page(s.rows - 1), page(s.rows)], [0, 1], `${s.name}: 한 쪽에 ${s.rows}줄`);
  }
});

test('쓰던 글을 원고지로 옮긴다: 글만 옮기고 문단 첫 칸을 비운다', async () => {
  const M = await import('../src/edit/manuscript.js'), d = HwpDocument.createEmpty(); d.createBlankDocument();
  const ops = new DocOps(d), p = ops.insert(HERE, '자람이 걸었다.\n\n도담이 웃었다.\n'); ops.table(p, 2, 2);
  const now = M.bodyLines(ops); assert.deepEqual(now, ['자람이 걸었다.', '', '도담이 웃었다.']);
  const s = M.SHEETS[0], out = new DocOps(new HwpDocument(M.fillSheet(HwpDocument, await M.manuscript(HwpDocument, s), now)));
  assert.deepEqual([0, 1, 2].map((para) => out.text({ ...HERE, para })), [' 자람이 걸었다.', '', ' 도담이 웃었다.']);
  const x = (o) => JSON.parse(o.doc.getCursorRect(0, 0, 2)).x, full = new DocOps(new HwpDocument(await M.manuscript(HwpDocument, s))); full.insert(HERE, '가자'); assert.ok(Math.abs(x(out) - x(full)) < 0.5, '빈칸도 한 칸');
});
