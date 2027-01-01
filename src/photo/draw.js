// 고친 사진을 그린다. 화면에 보일 때와 저장할 때 같은 코드를 쓴다.
import { around, blocks, EDGE, fakeCells, frame, unturn } from './model.js';

export const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/** 크게 줄일 때는 반씩 줄여 계단을 막는다 */
export function shrinkTo(src, w, h) {
  let sw = src.width, sh = src.height, from = src;
  while (sw / 2 >= w && sh / 2 >= h) { const c = canvasOf(sw / 2, sh / 2), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, c.width, c.height); if (from !== src) from.width = 0; from = c; sw = c.width; sh = c.height; }
  if (from !== src && sw === Math.round(w) && sh === Math.round(h)) return from;
  const c = canvasOf(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, c.width, c.height); if (from !== src) from.width = 0;
  return c;
}

/** 사진을 돌려 그린 바탕. k: 배율. saving: 파일로 만들 그림판. 그래픽 메모리에 올리지 않아 큰 사진에서 메모리를 덜 쓰고 빠르다 */
const SAVING = { willReadFrequently: true };
export function base(bmp, st, k = 1, saving = false) {
  const [fw, fh] = frame(st, bmp.width, bmp.height), c = canvasOf(fw * k, fh * k), g = c.getContext('2d', saving ? SAVING : undefined);
  const small = k < 1 ? shrinkTo(bmp, Math.max(1, bmp.width * k), Math.max(1, bmp.height * k)) : bmp;
  g.imageSmoothingQuality = 'high'; g.save(); g.translate(c.width / 2, c.height / 2); g.rotate(st.turn * Math.PI / 180);
  const [dw, dh] = st.turn % 180 ? [c.height, c.width] : [c.width, c.height];
  g.drawImage(small, -dw / 2, -dh / 2, dw, dh); g.restore(); /* 이 위에 표시를 그리므로 좌표를 되돌려 둔다 */ if (small !== bmp) small.width = 0;
  c.photo = { bmp, turn: st.turn, fw, fh }; // 모자이크가 둘레의 색을 본디 사진에서 가져온다(배율이 달라도 같은 색)
  return c;
}

/** 돌린 사진의 한 조각을 본디 크기로. 큰 사진을 통째로 펼치지 않는다 */
export function patch(bmp, st, { x, y, w, h }) {
  const [fw, fh] = frame(st, bmp.width, bmp.height), c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.translate(fw / 2 - x, fh / 2 - y); g.rotate(st.turn * Math.PI / 180); g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); return c;
}

function shape(g, m, more = 0) { g.beginPath(); if (m.oval) g.ellipse(m.x + m.w / 2, m.y + m.h / 2, m.w / 2 + more, m.h / 2 + more, 0, 0, Math.PI * 2); else g.rect(m.x - more, m.y - more, m.w + more * 2, m.h + more * 2); }
/** 둘레의 색들. 가린 자리의 화소는 하나도 읽지 않는다: 고른 네모만 하나씩 잘라 와 한 점으로 줄인다 */
const seen = new WeakMap();
function edgeColors(m, marks, { bmp, turn, fw, fh }) {
  const key = JSON.stringify([turn, ...marks.filter((q) => q.kind === 'hide').map((q) => [q.x, q.y, q.w, q.h, q.how === 'smile', !!q.oval])]), was = seen.get(m); if (was?.bmp === bmp && was.key === key) return was.colors;
  const at = around(m, marks, fw, fh), colors = []; if (at.length) {
    const c = canvasOf(at[0].w, at[0].h), g = c.getContext('2d', { willReadFrequently: true });
    for (const r of at) { const q = unturn(r, turn, bmp.width, bmp.height); g.clearRect(0, 0, c.width, c.height); g.drawImage(bmp, q.x, q.y, q.w, q.h, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data, sum = [0, 0, 0], n = d.length / 4; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) sum[j] += d[i + j]; colors.push(sum.map((v) => v / n)); }
    c.width = 0;
  }
  seen.set(m, { bmp, key, colors }); return colors;
}
/** 가짜 모자이크: 자리를 새 색으로 모두 덮는다. 사진에서 본 가림 자리의 색은 쓰지 않는다 */
function mosaic(g, m, marks, photo) {
  const [nx, ny] = blocks(m.w, m.h), cells = fakeCells(nx, ny, photo ? edgeColors(m, marks, photo) : [], m.seed), t = canvasOf(nx, ny), tg = t.getContext('2d');
  cells.forEach(([r, b, l], i) => { tg.fillStyle = `rgb(${r},${b},${l})`; tg.fillRect(i % nx, Math.floor(i / nx), 1, 1); });
  const w = m.w + EDGE * 2, h = m.h + EDGE * 2; g.imageSmoothingEnabled = false; g.drawImage(t, m.x - EDGE, m.y - EDGE, w, h); t.width = 0;
}
function smile(g, m) {
  const r = Math.max(m.w, m.h) / 2, cx = m.x + m.w / 2, cy = m.y + m.h / 2;
  g.fillStyle = '#fcd34d'; g.strokeStyle = '#92400e'; g.lineWidth = r * 0.07; g.lineCap = 'round';
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#78350f'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * r * 0.34, cy - r * 0.18, r * 0.09, r * 0.15, 0, 0, Math.PI * 2); g.fill(); }
  g.beginPath(); g.arc(cx, cy + r * 0.08, r * 0.5, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
}
export const FONT = (size) => `600 ${size}px Pretendard, "Malgun Gothic", sans-serif`;
export function textBox(g, m) { g.font = FONT(m.size); const lines = m.text.split('\n'); return { x: m.x, y: m.y, w: Math.max(...lines.map((t) => g.measureText(t).width), m.size * 0.5), h: lines.length * m.size * 1.3 }; }

/** 표시들을 그린다. g의 좌표는 돌린 사진 px, src는 돌린 바탕(base가 준 것) */
export function drawMarks(g, marks, src) {
  for (const m of marks) {
    g.save();
    if (m.kind === 'hide') {
      if (m.how === 'smile') smile(g, m);
      else {
        shape(g, m, m.how === 'color' ? 0 : EDGE); g.clip();
        if (m.how === 'color') { g.fillStyle = m.color; g.fillRect(m.x, m.y, m.w, m.h); } else mosaic(g, m, marks, src.photo);
      }
    } else if (m.kind === 'text') {
      g.font = FONT(m.size); g.textBaseline = 'middle'; g.lineJoin = 'round';
      m.text.split('\n').forEach((t, i) => { const y = m.y + m.size * 1.3 * (i + 0.5); g.strokeStyle = m.color === '#ffffff' ? '#111827' : '#ffffff'; g.lineWidth = m.size * 0.16; g.strokeText(t, m.x, y); g.fillStyle = m.color; g.fillText(t, m.x, y); });
    } else {
      g.strokeStyle = g.fillStyle = m.color; g.lineWidth = m.line; g.lineCap = g.lineJoin = 'round';
      if (m.kind === 'box') g.strokeRect(m.x, m.y, m.w, m.h);
      else {
        const a = Math.atan2(m.y2 - m.y, m.x2 - m.x), n = m.line * 4;
        g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(m.x2 - Math.cos(a) * n * 0.7, m.y2 - Math.sin(a) * n * 0.7); g.stroke();
        g.beginPath(); g.moveTo(m.x2, m.y2); for (const s of [-1, 1]) g.lineTo(m.x2 - Math.cos(a + s * 0.45) * n, m.y2 - Math.sin(a + s * 0.45) * n); g.closePath(); g.fill();
      }
    }
    g.restore();
  }
}

/** 저장할 그림: 돌리고, 표시를 새겨 넣고, 자른다 */
export function finish(bmp, st) {
  const b = base(bmp, st, 1, true), g = b.getContext('2d'), [fw, fh] = frame(st, bmp.width, bmp.height);
  drawMarks(g, st.marks, b); b.photo = null; // 가리기는 본디 화소를 덮어쓰므로 저장한 파일에서 걷어 낼 수 없다
  const c = st.crop; if (!c || (c.w >= fw && c.h >= fh)) return b;
  const out = canvasOf(c.w, c.h); out.getContext('2d', SAVING).drawImage(b, -Math.round(c.x), -Math.round(c.y)); b.width = 0;
  return out;
}
