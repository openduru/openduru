// 문서 비교: 표의 줄·칸과 그림·도형이 어떻게 달라졌는지. 화면 없이 셈만 한다.
import { either } from '../i18n/index.js';
import { at } from './doc-ops.js';
import { walk } from './find-ops.js';
import { TableOps } from './table-ops.js';
import { compareParagraphs, matches } from './compare-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const NAMES = { image: '그림', group: '묶은 개체', line: '선', rect: '사각형', ellipse: '타원', arc: '호', polygon: '다각형', curve: '곡선', shape: '도형', path: '도형', equation: '수식', ole: '차트·OLE' };
const mm = (px) => Math.round(px * 25.4 / 96);
const spot = (p) => JSON.stringify([p.sec, p.para, p.cell && [p.cell.ppi, p.cell.path.map((s) => [s.controlIndex, s.cellIndex, s.cellParaIndex])]]);

/** 문서의 표와 개체 → { tables: [{ p, text, rows, cols, cells }], objects: [{ p, kind, w, h, sum }] } */
export function partsOf(ops) {
  const t = new TableOps(ops), tables = [], objects = [], seen = new Set();
  for (const { p, cell } of walk(ops)) {
    if (!cell) continue;
    const id = JSON.stringify([p.sec, p.cell.ppi, p.cell.path.slice(0, -1), p.cell.path.at(-1).controlIndex]); if (seen.has(id)) continue; seen.add(id);
    const d = ops.tableDims(p); if (!d) continue;
    const cells = t.cells(p).map((c) => ({ row: c.row, col: c.col, rs: c.rowSpan, cs: c.colSpan, text: t.text(p, c.cellIdx) }));
    const line = (k, n) => Array.from({ length: n }, (_, i) => ({ text: cells.filter((c) => c[k] === i).map((c) => c.text).join(' │ ') }));
    tables.push({ p, text: cells.map((c) => c.text).join('\n'), cells, rows: line('row', d.rowCount), cols: line('col', d.colCount) });
  }
  const { doc } = ops, once = new Set();
  for (let i = 0; i < doc.pageCount(); i++) {
    let list = []; try { list = parse(doc.getPageControlLayout(i)).controls || []; } catch { /* 없는 쪽 */ }
    for (const c of list) {
      if (!NAMES[c.type] || c.controlIdx == null || c.secIdx == null) continue;
      const path = c.cellPath?.length ? c.cellPath : null, host = path ? c.parentParaIdx : c.paraIdx, id = JSON.stringify([c.secIdx, host, path, c.controlIdx]); if (once.has(id)) continue; once.add(id);
      const p = path ? at({ sec: c.secIdx, para: 0, off: 0, cell: { ppi: host, path } }, path.at(-1).cellParaIndex, 0) : { sec: c.secIdx, para: host, off: 0, cell: null };
      let sum = 0; if (c.type === 'image') try { const b = doc.getControlImageData(c.secIdx, host, path ? JSON.stringify(path) : '', c.controlIdx); sum = b.length; for (let k = 0, step = Math.max(1, b.length >> 14); k < b.length; k += step) sum = (Math.imul(sum, 31) + b[k]) | 0; } catch { /* 읽지 못한 그림 */ }
      objects.push({ p, kind: c.type, w: mm(c.w), h: mm(c.h), sum });
    }
  }
  return { tables, objects };
}

/** 줄(또는 칸)이 어디서 늘고 줄었나. 수가 같으면 글만 바뀐 것이라 말하지 않는다 */
function lines(a, b, name) {
  if (a.length === b.length) return [];
  const r = compareParagraphs(a, b), del = [], add = []; let i = 0, j = 0;
  for (const x of r) { if (x.a) i++; if (x.b) j++; if (x.kind === 'del') del.push(i); else if (x.kind === 'add') add.push(j); }
  // 통째로 다르게 적은 줄은 지움과 더함으로 나온다. 수의 차이만큼만 남긴다
  while (del.length && add.length) { const k = del.length > add.length ? del : add, o = k === del ? add : del, v = o.pop(); let best = 0; k.forEach((n, q) => { if (Math.abs(n - v) < Math.abs(k[best] - v)) best = q; }); k.splice(best, 1); }
  const say = (l, tail) => (l.length ? [`표의 ${l.length > 6 ? `${l.slice(0, 6).join(', ')}번째 ${name} 등 ${l.length}${name}` : `${l.join(', ')}번째 ${name}`}${tail}`] : []);
  return [...say(del, '이 빠짐(원본에서 센 차례)'), ...say(add, '이 더해짐')];
}
/** 짝지은 두 표의 차이 */
export function tableDiff(a, b) {
  const out = [...lines(a.rows, b.rows, either('줄', 'row')), ...lines(a.cols, b.cols, either('칸', 'column'))];
  if (!out.length) {
    const key = (c) => `${c.row},${c.col}`, B = new Map(b.cells.map((c) => [key(c), c])), bad = [];
    for (const c of a.cells) { const x = B.get(key(c)); if (x ? x.rs !== c.rs || x.cs !== c.cs : c.rs * c.cs > 1) bad.push(`${c.row + 1}번째 줄 ${c.col + 1}번째 칸`); }
    if (bad.length) out.push(`합친 칸이 다름: ${bad.slice(0, 4).join(', ')}${bad.length > 4 ? ` 등 ${bad.length}곳` : ''}`);
  }
  return out;
}

/** 견준 줄(rows)에 표와 개체의 차이를 더한다 */
export function markParts(rows, A, B) {
  const find = (side, p) => { const k = spot(at(p, p.para, 0)); return rows.findIndex((r) => r[side]?.p && spot(at(r[side].p, r[side].p.para, 0)) === k); };
  const note = (r, what) => { r.what = [...(r.what || []), ...what]; if (r.kind === 'same') r.kind = 'look'; };
  for (const t of compareParagraphs(A.tables, B.tables)) if (t.a && t.b) { const what = tableDiff(t.a, t.b), i = what.length ? find('b', t.b.p) : -1; if (i >= 0) note(rows[i], what); }
  // 개체: 똑같은 것끼리 먼저, 그 사이에 남은 것은 종류가 같으면 바뀐 것으로
  const a = A.objects, b = B.objects, same = (x, y) => x.kind === y.kind && x.w === y.w && x.h === y.h && x.sum === y.sum, pairs = [], put = [];
  const hit = matches(a, b, same) || []; let i = 0, j = 0;
  for (const [x, y] of [...hit, [a.length, b.length]]) {
    const P = a.slice(i, x), Q = b.slice(j, y), k = matches(P, Q, (m, n) => m.kind === n.kind) || [];
    pairs.push(...k.map(([m, n]) => [P[m], Q[n]]), ...P.filter((_, m) => !k.some((v) => v[0] === m)).map((v) => [v, null]), ...Q.filter((_, n) => !k.some((v) => v[1] === n)).map((v) => [null, v]));
    i = x + 1; j = y + 1;
  }
  const show = (o) => o && { p: o.p, text: `[${NAMES[o.kind]} ${o.w}×${o.h}mm]`, where: o.p.cell ? '표' : '개체' };
  for (const [x, y] of pairs) {
    const r = { kind: !y ? 'del' : !x ? 'add' : 'look', a: show(x), b: show(y) };
    if (x && y) r.what = [...(x.sum !== y.sum ? ['다른 그림으로 바뀜'] : []), ...(x.w !== y.w || x.h !== y.h ? [`크기 ${x.w}×${x.h}mm → ${y.w}×${y.h}mm`] : [])];
    put.push([y ? find('b', y.p) : find('a', x.p), r]);
  }
  for (const [n, r] of put.map((v, k) => [...v, k]).sort((m, n) => n[0] - m[0] || n[2] - m[2])) rows.splice(n < 0 ? rows.length : n + 1, 0, r);
  return rows;
}
