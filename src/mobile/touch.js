// 손가락으로 보기·고치기: 두 손가락 확대, 두 번 두드려 확대, 한 번 두드리기, 길게 눌러 낱말 고르기.
// 편집기는 마우스에 맞춰져 있어, 손가락이 닿자마자 커서를 옮기면 문서를 넘길 때마다 커서가 튄다.
// 그래서 손가락 포인터는 여기서 받아 두고, 두드리거나 길게 누른 것만 마우스로 바꿔 편집기에 준다.
//
// 두드리면 브라우저가 뒤이어 마우스 누르기(mousedown)를 흉내 내 보내는데, 그것이 글 치는 칸의 초점을 문서로 옮겨
// 자판이 내려가고 글이 안 쳐졌다(베타 1의 '고치기가 안 돼요'). 고칠 때는 touchend를 막아 흉내를 보내지 않게 한다.
import { MOST, shift, zoomLabel } from './zoom.js';

const SLOP = 10, HOLD = 450, DOUBLE = 280;

/**
 * floor(): 두 손가락으로 줄일 수 있는 가장 작은 배율. onPress(): 고치는 문서를 두드려 커서를 옮긴 뒤.
 * how(e): 이 손가락을 어떻게 다룰까 → 'edit'(두드리면 커서) | 'view' | 'look'(view와 같지만 문서도 함께 받음: PDF의 표시) | 'raw'(그리기·개체 끌기처럼 손가락을 그대로 넘기고 문서는 넘기지 않음) | 'pass'(그대로 넘김)
 */
export function setupTouch({ viewer, editing, onTap, onZoom, onPress = () => {}, floor = () => 0.25, how = () => (editing() ? 'edit' : 'view') }) {
  const box = viewer.scrollEl, pages = viewer.pagesEl;
  const label = zoomLabel(box);
  let flow = 'view', eat = false; // 지금 손가락을 다루는 방법, 뒤이은 마우스 흉내를 막을까
  const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  const gap = (t) => Math.max(1, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY));

  // ---------------- 두 손가락 확대 ----------------
  // 손가락이 닿은 그림이 그 사이 새 그림으로 바뀌면, 손가락 신호는 화면에서 떨어져 나간 옛 그림에만 간다. 그러면 확대가 끝난 줄 모르고
  // 쪽이 밀려난 채로 멈춰 화면이 하얗게 빈다. 그래서 닿은 곳에도 귀를 대 두고, 떨어져 나간 뒤에만 듣는다
  const heard = new WeakSet(), follow = (t) => {
    if (!t || t === box || heard.has(t)) return; heard.add(t); const lost = (f) => (e) => { if (!t.isConnected) f(e); };
    t.addEventListener('touchmove', lost((e) => movePinch(e)), { passive: false }); for (const k of ['touchend', 'touchcancel']) t.addEventListener(k, lost((e) => endPinch(e)));
  };
  const level = () => { pages.style.transform = ''; pages.style.transformOrigin = ''; };
  let pinch = null;
  box.addEventListener('touchstart', (e) => {
    if (pinch) { pinch = null; level(); label(viewer.scale); } // 끝을 듣지 못한 앞의 확대
    if (e.touches.length !== 2 || !viewer.adapter) return;
    e.preventDefault(); cancel(); for (const t of e.touches) follow(t.target);
    const m = mid(e.touches), r = pages.getBoundingClientRect(), view = box.getBoundingClientRect(), css = getComputedStyle(pages), pad = (side) => parseFloat(css[`padding${side}`]) || 0;
    // 쪽들이 놓인 곳(바깥 여백을 뺀 것). 나란히 놓은 쪽은 그 묶음
    const half = (viewer.cols > 1 ? r.width - pad('Left') - pad('Right') : viewer.pageWidth) / 2, c = (r.left + r.right) / 2, first = viewer.pageEls[0], end = viewer.pageEls[viewer.pageEls.length - 1];
    pinch = {
      from: gap(e.touches), m, k: 1, move: { x: 0, y: 0 }, base: viewer.scale, low: Math.min(floor(), viewer.scale),
      x: { from: c - half, to: c + half, lo: view.left, hi: view.left + box.clientWidth, m: m.x, pad: [pad('Left'), pad('Right')], snug: viewer.cols === 1 },
      y: { from: first ? first.getBoundingClientRect().top : r.top, to: end ? end.getBoundingClientRect().bottom : r.bottom, lo: view.top, hi: view.top + box.clientHeight, m: m.y, pad: [pad('Top'), pad('Bottom')] },
    };
    pages.style.transformOrigin = `${m.x - r.left}px ${m.y - r.top}px`;
  }, { passive: false });
  const movePinch = (e) => {
    if (!pinch) return;
    e.preventDefault();
    if (e.touches.length < 2) return;
    const p = pinch, now = mid(e.touches), k = Math.max(p.low, Math.min(MOST, p.base * (gap(e.touches) / p.from))) / p.base;
    p.k = k; p.move = { x: shift({ ...p.x, k, d: now.x - p.m.x }), y: shift({ ...p.y, k, d: now.y - p.m.y }) };
    pages.style.transform = `translate(${p.move.x}px, ${p.move.y}px) scale(${k})`;
    label(p.base * k, true);
  };
  box.addEventListener('touchmove', movePinch, { passive: false });
  const endPinch = (e) => {
    if (!pinch || e.touches.length > 1) return;
    const { k, m, move, base } = pinch; pinch = null;
    level();
    if (Math.abs(k - 1) > 0.004) onZoom(base * k, { ...m, toX: m.x + move.x, toY: m.y + move.y }); else box.scrollBy({ left: -move.x, top: -move.y, behavior: 'instant' });
    label(viewer.scale);
  };
  box.addEventListener('touchend', endPinch);
  box.addEventListener('touchcancel', endPinch);

  // ---------------- 두드리기, 길게 누르기 ----------------
  let down = null, last = { t: 0, x: 0, y: 0 }, later = 0;
  const cancel = () => { if (down) clearTimeout(down.hold); down = null; };
  /** 편집기에 마우스로 누른 것처럼 준다 */
  const press = (x, y, times = 1, shiftKey = false) => {
    const t = document.elementFromPoint(x, y);
    if (!t || !pages.contains(t)) return;
    for (let i = 0; i < times; i++) for (const type of ['pointerdown', 'pointerup']) {
      t.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerdown' ? 1 : 0, pointerType: 'mouse', pointerId: 1, isPrimary: true, shiftKey }));
    }
  };
  const mine = (e) => e.isTrusted && e.pointerType === 'touch';
  const hide = (e) => { if (flow !== 'look') e.stopImmediatePropagation(); };
  box.addEventListener('pointerdown', (e) => {
    if (!mine(e)) return;
    if (e.isPrimary) { flow = e.target.closest?.('button, input, textarea, select, a, [contenteditable]') ? 'pass' : how(e); eat = false; }
    if (flow === 'raw' || flow === 'pass') return;
    hide(e);
    cancel();
    if (!e.isPrimary || pinch) return;
    down = { x: e.clientX, y: e.clientY, t: e.timeStamp, picked: false };
    down.hold = setTimeout(() => { // 길게 누르면 낱말을 고르고, 그대로 끌면 넓힌다
      if (!down || !editing()) return;
      down.picked = true; press(down.x, down.y, 2);
    }, HOLD);
  }, true);
  box.addEventListener('pointermove', (e) => {
    if (!mine(e) || flow === 'raw' || flow === 'pass') return;
    hide(e);
    if (!down) return;
    if (down.picked) { press(e.clientX, e.clientY, 1, true); return; }
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > SLOP) cancel();
  }, true);
  // 고르는 동안에는 문서를 넘기지 않는다
  box.addEventListener('touchmove', (e) => { if (down?.picked) e.preventDefault(); }, { passive: false });
  box.addEventListener('pointercancel', (e) => { if (mine(e) && flow !== 'raw' && flow !== 'pass') { hide(e); cancel(); } }, true);
  box.addEventListener('pointerup', (e) => {
    if (!mine(e) || flow === 'raw' || flow === 'pass') return;
    hide(e);
    const d = down; cancel();
    if (!d) return;
    if (editing()) eat = true;
    if (d.picked) { onPress(); return; }
    const x = e.clientX, y = e.clientY, again = e.timeStamp - last.t < DOUBLE && Math.hypot(x - last.x, y - last.y) < 30;
    last = { t: again ? 0 : e.timeStamp, x, y };
    if (editing()) { press(x, y, 1); onPress(); return; } // 이어 두드리면 편집기가 스스로 낱말을 고른다
    clearTimeout(later);
    if (again) { const was = viewer.scale; onTap('double', x, y); if (viewer.scale !== was) label(viewer.scale); return; }
    later = setTimeout(() => onTap('single', x, y), DOUBLE); // 두 번 두드리기인지 보고 나서
  }, true);
  box.addEventListener('touchstart', (e) => { if (flow === 'raw' && e.touches.length === 1) e.preventDefault(); }, { passive: false });
  box.addEventListener('touchend', (e) => { if (eat && e.cancelable) e.preventDefault(); if (!e.touches.length) eat = false; }, { passive: false });
  box.addEventListener('contextmenu', (e) => { if (editing()) e.preventDefault(); }); // 볼 때는 PDF 글을 길게 눌러 복사할 수 있다
}

/** 편집기를 손가락에 맞춘다: 표의 선은 잡지 않고, 개체의 손잡이는 넓게 잡는다. 펜이나 마우스를 대면 원래대로 */
export function fingerOn(editor) {
  const set = (on) => { editor.finger = on; editor.objects.reach = on ? 2.4 : 1; };
  set(true);
  window.addEventListener('pointerdown', (e) => { if (e.isTrusted) set(e.pointerType === 'touch'); }, true);
}
/** 고치는 문서에 댄 손가락: 그리는 중이거나 고른 개체 위면 그대로 넘겨 그리기·옮기기·크기 바꾸기가 되게 한다 */
export function editHow(editor, e, pages) {
  if (!editor?.enabled) return 'view';
  if (pages.classList.contains('od-draw')) return 'raw';
  for (const b of pages.querySelectorAll('.od-tblbox')) { const r = b.getBoundingClientRect(), m = 22; if (e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m) return 'raw'; }
  return 'edit';
}
