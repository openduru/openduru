// 설정을 파일로 옮긴다. 최근 문서와 서명 그림, 이 PC의 폴더 자리는 담지 않는다.
import { APP_NAME } from '../app-name.js';
export const KEPT = ['openduru.papers', 'openduru.shapeFirst', 'openduru.colors', 'openduru.convert.options.v1', 'openduru.print', 'openduru.pdfmark',
  'openduru-fill-lists', 'openduru-table-looks', 'openduru-hanja-mine', 'openduru-my-symbols', 'openduru-romanize-mine', 'openduru-dialog-sets', 'openduru-font-sets', 'openduru-quick-words', 'openduru-author', 'openduru-sources', 'openduru-macros'];
const LOCAL = ['fontDir', 'fontDirOn', 'newPageNote'];
export function settingsToFile(settings, store = localStorage) {
  const s = JSON.parse(JSON.stringify(settings)), more = {};
  for (const k of LOCAL) delete s[k];
  if (s.save) delete s.save.alsoDir;
  for (const k of KEPT) { const v = store.getItem(k); if (v != null) more[k] = v; }
  return new TextEncoder().encode(JSON.stringify({ openduru: 'settings', version: 1, settings: s, more }, null, 1));
}
/** 파일 → { settings, more }. 아는 이름의 값만 받는다 */
export function settingsFromFile(bytes) {
  let d = null; try { d = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* 아래에서 알린다 */ }
  if (d?.openduru !== 'settings' || typeof d.settings !== 'object' || !d.settings) throw new Error(`${APP_NAME} 설정 파일이 아닙니다.`);
  const more = {};
  for (const k of KEPT) if (typeof d.more?.[k] === 'string') { try { JSON.parse(d.more[k]); more[k] = d.more[k]; } catch { if (k === 'openduru-author') more[k] = d.more[k]; } }
  return { settings: d.settings, more };
}
/** 설정 항목 하나가 받을 수 있는 값인가 */
export function fits(item, v) {
  if (item.kind === 'check') return typeof v === 'boolean';
  if (item.kind === 'lines') return Array.isArray(v) && v.length <= 500 && v.every((x) => typeof x === 'string' && x.length < 400);
  if (item.kind === 'words') return Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length < 100);
  return (item.options || []).some((o) => String(o[0]) === String(v));
}
