// 편집 대화상자의 틀. 한글 사용자에게 익숙한 자리를 따른다:
// 창 머리 → 탭 줄 → 왼쪽 본문(이름 붙은 묶음) → 오른쪽 위에 세로로 설정·취소. 그림과 색은 오픈두루 것이다.
import { either } from '../i18n/index.js';
import { openColorPop } from '../ui/color-pop.js';
import { numberBox, allSpin } from '../ui/number-box.js';
import { keepHtml, setupKeep } from './presets.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isOpen = (el) => { try { return el.matches(':open'); } catch { return false; } };
export const HU_PER_MM = 7200 / 25.4;
export const toMm = (hu) => (Math.round((hu / HU_PER_MM) * 100) / 100).toFixed(2);
export const fromMm = (mm) => Math.round((parseFloat(mm) || 0) * HU_PER_MM);

// ---------------- 칸 만들기 ----------------
/** 이름 붙은 묶음: "크기 ─────" */
export const group = (title, html, cls = '') => `<fieldset class="hd-group ${cls}"><legend>${title}</legend>${html}</fieldset>`;
/** mm 칸. value는 HWPUNIT */
export const mm = (name, label, value, { min = 0, max = 2000, off = false } = {}) => num(name, label, toMm(value), { min, max, step: 0.5, unit: 'mm', off });
/** 숫자 칸. list: 펼쳐서 고를 값들, by: 단추 한 번에 바뀌는 만큼 */
export const num = (name, label, value, { min = 0, max = 100, step = 1, unit = '', off = false, list = null, by = 0 } = {}) => `<label class="hd-f">${label ? `<span>${label}</span>` : ''}${numberBox({ name, min, max, step, value, disabled: off }, { unit, list, by, cls: 'hd-num' })}</label>`;
/** 네 방향 칸 옆의 '모두' 단추 */
export const allOf = (pre, names = ['Left', 'Right', 'Top', 'Bottom']) => allSpin(names.map((k) => pre + k));
export const select = (name, label, list, value) => `<label class="hd-f">${label ? `<span>${label}</span>` : ''}<select name="${name}" ${label ? '' : `aria-label="${name}"`}>${list.map(([v, t]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
export const check = (name, label, on = false, off = false) => `<label class="hd-c"><input type="checkbox" name="${name}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}/>${label}</label>`;
export const radio = (name, value, label, on = false, off = false) => `<label class="hd-c"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}/>${label}</label>`;
/** 그림 단추 묶음(하나 고르기). list: [값, 이름, 그림(SVG 안쪽)] */
export const picks = (name, label, list, value, bare = false) => `<div class="hd-f">${bare ? '' : `<span>${label}</span>`}<span class="hd-picks" role="radiogroup" aria-label="${label}">${list.map(([v, t, svg]) => `<label title="${t}"><input type="radio" name="${name}" value="${v}" ${String(v) === String(value) ? 'checked' : ''} aria-label="${t}"/><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${svg}</svg></label>`).join('')}</span></div>`;
export const SVG = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
/** 이름이 아래에 적힌 큰 그림 단추(하나 고르기). list: [값, 이름, 그림(SVG 안쪽), 흐림] */
export const tiles = (name, label, list, value) => `<div class="hd-tiles" role="radiogroup" aria-label="${label}">${list.map(([v, t, svg, off]) => `<label ${off ? 'title="지원하지 않음"' : ''}><span class="hd-tile"><input type="radio" name="${name}" value="${v}" ${String(v) === String(value) ? 'checked' : ''} ${off ? 'disabled' : ''}/>${SVG(svg)}</span>${t}</label>`).join('')}</div>`;
/** 켜고 끄는 그림 단추들. list: [이름, 설명, 그림 HTML, 켜짐] */
export const toggles = (list) => `<span class="hd-picks">${list.map(([k, t, look, on]) => `<label title="${t}"><input type="checkbox" name="${k}" ${on ? 'checked' : ''} aria-label="${t}"/>${look}</label>`).join('')}</span>`;
/** 한글에는 있지만 아직 못 하는 칸. 흐리게 두고 까닭을 알린다 */
export const later = (html) => `<span class="hd-later" title="지원하지 않음">${html}</span>`;
export const field = (name, label, value = '', more = '') => `<label class="hd-f">${label ? `<span>${label}</span>` : ''}<input type="text" name="${name}" value="${esc(value)}" autocomplete="off" spellcheck="false" ${more}/></label>`;
/** 창 안에서 다른 일을 하고 닫는 단추들. 누른 이름은 값의 'act'로 온다 */
export const actions = (list) => `<input type="hidden" name="act" value=""/>${list.map(([v, t, off]) => `<button type="button" data-act="${v}" ${off ? 'disabled' : ''}>${t}</button>`).join('')}`;
/** 색 칸. 누르면 색판이 열린다 */
export const colorField = (name, value, none = '') => `<button type="button" class="color-field${value ? ' has' : ''}" data-color="${name}" data-none="${esc(none)}" title="${esc(value || none)}"><i style="--c:${esc(value || 'transparent')}"></i><span>${esc(value || none)}</span><input type="hidden" name="${name}" value="${esc(value)}" /></button>`;
export const color = (name, label, value) => `<div class="hd-f"><span>${label}</span>${colorField(name, value)}</div>`;

function pickField(b) {
  const inp = b.querySelector('input');
  openColorPop(b, { value: inp.value, none: b.dataset.none, onPick: (c) => {
    inp.value = c || (b.dataset.none ? '' : inp.value);
    b.querySelector('i').style.setProperty('--c', c || 'transparent');
    b.querySelector('span').textContent = b.title = c || b.dataset.none;
    b.classList.toggle('has', !!c);
    b.focus();
    b.dispatchEvent(new Event('change', { bubbles: true }));
  } });
}

/** 창 안의 값. 처음 값과 견줘 바뀐 칸만 문서에 적으려고 둘 다 담는다 */
class Values extends FormData {
  constructor(form, first) { super(form); this.first = first; }
  /** 켜져 있고(흐리지 않고) 처음과 달라진 칸인가 */
  changed(name) { return this.has(name) && this.get(name) !== this.first?.get(name); }
}

/**
 * 대화상자를 연다. body는 본문 HTML, 또는 탭 [{ id, label, html }].
 * keep: 값을 이름 붙여 담아 둘 창의 이름
 * onOpen(form), onApply(값): 있으면 [적용] 단추, side: 오른쪽 단추 아래에 더 붙일 HTML
 * → 설정이면 값(Values), 취소면 null
 */
export function openDialog(editor, title, body, { okLabel = either('설정', 'OK'), onOpen = null, onApply = null, tab = null, side = '', width = 0, cancel = true, keep = '', danger = false } = {}) {
  return new Promise((resolve) => {
    const tabs = Array.isArray(body) ? body : null;
    let now = tabs ? (tabs.find((t) => t.id === tab) || tabs[0]).id : null;
    const back = document.createElement('div');
    back.className = 'odc-backdrop od-dlg-back';
    back.innerHTML = `<form class="odc-dialog od-dlg hd" role="dialog" aria-modal="true" aria-labelledby="od-dlg-t" tabindex="-1" novalidate ${width ? `style="width:min(${width + 30}px,94vw)"` : ''}>
      <header><h2 id="od-dlg-t">${esc(title)}</h2><button type="button" class="odc-x" data-a="cancel" aria-label="닫기">✕</button></header>
      ${tabs ? `<div class="hd-tabs" role="tablist">${tabs.map((t) => `<button type="button" role="tab" id="hdt-${t.id}" data-tab="${t.id}" aria-controls="hdp-${t.id}">${t.label}</button>`).join('')}</div>` : ''}
      <div class="hd-main">
        <div class="od-dlg-body${tabs ? ' boxed' : ''}">${tabs ? tabs.map((t) => `<div class="hd-pane" role="tabpanel" id="hdp-${t.id}" aria-labelledby="hdt-${t.id}" data-pane="${t.id}">${t.html}</div>`).join('') : body}</div>
        <div class="hd-side"><button type="submit" class="hd-ok${danger ? ' danger' : ''}" title="Alt+D 또는 Enter">${esc(okLabel)}${either('(<u>D</u>)', '')}</button>${cancel ? '<button type="button" data-a="cancel" title="Esc">취소</button>' : ''}${onApply ? '<button type="button" data-a="apply">적용</button>' : ''}${side}</div>
      </div></form>`;
    const form = back.querySelector('form');
    const show = (id) => {
      now = id;
      for (const b of form.querySelectorAll('[data-tab]')) { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
      // 탭을 넘겨도 창 크기가 흔들리지 않게 안 보이는 탭은 자리만 차지한다
      for (const p of form.querySelectorAll('[data-pane]')) p.classList.toggle('on', p.dataset.pane === id);
    };
    let first = null;
    const done = (v) => { document.removeEventListener('keydown', stray, true); back.remove(); resolve(v); editor.focus(); };
    const step = (d) => { const i = tabs.findIndex((t) => t.id === now); show(tabs[(i + d + tabs.length) % tabs.length].id); form.querySelector(`#hdt-${now}`).focus(); };
    back.addEventListener('click', (e) => {
      const b = e.target.closest('[data-color]'), t = e.target.closest('[data-tab]'), a = e.target.closest('[data-a]')?.dataset.a;
      if (b) pickField(b);
      else if (t) show(t.dataset.tab);
      else if (e.target.closest('[data-act]')) { form.elements.act.value = e.target.closest('[data-act]').dataset.act; form.requestSubmit(); }
      else if (a === 'cancel') done(null);
      else if (a === 'apply') { onApply(new Values(form, first)); first = new Values(form); }
    });
    const onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(null); }
      if (e.altKey && e.code === 'KeyD') { e.preventDefault(); form.requestSubmit(); }
      // 고르기 상자에서도 Enter는 실행. 목록이 펼쳐져 있으면 고르는 글쇠로 둔다
      if (e.key === 'Enter' && e.target.tagName === 'SELECT' && !isOpen(e.target)) { e.preventDefault(); form.requestSubmit(); }
      if (tabs && e.ctrlKey && e.key === 'Tab') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      if (e.target.closest?.('[data-tab]') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
      // Tab으로 창 밖(문서)으로 나가지 않게
      if (e.key === 'Tab' && !e.ctrlKey) {
        const all = [...form.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter((x) => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
        const i = all.indexOf(document.activeElement);
        if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0]?.focus(); }
      }
    };
    back.addEventListener('keydown', onKey);
    // 누른 단추가 숨거나 빈 곳을 눌러 초점이 창 밖으로 나가도 글쇠는 맨 위 창이 받는다
    const stray = (e) => { if (e.target === document.body && back === [...document.querySelectorAll('.od-dlg-back')].pop()) { form.focus({ preventScroll: true }); onKey(e); } };
    document.addEventListener('keydown', stray, true);
    form.addEventListener('submit', (e) => { e.preventDefault(); done(new Values(form, first)); });
    dragBy(form.querySelector('header'), form);
    document.body.appendChild(back);
    if (tabs) show(now);
    if (keep) { form.querySelector('.hd-main').insertAdjacentHTML('afterend', keepHtml()); }
    onOpen?.(form, { apply: () => { onApply?.(new Values(form, first)); first = new Values(form); } });
    first = new Values(form);
    if (keep) setupKeep(form, keep);
    const start = (tabs ? form.querySelector('.hd-pane.on') : form.querySelector('.od-dlg-body')).querySelector('input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea');
    (start || form).focus();
    if (start?.type === 'number') start.select();
  });
}

/** 창 머리를 끌어 옮긴다(뒤의 표를 보려고) */
function dragBy(handle, el) {
  let from = null, x = 0, y = 0;
  handle.addEventListener('pointerdown', (e) => { if (e.target.closest('button') || e.button) return; from = [e.clientX - x, e.clientY - y]; handle.setPointerCapture(e.pointerId); });
  handle.addEventListener('pointermove', (e) => {
    if (!from) return;
    const r = el.getBoundingClientRect(), dx = e.clientX - from[0] - x, dy = e.clientY - from[1] - y;
    x += Math.max(80 - r.right, Math.min(innerWidth - 80 - r.left, dx));
    y += Math.max(-r.top, Math.min(innerHeight - 40 - r.top, dy));
    el.style.transform = `translate(${x}px, ${y}px)`;
  });
  for (const k of ['pointerup', 'pointercancel']) handle.addEventListener(k, () => { from = null; });
}
