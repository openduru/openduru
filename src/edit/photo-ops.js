// 사진 보정의 셈. 화소 배열(RGBA)만 다루고 화면(DOM)을 모른다. 꾸미기(decorate)만 캔버스를 쓴다.
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

export const PLAIN = { bright: 0, contrast: 0, gamma: 0, warm: 0, vivid: 0, sharp: 0, tone: 'none', auto: false };
export const TONES = [['none', '그대로'], ['gray', '회색조'], ['sepia', '갈색조'], ['ink', '흑백'], ['negative', '반전']];
export const isPlain = (o) => Object.entries(PLAIN).every(([k, v]) => (o[k] ?? v) === v);

/** 어두운 끝과 밝은 끝 0.5%를 뺀 밝기의 폭 [lo, hi] */
export function levels(px) {
  const n = new Uint32Array(256);
  let all = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 8) { n[Math.round(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114)]++; all++; }
  const cut = all * 0.005;
  let lo = 0, hi = 255;
  for (let s = 0; lo < 255 && (s += n[lo]) <= cut; lo++);
  for (let s = 0; hi > 0 && (s += n[hi]) <= cut; hi--);
  return hi - lo < 16 ? [0, 255] : [lo, hi];
}

/** 값은 모두 -100~100. px를 고친다 */
export function adjust(px, w, h, o, range = o.auto ? levels(px) : null) {
  const lut = new Uint8ClampedArray(256), c = (o.contrast || 0) / 100, k = c >= 0 ? 1 + c * 2 : 1 + c * 0.9, g = 2 ** (-(o.gamma || 0) / 60);
  for (let v = 0; v < 256; v++) {
    let x = range ? ((v - range[0]) * 255) / (range[1] - range[0]) : v;
    x = 255 * (Math.min(1, Math.max(0, x / 255)) ** g);
    lut[v] = (x - 128) * k + 128 + (o.bright || 0) * 1.28;
  }
  const warm = (o.warm || 0) * 0.4, s = 1 + (o.vivid || 0) / 100, { tone } = o;
  for (let i = 0; i < px.length; i += 4) {
    let r = lut[px[i]] + warm, gr = lut[px[i + 1]], b = lut[px[i + 2]] - warm;
    const y = r * 0.299 + gr * 0.587 + b * 0.114;
    if (tone === 'gray' || tone === 'ink' || tone === 'sepia') {
      const v = tone === 'ink' ? (y >= 128 ? 255 : 0) : y;
      [r, gr, b] = tone === 'sepia' ? [v * 1.07 + 12, v * 0.96 + 6, v * 0.78] : [v, v, v];
    } else if (s !== 1) { r = y + (r - y) * s; gr = y + (gr - y) * s; b = y + (b - y) * s; }
    if (tone === 'negative') { r = 255 - r; gr = 255 - gr; b = 255 - b; }
    px[i] = clamp(r); px[i + 1] = clamp(gr); px[i + 2] = clamp(b);
  }
  if (o.sharp) focus(px, w, h, o.sharp);
  return px;
}

/** 고른 색([r,g,b])과 비슷한 곳을 투명하게. near: 0~100, 비슷한 정도. 가장자리는 조금씩 옅게 */
export function keyOut(px, [r, g, b], near) {
  const full = near * 2.2 + 2, soft = full * 1.35 + 6;
  for (let i = 0; i < px.length; i += 4) {
    const d = Math.sqrt((px[i] - r) ** 2 + (px[i + 1] - g) ** 2 + (px[i + 2] - b) ** 2);
    if (d <= full) px[i + 3] = 0; else if (d < soft) px[i + 3] = Math.round(px[i + 3] * ((d - full) / (soft - full)));
  }
  return px;
}
/** 기운 사진을 돌려도 빈 모서리가 생기지 않게 키울 배수 */
export function coverScale(w, h, deg) { const a = Math.abs(deg) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return Math.max(c + (h / w) * s, c + (w / h) * s); }

/** 또렷하게(+) 또는 흐리게(-): 둘레의 평균과 견줘 벌리거나 좁힌다 */
function focus(px, w, h, by) {
  const from = by < 0 ? Math.max(1, Math.round((-by / 100) * Math.max(2, Math.min(w, h) / 60))) : 1, soft = blur(px, w, h, from), k = by > 0 ? (by / 100) * 1.6 : -1;
  for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) px[i + c] = clamp(px[i + c] + (px[i + c] - soft[i + c]) * k);
}
/** 네모 평균 두 번(가로·세로). 반지름 r */
export function blur(px, w, h, r) {
  let a = Uint8ClampedArray.from(px), b = new Uint8ClampedArray(px.length);
  const pass = (n, m, step, line) => {
    for (let j = 0; j < m; j++) for (let c = 0; c < 4; c++) {
      const at = (i) => j * line + Math.min(n - 1, Math.max(0, i)) * step + c;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[at(i)];
      for (let i = 0; i < n; i++) { b[at(i)] = sum / (2 * r + 1); sum += a[at(i + r + 1)] - a[at(i - r)]; }
    }
    [a, b] = [b, a];
  };
  for (let k = 0; k < 2; k++) { pass(w, h, 4, w * 4); pass(h, w, w * 4, 4); }
  return a;
}

export const FRAMES = [['none', '없음'], ['shadow', '그림자'], ['reflect', '반사'], ['glow', '네온'], ['soft', '옅은 테두리'], ['round', '둥근 모서리']];
/** 꾸민 새 캔버스. 그림자·반사·네온은 바깥으로 자리가 늘어난다. { canvas, dx, dy }: 늘어난 폭과 높이의 비율 */
export function decorate(src, kind, size, color = '#0d9488', make = () => document.createElement('canvas')) {
  const w = src.width, h = src.height, m = Math.max(1, Math.round((Math.min(w, h) * size) / 100));
  const canvas = make(), g = () => canvas.getContext('2d'), fit = (cw, ch) => { canvas.width = cw; canvas.height = ch; return g(); };
  if (kind === 'none' || !size) { fit(w, h).drawImage(src, 0, 0); return canvas; }
  if (kind === 'shadow') { const c = fit(w + m * 2, h + m * 2); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = m; c.shadowOffsetX = c.shadowOffsetY = m * 0.6; c.drawImage(src, m * 0.4, m * 0.4); return canvas; }
  if (kind === 'glow') { const c = fit(w + m * 2, h + m * 2); c.shadowColor = color; c.shadowBlur = m; for (let i = 0; i < 3; i++) c.drawImage(src, m, m); return canvas; }
  if (kind === 'reflect') {
    const gap = Math.round(m * 0.15), c = fit(w, h + gap + m * 2), t = make(); t.width = w; t.height = m * 2;
    const x = t.getContext('2d'); x.save(); x.translate(0, h); x.scale(1, -1); x.drawImage(src, 0, 0); x.restore();
    const fade = x.createLinearGradient(0, 0, 0, t.height); fade.addColorStop(0, 'rgba(0,0,0,.45)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalCompositeOperation = 'destination-in'; x.fillStyle = fade; x.fillRect(0, 0, w, t.height);
    c.drawImage(src, 0, 0); c.drawImage(t, 0, h + gap); return canvas;
  }
  const c = fit(w, h), t = make(); t.width = w; t.height = h; // 가장자리를 옅게 하거나 모서리를 둥글게
  const x = t.getContext('2d'); x.fillStyle = '#000';
  if (kind === 'soft') { x.filter = `blur(${m / 2}px)`; x.fillRect(m, m, Math.max(1, w - m * 2), Math.max(1, h - m * 2)); } else { x.beginPath(); x.roundRect(0, 0, w, h, m); x.fill(); }
  c.drawImage(src, 0, 0); c.globalCompositeOperation = 'destination-in'; c.drawImage(t, 0, 0);
  return canvas;
}
