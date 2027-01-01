// 글맵시의 윤곽. 글꼴에서 글자 모양을 꺼내 상자(가로세로 0~1)에 맞추고 고른 모양으로 휜다.
// 글을 늘어놓아 잉크가 닿는 상자를 0~1로 맞춘 뒤 윗선과 아랫선 사이로 옮긴다. 원 모양은 글자를 하나씩 돌려 놓는다.
// 선의 자리와 원의 크기 규칙은 정품이 만든 PDF에서 잰 값이다(docs/ENGINE-PATCHES.md 0039).

/** 앱에 보일 차례와 이름: [엔진 이름, 이름] */
export const SHAPES = [
  ['RECTANGLE', '네모'], ['PARALLELOGRAM', '오른쪽 기울기'], ['INVERTED_PARALLELOGRAM', '왼쪽 기울기'], ['ISOSCELES_TRAPEZOID', '위가 좁게'], ['INVERTED_ISOSCELES_TRAPEZOID', '아래가 좁게'],
  ['REDUCE_RIGHT', '오른쪽으로 작게'], ['REDUCE_LEFT', '왼쪽으로 작게'], ['INVERTED_UPWARD_CASCADE', '윗선 내려가기'], ['INVERTED_DOWNWARD_CASCADE', '윗선 올라가기'], ['UPWARD_CASCADE', '아랫선 올라가기'], ['DOWNWARD_CASCADE', '아랫선 내려가기'],
  ['CHEVRON', '위로 꺾기'], ['CHEVRON_DOWN', '아래로 꺾기'], ['HEXAGON', '육각형'], ['BOW_TIE', '나비넥타이'], ['TOP_RIBBON_RECTANGLE', '윗선 패기'], ['BOTTOM_RIBBON_RECTANGLE', '아랫선 패기'],
  ['WAVE1', '물결 1'], ['WAVE2', '물결 2'], ['WAVE3', '물결 3'], ['WAVE4', '물결 4'],
  ['INFLATE', '볼록하게'], ['INFLATE_TOP', '위로 볼록'], ['INFLATE_BOTTOM', '아래로 볼록'], ['DEFLATE', '오목하게'], ['DEFLATE_TOP', '윗선 오목'], ['DEFLATE_BOTTOM', '아랫선 오목'],
  ['INFLATE_RIGHT', '오른쪽 부풀리기'], ['INFLATE_LEFT', '왼쪽 부풀리기'], ['INFLATE_UP_CONVEX', '위로 모으기'], ['INFLATE_BOTTOM_CONVEX', '아래로 모으기'],
  ['LEFT_CYLINDER', '왼쪽으로 휜 기둥'], ['CYLINDER', '배부른 기둥'], ['RIGHT_CYLINDER', '오른쪽으로 휜 기둥'], ['LEFT_TILT_CYLINDER', '왼쪽 누운 띠'], ['RIGHT_TILT_CYLINDER', '오른쪽 누운 띠'], ['BOTTOM_WIDE_CYLINDER', '아래가 넓은 띠'], ['TOP_WIDE_CYLINDER', '위가 넓은 띠'],
  ['FINGERNAIL', '지붕'], ['INVERSED_FINGERNAIL', '그릇'], ['GINKO_LEAF1', '은행잎 1'], ['GINKO_LEAF2', '은행잎 2'],
  ['THIN_CURVE_UP1', '굽은 띠 1'], ['THIN_CURVE_UP2', '굽은 띠 2'], ['THIN_CURVE_DOWN1', '굽은 띠 3'], ['THIN_CURVE_DOWN2', '굽은 띠 4'], ['CURVE_DOWN', '굽어 내려가기'],
  ['CIRCLE', '공'], ['ARCH_UP', '위로 두른 활'], ['ARCH_DOWN', '아래로 두른 활'], ['SINGLE_LINE_CIRCLE1', '원 1'], ['SINGLE_LINE_CIRCLE2', '원 2'], ['DOUBLE_LINE_CIRCLE', '원 위아래'], ['TRIPLE_LINE_CIRCLE1', '원과 가운데 1'], ['TRIPLE_LINE_CIRCLE2', '원과 가운데 2'],
];

// ---------- 윗선·아랫선 ----------
// 높이를 백분율로 적은 점들. 점이 아홉이면 왼쪽부터 1/8마다, 다섯이면 1/4마다다. c: 부드럽게 잇는다. tx·bx: 점의 가로 자리(없으면 고르게).
const flip = (s) => ({ ...s, t: s.t.toReversed(), b: s.b.toReversed(), tx: s.tx && s.tx.map((v) => 100 - v).reverse(), bx: s.bx && s.bx.map((v) => 100 - v).reverse() });
const turn = (s) => ({ ...s, t: s.b.map((v) => 100 - v), b: s.t.map((v) => 100 - v), tx: s.bx, bx: s.tx });
const F0 = [0, 0], F1 = [100, 100];
const L = {
  RECTANGLE: { t: F0, b: F1 },
  PARALLELOGRAM: { t: F0, b: F1, tx: [30, 100], bx: [0, 70] },
  ISOSCELES_TRAPEZOID: { t: F0, b: F1, tx: [30, 70] },
  REDUCE_RIGHT: { t: [0, 34], b: [100, 66] },
  INVERTED_UPWARD_CASCADE: { t: [0, 70.7], b: F1 },
  CHEVRON: { t: [24.8, 0, 24.8], b: [100, 75.2, 100] },
  HEXAGON: { t: [24.8, 0, 24.8], b: [75.2, 100, 75.2] },
  BOW_TIE: { t: [0, 38.3, 0], b: [100, 61.7, 100] },
  TOP_RIBBON_RECTANGLE: { t: [0, 38.3, 0], b: F1 },
  WAVE1: { c: 1, t: [25, 37, 43.8, 37, 25, 13, 6.2, 13, 25], b: [75, 87, 93.8, 87, 75, 63, 56.2, 63, 75] },
  WAVE3: { c: 1, t: [0, 2.5, 12.5, 22.5, 25, 22.5, 12.5, 2.5, 0], b: [75, 77.5, 87.5, 97.5, 100, 97.5, 87.5, 77.5, 75] },
  INFLATE: { c: 1, t: [20, 16.2, 9.8, 3, 0, 3, 9.8, 16.2, 20], b: [80, 83.8, 90.2, 97, 100, 97, 90.2, 83.8, 80] },
  INFLATE_TOP: { c: 1, t: [27.3, 22, 13.8, 4.8, 0, 4.8, 13.8, 22, 27.3], b: F1 },
  DEFLATE: { c: 1, t: [0, 9.8, 19.4, 27.4, 30.6, 27.4, 19.4, 9.8, 0], b: [100, 90.2, 80.6, 72.6, 69.4, 72.6, 80.6, 90.2, 100] },
  DEFLATE_TOP: { c: 1, t: [0, 17, 34, 49, 58, 49, 34, 17, 0], b: F1 },
  INFLATE_RIGHT: { t: [35, 32.4, 29.7, 27.1, 23.9, 18, 12, 6, 0], b: [65, 67.6, 70.3, 72.9, 76.1, 82, 88, 94, 100] },
  INFLATE_UP_CONVEX: { c: 1, tx: [33.6, 43.9, 54.2, 64.5, 74.8], t: [14.8, 4.7, 0, 4.6, 14.8], b: [100, 88.5, 83.6, 88.4, 99] },
  LEFT_TILT_CYLINDER: { c: 1, tx: [0, 10, 20, 30, 39.8, 49.8, 59.7, 69.6, 79.5], t: [41.8, 31, 20, 10, 3, 3, 10.2, 19, 28.4], bx: [25, 34.4, 43.8, 53.2, 62.6, 72, 81.3, 90.7, 100], b: [100, 89.5, 79.1, 70, 62.6, 62.8, 70, 79, 88.3] },
  BOTTOM_WIDE_CYLINDER: { c: 1, tx: [18.8, 34.3, 49.7, 65.2, 80.7], t: [0, 10.8, 17.2, 11.8, 0], b: [81.5, 93.1, 100, 93.7, 81.5] },
  THIN_CURVE_UP1: { c: 1, t: [40.4, 34.4, 39.7, 46.8, 45.3, 36.3, 25.1, 12.9, 0], b: [100, 84.3, 76.6, 76.2, 70, 59, 44.7, 29, 13] },
  FINGERNAIL: { c: 1, tx: [11.8, 21.4, 31, 40.6, 50, 59.6, 69.2, 78.8, 88.4], t: [36.4, 25, 14, 6, 0, 6, 13.7, 24.7, 36], b: [100, 87.5, 76, 68, 64.6, 68, 76.1, 87.7, 100] },
  GINKO_LEAF1: { c: 1, tx: [0, 21.7, 43.4, 65.2, 87], t: [.8, .4, 4.1, 14.5, 30.5], bx: [42.5, 56.8, 71.2, 85.6, 100], b: [100, 86.7, 75, 66.7, 65.4] },
  CURVE_DOWN: { c: 1, t: [0, 18, 28.1, 38, 44.3, 44, 39.2, 30, 17.6], b: [100, 98, 94.4, 88, 79.2, 70, 59.1, 47, 33.5] },
};
Object.assign(L, {
  INVERTED_PARALLELOGRAM: { t: F0, b: F1, tx: [0, 70], bx: [30, 100] }, INVERTED_ISOSCELES_TRAPEZOID: turn(L.ISOSCELES_TRAPEZOID), REDUCE_LEFT: flip(L.REDUCE_RIGHT), INVERTED_DOWNWARD_CASCADE: flip(L.INVERTED_UPWARD_CASCADE),
  UPWARD_CASCADE: { t: F0, b: [100, 29.3] }, DOWNWARD_CASCADE: { t: F0, b: [29.3, 100] }, CHEVRON_DOWN: turn(L.CHEVRON), BOTTOM_RIBBON_RECTANGLE: turn(L.TOP_RIBBON_RECTANGLE),
  WAVE2: flip(L.WAVE1), WAVE4: turn(L.WAVE3), INFLATE_BOTTOM: turn(L.INFLATE_TOP), DEFLATE_BOTTOM: turn(L.DEFLATE_TOP), INFLATE_LEFT: flip(L.INFLATE_RIGHT), INFLATE_BOTTOM_CONVEX: turn(L.INFLATE_UP_CONVEX),
  RIGHT_TILT_CYLINDER: flip(L.LEFT_TILT_CYLINDER), TOP_WIDE_CYLINDER: turn(L.BOTTOM_WIDE_CYLINDER), THIN_CURVE_DOWN1: flip(L.THIN_CURVE_UP2 = turn(L.THIN_CURVE_UP1)), THIN_CURVE_DOWN2: flip(L.THIN_CURVE_UP1), INVERSED_FINGERNAIL: turn(L.FINGERNAIL), GINKO_LEAF2: flip(L.GINKO_LEAF1),
});

function along(v, u, smooth) {
  const n = v.length - 1, x = Math.min(Math.max(u, 0), 1) * n, i = Math.min(Math.floor(x), n - 1), f = x - i, a = v[i], b = v[i + 1];
  if (!smooth || n < 2) return a + (b - a) * f;
  const p = i ? v[i - 1] : 2 * a - b, q = i + 2 <= n ? v[i + 2] : 2 * b - a;
  return a + f * (b - p + f * (2 * p - 5 * a + 4 * b - q + f * (3 * (a - b) + q - p))) / 2;
}
// 휜 기둥의 옆선: 가운데(0)에서 끝(1)까지 들어간 정도
const SIDE = [0, 0.003, 0.012, 0.04, 0.087, 0.17, 0.28, 0.43, 0.6, 0.79, 1];
/** 0~1 상자 안의 자리를 고른 모양의 자리로 */
export function bend(shape, u, v) {
  const near = Math.abs(2 * v - 1), side = along(SIDE, near, true);
  if (shape === 'LEFT_CYLINDER') return [u * (0.833 - 0.03 * side) + 0.197 * side, v];
  if (shape === 'RIGHT_CYLINDER') return [1 - (1 - u) * (0.833 - 0.03 * side) - 0.197 * side, v];
  if (shape === 'CYLINDER') return [0.5 + (u - 0.5) * (1 - 0.394 * side), v];
  if (shape === 'CIRCLE') { const x = (u - 0.5) * 0.71; return [0.5 + (u - 0.5) * Math.sqrt(1 - near * near / 2), 0.5 + (2 * v - 1) * Math.sqrt(0.25 - x * x)]; } // 위아래 끝은 원의 호이고, 가운데로 갈수록 옆으로 퍼진다
  const s = L[shape] || L.RECTANGLE, tx = s.tx ? along(s.tx, u, s.c) / 100 : u, bx = s.bx ? along(s.bx, u, s.c) / 100 : u, t = along(s.t, u, s.c && s.t.length > 2) / 100, b = along(s.b, u, s.c && s.b.length > 2) / 100;
  const lean = shape === 'FINGERNAIL' ? 1 - (1 - v) ** 2 : shape === 'INVERSED_FINGERNAIL' ? v * v : shape === 'GINKO_LEAF1' || shape === 'GINKO_LEAF2' ? v + 0.18 * v * (1 - v) : v; // 옆선이 굽은 모양
  return [tx + (bx - tx) * lean, t + (b - t) * v];
}

// ---------- 글자 늘어놓기 ----------
const EM = 1.3; // 줄 간격 100%의 높이(글자 크기의 배)
function glyphOf(fonts, ch) {
  const font = Array.isArray(fonts) ? fonts.find((f) => f.hasGlyphForCodePoint(ch.codePointAt(0))) || fonts[0] : fonts, r = font.layout(ch), u = 1 / font.unitsPerEm, cmds = []; let x = 0;
  r.glyphs.forEach((g, i) => { const p = r.positions[i]; for (const c of g.path.commands) cmds.push({ c: c.command, a: c.args.map((n, k) => (k % 2 ? -(n + p.yOffset) * u : (n + x + p.xOffset) * u)) }); x += p.xAdvance; });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { a } of cmds) for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]); }
  return { cmds, w: x * u, box: cmds.length ? [x0, y0, x1, y1] : null };
}
const linesOf = (text) => text.replace(/\r\n?/g, '\r').replace(/\n/g, ' ').split('\r'); // 줄을 바꾸는 글자는 CR이다
const num = (v) => String(Math.round(v * 1e5) / 1e5);

/** 글자 길 하나를 옮겨 적는다. map: (x, y) → [x, y]. step이 있으면 그 길이마다 잘라 곧은 줄로 적는다(휘는 모양) */
function draw(out, cmds, map, step) {
  let p = [0, 0], start = p;
  const put = (k, ...q) => out.push(k, ...q.flat().map(num));
  const cut = (at, len) => { const n = Math.min(64, Math.max(1, Math.ceil(len / step))); for (let i = 1; i <= n; i++) put('L', map(...at(i / n))); };
  for (const { c, a } of cmds) {
    if (c === 'moveTo') { p = start = [a[0], a[1]]; put('M', map(...p)); continue; }
    if (c === 'closePath') { if (step && (p[0] !== start[0] || p[1] !== start[1])) { const f = p, t = start; cut((s) => [f[0] + (t[0] - f[0]) * s, f[1] + (t[1] - f[1]) * s], Math.hypot(t[0] - f[0], t[1] - f[1])); } out.push('Z'); p = start; continue; }
    const f = p, e = [a[a.length - 2], a[a.length - 1]];
    let k1, k2;
    if (c === 'quadraticCurveTo') { k1 = [f[0] + (a[0] - f[0]) * 2 / 3, f[1] + (a[1] - f[1]) * 2 / 3]; k2 = [e[0] + (a[0] - e[0]) * 2 / 3, e[1] + (a[1] - e[1]) * 2 / 3]; } else if (c === 'bezierCurveTo') { k1 = [a[0], a[1]]; k2 = [a[2], a[3]]; }
    if (!step) { if (k1) put('C', map(...k1), map(...k2), map(...e)); else put('L', map(...e)); } else if (k1) cut((s) => { const r = 1 - s, w = [r * r * r, 3 * r * r * s, 3 * r * s * s, s * s * s]; return [0, 1].map((i) => w[0] * f[i] + w[1] * k1[i] + w[2] * k2[i] + w[3] * e[i]); }, Math.hypot(k1[0] - f[0], k1[1] - f[1]) + Math.hypot(k2[0] - k1[0], k2[1] - k1[1]) + Math.hypot(e[0] - k2[0], e[1] - k2[1]));
    else cut((s) => [f[0] + (e[0] - f[0]) * s, f[1] + (e[1] - f[1]) * s], Math.hypot(e[0] - f[0], e[1] - f[1]));
    p = e;
  }
}

function flat(font, art) {
  const gap = art.charSpacing / 100, rows = linesOf(art.text).map((t) => { const g = [...t].map((c) => glyphOf(font, c)); let x = 0; const at = g.map((o) => { const v = x; x += o.w * gap; return v; }); return { g, at, w: x }; });
  const wide = Math.max(...rows.map((r) => r.w)), lead = EM * art.lineSpacing / 100, all = [];
  rows.forEach((r, i) => { const off = art.align === 'RIGHT' ? wide - r.w : art.align === 'CENTER' ? (wide - r.w) / 2 : 0; r.g.forEach((o, k) => { if (o.box) all.push({ o, x: off + r.at[k], y: i * lead }); }); });
  if (!all.length) return '';
  const x0 = Math.min(...all.map((q) => q.x + q.o.box[0])), x1 = Math.max(...all.map((q) => q.x + q.o.box[2])), y0 = Math.min(...all.map((q) => q.y + q.o.box[1])), y1 = Math.max(...all.map((q) => q.y + q.o.box[3]));
  const w = x1 - x0 || 1, h = y1 - y0 || 1, plain = art.shape === 'RECTANGLE', out = [];
  for (const q of all) draw(out, q.o.cmds, (x, y) => bend(art.shape, (q.x + x - x0) / w, (q.y + y - y0) / h), plain ? 0 : 0.02 * Math.min(w, h * 2));
  return out.join(' ');
}

// ---------- 원 ----------
const PITCH = 1.45, LOW = 0.23, OUT = 0.1435, TALL = 0.7547;
function ring(font, art) {
  const rows = linesOf(art.text).map((t) => [...t].map((c) => glyphOf(font, c))).filter((r) => r.length), out = [], half = art.shape.startsWith('ARCH');
  if (!rows.length) return '';
  const wide = (r) => r.reduce((v, o) => v + o.w, 0) || 1, n = rows.length, ls = 1 + 0.00524 * (art.lineSpacing - 120), cs = art.charSpacing / 100;
  const single = art.shape.startsWith('SINGLE'), arch = half || (!single && n === 1), k = arch && !half ? 'ARCH_UP' : art.shape, most = Math.max(...rows.map(wide));
  /** 가운데(cx, cy)에서 r 떨어진 밑줄에 놓고 돌린다. squash: 세로를 두 배로 늘인 활 */
  const set = (o, sx, sy, r, deg, down, cy, tall) => {
    if (!o.box) return;
    const a = deg * Math.PI / 180, mid = (o.box[0] + o.box[2]) / 2, rot = a + (down ? -Math.PI / 2 : Math.PI / 2), c = Math.cos(rot), s = Math.sin(rot), bx = 0.5 + r * Math.cos(a), by = cy + r * Math.sin(a);
    draw(out, o.cmds, (x, y) => { const px = (x - mid) * sx, py = y * sy; return [bx + px * c - py * s, (by + px * s + py * c) * tall]; }, 0);
  };
  /** 글자 크기: span(도)에 폭 w가 들어가게. q: 글자의 세로/가로, d: 글자 띠의 두께(글자 크기의 배) */
  const fit = (span, w, q, d, bend) => { const rho = span * Math.PI / 180 / (w * cs), sx = 0.5 * rho / (1 + rho * bend * q * d); return [sx, q * sx]; };
  /** 줄 하나를 span(도)에 폭 w의 비율로 늘어놓는다 */
  const lay = (row, span, w, each) => { let x = 0; for (const o of row) { each(o, span * (x + o.w / 2) / w); x += o.w; } };
  if (arch || single) {
    const span = arch ? 180 : 360, thick = EM + PITCH * (n - 1), q = n === 1 ? TALL : (0.93 + 0.05 * Math.min(n - 2, 1.4)) / n * ls, [sx, sy] = fit(span, most, q, thick, n === 1 ? 0.932 : 0.97), down = k === 'ARCH_DOWN' || k === 'SINGLE_LINE_CIRCLE2';
    rows.forEach((row, i) => lay(row, span, most, (o, t) => set(o, sx, sy, down ? 0.5 - OUT * sy - PITCH * sy * i : 0.5 - thick * sy + LOW * sy + PITCH * sy * (n - 1 - i), down ? 180 - t : 180 + t, down, k === 'ARCH_DOWN' ? 0 : 0.5, arch ? 2 : 1)));
    return out.join(' ');
  }
  // 위와 아래에 따로 두르고, 세 줄 모양은 가운데 줄을 곧게 놓는다
  const triple = k !== 'DOUBLE_LINE_CIRCLE' && n > 2, mid = triple ? n - 2 : -1, low = k === 'DOUBLE_LINE_CIRCLE' ? Math.ceil(n / 2) : n - 1, up = rows.slice(0, triple ? mid : low), under = rows.slice(low);
  const [sx, s1] = fit(180, Math.max(...[...up, ...under].map(wide)), (n === 2 ? 1.045 : triple && n > 3 ? 1.41 : 1.137) * ls, EM, triple ? 1.14 : 0.96), deep = EM * s1;
  const side = (list, down, back) => { const sy = deep / (EM + PITCH * (list.length - 1)), w = Math.max(...list.map(wide)); list.forEach((row, i) => lay(row, 180, w, (o, t) => set(o, sx, sy, down && !back ? 0.5 - OUT * sy - PITCH * sy * i : 0.5 - deep + LOW * sy + PITCH * sy * (list.length - 1 - i), down ? (back ? t : 180 - t) : 180 + t, down && !back, 0.5, 1))); };
  side(up, false); side(under, true, k === 'TRIPLE_LINE_CIRCLE2');
  if (triple) { const row = rows[mid], all = wide(row) * cs, mx = Math.min(1.95 * (0.5 - deep) / all, s1 * 1.6), my = 0.757 * s1; let x = 0.5 - all * mx / 2; for (const o of row) { const at = x; draw(out, o.cmds, (a, b) => [at + a * mx, 0.5 + 0.12 * my + b * my], 0); x += o.w * cs * mx; } }
  return out.join(' ');
}

/** 창에 보일 미리 보기 그림 */
export const artPicture = (path, more = '') => `<svg viewBox="-0.04 -0.04 1.08 1.08" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" ${more}/></svg>`;
/** 글맵시의 윤곽(`M x y L x y C … Z`, 상자를 1로 본 자리) */
export function outlineOf(font, art) { return /^ARCH|CIRCLE[12]?$/.test(art.shape) && art.shape !== 'CIRCLE' ? ring(font, art) : flat(font, art); }
