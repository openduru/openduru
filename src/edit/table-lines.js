// 커서가 든 표의 투명 선. 보기에서 '투명 선'을 끄고 있어도, 고치는 동안에는 셀이 어디까지인지 보이게 얹는다.
// 화면에만 있고 문서·인쇄·PDF에는 들어가지 않는다.
import { marks } from '../ui/marks.js';

const near = (a, b) => Math.abs(a - b) < 1;

/** 셀 상자들과 선 정보에서 어느 쪽에도 선이 없는 경계만. bare(cellIdx) → { left, right, top, bottom }(선이 없으면 true) */
export function bareEdges(boxes, bare) {
  const out = [], seen = new Set();
  const put = (x1, y1, x2, y2) => { const k = [x1, y1, x2, y2].map(Math.round).join(); if (!seen.has(k)) { seen.add(k); out.push([x1, y1, x2, y2]); } };
  for (const b of boxes) {
    const own = bare(b.cellIdx), r = b.x + b.w, d = b.y + b.h;
    const on = (side, other, hit) => { // 맞닿은 셀이 그 자리에 선을 그으면 그 구간은 뺀다
      if (!own[side]) return [];
      const vert = side === 'left' || side === 'right';
      let spans = [vert ? [b.y, d] : [b.x, r]];
      for (const c of boxes) {
        if (c === b || !hit(c) || bare(c.cellIdx)[other]) continue;
        const [s, e] = vert ? [c.y, c.y + c.h] : [c.x, c.x + c.w];
        spans = spans.flatMap(([p, q]) => (e <= p + 1 || s >= q - 1 ? [[p, q]] : [[p, s], [e, q]].filter(([u, v]) => v - u > 1)));
      }
      return spans;
    };
    for (const [s, e] of on('left', 'right', (c) => near(c.x + c.w, b.x))) put(b.x, s, b.x, e);
    for (const [s, e] of on('right', 'left', (c) => near(c.x, r))) put(r, s, r, e);
    for (const [s, e] of on('top', 'bottom', (c) => near(c.y + c.h, b.y))) put(s, b.y, e, b.y);
    for (const [s, e] of on('bottom', 'top', (c) => near(c.y, d))) put(s, d, e, d);
  }
  return out;
}

export class TableLines {
  constructor(editor) { this.ed = editor; this.reset(); }
  /** 선이 바뀌었을 수 있을 때(글자를 치는 동안에는 그대로 쓴다) */
  reset() { this.cache = new Map(); }

  /** 커서가 든 표들. 겹친 표면 바깥 표까지 */
  #tables() {
    const p = this.ed.cells.block?.p || this.ed.caret;
    if (!p?.cell || marks.value.includes('l')) return [];
    return p.cell.path.map((_, i) => (i === p.cell.path.length - 1 ? p : { sec: p.sec, para: p.cell.path[i].cellParaIndex, off: 0, cell: { ppi: p.cell.ppi, path: p.cell.path.slice(0, i + 1) } }));
  }
  /** 선을 얹을 쪽. 표가 여러 쪽에 걸쳐도 지금 그려 둔 쪽만(나머지는 그릴 때 얹는다) */
  pages() { const v = this.ed.viewer; return this.#tables().length ? [...(this.ed.only || v.visible)].filter((i) => v.rendered.has(i)) : []; }

  paint(i, el, size) {
    const T = this.ed.cells.ops, lines = [];
    for (const p of this.#tables()) {
      try {
        if (!T.ops.tableDims(p)?.cellCount) continue; // 글상자 안
        const key = JSON.stringify([p.sec, p.cell.ppi, p.cell.path.map((s, k, all) => (k === all.length - 1 ? s.controlIndex : [s.controlIndex, s.cellIndex, s.cellParaIndex])), T.ops.tableDims(p).cellCount]);
        const known = this.cache.get(key) || this.cache.set(key, new Map()).get(key);
        lines.push(...bareEdges(T.boxesOn(p, i), (idx) => {
          let v = known.get(idx);
          if (!v) { const c = T.props(p, idx), none = (s) => !c[`border${s}`]?.type; v = { left: none('Left'), right: none('Right'), top: none('Top'), bottom: none('Bottom') }; known.set(idx, v); }
          return v;
        }));
      } catch { /* 방금 사라진 표 */ }
    }
    if (lines.length) el.insertAdjacentHTML('beforeend', `<svg class="od-lines" viewBox="0 0 ${size.width} ${size.height}" preserveAspectRatio="none" aria-hidden="true"><path d="${lines.map(([a, b, c, d]) => `M${a} ${b}L${c} ${d}`).join('')}"/></svg>`);
  }
}
