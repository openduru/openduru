// 명령 찾기: 도구 모음에 있는 일을 이름으로 찾아 바로 한다. 목록은 화면의 단추에서 뽑으므로 단추가 늘면 저절로 는다.
import './command-find.css';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plain = (s) => String(s).toLowerCase().replace(/[\s·…()]+/g, '');
const RECENT = 'openduru-commands';
const recent = () => { try { const v = JSON.parse(localStorage.getItem(RECENT) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
/** 첫소리만 뽑는다: '쪽 번호' → 'ㅉㅂㅎ' */
export const initials = (s) => [...s].map((c) => { const i = c.charCodeAt(0) - 0xac00; return i >= 0 && i < 11172 ? CHO[Math.floor(i / 588)] : c; }).join('');

/** 찾는 말에 맞는 것을 가까운 차례로. list: [{ name, tab, more }] */
export function rank(list, q) {
  const want = plain(q);
  if (!want) return list;
  const onlyCho = [...want].every((c) => CHO.includes(c)), hit = [];
  for (const [i, c] of list.entries()) {
    const n = plain(c.name), k = onlyCho ? initials(n).indexOf(want) : n.indexOf(want);
    const at = k === 0 ? 0 : k > 0 ? 1 : !onlyCho && plain(c.more).includes(want) ? 2 : !onlyCho && plain(c.tab).includes(want) ? 3 : -1;
    if (at >= 0) hit.push([at, i, c]);
  }
  return hit.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

/** 지금 보이는 탭들의 단추. tabs: [이름, 탭 단추, 칸] */
export function collect(tabs, { hidden = false } = {}) {
  const out = [], seen = new Set();
  for (const [key, tab, panel] of tabs) {
    if (!tab || (tab.hidden && !hidden)) continue;
    for (const b of panel.querySelectorAll('button')) {
      if (b.hidden || b.closest('.rb-group[hidden], #rb-mine')) continue;
      const title = [b.title, b.dataset.words].filter(Boolean).join(' '), name = (b.querySelector('span')?.textContent || b.getAttribute('aria-label') || b.title.replace(/\s*\(.*$/, '')).replace(/[▾\s]+/g, ' ').trim();
      const id = `${name}|${title}`;
      if (!name || seen.has(id)) continue;
      seen.add(id);
      out.push({ id: b.id || `${b.dataset.ed || b.dataset.tool || name}`, name, more: title, tab: tab.textContent.trim(), key, group: b.closest('.rb-group')?.querySelector('.rb-label')?.textContent || '', icon: b.querySelector('svg')?.outerHTML || '', off: b.disabled, b, tabEl: tab, closed: tab.hidden });
    }
  }
  return out;
}

export function openCommands({ tabs, show }) {
  if (document.querySelector('.cf-back')) return;
  const all = collect(tabs), before = document.activeElement, back = document.createElement('div'), last = recent();
  all.sort((a, b) => { const i = last.indexOf(a.id), j = last.indexOf(b.id); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); });
  back.className = 'odc-backdrop cf-back';
  back.innerHTML = '<div class="cf" role="dialog" aria-modal="true" aria-label="명령 찾기"><input type="text" role="combobox" aria-expanded="true" aria-controls="cf-list" aria-autocomplete="list" placeholder="명령 이름 (예: 쪽 번호, ㅉㅂㅎ)" spellcheck="false" autocomplete="off"/><ul id="cf-list" role="listbox" aria-label="명령"></ul></div>';
  const inp = back.querySelector('input'), ul = back.querySelector('ul');
  let list = [], now = 0;
  const mark = () => {
    for (const [i, li] of [...ul.children].entries()) li.setAttribute('aria-selected', String(i === now));
    inp.setAttribute('aria-activedescendant', list.length ? `cf-${now}` : '');
    ul.children[now]?.scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    list = rank(all, inp.value).slice(0, 60); now = 0;
    ul.innerHTML = list.map((c, i) => `<li id="cf-${i}" role="option" ${c.off ? 'aria-disabled="true"' : ''} >${c.icon || '<i></i>'}<b>${esc(c.name)}</b><span>${esc(c.tab)}${c.group ? ` › ${esc(c.group)}` : ''}${c.off ? '  · 사용 불가' : ''}</span></li>`).join('') || '<li class="none">찾는 명령이 없습니다.</li>';
    mark();
  };
  const close = () => { back.remove(); before?.focus?.({ preventScroll: true }); };
  const go = (c) => {
    if (!c || c.off) return;
    try { localStorage.setItem(RECENT, JSON.stringify([c.id, ...last.filter((x) => x !== c.id)].slice(0, 8))); } catch { /* 기억하지 못해도 된다 */ }
    close(); show(c.key); c.b.click();
  };
  inp.addEventListener('input', draw);
  back.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.length) { now = (now + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; mark(); } }
    else if (e.key === 'Enter') { e.preventDefault(); go(list[now]); }
    else if (e.key === 'Tab') e.preventDefault();
  });
  back.addEventListener('pointerdown', (e) => { if (e.target === back) { e.preventDefault(); close(); } });
  ul.addEventListener('click', (e) => { const li = e.target.closest('li[id]'); if (li) go(list[Number(li.id.slice(3))]); });
  document.body.appendChild(back);
  draw(); inp.focus();
}
