// 슬라이드 고치기의 자리 셈: 누른 곳의 도형과 글자, 커서 자리, 끌어 옮기기와 크기 바꾸기. 화면(DOM)도 엔진도 모른다.
import { textBoxes, through } from './text.js';

export const EMU = 9525;
const PICK = 7; // 테두리에서 이만큼 안쪽까지는 도형을 집는다(슬라이드 단위)

/** 엔진의 도형(EMU) → 화면 자리 { x, y, w, h, turn } */
export const frameOf = (s) => ({ x: s.x / EMU, y: s.y / EMU, w: s.width / EMU, h: s.height / EMU, turn: s.rotationDeg || 0 });
export const rectOf = (f) => ({ x: Math.round(f.x * EMU), y: Math.round(f.y * EMU), width: Math.max(0, Math.round(f.w * EMU)), height: Math.max(0, Math.round(f.h * EMU)) });
const settled = new WeakMap();
/** 자리를 레이아웃에서 물려받은 도형(제목 자리 등)은 엔진이 0으로 알려 주므로, 그려진 자리를 채운 슬라이드. 채운 도형에는 lent가 붙는다 */
export function placed(slide, list) {
  if (!slide || !list) return slide; const old = settled.get(list); if (old?.from === slide) return old.to; const seen = new Map();
  (function look(items) { for (const p of items || []) if (p.shapeId && !seen.has(p.shapeId)) seen.set(p.shapeId, p); else if (p.primitives && !p.shapeId) look(p.primitives); })(list.primitives);
  const to = { ...slide, shapes: slide.shapes.map((s) => { const p = !s.width && !s.height && seen.get(s.id); return p ? { ...s, x: Math.round(p.x * EMU), y: Math.round(p.y * EMU), width: Math.round(p.w * EMU), height: Math.round(p.h * EMU), rotationDeg: p.transform?.rotationDeg || s.rotationDeg || 0, lent: true } : s; }) };
  settled.set(list, { from: slide, to }); return to;
}
const spin = (x, y, cx, cy, deg) => { const a = (deg * Math.PI) / 180, dx = x - cx, dy = y - cy; return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)]; };
/** 돌리기 전의 자리로 */
export const inside = (f, x, y) => spin(x, y, f.x + f.w / 2, f.y + f.h / 2, -f.turn);
/** 네 귀(왼쪽 위부터 시계 방향) */
export const corners = (f) => [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.h], [f.x, f.y + f.h]].map(([x, y]) => spin(x, y, f.x + f.w / 2, f.y + f.h / 2, f.turn));
export const isTable = (s) => !!s?.graphic?.rows;
export const isLine = (s) => /^(line|straightConnector1|bentConnector|curvedConnector)/.test(s?.geometry || '') && s.kind !== 'picture';
/** 묶음 속 도형의 이름(…shape:6.0)이면 묶음 도형 */
export const topShape = (slide, id) => slide.shapes.find((s) => s.id === id) || slide.shapes.find((s) => s.children?.length && id?.startsWith(`${s.id}.`)) || null;

/** 글을 고칠 수 있는 상자들. 바탕(마스터)의 글과 차트의 글은 뺀다 */
export function editBoxes(list) { return textBoxes(list).filter(({ p }) => p.storyId?.startsWith('story:')); }
/** 도형의 돌림을 거슬러, 누른 자리를 상자 안의 자리로 */
function back(turns, x, y) { for (const p of turns) { const cx = p.x + p.w / 2, cy = p.y + p.h / 2; [x, y] = spin(x, y, cx, cy, -(p.transform.rotationDeg || 0)); if (p.transform.flipH) x = 2 * cx - x; if (p.transform.flipV) y = 2 * cy - y; } return [x, y]; }

/**
 * 누른 자리에 있는 것 → { shape: 도형, box: 글 상자 | null, text: 글을 집었는지, edge: 테두리를 집었는지 } | null
 * now: 이미 고른 도형. 고른 도형을 다시 누르면 글이 없는 곳이어도 그 도형을 집는다
 */
export function pickAt(slide, list, x, y, near = PICK) {
  const boxes = editBoxes(list), filled = new Set();
  (function look(items) { for (const p of items || []) { if (p.kind === 'shape' && p.fill && p.fill.kind !== 'none' && p.shapeId) filled.add(p.shapeId); if (p.primitives) look(p.primitives); } })(list.primitives);
  for (const s of [...slide.shapes].reverse()) {
    const f = frameOf(s), [u, v] = inside(f, x, y);
    if (isLine(s)) { const [ax, ay, bx, by] = [f.x, s.flipV ? f.y + f.h : f.y, f.x + f.w, s.flipV ? f.y : f.y + f.h], L = (bx - ax) ** 2 + (by - ay) ** 2, t = L ? Math.max(0, Math.min(1, ((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / L)) : 0; if (Math.hypot(u - ax - t * (bx - ax), v - ay - t * (by - ay)) <= near) return { shape: s, box: null, text: false, edge: true }; continue; }
    if (u < f.x - near || u > f.x + f.w + near || v < f.y - near || v > f.y + f.h + near) continue;
    const edge = u < f.x + near / 2 || u > f.x + f.w - near / 2 || v < f.y + near / 2 || v > f.y + f.h - near / 2;
    const own = boxes.filter(({ p }) => p.shapeId === s.id || p.shapeId?.startsWith(`${s.id}.`)), hit = own.map((b) => ({ b, at: back(b.turns, x, y) })).filter(({ b: { p }, at: [a, c] }) => a >= p.x && a <= p.x + p.w && c >= p.y && c <= p.y + p.h);
    const box = hit.at(-1)?.b || null, onLine = !!box && hitLine(box.p, ...hit.at(-1).at), solid = filled.has(s.id) || s.kind === 'picture' || !!s.children?.length || !!s.graphic || (s.kind !== 'shape' && !own.length);
    const table = isTable(s) && !!box;
    if (edge && !(onLine && !table)) return { shape: s, box, text: false, edge: true };
    if (box && (onLine || table || !solid)) return { shape: s, box, text: true, edge: false }; // 칠하지 않은 글상자는 안쪽 어디를 눌러도 글을 집는다
    if (solid) return { shape: s, box: box || own.at(-1) || null, text: false, edge: false };
  }
  return null;
}
const hitLine = (p, x, y) => p.lines.some((l) => l.runs.length && y >= l.y - 2 && y <= l.y + l.height + 2 && x >= Math.min(l.x, l.caretStops?.[0]?.x ?? l.x) - 6 && x <= l.x + l.width + 6);

/** 누른 자리에서 가장 가까운 글자 사이 → 글 안의 자리 */
export function placeAt({ p, turns }, x, y) {
  const [u, v] = back(turns, x, y), far = (l) => Math.max(l.y - v, v - l.y - l.height, 0), line = p.lines.reduce((a, l) => (far(l) < far(a) ? l : a));
  return nearest(line, u);
}
const nearest = (l, x) => l.caretStops.reduce((a, s) => (Math.abs(s.x - x) < Math.abs(a.x - x) ? s : a), l.caretStops[0]).position;
/** 그 자리의 줄. 줄이 넘어간 곳은 다음 줄 첫머리로 본다 */
function lineAt(p, at) { return p.lines.findLast((l) => at >= l.start && at <= l.end) || (at > (p.lines.at(-1)?.end ?? 0) ? p.lines.at(-1) : p.lines[0]); }
const stopX = (l, at) => (l.caretStops.find((s) => s.position === at) || l.caretStops.reduce((a, s) => (Math.abs(s.position - at) < Math.abs(a.position - at) ? s : a))).x;
/** 커서 → [[위 x, y], [아래 x, y]] */
export function caretAt({ p, turns }, at) { const l = lineAt(p, at), x = stopX(l, at); return [through(turns, x, l.y), through(turns, x, l.y + l.height)]; }
/** 고른 글 → 네 귀 목록 */
export function marksOf({ p, turns }, a, b) {
  if (a > b) [a, b] = [b, a]; const out = [];
  for (const l of p.lines) { if (l.end < a || l.start > b || a === b) continue; const x1 = stopX(l, Math.max(a, l.start)), x2 = stopX(l, Math.min(b, l.end)) + (b > l.end && a <= l.end ? 6 : 0); if (x2 !== x1) out.push([[x1, l.y], [x2, l.y], [x2, l.y + l.height], [x1, l.y + l.height]].map(([x, y]) => through(turns, x, y))); }
  return out;
}
/** 화살표로 갈 자리. want: 위아래로 갈 때 지킬 가로 자리 → { at, want } */
export function stepText({ p }, at, key, { word = false, want = null, text = '' } = {}) {
  const l = lineAt(p, at), k = p.lines.indexOf(l), end = p.lines.at(-1)?.end ?? 0;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const d = key === 'ArrowLeft' ? -1 : 1; let n = at + d;
    if (word) { const gap = (i) => /\s/.test(text[i] ?? ' '); n = at; if (d < 0) { while (n > 0 && gap(n - 1)) n--; while (n > 0 && !gap(n - 1)) n--; } else { while (n < end && !gap(n)) n++; while (n < end && gap(n)) n++; } } else if (/[\udc00-\udfff]/.test(text[Math.min(at, n)] || '') && /[\ud800-\udbff]/.test(text[Math.min(at, n) - 1] || '')) n += d; else if (d > 0 && /[\ud800-\udbff]/.test(text[at] || '')) n = at + 2; // 그림 글자는 두 자리
    return { at: Math.max(0, Math.min(end, n)), want: null };
  }
  if (key === 'Home') return { at: word ? 0 : l.start, want: null };
  if (key === 'End') return { at: word ? end : l.end, want: null };
  const x = want ?? stopX(l, at), next = p.lines[k + (key === 'ArrowUp' ? -1 : 1)];
  return next ? { at: nearest(next, x), want: x } : { at: key === 'ArrowUp' ? 0 : end, want: x };
}
/** 그 자리의 글자 모양: { bold, italic, underline, color, fontFamily, size } */
export function lookAt({ p }, at) {
  const runs = p.lines.flatMap((l) => l.runs.filter((r) => r.end > r.start)), r = runs.findLast((q) => at > q.start && at <= q.end) || runs.find((q) => q.start === at) || runs[0];
  return r ? { bold: !!r.bold, italic: !!r.italic, underline: !!r.underline && r.underline !== 'none', strike: !!r.strike && r.strike !== 'noStrike', color: r.color, fontFamily: r.fontFamily, size: Math.round(r.fontSizePx * 7.5) / 10 } : null;
}

/** 손잡이 이름 → 가로·세로 방향 */
export const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
/** 손잡이를 (x, y)까지 끌었을 때. 맞은편 귀는 그 자리에 있다. keep: 가로세로 비율 그대로 */
export function resize(f, handle, x, y, keep = false) {
  const [sx, sy] = HANDLES[handle], [cx, cy] = [f.x + f.w / 2, f.y + f.h / 2], [u, v] = spin(x, y, cx, cy, -f.turn), min = 4;
  let w = sx ? Math.max(min, sx > 0 ? u - f.x : f.x + f.w - u) : f.w, h = sy ? Math.max(min, sy > 0 ? v - f.y : f.y + f.h - v) : f.h;
  if (keep && f.w && f.h) { const k = sx && sy ? Math.max(w / f.w, h / f.h) : sx ? w / f.w : h / f.h; w = Math.max(min, f.w * k); h = Math.max(min, f.h * k); }
  // 돌린 도형은 가운데가 옮겨 가므로, 맞은편 귀가 제자리에 오게 다시 놓는다
  const px = sx > 0 ? f.x : sx < 0 ? f.x + f.w : cx, py = sy > 0 ? f.y : sy < 0 ? f.y + f.h : cy, [fx, fy] = spin(px, py, cx, cy, f.turn);
  const [ox, oy] = spin(sx * w / 2, sy * h / 2, 0, 0, f.turn), nx = fx + ox, ny = fy + oy;
  return { x: nx - w / 2, y: ny - h / 2, w, h, turn: f.turn };
}
/** 가운데에서 (x, y)를 바라보는 돌림 각. 위가 0도이고 snap이면 15도씩 */
export function angleTo(f, x, y, snap = false) { const a = (Math.atan2(x - f.x - f.w / 2, f.y + f.h / 2 - y) * 180) / Math.PI; return (((snap ? Math.round(a / 15) * 15 : Math.abs(((a % 90) + 90) % 90 - 90) < 2 || Math.abs(a % 90) < 2 ? Math.round(a / 90) * 90 : Math.round(a)) % 360) + 360) % 360; }
/** 옮기는 자리를 다른 도형과 슬라이드의 가장자리·가운데에 붙인다 → { dx, dy, lines: [['x'|'y', 자리]] } */
export function snapMove(f, others, size, dx, dy, near) {
  const box = (g) => { const c = corners(g), xs = c.map((q) => q[0]), ys = c.map((q) => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }, me = box(f), lines = [];
  const pull = (k, d, stops) => { let best = null; for (const m of [me[k], (me[k] + me[k + 2]) / 2, me[k + 2]]) for (const s of stops) { const gap = s - m - d; if (Math.abs(gap) <= near && (!best || Math.abs(gap) < Math.abs(best[0]))) best = [gap, s]; } if (best) lines.push([k ? 'y' : 'x', best[1]]); return d + (best?.[0] || 0); };
  const all = others.map(box), stops = (k, n) => [0, n / 2, n, ...all.flatMap((b) => [b[k], (b[k] + b[k + 2]) / 2, b[k + 2]])];
  return { dx: pull(0, dx, stops(0, size.width)), dy: pull(1, dy, stops(1, size.height)), lines };
}
