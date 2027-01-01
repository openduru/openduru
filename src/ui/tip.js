// 설명 풍선: data-tip이 붙은 작은 표시에 마우스를 올리거나, 그 표시가 든 줄을 글쇠로 고르면 바로 보여 준다.
let el = null, from = null;

export function hideTip() { el?.remove(); el = null; from = null; }

function show(mark) {
  if (from === mark) return;
  hideTip();
  from = mark;
  el = document.createElement('div');
  el.className = 'tip-pop';
  el.setAttribute('role', 'tooltip');
  el.textContent = mark.dataset.tip;
  document.body.appendChild(el);
  const a = mark.getBoundingClientRect(), b = el.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(a.left - 12, innerWidth - b.width - 8))}px`;
  el.style.top = `${a.bottom + b.height + 10 > innerHeight ? Math.max(8, a.top - b.height - 6) : a.bottom + 6}px`;
}

export function setupTips() {
  document.addEventListener('pointerover', (e) => { const m = e.target.closest?.('[data-tip]'); if (m) show(m); else hideTip(); });
  document.addEventListener('focusin', (e) => { const m = e.target.matches?.('[data-tip]') ? e.target : e.target.closest?.('[role="option"]')?.querySelector('[data-tip]'); if (m) show(m); else hideTip(); });
  document.addEventListener('focusout', hideTip);
  for (const k of ['pointerdown', 'keydown', 'scroll']) document.addEventListener(k, hideTip, true);
}
