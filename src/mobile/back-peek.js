// 가장자리를 쓸어 뒤로 가는 동안: 닫힐 것이 손가락을 따라 줄어들고, 어디로 가는지 작은 표시로 미리 보인다. 놓으면 간다.
const TO = { 메뉴: '메뉴 닫기', 창: '창 닫기', '아래 창': '창 닫기', 인쇄: '인쇄 닫기', 발표: '발표 끝내기', '화면 가득': '화면 가득 끝내기', 찾기: '찾기 닫기', 고치기: '고치기 끝내기', '압축 안의 폴더': '위 폴더', 문서: '홈', 탭: '탭 닫기', 'PDF 도구': '도구 끄기', '도구와 설정 화면': '홈' };
const last = (q) => [...document.querySelectorAll(q)].at(-1);
/** 줄어들 것. 메뉴와 찾기처럼 작은 것은 그대로 둔다 */
const moving = (name) => ({ 창: () => last('.odc-backdrop > *'), '아래 창': () => document.getElementById('m-sheet'), 인쇄: () => last('body > .pr'), 문서: () => document.getElementById('m-main'), '도구와 설정 화면': () => document.getElementById('m-main') })[name]?.();

/** top(): 지금 닫힐 것 { name } → peek(p 0~1, 왼쪽에서?). p가 -1이면 거둔다 */
export function backPeek(top) {
  let on = null, tip = null; const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const off = () => { if (on) { on.style.transform = on.style.borderRadius = on.style.transition = ''; on = null; } tip?.remove(); tip = null; };
  return (p, left = true) => {
    if (p < 0) { off(); return; }
    const l = top(); if (!l) return;
    if (!tip) {
      off(); tip = document.createElement('div'); tip.className = 'duru-back'; tip.setAttribute('aria-hidden', 'true'); tip.textContent = TO[l.name] || '뒤로'; (document.querySelector('dialog[open]') || document.body).append(tip);
      if (!calm()) on = moving(l.name) || null;
    }
    const k = Math.min(1, p * 1.6); tip.classList.toggle('right', !left); tip.style.opacity = k; tip.style.translate = `${(left ? -1 : 1) * (1 - k) * 24}px 0`;
    if (on) { on.style.transition = 'none'; on.style.transform = `translateX(${(left ? 1 : -1) * k * 14}px) scale(${1 - k * 0.07})`; on.style.borderRadius = `${k * 24}px`; }
  };
}
