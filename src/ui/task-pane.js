// 작업 창: 스타일·책갈피·클립보드·메모를 문서 오른쪽에 펼쳐 둔다. 한글 문서에서 쓴다
import { styleLabel } from '../i18n/index.js';
import './task-pane.css';
import { bookmarks, addBookmark, renameBookmark, deleteBookmark, memos, removeMemo } from '../edit/insert-ops.js';

export const PANES = [['style', '스타일'], ['bookmark', '책갈피'], ['clip', '클립보드'], ['memo', '메모'], ['shelf', '그림']];
const KEEP = 20; // 클립보드에 담아 두는 수
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = (s) => { const d = new Date(s); return s && !Number.isNaN(d.getTime()) ? d.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : s; };
/** 같은 것을 다시 복사하면 맨 앞으로 */
export const keepClip = (list, it) => (it.text || it.html ? [it, ...list.filter((x) => x.text !== it.text || (!it.text && x.html !== it.html))].slice(0, KEEP) : list);

/** box: aside, saved()·keep(값): 열어 둔 창, isHwp() */
export function setupTaskPane({ box, editor, run, shelf, isHwp, notify, saved, keep, onToggle }) {
  let open = saved() || '', clips = [], drawings = null, drawn = '', late = 0, order = 'place';
  box.innerHTML = `<header><div class="tp-tabs" role="tablist" aria-label="작업 창">${PANES.map(([id, t]) => `<button type="button" role="tab" data-pane="${id}">${t}</button>`).join('')}</div><button type="button" class="link" data-close aria-label="작업 창 닫기" title="닫기">✕</button></header><div class="tp-body" role="tabpanel"></div>`;
  const body = box.querySelector('.tp-body');

  const views = {
    style() {
      const list = editor.ops.styles(), now = editor.caret && editor.ops.styleAt(editor.caret)?.id;
      return `<div class="tp-tools"><button type="button" data-run="style">스타일 창…</button></div><ul>${list.map((s) => `<li><button type="button" class="tp-main ${s.id === now ? 'on' : ''}" data-style="${s.id}" ${s.id === now ? 'aria-current="true"' : ''}><b>${s.type === 1 ? '가' : '¶'}</b><span>${esc(styleLabel(s.name, s.englishName))}</span></button></li>`).join('')}</ul>`;
    },
    bookmark() {
      const list = bookmarks(editor.ops).map((b, i) => ({ ...b, i }));
      if (order === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      return `<form class="tp-tools" data-add><input type="text" name="name" placeholder="새 책갈피 이름" aria-label="새 책갈피 이름" autocomplete="off" maxlength="60"/><button>넣기</button></form>
        <div class="tp-tools"><label>차례 <select data-order><option value="place" ${order === 'place' ? 'selected' : ''}>문서 차례</option><option value="name" ${order === 'name' ? 'selected' : ''}>이름</option></select></label></div>
        <ul>${list.map((b) => `<li><button type="button" class="tp-main" data-go="${b.i}" ><span>${esc(b.name)}</span></button><button type="button" class="tp-act" data-rename="${b.i}">이름</button><button type="button" class="tp-act" data-drop="${b.i}">지우기</button></li>`).join('') || '<li class="hint">책갈피 없음</li>'}</ul>`;
    },
    clip() {
      return `<div class="tp-tools"><button type="button" data-clear ${clips.length ? '' : 'disabled'}>모두 지우기</button></div><ul>${clips.map((c, i) => `<li><button type="button" class="tp-main tp-clip" data-paste="${i}" ><span>${esc(c.text.trim().slice(0, 200) || (/<img|data-od/.test(c.html) ? '(그림이나 도형)' : '(글 없음)'))}</span></button><button type="button" class="tp-act" data-forget="${i}">지우기</button></li>`).join('') || '<li class="hint">복사한 내용 없음</li>'}</ul>`;
    },
    shelf() {
      if (!drawings) { shelf.list().then((l) => { drawings = l; update(); }); return ''; }
      return `<div class="tp-tools"><button type="button" data-keep>고른 개체 담기</button></div><ul class="tp-shelf">${drawings.map((x) => `<li><button type="button" class="tp-main" data-put="${x.id}" title="${esc(x.name)} 넣기"><i>${x.thumb ? `<img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(x.thumb)}">` : ''}</i><span>${esc(x.name)}</span></button><button type="button" class="tp-act" data-lose="${x.id}" aria-label="${esc(x.name)} 지우기">지우기</button></li>`).join('') || '<li class="hint">담은 개체 없음</li>'}</ul>`;
    },
    memo() {
      const list = memos(editor.ops);
      return `<ul>${list.map((m, i) => `<li class="tp-memo ${m.parentId != null ? 'reply' : ''}"><button type="button" class="tp-main" data-memo="${i}" ><small>${esc([m.author, when(m.date)].filter(Boolean).join(' · '))}</small><span>${esc(m.text)}</span></button><button type="button" class="tp-act" data-edit="${i}">고치기</button><button type="button" class="tp-act" data-erase="${i}">지우기</button></li>`).join('') || '<li class="hint">메모 없음</li>'}</ul>`;
    },
  };
  function draw() {
    late = 0;
    const on = !!open && isHwp() && !!editor.ops;
    box.hidden = !on; if (!on) { drawn = ''; return; }
    for (const b of box.querySelectorAll('[data-pane]')) { const me = b.dataset.pane === open; b.setAttribute('aria-selected', String(me)); b.tabIndex = me ? 0 : -1; }
    const html = views[open]();
    if (html === drawn) return;
    const top = body.scrollTop, typed = body.querySelector('[name=name]')?.value, kept = body.contains(document.activeElement) && document.activeElement.name === 'name';
    drawn = html; body.innerHTML = html; body.scrollTop = top;
    const inp = body.querySelector('[name=name]'); if (inp && typed) inp.value = typed; if (inp && kept) inp.focus();
  }
  const update = () => { if (open && !late) late = setTimeout(draw, 120); };
  const show = (id) => { open = id; keep(open); drawn = ''; draw(); onToggle?.(open); };
  const edit = (fn) => { if (!editor.enabled) { notify('지금은 고칠 수 없습니다.'); return false; } return editor.edit((c) => fn() && c); };

  box.addEventListener('submit', (e) => {
    e.preventDefault(); const inp = e.target.elements.name, name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    if (bookmarks(editor.ops).some((b) => b.name === name)) { notify('같은 이름의 책갈피가 있습니다.'); return; }
    if (editor.enabled && editor.edit((p) => addBookmark(editor.ops, p, name) && p, { keepSel: true })) { inp.value = ''; draw(); }
  });
  box.addEventListener('change', (e) => { if (e.target.matches('[data-order]')) { order = e.target.value; draw(); } });
  box.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 문서의 글쇠로 가지 않게
    if (e.key === 'Escape') { if (e.target.dataset.old != null) { drawn = ''; draw(); return; } editor.focus(); return; }
    if (e.target.matches('[data-pane]') && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { const i = PANES.findIndex(([id]) => id === open), n = PANES[(i + (e.key === 'ArrowRight' ? 1 : -1) + PANES.length) % PANES.length][0]; show(n); box.querySelector(`[data-pane=${n}]`).focus(); return; }
    if (['ArrowUp', 'ArrowDown'].includes(e.key) && e.target.matches('.tp-main')) { const all = [...body.querySelectorAll('.tp-main')]; e.preventDefault(); all[all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus(); }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'), d = b?.dataset;
    if (!d) return;
    if ('close' in d) { show(''); editor.focus(); } else if (d.pane) show(d.pane);
    else if (d.run) run(d.run);
    else if (d.style) { if (editor.enabled) editor.setStyle(Number(d.style)); else notify('지금은 고칠 수 없습니다.'); }
    else if (d.go) { const k = bookmarks(editor.ops)[d.go]; if (k?.pos) { editor.go(k.pos); editor.focus(); } else notify('갈 수 없는 책갈피입니다.'); }
    else if (d.drop) { const k = bookmarks(editor.ops)[d.drop]; if (!edit(() => deleteBookmark(editor.ops, k))) notify('지울 수 없는 책갈피입니다.'); }
    else if (d.rename) {
      const k = bookmarks(editor.ops)[d.rename], main = b.parentElement.querySelector('.tp-main'), inp = document.createElement('input');
      Object.assign(inp, { type: 'text', value: k.name, className: 'tp-main', maxLength: 60 }); inp.dataset.old = k.name; inp.setAttribute('aria-label', '책갈피 이름'); main.replaceWith(inp); inp.select();
      let done = false;
      const end = () => { if (done) return; done = true; const v = inp.value.trim(); if (v && v !== k.name) { if (bookmarks(editor.ops).some((x) => x.name === v)) notify('같은 이름의 책갈피가 있습니다.'); else edit(() => renameBookmark(editor.ops, k, v)); } drawn = ''; draw(); };
      inp.addEventListener('keydown', (x) => { if (x.key === 'Enter' && !x.isComposing) end(); if (x.key === 'Escape') done = true; }); inp.addEventListener('blur', end);
    } else if ('keep' in d) run('shelf-add');
    else if (d.put) { if (editor.enabled) shelf.use(d.put); else notify('지금은 고칠 수 없습니다.'); }
    else if (d.lose) shelf.drop(d.lose).then(() => shelf.changed());
    else if ('clear' in d) { clips = []; draw(); } else if (d.forget) { clips.splice(Number(d.forget), 1); draw(); }
    else if (d.paste) { if (editor.enabled) editor.pasteItem(clips[d.paste]); else notify('지금은 고칠 수 없습니다.'); }
    else if (d.memo || d.edit || d.erase) {
      const m = memos(editor.ops)[d.memo ?? d.edit ?? d.erase];
      if (d.edit) editor.memoMarks.open(m);
      else if (d.erase) { if (!edit(() => removeMemo(editor.ops, m.id))) notify('지울 수 없는 메모입니다.'); }
      else if (m.a) { editor.go(m.a); editor.focus(); } else notify('갈 수 없는 메모입니다.');
    }
  });
  if (shelf) { shelf.changed = () => { drawings = null; update(); }; shelf.open = () => show('shelf'); }
  editor.onCopied = (it) => { clips = keepClip(clips, it); update(); };
  draw();
  return { update, show, get open() { return open; }, menu: () => PANES.map(([id, t]) => [() => show(open === id ? '' : id), `${open === id ? '✓' : ''}${id === 'memo' ? '메모 내용 보기' : t}`, '', '', !isHwp()]) };
}
