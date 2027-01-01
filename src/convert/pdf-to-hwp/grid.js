// 선·칠한 네모·자르기 네모를 모아 표의 줄과 칸을 되살린다.
const TOL = 2; // 이만큼 가까운 선은 같은 선으로 본다(이중선 포함)

/** 가까운 값끼리 묶어 대표값을 낸다 */
export function cluster(values, tol = TOL) {
  const s = [...values].sort((a, b) => a - b), out = [];
  for (const v of s) { const g = out[out.length - 1]; if (g && v - g.last <= tol) { g.sum += v; g.n++; g.last = v; } else out.push({ sum: v, n: 1, last: v }); }
  return out.map((g) => g.sum / g.n);
}

/** 네모의 네 변. 그려지지 않은 변이라 굵기 0(선 없음)이다 */
const sides = (r, soft = false) => [
  { dir: 'h', x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y0, w: 0, soft }, { dir: 'h', x0: r.x0, x1: r.x1, y0: r.y1, y1: r.y1, w: 0, soft },
  { dir: 'v', x0: r.x0, x1: r.x0, y0: r.y0, y1: r.y1, w: 0, soft }, { dir: 'v', x0: r.x1, x1: r.x1, y0: r.y0, y1: r.y1, w: 0, soft }];

/** 가로선이 세로선 끝에서 아주 조금만 넘어갔다: 겹치듯 붙여 놓은 다른 표다 */
const grazes = (p, q) => { const [h, v] = p.dir === 'h' ? [p, q] : [q, p], d = Math.min(Math.abs(h.y0 - v.y0), Math.abs(h.y0 - v.y1)); return d > 0.25 && d < 1.6; };

/** 닿은 선끼리 묶는다. 점선이 조각조각 그려진 것도 이어 붙인다 */
function groups(edges) {
  const up = edges.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const order = edges.map((_, i) => i).sort((a, b) => edges[a].y0 - edges[b].y0);
  for (let a = 0; a < order.length; a++) {
    const p = edges[order[a]];
    for (let b = a + 1; b < order.length; b++) {
      const q = edges[order[b]];
      if (q.y0 > p.y1 + TOL) break;
      const tol = p.soft || q.soft ? 0.25 : TOL; // 한글이 만든 자르기 네모는 자리가 정확해, 바로 아래 붙은 다른 표와 갈라 볼 수 있다
      if (q.y0 <= p.y1 + tol && q.x0 <= p.x1 + tol && q.x1 >= p.x0 - tol && !((p.soft || q.soft) && p.dir !== q.dir && grazes(p, q))) up[root(order[b])] = root(order[a]);
    }
  }
  const m = new Map();
  edges.forEach((e, i) => { const r = root(i); if (!m.has(r)) m.set(r, []); m.get(r).push(e); });
  return [...m.values()];
}

/** 한 변(가로 at=y, 세로 at=x)의 lo~hi를 덮는 선. 반 넘게 덮어야 있는 것으로 본다. → { w, color, dash, double } | null */
function cover(list, at, lo, hi, axis) {
  const near = list.filter((e) => Math.abs((axis === 'h' ? e.y0 : e.x0) - at) <= TOL + 0.5);
  const span = (es) => {
    const iv = es.map((e) => (axis === 'h' ? [e.x0, e.x1] : [e.y0, e.y1])).map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    let sum = 0, end = lo;
    for (const [a, b] of iv) { if (b <= end) continue; sum += b - Math.max(a, end); end = b; }
    return sum / Math.max(0.01, hi - lo);
  };
  const drawn = near.filter((e) => e.w > 0), at0 = (e) => (axis === 'h' ? e.y0 : e.x0);
  if (span(drawn) > 0.55) {
    const best = drawn.filter((e) => (axis === 'h' ? Math.min(e.x1, hi) - Math.max(e.x0, lo) : Math.min(e.y1, hi) - Math.max(e.y0, lo)) > 0.2).sort((a, b) => b.w - a.w)[0] || drawn[0];
    const spots = cluster(drawn.map(at0), 0.45), far = spots.length > 1 && spots[spots.length - 1] - spots[0] > Math.max(0.9, best.w * 1.3);
    return { w: best.w, color: best.color, dash: best.dash || (span(drawn) < 0.92 && drawn.length > 4), double: far && drawn.every((e) => e.w < 1.2) };
  }
  if (drawn.length > 5 && span(drawn) > 0.3) return { w: drawn[0].w, color: drawn[0].color, dash: true };
  return span(near) > 0.55 ? { w: 0 } : null;
}

/** 선 묶음 하나 → 표. 표가 아니면 null */
function gridOf(es) {
  const H = es.filter((e) => e.dir === 'h'), V = es.filter((e) => e.dir === 'v');
  if (!H.length || !V.length) return null;
  const bx0 = Math.min(...es.map((e) => e.x0)), bx1 = Math.max(...es.map((e) => e.x1)), by0 = Math.min(...es.map((e) => e.y0)), by1 = Math.max(...es.map((e) => e.y1));
  const long = (list, a, b) => list.filter((e) => e[b] - e[a] > 3 || e.w === 0 || list.length > 20);
  let xs = cluster([bx0, bx1, ...long(V, 'y0', 'y1').map((e) => e.x0)]), ys = cluster([by0, by1, ...long(H, 'x0', 'x1').map((e) => e.y0)]);
  if (xs.length < 2 || ys.length < 2) return null;
  const nr = ys.length - 1, nc = xs.length - 1;
  if (nr * nc > 40000) return null;
  // 칸마다 오른쪽·아래쪽 선
  const byX = xs.map((x) => V.filter((e) => Math.abs(e.x0 - x) <= TOL + 0.5)), byY = ys.map((y) => H.filter((e) => Math.abs(e.y0 - y) <= TOL + 0.5));
  const vs = xs.map((x, i) => Array.from({ length: nr }, (_, r) => cover(byX[i], x, ys[r], ys[r + 1], 'v')));
  const hs = ys.map((y, i) => Array.from({ length: nc }, (_, c) => cover(byY[i], y, xs[c], xs[c + 1], 'h')));
  // 선이 없는 칸 사이는 합친 칸
  const id = Array.from({ length: nr }, () => new Array(nc).fill(-1)); let n = 0;
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
    if (id[r][c] >= 0) continue;
    const me = n++, q = [[r, c]]; id[r][c] = me;
    while (q.length) {
      const [a, b] = q.pop();
      for (const [y, x, open] of [[a, b + 1, b + 1 < nc && !vs[b + 1][a]], [a, b - 1, b > 0 && !vs[b][a]], [a + 1, b, a + 1 < nr && !hs[a + 1][b]], [a - 1, b, a > 0 && !hs[a][b]]]) if (open && id[y][x] < 0) { id[y][x] = me; q.push([y, x]); }
    }
  }
  // 네모꼴로 나눈다
  const used = Array.from({ length: nr }, () => new Array(nc).fill(false)), cells = [];
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
    if (used[r][c]) continue;
    let cs = 1, rs = 1; const me = id[r][c];
    while (c + cs < nc && id[r][c + cs] === me && !used[r][c + cs]) cs++;
    while (r + rs < nr && id[r + rs].slice(c, c + cs).every((v, k) => v === me && !used[r + rs][c + k])) rs++;
    for (let a = 0; a < rs; a++) for (let b = 0; b < cs; b++) used[r + a][c + b] = true;
    const one = (list) => { const s = list.filter((e) => e && e.w > 0); return s.length > list.length / 2 ? s[0] : null; };
    cells.push({
      row: r, col: c, rs, cs, x0: xs[c], y0: ys[r], x1: xs[c + cs], y1: ys[r + rs], items: [], fill: null,
      top: one(hs[r].slice(c, c + cs)), bottom: one(hs[r + rs].slice(c, c + cs)), left: one(vs[c].slice(r, r + rs)), right: one(vs[c + cs].slice(r, r + rs)),
    });
  }
  const drawn = es.some((e) => e.w > 0);
  return { x0: xs[0], y0: ys[0], x1: xs[nc], y1: ys[nr], xs, ys, rows: nr, cols: nc, cells, drawn, edges: es };
}

/** 줄·칸 경계 가운데 어느 칸도 쓰지 않는 것을 지운다 */
function tidy(t) {
  for (const [axis, a, s, n] of [['ys', 'row', 'rs', 'rows'], ['xs', 'col', 'cs', 'cols']]) {
    for (let k = t[n] - 1; k > 0; k--) {
      if (t.cells.some((c) => c[a] === k || c[a] + c[s] === k)) continue;
      t[axis].splice(k, 1); t[n]--;
      for (const c of t.cells) { if (c[a] > k) c[a]--; else if (c[a] < k && c[a] + c[s] > k) c[s]--; }
    }
  }
  return t;
}

/**
 * 바로 붙여 놓은 다른 표를 가른다. 표 하나 안에서는 위아래 줄이 틈 없이 맞닿지만, 다른 표는 조금 뜨거나 겹치고 바깥 옆선도 어긋난다.
 * 두 가지가 함께 맞을 때만 가른다.
 */
function apart(g) {
  const V = g.filter((e) => e.dir === 'v' && e.y1 - e.y0 > 1); if (V.length < 4) return [g];
  const lo = (l) => Math.min(...l.map((e) => e.x0)), hi = (l) => Math.max(...l.map((e) => e.x0));
  const skew = (p, q) => Math.max(Math.abs(lo(p) - lo(q)), Math.abs(hi(p) - hi(q)));
  for (const y of cluster(V.map((e) => e.y0))) {
    if (V.some((e) => e.y0 < y - 3 && e.y1 > y + 3)) continue;
    const up = V.filter((e) => e.y1 <= y + 2.5 && e.y1 > y - 2.5), down = V.filter((e) => e.y0 >= y - 2.5 && e.y0 < y + 2.5 && !up.includes(e)); if (!up.length || !down.length) continue;
    const a = Math.max(...up.map((e) => e.y1)), b = Math.min(...down.map((e) => e.y0)), gap = Math.abs(b - a);
    if (gap < 0.2 || gap > 2.1 || skew(up, down) < 0.7 || skew(V.filter((e) => e.y1 < y + 2.5 && !down.includes(e)), V.filter((e) => e.y0 > y - 2.5 && !up.includes(e))) < 0.7) continue;
    const ends = (l) => [lo(l), hi(l)], [u, d] = [ends(up), ends(down)], off = (e, [x0, x1]) => Math.max(0, x0 - e.x0, e.x1 - x1);
    const above = (e) => { if (e.dir === 'v') return (e.y0 + e.y1) / 2 < (a + b) / 2; if (Math.abs(e.y0 - y) > 3) return e.y0 < y; const k = off(e, u) - off(e, d); return Math.abs(k) > 0.3 ? k < 0 : Math.abs(e.y0 - a) <= Math.abs(e.y0 - b); };
    const top = g.filter(above); return [...apart(top), ...apart(g.filter((e) => !top.includes(e)))];
  }
  return [g];
}

const boxOf = (g) => ({ g, x0: Math.min(...g.map((e) => e.x0)), x1: Math.max(...g.map((e) => e.x1)), y0: Math.min(...g.map((e) => e.y0)), y1: Math.max(...g.map((e) => e.y1)) });
const STACK = 60, SAME = 1.5, EXACT = 0.75, WIDE = 140; // 이을 때 사이의 빈 곳(최대)과 양옆이 어긋나도 되는 만큼. 옆선이 꼭 맞으면(EXACT) 더 멀어도 잇는다
/** 높이가 같고 옆에 나란한 네모들은 사이에 빈 칸을 둔 표 하나다(제목 띠에 흔하다) */
function beside(gs) {
  const list = gs.filter((g) => g.length > 1).map(boxOf).filter((b) => b.y1 - b.y0 > 6).sort((a, b) => a.x0 - b.x0), out = gs.filter((g) => !list.some((b) => b.g === g));
  for (let i = 0; i < list.length; i++) {
    const a = list[i]; if (!a) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b || b.x0 < a.x1 - 1 || b.x0 - a.x1 > 60 || Math.abs(a.y0 - b.y0) > 3 || Math.abs(a.y1 - b.y1) > 3) continue;
      a.g.push(...b.g, { dir: 'h', x0: a.x1, x1: b.x0, y0: a.y0, y1: a.y0, w: 0 }, { dir: 'h', x0: a.x1, x1: b.x0, y0: a.y1, y1: a.y1, w: 0 }); a.x1 = b.x1; list[j] = null;
    }
    out.push(a.g);
  }
  return out;
}

/**
 * 폭이 똑같고 바로 위아래로 놓인 묶음들은 사이에 글 없는 얇은 줄(가로로 모두 합친 칸)을 둔 표 하나다. 신청서·신고서에 흔하다.
 * 빈 줄은 글이 없어 한글이 만든 PDF에 자르기 네모가 남지 않는다. 사이에 글이 있으면 잇지 않는다.
 */
function stacked(gs, textAt) {
  // 바깥 옆선이 그려진 표는 스스로 닫힌 표라 잇지 않는다. 서식의 큰 표는 옆이 트여 있다
  const closed = (b) => ['x0', 'x1'].some((k) => b.g.reduce((n, e) => n + (e.dir === 'v' && e.w > 0 && Math.abs(e.x0 - b[k]) < 1.5 ? e.y1 - e.y0 : 0), 0) > (b.y1 - b.y0) * 0.5);
  const list = gs.filter((g) => g.length > 3).map(boxOf).sort((a, b) => a.y0 - b.y0), out = gs.filter((g) => g.length <= 3);
  for (let i = 0; i < list.length; i++) {
    const a = list[i]; if (!a) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b || b.y0 - a.y1 < 0.2 || Math.abs(a.x0 - b.x0) > SAME || Math.abs(a.x1 - b.x1) > SAME) continue;
      const shut = closed(a) + closed(b);
      if (shut === 2) break;
      // 옆선이 꼭 맞으면 사이가 멀거나 한쪽만 닫혔어도 표 하나다. 한 줄짜리 닫힌 표(제목 띠)와 칸 안에 든 표는 따로 둔다
      const exact = Math.abs(a.x0 - b.x0) < EXACT && Math.abs(a.x1 - b.x1) < EXACT && !list.some((q) => q && q !== a && q !== b && q.x0 < a.x0 - 1 && q.x1 > a.x1 + 1 && q.y0 < a.y0 && q.y1 > b.y1) && ![a, b].some((q) => closed(q) && cluster(q.g.filter((e) => e.dir === 'h').map((e) => e.y0)).length < 3);
      // 사이에 든 것은 폭이 좁은 안쪽 표뿐이어야 하고, 그 위아래의 빈 곳은 한 줄 높이 안쪽이어야 한다
      const gap = { x0: a.x0 - 1, x1: a.x1 + 1, y0: a.y1 + 0.2, y1: b.y0 - 0.2 };
      const inner = list.filter((q) => q && q !== a && q !== b && q.y0 >= a.y1 - 0.2 && q.y1 <= b.y0 + 0.2 && q.x0 > a.x0 - 1 && q.x1 < a.x1 + 1);
      let end = a.y1, wide = 0; for (const q of inner) { wide = Math.max(wide, q.y0 - end); end = Math.max(end, q.y1); } wide = Math.max(wide, b.y0 - end);
      if (wide > (exact ? (shut ? WIDE : Infinity) : shut ? 8 : STACK) || (shut && inner.length) || textAt(gap) !== inner.reduce((n, q) => n + textAt(q), 0)) break;
      const x0 = Math.min(a.x0, b.x0), x1 = Math.max(a.x1, b.x1);
      a.g.push(...b.g, { dir: 'v', x0, x1: x0, y0: a.y1, y1: b.y0, w: 0 }, { dir: 'v', x0: x1, x1, y0: a.y1, y1: b.y0, w: 0 }); a.y1 = b.y1; list[j] = null;
    }
    out.push(a.g);
  }
  return out;
}

const holds = (o, i, pad = 1) => i.x0 >= o.x0 - pad && i.x1 <= o.x1 + pad && i.y0 >= o.y0 - pad && i.y1 <= o.y1 + pad;
const area = (r) => (r.x1 - r.x0) * (r.y1 - r.y0);

/**
 * 한 쪽의 표를 찾는다. page: readPage 결과. useClips: 한글이 만든 PDF면 글자를 담던 자르기 네모가 칸과 같아, 선 없는 칸도 되살린다.
 * → { tables(바깥 표만. 안의 표는 칸의 items에), rules(표가 아닌 가로 줄), box(쪽 테두리) }
 */
export function findTables(page, { useClips = false, textAt = () => 0, inline = () => false } = {}) {
  const big = page.w * page.h;
  const fills = page.fills.filter((f) => area(f) < big * 0.9);
  const color = (f) => !/^#f[c-f]f[c-f]f[c-f]$/i.test(f.color);
  const boxes = fills.filter((f) => color(f) && f.x1 - f.x0 > 8 && f.y1 - f.y0 > 7 && !inline(f));
  const clips = useClips ? page.clips.filter((c) => area(c) < big * 0.85 && c.x1 - c.x0 > 6 && c.y1 - c.y0 > 6) : [];
  const edges = [...page.lines.filter((l) => !l.used), ...boxes.flatMap((b) => sides(b)), ...clips.flatMap((c) => sides(c, true))];
  const tables = [], rules = []; let box = null;
  const parts = beside(useClips ? groups(edges).flatMap(apart) : groups(edges));
  for (const g of useClips ? stacked(parts, textAt) : parts) {
    const t = gridOf(g);
    if (!t) { for (const e of g) if (e.dir === 'h' && e.w > 0) rules.push(e); continue; }
    tidy(t);
    const n = textAt(t);
    if (t.cells.length === 1 && !t.drawn && !boxes.some((b) => holds(t, b) && area(b) > area(t) * 0.7)) continue; // 자르기 네모뿐인 글상자
    if (t.cells.length === 1 && t.drawn && t.x1 - t.x0 > page.w * 0.7 && t.y1 - t.y0 > page.h * 0.7) { if (!box || area(t) > area(box)) box = t; continue; } // 쪽 테두리
    if (!n && (t.cells.length < 3 || !t.drawn)) { for (const e of g) if (e.dir === 'h' && e.w > 0 && e.x1 - e.x0 > 40) rules.push(e); continue; } // 글 없는 네모
    if (t.x1 - t.x0 < 12 || t.y1 - t.y0 < 6) continue;
    tables.push(t);
  }
  // 칸의 바탕색: 칸을 거의 덮는 칠 가운데 맨 나중 것
  for (const t of tables) for (const c of t.cells) for (const f of fills) {
    const w = Math.min(f.x1, c.x1) - Math.max(f.x0, c.x0), h = Math.min(f.y1, c.y1) - Math.max(f.y0, c.y0);
    if (w > (c.x1 - c.x0) * 0.8 && h > (c.y1 - c.y0) * 0.6) { c.fill = color(f) ? f.color : null; }
  }
  // 큰 표의 칸 안에 든 표
  tables.sort((a, b) => area(b) - area(a));
  const outer = [];
  tables.forEach((t, i) => {
    let home = null;
    for (let k = i - 1; k >= 0 && !home; k--) home = tables[k].cells.find((c) => holds(c, t, 3) && area(c) > area(t) * 1.02) || null;
    if (home) home.items.push({ kind: 'table', ...pick(t), t }); else outer.push(t);
  });
  return { tables: outer, rules, box };
}
const pick = ({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 });

/** 점이 든 가장 안쪽 칸 */
export function cellAt(tables, x, y) {
  for (const t of tables) {
    if (x < t.x0 - 1 || x > t.x1 + 1 || y < t.y0 - 1 || y > t.y1 + 1) continue;
    const c = t.cells.find((k) => x >= k.x0 && x <= k.x1 && y >= k.y0 && y <= k.y1) || t.cells.find((k) => x >= k.x0 - 1 && x <= k.x1 + 1 && y >= k.y0 - 1 && y <= k.y1 + 1);
    if (!c) return null;
    return cellAt(c.items.filter((i) => i.kind === 'table').map((i) => i.t), x, y) || c;
  }
  return null;
}
