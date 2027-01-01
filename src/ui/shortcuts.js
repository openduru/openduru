// 단축키 창의 내용: 묶음별 목록과 찾기 칸.
import './shortcuts.css';
import { SHORTCUTS } from './keys.js';
import { keyText } from './key-text.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** 글쇠를 낱개로: "Alt+N · F12" → 글쇠 두 개 */
const keyCaps = (s) => keyText(s).split(' · ').map((k) => `<kbd>${esc(k)}</kbd>`).join('');

export function shortcutsHtml() {
  return `<div class="odk-find"><input type="search" placeholder="기능이나 글쇠 찾기 (예: 표, ${keyText('Ctrl+K')})" aria-label="단축키 찾기" /><span aria-live="polite"></span></div>
    ${SHORTCUTS.map((g) => `<section class="odk-group"><h3>${esc(g.group)}</h3><dl>${g.items.filter(([k]) => keyText(k)).map(([k, what]) => `<div><dt>${keyCaps(k)}</dt><dd>${esc(what)}</dd></div>`).join('')}</dl></section>`).join('')}`;
}

const plain = (s) => s.toLowerCase().replace(/\s+/g, '');
export function setupShortcuts(box, { focus = true } = {}) {
  const q = box.querySelector('.odk-find input'), said = box.querySelector('.odk-find span');
  q.oninput = () => {
    const want = plain(keyText(q.value));
    let n = 0;
    for (const g of box.querySelectorAll('.odk-group')) {
      const all = plain(g.querySelector('h3').textContent).includes(want);
      let some = false;
      for (const row of g.querySelectorAll('dl > div')) { const on = !want || all || plain(row.textContent).includes(want); row.hidden = !on; if (on) { some = true; n++; } }
      g.hidden = !some;
    }
    said.textContent = want ? (n ? `${n}개` : '찾는 글쇠 없음') : '';
  };
  if (focus) q.focus();
}
