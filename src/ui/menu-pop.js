// 앱 창보다 큰 메뉴를 그리는 비치는 창(menu.html). 앱 창(menu-far.js)이 준 것을 그리고, 고른 것의 번호만 돌려준다.
import '../style.css';
import '../edit/edit.css';
import { openMenu } from './menu.js';

const T = window.__TAURI__, me = T.webviewWindow.getCurrentWebviewWindow(), owner = me.label.replace(/^pop-/, ''), tell = (m) => T.event.emitTo(owner, 'pop-menu', m);
me.listen('pop-menu', async ({ payload: p }) => {
  Object.assign(document.documentElement.dataset, p.look);
  let hit = null; const k = devicePixelRatio || 1;
  openMenu(p.items, p.x / k, p.y / k, {
    run: (n) => { hit = n; },
    // 숨긴 뒤에 알린다. 먼저 알리면 고른 일이 연 창이 메뉴 창 아래에 깔린다
    gone: async () => { await me.hide(); tell({ do: 'done', id: p.id, hit }); },
  });
  await me.show(); await me.setFocus(); document.querySelector('.od-menu button:not(:disabled)')?.focus();
}).then(() => tell({ do: 'ready' }));
addEventListener('contextmenu', (e) => e.preventDefault());
