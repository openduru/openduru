// 발표 화면: 문서를 한 쪽씩 화면 가득 보여 준다. 그린 펜 자국은 문서에 남지 않는다.
import './present.css';

const INK = 'openduru.present';
const load = () => { try { return { move: 'fade', color: '#e11d48', ...JSON.parse(localStorage.getItem(INK) || '{}') }; } catch { return { move: 'fade', color: '#e11d48' }; } };

/** adapter: 뷰어와 같은 것, from: 처음 쪽, full(on): 창을 화면 가득 → 끝난 쪽 번호 */
export function present({ adapter, from = 0, full = async () => {}, notify = () => {} }) {
  if (document.querySelector('.ps')) return Promise.resolve(from);
  const look = load(), box = document.createElement('div'), before = document.activeElement, strokes = new Map();
  box.className = `ps ${look.move}`; box.tabIndex = -1; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '발표 화면');
  box.innerHTML = `<canvas class="ps-ink"></canvas><div class="ps-dot" hidden></div><div class="ps-cover" hidden></div>
    <div class="ps-bar"><button data-p="prev" title="앞 쪽 (←)" aria-label="앞 쪽">◀</button><output aria-live="polite"></output><button data-p="next" title="다음 쪽 (→, Space)" aria-label="다음 쪽">▶</button>
      <button data-p="laser"  title="레이저 포인터 (L)" aria-pressed="false">포인터</button><button data-p="pen" title="펜 (P)" aria-pressed="false">펜</button><input type="color" value="${/^#[0-9a-f]{6}$/i.test(look.color) ? look.color : '#e11d48'}" aria-label="펜 색"/><button data-p="wipe" title="이 쪽의 펜 자국 지우기 (E)">지우기</button>
      <button data-p="black" title="검은 화면 (B)">검게</button><button data-p="move" title="쪽을 넘기는 모양"></button><button data-p="end" title="끝내기 (Esc)">끝내기</button></div>`;
  const ink = box.querySelector('.ps-ink'), dot = box.querySelector('.ps-dot'), cover = box.querySelector('.ps-cover'), out = box.querySelector('output'), color = box.querySelector('input');
  const button = (p) => box.querySelector(`[data-p=${p}]`), MOVES = [['fade', '서서히'], ['slide', '밀기'], ['cut', '바로']];
  const name = () => { button('move').textContent = MOVES.find((m) => m[0] === look.move)?.[1] || '바로'; };
  let i = Math.max(0, Math.min(from, adapter.pageCount() - 1)), token = 0, page = null, mode = '', digits = '', idle = 0, drawing = null, finish;
  const done = new Promise((r) => { finish = r; }), after = adapter.afterPaint; adapter.afterPaint = null; // 발표하는 동안 커서를 그리지 않는다
  const keep = () => { try { localStorage.setItem(INK, JSON.stringify(look)); } catch { /* 기억하지 못해도 된다 */ } };
  const wake = () => { box.classList.remove('idle'); clearTimeout(idle); if (!mode) idle = setTimeout(() => box.classList.add('idle'), 2500); };

  async function show(n, dir = 0) {
    n = Math.max(0, Math.min(n, adapter.pageCount() - 1)); i = n;
    const mine = ++token, size = adapter.pageSize(n), k = Math.min(box.clientWidth / size.width, box.clientHeight / size.height), el = document.createElement('div');
    el.className = `ps-page${dir ? ' in' : ''}${dir < 0 ? ' back' : ''}`; el.style.width = `${size.width * k}px`; el.style.height = `${size.height * k}px`;
    out.textContent = `${n + 1} / ${adapter.pageCount()}`;
    el.style.visibility = 'hidden'; box.prepend(el);
    try { await adapter.renderPage(n, el, k * (window.devicePixelRatio || 1), () => mine !== token); } catch (e) { console.error('발표', e); if (mine === token) notify('이 쪽을 그리지 못했습니다.'); }
    if (mine !== token) { el.remove(); return; }
    el.style.visibility = '';
    const old = page; page = el; drawInk();
    if (old) { old.classList.add('out'); if (look.move === 'fade' && dir) { box.insertBefore(old, ink); setTimeout(() => old.remove(), 380); } else old.remove(); }
  }
  const step = (d) => { if (!cover.hidden) { cover.hidden = true; return; } let n = i + d; while (adapter.isHidden?.(n)) n += d; if (n < 0) return; if (n >= adapter.pageCount()) { blank('#000', '끝'); return; } show(n, d); };
  function blank(c, text = '') { if (text && !cover.hidden) { end(); return; } cover.hidden = !text && !cover.hidden; cover.style.cssText = `background:${c};display:${cover.hidden ? 'none' : 'grid'};place-items:center;color:#94a3b8;font-size:20px`; cover.textContent = text; cover.dataset.end = text ? '1' : ''; }
  function setMode(m) { mode = mode === m ? '' : m; for (const k of ['pen', 'laser']) { box.classList.toggle(k, mode === k); button(k).setAttribute('aria-pressed', String(mode === k)); } dot.hidden = mode !== 'laser'; wake(); }
  // 자국은 쪽 크기에 대한 비율로 기억해 화면 크기가 바뀌어도 그 자리에 있다
  function drawInk() {
    const d = window.devicePixelRatio || 1; ink.width = box.clientWidth * d; ink.height = box.clientHeight * d;
    const g = ink.getContext('2d'); g.scale(d, d); g.lineCap = g.lineJoin = 'round'; if (!page) return;
    const r = page.getBoundingClientRect();
    for (const s of strokes.get(i) || []) { g.strokeStyle = s.c; g.lineWidth = Math.max(2, r.height / 260); g.beginPath(); s.at.forEach(([x, y], k) => (k ? g.lineTo : g.moveTo).call(g, r.left + x * r.width, r.top + y * r.height)); if (s.at.length === 1) g.lineTo(r.left + s.at[0][0] * r.width + 0.1, r.top + s.at[0][1] * r.height); g.stroke(); }
  }
  const spot = (e) => { const r = page.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  ink.addEventListener('pointerdown', (e) => { if (mode !== 'pen' || e.button) return; ink.setPointerCapture(e.pointerId); drawing = { c: color.value, at: [spot(e)] }; if (!strokes.has(i)) strokes.set(i, []); strokes.get(i).push(drawing); drawInk(); });
  ink.addEventListener('pointermove', (e) => { if (drawing) { for (const x of e.getCoalescedEvents?.() || [e]) drawing.at.push(spot(x)); drawInk(); } });
  for (const t of ['pointerup', 'pointercancel']) ink.addEventListener(t, () => { drawing = null; });
  box.addEventListener('pointermove', (e) => { if (mode === 'laser') { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px`; } wake(); });
  box.addEventListener('click', (e) => {
    const p = e.target.closest('[data-p]')?.dataset.p;
    if (p) act(p); else if (!e.target.closest('.ps-bar') && mode !== 'pen') { if (cover.dataset.end && !cover.hidden) end(); else step(1); }
  });
  box.addEventListener('contextmenu', (e) => { e.preventDefault(); if (mode !== 'pen') step(-1); });
  box.addEventListener('wheel', (() => { let last = 0; return (e) => { e.preventDefault(); if (e.ctrlKey || Date.now() - last < 250) return; last = Date.now(); step(e.deltaY > 0 ? 1 : -1); }; })(), { passive: false });
  color.addEventListener('change', () => { look.color = color.value; keep(); if (mode !== 'pen') setMode('pen'); box.focus(); });
  function act(p) {
    if (p === 'prev') step(-1); else if (p === 'next') step(1); else if (p === 'end') end(); else if (p === 'pen' || p === 'laser') setMode(p); else if (p === 'black') blank('#000');
    else if (p === 'wipe') { strokes.delete(i); drawInk(); }
    else if (p === 'move') { look.move = MOVES[(MOVES.findIndex((m) => m[0] === look.move) + 1) % MOVES.length][0]; for (const [m] of MOVES) box.classList.toggle(m, look.move === m); name(); keep(); }
    if (p !== 'end') box.focus();
  }
  const KEY = { KeyP: 'pen', KeyL: 'laser', KeyE: 'wipe', KeyB: 'black' };
  function onKey(e) {
    if (e.target.closest?.('.ps-bar') && ['Enter', ' ', 'Tab'].includes(e.key)) { e.stopPropagation(); return; } // 단추 누르기
    e.stopPropagation(); if (e.key !== 'F5' || !e.isTrusted) e.preventDefault();
    if (e.key === 'Escape') { if (mode) setMode(mode); else end(); return; }
    if (/^(?:Digit|Numpad)\d$/.test(e.code) && !e.shiftKey) { digits = (digits + e.code.at(-1)).slice(-5); return; }
    if (e.key === 'Enter' && digits) { const n = Number(digits) - 1; digits = ''; cover.hidden = true; if (n >= 0 && n < adapter.pageCount()) show(n, Math.sign(n - i)); return; }
    digits = '';
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { if (cover.dataset.end && !cover.hidden) end(); else step(1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) step(-1);
    else if (e.key === 'Home') show(0, -1); else if (e.key === 'End') show(adapter.pageCount() - 1, 1);
    else if (e.code === 'KeyW') blank('#fff'); else if (KEY[e.code]) act(KEY[e.code]);
  }
  const resize = () => show(i);
  function end() {
    token++; clearTimeout(idle); window.removeEventListener('resize', resize); window.removeEventListener('keydown', onKey, true); document.removeEventListener('fullscreenchange', left);
    adapter.afterPaint = after; box.remove(); full(false); before?.focus?.({ preventScroll: true }); finish(i);
  }
  const left = () => { if (!document.fullscreenElement) end(); }; // 웹에서 Esc로 화면 가득 보기를 끝냄
  document.body.append(box); name(); box.focus(); window.addEventListener('keydown', onKey, true);
  full(true).then(() => { document.addEventListener('fullscreenchange', left); }).catch(() => {}).finally(() => { window.addEventListener('resize', resize); show(i); wake(); });
  return done;
}
