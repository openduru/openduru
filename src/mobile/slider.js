// 문서 오른쪽의 막대와 맨 위로 단추. 넘기는 동안만 보인다. 막대를 잡고 끌면 '15/43'처럼 쪽 번호가 옆에 나온다.
// 끄는 동안에는 지나는 쪽을 모두 그리지 않고, 손이 잠깐 멈춘 곳만 그린다(viewer.skim).
import { icon } from '../ui/icons.js';

const TALL = 56; // 막대의 길이
/** 막대가 있을 자리(0~room). 넘길 것이 화면 하나보다 짧으면 null */
export const placeOf = ({ scrollTop, scrollHeight, clientHeight }) => (scrollHeight < clientHeight * 2 ? null : (Math.min(1, scrollTop / (scrollHeight - clientHeight)) * Math.max(0, clientHeight - TALL)));
/** 막대를 놓은 자리에 맞는 스크롤 */
export const scrollOf = (at, { scrollHeight, clientHeight }) => Math.max(0, Math.min(1, at / Math.max(1, clientHeight - TALL))) * (scrollHeight - clientHeight);

/** top: 맨 위로 단추도 둘까(태블릿은 PC 화면의 것을 쓴다) */
export function setupSlider(viewer, { top = true } = {}) {
  const box = viewer.scrollEl, bar = document.createElement('div'), up = document.createElement('button');
  bar.id = 'm-slide'; bar.hidden = true; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<b hidden></b><i></i>'; document.body.append(bar);
  const label = bar.querySelector('b');
  if (top) { up.id = 'm-top-go'; up.type = 'button'; up.hidden = true; up.setAttribute('aria-label', '맨 위로'); up.innerHTML = icon('top', 24); document.body.append(up); }
  let idle = 0, still = 0, grab = null;
  const hide = () => { if (grab) return; bar.hidden = up.hidden = true; };
  const count = () => { label.textContent = `${viewer.current + 1}/${viewer.pageEls.length}`; };
  const place = () => {
    const at = viewer.adapter ? placeOf(box) : null; if (at == null) { hide(); return false; }
    const r = box.getBoundingClientRect(); bar.style.top = `${r.top + at}px`; bar.style.right = `${innerWidth - r.right}px`; up.style.left = `${(r.left + r.right) / 2}px`; up.style.top = `${r.bottom - 68}px`; return true;
  };
  const show = () => {
    if (!place()) return;
    bar.hidden = false; if (top) up.hidden = !!grab || box.scrollTop < box.clientHeight;
    if (grab) count(); clearTimeout(idle); idle = setTimeout(hide, 1800);
  };
  let last = 0; // 자판이나 확대로 저절로 움직인 것이 아니라 넘긴 때만
  box.addEventListener('scroll', () => { if (Math.abs(box.scrollTop - last) < 2) return; last = box.scrollTop; show(); }, { passive: true });
  bar.addEventListener('pointerdown', (e) => {
    if (!place()) return; e.preventDefault(); bar.setPointerCapture?.(e.pointerId);
    grab = { from: e.clientY, at: placeOf(box) }; viewer.skim = true; bar.classList.add('on'); label.hidden = false; show();
  });
  const rest = () => { clearTimeout(still); viewer.skim = false; viewer.settle(); };
  bar.addEventListener('pointermove', (e) => {
    if (!grab) return; viewer.skim = true; box.scrollTo({ top: scrollOf(grab.at + e.clientY - grab.from, box), behavior: 'instant' });
    clearTimeout(still); still = setTimeout(rest, 90); show();
  });
  const drop = () => { if (!grab) return; grab = null; bar.classList.remove('on'); label.hidden = true; rest(); show(); };
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) bar.addEventListener(k, drop);
  up.addEventListener('click', () => { const far = box.scrollTop > box.clientHeight * 6; box.scrollTo({ top: 0, behavior: far ? 'instant' : 'smooth' }); hide(); });
  return { hide };
}
