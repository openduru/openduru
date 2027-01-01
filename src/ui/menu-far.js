// 메뉴가 앱 창보다 크면 창 밖까지 펼친다(윈도우 앱, src-tauri/src/pop.rs). 메뉴 창에는 이름만 보내고, 고른 일은 여기서 한다.
const T = window.__TAURI__, me = T.webviewWindow.getCurrentWebviewWindow(), pop = `pop-${me.label}`;
let ready = null, tellReady = null, now = null, ids = 0;
me.listen('pop-menu', ({ payload: p }) => {
  if (p.do === 'ready') tellReady?.(); else if (p.do === 'done' && now?.id === p.id) { const { fns, run, back } = now; now = null; back(); const f = fns[p.hit]; if (p.hit != null) { if (typeof f === 'function') f(); else run(f); } }
});
/** 창을 만들어 두고 자리를 맞춘다 → 메뉴 창 안의 자리 */
async function spot(x, y) {
  const k = devicePixelRatio || 1, s = await T.core.invoke('pop_menu', { x: Math.round(x * k), y: Math.round(y * k) });
  if (s.fresh) ready = Promise.race([new Promise((ok) => { tellReady = ok; }), new Promise((ok) => { setTimeout(ok, 4000); })]);
  await ready; return s;
}
/** 처음 여는 메뉴가 늦지 않게 미리 만든다 */
export const warmMenu = () => (ready ? null : spot(0, 0).catch((e) => console.warn('메뉴', e)));
export async function farMenu(items, x, y, { run, back }) {
  const fns = [], id = ++ids, flat = (l) => l.map((i) => i && [fns.push(i[0]) - 1, i[1], i[2] || '', i[3] || '', !!i[4], i[5] ? flat(i[5]) : null]);
  const list = flat(items), { x: px, y: py } = await spot(x, y); now = { id, fns, run, back };
  const { theme, win = '' } = document.documentElement.dataset;
  await T.event.emitTo(pop, 'pop-menu', { id, items: list, x: px, y: py, look: { theme, win } });
}
