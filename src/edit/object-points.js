// 개체의 점과 선: 돌리기, 선의 두 끝, 다각형·곡선의 점, 연결선, 자유선, 그림 자르기. 화면(DOM)을 모른다.
import { HU_PER_PX } from './table-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const hu = (v) => Math.round(v * HU_PER_PX);

export const LINKS = { 'link-straight': 'connector-straight', 'link-bent': 'connector-stroke', 'link-curved': 'connector-arc' };
export const SKEWS = new Set(['shape', 'rect', 'ellipse', 'arc', 'polygon', 'curve']); // 기울일 수 있는 개체

/** 상자의 네 변 가운데. 차례는 연결선이 적는 번호와 같다(0 위, 1 오른쪽, 2 아래, 3 왼쪽) */
export const sites = (o) => [{ x: o.x + o.w / 2, y: o.y }, { x: o.x + o.w, y: o.y + o.h / 2 }, { x: o.x + o.w / 2, y: o.y + o.h }, { x: o.x, y: o.y + o.h / 2 }];

/** 점에서 가장 가까운 연결 자리 { o, at, x, y }. reach보다 멀면, 개체 안이 아니면 null */
export function nearSite(list, x, y, reach) {
  let best = null;
  for (const o of list) {
    const inside = x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h;
    sites(o).forEach((s, at) => { const d = Math.hypot(s.x - x, s.y - y); if ((d <= reach || inside) && (!best || d < best.d)) best = { o, at, x: s.x, y: s.y, d }; });
  }
  return best;
}

/** 점 (x, y)를 상자 가운데를 두고 deg만큼 돌린 자리. 돌린 개체의 손잡이를 볼 때는 -각도로 쓴다 */
export function spin(o, x, y, deg) {
  if (!deg) return { x, y };
  const r = (deg * Math.PI) / 180, cx = o.x + o.w / 2, cy = o.y + o.h / 2, dx = x - cx, dy = y - cy;
  return { x: cx + dx * Math.cos(r) - dy * Math.sin(r), y: cy + dx * Math.sin(r) + dy * Math.cos(r) };
}
/** 돌린 것을 두른 상자(W, H)에서 돌리기 전 크기를 되찾는다. 45도 둘레에서는 풀이가 하나가 아니라 가로세로 비율(ratio = 가로/세로)로 셈한다 */
export function innerSize(W, H, deg, ratio) {
  const r = (deg * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r)), det = c * c - s * s;
  if (Math.abs(det) < 0.2) { const h = (W + H) / ((c + s) * (ratio + 1)); return { w: h * ratio, h }; }
  return { w: (W * c - H * s) / det, h: (H * c - W * s) / det };
}
/** 상자 가운데에서 본 각도(위가 0, 시계 방향). step이 있으면 그 각도씩 */
export function angleTo(o, x, y, step = 0) {
  const a = (Math.atan2(x - o.x - o.w / 2, o.y + o.h / 2 - y) * 180) / Math.PI;
  return ((Math.round(step ? Math.round(a / step) * step : a) % 360) + 360) % 360;
}

/** 자유선: 끈 자취에서 굽은 곳만 남긴다. slack은 원래 자취에서 벗어나도 되는 거리 */
export function simplify(pts, slack = 1.5) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(), p = pts[a], q = pts[b], dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy);
    let far = 0, k = 0;
    for (let i = a + 1; i < b; i++) {
      const d = l < 0.01 ? Math.hypot(pts[i].x - p.x, pts[i].y - p.y) : Math.abs(dx * (pts[i].y - p.y) - dy * (pts[i].x - p.x)) / l;
      if (d > far) { far = d; k = i; }
    }
    if (far > slack) { keep[k] = 1; stack.push([a, k], [k, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** 선 위에서 (x, y)에 가장 가까운 토막의 번호와 거리 */
export function nearSegment(pts, x, y) {
  let best = { i: -1, d: Infinity };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l)) : 0, d = Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
    if (d < best.d) best = { i, d };
  }
  return best;
}
export const isClosed = (pts) => pts.length > 2 && Math.hypot(pts[0].x - pts.at(-1).x, pts[0].y - pts.at(-1).y) < 0.5;
/** 닫힌 도형은 첫 점과 끝 점이 하나다 */
export function movePoint(pts, i, p) {
  const out = pts.map((v) => ({ ...v })), closed = isClosed(pts);
  out[i] = p;
  if (closed && (i === 0 || i === pts.length - 1)) out[0] = out[pts.length - 1] = { ...p };
  return out;
}
export function dropPoint(pts, i) {
  const closed = isClosed(pts);
  if (pts.length <= (closed ? 4 : 2)) return null;
  if (!closed || (i && i < pts.length - 1)) return pts.filter((_, k) => k !== i);
  const rest = pts.slice(1, -1);
  return [...rest, { ...rest[0] }];
}

/** 다각형·곡선의 점(쪽 안 px). 고칠 수 없으면 빈 배열 */
export function pointsOf(ops, o) {
  if (o.path || o.kind === 'image') return [];
  try { return parse(ops.doc.getShapePoints(o.sec, o.para, o.ctrl)).map(([x, y]) => ({ x: o.x + x / HU_PER_PX, y: o.y + y / HU_PER_PX })); } catch { return []; }
}
export function setPoints(ops, o, pts) { ops.doc.setShapePoints(o.sec, o.para, o.ctrl, new Int32Array(pts.flatMap((p) => [hu(p.x - o.x), hu(p.y - o.y)]))); }

/** 선의 두 끝을 쪽 안 (a, b)로 */
export function setEnds(ops, o, P, a, b) {
  const x0 = (P.horzOffset || 0) - hu(o.x), y0 = (P.vertOffset || 0) - hu(o.y);
  ops.doc.moveLineEndpoint(o.sec, o.para, o.ctrl, hu(a.x) + x0, hu(a.y) + y0, hu(b.x) + x0, hu(b.y) + y0);
}

// ---------------- 연결선 ----------------
const subject = (o, P) => (o.kind === 'image' ? (P.instanceId ? (P.instanceId & 0x3fffffff) + 1 : 0) : P.scInstId || 0);
/** 종이 기준으로 바꾼다. 이은 것끼리 기준이 같아야 엔진이 선을 맞춘다 */
function onPaper(set, o, P) {
  if (P.horzRelTo === 'Paper' && P.vertRelTo === 'Paper' && P.horzAlign === 'Left' && P.vertAlign === 'Top') return;
  set(o, { horzRelTo: 'Paper', horzAlign: 'Left', horzOffset: hu(o.x), vertRelTo: 'Paper', vertAlign: 'Top', vertOffset: hu(o.y) });
}
/** 연결선 o의 두 끝을 from·to({ o, at } 또는 null)에 잇는다 */
export function link(ops, { props, set }, o, from, to) {
  onPaper(set, o, props(o));
  const end = (e) => { if (!e) return [0, 0]; const P = props(e.o); if (P.treatAsChar) return [0, 0]; onPaper(set, e.o, P); return [subject(e.o, P), e.at]; };
  ops.doc.setConnectorEnds(o.sec, o.para, o.ctrl, ...end(from), ...end(to));
  ops.doc.updateConnectorsInSection(o.sec);
  ops.layoutChanged();
}
/** 이은 개체가 옮겨졌으면 선도 따라가게 한다. list: 그 쪽의 개체들 */
export function followLinks(ops, sec, list, props) {
  const lines = list.filter((o) => o.kind === 'line' && !o.path && o.sec === sec).filter((o) => { try { return props(o).connectorType !== undefined; } catch { return false; } });
  if (!lines.length) return;
  const here = new Set(list.filter((o) => o.kind !== 'line' && o.kind !== 'table' && !o.path).map((o) => subject(o, props(o))));
  for (const o of lines) { // 다른 쪽으로 간 개체와는 떨어진다
    const P = props(o), a = here.has(P.startSubjectID), b = here.has(P.endSubjectID);
    if ((P.startSubjectID && !a) || (P.endSubjectID && !b)) ops.doc.setConnectorEnds(o.sec, o.para, o.ctrl, a ? P.startSubjectID : 0, a ? P.startSubjectIndex : 0, b ? P.endSubjectID : 0, b ? P.endSubjectIndex : 0);
  }
  ops.doc.updateConnectorsInSection(sec);
  ops.layoutChanged();
}

// ---------------- 그림 자르기 ----------------
const SIDES = ['Left', 'Top', 'Right', 'Bottom'];
/** 지금 잘린 비율 { Left, Top, Right, Bottom } (0~1) */
export const cropOf = (P) => Object.fromEntries(SIDES.map((k) => [k, (P[`crop${k}`] || 0) / Math.max(1, k === 'Left' || k === 'Right' ? P.originalWidth : P.originalHeight)]));
/** 보이는 상자 o를 box로 줄이거나(자르기) 늘렸을 때(되살리기)의 속성. 그림 자체의 크기는 그대로다 */
export function cropTo(P, o, box) {
  const c = cropOf(P), fullW = o.w / Math.max(0.01, 1 - c.Left - c.Right), fullH = o.h / Math.max(0.01, 1 - c.Top - c.Bottom), x0 = o.x - fullW * c.Left, y0 = o.y - fullH * c.Top;
  const l = Math.max(x0, box.x), t = Math.max(y0, box.y), r = Math.min(x0 + fullW, box.x + box.w), b = Math.min(y0 + fullH, box.y + box.h);
  if (r - l < 4 || b - t < 4) return null;
  const W = P.originalWidth, H = P.originalHeight;
  return {
    at: { x: l, y: t, w: r - l, h: b - t },
    props: { cropLeft: Math.round(((l - x0) / fullW) * W), cropRight: Math.round(((x0 + fullW - r) / fullW) * W), cropTop: Math.round(((t - y0) / fullH) * H), cropBottom: Math.round(((y0 + fullH - b) / fullH) * H), width: hu(r - l), height: hu(b - t) },
  };
}
