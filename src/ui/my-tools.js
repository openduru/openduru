// 내 도구: 자주 쓰는 단추를 홈 탭에 모으고, 단추마다 내 글쇠를 정한다. 단추는 화면의 도구 모음에서 뽑는다.
import { collect, rank } from './command-find.js';
import { openDialog } from '../edit/hwp-dialog.js';
import { SHORTCUTS } from './keys.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MAX = 12;
/** 누른 글쇠의 이름. 글을 치는 글쇠와 부딪치는 것은 null: Ctrl·Alt 가운데 하나는 있어야 하고, 아니면 F1~F12 */
export function comboOf(e) {
  const base = /^Key([A-Z])$/.exec(e.code)?.[1] || /^Digit(\d)$/.exec(e.code)?.[1] || /^F([1-9]|1[0-2])$/.exec(e.code)?.[0];
  if (!base || e.metaKey || (!(e.ctrlKey || e.altKey) && !/^F\d/.test(base))) return null;
  return `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${base}`;
}
const FIXED = new Set(['Alt+F4', 'Ctrl+Z', 'Ctrl+X', 'Ctrl+C', 'Ctrl+V', 'Ctrl+A', 'Ctrl+S', 'Ctrl+Q', 'Ctrl+K', 'Ctrl+G', 'Ctrl+N', 'Ctrl+M']);
/** 쓸 수 없는 글쇠면 까닭 */
export const badCombo = (c) => (FIXED.has(c) ? `${c}는 바꿀 수 없는 글쇠입니다.` : '');
/** 이 글쇠를 이미 쓰는 기능의 이름 */
export function usedBy(combo) { for (const g of SHORTCUTS) for (const [keys, name] of g.items) if (keys.split(/\s*·\s*/).some((k) => k.trim().toLowerCase() === combo.toLowerCase())) return name; return ''; }
/** 읽은 값에서 쓸 수 있는 것만 */
export function cleanTools(v) {
  const bar = Array.isArray(v?.bar) ? [...new Set(v.bar.filter((x) => typeof x === 'string'))].slice(0, MAX) : [], keys = {};
  for (const [k, id] of Object.entries(v?.keys || {})) if (typeof id === 'string' && /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F\d{1,2})$/.test(k) && !badCombo(k)) keys[k] = id;
  return { bar, keys };
}

/** tabs(): 명령 찾기와 같은 목록, box: 홈 탭의 묶음, get/set: 저장한 값 */
export function setupMyTools({ tabs, show, box, get, set, notify, busyWith = () => false, letGo = () => {} }) {
  const all = () => collect(tabs(), { hidden: true });
  function run(id) {
    const c = all().find((x) => x.id === id);
    if (!c) { notify('도구를 찾지 못했습니다.'); return; }
    if (c.b.disabled || c.closed) { notify(`${c.name}은(는) 지금 쓸 수 없습니다.`); return; }
    show(c.key); c.b.click();
  }
  let watch = null;
  function draw() {
    const { bar } = get(), list = all(), mine = bar.map((id) => list.find((c) => c.id === id)).filter(Boolean), items = box.querySelector('.rb-items');
    watch?.disconnect(); box.hidden = !mine.length;
    items.innerHTML = mine.map((c) => `<button class="rb-big" data-mine="${esc(c.id)}" title="${esc(c.more || c.name)}">${c.icon}<span>${esc(c.name)}</span></button>`).join('');
    const see = () => mine.forEach((c, i) => { if (items.children[i]) items.children[i].disabled = c.b.disabled || !!c.tabEl?.hidden; });
    watch = new MutationObserver(see); for (const c of mine) { watch.observe(c.b, { attributes: true, attributeFilter: ['disabled'] }); if (c.tabEl) watch.observe(c.tabEl, { attributes: true, attributeFilter: ['hidden'] }); }
    see();
  }
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-mine]'); if (b) { e.stopPropagation(); run(b.dataset.mine); } });
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted || busyWith()) return;
    const c = comboOf(e), id = c && get().keys[c];
    if (!id) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return;
    letGo(e); run(id);
  }, true);

  async function choose() {
    const list = all(), now = cleanTools(get()), bar = [...now.bar], keys = { ...now.keys };
    const fd = await openDialog({ focus() {} }, '내 도구와 글쇠', `
      <input type="search" name="q" placeholder="도구 찾기 (예: 표, ㅉㅂㅎ)" aria-label="도구 찾기" autocomplete="off" spellcheck="false"/>
      <div class="mt-list" tabindex="0"></div>
      <p class="hd-bad" role="status" data-say></p>`, { width: 560, onOpen: (form) => {
      const box2 = form.querySelector('.mt-list'), say = form.querySelector('[data-say]'), keyOf = (id) => Object.keys(keys).find((k) => keys[k] === id) || '';
      const see = () => {
        const q = form.elements.q.value.trim(), found = q ? rank(list, q) : [...list].sort((a, b) => (bar.includes(b.id) || !!keyOf(b.id)) - (bar.includes(a.id) || !!keyOf(a.id)));
        box2.innerHTML = found.map((c) => `<div><button type="button" class="mt-star" data-star="${esc(c.id)}" aria-pressed="${bar.includes(c.id)}" aria-label="${esc(c.name)} 내 도구에 놓기">${bar.includes(c.id) ? '★' : '☆'}</button>${c.icon || '<i></i>'}<b>${esc(c.name)}</b><small>${esc(c.tab)}</small><input readonly data-key="${esc(c.id)}" value="${esc(keyOf(c.id))}" placeholder="글쇠" aria-label="${esc(c.name)} 글쇠"/></div>`).join('') || '<p class="hint">찾는 도구가 없습니다.</p>';
      };
      form.elements.q.addEventListener('input', see);
      box2.addEventListener('click', (e) => {
        const id = e.target.closest('[data-star]')?.dataset.star; if (!id) return;
        const i = bar.indexOf(id); if (i >= 0) bar.splice(i, 1); else if (bar.length >= MAX) { say.textContent = `내 도구는 ${MAX}개까지 놓을 수 있습니다.`; return; } else bar.push(id);
        const b = e.target.closest('[data-star]'); b.textContent = i >= 0 ? '☆' : '★'; b.setAttribute('aria-pressed', String(i < 0)); say.textContent = '';
      });
      box2.addEventListener('keydown', (e) => {
        const inp = e.target.closest('[data-key]'); if (!inp || e.key === 'Tab' || e.key === 'Escape') return;
        const id = inp.dataset.key, c = comboOf(e);
        if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Backspace' || e.key === 'Delete') { delete keys[keyOf(id)]; inp.value = ''; say.textContent = ''; return; }
        if (!c) { say.textContent = 'Ctrl·Alt 조합이나 F1~F12만 쓸 수 있습니다.'; return; }
        const why = badCombo(c); if (why) { say.textContent = why; return; }
        const other = keys[c] && keys[c] !== id ? list.find((x) => x.id === keys[c])?.name : usedBy(c);
        delete keys[keyOf(id)]; keys[c] = id; inp.value = c; say.textContent = other ? `${c}는 ‘${other}’에서 쓰던 글쇠입니다.` : '';
        for (const x of box2.querySelectorAll('[data-key]')) if (x !== inp && x.value === c) x.value = '';
      });
      see();
    } });
    if (fd) { set({ bar, keys }); draw(); }
  }
  return { draw, choose };
}
