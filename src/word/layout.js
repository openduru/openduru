// 워드 쪽의 줄 자리로 커서·고른 글의 자리를 셈한다. 자리는 [문단 번호, 글자 번호], 길이는 문서 px(96dpi).
const PX = 96 / 72;

/** 엔진이 준 줄 → { para, from, to, top, height, foot(글자 아래), xs, text, objects } */
export function readLine([para, from, top, height, base, size, xs, text, objects]) {
  return { para, from, to: from + xs.length - 1, top: top * PX, height: Math.max(height * PX, 4), foot: (base + size * 0.25) * PX, size: size * PX, xs: xs.map((x) => x * PX), text: [...text], objects: objects.map(([at, x, y, w, h]) => ({ at, x: x * PX, y: y * PX, w: w * PX, h: h * PX })) };
}
/** 엔진이 준 표 칸 → { para(그 칸의 첫 문단), up(거기서 밖으로 나간 수), x, y, w, h, table, row, col, rs, cs, rows, cols } */
export function readCell([para, up, x, y, w, h, table, row, col, rs, cs, rows, cols]) {
  return { para, up, x: x * PX, y: y * PX, w: w * PX, h: h * PX, table, row, col, rs, cs, rows, cols };
}
/** 띄운 그림 → { para, at, x, y, w, h, wrap } */
export function readFloat([para, at, x, y, w, h, wrap]) { return { para, at, x: x * PX, y: y * PX, w: w * PX, h: h * PX, wrap }; }
export const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
export const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

const left = (l) => Math.min(...l.xs), right = (l) => Math.max(...l.xs);

/** 자리가 든 줄. 두 줄의 경계면 뒷줄(eol이면 앞줄) */
export function lineAt(lines, [para, off], eol = false) {
  let hit = null;
  for (const l of lines) {
    if (l.para !== para || off < l.from || off > l.to) continue;
    if (!hit || (eol ? l.from < hit.from : l.from > hit.from)) hit = l;
  }
  return hit;
}
export function caretRect(lines, p, eol = false) {
  const l = lineAt(lines, p, eol);
  if (!l) return null;
  // 줄 간격이 넓으면 줄의 빈 데까지 늘어지지 않게 글자 높이만 쓴다(워드와 같음). 그림이 든 줄은 줄 높이 그대로
  const y = l.objects.length ? l.top : Math.max(l.top, l.foot - l.size * 1.35), end = l.objects.length ? l.top + l.height : Math.min(l.top + l.height, l.foot);
  return end - y > 3 ? { x: l.xs[p[1] - l.from], y, height: end - y } : { x: l.xs[p[1] - l.from], y: l.top, height: l.height };
}
/** 줄에서 가로 자리에 가장 가까운 글자 사이 */
export function offAt(l, x) {
  let best = 0;
  l.xs.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(l.xs[best] - x)) best = i; });
  return l.from + best;
}
/** 화면 자리에서 가까운 줄: 세로로 겹치는 줄 가운데 가로로 가까운 것, 없으면 세로로 가까운 것 */
export function hitLine(lines, x, y) {
  let best = null, near = Infinity;
  for (const l of lines) {
    const dy = Math.max(l.top - y, y - l.top - l.height, 0), dx = Math.max(left(l) - x, x - right(l), 0), d = dy * 4 + dx;
    if (d < near) { near = d; best = l; }
  }
  return best;
}
export function hit(lines, x, y) {
  const l = hitLine(lines, x, y);
  if (!l) return null;
  const off = offAt(l, x);
  return { p: [l.para, off], eol: off === l.to && l.to > l.from };
}
/** 위·아래 줄. 같은 칸이나 단에서 먼저 찾고, 없으면 글 차례로 다음 줄. 쪽 안에 없으면 null */
export function beside(lines, l, x, dir) {
  const mid = l.top + l.height / 2;
  let best = null, near = Infinity;
  for (const k of lines) {
    const d = (k.top + k.height / 2 - mid) * dir;
    if (k === l || d < Math.min(k.height, l.height) * 0.5) continue;
    const dx = Math.max(left(k) - x, x - right(k), 0), over = left(k) < right(l) + 1 && right(k) > left(l) - 1;
    const s = d + (over ? dx * 0.02 : dx * 3);
    if (s < near) { near = s; best = k; }
  }
  if (best && near < 1e5) return best;
  const row = [...lines].sort((a, b) => a.para - b.para || a.from - b.from);
  return row[row.indexOf(l) + dir] || null;
}
/** 자리를 감싼 칸들. 안쪽 표의 칸부터 */
export function cellsAt(cells, x, y) {
  return cells.filter((c) => x >= c.x - 1 && x <= c.x + c.w + 1 && y >= c.y - 1 && y <= c.y + c.h + 1).sort((a, b) => a.w * a.h - b.w * b.h);
}
/** 줄이 든 칸들. 안쪽 표의 칸부터 */
export const cellsOfLine = (cells, l) => cellsAt(cells, l.xs[0], l.top + l.height / 2);
/** 두 끝(각각 감싼 칸들)이 같은 표의 다른 칸이면 고른 네모 { table, r0, c0, r1, c1 }. 합친 칸이 걸치면 다 들 때까지 넓힌다 */
export function blockOf(a, b, cells) {
  for (const p of a) {
    const q = b.find((c) => c.table === p.table);
    if (!q) continue;
    if (p.row === q.row && p.col === q.col) return null;
    const g = { table: p.table, r0: Math.min(p.row, q.row), c0: Math.min(p.col, q.col), r1: Math.max(p.row + p.rs, q.row + q.rs), c1: Math.max(p.col + p.cs, q.col + q.cs) };
    for (let more = true; more;) {
      more = false;
      for (const c of inBlock(cells, g)) {
        const n = { r0: Math.min(g.r0, c.row), c0: Math.min(g.c0, c.col), r1: Math.max(g.r1, c.row + c.rs), c1: Math.max(g.c1, c.col + c.cs) };
        if (Object.keys(n).some((k) => n[k] !== g[k])) { Object.assign(g, n); more = true; }
      }
    }
    return g;
  }
  return null;
}
export const inBlock = (cells, g) => cells.filter((c) => c.table === g.table && c.row < g.r1 && c.row + c.rs > g.r0 && c.col < g.c1 && c.col + c.cs > g.c0);
/** 끌 수 있는 표의 선: { axis: 'x' 세로줄 | 'y' 가로줄, cell, line, at }. near는 잡히는 거리 */
export function edgeAt(cells, x, y, near) {
  let best = null, d = near;
  const see = (dist, e) => { if (dist < d || (dist === d && best && e.cell.w * e.cell.h < best.cell.w * best.cell.h)) { d = dist; best = e; } };
  for (const c of cells) {
    if (y >= c.y && y <= c.y + c.h) {
      if (c.col === 0) see(Math.abs(x - c.x), { axis: 'x', cell: c, line: 0, at: c.x });
      see(Math.abs(x - c.x - c.w), { axis: 'x', cell: c, line: c.col + c.cs, at: c.x + c.w });
    }
    // 여러 줄에 걸친 칸은 마지막 줄의 높이를 몰라 끌지 않는다
    if (c.rs === 1 && x >= c.x && x <= c.x + c.w) see(Math.abs(y - c.y - c.h), { axis: 'y', cell: c, line: c.row, at: c.y + c.h });
  }
  return best;
}
/** 고른 글을 칠할 네모들 */
export function rectsOf(lines, a, b) {
  const out = [];
  for (const l of lines) {
    if (cmp([l.para, l.to], a) < 0 || cmp([l.para, l.from], b) > 0) continue;
    const from = l.para === a[0] ? Math.max(l.from, a[1]) : l.from, to = l.para === b[0] ? Math.min(l.to, b[1]) : l.to;
    if (from > to || (from === to && !(l.para < b[0] && to === l.to))) continue;
    const xs = l.xs.slice(from - l.from, to - l.from + 1), x = Math.min(...xs);
    // 문단 끝까지 골랐으면 문단 부호만큼 조금 더
    const more = l.para < b[0] && to === l.to && !lines.some((k) => k.para === l.para && k.from >= l.to && k !== l) ? l.height * 0.35 : 0;
    if (Math.max(...xs) - x + more > 0) out.push({ x, y: l.top, width: Math.max(...xs) - x + more, height: l.height, foot: l.foot });
  }
  return out;
}

/** 한 변의 값을 그림 안으로 맞춘다. 마주 보는 변과 겹치지 않게 조금은 남긴다 */
export function trim(crop, i, v) {
  const out = [...crop];
  out[i] = Math.min(Math.max(0, v), Math.max(0, 1 - 0.02 - crop[(i + 2) % 4]));
  return out;
}
