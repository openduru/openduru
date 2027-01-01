// PDF 쪽의 글: 글 조각의 자리, 고른 글의 네모, 찾기. 스캔에서 읽은 글도 같은 꼴로 다룬다.
// 조각 { s, x, y, ux, uy, vx, vy, size, w, eol }  x,y 기준선의 처음(pt), u 글이 가는 방향, v 글자의 위쪽, w 폭
import { toRegex } from '../edit/find-ops.js';

const UP = 0.86, DOWN = 0.22;

/** pdf.js getTextContent의 결과 → 조각 */
export function pieces(content) {
  const out = [];
  for (const it of content.items) {
    if (it.str == null) continue;
    if (!it.str) { if (it.hasEOL && out.length) out[out.length - 1].eol = true; continue; }
    const [a, b, c, d, e, f] = it.transform, up = Math.hypot(c, d) || 1, along = Math.hypot(a, b) || 1, vert = content.styles?.[it.fontName]?.vertical;
    const p = { s: it.str, x: e, y: f, ux: a / along, uy: b / along, vx: c / up, vy: d / up, size: up, w: it.width, eol: !!it.hasEOL };
    if (vert) Object.assign(p, { ux: -c / up, uy: -d / up, vx: a / along, vy: b / along, w: it.height || it.str.length * up, x: e - a / 2, y: f - b / 2 }); // 세로쓰기는 옆으로 누운 가로 글로 다룬다
    if (p.w >= 0 && Number.isFinite(p.x + p.y + p.w)) out.push(p);
  }
  return out;
}

let pen = null;
const widths = (s) => { pen ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); if (!pen) return s.length; pen.font = '100px sans-serif'; return pen.measureText(s).width; };
/** 조각에서 from~to번째 글자의 네모 [왼위, 오른위, 왼아래, 오른아래] */
export function quadOf(p, from = 0, to = p.s.length, measure = widths) {
  const all = measure(p.s) || 1, a = (from <= 0 ? 0 : measure(p.s.slice(0, from)) / all) * p.w, b = (to >= p.s.length ? 1 : measure(p.s.slice(0, to)) / all) * p.w;
  const at = (l, h) => [p.x + p.ux * l + p.vx * h, p.y + p.uy * l + p.vy * h], u = p.size * UP, d = -p.size * DOWN;
  return [...at(a, u), ...at(b, u), ...at(a, d), ...at(b, d)];
}
/** 한 줄에 이어진 네모를 하나로 잇는다(낱말마다 끊긴 형광펜이 되지 않게) */
export function joinQuads(list) {
  const out = [];
  for (const q of list) {
    const p = out[out.length - 1];
    if (p) {
      const ux = q[2] - q[0], uy = q[3] - q[1], l = Math.hypot(ux, uy) || 1, h = Math.hypot(q[4] - q[0], q[5] - q[1]) || 1, ph = Math.hypot(p[4] - p[0], p[5] - p[1]) || 1, pl = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1;
      const same = (ux * (p[2] - p[0]) + uy * (p[3] - p[1])) / l / pl > 0.99, dx = q[0] - p[2], dy = q[1] - p[3], gap = (dx * ux + dy * uy) / l, off = Math.abs(dx * uy - dy * ux) / l;
      if (same && gap > -0.5 * h && gap < 1.2 * h && off < 0.35 * Math.min(h, ph) && Math.abs(h - ph) < 0.35 * Math.max(h, ph)) {
        if (h > ph) { const [vx, vy] = [q[0] - q[4], q[1] - q[5]], k = 1; out[out.length - 1] = [p[4] + vx * k, p[5] + vy * k, q[2], q[3], p[4], p[5], q[6], q[7]]; } else { const [vx, vy] = [p[0] - p[4], p[1] - p[5]]; out[out.length - 1] = [p[0], p[1], q[6] + vx, q[7] + vy, p[4], p[5], q[6], q[7]]; }
        continue;
      }
    }
    out.push(q);
  }
  return out;
}

/** 조각들을 한 줄 글로 잇고, 글자 번호 → [조각, 조각 안 자리]를 찾게 한다 */
export function flat(list) {
  let s = ''; const from = [];
  list.forEach((p, i) => { from.push(s.length); s += p.s; if (p.eol && list[i + 1]) s += '\n'; });
  return { s, from };
}
/** 한 쪽에서 찾기. what: find-ops의 찾기 조건 → [{ quads, context }] */
export function findIn(list, what, limit = 2000, measure = widths, box = quadOf) {
  const re = what.q && toRegex(what); if (!re) return [];
  const { s, from } = flat(list), hay = s.replace(/\n/g, ' '), out = [], letter = /[\p{L}\p{N}_]/u;
  for (const m of hay.matchAll(re)) {
    const a = m.index, b = a + m[0].length; if (a === b) continue;
    if (what.word && ((a && letter.test(hay[a - 1])) || (hay[b] && letter.test(hay[b])))) continue;
    const quads = [];
    list.forEach((p, i) => { const f = Math.max(a - from[i], 0), t = Math.min(b - from[i], p.s.length); if (f < t) quads.push(box(p, f, t, measure)); });
    if (!quads.length) continue;
    out.push({ quads: joinQuads(quads), context: `${a > 12 ? '…' : ''}${hay.slice(Math.max(0, a - 12), b + 18)}${b + 18 < hay.length ? '…' : ''}`.trim() });
    if (out.length >= limit) break;
  }
  return out;
}

/** 고를 수 있는 투명한 글 층을 만든다. t: 쪽 좌표 → 화면 px 변환 */
export function textLayer(list, t) {
  const box = document.createElement('div'); box.className = 'pdf-text';
  const frag = document.createDocumentFragment(), k = Math.hypot(t[0], t[1]);
  list.forEach((p, i) => {
    const e = document.createElement('span'), size = p.size * k; e.textContent = p.s; e.dataset.i = i;
    const dir = (x, y) => [(t[0] * x + t[2] * y) / k, (t[1] * x + t[3] * y) / k], [ux, uy] = dir(p.ux, p.uy), [vx, vy] = dir(p.vx, p.vy), sx = (p.w * k) / ((widths(p.s) * size) / 100 || 1);
    const ox = p.x + p.vx * p.size * UP, oy = p.y + p.vy * p.size * UP;
    e.style.cssText = `font-size:${size.toFixed(2)}px;transform:matrix(${[ux * sx, uy * sx, -vx, -vy, t[0] * ox + t[2] * oy + t[4], t[1] * ox + t[3] * oy + t[5]].map((v) => v.toFixed(5)).join(',')})`;
    frag.append(e); if (p.eol) frag.append(document.createElement('br'));
  });
  box.append(frag);
  return box;
}
/** 지금 고른 글이 한 쪽의 글 층에서 차지하는 조각들 [[조각 번호, 처음, 끝]…] */
export function pickedIn(layer, range) {
  const out = [];
  for (const e of layer.children) {
    if (e.dataset.i == null || !range.intersectsNode(e)) continue;
    const n = e.firstChild, len = n.length; let a = 0, b = len;
    if (range.startContainer === n) a = range.startOffset; else if (range.comparePoint(n, 0) < 0) a = range.comparePoint(n, len) < 0 ? len : 0;
    if (range.endContainer === n) b = range.endOffset; else if (range.comparePoint(n, len) > 0) b = range.comparePoint(n, 0) > 0 ? 0 : len;
    if (a < b) out.push([Number(e.dataset.i), a, b]);
  }
  return out;
}

/** 윈도우가 읽은 줄 [[글, x, y, 폭, 높이]…]… → 글 조각. pt(x, y): 그림 px → 쪽 좌표 */
export function toPieces(lines, pt) {
  const out = [];
  for (const words of lines) {
    const hs = words.map((w) => w[4]).sort((a, b) => a - b), h = hs[Math.floor(hs.length * 0.75)] || 1, base = Math.max(...words.map((w) => w[2] + w[4])), row = [];
    for (const [s, x, y, w, wh] of words) {
      const prev = row[row.length - 1], bottom = Math.abs(y + wh - base) < h ? base : y + wh, size = h * 1.05, foot = bottom - h * 0.12;
      if (prev) prev.s += ' ';
      const o = pt(x, foot), r = pt(x + w, foot), u = pt(x, foot - size), l = Math.hypot(r[0] - o[0], r[1] - o[1]) || 1, H = Math.hypot(u[0] - o[0], u[1] - o[1]) || 1;
      row.push({ s, x: o[0], y: o[1], ux: (r[0] - o[0]) / l, uy: (r[1] - o[1]) / l, vx: (u[0] - o[0]) / H, vy: (u[1] - o[1]) / H, size: H, w: l, eol: false });
    }
    // 낱말 사이의 빈칸까지 앞 조각의 폭에 넣는다
    row.forEach((p, i) => { const q = row[i + 1]; if (q) p.w = Math.max(p.w, (q.x - p.x) * p.ux + (q.y - p.y) * p.uy); for (const k of ['x', 'y', 'size', 'w']) p[k] = Math.round(p[k] * 100) / 100; });
    if (row.length) row[row.length - 1].eol = true;
    out.push(...row);
  }
  return out;
}
/** 읽은 줄들이 제대로 선 글인지 셈한다. 두 자 넘게 이어진 한글의 비율로 가른다(공개 문서 35쪽: 바로 선 쪽 53% 이상, 돌아간 쪽 32% 이하) */
export function readScore(lines) {
  let han = 0, word = 0, all = 0;
  for (const [s] of lines.flat()) { const h = s.match(/[가-힣]/g)?.length || 0, w = s.match(/[\p{L}\d]/gu)?.length || 0; all += s.length; if (h > 1) han += h; if (w > 1) word += w; }
  return { han, word, sure: han >= 10 && han / all >= 0.4 };
}
/** 여러 방향으로 읽은 것 가운데 하나. 뚜렷이 낫지 않으면 돌리지 않은 것(첫째)을 쓴다 */
export function pickTurn(all) {
  const key = Math.max(...all.map((r) => r.han)) >= 6 ? 'han' : 'word', top = all.reduce((a, b) => (b[key] > a[key] ? b : a));
  return top[key] > all[0][key] * 1.5 ? top : all[0];
}
/** 시계 방향으로 돌린 그림의 점 → 돌리기 전 그림(폭 W, 높이 H)의 점 */
export const unturn = (x, y, turn, W, H) => (turn === 90 ? [y, H - x] : turn === 180 ? [W - x, H - y] : turn === 270 ? [W - y, x] : [x, y]);
