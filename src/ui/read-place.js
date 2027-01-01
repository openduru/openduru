// 읽던 쪽: 문서를 어디까지 보았는지 이 기기에만 남긴다. 가까이 본 100개까지. 최근 문서를 지우면 함께 지운다.
const KEY = 'openduru.read', MOST = 100;
const read = (st) => { try { const o = JSON.parse(st.getItem(KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const write = (o, st) => { try { st.setItem(KEY, JSON.stringify(o)); } catch { /* 못 쓰는 곳 */ } };
const id = (path) => path.toLowerCase();
/** 읽던 쪽(0부터). 모르거나 그 쪽이 이제 없으면 0 */
export function readAt(path, pages, st = globalThis.localStorage) { const p = path && read(st)[id(path)]?.p; return Number.isInteger(p) && p > 0 && p < pages ? p : 0; }
/** 첫 쪽에서 멈춘 것은 남기지 않는다 */
export function keepRead(path, page, st = globalThis.localStorage) {
  if (!path) return;
  const all = read(st), was = all[id(path)]; if ((was?.p || 0) === page) return;
  delete all[id(path)]; if (page > 0) all[id(path)] = { p: page, at: Date.now() };
  write(Object.fromEntries(Object.entries(all).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, MOST)), st);
}
export function forgetRead(path = null, st = globalThis.localStorage) {
  if (path == null) { try { st.removeItem(KEY); } catch { /* 못 쓰는 곳 */ } return; }
  const all = read(st); if (id(path) in all) { delete all[id(path)]; write(all, st); }
}
