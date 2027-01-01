// 선 고르기: 종류는 선 그림으로, 굵기는 숫자와 실제 굵기의 선으로 보여 준다.
// 값은 보이지 않게 겹쳐 둔 진짜 <select>가 갖는다. 그래서 폼과 글쇠, 화면 읽기 프로그램에서는 이름으로 고르는 보통 칸이다.

/** 선 번호와 이름(파일에 적히는 번호와 같다). 테두리와 밑줄에 쓴다 */
export const LINE_TYPES = [[0, '없음'], [1, '실선'], [2, '긴 점선'], [3, '점선'], [4, '일점쇄선'], [5, '이점쇄선'], [6, '긴 파선'], [7, '원형 점선'], [8, '이중 실선'], [9, '얇고 굵은 이중선'], [10, '굵고 얇은 이중선'], [11, '얇고 굵고 얇은 삼중선'], [12, '물결선'], [13, '물결 이중선']];
/** 물결이 없는 자리(취소선, 단·주석 구분선, 탭 채움, 도형) */
export const PLAIN_LINES = LINE_TYPES.filter(([v]) => v < 12);
export const LINE_WIDTHS = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1, 1.5, 2, 3, 4, 5];
const PX = 96 / 25.4;

const DASH = { 2: [6, 3], 3: [1.5, 2], 4: [8, 2.5, 1.5, 2.5], 5: [8, 2.5, 1.5, 2.5, 1.5, 2.5], 6: [12, 4] };
// 여러 줄 선: [가운데에서 떨어진 자리, 굵기] (전체 굵기에 대한 비율)
const MULTI = { 8: [[-1 / 3, 1 / 3], [1 / 3, 1 / 3]], 9: [[-0.4, 0.2], [0.2, 0.6]], 10: [[-0.2, 0.6], [0.4, 0.2]], 11: [[-0.42, 0.16], [0, 0.36], [0.42, 0.16]] };
const f = (n) => Math.round(n * 100) / 100;

/** 두 점을 잇는 선의 SVG. w: 전체 굵기(px) */
export function lineArt(type, w, [x1, y1, x2, y2], color = 'currentColor') {
  if (!type) return '';
  const len = Math.hypot(x2 - x1, y2 - y1) || 1, dx = (x2 - x1) / len, dy = (y2 - y1) / len;
  const at = (s, o) => `${f(x1 + dx * s - dy * o)} ${f(y1 + dy * s + dx * o)}`;
  const path = (d, width, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f(width)}" ${more}/>`;
  if (MULTI[type]) { const t = Math.max(w, type === 11 ? 6 : 4); return MULTI[type].map(([o, s]) => path(`M${at(0, o * t)}L${at(len, o * t)}`, Math.max(0.8, s * t))).join(''); }
  if (type >= 12) {
    const step = Math.max(3, w * 2), wave = (off) => { let d = `M${at(0, off)}`; for (let s = 0, up = 1; s < len; s += step, up = -up) d += `Q${at(Math.min(len, s + step / 2), off + up * step * 0.7)} ${at(Math.min(len, s + step), off)}`; return path(d, Math.max(0.9, w * 0.6)); };
    return type === 12 ? wave(0) : wave(-step * 0.45) + wave(step * 0.45);
  }
  const d = `M${at(0, 0)}L${at(len, 0)}`, k = Math.max(1, w / 1.6);
  if (type === 7) return path(d, Math.max(1.8, w), `stroke-linecap="round" stroke-dasharray="0 ${f(Math.max(1.8, w) * 2)}"`);
  return path(d, w, DASH[type] ? `stroke-dasharray="${DASH[type].map((n) => f(n * k)).join(' ')}"` : '');
}

const name = (list, v) => list.find(([k]) => String(k) === String(v))?.[1] ?? '';
const strip = (type, w, long = 96) => `<svg viewBox="0 0 ${long} 20" preserveAspectRatio="xMinYMid slice" aria-hidden="true">${lineArt(type, w, [0, 10, long, 10])}</svg>`;
/** 지금 고른 값의 그림. shift: 밑줄처럼 번호가 하나 작은 칸 */
function look(kind, v, text, shift = 0) {
  if (v === '' || v == null) return '';
  if (kind === 'width') return `<b>${LINE_WIDTHS[v]} mm</b>${strip(1, Math.max(0.6, LINE_WIDTHS[v] * PX), 80)}`;
  const type = Number(v) + shift;
  return type ? strip(type, type === 9 || type === 10 ? 5 : 1.6) : `<b>${text}</b>`;
}
const box = (kind, field, label, list, value, shift) => `<label class="hd-f">${label ? `<span>${label}</span>` : ''}<span class="lp" data-lp="${kind}" data-shift="${shift}"><span class="lp-now" aria-hidden="true">${look(kind, value, name(list, value), shift)}</span><select name="${field}" ${label ? '' : `aria-label="${kind === 'width' ? '선 굵기' : '선 종류'}"`}>${list.map(([v, t]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${t}</option>`).join('')}</select></span></label>`;
/** 선 종류 칸. list는 LINE_TYPES나 PLAIN_LINES에서 고른 것 */
export const lineType = (field, label, list, value) => box('type', field, label, list, value, 0);
/** 밑줄·취소선 모양 칸: 문서에 적히는 번호가 테두리 번호보다 하나 작다 */
export const underType = (field, label, list, value) => box('type', field, label, list.filter(([v]) => v).map(([v, t]) => [v - 1, t]), value, 1);
/** 선 굵기 칸. 값은 LINE_WIDTHS의 차례 */
export const lineWidth = (field, label, value) => box('width', field, label, LINE_WIDTHS.map((w, i) => [i, `${w} mm`]), value, 0);

// ---------------- 펼친 목록 ----------------
let pop = null;
function close() { if (!pop) return; pop.el.remove(); pop.sel.removeAttribute('aria-expanded'); pop = null; }
function mark(k) {
  const all = [...pop.el.children];
  pop.at = Math.max(0, Math.min(all.length - 1, k));
  all.forEach((x, i) => x.classList.toggle('on', i === pop.at));
  all[pop.at].scrollIntoView({ block: 'nearest' });
}
function take(k) {
  const { sel } = pop, was = sel.selectedIndex;
  close(); sel.focus();
  if (k === was) return;
  sel.selectedIndex = k;
  for (const t of ['input', 'change']) sel.dispatchEvent(new Event(t, { bubbles: true }));
}
function open(sel) {
  close();
  if (sel.disabled) return;
  const wrap = sel.closest('.lp'), kind = wrap.dataset.lp, shift = Number(wrap.dataset.shift), el = document.createElement('div');
  el.className = `lp-list ${kind}`; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = [...sel.options].map((o) => `<div title="${o.text}" class="${o.selected ? 'now' : ''}">${look(kind, o.value, o.text, shift)}</div>`).join('');
  document.body.appendChild(el);
  const a = wrap.getBoundingClientRect(), h = el.offsetHeight;
  el.style.width = `${Math.max(a.width, 150)}px`;
  el.style.left = `${Math.max(4, Math.min(a.left, innerWidth - el.offsetWidth - 4))}px`;
  el.style.top = `${Math.max(4, a.bottom + h + 4 > innerHeight ? (a.top > h ? a.top - h - 2 : innerHeight - h - 4) : a.bottom + 2)}px`;
  pop = { el, sel, at: 0 };
  sel.setAttribute('aria-expanded', 'true');
  mark(Math.max(0, sel.selectedIndex));
}
function refresh() {
  for (const w of document.querySelectorAll('.lp')) {
    const s = w.querySelector('select'), key = `${s.value}|${s.disabled}`;
    if (w.dataset.key === key) continue;
    w.dataset.key = key;
    w.querySelector('.lp-now').innerHTML = look(w.dataset.lp, s.value, s.selectedOptions[0]?.text, Number(w.dataset.shift));
  }
}

export function setupLinePicks() {
  let due = 0, shut = null;
  // 창이 값을 바꿔 넣는 일도 있어, 무엇이든 하고 난 다음 그림을 맞춘다
  const later = () => { if (!due) due = requestAnimationFrame(() => { due = 0; refresh(); }); };
  for (const k of ['change', 'input', 'click', 'focusin']) document.addEventListener(k, later, true);
  document.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const row = e.target.closest?.('.lp-list > div'), sel = e.target.closest?.('.lp')?.querySelector('select');
    if (row) { e.preventDefault(); e.stopPropagation(); take([...row.parentNode.children].indexOf(row)); return; }
    if (pop && !pop.el.contains(e.target)) { shut = pop.sel === sel ? sel : null; close(); }
  }, true);
  // 브라우저의 글자 목록 대신 그림 목록을 연다
  document.addEventListener('mousedown', (e) => {
    const sel = e.target.closest?.('.lp')?.querySelector('select');
    if (!sel || e.button || sel.disabled) return;
    e.preventDefault(); sel.focus();
    if (shut === sel) shut = null; else open(sel); // 펼친 칸을 다시 누르면 접기만
  }, true);
  document.addEventListener('keydown', (e) => {
    const sel = e.target.closest?.('.lp') && e.target.tagName === 'SELECT' ? e.target : null;
    if (!sel) return;
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (pop) {
      const d = { ArrowUp: -1, ArrowDown: 1, Home: -99, End: 99, PageUp: -6, PageDown: 6 }[e.key];
      if (d) { eat(); mark(pop.at + d); } else if (e.key === 'Enter' || e.key === ' ') { eat(); take(pop.at); } else if (e.key === 'Escape') { eat(); close(); } else if (e.key === 'Tab') close();
      return;
    }
    if (e.key === ' ' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) { eat(); open(sel); }
  }, true);
  document.addEventListener('focusout', (e) => { if (pop && e.target === pop.sel) close(); });
  for (const k of ['blur', 'resize']) addEventListener(k, close);
}
