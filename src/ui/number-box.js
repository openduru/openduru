// 숫자 칸: [값 단위 ▾ | ▲▼]. 진짜 입력칸은 <input type="number"> 그대로라 폼과 글쇠, 화면 읽기 프로그램에서 그대로 쓰인다.
// 단추·화살표 글쇠·휠은 문서 한 곳에서 받는다(setupNumberBoxes). 창을 열 때마다 따로 이을 것이 없다.
// 값이 바뀌는 동안에는 input, 손을 떼면 change가 한 번 온다. 그래서 길게 눌러도 되돌리기는 한 번이다.

const attr = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== false && v !== '').map(([k, v]) => (v === true ? k : `${k}="${String(v).replace(/"/g, '&quot;')}"`)).join(' ');
const UP = '<svg viewBox="0 0 10 6" aria-hidden="true"><path d="m1.5 4.5 3.5-3 3.5 3"/></svg>', DOWN = '<svg viewBox="0 0 10 6" aria-hidden="true"><path d="m1.5 1.5 3.5 3 3.5-3"/></svg>';
const spin = (what = '') => `<span class="nb-spin"><button type="button" tabindex="-1" data-nb="1" aria-label="${what}늘리기">${UP}</button><button type="button" tabindex="-1" data-nb="-1" aria-label="${what}줄이기">${DOWN}</button></span>`;

/** 칸 안쪽(입력칸·단위·단추). input: 입력칸의 속성, list: 펼칠 값들, by: 한 번에 바뀌는 만큼(없으면 step) */
export const numberInner = (input, { unit = '', list = null, by = 0 } = {}) => `<input type="number" ${attr({ ...input, 'data-by': by || undefined, 'data-list': list?.join(',') })}/>${unit ? `<em>${unit}</em>` : ''}${list ? `<button type="button" class="nb-open" tabindex="-1" aria-label="목록 펼치기">${DOWN}</button>` : ''}${spin()}`;
export const numberBox = (input, opts = {}) => `<span class="nb ${opts.cls || ''}">${numberInner(input, opts)}</span>`;
/** 여러 칸을 한꺼번에 늘리고 줄이는 '모두' 단추. names: 칸 이름들 */
export const allSpin = (names) => `<span class="nb-all" data-names="${names.join(',')}"><span>모두</span><span class="nb">${spin('모두 ')}</span></span>`;

const usable = (i) => i && !i.disabled && !i.readOnly;
/** 한 칸 움직인 값(범위 안, 소수점 찌꺼기 없이) */
export function stepped(value, dir, { by = 1, min = -Infinity, max = Infinity } = {}) {
  const v = Number.isFinite(value) ? value : Number.isFinite(min) ? Math.max(min, 0) : 0;
  return Math.max(min, Math.min(max, Math.round((v + dir * by) * 1000) / 1000));
}
function bump(i, dir) {
  if (!usable(i)) return false;
  // 고른 글의 값이 서로 달라 빈 칸이면, 쓰는 쪽이 저마다 늘리고 줄일 수 있다
  if (i.value === '' && !i.dispatchEvent(new CustomEvent('nb-blank', { detail: dir, cancelable: true, bubbles: true }))) return false;
  const lim = (k, d) => (i[k] === '' ? d : Number(i[k]));
  const next = stepped(parseFloat(i.value), dir, { by: Number(i.dataset.by || i.step) || 1, min: lim('min', -Infinity), max: lim('max', Infinity) });
  const dp = /\.(\d+)$/.exec(i.value)?.[1].length || 0;
  const text = next.toFixed(Math.max(dp, /\.(\d+)$/.exec(String(next))?.[1].length || 0));
  if (Number(text) === parseFloat(i.value)) return false;
  i.value = text;
  i.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
const commit = (i) => i.dispatchEvent(new Event('change', { bubbles: true }));
// 화살표와 휠로 바꿀 때는 값을 알린 뒤에도 칸에 머문다(도구 줄은 값을 받으면 초점을 글로 돌려보낸다)
const commitStay = (i) => { commit(i); if (i.isConnected && !i.disabled && document.activeElement !== i) i.focus(); };

// ---------------- 펼치는 목록 ----------------
let pop = null;
export function closeNumberList() { if (!pop) return; pop.el.remove(); pop.input.removeAttribute('aria-expanded'); pop.input.removeAttribute('aria-activedescendant'); pop = null; }
function openList(input) {
  closeNumberList();
  if (!usable(input)) return;
  const vals = input.dataset.list.split(','), now = parseFloat(input.value);
  const el = document.createElement('ul');
  el.className = 'nb-list'; el.id = 'nb-list'; el.setAttribute('role', 'listbox');
  el.innerHTML = vals.map((v, k) => `<li role="option" id="nb-o${k}" data-v="${v}" aria-selected="${Number(v) === now}">${v}</li>`).join('');
  document.body.appendChild(el);
  const a = input.closest('.nb').getBoundingClientRect(), h = el.offsetHeight;
  el.style.minWidth = `${a.width}px`;
  el.style.left = `${Math.min(a.left, innerWidth - el.offsetWidth - 4)}px`;
  el.style.top = `${a.bottom + h + 4 > innerHeight && a.top > h ? a.top - h - 2 : a.bottom + 2}px`;
  el.style.maxHeight = `${Math.min(340, innerHeight - 16)}px`;
  pop = { el, input, at: -1 };
  input.setAttribute('aria-expanded', 'true');
  // 지금 값(없으면 가장 가까운 값)이 보이게
  let near = 0;
  if (Number.isFinite(now)) vals.forEach((v, k) => { if (Math.abs(v - now) < Math.abs(vals[near] - now)) near = k; });
  mark(near);
}
function mark(k) {
  const all = [...pop.el.children];
  pop.at = Math.max(0, Math.min(all.length - 1, k));
  all.forEach((x, i) => x.classList.toggle('on', i === pop.at));
  all[pop.at].scrollIntoView({ block: 'nearest' });
  pop.input.setAttribute('aria-activedescendant', `nb-o${pop.at}`);
}
function take(li) { const i = pop.input; closeNumberList(); i.value = li.dataset.v; i.dispatchEvent(new Event('input', { bubbles: true })); commit(i); i.focus(); i.select(); i.dispatchEvent(new Event('nb-take', { bubbles: true })); }

export function setupNumberBoxes() {
  const boxInput = (b) => b.closest('.nb').querySelector('input');
  const targets = (b) => { const all = b.closest('.nb-all'); return all ? all.dataset.names.split(',').map((n) => b.closest('form')?.elements[n]).filter(usable) : [boxInput(b)]; };
  let hold = null;
  const end = () => { if (!hold) return; clearTimeout(hold.timer); const h = hold; hold = null; for (const i of h.touched) commit(i); };
  document.addEventListener('pointerdown', (e) => {
    const li = e.target.closest?.('.nb-list li'), open = e.target.closest?.('.nb-open'), b = e.target.closest?.('[data-nb]');
    if (li) { e.preventDefault(); e.stopPropagation(); take(li); return; }
    if (pop && !pop.el.contains(e.target) && !(open && boxInput(open) === pop.input)) closeNumberList();
    if (e.button || !(open || b) || (open || b).disabled) return;
    e.preventDefault(); // 초점은 입력칸에 둔다
    if (open) { const i = boxInput(open); if (!usable(i)) return; i.focus(); if (pop) closeNumberList(); else openList(i); return; }
    const list = targets(b), touched = new Set();
    if (!list.length) return;
    if (!b.closest('.nb-all')) list[0]?.focus();
    const go = () => { let any = false; for (const i of list) if (bump(i, Number(b.dataset.nb))) { touched.add(i); any = true; } return any; };
    end();
    hold = { touched, timer: 0 };
    const again = (ms) => { if (hold) hold.timer = setTimeout(() => { if (go()) again(60); }, ms); };
    if (go()) again(400);
  }, true);
  // 키보드·화면 읽기 프로그램이 누른 단추(포인터 없이 온 click)
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-nb]');
    if (!b || e.detail) return;
    for (const i of targets(b)) if (bump(i, Number(b.dataset.nb))) commit(i);
  });
  for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, end, true);
  addEventListener('blur', () => { end(); closeNumberList(); });
  addEventListener('resize', closeNumberList);

  let keyed = null;
  document.addEventListener('keydown', (e) => {
    const i = e.target;
    if (i.tagName !== 'INPUT' || i.type !== 'number' || !i.closest('.nb') || e.isComposing) return;
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (pop) {
      if (d) { eat(); mark(pop.at + d); return; }
      if (e.key === 'Enter') { eat(); take(pop.el.children[pop.at]); return; }
      if (e.key === 'Escape') { eat(); closeNumberList(); return; }
      closeNumberList();
      return;
    }
    if (e.key === 'ArrowDown' && e.altKey && i.dataset.list) { eat(); openList(i); return; }
    if (d && !e.ctrlKey && !e.altKey && !e.metaKey) { eat(); if (bump(i, -d)) keyed = i; }
  }, true);
  document.addEventListener('keyup', (e) => { if (keyed && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { const i = keyed; keyed = null; commitStay(i); } }, true);
  document.addEventListener('focusout', (e) => {
    if (keyed && keyed === e.target) { keyed = null; commit(e.target); }
    if (pop && pop.input === e.target) closeNumberList();
  }, true);
  let wheeled = 0;
  const roll = (e) => {
    const i = document.activeElement;
    if (i?.type !== 'number' || !i.closest('.nb')?.contains(e.target) || !e.deltaY || e.ctrlKey) return;
    e.preventDefault();
    if (bump(i, e.deltaY < 0 ? 1 : -1)) { clearTimeout(wheeled); wheeled = setTimeout(() => commitStay(i), 300); }
  };
  // 숫자 칸에 커서가 있을 때만 휠을 붙잡는다(늘 붙잡으면 문서가 늦게 굴러간다)
  const grip = () => { document.removeEventListener('wheel', roll, true); if (document.activeElement?.type === 'number') document.addEventListener('wheel', roll, { passive: false, capture: true }); };
  document.addEventListener('focusin', grip, true); document.addEventListener('focusout', () => queueMicrotask(grip), true); grip();
}
