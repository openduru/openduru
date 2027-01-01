// 떼어 낸 재생 목록 창(playlist.html). 목록과 재생은 영상 창(deck.js)이 맡고, 이 창은 보여 주고 누른 것을 알리기만 한다.
import '../style.css';
import './view.css';
import { setupList, WHERE } from './list.js';

const T = window.__TAURI__, me = T.webviewWindow.getCurrentWebviewWindow(), owner = me.label.replace(/^list-/, ''), tell = (what, more = {}) => T.event.emitTo(owner, 'media-list', { do: what, ...more });
let theme = 'system'; try { theme = JSON.parse(localStorage.getItem('openduru.settings') || '{}').theme || theme; } catch { /* 처음 */ }
document.documentElement.dataset.theme = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';

const bare = /Windows/.test(navigator.userAgent); document.body.classList.toggle('bare', bare); // 윈도우에서는 창의 제목 줄 없이 목록만 띄운다
const side = document.querySelector('.omd-list'), ui = setupList(side, { go: (id) => tell('go', { id }), drop: (ids) => tell('drop', { ids }), add: () => tell('add'), toggle: () => tell('key', { key: ' ', code: 'Space' }), hide: () => tell('hide'), move: () => tell('move') }, { out: true, close: bare });
me.listen('media-list', ({ payload: p }) => { if (p.items) ui.draw(p.items, p.now); }).then(() => tell('ready'));
// 목록에서 쓰지 않는 글쇠는 영상 창의 재생 글쇠로
addEventListener('keydown', (e) => {
  if (ui.key(e)) { e.preventDefault(); return; }
  if (e.altKey || e.isComposing || /^(Tab|Enter)$/.test(e.key) || (e.key === ' ' && e.target.localName === 'button')) return;
  if (e.ctrlKey || e.metaKey || /^(Arrow|Page|Home|End|F\d+$| $)/.test(e.key)) e.preventDefault();
  tell('key', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
});
// 목록의 윗줄을 잡고 창을 옮긴다
side.addEventListener('pointerdown', (e) => { if (bare && !e.button && e.target.closest('.omd-top') && !e.target.closest('button')) me.startDragging().catch((x) => console.warn('창 옮기기', x)); });
addEventListener('contextmenu', (e) => e.preventDefault());
T.webview.getCurrentWebview().onDragDropEvent(({ payload: p }) => { side.classList.toggle('drop', p.type === 'enter' || p.type === 'over'); if (p.type === 'drop') tell('files', { paths: p.paths }); });
// 옮긴 자리와 크기를 기억한다
let timer = 0; const keep = () => { clearTimeout(timer); timer = setTimeout(async () => { try { const [p, s, k] = await Promise.all([me.outerPosition(), me.innerSize(), me.scaleFactor()]); if (p.x > -30000) localStorage.setItem(WHERE, JSON.stringify([p.x, p.y, Math.round(s.width / k), Math.round(s.height / k)])); } catch { /* 다음에는 처음 자리에 */ } }, 300); };
me.onMoved(keep); me.onResized(keep);
