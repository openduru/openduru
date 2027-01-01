// 표의 칸 고르기(칸 블록)와 경계 끌기. 글쇠와 모양은 한글을 따른다:
// F5 한 번 = 칸 하나, 두 번 = 늘리기, 세 번 = 표 전체, F7 = 칸(세로) 전체, F8 = 줄(가로) 전체, Esc = 그만.
// Ctrl+누르기 = 띄엄띄엄 고르기, F11 또는 바깥 테두리 누르기 = 표를 통째로(개체로) 고르기.
import { TableOps, sameTable, MM, HU_PER_PX } from './table-ops.js';
import { sameBox } from './doc-ops.js';

const EDGE = 3.5; // 경계로 치는 거리(화면 px)

export class TableSelect {
  constructor(editor, { onCommand }) {
    this.ed = editor;
    this.onCommand = onCommand; // (이름) → 표 탭·메뉴와 같은 명령
    // { p: 표 안 자리, a: 시작 칸, f: 끝 칸, mode: 1 칸 하나 | 2 늘리기, picked: 띄엄띄엄 고른 칸 번호, object: 표를 통째로 골랐나 }
    this.block = null;
    this.ops = null;
  }

  attach(ops) { this.ops = ops ? new TableOps(ops) : null; this.block = null; this.edge = null; }

  // ---------------- 고른 칸 ----------------
  /** 고른 네모(블록이 없으면 커서가 든 칸 하나). 표 밖이면 null. 띄엄띄엄 골랐으면 loose이고 cells만 믿는다 */
  region() {
    const b = this.block;
    if (b?.picked) {
      const cells = this.ops.cells(b.p).filter((c) => b.picked.has(c.cellIdx));
      if (!cells.length) return null;
      const lo = (k) => Math.min(...cells.map((c) => c[k])), hi = (k, s) => Math.max(...cells.map((c) => c[k] + c[s])) - 1;
      return { r0: lo('row'), c0: lo('col'), r1: hi('row', 'rowSpan'), c1: hi('col', 'colSpan'), cells, loose: cells.length > 1 };
    }
    if (b) return this.ops.region(b.p, b.a, b.f);
    const c = this.ed.caret;
    return c?.cell && this.ops?.cell(c) ? this.ops.region(c, this.#idx(c)) : null;
  }
  get pos() { return this.block?.p || this.ed.caret; }
  #idx(p) { return p.cell.path[p.cell.path.length - 1].cellIndex; }

  select(p, a, f, mode = 2, seal = true) {
    this.block = { p, a, f, mode };
    this.ed.objects.sel = null;
    this.ed.anchor = null; this.ed.blockMode = 0; this.ed.pending = null;
    this.ed.caret = this.ops.ops.cellStart(p, f);
    this.ed.prefX = -1;
    if (seal) this.ed.history.seal();
    this.ed.paint();
  }
  /** 표를 통째로 고른다. 이때 P·글쇠·메뉴는 표 전체에 듣고 Delete는 표를 지운다 */
  selectObject(p = this.pos, seal = true) {
    if (!p?.cell) return;
    const d = this.ops.ops.tableDims(p);
    if (!d) return;
    this.select(p, this.ops.cellAt(p, 0, 0).cellIdx, this.ops.cellAt(p, d.rowCount - 1, d.colCount - 1).cellIdx, 2, seal);
    this.block.object = true;
    this.ed.paint(false);
  }
  leave(paint = true) { if (!this.block) return; this.block = null; if (paint) this.ed.paint(false); }

  selectCell() { const c = this.ed.caret; if (c?.cell && this.ops.cell(c)) this.select(c, this.#idx(c), this.#idx(c), 1); }
  selectLine(kind) { // 'row' | 'col' | 'table'
    const g = this.region(), p = this.pos;
    if (!g) return;
    const d = this.ops.ops.tableDims(p);
    const [r0, r1] = kind === 'row' ? [g.r0, g.r1] : [0, d.rowCount - 1];
    const [c0, c1] = kind === 'col' ? [g.c0, g.c1] : [0, d.colCount - 1];
    this.select(p, this.ops.cellAt(p, r0, c0).cellIdx, this.ops.cellAt(p, r1, c1).cellIdx);
  }

  /** F5: 칸 하나 → 늘리기 → 표 전체 */
  cycle() {
    if (!this.block) { this.selectCell(); return; }
    if (this.block.mode === 1) { this.block.mode = 2; this.ed.paint(false); return; }
    this.selectLine('table');
  }

  #move(dr, dc, extend) {
    const b = this.block, c = this.ops.cell(b.p, b.f);
    if (!c) return;
    const row = dr > 0 ? c.row + c.rowSpan : dr < 0 ? c.row - 1 : c.row;
    const col = dc > 0 ? c.col + c.colSpan : dc < 0 ? c.col - 1 : c.col;
    const n = this.ops.cellAt(b.p, row, col);
    if (n) this.select(b.p, extend ? b.a : n.cellIdx, n.cellIdx, b.mode);
  }

  /** 칸 블록일 때의 글쇠. 처리했으면 true */
  key(e, mod, code, done) {
    const k = e.key, alt = e.altKey, shift = e.shiftKey;
    const plain = !mod && !alt && !shift;
    if (k === 'F5' && plain && this.ed.caret?.cell) { done(); this.cycle(); return true; }
    if (k === 'F5' && shift && !mod && !alt && this.ed.caret?.cell) { done(); this.selectCell(); if (this.block) { this.block.mode = 2; this.ed.paint(false); } return true; }
    if (k === 'F11' && plain && this.ed.caret?.cell && (this.block || this.ops.ops.tableDims(this.ed.caret))) { done(); this.selectObject(); return true; }
    const sum = mod && shift && !alt && this.ed.caret?.cell && { h: 'sum-row', v: 'sum-col', j: 'average-row', b: 'average-col', k: 'product-row', n: 'product-col', ...(this.block ? { s: 'block-sum', a: 'block-average', p: 'block-product' } : {}) }[code];
    if (sum) { done(); this.onCommand(sum); return true; }
    if (!this.block) return false;
    if (!k.startsWith('Arrow')) this.flush();
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(k)) return true;
    if (k === 'Escape') { done(); this.leave(); return true; }
    if (this.block.object && this.ed.objects.commonKey(e, mod, code, done)) return true;
    if (k === 'F7' && plain) { done(); this.selectLine('col'); return true; }
    if (k === 'F8' && plain) { done(); this.selectLine('row'); return true; }
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[k];
    if (d) {
      done();
      if (this.block.object && plain) { if (!this.ed.objects.nudge(d[1], d[0])) this.leave(); }
      else if (mod || alt || shift) this.resizeBy(d[1] * MM, d[0] * MM, mod ? 'table' : alt ? 'line' : 'cell');
      else { this.flush(); this.#move(d[0], d[1], this.block.mode === 2); }
      return true;
    }
    if ((k === 'Delete' || k === 'Backspace') && !mod && !alt) { done(); this.onCommand(this.block.object ? 'table-delete' : 'cell-clear'); return true; }
    if (mod && !alt && !shift && code === 'e') { done(); this.onCommand('cell-clear'); return true; }
    if (mod && !alt && !shift && code === 'a') { done(); this.selectLine('table'); return true; }
    if (plain && (k.length === 1 || k === 'Process')) { // 한글 입력 상태에서도 글쇠 자리로 알아본다
      done();
      const cmd = { m: 'cell-merge', s: 'cell-split', l: 'cell-border', b: 'cell-border', c: 'cell-fill', f: 'cell-fill', ...(this.block.object ? { t: 'table-transpose' } : {}), h: 'same-height', w: 'same-width', p: 'cell-props', a: 'autofill' }[code];
      this.ed.afterIme(e, () => { if (cmd) this.onCommand(this.block?.object && cmd === 'cell-props' ? 'object-props' : cmd); });
      return true;
    }
    if (k === 'Tab' || k === 'Enter' || k === 'Home' || k === 'End' || k.startsWith('Page')) this.leave();
    return false;
  }

  /** 글쇠를 누르고 있으면 밀린 만큼 모아 화면마다 한 번만 바꾼다 */
  resizeBy(dw, dh, how) {
    if (this.pending && this.pending.how !== how) this.flush();
    if (!this.region()) return;
    this.pending ||= { dw: 0, dh: 0, how, frame: requestAnimationFrame(() => this.flush()) };
    this.pending.dw += dw; this.pending.dh += dh;
  }
  /** 모아 둔 크기 바꾸기를 문서에 넣는다. 다른 일을 하기 전에 부른다 */
  flush() {
    const n = this.pending;
    if (!n) return;
    this.pending = null;
    cancelAnimationFrame(n.frame);
    const g = this.region();
    if (g && (n.dw || n.dh)) this.#resize(this.pos, g, n.dw, n.dh, n.how, 'cell-size');
  }
  #resize(p, g, dw, dh, how, group) {
    return this.ed.edit(() => { this.ops.resize(p, g, dw, dh, how); return this.ed.caret; }, { group, keepBlock: true, table: true, grow: true, batch: true, on: p });
  }

  // ---------------- 마우스 ----------------
  /** 끄는 중 자리가 시작 칸을 벗어나 같은 표의 다른 칸이면 칸 블록으로. 처리했으면 true */
  drag(start, p) {
    if (!start || !p) return false;
    const t = !this.block && sameBox(start, p) ? null : sameTable(start, p);
    if (!t) return !!this.block;
    const a = this.#idx(t[0]), f = this.#idx(t[1]);
    if (!this.block && a === f) return false;
    if (this.block?.a !== a || this.block?.f !== f) this.select(t[0], a, f);
    return true;
  }
  /** Shift 누르기: 커서 칸(또는 블록 시작)에서 누른 칸까지 */
  shiftClick(p) {
    const from = this.block ? this.ops.ops.cellStart(this.block.p, this.block.a) : this.ed.caret;
    const t = sameTable(from, p);
    if (!t || (!this.block && sameBox(from, p))) return false;
    this.select(t[0], this.#idx(t[0]), this.#idx(t[1]));
    return true;
  }
  /** Ctrl+누르기: 고른 칸에 더하거나 뺀다. 표 칸이 아니면 false */
  toggleClick(p) {
    if (!p.cell) return false;
    const t = this.block && sameTable(this.block.p, p);
    const q = t ? t[1] : p, idx = this.#idx(q);
    const picked = new Set(t ? this.region().cells.map((c) => c.cellIdx) : []);
    if (!picked.delete(idx)) picked.add(idx);
    if (!picked.size) { this.leave(); return true; }
    this.select(q, idx, idx);
    this.block.picked = picked;
    this.ed.paint(false);
    return true;
  }
  contains(p) {
    const t = this.block && sameTable(this.block.p, p);
    return !!t && this.region().cells.some((c) => c.cellIdx === this.#idx(t[1]));
  }

  /** 점 가까이의 칸 경계 { p, axis: 'x'|'y', g, at, page, outer } 또는 null. 표의 왼쪽·위 테두리는 axis가 null(고르기만).
   *  scale: 문서 px → 화면 px */
  edgeAt(page, x, y, scale) {
    const near = EDGE / scale;
    let p = null;
    for (const [dx, dy] of [[0, 0], [-near * 1.5, 0], [0, -near * 1.5], [near * 1.5, 0], [0, near * 1.5]]) { const q = this.ops.ops.hit(page, x + dx, y + dy); if (q?.cell) { p = q; break; } }
    for (; p; p = p.cell.path.length > 1 ? { sec: p.sec, para: 0, off: 0, cell: { ppi: p.cell.ppi, path: p.cell.path.slice(0, -1) } } : null) {
      const d = this.ops.ops.tableDims(p);
      for (const b of this.ops.boxesOn(p, page)) {
        const iny = y >= b.y - near && y <= b.y + b.h + near, inx = x >= b.x - near && x <= b.x + b.w + near;
        const right = b.col + b.colSpan - 1, bottom = b.row + b.rowSpan - 1;
        if (iny && Math.abs(x - b.x - b.w) <= near) return { p, axis: 'x', g: { r0: b.row, r1: bottom, c0: right, c1: right }, at: b.x + b.w, page, box: { row: b.row, col: b.col }, outer: right === d.colCount - 1 };
        if (inx && Math.abs(y - b.y - b.h) <= near) return { p, axis: 'y', g: { r0: bottom, r1: bottom, c0: b.col, c1: right }, at: b.y + b.h, page, box: { row: b.row, col: b.col }, outer: bottom === d.rowCount - 1 };
        if ((iny && !b.col && Math.abs(x - b.x) <= near) || (inx && !b.row && Math.abs(y - b.y) <= near)) return { p, axis: null, page };
      }
    }
    return null;
  }
  /** 끄는 경계를 edge.to까지 문서에서 옮긴다. 세로 경계는 이웃 칸과 주고받고(표 끝은 표가 커짐), 가로 경계는 그 줄만 커진다.
   *  끄는 동안 여러 번 불러도 되돌리기는 한 번이다 */
  dragEdge(edge) {
    const hu = Math.round((edge.to - edge.at) * HU_PER_PX);
    if (Math.abs(hu) < 38) return;
    const x = edge.axis === 'x';
    if (!edge.started) { edge.started = true; this.ed.history.seal(); }
    if (!this.#resize(edge.p, edge.g, x ? hu : 0, x ? 0 : hu, x && !edge.outer ? 'line' : 'table', 'edge')) return;
    edge.done = true;
    // 글보다 좁게 줄일 수 없는 줄처럼 덜 움직였을 수 있다. 실제로 놓인 경계에서 이어 간다
    const b = this.ops.boxesOn(edge.p, edge.page).filter((c) => c.row === edge.box.row && c.col === edge.box.col).pop();
    if (b) edge.at = x ? b.x + b.w : b.y + b.h;
  }

  // ---------------- 그리기 ----------------
  paint(page, el, pct, size) {
    const g = this.block && this.region();
    if (!g) return;
    if (this.block.object) { // 표를 통째로 고른 모양: 바깥 둘레에 줄과 모서리 점
      const all = this.ops.boxesOn(this.block.p, page);
      if (!all.length) return;
      const x = Math.min(...all.map((b) => b.x)), y = Math.min(...all.map((b) => b.y));
      const m = document.createElement('div');
      m.className = 'od-tblbox';
      m.innerHTML = '<i></i>'.repeat(4);
      Object.assign(m.style, { left: pct(x, size.width), top: pct(y, size.height), width: pct(Math.max(...all.map((b) => b.x + b.w)) - x, size.width), height: pct(Math.max(...all.map((b) => b.y + b.h)) - y, size.height) });
      el.appendChild(m);
      return;
    }
    const ids = new Set(g.cells.map((c) => c.cellIdx));
    for (const b of this.ops.boxesOn(this.block.p, page)) {
      if (!ids.has(b.cellIdx)) continue;
      const m = document.createElement('div');
      m.className = 'od-cell';
      Object.assign(m.style, { left: pct(b.x, size.width), top: pct(b.y, size.height), width: pct(b.w, size.width), height: pct(b.h, size.height) });
      el.appendChild(m);
      if (b.cellIdx === this.block.f) {
        const dot = document.createElement('i');
        dot.className = `od-celldot${this.block.mode === 2 ? ' ext' : ''}`;
        Object.assign(dot.style, { left: pct(b.x + b.w / 2, size.width), top: pct(b.y + b.h / 2, size.height) });
        el.appendChild(dot);
      }
    }
  }
}
