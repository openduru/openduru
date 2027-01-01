// 휠을 붙잡는 것은 꼭 필요할 때만 한다. 붙잡아 두면 브라우저가 우리 답을 기다렸다가 굴려서, 쪽을 그리는 동안 화면이 늦게 따라온다.
// 마우스 휠은 한 칸이 120의 배수다. Ctrl을 누르면 그때 붙잡는다. 터치패드는 오므리기가 예고 없이 Ctrl+휠로 오므로 늘 붙잡는다.

/** 마우스 휠로 그냥 굴리는 중인가(붙잡지 않아도 되는가). 화면 배율만큼 나눈 값으로 오는 일도 있다 */
export function isPlainMouse(e, k = globalThis.devicePixelRatio || 1) {
  const d = Math.abs(e.wheelDeltaY || 0), step = (n) => n >= 119 && Math.abs(n / 120 - Math.round(n / 120)) < 0.01;
  return !e.ctrlKey && !e.metaKey && !e.wheelDeltaX && (step(d) || step(d * k));
}

/** Ctrl+휠을 받는다. 마우스로 그냥 굴리는 동안에는 붙잡지 않는다. parts: [요소, 할 일]들. 할 일은 Ctrl(⌘)이 눌렸을 때만 불린다 */
export function holdCtrlWheel(parts, root = window) {
  let held = false;
  const runs = parts.map(([el, run]) => [el, (e) => { if (e.ctrlKey || e.metaKey) run(e); }]);
  const hold = (on) => {
    if (on === held) return; held = on;
    for (const [el, f] of runs) { if (on) el.addEventListener('wheel', f, { passive: false }); else el.removeEventListener('wheel', f); }
  };
  root.addEventListener('wheel', (e) => hold(!isPlainMouse(e)), { passive: true, capture: true });
  root.addEventListener('keydown', (e) => { if (e.key === 'Control' || e.key === 'Meta' || e.ctrlKey || e.metaKey) hold(true); }, true);
  hold(true);
}
