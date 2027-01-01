// 도구 모음이 창보다 길면 오른쪽 묶음부터 단추 하나로 접는다. 누르면 그 묶음이 아래로 펼쳐진다.
import { icon } from './icons.js';

const groupsOf = (panel) => [...panel.children].filter((g) => g.classList.contains('rb-group'));
const over = (panel) => panel.scrollWidth > panel.clientWidth + 1;

function moreButton(group) {
  let b = group.querySelector(':scope > .rb-more');
  if (b) return b;
  const name = group.querySelector('.rb-label').textContent, first = group.querySelector('[data-icon]');
  b = document.createElement('button');
  b.className = 'rb-big rb-more';
  b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', 'false');
  b.title = `${name}`;
  b.innerHTML = `${icon(first?.dataset.icon || 'more', 24)}<span>${name} ▾</span>`;
  group.prepend(b);
  return b;
}

export function setupRibbonFold(panels) {
  let open = null;
  const close = (focus) => {
    if (!open) return;
    const g = open; open = null;
    g.classList.remove('open');
    const b = g.querySelector(':scope > .rb-more'); b.setAttribute('aria-expanded', 'false');
    if (focus) b.focus();
  };
  const show = (g) => {
    close(); open = g; g.classList.add('open');
    const b = g.querySelector(':scope > .rb-more'), box = g.querySelector('.rb-items'), r = b.getBoundingClientRect();
    b.setAttribute('aria-expanded', 'true');
    box.style.left = `${Math.max(4, Math.min(r.left, innerWidth - box.offsetWidth - 4))}px`;
    box.style.top = `${r.bottom + 4}px`;
  };
  const fit = (panel) => {
    if (panel.hidden || !panel.clientWidth) return;
    if (open && panel.contains(open)) close();
    const gs = groupsOf(panel);
    for (const g of gs) g.classList.remove('folded');
    if (!over(panel)) return;
    for (let k = gs.length - 1; k >= 0 && over(panel); k--) {
      if (gs[k].querySelectorAll('button').length < 2) continue; // 단추 하나짜리는 접어도 줄지 않는다
      moreButton(gs[k]); gs[k].classList.add('folded');
    }
  };
  const watch = new ResizeObserver((list) => { for (const e of list) fit(e.target); });
  for (const p of panels) {
    watch.observe(p);
    p.addEventListener('click', (e) => {
      const b = e.target.closest('.rb-more');
      if (b) { e.stopPropagation(); if (open === b.parentElement) close(); else show(b.parentElement); return; }
      if (open?.contains(e.target) && e.target.closest('button')) setTimeout(close, 0);
    });
  }
  document.addEventListener('pointerdown', (e) => { if (open && !open.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } }, true);
  addEventListener('blur', () => close());
  /** 단추가 늘거나 줄었다 */
  return () => { for (const p of panels) fit(p); };
}
