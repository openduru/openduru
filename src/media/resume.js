// 이어 보기: 영상을 어디까지 보았는지 이 기기에만 남긴다. 가까이 본 100개까지. 최근 문서를 지우면 함께 지운다.
const KEY = 'openduru.watched', MOST = 100;
/** 짧은 영상은 처음부터 본다 */
export const LONG = 180;
const read = (st) => { try { const o = JSON.parse(st.getItem(KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const write = (o, st) => { try { st.setItem(KEY, JSON.stringify(o)); } catch { /* 못 쓰는 곳 */ } };
const id = (path) => path.toLowerCase();
/** 이어 볼 때(초). 없으면 0 */
export function watched(path, st = globalThis.localStorage) { const v = path && read(st)[id(path)]; return v && Number.isFinite(v.t) && v.t > 0 ? v.t : 0; }
/** 처음 10초와 끝부분에서 멈춘 것은 다 본 것으로 치고 지운다 */
export function watch(path, t, length, st = globalThis.localStorage) {
  if (!path || !(length >= LONG)) return;
  const all = read(st); delete all[id(path)];
  if (t > 10 && t < length - Math.max(20, length * 0.03)) all[id(path)] = { t: Math.round(t), at: Date.now() };
  write(Object.fromEntries(Object.entries(all).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, MOST)), st);
}
export function forgetWatched(path = null, st = globalThis.localStorage) {
  if (path == null) { try { st.removeItem(KEY); } catch { /* 못 쓰는 곳 */ } return; }
  const all = read(st); if (id(path) in all) { delete all[id(path)]; write(all, st); }
}
