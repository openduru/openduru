// PDF에 얹는 표시(형광펜·밑줄·메모·손글씨·글·체크·그림)의 꼴과 셈. 화면 없이도 돈다.
// 자리는 모두 PDF 쪽의 원래 좌표(pt, 왼쪽 아래가 0)다. 쪽을 돌려도 값은 그대로다.
//   hl·ul·st { quads: [[왼위 x,y, 오른위, 왼아래, 오른아래]…], color, text }
//   rd       { quads, color, text }                가릴 곳. '가리고 저장'이 파일에서 없앤다(redact.js). 이 표시를 둔 채로는 저장하지 않는다
//   note     { x, y, color, text }                x,y는 그림의 왼쪽 위
//   ink      { paths: [[x,y,x,y…]…], color, w, op }
//   text     { x, y, rot, size, color, text, op, angle }   x,y는 보이는 쪽에서 글의 왼쪽 위(angle이 있으면 글의 가운데)
//   shape    { shape: 'check'|'cross'|'circle', x, y, rot, size, color }  x,y는 가운데
//   img      { x, y, w, h, rot, img, op, angle }  img는 그림 이름(그림은 따로 든다)
// bake: true면 주석이 아니라 쪽의 내용으로 새긴다(쪽 번호·워터마크).
export const NOTE = 18, LINE = 1.35, ASC = 1.03; // 메모 그림 크기, 글 줄 높이(글자 크기의 배수), 첫 줄 기준선
export const TYPES = ['hl', 'ul', 'st', 'note', 'ink', 'text', 'shape', 'img'];
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const XY = (v) => num(v, -20000, 20000);

/** 파일에서 읽은 표시를 믿고 쓰기 전에 꼴을 확인한다. 이상하면 null */
export function checkMark(m) {
  if (!m || typeof m !== 'object' || !TYPES.includes(m.type) || !/^#[0-9a-f]{6}$/i.test(m.color ?? '#000000')) return null;
  const out = { type: m.type, color: m.color ?? '#000000' };
  const list = (a, n) => Array.isArray(a) && a.length > 0 && a.length <= n;
  if (m.type === 'hl' || m.type === 'ul' || m.type === 'st') { if (!list(m.quads, 2000) || !m.quads.every((q) => Array.isArray(q) && q.length === 8 && q.every(XY))) return null; out.quads = m.quads; }
  else if (m.type === 'ink') { if (!list(m.paths, 2000) || !m.paths.every((p) => list(p, 40000) && p.length % 2 === 0 && p.every(XY)) || !num(m.w, 0.1, 100)) return null; out.paths = m.paths; out.w = m.w; }
  else { if (!XY(m.x) || !XY(m.y)) return null; out.x = m.x; out.y = m.y; }
  if (['text', 'shape', 'img'].includes(m.type)) { if (![0, 90, 180, 270].includes(m.rot ?? 0)) return null; out.rot = m.rot ?? 0; if (num(m.angle, -360, 360)) out.angle = m.angle; }
  if (m.type === 'text' || m.type === 'shape') { if (!num(m.size, 1, 2000)) return null; out.size = m.size; }
  if (m.type === 'shape') { if (!['check', 'cross', 'circle'].includes(m.shape)) return null; out.shape = m.shape; }
  if (m.type === 'img') { if (!num(m.w, 0.5, 20000) || !num(m.h, 0.5, 20000)) return null; out.w = m.w; out.h = m.h; }
  if (m.text != null) { if (typeof m.text !== 'string' || m.text.length > 20000) return null; out.text = m.text; }
  if (m.type === 'text' && !out.text) return null;
  if (num(m.op, 0, 1)) out.op = m.op;
  return out;
}

const RAD = Math.PI / 180;
/** 표시의 제 좌표(오른쪽 u, 위쪽 v) → 쪽 좌표로 가는 변환 [a b c d e f]. rot은 쪽이 보이는 방향(시계 방향) */
export function frame(m) {
  const t = ((m.rot || 0) + (m.angle || 0)) * RAD, c = Math.round(Math.cos(t) * 1e9) / 1e9, s = Math.round(Math.sin(t) * 1e9) / 1e9;
  return [c, s, -s, c, m.x, m.y];
}
export const apply = (t, x, y) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];
export const lines = (m) => String(m.text).split('\n');
/** 제 좌표에서 차지하는 자리 [왼, 아래, 오른, 위]. width(글, 크기) → 글의 폭 */
export function localBox(m, width = () => 0) {
  if (m.type === 'text') { const ls = lines(m), w = Math.max(...ls.map((l) => width(l, m.size)), m.size / 2), h = ls.length * LINE * m.size; return m.angle != null ? [-w / 2, -h / 2, w / 2, h / 2] : [0, -h, w, 0]; }
  if (m.type === 'shape') return [-m.size / 2, -m.size / 2, m.size / 2, m.size / 2];
  if (m.type === 'img') return m.angle != null ? [-m.w / 2, -m.h / 2, m.w / 2, m.h / 2] : [0, -m.h, m.w, 0];
  return null;
}
/** 쪽 좌표에서 차지하는 네모 [왼, 아래, 오른, 위] */
export function pageBox(m, width) {
  const box = localBox(m, width); let pts;
  if (box) { const t = frame(m); pts = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => apply(t, x, y)); }
  else if (m.type === 'note') pts = [[m.x, m.y], [m.x + NOTE, m.y - NOTE]];
  else { const flat = m.quads || m.paths, pad = m.w ? m.w / 2 : 0; let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of flat) for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a - pad, b - pad, c + pad, d + pad]; }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
/** (dx, dy)만큼 옮긴 새 표시 */
export function shift(m, dx, dy) {
  const mv = (list) => list.map((p) => p.map((v, i) => v + (i % 2 ? dy : dx)));
  return m.paths ? { ...m, paths: mv(m.paths) } : m.quads ? { ...m, quads: mv(m.quads) } : { ...m, x: m.x + dx, y: m.y + dy };
}
/** 점에서 표시까지 닿는가(지우개·고르기). slack: 여유(pt) */
export function touches(m, x, y, width, slack = 3) {
  const b = pageBox(m, width);
  if (x < b[0] - slack || x > b[2] + slack || y < b[1] - slack || y > b[3] + slack) return false;
  if (m.quads) return m.quads.some((q) => { const c = pageBox({ quads: [q] }); return x >= c[0] - slack && x <= c[2] + slack && y >= c[1] - slack && y <= c[3] + slack; });
  if (!m.paths) return true;
  const r = m.w / 2 + slack;
  return m.paths.some((p) => { for (let i = 0; i < p.length; i += 2) { const x1 = p[i], y1 = p[i + 1], x2 = p[i + 2] ?? x1, y2 = p[i + 3] ?? y1, l = (x2 - x1) ** 2 + (y2 - y1) ** 2, t = l ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / l)) : 0; if (Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1)) <= r) return true; } return false; });
}
/** 손으로 그은 줄에서 군더더기 점을 던다(더글러스-포이커) */
export function thin(p, tol = 0.35) {
  const n = p.length / 2; if (n < 3) return p;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const todo = [[0, n - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1], l = Math.hypot(dx, dy); let far = tol, at = -1;
    for (let i = a + 1; i < b; i++) { const ex = p[2 * i] - p[2 * a], ey = p[2 * i + 1] - p[2 * a + 1], d = l ? Math.abs(ex * dy - ey * dx) / l : Math.hypot(ex, ey); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i >> 1]);
}
/** 줄 하나 → 부드러운 곡선 조각. { move:[x,y], curves:[[x1,y1,x2,y2,x,y]…] } */
export function smooth(p) {
  const n = p.length / 2, at = (i) => { const k = Math.max(0, Math.min(n - 1, i)); return [p[2 * k], p[2 * k + 1]]; }, curves = [];
  for (let i = 0; i < n - 1; i++) { const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; curves.push([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]]); }
  if (!curves.length) curves.push([...at(0), ...at(0), p[0] + 0.01, p[1]]);
  return { move: at(0), curves };
}
/** 체크·가위·동그라미의 선(가운데가 0, 크기 1). 'm' 'l' 'c' */
const K = 0.2761;
export const SHAPES = {
  check: [['m', -0.4, 0.02], ['l', -0.12, -0.3], ['l', 0.42, 0.36]],
  cross: [['m', -0.35, -0.35], ['l', 0.35, 0.35], ['m', -0.35, 0.35], ['l', 0.35, -0.35]],
  circle: [['m', 0.45, 0], ['c', 0.45, K * 0.9, K * 0.9, 0.45, 0, 0.45], ['c', -K * 0.9, 0.45, -0.45, K * 0.9, -0.45, 0], ['c', -0.45, -K * 0.9, -K * 0.9, -0.45, 0, -0.45], ['c', K * 0.9, -0.45, 0.45, -K * 0.9, 0.45, 0]],
};
export const SHAPE_W = 0.11;
/** 글 아래·가운데 줄 [x1,y1,x2,y2]과 굵기 */
export function textLine(type, q) {
  const h = Math.hypot(q[4] - q[0], q[5] - q[1]), f = type === 'ul' ? 0.95 : 0.55, mid = (i, j) => q[i] + (q[j] - q[i]) * f;
  return { line: [mid(0, 4), mid(1, 5), mid(2, 6), mid(3, 7)], w: Math.max(0.6, h * 0.06) };
}

/**
 * 캔버스에 그린다. t: 쪽 좌표 → 캔버스 px 변환(pdf.js viewport.transform), images: Map(이름 → ImageBitmap 등), font: css 글꼴 이름
 * only: 'hl'이면 형광펜만, 'rest'면 형광펜 말고
 */
export function drawMarks(g, marks, t, { images = new Map(), font = 'Pretendard Variable', only = null } = {}) {
  for (const m of marks) {
    if (only && (only === 'hl') !== (m.type === 'hl')) continue;
    g.save(); g.transform(...t);
    g.fillStyle = g.strokeStyle = m.color; g.lineCap = g.lineJoin = 'round'; g.globalAlpha = m.op ?? 1;
    if (m.type === 'hl') { if (!only) g.globalCompositeOperation = 'multiply'; for (const q of m.quads) { g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(q[2], q[3]); g.lineTo(q[6], q[7]); g.lineTo(q[4], q[5]); g.closePath(); g.fill(); } }
    else if (m.type === 'rd') { g.lineWidth = 1; for (const q of m.quads) { g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(q[2], q[3]); g.lineTo(q[6], q[7]); g.lineTo(q[4], q[5]); g.closePath(); g.globalAlpha = 0.45; g.fillStyle = '#000000'; g.fill(); g.globalAlpha = 1; g.strokeStyle = '#dc2626'; g.stroke(); } }
    else if (m.type === 'ul' || m.type === 'st') for (const q of m.quads) { const l = textLine(m.type, q); g.lineWidth = l.w; g.lineCap = 'butt'; g.beginPath(); g.moveTo(l.line[0], l.line[1]); g.lineTo(l.line[2], l.line[3]); g.stroke(); }
    else if (m.type === 'ink') { g.lineWidth = m.w; for (const p of m.paths) { const s = smooth(p); g.beginPath(); g.moveTo(...s.move); for (const c of s.curves) g.bezierCurveTo(...c); g.stroke(); } }
    else if (m.type === 'note') { g.translate(m.x, m.y - NOTE); g.scale(NOTE / 18, NOTE / 18); g.beginPath(); g.rect(1, 4, 16, 13); g.moveTo(5, 4); g.lineTo(5, 0.5); g.lineTo(9, 4); g.fill(); g.lineWidth = 1; g.strokeStyle = '#334155'; g.strokeRect(1, 4, 16, 13); g.beginPath(); for (const y of [13, 10.5, 8]) { g.moveTo(4, y); g.lineTo(14, y); } g.stroke(); }
    else {
      g.transform(...frame(m));
      if (m.type === 'shape') { g.scale(m.size, m.size); g.lineWidth = SHAPE_W; g.beginPath(); for (const [k, ...a] of SHAPES[m.shape]) if (k === 'm') g.moveTo(...a); else if (k === 'l') g.lineTo(...a); else g.bezierCurveTo(...a); g.stroke(); }
      if (m.type === 'img') { const im = images.get(m.img), b = localBox(m); if (im) { g.scale(1, -1); g.drawImage(im.view || im, b[0], -b[3], m.w, m.h); } }
      if (m.type === 'text') { const ls = lines(m); g.scale(1, -1); g.font = `${m.size}px "${font}"`; g.textBaseline = 'alphabetic'; const h = ls.length * LINE * m.size; ls.forEach((l, i) => { const x = m.angle != null ? -g.measureText(l).width / 2 : 0; g.fillText(l, x, (m.angle != null ? -h / 2 : 0) + (ASC + i * LINE) * m.size); }); }
    }
    g.restore();
  }
}
