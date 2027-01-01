// 옆으로 넘기는 도구 줄: 더 있는 쪽의 끝을 흐리게 해서 넘길 수 있음을 보인다(touch.css의 .m-edge)
export function edgeHint(el) {
  if (!el) return;
  const look = () => { const left = el.scrollLeft > 4, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4; el.classList.toggle('m-left', left); el.classList.toggle('m-right', right); };
  el.classList.add('m-edge'); el.addEventListener('scroll', look, { passive: true }); new ResizeObserver(look).observe(el); look();
}
