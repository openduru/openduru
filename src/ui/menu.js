// 오른쪽 단추 메뉴와 단추 아래 메뉴. 한글 문서의 표·개체와 엑셀 시트가 함께 쓴다.
import { icon } from './icons.js';
import { keyText } from './key-text.js';
import { fits } from './menu-fit.js';

let closeMenu = null, shut = null, far = null; // shut: 방금 메뉴를 닫은 단추. far: 창보다 큰 메뉴를 창 밖에 여는 길
/** 창보다 큰 메뉴를 맡을 것을 정한다(menu-far.js) */
export const useFar = (f) => { far = f; };
/** 이름 끝의 (P)는 메뉴가 열려 있을 때 누르는 글쇠. 밑줄로 보인다 */
const named = (s) => s.replace(/\(([A-Z])\)/, '(<u>$1</u>)');
/** items: [명령, 이름, 글쇠, 그림, 흐리게, 아랫메뉴] 또는 null(가름선). 이름 앞 ✓는 지금 켜진 것
 * owner: 메뉴를 연 단추. 열려 있을 때 한 번 더 누르면 닫기만 한다. gone: 메뉴가 닫힌 뒤(고른 일은 이미 불렀다) */
export function openMenu(items, x, y, { run = () => {}, back = () => {}, owner = null, gone = null } = {}) {
  if (owner && shut === owner) { shut = null; return; }
  closeMenu?.();
  const open = []; // 열린 메뉴(아랫메뉴가 뒤)
  const away = (e) => {
    if (open.some((m) => m.contains(e.target))) return; closeMenu();
    if (owner?.contains(e.target)) { shut = owner; addEventListener('pointerup', () => setTimeout(() => { shut = null; }, 300), { once: true, capture: true }); } // 이어서 오는 click이 다시 열지 않게
  };
  const drop = (n) => { while (open.length > n) open.pop().remove(); };
  closeMenu = () => { document.removeEventListener('pointerdown', away, true); removeEventListener('blur', closeMenu); drop(0); closeMenu = null; if (gone) queueMicrotask(gone); };
  const show = (list, at0, depth) => {
    drop(depth);
    const el = document.createElement('div');
    el.className = 'od-menu';
    el.setAttribute('role', 'menu');
    el.innerHTML = list.map((i, k) => (i ? `<button type="button" role="menuitem" data-k="${k}" ${i[4] ? 'disabled' : ''} ${i[5] ? 'aria-haspopup="menu"' : ''}><span class="mi">${i[1].startsWith('✓') ? '✓' : i[3] ? icon(i[3], 18) : ''}</span><span>${named(i[1].replace(/^✓/, ''))}</span><kbd>${i[5] ? '›' : keyText(i[2] || '')}</kbd></button>` : '<hr />')).join('');
    document.body.appendChild(el);
    open.push(el);
    const r = el.getBoundingClientRect();
    if (!depth && far && !gone && !fits(list, { width: r.width, height: el.scrollHeight }, innerWidth, innerHeight)) { closeMenu(); far(items, x, y, { run, back }).catch((e) => { console.warn('메뉴', e); const f = far; far = null; openMenu(items, x, y, { run, back, owner }); far = f; }); return; }
    const p = at0.getBoundingClientRect?.();
    const left = p ? (p.right + r.width > innerWidth - 4 ? p.left - r.width + 2 : p.right - 2) : at0.x, top = p ? p.top - 5 : at0.y;
    el.style.left = `${Math.max(4, Math.min(left, innerWidth - r.width - 4))}px`;
    el.style.top = `${Math.max(4, top + r.height > innerHeight - 4 ? Math.max(4, Math.min(p ? innerHeight : top - r.height, innerHeight - r.height - 4)) : top)}px`;
    const act = (b) => {
      const i = b && list[b.dataset.k];
      if (!i || i[4]) return;
      if (i[5]) { show(i[5], b, depth + 1); return; }
      closeMenu(); back(); if (typeof i[0] === 'function') i[0](); else run(i[0]);
    };
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('click', (e) => act(e.target.closest('button')));
    el.addEventListener('pointerover', (e) => {
      const b = e.target.closest('button');
      if (!b || e.pointerType === 'touch' || b.contains(e.relatedTarget)) return;
      if (list[b.dataset.k][5] && !b.disabled) act(b); else { drop(depth + 1); b.focus(); }
    });
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const all = [...el.querySelectorAll('button:not(:disabled)')], now = document.activeElement;
      if (e.key === 'Escape' || e.key === 'Tab' || (e.key === 'ArrowLeft' && depth)) { e.preventDefault(); if (depth && e.key !== 'Tab') { drop(depth); at0.focus(); } else { closeMenu(); back(); } return; }
      if (e.key === 'ArrowRight' && now.getAttribute('aria-haspopup')) { e.preventDefault(); act(now); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(all.indexOf(now) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); return; }
      if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); all[e.key === 'Home' ? 0 : all.length - 1].focus(); return; }
      const letter = !e.ctrlKey && !e.altKey && /^Key([A-Z])$/.exec(e.code || '')?.[1]; // 한글 입력 상태에서도 글쇠 자리로
      const hit = letter && all.find((b) => list[b.dataset.k][1].includes(`(${letter})`));
      if (hit) { e.preventDefault(); hit.focus(); act(hit); }
    });
    el.querySelector('button:not(:disabled)')?.focus();
  };
  document.addEventListener('pointerdown', away, true);
  addEventListener('blur', closeMenu);
  show(items, { x, y }, 0);
}
