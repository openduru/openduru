// 종류별 창: 문서는 한 창에 탭으로, 압축은 파일마다 작은 창, 사진·영상·소리는 창 하나(docs/WINDOWS.md).
// 어느 창에서 열지는 앱(src-tauri/src/wins.rs)이 정하고, 화면은 묻고 건넨다. 웹과 안드로이드는 늘 한 창이라 모두 '여기서 연다'로 답한다.
import { deskApp } from '../platform.js';

const call = (cmd, args, more) => window.__TAURI__.core.invoke(cmd, args, more);
/** 이 창의 종류: doc | archive | media. 브라우저에서는 주소에 ?win=archive를 붙여 볼 수 있다 */
export let winKind = 'doc';
const wear = (k) => { winKind = k; if (k === 'doc') delete document.documentElement.dataset.win; else document.documentElement.dataset.win = k; };

/** 화면을 켤 때 한 번 → { kind, many, kinds, items, recover } | null */
export async function startWindow() {
  if (!deskApp()) { const k = new URLSearchParams(location.search).get('win'); if (['archive', 'media'].includes(k)) wear(k); return null; }
  const s = await call('window_start').catch((e) => { console.warn('창', e); return null; });
  if (s) wear(s.kind);
  return s;
}
/** 자리가 있는 파일들. 여기서 열면 true, 다른 창으로 보냈으면 false */
export const routePaths = (paths) => (deskApp() ? call('window_route', { paths }).catch(() => true) : true);
/** 이 앱의 창 머리글에 실을 수 있게 로마자 밖의 글자를 바꿔 적는다 */
export const headText = (v) => JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
/** 자리가 없는 내용. 다른 창의 것이면 그 창으로 건네고 false */
export async function routeBytes(bytes, name, opts = {}) {
  if (!deskApp() || await call('window_route', { paths: [], name }).catch(() => true)) return true;
  try { await call('window_give', bytes || new Uint8Array(), { headers: { 'x-what': headText({ name, none: !bytes, opts }) } }); return false; } catch (e) { console.warn('창으로 건네기', e); return true; }
}
export const takeBytes = async (id) => new Uint8Array(await call('window_take', { id }));
/** 홈과 새 탭은 문서 창의 것이다. 여기서 열면 true */
export const homeHere = async () => (deskApp() && winKind !== 'doc' ? call('window_home').catch(() => true) : true);
export const sendRules = (many, kinds) => { if (deskApp()) call('window_rules', { many, kinds }).catch(() => {}); };

let told = '';
/** 열어 둔 파일을 알린다. 같으면 다시 말하지 않는다 */
export function tellTabs(tabs, again = false) {
  if (!deskApp()) return;
  const now = { files: tabs.map((t) => t.path).filter(Boolean), empty: tabs.every((t) => t.kind === 'home') }, s = JSON.stringify(now);
  if (s === told && !again) return;
  told = s; call('window_tabs', now).catch(() => {});
}
/** 이 창에만 온 알림 */
export const onMine = (name, fn) => { if (deskApp()) window.__TAURI__.webviewWindow.getCurrentWebviewWindow().listen(name, (e) => fn(e.payload)); };
export const closeWindow = () => window.__TAURI__.window.getCurrentWindow().close();
