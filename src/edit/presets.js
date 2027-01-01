// 창에 적은 값을 이름 붙여 두고 다음에 다시 쓴다. 이 PC에만 남는다(설정 파일로 옮길 수 있다).
const KEY = 'openduru-dialog-sets', MAX = 30, esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** { 창: { 이름: { 칸: 값 } } } — 모르는 꼴은 버린다 */
export function cleanPresets(all) {
  const out = {};
  for (const [kind, list] of Object.entries(all && typeof all === 'object' && !Array.isArray(all) ? all : {})) {
    if (!/^[a-z]{1,20}$/.test(kind) || !list || typeof list !== 'object') continue;
    const good = Object.entries(list).filter(([n, v]) => n.trim() && n.length <= 40 && v && typeof v === 'object' && !Array.isArray(v)).slice(0, MAX)
      .map(([n, v]) => [n, Object.fromEntries(Object.entries(v).filter(([k, x]) => /^[\w-]{1,40}$/.test(k) && (typeof x === 'boolean' || (typeof x === 'string' && x.length <= 200))))]);
    if (good.length) out[kind] = Object.fromEntries(good);
  }
  return out;
}
const load = () => { try { return cleanPresets(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return {}; } };
const store = (all) => { try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch { return false; } };

/** 창에 보이는 값. 비어 있거나(값이 섞인 칸) 정해지지 않은 네모는 담지 않는다 */
export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled || el.type === 'file' || el.type === 'password' || el.name === 'act' || el.closest('.hd-keep')) continue;
    if (el.type === 'checkbox') { if (!el.indeterminate) out[el.name] = el.checked; }
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else if (el.value !== '' || el.type === 'hidden') out[el.name] = el.value;
  }
  return out;
}
/** 담아 둔 값을 창에 넣는다. 손으로 고친 것처럼 알려 창이 스스로 맞춘다. 두 번 도는 것은 앞 칸이 뒤 칸을 켜는 창 때문이다 */
export function fillForm(form, values) {
  const tell = (el) => { for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true })); };
  for (let turn = 0; turn < 2; turn++) for (const [name, v] of Object.entries(values)) {
    for (const el of [...form.elements].filter((x) => x.name === name && !x.disabled)) {
      if (el.type === 'checkbox') { if (el.checked === !!v && !el.indeterminate) continue; el.indeterminate = false; el.checked = !!v; tell(el); }
      else if (el.type === 'radio') { const on = el.value === v; if (on && !el.checked) { el.checked = true; tell(el); } }
      else if (el.value !== v) {
        if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === v)) continue;
        el.value = v;
        const c = el.closest('[data-color]');
        if (c) { const none = c.dataset.none; c.querySelector('i').style.setProperty('--c', v || 'transparent'); c.querySelector('span').textContent = c.title = v || none; c.classList.toggle('has', !!v); c.dispatchEvent(new Event('change', { bubbles: true })); } else tell(el);
      }
    }
  }
}

export const keepHtml = () => `<div class="hd-keep"><b>값 묶음</b><select aria-label="담아 둔 값 묶음"></select><button type="button" data-keep="add">지금 값 담기…</button><button type="button" data-keep="del">지우기</button></div>`;
/** ask(이름) → 새 이름 | null */
export function setupKeep(form, kind) {
  const box = form.querySelector('.hd-keep'), list = box.querySelector('select'), del = box.querySelector('[data-keep=del]');
  const draw = (on = '') => { const mine = Object.keys(load()[kind] || {}); list.innerHTML = `<option value="">(고르기)</option>${mine.map((n) => `<option ${n === on ? 'selected' : ''}>${esc(n)}</option>`).join('')}`; list.disabled = !mine.length; del.disabled = !list.value; };
  const add = (name) => {
    const all = load(), mine = { ...(all[kind] || {}) };
    delete mine[name]; mine[name] = readForm(form);
    const names = Object.keys(mine); while (names.length > MAX) delete mine[names.shift()];
    store({ ...all, [kind]: mine }); draw(name);
  };
  list.addEventListener('change', (e) => { e.stopPropagation(); del.disabled = !list.value; const v = load()[kind]?.[list.value]; if (v) fillForm(form, v); });
  list.addEventListener('input', (e) => e.stopPropagation());
  box.addEventListener('click', (e) => {
    const what = e.target.closest('[data-keep]')?.dataset.keep;
    if (what === 'del') { const all = load(); delete all[kind]?.[list.value]; store(all); draw(); }
    if (what !== 'add' || box.querySelector('input')) return;
    // 창 위에 창을 또 띄우지 않고 그 자리에서 이름을 받는다
    const b = e.target.closest('button'), inp = document.createElement('input');
    inp.type = 'text'; inp.maxLength = 40; inp.placeholder = '이름을 적고 Enter'; inp.setAttribute('aria-label', '값 묶음 이름'); inp.value = list.value;
    let done = false; // 칸을 없애면 blur가 한 번 더 온다
    const end = (ok) => { if (done) return; done = true; const n = inp.value.trim(); inp.remove(); b.hidden = false; if (ok && n) add(n); };
    b.hidden = true; b.before(inp); inp.focus(); inp.select();
    inp.addEventListener('input', (x) => x.stopPropagation()); inp.addEventListener('change', (x) => x.stopPropagation());
    inp.addEventListener('keydown', (x) => { if (x.isComposing) { x.stopPropagation(); return; } if (x.key === 'Enter' || x.key === 'Escape') { x.preventDefault(); x.stopPropagation(); end(x.key === 'Enter'); list.focus(); } });
    inp.addEventListener('blur', () => end(true));
  });
  draw();
}
