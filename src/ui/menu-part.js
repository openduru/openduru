// 설정 › 탐색기 메뉴: 오른쪽 단추 메뉴에 무엇을 보일지 고른다. 등록은 main.js의 applyShell이 한다.
import { archiveOptions, MENU_ITEMS } from '../archive/options.js';

/** 탐색기에 등록할 수 있는 곳(윈도우의 설치한 앱)인가 */
export const onWindowsApp = () => !!globalThis.window?.__TAURI__ && /Windows/.test(navigator.userAgent);
const pick = (get) => archiveOptions({ items: get('archive.items'), items07: get('archive.items07') }).items;
const places = [...new Set(MENU_ITEMS.map((i) => i[3]))];

export const menuPart = {
  html: () => `<div class="osp-item"><h4>메뉴에 보일 것</h4><div class="osm">${places.map((p) => `<fieldset><legend>${p}</legend>${MENU_ITEMS.filter((i) => i[3] === p).map(([id, t]) => `<label class="osp-check"><input type="checkbox" data-menu="${id}" /><span>${t}</span></label>`).join('')}</fieldset>`).join('')}</div></div>`,
  setup(sec, { get, set }) {
    sec.addEventListener('change', (e) => {
      if (!e.target.dataset.menu) return;
      const now = new Set(pick(get)); if (e.target.checked) now.add(e.target.dataset.menu); else now.delete(e.target.dataset.menu);
      set('archive.items07', true); set('archive.items', MENU_ITEMS.map((i) => i[0]).filter((x) => now.has(x)));
    });
  },
  refresh(sec, { get }) {
    const now = pick(get), on = get('archive.menu') !== false;
    for (const x of sec.querySelectorAll('[data-menu]')) { x.checked = now.includes(x.dataset.menu); x.disabled = !on; }
  },
  search(sec, q) { let n = 0; for (const l of sec.querySelectorAll('.osm label')) { const ok = !q || l.textContent.replace(/\s/g, '').toLowerCase().includes(q.replace(/\s/g, '').toLowerCase()); l.hidden = !ok; if (ok) n++; } sec.querySelector('.osm').closest('.osp-item').hidden = !n; return n; },
};
