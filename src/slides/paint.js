// 엔진이 준 그림 목록(1/96인치 단위)을 캔버스에 그린다. 화면·쪽 그림·인쇄·PDF가 모두 이 하나를 쓴다.
// 자리와 크기는 엔진이 다 정했고, 여기서는 도형·그림·글을 순서대로 칠하기만 한다.
import { cssFont } from './metrics.js';

const DASH = { sysDot: [1, 1], dot: [1, 3], sysDash: [3, 1], dash: [4, 3], lgDash: [8, 3], sysDashDot: [3, 1, 1, 1], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], dashDotDot: [3, 1, 1, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1], lgDashDotDot: [8, 3, 1, 3, 1, 3] };
const FAR = 20000; // 그림자만 남기려고 도형을 화면 밖에서 그릴 때의 거리

/** 목록에 쓰인 그림 파일들 */
export function assetsOf(list, out = new Set()) {
  for (const p of list.primitives || []) { if (p.kind === 'image' && p.assetId) out.add(p.assetId); if (p.primitives) assetsOf(p, out); }
  return out;
}

function trace(g, path, x, y, w, h) {
  g.beginPath();
  for (const c of path) {
    const px = x + c.x * w, py = y + c.y * h;
    if (c.type === 'move') g.moveTo(px, py); else if (c.type === 'line') g.lineTo(px, py);
    else if (c.type === 'quad') g.quadraticCurveTo(x + c.cpx * w, y + c.cpy * h, px, py);
    else if (c.type === 'cubic') g.bezierCurveTo(x + c.cp1x * w, y + c.cp1y * h, x + c.cp2x * w, y + c.cp2y * h, px, py);
    else g.closePath();
  }
}
function tint(g, paint, x, y, w, h) {
  if (paint.kind !== 'gradient') return paint.color;
  const stops = [...paint.stops].sort((a, b) => a.position - b.position); if (stops.length < 2) return stops[0]?.color || 'transparent';
  const cx = x + w / 2, cy = y + h / 2, r = Math.hypot(w, h) / 2 || 1; let f;
  if (paint.gradientType === 'linear') {
    // 각도 방향으로 도형 끝에서 끝까지(모서리가 첫 색·끝 색이 되는 길이)
    const a = ((paint.angleDeg || 0) * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a), half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2 || 1;
    f = g.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  } else f = g.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const s of stops) f.addColorStop(Math.max(0, Math.min(1, s.position)), s.color);
  return f;
}
function turn(g, p) {
  const t = p.transform; if (!t) return;
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  g.translate(cx, cy); if (t.rotationDeg) g.rotate((t.rotationDeg * Math.PI) / 180); if (t.flipH || t.flipV) g.scale(t.flipH ? -1 : 1, t.flipV ? -1 : 1); g.translate(-cx, -cy);
}
function pen(g, s, x, y, w, h) {
  if (!(s.width > 0)) return false;
  g.lineWidth = s.width; g.strokeStyle = s.paint ? tint(g, s.paint, x, y, w, h) : s.color; g.lineJoin = s.join === 'round' || s.join === 'bevel' ? s.join : 'miter'; g.lineCap = 'butt';
  const d = DASH[s.dashStyle]; g.setLineDash(d ? d.map((u) => Math.max(1, u * s.width)) : s.dashed && s.dashStyle !== 'solid' ? [Math.max(3, s.width * 2), Math.max(2, s.width)] : []);
  return true;
}
/** 화살표가 붙는 끝은 선을 화살촉 안쪽에서 멈춘다(굵은 선의 네모난 끝이 촉 밖으로 나오지 않게) */
function ends(g, s, path, x, y, w, h) {
  if (!s.headEnd && !s.tailEnd) return;
  const pts = []; const push = (a, b) => { const l = pts.at(-1); if (!l || l[0] !== a || l[1] !== b) pts.push([a, b]); };
  for (const c of path) { if (c.type === 'close') continue; if (c.type === 'quad') push(x + c.cpx * w, y + c.cpy * h); if (c.type === 'cubic') { push(x + c.cp1x * w, y + c.cp1y * h); push(x + c.cp2x * w, y + c.cp2y * h); } push(x + c.x * w, y + c.y * h); }
  if (pts.length < 2) return;
  g.setLineDash([]); g.fillStyle = g.strokeStyle;
  for (const [e, from, tip] of [[s.headEnd, pts[1], pts[0]], [s.tailEnd, pts.at(-2), pts.at(-1)]]) {
    if (!e || !(e.width > 0) || !(e.length > 0)) continue;
    const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]); if (len < 1e-6) continue;
    const ux = (tip[0] - from[0]) / len, uy = (tip[1] - from[1]) / len, nx = -uy * e.width / 2, ny = ux * e.width / 2, bx = tip[0] - ux * e.length, by = tip[1] - uy * e.length;
    g.beginPath();
    if (e.kind === 'oval') g.ellipse(tip[0], tip[1], e.length / 2, e.width / 2, Math.atan2(uy, ux), 0, Math.PI * 2);
    else if (e.kind === 'diamond') { const ax = ux * e.length / 2, ay = uy * e.length / 2; g.moveTo(tip[0] + ax, tip[1] + ay); g.lineTo(tip[0] + nx, tip[1] + ny); g.lineTo(tip[0] - ax, tip[1] - ay); g.lineTo(tip[0] - nx, tip[1] - ny); g.closePath(); }
    else { g.moveTo(bx + nx, by + ny); g.lineTo(tip[0], tip[1]); g.lineTo(bx - nx, by - ny); if (e.kind === 'arrow') { g.lineWidth = s.width; g.stroke(); continue; } if (e.kind === 'stealth') g.lineTo(tip[0] - ux * e.length * 0.6, tip[1] - uy * e.length * 0.6); g.closePath(); }
    g.fill();
  }
}

/** env: { canvas(w, h), image(assetId) → 그릴 수 있는 그림 또는 null, k: 배율 } */
export function paintSlide(g, list, env) {
  g.save();
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, list.width, list.height);
  if (list.background) { g.fillStyle = tint(g, list.background, 0, 0, list.width, list.height); g.fillRect(0, 0, list.width, list.height); }
  g.beginPath(); g.rect(0, 0, list.width, list.height); g.clip();
  if ('fontKerning' in g) g.fontKerning = 'none';
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  for (const p of list.primitives) paint(g, p, env);
  g.restore();
}
function paint(g, p, env) {
  g.save(); turn(g, p);
  if (p.kind === 'shape') shape(g, p, env); else if (p.kind === 'image') picture(g, p, env); else if (p.kind === 'textBox') words(g, p, env);
  else if (p.kind === 'chart' || p.kind === 'table') { g.beginPath(); const m = p.kind === 'table' ? 4 : 0; g.rect(p.x - m, p.y - m, p.w + m * 2, p.h + m * 2); g.clip(); for (const c of p.primitives) paint(g, c, env); }
  else if (p.label) { g.fillStyle = '#f3f4f6'; g.fillRect(p.x, p.y, p.w, p.h); g.strokeStyle = '#c4c9d1'; g.lineWidth = 1; g.setLineDash([4, 3]); g.strokeRect(p.x, p.y, p.w, p.h); }
  g.restore();
}

/** 그림자: 도형의 모양만 화면 밖에 그리고 그 그림자를 제자리에 떨어뜨린다 */
function shade(g, s, env, draw) {
  if (!s || /^#[0-9a-f]{6}00$/i.test(s.color)) return;
  const k = env.k || 1, m = g.getTransform(), c = env.canvas(Math.max(1, g.canvas.width), Math.max(1, g.canvas.height)), q = c.getContext('2d');
  const sx = s.scaleX ?? 1, sy = s.scaleY ?? 1; q.setTransform(m.a * sx, m.b * sy, m.c * sx, m.d * sy, m.e * sx, m.f * sy); draw(q);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.shadowColor = s.color; g.shadowBlur = (s.blur || 0) * k; g.shadowOffsetX = (s.dx || 0) * k + FAR; g.shadowOffsetY = (s.dy || 0) * k; g.drawImage(c, -FAR, 0); g.restore();
}
function shape(g, p, env) {
  const { x, y, w, h } = p, rule = p.evenOdd ? 'evenodd' : 'nonzero'; if (!p.path?.length) return;
  if (p.clip) { trace(g, p.clip, x, y, w, h); g.clip(); }
  const draw = (g) => {
    if (p.fill) { trace(g, p.path, x, y, w, h); g.fillStyle = tint(g, p.fill, x, y, w, h); g.fill(rule); }
    if (p.stroke && pen(g, p.stroke, x, y, w, h)) { trace(g, p.path, x, y, w, h); g.stroke(); ends(g, p.stroke, p.path, x, y, w, h); }
  };
  if (p.shadow) shade(g, p.shadow, env, (q) => { if (p.shadow.paths?.length) for (const s of p.shadow.paths) { trace(q, s.path, x, y, w, h); if (s.fill && p.fill) { q.fillStyle = tint(q, p.fill, x, y, w, h); q.fill(); } if (s.stroke && pen(q, s.stroke, x, y, w, h)) { trace(q, s.path, x, y, w, h); q.stroke(); } } else draw(q); });
  draw(g);
}

function picture(g, p, env) {
  const { x, y, w, h } = p, crop = { left: 0, top: 0, right: 0, bottom: 0, ...p.crop }, keepX = 1 - crop.left - crop.right, keepY = 1 - crop.top - crop.bottom;
  const src = p.assetId ? env.image(p.assetId, p.effects) : null, at = p.destination || { x, y, w, h };
  const outline = (g) => { if (p.path) trace(g, p.path, x, y, w, h); else { g.beginPath(); g.rect(x, y, w, h); } };
  const draw = (g) => {
    if (src && keepX > 0 && keepY > 0) {
      g.save(); if (p.path || p.crop) { outline(g); g.clip(); }
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      const iw = src.width, ih = src.height;
      if (p.tile) { const cut = env.canvas(Math.max(1, Math.round(iw * keepX)), Math.max(1, Math.round(ih * keepY))); cut.getContext('2d').drawImage(src, -crop.left * iw, -crop.top * ih); const fill = g.createPattern(cut, 'repeat'), sx = p.tile.scaleX / (src.shrunk || 1), sy = p.tile.scaleY / (src.shrunk || 1); g.translate(at.x, at.y); g.scale(sx, sy); g.fillStyle = fill; g.fillRect(0, 0, at.w / sx, at.h / sy); }
      else g.drawImage(src, crop.left * iw, crop.top * ih, iw * keepX, ih * keepY, at.x, at.y, at.w, at.h);
      g.restore();
    }
    if (p.stroke && pen(g, p.stroke, x, y, w, h)) { outline(g); g.stroke(); }
  };
  if (p.shadow) shade(g, p.shadow, env, draw);
  draw(g);
  if (!src && p.assetId) { g.save(); g.setLineDash([4, 3]); g.lineWidth = 1; g.strokeStyle = '#9aa1ab'; g.strokeRect(x, y, w, h); g.restore(); }
}

function words(g, p, env) {
  if (!p.lines?.length) return;
  if (!p.overflow) { g.beginPath(); g.rect(p.x - 2, p.y - 2, p.w + 4, p.h + 4); g.clip(); }
  const draw = (g) => { for (const line of p.lines) { const stops = new Map((line.caretStops || []).map((s) => [s.position, s.x])); for (const r of line.runs) run(g, r, line, stops); } };
  if (p.textShadow) shade(g, p.textShadow, env, draw);
  draw(g);
}
/** 커서 자리를 주지 않는 글(차트)은 글리프 자리로 낱말을 놓는다 */
const glyphs = (r) => (r.at ||= new Map((r.glyphs || []).map((q) => [q.cluster, q.x])));
const PIECE = /\s+|[^\s]+/g;
/** 한 도막의 글. 엔진이 정한 자리에 낱말마다 놓고, 폭이 다른 글꼴로 그릴 때는 그 폭에 맞춰 살짝 늘이거나 줄인다 */
function run(g, r, line, stops) {
  const y = line.baseline - (r.baselineOffsetPx || 0), size = r.fontSizePx;
  if ('fontKerning' in g) g.fontKerning = 'none';
  g.font = cssFont(size, r.fontFamily, r.bold, r.italic); g.fillStyle = r.color;
  const place = (i) => (stops.size ? stops.get(r.start + i) : glyphs(r).get(i)) ?? (i >= r.text.length ? r.x + r.width : null);
  const put = (text, x, room) => {
    if (!text.trim()) return;
    const own = g.measureText(text).width;
    if (room == null || Math.abs(own - room) <= Math.max(0.35, own * 0.004) || !own) g.fillText(text, x, y);
    else { const s = Math.max(0.6, Math.min(1.5, room / own)); g.save(); g.translate(x + (room - own * s) / 2, y); g.scale(s, 1); g.fillText(text, 0, 0); g.restore(); }
  };
  if (r.end - r.start !== r.text.length) put(r.text, r.x, r.width); // 필드 등 글자 수가 자리 수와 다른 것
  else if (r.letterSpacingPx) { let i = 0; for (const ch of r.text) { const x = place(i); if (x != null) put(ch, x, null); i += ch.length; } }
  else for (const m of r.text.matchAll(PIECE)) { const x = place(m.index) ?? r.x, to = place(m.index + m[0].length); put(m[0], x, to == null ? null : to - x); }
  if (r.underline || r.strike) {
    const t = Math.max(1, size * 0.05); if (r.underline) g.fillRect(r.x, y + size * 0.08, r.width, t);
    if (r.strike === 'sngStrike') g.fillRect(r.x, y - size * 0.3, r.width, t); if (r.strike === 'dblStrike') { g.fillRect(r.x, y - size * 0.3 - t, r.width, t); g.fillRect(r.x, y - size * 0.3 + t, r.width, t); }
  }
}

const hex = (c) => { const h = c.replace('#', ''); return [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255)); };
/** 그림 효과(흑백·밝기·투명 등)를 픽셀에 입힌다 */
export function applyEffects(d, effects) {
  const luma = (i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  for (const e of effects) {
    if (e.kind === 'alpha') for (let i = 3; i < d.length; i += 4) d[i] = Math.round(d[i] * Math.max(0, Math.min(1, e.amount)));
    else if (e.kind === 'grayscale') for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.round(luma(i));
    else if (e.kind === 'biLevel') for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = luma(i) < e.threshold * 255 ? 0 : 255;
    else if (e.kind === 'luminance') {
      const c = Math.max(-1, Math.min(1, e.contrast)), slope = c >= 0 ? 128 / (128 - 127 * c) : (128 + 127 * c) / 128, off = 128 - 128 * slope + (255 * Math.max(-1, Math.min(1, e.brightness)) * (1 + slope)) / 2;
      const map = Uint8ClampedArray.from({ length: 256 }, (_, v) => Math.round(slope * v + off)); for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) d[i + j] = map[d[i + j]];
    } else if (e.kind === 'duotone') { const a = hex(e.shadow), b = hex(e.highlight); for (let i = 0; i < d.length; i += 4) { const t = luma(i) / 255; for (let j = 0; j < 3; j++) d[i + j] = Math.round(a[j] * (1 - t) + b[j] * t); d[i + 3] = Math.round((d[i + 3] * (a[3] * (1 - t) + b[3] * t)) / 255); } }
    else if (e.kind === 'colorChange') { const a = hex(e.from), b = hex(e.to), use = e.useAlpha !== false; for (let i = 0; i < d.length; i += 4) if (d[i] === a[0] && d[i + 1] === a[1] && d[i + 2] === a[2] && (!use || d[i + 3] === a[3])) { d[i] = b[0]; d[i + 1] = b[1]; d[i + 2] = b[2]; if (use) d[i + 3] = b[3]; } }
  }
  return d;
}
