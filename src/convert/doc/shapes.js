// 선·도형. 워드의 도형(DrawingML·VML)과 한글의 도형을 가운데 자료로 바꾸고 다시 쓴다.
//
// 도형  { kind: 'line'|'rect'|'ellipse'|'poly', w, h, points: [[x, y]…](line·poly. 왼쪽 위에서의 자리), closed, round(0~50, 모서리가 둥근 정도 %), line: { w, color, dash, head, tail }|null, fill, float }
//       돌리거나 뒤집은 것은 점의 자리에 이미 셈해 둔다. head·tail은 'arrow'|'spear'|'concave'|'diamond'|'circle'
import { esc } from './xml.js';

const EMU = 1 / 12700, TAU = Math.PI * 2, hex6 = (c) => (/^#?[\da-f]{6}$/i.test(c || '') ? `#${c.replace('#', '').toUpperCase()}` : null);
const UNIT = {
  triangle: [[.5, 0], [1, 1], [0, 1]], rtTriangle: [[0, 0], [1, 1], [0, 1]], diamond: [[.5, 0], [1, .5], [.5, 1], [0, .5]], parallelogram: [[.25, 0], [1, 0], [.75, 1], [0, 1]], trapezoid: [[.25, 0], [.75, 0], [1, 1], [0, 1]],
  hexagon: [[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]], octagon: [[.29, 0], [.71, 0], [1, .29], [1, .71], [.71, 1], [.29, 1], [0, .71], [0, .29]], pentagon: [[.5, 0], [1, .38], [.81, 1], [.19, 1], [0, .38]],
  rightArrow: [[0, .25], [.5, .25], [.5, 0], [1, .5], [.5, 1], [.5, .75], [0, .75]], leftArrow: [[1, .25], [.5, .25], [.5, 0], [0, .5], [.5, 1], [.5, .75], [1, .75]], downArrow: [[.25, 0], [.25, .5], [0, .5], [.5, 1], [1, .5], [.75, .5], [.75, 0]], upArrow: [[.25, 1], [.25, .5], [0, .5], [.5, 0], [1, .5], [.75, .5], [.75, 1]],
  homePlate: [[0, 0], [.75, 0], [1, .5], [.75, 1], [0, 1]], chevron: [[0, 0], [.75, 0], [1, .5], [.75, 1], [0, 1], [.25, .5]], mathPlus: [[.35, 0], [.65, 0], [.65, .35], [1, .35], [1, .65], [.65, .65], [.65, 1], [.35, 1], [.35, .65], [0, .65], [0, .35], [.35, .35]],
  star5: Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? .19 : .5, a = i * Math.PI / 5; return [.5 + r * Math.sin(a), .5 - r * Math.cos(a)]; }), star4: Array.from({ length: 8 }, (_, i) => { const r = i % 2 ? .19 : .5, a = i * Math.PI / 4; return [.5 + r * Math.sin(a), .5 - r * Math.cos(a)]; }),
};
const SAME = { flowChartDecision: 'diamond', flowChartInputOutput: 'parallelogram', flowChartPreparation: 'hexagon', flowChartMerge: 'triangle', plus: 'mathPlus', flowChartExtract: 'triangle' };
export const isRound = (n) => ROUND.test(n), isOval = (n) => OVAL.test(n), vmlName = (s) => ({ 'v:roundrect': 'roundRect', 'v:oval': 'ellipse', 'v:rect': 'rect' }[s.n] || VML[parseInt((s.a.type || '').replace(/.*_t/, ''), 10) || parseInt(s.a['o:spt'], 10)] || 'textBox');
/** 글상자의 모서리: 둥근 네모나 타원이면 그 값 */
export const boxLook = (name) => (isOval(name) ? { oval: true } : isRound(name) ? { round: name === 'flowChartTerminator' ? 50 : 17 } : {});
const RECT = /^(rect|flowChartProcess|bevel|frame|foldedCorner|wedgeRectCallout|textBox|flowChartPredefinedProcess|flowChartInternalStorage)$/, ROUND = /^(roundRect|flowChartAlternateProcess|flowChartTerminator|wedgeRoundRectCallout)$/, OVAL = /^(ellipse|flowChartConnector|wedgeEllipseCallout|donut)$/;
const ARROW = { triangle: 'arrow', arrow: 'spear', open: 'spear', stealth: 'concave', classic: 'concave', block: 'arrow', diamond: 'diamond', oval: 'circle' };
// VML 도형 번호 → 이름
const VML = { 1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon', 11: 'plus', 12: 'star5', 13: 'rightArrow', 15: 'homePlate', 20: 'line', 32: 'line', 34: 'bentConnector3', 55: 'chevron', 56: 'pentagon', 61: 'wedgeRectCallout', 62: 'wedgeRoundRectCallout', 63: 'wedgeEllipseCallout', 65: 'foldedCorner', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow', 75: 'rect', 84: 'bevel', 109: 'flowChartProcess', 110: 'flowChartDecision', 111: 'flowChartInputOutput', 116: 'flowChartTerminator', 117: 'flowChartPreparation', 120: 'flowChartConnector', 176: 'flowChartAlternateProcess', 187: 'star4', 202: 'textBox' };

/** 미리 만든 모양의 이름 → 도형의 뼈대. 모르는 모양이면 null */
function preset(name, w, h, adj) {
  if (/^(line|straightConnector1)$/.test(name)) return { kind: 'line', points: [[0, 0], [w, h]] };
  if (name === 'bentConnector2') return { kind: 'poly', closed: false, points: [[0, 0], [w, 0], [w, h]] };
  if (name === 'bentConnector3') { const k = (adj ?? 50000) / 100000 * w; return { kind: 'poly', closed: false, points: [[0, 0], [k, 0], [k, h], [w, h]] }; }
  if (RECT.test(name)) return { kind: 'rect' }; if (ROUND.test(name)) return { kind: 'rect', round: name === 'flowChartTerminator' ? 50 : Math.max(0, Math.min(50, (/^wedge/.test(name) ? 16667 : adj ?? 16667) / 1000)) }; if (OVAL.test(name)) return { kind: 'ellipse' };
  const u = UNIT[SAME[name] || name]; return u ? { kind: 'poly', closed: true, points: u.map(([x, y]) => (name === 'flowChartMerge' ? [x * w, (1 - y) * h] : [x * w, y * h])) } : null;
}
const bezier = (a, b, c, d) => Array.from({ length: 10 }, (_, i) => { const t = (i + 1) / 10, s = 1 - t; return [0, 1].map((k) => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]); });
const ring = (w, h, a0 = 0, a1 = TAU, n = 36) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [w / 2 + w / 2 * Math.cos(a), h / 2 + h / 2 * Math.sin(a)]; });

/** 점으로 된 도형을 제 크기의 네모에 맞춘다. 밀린 만큼은 dx, dy */
function fit(s) { const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]), dx = Math.min(...xs), dy = Math.min(...ys); return { ...s, w: Math.max(...xs) - dx, h: Math.max(...ys) - dy, points: s.points.map(([x, y]) => [x - dx, y - dy]), dx: (s.dx || 0) + dx, dy: (s.dy || 0) + dy }; }
/** 뒤집고 돌린다(도) */
export function turn(s, deg = 0, flipH = false, flipV = false) {
  const { w, h } = s, d = ((deg % 360) + 360) % 360; let out = s;
  if (s.points && (flipH || flipV)) out = { ...s, points: s.points.map(([x, y]) => [flipH ? w - x : x, flipV ? h - y : y]) };
  if (d < 0.05 || d > 359.95 || (!s.points && Math.abs(d - 180) < 0.05)) return out.points ? fit(out) : out;
  if (!out.points) { if (Math.abs(d % 180 - 90) < 0.05) return { ...out, w: h, h: w, dx: (w - h) / 2, dy: (h - w) / 2 }; out = { ...out, kind: 'poly', closed: true, points: out.kind === 'ellipse' ? ring(w, h).slice(0, -1) : [[0, 0], [w, 0], [w, h], [0, h]] }; }
  const a = d * Math.PI / 180, c = Math.cos(a), n = Math.sin(a), cx = w / 2, cy = h / 2; return fit({ ...out, points: out.points.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * n, cy + (x - cx) * n + (y - cy) * c]) });
}
const placed = (s, f) => { const { dx = 0, dy = 0, ...o } = s; return { ...o, ...(f ? { float: { ...f, x: f.alignX ? f.x : (f.x || 0) + dx, y: f.alignY ? f.y : (f.y || 0) + dy } } : {}) }; };

// ── 워드에서 읽기 ──
/** DrawingML의 색. theme: { accent1: '4472C4' … } */
export function drawColor(e, theme = {}) {
  if (!e) return null; const k = e.els.find((x) => /^a:(srgbClr|schemeClr|prstClr|sysClr)$/.test(x.n)); if (!k) return null;
  const NAMES = { black: '000000', white: 'FFFFFF', red: 'FF0000', blue: '0000FF', green: '008000', yellow: 'FFFF00', gray: '808080', orange: 'FFA500' }, MAP = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2', phClr: 'accent1' };
  let c = k.n === 'a:srgbClr' ? k.a.val : k.n === 'a:sysClr' ? k.a.lastClr : k.n === 'a:prstClr' ? NAMES[k.a.val] : theme[MAP[k.a.val] || k.a.val]; if (!hex6(c)) return null;
  let v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)); const mod = (n) => (k.kid(n) ? k.kid(n).num('val') / 100000 : null), shade = mod('a:shade'), tint = mod('a:tint'), lm = mod('a:lumMod'), lo = mod('a:lumOff');
  if (shade !== null) v = v.map((x) => x * shade); if (tint !== null) v = v.map((x) => 255 - (255 - x) * tint);
  if (lm !== null) { const l = (Math.max(...v) + Math.min(...v)) / 510, to = Math.min(1, l * lm + (lo || 0)); v = to <= l ? v.map((x) => x * (l ? to / l : 0)) : v.map((x) => 255 - (255 - x) * ((1 - to) / Math.max(0.001, 1 - l))); }
  return `#${v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
/** 도형의 선과 바탕 */
export function drawPaint(e, theme) {
  const sp = e.kid('wps:spPr'), st = e.kid('wps:style'), ln = sp?.kid('a:ln'), lr = st?.kid('a:lnRef'), fr = st?.kid('a:fillRef'), none = ln?.kid('a:noFill'), idx = lr?.num('idx') || 0;
  const color = drawColor(ln?.kid('a:solidFill'), theme) || (idx ? drawColor(lr, theme) : null) || (ln && !lr ? '#000000' : null), end = (n) => ARROW[ln?.kid(n)?.a.type];
  const line = none || !color ? null : { w: Math.max(0.25, ln?.a.w ? ln.num('w') * EMU : [0.75, 0.5, 1, 1.5][idx] || 0.75), color, ...(/dash|dot/i.test(ln?.kid('a:prstDash')?.a.val || '') ? { dash: true } : {}), ...(end('a:headEnd') ? { head: end('a:headEnd') } : {}), ...(end('a:tailEnd') ? { tail: end('a:tailEnd') } : {}) };
  const g = sp?.kid('a:gradFill', 'a:gsLst', 'a:gs'), fill = sp?.kid('a:noFill') ? null : drawColor(sp?.kid('a:solidFill'), theme) || drawColor(g, theme) || (fr?.num('idx') && !sp?.kid('a:blipFill') ? drawColor(fr, theme) : null);
  return { line, fill };
}
/** 글이 없는 DrawingML 도형 → 도형들. 모르는 모양이면 null */
export function fromDrawing(e, size, f, theme) {
  const sp = e.kid('wps:spPr'), geo = sp?.kid('a:prstGeom'), own = sp?.kid('a:custGeom'), xf = sp?.kid('a:xfrm'), { w, h } = size, paint = drawPaint(e, theme); let list = [];
  if (geo) { const g = geo.kid('a:avLst', 'a:gd')?.a.fmla, s = preset(geo.a.prst, w, h, g ? parseFloat(g.replace('val ', '')) : undefined); if (!s) return null; list = [s]; } else if (own) {
    for (const p of own.kid('a:pathLst')?.kids('a:path') || []) {
      const kx = w / (p.num('w') || w / EMU), ky = h / (p.num('h') || h / EMU), at = (x) => [x.num('x', NaN) * kx, x.num('y', NaN) * ky]; let cur = null; const done = (closed) => { if (cur?.length > 1) list.push({ kind: cur.length === 2 ? 'line' : 'poly', closed, points: cur }); cur = null; };
      for (const x of p.els) { const pts = x.kids('a:pt').map(at); if (x.n === 'a:moveTo') { done(false); cur = pts; } else if (x.n === 'a:lnTo') cur?.push(...pts); else if (x.n === 'a:cubicBezTo' && cur) cur.push(...bezier(cur[cur.length - 1], ...pts)); else if (x.n === 'a:quadBezTo' && cur) cur.push(...bezier(cur[cur.length - 1], pts[0], pts[0], pts[1])); else if (x.n === 'a:close') { done(true); } else return null; }
      done(false);
    }
    if (!list.length || list.some((s) => s.points.flat().some((v) => !Number.isFinite(v)))) return null;
  } else return null;
  if (!paint.line && !paint.fill) return [];
  const yes = (v) => v === '1' || v === 'true', deg = (xf?.num('rot') || 0) / 60000;
  return list.map((s) => { const q = turn({ ...s, w, h, ...paint, fill: s.kind === 'line' || s.closed === false ? null : paint.fill }, deg, yes(xf?.a.flipH), yes(xf?.a.flipV)); return placed(q, f); });
}
/** VML 도형 → 도형들. path: `m0,0l10,10xe` */
export function fromVml(s, size, f, css, color, len) {
  let { w, h } = size, list = null; const type = parseInt((s.a.type || '').replace(/.*_t/, ''), 10) || parseInt(s.a['o:spt'], 10), adj = parseFloat(s.a.adj), end = (k) => ARROW[s.kid('v:stroke')?.a[k]];
  const paint = { line: s.a.stroked === 'f' || s.a.stroked === 'false' ? null : { w: len(s.a.strokeweight) || 0.75, color: color(s.a.strokecolor) || '#000000', ...(/dash|dot|^\d/i.test(s.kid('v:stroke')?.a.dashstyle || '') ? { dash: true } : {}), ...(end('startarrow') ? { head: end('startarrow') } : {}), ...(end('endarrow') ? { tail: end('endarrow') } : {}) }, fill: s.a.filled === 'f' || s.a.filled === 'false' ? null : color(s.a.fillcolor) || '#FFFFFF' };
  if (s.n === 'v:line') { const p = (k) => (s.a[k] || '0,0').split(',').map((v) => len(v)), a = p('from'), b = p('to'), x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]); w = Math.abs(a[0] - b[0]); h = Math.abs(a[1] - b[1]); list = [{ kind: 'line', points: [[a[0] - x, a[1] - y], [b[0] - x, b[1] - y]] }]; if (f && !css.width) f = { ...f, x: f.x + x, y: f.y + y }; if (!w && !h) return null; }
  else if (s.n === 'v:rect') list = [{ kind: 'rect' }]; else if (s.n === 'v:oval') list = [{ kind: 'ellipse' }]; else if (s.n === 'v:roundrect') list = [{ kind: 'rect', round: Math.min(50, (/f$/.test(s.a.arcsize || '') ? parseFloat(s.a.arcsize) / 65536 : parseFloat(s.a.arcsize || '.2')) * 100) }];
  else if (VML[type]) { const g = preset(VML[type], w, h, type === 2 && adj ? adj / 21600 * 100000 : type === 34 && adj ? adj / 21600 * 100000 : undefined); list = g && [g]; }
  else if (s.a.path) {
    const [cw, ch] = (s.a.coordsize || '1000,1000').split(',').map(Number), [ox, oy] = (s.a.coordorigin || '0,0').split(',').map((v) => parseFloat(v) || 0), scale = ([x, y]) => [(x - ox) * w / (cw || 1000), (y - oy) * h / (ch || 1000)]; list = []; let cur = null, at = [0, 0];
    const done = (closed) => { if (cur?.length > 1) list.push({ kind: cur.length === 2 ? 'line' : 'poly', closed, points: cur.map(scale) }); cur = null; };
    for (const m of s.a.path.matchAll(/([a-z]+)([^a-z]*)/gi)) {
      const pre = m[1].toLowerCase().match(/^(x|e|nf|ns)*/)[0], c = m[1].toLowerCase().slice(pre.length); if (pre.includes('x')) done(true); if (pre.includes('e')) done(false); if (!c) continue; if (/@/.test(m[2])) return null;
      const raw = m[2].trim().replace(/\s+/g, ',').replace(/(\d)-/g, '$1,-').split(',').map((v) => parseFloat(v) || 0), pts = []; for (let i = 0; i < raw.length; i += 2) pts.push([raw[i], raw[i + 1] || 0]);
      const rel = c === 't' || c === 'r' || c === 'v'; if (c === 'm' || c === 't') { done(false); at = rel ? [at[0] + pts[0][0], at[1] + pts[0][1]] : pts[0]; cur = [at]; } else if ((c === 'l' || c === 'r') && cur) for (const p of pts) { at = rel ? [at[0] + p[0], at[1] + p[1]] : p; cur.push(at); } else if ((c === 'c' || c === 'v') && cur) for (let i = 0; i + 2 < pts.length; i += 3) { const q = pts.slice(i, i + 3).map((p) => (rel ? [at[0] + p[0], at[1] + p[1]] : p)); cur.push(...bezier(at, ...q)); at = q[2]; } else return null;
    }
    done(false);
  } else if (s.n === 'v:shape' && !type) return null;
  if (!list?.length) return null; if (!paint.line && !paint.fill) return [];
  const flip = css.flip || '', rot = parseFloat(css.rotation) || 0, deg = /fd$/.test(css.rotation || '') ? rot / 65536 : rot;
  return list.map((g) => placed(turn({ ...g, w, h, ...paint, fill: g.kind === 'line' || g.closed === false ? null : paint.fill }, deg, /x/.test(flip), /y/.test(flip)), f));
}

// ── 한글에서 읽기 ──
/** 한글 도형 → 도형. 길이의 단위는 1/100pt */
export function fromHwpx(el, f, gx = 1, gy = 1) {
  const n = (e, k) => (e?.num(k) || 0) / 100, org = el.kid('hp:orgSz'), cur = el.kid('hp:curSz'), sz = el.kid('hp:sz'), ow = n(org, 'width'), oh = n(org, 'height'), w = (n(cur, 'width') || n(sz, 'width') || ow) * gx, h = (n(cur, 'height') || n(sz, 'height') || oh) * gy, kx = ow ? w / ow : 1, ky = oh ? h / oh : 1, at = (e) => [n(e, 'x') * kx, n(e, 'y') * ky];
  const ln = el.kid('hp:lineShape'), HEAD = { ARROW: 'arrow', SPEAR: 'spear', CONCAVE_ARROW: 'concave', EMPTY_DIAMOND: 'diamond', FILLED_DIAMOND: 'diamond', EMPTY_CIRCLE: 'circle', FILLED_CIRCLE: 'circle' }, wb = el.kid('hc:fillBrush', 'hc:winBrush'), gr = el.kid('hc:fillBrush', 'hc:gradation', 'hc:color');
  const line = ln && ln.a.style !== 'NONE' && ln.num('width') >= 0 ? { w: Math.max(0.25, n(ln, 'width')), color: hex6(ln.a.color) || '#000000', ...(/DOT|DASH/.test(ln.a.style) ? { dash: true } : {}), ...(HEAD[ln.a.headStyle] ? { head: HEAD[ln.a.headStyle] } : {}), ...(HEAD[ln.a.tailStyle] ? { tail: HEAD[ln.a.tailStyle] } : {}) } : null, fill = hex6(wb?.a.faceColor) || hex6(gr?.a.value); let s;
  switch (el.n) {
    case 'hp:line': s = { kind: 'line', points: [at(el.kid('hc:startPt')), at(el.kid('hc:endPt'))] }; break;
    case 'hp:connectLine': { const p = (el.kid('hp:controlPoints')?.kids('hp:point') || []).map(at), a = at(el.kid('hp:startPt')), b = at(el.kid('hp:endPt')); s = /STROKE/.test(el.a.type) && p.length > 2 ? { kind: 'poly', closed: false, points: p } : { kind: 'line', points: [a, b] }; break; }
    case 'hp:rect': s = { kind: 'rect', round: el.num('ratio') }; break;
    case 'hp:ellipse': s = { kind: 'ellipse' }; break;
    case 'hp:arc': { const c = at(el.kid('hc:center')), a = at(el.kid('hc:ax1')), b = at(el.kid('hc:ax2')), pts = Array.from({ length: 13 }, (_, i) => { const t = i / 12 * Math.PI / 2; return [0, 1].map((k) => c[k] + (a[k] - c[k]) * Math.cos(t) + (b[k] - c[k]) * Math.sin(t)); }), pie = /PIE|CHORD/.test(el.a.type || ''); s = { kind: 'poly', closed: pie, points: el.a.type === 'PIE' ? [c, ...pts] : pts }; break; }
    case 'hp:polygon': { const p = el.kids('hc:pt').map(at), a = p[0], b = p[p.length - 1], same = p.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.2; s = { kind: 'poly', closed: same, points: same ? p.slice(0, -1) : p }; break; }
    case 'hp:curve': { const g = el.kids('hp:seg'), p = g.length ? [[g[0].num('x1') / 100 * kx, g[0].num('y1') / 100 * ky], ...g.map((x) => [x.num('x2') / 100 * kx, x.num('y2') / 100 * ky])] : [], same = p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.2, pt = (i) => (same ? p[(i + p.length - 1) % (p.length - 1)] : p[Math.max(0, Math.min(p.length - 1, i))]), out = p.length ? [p[0]] : []; for (let i = 0; i + 1 < p.length; i++) { if (g[i].a.type === 'LINE') { out.push(p[i + 1]); continue; } const [a, b, c, d] = [pt(i - 1), p[i], p[i + 1], pt(i + 2)]; out.push(...bezier(b, [0, 1].map((k) => b[k] + (c[k] - a[k]) / 6), [0, 1].map((k) => c[k] - (d[k] - b[k]) / 6), c)); } s = { kind: 'poly', closed: same, points: out }; break; }
    default: return null;
  }
  if (s.points && (s.points.length < 2 || s.points.flat().some((v) => !Number.isFinite(v)))) return null; if (!line && !fill) return null;
  const fl = el.kid('hp:flip'), open = s.kind === 'line' || s.closed === false, points = !!s.points;
  // 꺾은선·곡선처럼 이은 끝이 떨어져 있어도 한글은 안쪽을 칠한다
  return placed(turn({ ...s, w, h, line, fill: open && s.kind === 'line' ? null : fill }, el.kid('hp:rotationInfo')?.num('angle') || 0, points && fl?.a.horizontal === '1', points && fl?.a.vertical === '1'), f);
}

// ── 쓰기 ──
const U = (v) => Math.round((v || 0) * 100);
/** 한글 도형. pos: 자리를 적은 글, wrap: 글과의 놓임, text: 안에 든 글(`<hp:drawText>`) */
export function shapeHwpx(s, id, pos, wrap, text = '') {
  const w = Math.max(1, U(s.w)), h = Math.max(1, U(s.h)), l = s.line, tag = { line: 'line', rect: 'rect', ellipse: 'ellipse', poly: 'polygon' }[s.kind], ARR = { arrow: 'ARROW', spear: 'SPEAR', concave: 'CONCAVE_ARROW', diamond: 'EMPTY_DIAMOND', circle: 'EMPTY_CIRCLE' }, pt = (n, x, y) => `<hc:${n} x="${x}" y="${y}"/>`;
  const geo = s.kind === 'line' ? s.points.slice(0, 2).map(([x, y], i) => pt(i ? 'endPt' : 'startPt', U(x), U(y))).join('') : s.kind === 'rect' ? pt('pt0', 0, 0) + pt('pt1', w, 0) + pt('pt2', w, h) + pt('pt3', 0, h) : s.kind === 'ellipse' ? pt('center', w >> 1, h >> 1) + pt('ax1', w, h >> 1) + pt('ax2', w >> 1, h) + ['start1', 'end1', 'start2', 'end2'].map((n) => pt(n, w, h >> 1)).join('') : (s.closed ? [...s.points, s.points[0]] : s.points).map(([x, y]) => pt('pt', U(x), U(y))).join('');
  const fill = s.kind !== 'line' && s.fill ? `<hc:fillBrush><hc:winBrush faceColor="${s.fill}" hatchColor="#000000" alpha="0"/></hc:fillBrush>` : '', unit = (n) => `<hc:${n}Matrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>`;
  return `<hp:${tag} id="${id}" zOrder="${id - 1000}" numberingType="NONE" textWrap="${wrap}" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id + 5000}"${s.kind === 'line' ? ' isReverseHV="0"' : s.kind === 'rect' ? ` ratio="${Math.round(s.round || 0)}"` : ''}><hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${w >> 1}" centerY="${h >> 1}" rotateimage="0"/><hp:renderingInfo>${unit('trans')}${unit('sca')}${unit('rot')}</hp:renderingInfo><hp:lineShape color="${l?.color || '#000000'}" width="${l ? Math.max(1, U(l.w)) : 0}" style="${l ? (l.dash ? 'DASH' : 'SOLID') : 'NONE'}" endCap="FLAT" headStyle="${ARR[l?.head] || 'NORMAL'}" tailStyle="${ARR[l?.tail] || 'NORMAL'}" headfill="1" tailfill="1" headSz="MEDIUM_MEDIUM" tailSz="MEDIUM_MEDIUM" outlineStyle="NORMAL" alpha="0"/>${fill}${text}${geo}<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>${pos}<hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:${tag}>`;
}
/** 워드 도형의 `<a:graphic>`. box: 안에 든 글 { xml, margin, valign, vertical } */
export function shapeGraphic(s, box = null) {
  const E = (v) => Math.round((v || 0) * 12700), w = Math.max(0, E(s.w)), h = Math.max(0, E(s.h)), l = s.line, END = { arrow: 'triangle', spear: 'arrow', concave: 'stealth', diamond: 'diamond', circle: 'oval' }, [a, b] = s.points || []; let geo, flip = '';
  if (s.kind === 'line') { flip = `${b[0] < a[0] ? ' flipH="1"' : ''}${b[1] < a[1] ? ' flipV="1"' : ''}`; geo = '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>'; } else if (s.kind === 'rect') geo = s.round ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(Math.min(50, s.round) * 1000)}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'; else if (s.kind === 'ellipse') geo = '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>';
  else geo = `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${w}" h="${h}"${s.fill ? '' : ' fill="none"'}>${s.points.map(([x, y], i) => `<a:${i ? 'lnTo' : 'moveTo'}><a:pt x="${E(x)}" y="${E(y)}"/></a:${i ? 'lnTo' : 'moveTo'}>`).join('')}${s.closed ? '<a:close/>' : ''}</a:path></a:pathLst></a:custGeom>`;
  const color = (c) => `<a:solidFill><a:srgbClr val="${c.slice(1)}"/></a:solidFill>`, end = (n, v) => (v ? `<a:${n} type="${END[v]}"/>` : '');
  return `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr${box ? ' txBox="1"' : ''}/><wps:spPr><a:xfrm${flip}><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>${geo}${s.fill && s.kind !== 'line' ? color(s.fill) : '<a:noFill/>'}${l ? `<a:ln w="${Math.max(1, E(l.w))}">${color(l.color)}${l.dash ? '<a:prstDash val="dash"/>' : ''}${end('headEnd', l.head)}${end('tailEnd', l.tail)}</a:ln>` : '<a:ln><a:noFill/></a:ln>'}</wps:spPr>${box ? `<wps:txbx><w:txbxContent>${box.xml}</w:txbxContent></wps:txbx><wps:bodyPr rot="0" vert="${box.vertical ? 'eaVert' : 'horz'}" wrap="square" lIns="${E(box.margin.l)}" tIns="${E(box.margin.t)}" rIns="${E(box.margin.r)}" bIns="${E(box.margin.b)}" anchor="${{ top: 't', bottom: 'b' }[box.valign] || 'ctr'}"><a:noAutofit/></wps:bodyPr>` : '<wps:bodyPr/>'}</wps:wsp></a:graphicData></a:graphic>`;
}
// 한글의 글맵시는 CR로, 워드는 LF로 줄을 바꾼다
const line = (t, br) => esc(t).replace(/\r?\n/g, br);
/** 한글의 글맵시 */
export function artHwpx(s, id, pos, wrap) {
  const w = Math.max(100, U(s.w)), h = Math.max(100, U(s.h)), B = 14173, unit = (n) => `<hc:${n}Matrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>`, l = s.line;
  return `<hp:textart id="${id}" zOrder="${id - 1000}" numberingType="NONE" textWrap="${wrap}" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id + 5000}" text="${line(s.text, '&#13;')}"><hp:offset x="0" y="0"/><hp:orgSz width="${B}" height="${B}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="${Math.round(s.rot || 0)}" centerX="${w >> 1}" centerY="${h >> 1}" rotateimage="0"/><hp:renderingInfo>${unit('trans')}${unit('sca')}${unit('rot')}</hp:renderingInfo><hp:lineShape color="${l?.color || '#000000'}" width="${l ? Math.max(1, U(l.w)) : 33}" style="${l ? 'SOLID' : 'NONE'}" endCap="FLAT" headStyle="NORMAL" tailStyle="NORMAL" headfill="1" tailfill="1" headSz="MEDIUM_MEDIUM" tailSz="MEDIUM_MEDIUM" outlineStyle="NORMAL" alpha="0"/><hc:fillBrush><hc:winBrush faceColor="${s.fill || 'none'}" hatchColor="#000000" alpha="0"/></hc:fillBrush><hc:pt0 x="0" y="0"/><hc:pt1 x="${B}" y="0"/><hc:pt2 x="${B}" y="${B}"/><hc:pt3 x="0" y="${B}"/><hp:textartPr fontName="${esc(s.font || '맑은 고딕')}" fontStyle="${s.bold ? (s.italic ? 'BOLD_ITALIC' : 'BOLD') : s.italic ? 'ITALIC' : 'REGULAR'}" fontType="TTF" textShape="RECTANGLE" lineSpacing="120" charSpacing="100" align="CENTER"><hp:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10" alpha="0"/></hp:textartPr><hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>${pos}<hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:textart>`;
}
/** 워드의 글맵시(VML). 워드는 새 방식의 글 효과로는 글을 상자에 꽉 채우지 못한다 */
export function artVml(s, id) {
  const f = s.float, n = (v) => +(v || 0).toFixed(2), rel = (r) => ({ paper: 'page', margin: 'margin' }[r] || 'text'), l = s.line;
  const at = f ? `position:absolute;margin-left:${n(f.alignX ? 0 : f.x)}pt;margin-top:${n(f.alignY ? 0 : f.y)}pt;width:${n(s.w)}pt;height:${n(s.h)}pt;z-index:${f.wrap === 'behind' ? -251658240 + id : 251660000 + id};mso-position-horizontal:${f.alignX || 'absolute'};mso-position-horizontal-relative:${rel(f.relX)};mso-position-vertical:${f.alignY || 'absolute'};mso-position-vertical-relative:${rel(f.relY)}` : `width:${n(s.w)}pt;height:${n(s.h)}pt`;
  return `<w:pict><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas>${['sum #0 0 10800', 'prod #0 2 1', 'sum 21600 0 @1', 'sum 0 0 @2', 'sum 21600 0 @3', 'if @0 @3 0', 'if @0 21600 @1', 'if @0 0 @2', 'if @0 @4 21600', 'mid @5 @6', 'mid @8 @5', 'mid @7 @8', 'mid @6 @7', 'sum @6 0 @5'].map((e) => `<v:f eqn="${e}"/>`).join('')}</v:formulas><v:path textpathok="t" o:connecttype="custom"/><v:textpath on="t" fitshape="t"/></v:shapetype><v:shape id="_x0000_s${2000 + id}" type="#_x0000_t136" style="${at}${s.rot ? `;rotation:${n(s.rot)}` : ''}" ${s.fill ? `fillcolor="${s.fill}"` : 'filled="f"'} ${l ? `strokecolor="${l.color}" strokeweight="${n(l.w)}pt"` : 'stroked="f"'}><v:textpath style="font-family:&quot;${esc(s.font || '맑은 고딕')}&quot;;v-text-kern:t${s.bold ? ';font-weight:bold' : ''}${s.italic ? ';font-style:italic' : ''}" trim="t" fitpath="t" string="${line(s.text, '&#10;')}"/>${f && (f.wrap === 'square' || f.wrap === 'top') ? `<w10:wrap type="${f.wrap === 'square' ? 'square' : 'topAndBottom'}"/>` : ''}</v:shape></w:pict>`;
}
export function artSvg(s, style = '') {
  const rows = s.text.split('\n'), h = 100 / rows.length;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}pt" height="${s.h}pt" viewBox="0 0 100 100" preserveAspectRatio="none"${style}>${rows.map((t, i) => (t.trim() ? `<text x="0" y="${(h * (i + 0.82)).toFixed(1)}" font-size="${h.toFixed(1)}" textLength="100" lengthAdjust="spacingAndGlyphs" font-family="${esc(s.font || '맑은 고딕')}"${s.bold ? ' font-weight="bold"' : ''} fill="${s.fill || 'none'}"${s.line ? ` stroke="${s.line.color}" stroke-width="1"` : ''}>${esc(t)}</text>` : '')).join('')}</svg>`;
}
/** 웹 문서에 넣을 SVG */
export function shapeSvg(s, style = '') {
  const n = (v) => +v.toFixed(2), l = s.line, g = l ? l.w / 2 : 0, paint = `fill="${s.fill && s.kind !== 'line' ? s.fill : 'none'}" stroke="${l ? l.color : 'none'}" stroke-width="${n(l?.w || 0)}"${l?.dash ? ` stroke-dasharray="${n(l.w * 4)} ${n(l.w * 3)}"` : ''}`, W = n(Math.max(0.5, s.w) + g * 2), H = n(Math.max(0.5, s.h) + g * 2);
  const body = s.kind === 'rect' ? `<rect width="${n(s.w)}" height="${n(s.h)}" rx="${n(Math.min(s.w, s.h) * (s.round || 0) / 100)}" ${paint}/>` : s.kind === 'ellipse' ? `<ellipse cx="${n(s.w / 2)}" cy="${n(s.h / 2)}" rx="${n(s.w / 2)}" ry="${n(s.h / 2)}" ${paint}/>` : `<${s.closed ? 'polygon' : 'polyline'} points="${s.points.map((p) => p.map(n).join(',')).join(' ')}" ${paint}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}pt" height="${H}pt" viewBox="${n(-g)} ${n(-g)} ${W} ${H}"${style}>${body}</svg>`;
}
