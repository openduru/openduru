// 끌거나 점을 눌러 그리는 도형의 윤곽: 선·호·다각형·곡선. 화면(DOM)을 모른다.
export const PATHS = new Set(['polygon', 'curve']); // 점을 하나씩 눌러 그린다
export const ARCS = { arc: 0, sector: 1, chord: 2 }; // 호·부채꼴·활꼴
export const LINES = new Set(['line', 'link-straight', 'link-bent', 'link-curved']); // 두 끝만 있는 것
export const SHAPE_NAMES = { arc: '호', sector: '부채꼴', chord: '활꼴', polygon: '다각형', curve: '곡선' };

/** 끈 방향에 맞는 1/4 호. 누른 자리와 뗀 자리가 호의 두 끝이다(0 오른쪽 위로 볼록, 1 오른쪽 아래, 2 왼쪽 아래, 3 왼쪽 위) */
export const quarterOf = (dx, dy) => (dx >= 0 ? (dy >= 0 ? 0 : 3) : dy >= 0 ? 1 : 2);
const QUARTER = [['M0 0A1 1 0 0 1 1 1', 'L0 1Z'], ['M1 0A1 1 0 0 1 0 1', 'L0 0Z'], ['M1 1A1 1 0 0 1 0 0', 'L1 0Z'], ['M0 1A1 1 0 0 1 1 0', 'L1 1Z']];
/** 가로·세로가 1인 상자 안의 윤곽(그리는 동안 보일 것). 네모·타원은 null */
export function outline(type, flip, quarter) {
  if (LINES.has(type)) return flip ? 'M0 1L1 0' : 'M0 0L1 1';
  if (type === 'ellipse') return 'M0 .5A.5 .5 0 0 1 1 .5A.5 .5 0 0 1 0 .5Z';
  if (!(type in ARCS)) return null;
  const [d, close] = QUARTER[quarter];
  return d + (type === 'sector' ? close : type === 'chord' ? 'Z' : '');
}

/** 점을 감싸는 상자 */
export function boundsOf(pts) {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
const n = (v) => Math.round(v * 100) / 100;
/** 누른 점들을 잇는 길. 곡선은 점을 모두 지난다(넣은 뒤의 모습에 가깝게만 보인다) */
export function pathOf(pts, curve) {
  if (!curve || pts.length < 3) return pts.map((p, i) => `${i ? 'L' : 'M'}${n(p.x)} ${n(p.y)}`).join('');
  const round = pts[0].x === pts.at(-1).x && pts[0].y === pts.at(-1).y;
  let d = `M${n(pts[0].x)} ${n(pts[0].y)}`;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i - 1] || (round ? pts.at(-2) : pts[i]), b = pts[i], c = pts[i + 1], e = pts[i + 2] || (round ? pts[1] : c);
    d += `C${n(b.x + (c.x - a.x) / 6)} ${n(b.y + (c.y - a.y) / 6)} ${n(c.x - (e.x - b.x) / 6)} ${n(c.y - (e.y - b.y) / 6)} ${n(c.x)} ${n(c.y)}`;
  }
  return d;
}
/** 가로·세로·45도로 곧게 */
export function straight(from, x, y) {
  const dx = x - from.x, dy = y - from.y, a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = dx * Math.cos(a) + dy * Math.sin(a);
  return { x: from.x + l * Math.cos(a), y: from.y + l * Math.sin(a) };
}
