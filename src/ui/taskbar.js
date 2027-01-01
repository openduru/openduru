// 작업 표시줄(맥은 독)의 앱 그림에 얼마나 했는지 보인다. 컴퓨터의 앱에서만.
let last = -1;
/** frac: 0~1, null이면 지운다 */
export function taskbar(frac) {
  const now = frac == null ? -1 : Math.max(1, Math.min(100, Math.round(frac * 100))); if (now === last) return; last = now;
  try { window.__TAURI__?.window?.getCurrentWindow?.().setProgressBar?.(now < 0 ? { status: 'none' } : { status: 'normal', progress: now })?.catch?.(() => {}); } catch { /* 웹, 휴대폰 */ }
}
