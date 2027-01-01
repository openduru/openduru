// 슬라이드에 적힌 글과 그 자리: 찾기, 긁어서 복사하기, PDF에 넣는 보이지 않는 글.
import { toRegex } from '../edit/find-ops.js';

/** 그림 목록 안의 글 상자마다 { p, lines, turns } — turns: 겉에서 안으로 겹친 돌림 */
export function textBoxes(list, turns = [], out = []) {
  for (const p of list.primitives || []) {
    const here = p.transform ? [...turns, p] : turns;
    if (p.kind === 'textBox' && p.lines?.length) out.push({ p, turns: here }); else if (p.primitives) textBoxes(p, here, out);
  }
  return out;
}
/** 도형의 돌림·뒤집기를 거친 자리 */
export function through(turns, x, y) {
  for (const p of [...turns].reverse()) { const cx = p.x + p.w / 2, cy = p.y + p.h / 2, a = ((p.transform.rotationDeg || 0) * Math.PI) / 180; let dx = x - cx, dy = y - cy; if (p.transform.flipH) dx = -dx; if (p.transform.flipV) dy = -dy; x = cx + dx * Math.cos(a) - dy * Math.sin(a); y = cy + dx * Math.sin(a) + dy * Math.cos(a); }
  return [x, y];
}
const lineText = (l) => l.runs.map((r) => r.text).join('');
/** 줄 안 k번째 글자의 가로 자리 */
function lineX(l, k) {
  let n = 0;
  for (const r of l.runs) {
    const len = r.text.length;
    if (k <= n + len) { const s = r.end - r.start === len && l.caretStops?.find((c) => c.position === r.start + k - n); return s ? s.x : r.x + (r.width * (k - n)) / (len || 1); }
    n += len;
  }
  return l.x + l.width;
}
const LETTER = /[\p{L}\p{N}_]/u;
/** 한 슬라이드의 글에서 찾는다 → [{ context, rects, rect }] */
export function findOnSlide(list, what, limit = 2000) {
  const re = what.q && toRegex(what), out = []; if (!re) return out;
  for (const { p, turns } of textBoxes(list)) {
    // 줄이 바뀐 자리를 건너 이어진 글도 찾게 한 상자의 줄을 잇는다. 문단이 바뀌면 빈칸 하나를 둔다
    let text = ''; const at = [];
    for (const l of p.lines) { const s = lineText(l), prev = at.at(-1); if (prev && prev.end !== l.start) text += '\n'; at.push({ from: text.length, len: s.length, l, end: l.end }); text += s; }
    const hay = text.replace(/\n/g, ' ');
    for (const m of hay.matchAll(re)) {
      const a = m.index, b = a + m[0].length; if (a === b) continue;
      if (what.word && ((a && LETTER.test(hay[a - 1])) || (hay[b] && LETTER.test(hay[b])))) continue;
      const rects = at.filter((x) => a < x.from + x.len && b > x.from).map(({ from, len, l }) => {
        const x1 = lineX(l, Math.max(0, a - from)), x2 = lineX(l, Math.min(len, b - from)), pts = [[x1, l.y], [x2, l.y], [x1, l.y + l.height], [x2, l.y + l.height]].map(([x, y]) => through(turns, x, y)), xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
        return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
      });
      if (rects.length) out.push({ context: `${a > 12 ? '…' : ''}${hay.slice(Math.max(0, a - 12), b + 18)}${b + 18 < hay.length ? '…' : ''}`.trim(), rects, rect: rects[0], story: p.storyId || null, from: a, to: b });
      if (out.length >= limit) return out;
    }
  }
  return out;
}
/** 글 층·PDF가 쓰는 조각(왼쪽 아래가 원점, unit을 곱한 단위) */
export function piecesOf(list, unit = 0.75) {
  const H = list.height, out = [];
  for (const { p, turns } of textBoxes(list)) for (const l of p.lines) l.runs.forEach((r, k) => {
    if (!r.text) return;
    const [x, y] = through(turns, r.x, l.baseline), [x2, y2] = through(turns, r.x + 1, l.baseline), [x3, y3] = through(turns, r.x, l.baseline - 1);
    out.push({ s: r.text, x: x * unit, y: (H - y) * unit, w: r.width * unit, size: r.fontSizePx * unit, ux: x2 - x, uy: y - y2, vx: x3 - x, vy: y - y3, eol: k === l.runs.length - 1 });
  });
  return out;
}
