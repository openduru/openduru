// 엔진 0051: 각주 안 표의 칸 고치기, 표 칸 안 개체의 앞뒤 차례
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { Lost } = await import('../src/convert/doc/model.js');
const { writeHwpx } = await import('../src/convert/doc/write-hwpx.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; }, same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };
const blank = blankBytes(HwpDocument, 'hwpx'), char = { font: '함초롬바탕', size: 10, color: '#000000' };
const P = (...runs) => ({ t: 'p', shape: { align: 'left', line: { pct: 160 } }, mark: char, runs: runs.map((r) => (typeof r === 'string' ? { text: r, char } : r)) });
const line = { w: 0.4, color: '#000000' }, side = { top: line, bottom: line, left: line, right: line };
const T = (tag, more = {}) => ({ t: 'table', widths: [100, 100], heights: [16, 16], cells: [0, 1, 2, 3].map((i) => ({ row: i >> 1, col: i & 1, rs: 1, cs: 1, ...side, blocks: [P(tag + '영일이삼'[i])] })), ...more });
const make = async (blocks) => new HwpDocument(await writeHwpx({ lost: new Lost(), sections: [{ page: { w: 595, h: 842, left: 85, right: 85, top: 85, bottom: 70, head: 42, foot: 42 }, cols: { n: 1, gap: 0 }, heads: [], blocks }] }, blank));
const note = (...blocks) => ({ note: { end: false, blocks } });
const runs = (d, page = 0) => JSON.parse(d.getPageTextLayout(page)).runs, find = (d, text, page = 0) => runs(d, page).find((r) => r.text.trim() === text);
const ZERO = { x: 0, y: 0, wrap: 'top' };

// 각주 안 표의 칸: 누르기, 커서 자리, 고르기, 글·문단·줄·칸 고치기, 저장 뒤 유지
{
  const d = await make([P('본문', note(P('앞'), T('가'), P('뒤')), ' 둘', note(T('나', { float: ZERO }), P('')), ' 끝')]), ops = new DocOps(d);
  for (const [word, host] of [['가일', 1], ['나삼', 0]]) {
    const r = find(d, word), p = ops.hit(0, r.x + 1, r.y + 4);
    ok(p?.cell?.path.length === 2, `${word}: 표 칸을 누른다`);
    same(ops.text(p), word); same(p.cell.path[0].cellParaIndex, host);
    ok(ops.noteOf(p), '각주 안임을 안다');
    const at0 = { ...p, off: 0 }, c = ops.rect(at0);
    ok(Math.abs(c.x - r.x) < 1 && Math.abs(c.y - r.y) < 6, `${word}: 커서가 글자 앞에`);
    const q = ops.insert({ ...p, off: 2 }, ' 추가한 글입니다. 칸보다 길어서 줄이 바뀝니다');
    ok(q.off > 20); ok(ops.rect(q).y > ops.rect(at0).y, '칸 안에서 줄이 바뀐다');
    const rects = ops.selectionRects(at0, q); ok(rects.length > 1 && rects.every((x) => x.width > 0), '줄마다 고른 자리');
    const s = ops.split(q); same(s.para, 1); same(ops.paraCount(p), 2);
    ops.mergeBack(s);
    same(ops.paraCount(p), 1);
    const path = JSON.stringify(p.cell.path), dims = () => JSON.parse(d.getTableDimensionsByPath(p.sec, p.cell.ppi, path));
    d.insertTableRowByPath(p.sec, p.cell.ppi, path, 0, true); same(dims().rowCount, 3);
    d.insertTableColumnByPath(p.sec, p.cell.ppi, path, 0, true); same(dims().colCount, 3);
    same(ops.settled({ sec: p.sec, para: host, off: 0, cell: { ppi: p.cell.ppi, path: p.cell.path.slice(0, 1) } }).box.kind, 'footnote', '표를 빠져나오면 각주');
  }
  const words = (x) => runs(x).map((r) => r.text.trim()).filter(Boolean).sort();
  for (const k of ['exportHwp', 'exportHwpx']) { const e = new HwpDocument(d[k]()); same(words(e), words(d), k); e.free(); }
  d.free();
}

// 표로 시작하는 각주의 번호는 번호가 적힌 문단에
{
  const d = await make([P('본문', note(T('가'), P('끝')))]), svg = d.renderPageSvg(0);
  const top = (ch) => Number(new RegExp(`y="([\\d.]+)"[^>]*>${ch}<`).exec(svg)[1]), num = [...svg.matchAll(/y="([\d.]+)"[^>]*>1<|translate\([\d.]+,([\d.]+)\)[^>]*>1</g)].map((m) => Number(m[1] || m[2]));
  ok(num.some((y) => Math.abs(y - top('끝')) < 6), '번호와 글이 한 줄에');
  d.free();
}

// 표 칸 안 개체의 차례: 그리는 순서가 바뀌고 저장 뒤에도 남는다
{
  const box = (tag, x) => ({ t: 'table', box: true, widths: [60], heights: [24], cells: [{ row: 0, col: 0, rs: 1, cs: 1, margin: { l: 2, r: 2, t: 2, b: 2 }, ...side, blocks: [P(tag)] }], float: { x, y: x / 2, wrap: 'front' } });
  const t = T('칸', { widths: [200, 200] }); t.cells[0].blocks = [box('갑', 0), box('을', 20), box('병', 40), P('글')];
  const d = await make([t]), seq = (x) => [...x.renderPageSvg(0).matchAll(/>(갑|을|병)</g)].map((m) => m[1]).join('');
  const o = JSON.parse(d.getPageControlLayout(0)).controls.find((c) => c.cellPath?.length && c.type !== 'table');
  const move = (mode) => { const r = JSON.parse(d.setControlZOrderByPath(o.secIdx, o.parentParaIdx ?? o.paraIdx, JSON.stringify(o.cellPath), o.controlIdx, mode)); return [r.moved, seq(d)]; };
  same(seq(d), '갑을병');
  same(move('front'), [true, '을병갑']); same(move('backward'), [true, '을갑병']); same(move('back'), [true, '갑을병']);
  same(move('back'), [false, '갑을병'], '맨 뒤에서는 그대로');
  same(move('forward'), [true, '을갑병']); same(move('front'), [true, '을병갑']);
  for (const k of ['exportHwp', 'exportHwpx']) { const e = new HwpDocument(d[k]()); same(seq(e), '을병갑', k); e.free(); }
  d.free();
}
console.log(`엔진 0051: ${pass}개 통과`);
