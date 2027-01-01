// 고른 글을 손가락으로 다루기: 양 끝의 손잡이를 끌어 넓히거나 줄이고, 위에 뜨는 단추로 복사한다(휴대폰과 태블릿).
const DO = [['cut', '오려 두기'], ['copy', '복사'], ['paste', '붙이기'], ['erase', '지우기'], ['all', '모두 선택']];

export function setupPick(editor, viewer) {
  const box = viewer.scrollEl, bar = document.createElement('div'), ends = [0, 1].map((n) => { const d = document.createElement('div'); d.className = `m-end ${n ? 'last' : 'first'}`; d.setAttribute('aria-hidden', 'true'); d.hidden = true; return d; });
  bar.id = 'm-pick'; bar.hidden = true; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', '고른 글');
  for (const [id, label] of DO) { const b = document.createElement('button'); b.type = 'button'; b.dataset.pick = id; b.textContent = label; bar.append(b); }
  document.body.append(...ends, bar);

  let drag = null, frame = 0;
  /** 문서의 한 자리가 화면의 어디인가 */
  const spot = (p) => {
    const r = editor.ops?.rect(p), el = r && viewer.pageEls[r.pageIndex], size = el && editor.adapter.pageSize(r.pageIndex);
    if (!size) return null;
    const b = el.getBoundingClientRect(), k = b.width / size.width;
    return { x: b.left + r.x * k, top: b.top + r.y * k, bottom: b.top + (r.y + r.height) * k };
  };
  const paint = () => {
    frame = 0;
    const sel = editor.enabled && editor.finger ? editor.selection() : null, at = sel?.map(spot), v = box.getBoundingClientRect();
    if (!at?.[0] || !at[1]) { bar.hidden = true; for (const e of ends) e.hidden = true; return; }
    at.forEach((p, n) => { const e = ends[n]; e.hidden = p.bottom < v.top || p.bottom > v.bottom || p.x < v.left - 1 || p.x > v.right + 1; e.style.left = `${p.x}px`; e.style.top = `${p.bottom}px`; });
    bar.hidden = !!drag || at[1].bottom < v.top || at[0].top > v.bottom;
    if (bar.hidden) return;
    // 고른 글 위에, 자리가 없으면 손잡이 아래에
    const h = bar.offsetHeight, w = bar.offsetWidth, up = at[0].top - h - 10, down = at[1].bottom + 34;
    bar.style.top = `${up >= v.top + 4 ? up : Math.min(down, v.bottom - h - 4)}px`;
    bar.style.left = `${Math.max(v.left + 8, Math.min(v.right - w - 8, (at[0].x + at[1].x) / 2 - w / 2))}px`;
  };
  const soon = () => { frame ||= requestAnimationFrame(paint); };
  const old = editor.onState; editor.onState = (s) => { old(s); soon(); };
  box.addEventListener('scroll', soon, { passive: true }); window.addEventListener('resize', soon);
  // 두 손가락으로 확대하는 동안에는 숨겼다가, 놓은 뒤에 새 자리에 보인다
  box.addEventListener('touchstart', (e) => { if (e.touches.length > 1) { bar.hidden = true; for (const x of ends) x.hidden = true; } }, { passive: true });
  box.addEventListener('touchend', () => { soon(); setTimeout(soon, 60); }, { passive: true });

  const hold = (e) => e.preventDefault(); // 단추를 눌러도 글 치던 칸의 초점을 잃지 않게
  for (const type of ['pointerdown', 'mousedown']) bar.addEventListener(type, hold);
  bar.addEventListener('click', (e) => {
    const id = e.target.closest('[data-pick]')?.dataset.pick;
    if (id === 'all') editor.selectAll();
    else if (id === 'erase') editor.ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true, cancelable: true }));
    else if (id) editor.clipboard(id);
    soon();
  });

  ends.forEach((el, n) => {
    el.addEventListener('pointerdown', (e) => {
      const sel = editor.selection(), at = sel && spot(sel[n]); if (!at) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      editor.anchor = sel[1 - n]; editor.caret = sel[n];
      drag = { dx: at.x - e.clientX, dy: (at.top + at.bottom) / 2 - e.clientY }; soon();
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const v = box.getBoundingClientRect(), y = e.clientY + drag.dy;
      if (y > v.bottom - 28) box.scrollTop += 10; else if (y < v.top + 28) box.scrollTop -= 10;
      for (const x of ends) x.style.pointerEvents = 'none'; // 손잡이 밑의 글을 찾는다
      const p = editor.pointAt(Math.max(v.left + 1, Math.min(v.right - 1, e.clientX + drag.dx)), Math.max(v.top + 1, Math.min(v.bottom - 1, y)));
      for (const x of ends) x.style.pointerEvents = '';
      const a = editor.anchor;
      if (!p || JSON.stringify(p) === JSON.stringify(a) || JSON.stringify(p) === JSON.stringify(editor.caret)) return; // 한 글자는 남긴다
      editor.caret = p; editor.paint(false); soon();
    });
    for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, () => { drag = null; editor.focus(); soon(); });
  });
  return paint;
}
