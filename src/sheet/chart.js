// 시트 안의 차트를 그린다. 값과 이름을 바르게 보이는 것이 먼저이고, 꾸밈은 엑셀의 기본 모양을 따른다.
import { ticks } from './model.js';
const FONT = (n, b) => `${b ? '600 ' : ''}${n}px "맑은 고딕", Pretendard, sans-serif`, INK = '#404040', SOFT = '#d9d9d9';
const PLAIN = ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#264478', '#9e480e', '#636363', '#997300'];
const num = (v) => (Math.abs(v) >= 1e15 ? v.toExponential(2) : Number(v.toPrecision(12)).toLocaleString('ko-KR', { maximumFractionDigits: 6 }));
const cut = (g, t, w) => { let s = String(t ?? ''); if (g.measureText(s).width <= w) return s; while (s && g.measureText(`${s}…`).width > w) s = s.slice(0, -1); return s ? `${s}…` : ''; };

/** g: 왼쪽 위가 (0,0)인 캔버스, w·h: 크기(px), data: chartData()의 결과 */
export function drawChart(g, w, h, chart, draw, data) {
  const colors = draw?.colors?.length ? draw.colors : PLAIN, color = (i) => colors[i % colors.length], round = chart.kind === 'pie' || chart.kind === 'doughnut';
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.strokeStyle = SOFT; g.lineWidth = 1; g.strokeRect(0.5, 0.5, w - 1, h - 1);
  g.textBaseline = 'middle'; let top = 10; const title = chart.title || (data.length === 1 && !round ? data[0].name : '');
  if (title) { g.font = FONT(14, true); g.fillStyle = INK; g.textAlign = 'center'; g.fillText(cut(g, title, w - 20), w / 2, top + 9); top += 26; }
  const all = data.flatMap((s) => s.vals.filter((v) => v != null)); let bottom = h - 10;
  if (!all.length || !['bar', 'line', 'area', 'pie', 'doughnut', 'scatter'].includes(chart.kind)) {
    g.font = FONT(12); g.fillStyle = '#767676'; g.textAlign = 'center'; g.fillText(all.length ? '지원하지 않는 차트' : '값 없음', w / 2, (top + h) / 2); g.restore(); return;
  }
  g.font = FONT(11);
  if (chart.legend) { // 아래쪽 범례
    const names = round ? data[0].cats.slice(0, data[0].vals.length) : data.map((s) => s.name), row = [[]]; let x = 0;
    names.slice(0, 40).forEach((n, i) => { const t = cut(g, n, Math.min(140, w / 2)), ww = g.measureText(t).width + 26; if (x + ww > w - 20 && row.at(-1).length) { row.push([]); x = 0; } row.at(-1).push([t, i, ww]); x += ww; });
    const some = row.slice(0, 3); bottom -= some.length * 17; g.textAlign = 'left';
    some.forEach((r, k) => { let at = (w - r.reduce((n, a) => n + a[2], 0)) / 2; const y = bottom + 9 + k * 17; for (const [t, i, ww] of r) { g.fillStyle = color(i); g.fillRect(at + 4, y - 4, 9, 9); g.fillStyle = INK; g.fillText(t, at + 17, y); at += ww; } }); bottom -= 6;
  }
  if (round) {
    const s = data[0], vals = s.vals.map((v) => Math.max(0, v || 0)), sum = vals.reduce((a, b) => a + b, 0) || 1, r = Math.max(10, Math.min(w - 40, bottom - top) / 2 - 4), cx = w / 2, cy = (top + bottom) / 2; let a = -Math.PI / 2;
    vals.forEach((v, i) => { const e = a + (v / sum) * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, a, e); g.closePath(); g.fillStyle = color(i); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.stroke(); if (chart.labels && v / sum > 0.03) { const m = (a + e) / 2; g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(num(v), cx + Math.cos(m) * r * 0.65, cy + Math.sin(m) * r * 0.65); } a = e; });
    if (chart.kind === 'doughnut') { g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, r * 0.55, 0, 7); g.fill(); }
    g.restore(); return;
  }
  const flat = draw?.across && chart.kind === 'bar', scatter = chart.kind === 'scatter', lo = Math.min(...all), hi = Math.max(...all);
  const [y0, y1, step] = ticks(chart.kind === 'line' || scatter ? (lo > 0 && lo > hi * 0.8 ? lo - (hi - lo) * 0.2 : Math.min(0, lo)) : Math.min(0, lo), Math.max(0, hi) || hi), marks = []; for (let v = y0; v <= y1 + step / 2; v += step) marks.push(Math.abs(v) < step / 1e6 ? 0 : v);
  const cats = data.reduce((a, s) => (s.cats.length > a.length ? s.cats : a), []), n = Math.max(1, ...data.map((s) => s.vals.length));
  const wide = Math.max(...marks.map((v) => g.measureText(num(v)).width)), names = flat ? Math.min(w * 0.3, Math.max(...cats.slice(0, 200).map((t) => g.measureText(t).width), 10)) : wide;
  const L = 14 + names + (chart.y && !flat ? 16 : 0), R = w - 14, B = bottom - 18 - (chart.x ? 16 : 0), T = top + 4, W = Math.max(10, R - L), H = Math.max(10, B - T);
  const Y = (v) => B - ((v - y0) / (y1 - y0)) * H, X = (v) => L + ((v - y0) / (y1 - y0)) * W;
  g.lineWidth = 1; g.fillStyle = INK;
  for (const v of marks) { g.strokeStyle = SOFT; g.beginPath(); if (flat) { g.moveTo(Math.round(X(v)) + 0.5, T); g.lineTo(Math.round(X(v)) + 0.5, B); } else { g.moveTo(L, Math.round(Y(v)) + 0.5); g.lineTo(R, Math.round(Y(v)) + 0.5); } g.stroke(); g.textAlign = flat ? 'center' : 'right'; g.fillText(num(v), flat ? X(v) : L - 6, flat ? B + 10 : Y(v)); }
  if (chart.x) { g.textAlign = 'center'; g.fillText(cut(g, chart.x, W), L + W / 2, bottom - 6); }
  if (chart.y) { g.save(); g.translate(12, T + H / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(cut(g, chart.y, H), 0, 0); g.restore(); }
  if (scatter) {
    const xs = data.flatMap((s) => s.xs || s.vals.map((_, i) => i + 1)).filter((v) => typeof v === 'number'), [x0, x1, xs1] = ticks(Math.min(0, ...xs), Math.max(...xs)), PX = (v) => L + ((v - x0) / (x1 - x0)) * W;
    g.textAlign = 'center'; for (let v = x0; v <= x1 + xs1 / 2; v += xs1) g.fillText(num(v), PX(v), B + 10);
    data.forEach((s, i) => { g.fillStyle = color(i); s.vals.forEach((v, k) => { const x = s.xs ? s.xs[k] : k + 1; if (v != null && typeof x === 'number') { g.beginPath(); g.arc(PX(x), Y(v), 3.5, 0, 7); g.fill(); } }); }); g.restore(); return;
  }
  const band = (flat ? H : W) / n, every = flat ? Math.ceil(14 / band) : Math.max(1, Math.ceil(Math.max(...cats.slice(0, 200).map((t) => Math.min(80, g.measureText(t).width)), 1) / Math.max(1, band - 4) / (band > 40 ? 3 : 1)));
  for (let i = 0; i < n; i += Math.max(1, every)) { if (flat) { g.textAlign = 'right'; g.fillText(cut(g, cats[i], names), L - 6, B - band * (i + 0.5)); } else { g.textAlign = 'center'; g.fillText(cut(g, cats[i], Math.max(band * Math.max(1, every) - 4, 24)), L + band * (i + 0.5), B + 10); } }
  if (chart.kind === 'bar') {
    const bw = Math.max(1, (band * 0.66) / data.length);
    data.forEach((s, i) => { g.fillStyle = color(i); s.vals.forEach((v, k) => { if (v == null) return; const at = band * k + (band - bw * data.length) / 2 + bw * i, z = flat ? X(Math.max(y0, Math.min(y1, 0))) : Y(Math.max(y0, Math.min(y1, 0))), e = flat ? X(v) : Y(v); if (flat) g.fillRect(Math.min(z, e), B - at - bw, Math.abs(e - z), bw); else g.fillRect(L + at, Math.min(z, e), bw, Math.abs(e - z)); }); });
  } else data.forEach((s, i) => {
    g.strokeStyle = g.fillStyle = color(i); g.lineWidth = 2.2; g.lineJoin = 'round'; let on = false; g.beginPath(); const pt = (k) => L + band * (k + 0.5);
    if (chart.kind === 'area') { g.moveTo(pt(0), Y(Math.max(0, y0))); s.vals.forEach((v, k) => g.lineTo(pt(k), Y(v || 0))); g.lineTo(pt(s.vals.length - 1), Y(Math.max(0, y0))); g.globalAlpha = 0.75; g.fill(); g.globalAlpha = 1; return; }
    s.vals.forEach((v, k) => { if (v == null) { on = false; return; } if (on) g.lineTo(pt(k), Y(v)); else g.moveTo(pt(k), Y(v)); on = true; }); g.stroke();
    if (n <= 40) s.vals.forEach((v, k) => { if (v != null) { g.beginPath(); g.arc(pt(k), Y(v), 3, 0, 7); g.fill(); } });
  });
  if (chart.labels) { g.fillStyle = INK; g.textAlign = 'center'; data.forEach((s, i) => s.vals.forEach((v, k) => { if (v == null || band < 14) return; const off = chart.kind === 'bar' ? band * k + (band * 0.17) + ((band * 0.66) / data.length) * (i + 0.5) : band * (k + 0.5); if (flat) { g.textAlign = 'left'; g.fillText(num(v), X(v) + 4, B - off); } else g.fillText(num(v), L + off, Y(v) - 8); })); }
  g.restore();
}
