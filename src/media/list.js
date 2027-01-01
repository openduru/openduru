// 재생 목록의 화면. 영상 창 안의 칸(deck.js)과 떼어 낸 창(list-window.js)이 함께 쓴다.
import { applyIcons } from '../ui/icons.js';

/** 떼어 낸 창의 자리와 크기 */
export const WHERE = 'openduru.listwindow';
const el = (tag, cls = '', props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
const btn = (act, art, title) => `<button type="button" data-d="${act}" data-icon="${art}" title="${title}" aria-label="${title}"></button>`;

/** act: { go(id, 글쇠로), drop([id]), add(), toggle(), hide(), move?() }. move: 창으로 떼기나 붙이기. out: 떼어 낸 창인지, close: 그 창에 제목 줄이 없어 닫기 단추를 여기에 두는지 */
export function setupList(side, act, { out = false, close = false } = {}) {
  let list = [], now = null, anchor = null; const picked = new Set();
  const rows = () => [...side.querySelectorAll('[data-n]')], idOf = (x) => +x.dataset.n;
  const paint = () => { for (const x of rows()) { const p = picked.has(idOf(x)); x.setAttribute('aria-pressed', String(p)); x.parentElement.classList.toggle('on', p); } };

  /** items: [{ id, name }], at: 지금 보는 것의 id */
  function draw(items, at) {
    const old = side.contains(document.activeElement) ? document.activeElement.dataset.n : null, y = side.querySelector('ol')?.scrollTop, moved = at !== now;
    list = items; now = at; for (const id of picked) if (!list.some((x) => x.id === id)) picked.delete(id);
    const top = el('div', 'omd-top', { innerHTML: `<b>재생 목록 ${list.length}</b>${btn('add', 'addfile', '파일 추가')}${act.move ? btn('move', out ? 'popin' : 'popout', out ? '재생 창 안으로 넣기' : '창으로 떼기') : ''}${out && !close ? '' : '<button type="button" data-d="hide" title="목록 닫기 (F6)" aria-label="목록 닫기">✕</button>'}` }), ol = el('ol');
    applyIcons(top);
    for (const x of list) {
      const li = el('li'), go = el('button', '', { type: 'button', textContent: x.name, title: x.name }); go.dataset.n = x.id; li.append(go);
      if (x.id === now) go.setAttribute('aria-current', 'true'); else li.append(el('button', 'omd-off', { type: 'button', textContent: '✕', title: '목록에서 빼기', ariaLabel: `${x.name} 목록에서 빼기` }));
      ol.append(li);
    }
    side.replaceChildren(top, ol); paint(); if (y) ol.scrollTop = y; if (moved) ol.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    if (old) side.querySelector(`[data-n="${old}"]`)?.focus({ preventScroll: true });
  }
  // 한 번 누르면 고르고 두 번 누르면 재생한다. Shift는 이어서, Ctrl은 하나씩 더 고른다
  function pick(id, { more = false, reach = false } = {}) {
    const ids = list.map((x) => x.id); if (!ids.includes(id)) return;
    if (reach && ids.includes(anchor)) { if (!more) picked.clear(); const [p, q] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y); for (const x of ids.slice(p, q + 1)) picked.add(x); } else { if (!more) picked.clear(); if (more && picked.has(id)) picked.delete(id); else picked.add(id); anchor = id; }
    paint();
  }
  /** 고른 것을 목록에서 뺀다. 지금 보는 것은 남긴다 */
  function dropPicked() {
    const at = list.findIndex((x) => picked.has(x.id)), gone = list.filter((x) => picked.has(x.id) && x.id !== now).map((x) => x.id), left = list.filter((x) => !gone.includes(x.id)), next = left[Math.min(Math.max(0, at), left.length - 1)];
    picked.clear(); if (next) { picked.add(next.id); anchor = next.id; side.querySelector(`[data-n="${next.id}"]`)?.focus(); }
    paint(); if (gone.length) act.drop(gone);
  }
  side.addEventListener('click', (e) => {
    const x = e.target.closest('button'); if (!x) return;
    if (x.dataset.d) act[x.dataset.d]?.(); else if (x.classList.contains('omd-off')) act.drop([idOf(x.previousSibling)]);
    else if (e.detail) pick(idOf(x), { more: e.ctrlKey || e.metaKey, reach: e.shiftKey }); else act.go(idOf(x), true); // detail 0: Enter로 눌렀다
  });
  side.addEventListener('dblclick', (e) => { const x = e.target.closest('[data-n]'); if (x && !e.ctrlKey && !e.shiftKey && !e.metaKey) act.go(idOf(x), false); });
  /** 목록에 초점이 있을 때의 글쇠. 했으면 true. 재생 글쇠보다 먼저 본다(↑↓가 소리 크기로 가지 않게) */
  function key(e) {
    const x = side.contains(e.target) && e.target.closest?.('[data-n]'); if (!x || e.altKey) return false; const all = rows(), i = all.indexOf(x), mod = e.ctrlKey || e.metaKey, to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: all.length - 1 }[e.key];
    if (to != null) { const y = all[Math.max(0, Math.min(all.length - 1, to))]; y.focus(); pick(idOf(y), { reach: e.shiftKey }); } else if (e.key === 'Delete') { if (!picked.size) pick(idOf(x)); dropPicked(); } else if (e.key === ' ' && !mod) act.toggle(); else if (mod && e.code === 'KeyA') { for (const y of list) picked.add(y.id); paint(); } else return false;
    return true;
  }
  return { draw, key };
}
