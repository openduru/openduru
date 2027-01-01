// 사진을 넓히고 옮기는 셈. 자리는 보이는 칸의 가운데에서 잰다. 화면(DOM)을 모른다.
// 보기 v: { k: 사진 한 점을 화면 몇 px로, x, y: 가운데에서 옮긴 자리, turn: 0·90·180·270, fit: 맞춰 보는 중 }
export const sized = (p, turn) => (turn % 180 ? { w: p.h, h: p.w } : { w: p.w, h: p.h });
/** 칸에 다 들어오는 배율. top: 이보다 키우지는 않는다 */
export function fitScale(p, room, turn = 0, top = 1) { const s = sized(p, turn); return Math.max(1e-4, Math.min(room.w / s.w, room.h / s.h, top)); }
const MOST = 32;
export const limits = (p, room, turn, top) => { const fit = fitScale(p, room, turn, top); return [Math.min(fit, 1 / 8), Math.max(MOST, fit)]; };
/** 사진이 칸보다 작으면 가운데에, 크면 가장자리가 칸 안으로 들어오지 않게 */
export function settle(v, p, room) {
  const s = sized(p, v.turn), mx = Math.max(0, (s.w * v.k - room.w) / 2), my = Math.max(0, (s.h * v.k - room.h) / 2), in_ = (n, m) => (m ? Math.max(-m, Math.min(m, n)) : 0);
  return { ...v, x: in_(v.x, mx), y: in_(v.y, my) };
}
export const fitted = (p, room, turn = 0, top = 1) => ({ k: fitScale(p, room, turn, top), x: 0, y: 0, turn, fit: true });
/** (px, py) 아래의 점이 그 자리에 머물게 배율을 k로 바꾼다 */
export function zoomTo(v, k, px, py, p, room, top = 1) {
  const [lo, hi] = limits(p, room, v.turn, top), next = Math.max(lo, Math.min(hi, k)), r = next / v.k;
  return settle({ ...v, k: next, x: px - (px - v.x) * r, y: py - (py - v.y) * r, fit: false }, p, room);
}
/** 두 손가락: 처음 자리 a, 지금 자리 b(각각 [[x,y],[x,y]])만큼 넓히고 옮긴다. v0은 손가락을 댔을 때의 보기 */
export function pinch(v0, a, b, p, room, top = 1) {
  const mid = ([m, n]) => [(m[0] + n[0]) / 2, (m[1] + n[1]) / 2], far = ([m, n]) => Math.max(1, Math.hypot(m[0] - n[0], m[1] - n[1])), [ax, ay] = mid(a), [bx, by] = mid(b);
  return zoomTo({ ...v0, x: v0.x + bx - ax, y: v0.y + by - ay }, v0.k * (far(b) / far(a)), bx, by, p, room, top);
}
/** 사진이 칸보다 커서 끌어 옮길 수 있는지 */
export const loose = (v, p, room) => { const s = sized(p, v.turn); return s.w * v.k > room.w + 1 || s.h * v.k > room.h + 1; };
/** 두 번 누르기: 맞춰 보던 것이면 크게, 아니면 다시 맞춘다 */
export function toggle(v, px, py, p, room, dpr = 1, top = 1) {
  const fit = fitScale(p, room, v.turn, top), real = 1 / dpr;
  return v.fit ? zoomTo(v, real > fit * 1.3 ? real : fit * 2.5, px, py, p, room, top) : fitted(p, room, v.turn, top);
}
