// 표 고치기의 엔진 쪽 층. 화면(DOM)을 모른다. 자리(pos)는 doc-ops.js와 같고, 표는 '그 표의 아무 칸 안 자리'로 가리킨다.
// 겹친 표도 같은 함수로 다룬다(엔진의 …ByPath).
import { at } from './doc-ops.js';
import { takeFormat, giveBody } from './format-copy.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
export const HU_PER_PX = 75; // 96dpi 1px = 75 HWPUNIT
export const MM = 283; // 1mm

/** 한글의 선 종류·굵기 차례(엔진 번호) */
export { LINE_TYPES, LINE_WIDTHS } from '../ui/line-pick.js';

const covers = (c, row, col) => c.row <= row && row < c.row + c.rowSpan && c.col <= col && col < c.col + c.colSpan;
const cellIndexOf = (p) => p.cell.path[p.cell.path.length - 1].cellIndex;

/** 두 자리가 같은 표의 칸 안이면 [a, b]를 그 표 깊이로 맞춰 돌려준다(칸 번호는 다를 수 있음). 아니면 null */
export function sameTable(a, b) {
  if (!a?.cell || !b?.cell || a.sec !== b.sec || a.cell.ppi !== b.cell.ppi) return null;
  const n = Math.min(a.cell.path.length, b.cell.path.length);
  for (let i = 0; i < n; i++) {
    const s = a.cell.path[i], t = b.cell.path[i];
    if (s.controlIndex !== t.controlIndex) return null;
    if (s.cellIndex !== t.cellIndex || i === n - 1) return [cut(a, i), cut(b, i)];
    if (s.cellParaIndex !== t.cellParaIndex) return [cut(a, i), cut(b, i)];
  }
  return null;
}
function cut(p, i) {
  if (i === p.cell.path.length - 1) return p;
  const path = p.cell.path.slice(0, i + 1).map((s) => ({ ...s }));
  return { sec: p.sec, para: path[i].cellParaIndex, off: 0, cell: { ppi: p.cell.ppi, path } };
}

/** 색을 흰색 쪽이나 검은색 쪽으로 한 걸음(10%) 옮긴다. 흰색에서 시작하면 옅은 회색부터 */
export function shadeStep(color, darker) {
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(color || '') ? color.slice(1) : 'ffffff', 16), k = darker ? -25.5 : 25.5;
  return `#${[16, 8, 0].map((s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) + k))).toString(16).padStart(2, '0')).join('')}`;
}

export class TableOps {
  constructor(ops) { this.ops = ops; this.doc = ops.doc; this.#fresh(); }

  #args(p) { return [p.sec, p.cell.ppi, JSON.stringify(p.cell.path)]; }

  /** 표의 칸과 상자. 배치가 바뀔 때까지 담아 둔다 */
  #key(p) { return JSON.stringify([p.sec, p.cell.ppi, p.cell.path.map((s, i, all) => (i === all.length - 1 ? [s.controlIndex] : [s.controlIndex, s.cellIndex, s.cellParaIndex]))]); }
  #layout(p) {
    const key = this.#key(p);
    if (this.version !== this.ops.version) { this.#fresh(); this.version = this.ops.version; }
    let b = this.cache.get(key);
    if (!b) { b = this.#measure(p); this.cache.set(key, b); }
    return b;
  }
  #cellInfo(p) {
    const cells = [];
    const last = p.cell.path.length - 1;
    const n = this.ops.tableDims(p)?.cellCount || 0;
    for (let i = 0; i < n; i++) {
      const path = p.cell.path.map((s, k) => (k === last ? { ...s, cellIndex: i, cellParaIndex: 0 } : s));
      cells.push({ cellIdx: i, ...parse(this.doc.getCellInfoByPath(p.sec, p.cell.ppi, JSON.stringify(path))), w: 0, h: 0 });
    }
    return cells;
  }
  #measure(p) {
    const cells = this.#cellInfo(p);
    const at0 = new Map(cells.map((c) => [`${c.row},${c.col}`, c]));
    const boxes = [];
    let raw = [];
    try { raw = parse(this.doc.getTableCellBboxesByPath(...this.#args(p))); } catch { /* 아직 그려지지 않은 표 */ }
    for (const b of raw) {
      // 여러 쪽에 걸친 표에서 엔진이 주는 cellIdx는 쪽마다 0부터 다시 센다. 줄·칸 번호로 진짜 칸을 찾는다
      const c = at0.get(`${b.row},${b.col}`);
      if (!c) continue;
      boxes.push({ ...b, cellIdx: c.cellIdx });
      c.w = Math.max(c.w, b.w); c.h += b.h; // 쪽에 걸친 칸은 조각 높이를 더한다
    }
    return { cells, boxes };
  }
  /** 칸 상자 [{ cellIdx, row, col, rowSpan, colSpan, pageIndex, x, y, w, h }]. 쪽에 걸친 칸은 조각마다 하나 */
  boxes(p) { return this.#layout(p).boxes; }
  /** 이 쪽에 놓인 칸 상자만. 여러 쪽에 걸친 긴 표에서 다른 쪽을 배치하지 않는다 */
  boxesOn(p, page) {
    const key = this.#key(p);
    if (this.version !== this.ops.version) { this.#fresh(); this.version = this.ops.version; }
    const all = this.cache.get(key);
    if (all || typeof this.doc.getTableCellBboxesOnPage !== 'function') return (all?.boxes || this.boxes(p)).filter((b) => b.pageIndex === page);
    const k = `${key}@${page}`;
    let list = this.cache.get(k);
    if (!list) {
      let raw = [];
      try { raw = parse(this.doc.getTableCellBboxesOnPage(...this.#args(p), page)); } catch { /* 아직 그려지지 않은 표 */ }
      if (raw.length) { const at0 = new Map(this.#cellInfo(p).map((c) => [`${c.row},${c.col}`, c.cellIdx])); raw = raw.filter((b) => at0.has(`${b.row},${b.col}`)).map((b) => ({ ...b, cellIdx: at0.get(`${b.row},${b.col}`) })); }
      this.cache.set(k, list = raw);
    }
    return list;
  }
  #fresh() { this.version = null; this.cache = new Map(); }

  /** 칸 [{ cellIdx, row, col, rowSpan, colSpan, w, h }] */
  cells(p) { return this.#layout(p).cells; }
  cellAt(p, row, col) { return this.cells(p).find((c) => covers(c, row, col)) || null; }
  cell(p, idx = cellIndexOf(p)) { return this.cells(p).find((c) => c.cellIdx === idx) || null; }
  posAt(p, row, col) { const c = this.cellAt(p, row, col); return c ? this.ops.cellStart(p, c.cellIdx) : null; }

  /** 두 칸을 모서리로 하는 네모. 합친 칸이 걸치면 통째로 들어가게 넓힌다. → { r0, c0, r1, c1, cells } */
  region(p, i, j = i) {
    const all = this.cells(p);
    const a = all.find((c) => c.cellIdx === i), b = all.find((c) => c.cellIdx === j);
    if (!a || !b) return null;
    const r = { r0: Math.min(a.row, b.row), c0: Math.min(a.col, b.col), r1: Math.max(a.row + a.rowSpan, b.row + b.rowSpan) - 1, c1: Math.max(a.col + a.colSpan, b.col + b.colSpan) - 1 };
    for (let grew = true; grew;) {
      grew = false;
      r.cells = all.filter((c) => c.row <= r.r1 && c.row + c.rowSpan > r.r0 && c.col <= r.c1 && c.col + c.colSpan > r.c0);
      for (const c of r.cells) {
        const n = { r0: Math.min(r.r0, c.row), c0: Math.min(r.c0, c.col), r1: Math.max(r.r1, c.row + c.rowSpan - 1), c1: Math.max(r.c1, c.col + c.colSpan - 1) };
        if (n.r0 !== r.r0 || n.c0 !== r.c0 || n.r1 !== r.r1 || n.c1 !== r.c1) { Object.assign(r, n); grew = true; }
      }
    }
    return r;
  }

  /** 칸 안 글 전체의 [처음, 끝] */
  content(p, idx) {
    const a = this.ops.cellStart(p, idx);
    const last = at(a, this.ops.paraCount(a) - 1, 0);
    return [a, at(last, last.para, this.ops.len(last))];
  }
  text(p, idx) {
    const [a, b] = this.content(p, idx);
    return Array.from({ length: b.para + 1 }, (_, k) => { const q = at(a, k, 0); return this.ops.tracked ? this.ops.shownText(q).replaceAll('\uFFFC', '') : this.ops.text(q); }).join('\n');
  }

  // ---------------- 고치기: 고친 뒤 커서 자리를 돌려준다 ----------------
  insertRows(p, g, below, n = 1) {
    for (let k = 0; k < n; k++) this.doc.insertTableRowByPath(...this.#args(p), below ? g.r1 : g.r0, below);
    this.#fresh();
    return this.posAt(p, below ? g.r1 + 1 : g.r0, g.c0) || this.ops.cellStart(p, 0);
  }
  insertCols(p, g, right, n = 1) {
    for (let k = 0; k < n; k++) this.doc.insertTableColumnByPath(...this.#args(p), right ? g.c1 : g.c0, right);
    this.#fresh();
    return this.posAt(p, g.r0, right ? g.c1 + 1 : g.c0) || this.ops.cellStart(p, 0);
  }
  deleteRows(p, g) {
    const n = this.ops.tableDims(p).rowCount;
    if (g.r0 === 0 && g.r1 >= n - 1) return this.deleteTable(p);
    for (let r = g.r1; r >= g.r0; r--) this.doc.deleteTableRowByPath(...this.#args(p), r);
    this.#fresh();
    return this.posAt(p, Math.min(g.r0, n - (g.r1 - g.r0 + 1) - 1), g.c0) || this.ops.cellStart(p, 0);
  }
  deleteCols(p, g) {
    const n = this.ops.tableDims(p).colCount;
    if (g.c0 === 0 && g.c1 >= n - 1) return this.deleteTable(p);
    for (let c = g.c1; c >= g.c0; c--) this.doc.deleteTableColumnByPath(...this.#args(p), c);
    this.#fresh();
    return this.posAt(p, g.r0, Math.min(g.c0, n - (g.c1 - g.c0 + 1) - 1)) || this.ops.cellStart(p, 0);
  }
  deleteTable(p) {
    const path = p.cell.path, last = path[path.length - 1];
    if (this.ops.strike?.({ sec: p.sec, para: p.cell.ppi, ctrl: last.controlIndex, path: path.slice(0, -1) })) { const o = path.at(-2); this.#fresh(); return { sec: p.sec, para: o ? o.cellParaIndex : p.cell.ppi, off: 0, cell: o ? { ppi: p.cell.ppi, path: path.slice(0, -1).map((s) => ({ ...s })) } : null }; }
    if (path.length === 1) {
      this.doc.deleteTableControl(p.sec, p.cell.ppi, last.controlIndex);
      this.#fresh();
      return { sec: p.sec, para: p.cell.ppi, off: 0, cell: null };
    }
    const outer = path.slice(0, -1).map((s) => ({ ...s }));
    this.doc.deleteCellTableControlByPath(p.sec, p.cell.ppi, JSON.stringify(outer), last.controlIndex);
    this.#fresh();
    return { sec: p.sec, para: outer[outer.length - 1].cellParaIndex, off: 0, cell: { ppi: p.cell.ppi, path: outer } };
  }
  merge(p, g) {
    this.doc.mergeTableCellsByPath(...this.#args(p), g.r0, g.c0, g.r1, g.c1);
    this.#fresh();
    return this.posAt(p, g.r0, g.c0);
  }
  /** 고른 칸마다 rows줄 × cols칸으로. mergeFirst면 먼저 하나로 합친 뒤 나눈다 */
  split(p, g, rows, cols, { equalHeight = false, mergeFirst = false } = {}) {
    if (mergeFirst && g.cells.length > 1) { this.merge(p, g); g = { ...g, cells: [this.cellAt(p, g.r0, g.c0)] }; }
    if (g.cells.length === 1) this.doc.splitTableCellIntoByPath(...this.#args(p), g.cells[0].row, g.cells[0].col, rows, cols, equalHeight, false);
    else this.doc.splitTableCellsInRangeByPath(...this.#args(p), g.r0, g.c0, g.r1, g.c1, rows, cols, equalHeight);
    this.#fresh();
    return this.posAt(p, g.r0, g.c0);
  }
  clear(p, g) {
    for (const c of g.cells) { const [a, b] = this.content(p, c.cellIdx); this.ops.deleteRange(a, b); }
    this.#fresh();
  }
  /** axis: 'width' | 'height'. 칸 경계가 줄마다 달라 맞출 수 없으면 오류를 낸다 */
  equalize(p, g, axis) {
    if (p.cell.path.length !== 1) return this.#equalizeInner(p, g, axis);
    this.doc.equalizeTableCellSizes(p.sec, p.cell.ppi, p.cell.path[0].controlIndex, g.r0, g.c0, g.r1, g.c1, axis);
    this.#fresh();
    return true;
  }

  /** 겹친 표: 엔진 함수가 없어 줄(칸)마다 평균과의 차이만큼 크기를 고친다 */
  #equalizeInner(p, g, axis) {
    const [start, span, lo, hi, key] = axis === 'width' ? ['col', 'colSpan', g.c0, g.c1, 'widthDelta'] : ['row', 'rowSpan', g.r0, g.r1, 'heightDelta'];
    const all = this.cells(p).filter((c) => c[start] <= hi && c[start] + c[span] > lo);
    if (all.some((c) => c[span] !== 1)) throw new Error('칸 경계가 다릅니다');
    const size = new Map(all.map((c) => [c.cellIdx, this.props(p, c.cellIdx)[axis]]));
    const line = Array.from({ length: hi - lo + 1 }, (_, i) => Math.max(...all.filter((c) => c[start] === lo + i).map((c) => size.get(c.cellIdx))));
    const mean = Math.round(line.reduce((a, b) => a + b, 0) / line.length);
    const list = all.map((c) => ({ cellIdx: c.cellIdx, [key]: mean - size.get(c.cellIdx) })).filter((o) => o[key]);
    if (list.length) this.doc.resizeTableCellsByPath(...this.#args(p), JSON.stringify(list));
    this.#fresh();
    return true;
  }

  // ---------------- 내용에 맞춘 높이 ----------------
  /** 고치기 전에 부른다. 칸 밖이면 null */
  beginFit(p) {
    if (!p?.cell || !this.doc.getTableFitHeights) return null;
    const path = JSON.stringify(p.cell.path.map((s, i, all) => (i === all.length - 1 ? { ...s, cellIndex: 0, cellParaIndex: 0 } : s)));
    // 줄 배치가 그대로인 글자를 이어 치는 동안에는 앞에서 잰 높이가 그대로다(긴 표는 재는 데만 0.1초)
    const k = this.known, same = k && k.version + 1 === this.ops.version && k.path === path && k.sec === p.sec && k.ppi === p.cell.ppi;
    this.known = null;
    try { return { sec: p.sec, ppi: p.cell.ppi, path, before: same ? k.before : this.doc.getTableFitHeights(p.sec, p.cell.ppi, path), p }; } catch { return null; }
  }
  /** 고친 뒤에 부른다. 글이 칸보다 높아지면 한글처럼 그 줄과 표가 자라고, 계산식이 있으면 다시 센다 */
  /** steady: 줄 배치가 그대로인 고치기. 겹친 표는 높이도 그대로라 다시 재지 않는다(바깥 표가 길면 재는 데만 0.2초) */
  endFit(f, structure, grow = false, steady = false) {
    if (!f) return;
    try {
      if (this.recalc(f.p, structure ? -1 : cellIndexOf(f.p))) steady = false;
    } catch { /* 표가 사라졌거나 계산식이 없는 표 */ }
    if (steady && f.p.cell.path.length > 1) { this.known = { ...f, version: this.ops.version }; return; }
    try { if (this.doc.fitTableHeight(f.sec, f.ppi, f.path, f.before, structure && !grow)) { this.#fresh(); this.ops.steady = false; } } catch { /* 표가 사라졌다 */ }
  }

  // ---------------- 표 전체 ----------------
  tableProps(p) { return parse(this.doc.getTablePropertiesByPath(...this.#args(p))); }
  setTableProps(p, props) { this.doc.setTablePropertiesByPath(...this.#args(p), JSON.stringify(props)); this.#fresh(); }
  /** 표 크기(HWPUNIT). 칸의 비율을 지키며 늘이고 줄인다. 바꾸지 않을 쪽은 null */
  setTableSize(p, width, height) {
    const now = this.tableProps(p);
    const kw = width ? width / now.tableWidth : 1, kh = height ? height / now.tableHeight : 1;
    const list = this.cells(p).map((c) => {
      const s = this.props(p, c.cellIdx);
      // 글보다 낮게 적힌 칸은 글 높이로 그려진다. 보이는 높이에서 늘이고 줄여야 정한 크기가 된다
      return { cellIdx: c.cellIdx, widthDelta: Math.round(s.width * (kw - 1)), heightDelta: height ? Math.round(Math.max(s.height, c.h * HU_PER_PX) * kh - s.height) : 0 };
    }).filter((o) => o.widthDelta || o.heightDelta);
    if (list.length) this.doc.resizeTableCellsByPath(...this.#args(p), JSON.stringify(list));
    this.#fresh();
  }
  /** 고른 줄·칸을 저마다 이 크기(HWPUNIT)로. 표 크기도 함께 바뀐다 */
  setCellSize(p, g, width, height) {
    const all = this.cells(p).map((c) => ({ ...c, props: this.props(p, c.cellIdx) }));
    const d = new Map();
    const each = (lo, hi, start, span, key, want) => {
      if (!want) return;
      for (let i = lo; i <= hi; i++) {
        const own = all.filter((c) => c[start] === i && c[span] === 1);
        const now = own.length ? Math.max(...own.map((c) => c.props[key])) : 0;
        for (const c of all) {
          if (c[start] > i || c[start] + c[span] <= i) continue;
          const o = d.get(c.cellIdx) || { cellIdx: c.cellIdx };
          // 합친 칸은 그 줄·칸이 바뀐 만큼만. 저마다 한 칸짜리가 없으면 고르게 나눠 잡는다
          o[`${key}Delta`] = (o[`${key}Delta`] || 0) + (c[span] === 1 ? want - c.props[key] : want - (now || Math.round(c.props[key] / c[span])));
          d.set(c.cellIdx, o);
        }
      }
    };
    each(g.c0, g.c1, 'col', 'colSpan', 'width', width);
    each(g.r0, g.r1, 'row', 'rowSpan', 'height', height);
    const list = [...d.values()].filter((o) => o.widthDelta || o.heightDelta);
    if (list.length) this.doc.resizeTableCellsByPath(...this.#args(p), JSON.stringify(list));
    this.#fresh();
  }
  /** 이 줄부터 새 표로 나눈다 */
  splitTable(p, row) {
    const r = parse(this.doc.splitTableByPath(...this.#args(p), row)), n = p.cell.path.length - 1;
    this.#fresh();
    if (n) { // 표 안의 표: 뒤 표는 같은 칸의 뒤 문단에 있다
      const path = p.cell.path.map((s) => ({ ...s }));
      path[n - 1].cellParaIndex = r.backCellParaIdx;
      path[n] = { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 };
      return { sec: p.sec, para: 0, off: 0, cell: { ppi: p.cell.ppi, path } };
    }
    return this.#firstCell(p.sec, r.backParaIdx) || this.ops.cellStart(p, 0);
  }
  /** 바로 아래 표를 이 표에 붙인다 */
  joinNext(p) {
    this.doc.mergeTableWithNextByPath(...this.#args(p));
    this.#fresh();
    return this.ops.cellStart(p, cellIndexOf(p));
  }
  #firstCell(sec, ppi) {
    for (let c = 0; c < 16; c++) {
      const q = { sec, para: 0, off: 0, cell: { ppi, path: [{ controlIndex: c, cellIndex: 0, cellParaIndex: 0 }] } };
      try { if (this.ops.tableDims(q)?.rowCount) return q; } catch { /* 표가 아닌 개체 */ }
    }
    return null;
  }
  /** 줄과 칸을 서로 바꾼다 */
  transpose(p) {
    this.doc.transposeTableByPath(...this.#args(p));
    this.#fresh();
    return this.ops.cellStart(p, 0);
  }

  // ---------------- 계산 ----------------
  /** 칸에 계산식을 넣는다. digits: 소수 자리(-1이면 그대로), comma: 세 자리 쉼표 */
  formula(p, idx, text, { digits = -1, comma = false } = {}) {
    const f = `=${text.trim().replace(/^[=@]/, '')}`;
    const r = parse(this.doc.setTableCellFormula(p.sec, p.cell.ppi, p.cell.path[0].controlIndex, idx, f, `${digits < 0 ? '%g' : `%.${digits}f`}${comma ? ',' : ''}`));
    this.#fresh();
    return r;
  }
  /** 고친 칸을 쓰는 계산식을 다시 계산한다. 바뀐 칸 수 */
  recalc(p, idx = -1) {
    if (p.cell.path.length !== 1) return 0;
    const r = parse(this.doc.recalculateTableFormulas(p.sec, p.cell.ppi, p.cell.path[0].controlIndex, idx, true));
    if (r.changed?.length) this.#fresh();
    return r.changed?.length || 0;
  }
  /** 고른 칸에 A1 같은 이름을 붙인다 */
  name(row, col) {
    let s = '';
    for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s + (row + 1);
  }

  /** 앞의 채워진 칸을 보고 빈 칸을 잇는다(숫자는 같은 간격, 요일·달·가나다는 차례, 그 밖은 되풀이). 채운 칸 수 */
  autofill(p, g) {
    let n = 0;
    const lines = g.r1 > g.r0
      ? Array.from({ length: g.c1 - g.c0 + 1 }, (_, i) => g.cells.filter((c) => c.col === g.c0 + i).sort((a, b) => a.row - b.row))
      : [g.cells.slice().sort((a, b) => a.col - b.col)];
    for (const line of lines) {
      const text = line.map((c) => this.text(p, c.cellIdx).trim());
      const k = text.findIndex((s) => !s);
      if (k < 1) continue;
      const next = series(text.slice(0, k));
      for (let i = k; i < line.length; i++) {
        if (text[i]) continue;
        const [a, b] = this.content(p, line[i].cellIdx);
        this.ops.insert(this.ops.deleteRange(a, b), next(i));
        n++;
      }
    }
    this.#fresh();
    return n;
  }
  /** 숫자만 든 칸에 세 자리 쉼표를 넣거나 뺀다. 고친 칸 수 */
  commas(p, g, on) {
    let n = 0;
    for (const c of g.cells) {
      const s = this.text(p, c.cellIdx).trim();
      if (!/^-?[\d,]+(\.\d+)?$/.test(s)) continue;
      const [i, d] = s.replace(/,/g, '').split('.');
      const v = (on ? i.replace(/\B(?=(\d{3})+$)/g, ',') : i) + (d ? `.${d}` : '');
      if (v === s) continue;
      const [a] = this.content(p, c.cellIdx);
      const q = at(a, a.para, 0);
      this.ops.replaceShort(q, this.ops.len(q), v);
      n++;
    }
    this.#fresh();
    return n;
  }

  /** 숫자만 든 칸의 소수 자리를 하나 늘리거나 줄인다(줄일 때는 반올림). 고친 칸 수 */
  decimals(p, g, more) {
    let n = 0;
    for (const c of g.cells) {
      const s = this.text(p, c.cellIdx).trim(), m = /^(-?)([\d,]+)(?:\.(\d+))?$/.exec(s);
      if (!m || (!more && !m[3])) continue;
      const size = (m[3] || '').length + (more ? 1 : -1), comma = m[2].includes(',');
      let v = more ? `${m[2]}.${m[3] || ''}0` : null;
      if (!more) { // 이진 소수로 바꾸면 반올림이 어긋날 수 있어 글자로 센다
        const all = BigInt(m[2].replace(/,/g, '') + m[3].slice(0, size)) + (m[3][size] >= '5' ? 1n : 0n), t = String(all).padStart(size + 1, '0'), i = t.slice(0, t.length - size);
        v = (comma ? i.replace(/\B(?=(\d{3})+$)/g, ',') : i) + (size ? `.${t.slice(-size)}` : '');
      }
      const [a] = this.content(p, c.cellIdx), q = at(a, a.para, 0);
      this.ops.replaceShort(q, this.ops.len(q), m[1] + v);
      n++;
    }
    this.#fresh();
    return n;
  }

  props(p, idx) { return parse(this.doc.getCellPropertiesByPath(...this.#args(p), idx)); }
  setProps(p, g, props) {
    for (const c of g.cells) this.doc.setCellPropertiesByPath(...this.#args(p), c.cellIdx, JSON.stringify(props));
    this.#fresh();
  }
  /** sides: { left, right, top, bottom, innerH, innerV } 가운데 켠 자리만 line { type, width, color }으로 */
  setBorders(p, g, sides, line) {
    for (const c of g.cells) {
      const o = {};
      if (c.col === g.c0 ? sides.left : sides.innerV) o.borderLeft = line;
      if (c.col + c.colSpan - 1 === g.c1 ? sides.right : sides.innerV) o.borderRight = line;
      if (c.row === g.r0 ? sides.top : sides.innerH) o.borderTop = line;
      if (c.row + c.rowSpan - 1 === g.r1 ? sides.bottom : sides.innerH) o.borderBottom = line;
      if (Object.keys(o).length) this.doc.setCellPropertiesByPath(...this.#args(p), c.cellIdx, JSON.stringify(o));
    }
    this.#fresh();
  }

  /**
   * 크기 바꾸기. dw·dh는 HWPUNIT. how: 'table' 표 크기도 함께(Ctrl+방향키), 'line' 이웃 칸과 주고받기(Alt+방향키),
   * 'cell' 고른 줄·칸만 이웃과 주고받기(Shift+방향키)
   */
  resize(p, g, dw, dh, how = 'table') {
    const all = this.cells(p), d = new Map();
    const add = (c, k, v) => { const o = d.get(c.cellIdx) || { cellIdx: c.cellIdx }; o[k] = (o[k] || 0) + v; d.set(c.cellIdx, o); };
    const min = (cells, v, size) => (v >= 0 ? v : Math.min(0, Math.max(v, 400 - Math.min(...cells.map((c) => size(c) * HU_PER_PX)))));
    const dims = this.ops.tableDims(p);
    const axis = (delta, key, start, span, lo, hi, count, size, inside) => {
      if (!delta) return;
      if (how === 'table') {
        const hit = all.map((c) => [c, Math.min(c[start] + c[span] - 1, hi) - Math.max(c[start], lo) + 1]).filter(([, n]) => n > 0);
        const v = min(hit.filter(([c]) => c[span] === 1).map(([c]) => c), delta, size);
        for (const [c, n] of hit) add(c, key, v * n);
        return;
      }
      if (hi === count - 1) return; // 표 바깥 경계에는 주고받을 이웃이 없다. 한글도 그대로 둔다
      const near = all.filter((c) => c[start] + c[span] - 1 === hi && (how !== 'cell' || inside(c)));
      const far = all.filter((c) => c[start] === hi + 1 && (how !== 'cell' || inside(c)));
      // 글이 높이를 정한 줄은 줄어들 수 없으므로 주고받지도 않는다(한글도 그대로 둔다)
      if (key === 'heightDelta' && (delta > 0 ? far : near).some((c) => this.props(p, c.cellIdx).height < c.h * HU_PER_PX - 8)) return;
      const v = delta > 0 ? -min(far, -delta, size) : min(near, delta, size);
      for (const c of near) add(c, key, v);
      for (const c of far) add(c, key, -v);
    };
    axis(dw, 'widthDelta', 'col', 'colSpan', g.c0, g.c1, dims.colCount, (c) => c.w, (c) => c.row <= g.r1 && c.row + c.rowSpan > g.r0);
    axis(dh, 'heightDelta', 'row', 'rowSpan', g.r0, g.r1, dims.rowCount, (c) => c.h, (c) => c.col <= g.c1 && c.col + c.colSpan > g.c0);
    // 높이는 파일에 적힌 값이 글 높이보다 작을 수 있다. 보이는 높이에서 늘고 줄게 맞춘다
    for (const o of d.values()) {
      if (!o.heightDelta) continue;
      const shown = this.cell(p, o.cellIdx).h * HU_PER_PX;
      const stored = this.props(p, o.cellIdx).height;
      if (o.heightDelta < 0 && stored < shown - 8) { o.heightDelta = 0; continue; } // 글이 높이를 정한 줄은 더 줄지 않는다
      o.heightDelta = Math.round(o.heightDelta + (stored < shown ? shown - stored : 0));
    }
    const list = [...d.values()].filter((o) => o.widthDelta || o.heightDelta);
    if (list.length) this.doc.resizeTableCellsByPath(...this.#args(p), JSON.stringify(list));
    this.#fresh();
  }

  // ---------------- 복사·붙이기(칸 글) ----------------
  /** 고른 칸의 글 → { rows: [[글, …]], text(탭으로 나눔), html(표) } */
  copy(p, g) {
    const rows = [];
    let html = '<table border="1" style="border-collapse:collapse">';
    const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    for (let r = g.r0; r <= g.r1; r++) {
      const row = [];
      html += '<tr>';
      for (let c = g.c0; c <= g.c1; c++) {
        const cell = g.cells.find((x) => covers(x, r, c));
        const own = cell && cell.row === r && cell.col === c;
        const t = own ? this.text(p, cell.cellIdx) : '';
        row.push(own ? t : null);
        if (own) html += `<td${cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : ''}${cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : ''}>${t.split('\n').map((s) => `<p>${esc(s)}</p>`).join('')}</td>`;
      }
      html += '</tr>';
      rows.push(row);
    }
    return { rows, text: rows.map((r) => r.map((t) => (t || '').replace(/[\n\t]/g, ' ')).join('\t')).join('\n'), html: `${html}</table>` };
  }

  /** 고른 칸들의 셀 모양과 첫 글자의 글자·문단 모양 [{ r, c, f }] (r, c는 고른 네모 안의 자리). 칸이 아주 많으면 null */
  looks(p, g) {
    if (g.cells.length > 2000) return null;
    const every = { body: 'both', cell: { props: true, border: true, fill: true } };
    return g.cells.map((x) => { const caret = this.ops.cellStart(p, x.cellIdx); return { r: x.row - g.r0, c: x.col - g.c0, f: takeFormat({ ops: this.ops, table: this, caret, cellPos: caret, char: this.ops.charProps(caret) }, every) }; });
  }
  /** 담아 둔 셀 모양을 (row, col)부터 입힌다 */
  giveLooks(p, row, col, list) {
    for (const { r, c, f } of list) {
      const x = this.cellAt(p, row + r, col + c); if (!x || x.row !== row + r || x.col !== col + c) continue;
      this.doc.setCellPropertiesByPath(...this.#args(p), x.cellIdx, JSON.stringify(f.cell));
      giveBody(f, this.ops, ...this.content(p, x.cellIdx));
    }
    this.#fresh();
  }

  /** 글 표를 (row, col)부터 칸마다 바꿔 넣는다. 표 밖으로 나간 칸 수를 돌려준다 */
  fill(p, row, col, rows) {
    let out = 0;
    rows.forEach((line, r) => line.forEach((t, c) => {
      if (t == null) return;
      const cell = this.cellAt(p, row + r, col + c);
      if (!cell || cell.row !== row + r || cell.col !== col + c) { out++; return; }
      const [a, b] = this.content(p, cell.cellIdx);
      this.ops.insert(this.ops.deleteRange(a, b), t);
    }));
    this.#fresh();
    return out;
  }
}

const CYCLES = ['월화수목금토일', '가나다라마바사아자차카타파하', 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ', '갑을병정무기경신임계', '자축인묘진사오미신유술해', '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'].map((s) => [...s]);
CYCLES.push(CYCLES[0].map((d) => `${d}요일`));

/** 자동 채우기에 쓸 내 목록 */
export const lists = () => { try { const v = JSON.parse(localStorage.getItem('openduru-fill-lists') || '[]'); return Array.isArray(v) ? v.filter((l) => Array.isArray(l) && l.length > 1 && l.every((s) => typeof s === 'string' && s)) : []; } catch { return []; } };
export const keepLists = (v) => { try { localStorage.setItem('openduru-fill-lists', JSON.stringify(v)); return true; } catch { return false; } };

/** 앞 글들을 보고 i번째 글을 만드는 함수 */
export function series(head) {
  // 앞뒤 글이 같고 가운데 숫자만 다른 글(1반, 2반 / 10:00 …). 숫자 하나만 보고도 1씩 잇는다
  const m = head.map((s) => /^(.*?)(-?\d+(?:\.\d+)?)(\D*)$/.exec(s));
  if (m.every((x) => x && x[1] === m[0][1] && x[3] === m[0][3])) {
    const v = m.map((x) => Number(x[2])), d = v.length > 1 ? v[1] - v[0] : 1;
    if (v.every((x, i) => Math.abs(x - v[0] - d * i) < 1e-9)) {
      const point = Math.max(...m.map((x) => (x[2].split('.')[1] || '').length));
      const pad = /^0\d/.test(m[0][2]) ? m[0][2].length : 0;
      return (i) => m[0][1] + (v[0] + d * i).toFixed(point).padStart(pad, '0') + m[0][3];
    }
  }
  for (const c of [...lists(), ...CYCLES]) {
    const at0 = c.indexOf(head[0]);
    if (at0 >= 0 && head.every((s, i) => s === c[(at0 + i) % c.length])) return (i) => c[(at0 + i) % c.length];
  }
  return (i) => head[i % head.length];
}
