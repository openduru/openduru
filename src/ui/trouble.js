// '오류 로그'에 담을 글. 오류가 난 자리(함수와 줄)만 적는다. 오류의 글에는 파일 이름이나 내용이 섞일 수 있어 담지 않는다.
// 켜 둔 동안만 메모리에 들고 있고, 저장하지도 보내지도 않는다. 사용자가 복사하거나 '보내기'를 눌러야 나간다.
import { APP_NAME } from '../app-name.js';

const MOST = 12, list = [];
/** 오류가 난 자리: 줄마다 '함수 파일:줄:칸' 셋까지. 주소의 앞(서버와 폴더)과 물음표 뒤는 뗀다 */
export function placesOf(stack) {
  const out = [];
  for (const l of String(stack || '').split('\n')) {
    const m = /^\s*(?:at\s+)?(?:(?:async\s+)?([\w$.#<>]+)[\s@]+)?\(?((?:https?|tauri|asset|file|blob|webkit-masked-url|wasm):[^\s()]*?):(\d+)(?::(\d+))?\)?$/.exec(l); if (!m) continue;
    const file = m[2].startsWith('file:') ? '' : m[2].replace(/[?#].*$/, '').split('/').pop().replace(/[^\w.-]/g, ''); out.push(`${m[1] ? `${m[1]} ` : ''}${file}:${m[3]}${m[4] ? `:${m[4]}` : ''}`); if (out.length === 3) break;
  }
  return out;
}
export function addTrouble(e, kind = '') {
  const name = /^[A-Za-z]{1,40}$/.test(e?.name || '') ? e.name : 'Error', where = placesOf(e?.stack), same = list.find((t) => t.name === name && t.kind === kind && t.where.join() === where.join());
  if (same) { same.n++; same.at = Date.now(); } else { list.push({ name, kind, where, n: 1, at: Date.now() }); if (list.length > MOST) list.shift(); }
}
export const troubles = () => list;

let watching = false;
/** 잡지 못한 오류와 console.error로 적은 오류를 모은다. kind(): 지금 보는 파일의 종류 */
export function watchTrouble(kind = () => '') {
  if (watching) return; watching = true;
  const add = (e) => { if (e instanceof Error) try { addTrouble(e, String(kind() || '')); } catch { /* 적지 못해도 앱은 그대로 */ } };
  addEventListener('error', (e) => add(e.error)); addEventListener('unhandledrejection', (e) => add(e.reason));
  const was = console.error; console.error = (...a) => { a.forEach(add); was.apply(console, a); };
}

/** about: 버전과 기기를 적은 줄들, panic: 앱(러스트)이 마지막으로 멈춘 자리 한 줄 '버전 때 파일:줄:칸' */
export function troubleText(about, panic = '') {
  const when = (t) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }), p = /^(\S+) (\d+) (.+?):(\d+):(\d+)\s*$/.exec(panic);
  return [`${APP_NAME} 오류 로그`, ...about.filter(Boolean), '', list.length ? '이번에 켠 뒤의 오류' : '이번에 켠 뒤의 오류 없음', ...list.map((t) => `${when(t.at)} · ${t.kind ? `${t.kind} · ` : ''}${t.name}${t.n > 1 ? ` (${t.n}번)` : ''}${t.where.length ? ` · ${t.where.join(' ← ')}` : ''}`),
    ...(p ? ['', '앱이 마지막으로 멈춘 자리', `${when(p[2] * 1000)} · ${p[1]} · ${p[3].split(/[\\/]/).pop()}:${p[4]}`] : [])].join('\n');
}
