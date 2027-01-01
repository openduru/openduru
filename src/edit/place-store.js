// Ctrl+K 숫자로 기억한 자리를 이 PC에 남긴다. 파일에서 연 문서만, 가까이 쓴 50개까지.
import { at } from './doc-ops.js';
import { forgetWatched } from '../media/resume.js';
import { forgetRead } from '../ui/read-place.js';

const KEY = 'openduru-places', MOST = 50;
const read = (st) => { try { const o = JSON.parse(st.getItem(KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const whole = (n) => Number.isInteger(n) && n >= 0;
/** 저장된 값을 믿지 않고 고른다 */
function clean(p) {
  if (!p || ![p.sec, p.para, p.off].every(whole)) return null;
  if (!p.cell) return { sec: p.sec, para: p.para, off: p.off, cell: null };
  const { ppi, path } = p.cell;
  if (!whole(ppi) || !Array.isArray(path) || !path.length || !path.every((x) => x && [x.controlIndex, x.cellIndex, x.cellParaIndex].every(whole))) return null;
  return at({ sec: p.sec, para: 0, off: 0, cell: { ppi, path } }, p.para, p.off);
}
/** file(): 지금 문서의 { name, folder }. folder가 비면 아직 저장하지 않은 문서라 남기지 않는다 */
export function placeStore(file, st = globalThis.localStorage) {
  const key = () => { const f = file(); return f?.folder ? (f.folder + f.name).toLowerCase() : null; };
  return {
    load() {
      const k = key(), all = k ? read(st) : {}, got = Object.hasOwn(all, k) ? all[k]?.places : null, out = {};
      for (const [n, p] of Object.entries(got || {})) { const q = /^\d$/.test(n) && clean(p); if (q) out[n] = q; }
      return out;
    },
    save(places) {
      const k = key(); if (!k) return;
      const all = Object.entries(read(st)).filter(([x]) => x !== k).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, MOST - 1);
      try { st.setItem(KEY, JSON.stringify(Object.fromEntries([[k, { at: Date.now(), places }], ...all]))); } catch { /* 앱을 끌 때까지만 */ }
    },
  };
}
/** 최근 문서를 지우면 함께 지운다. path를 주면 그 문서만 */
export function forgetPlaces(path = null, st = globalThis.localStorage) {
  forgetWatched(path, st); forgetRead(path, st);
  try { if (path == null) st.removeItem(KEY); else { const all = read(st); delete all[path.toLowerCase()]; st.setItem(KEY, JSON.stringify(all)); } } catch { /* 못 쓰는 곳 */ }
}
