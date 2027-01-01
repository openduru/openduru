// 참고 문헌 창: 자료 목록을 이 PC에 모아 두고, 본문에 인용을 넣고, 목록을 만든다.
import { group, radio, check, select, field, actions } from './hwp-dialog.js';
import * as C from './cite-ops.js';
import { places } from './privacy-ops.js';

const KEY = 'openduru-sources', esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const load = () => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.map(C.cleanSource).filter(Boolean) : []; } catch { return []; } };
const last = (k, d) => { try { return localStorage.getItem(`openduru-${k}`) || d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(`openduru-${k}`, v); } catch { /* 다음에 다시 고른다 */ } };

export function setupCite({ editor, notify, dialog, pickFiles }) {
  const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { notify('자료 목록을 저장하지 못했습니다.'); } };

  async function sourceDialog(now = null) {
    const fd = await dialog(now ? '자료 고치기' : '자료 더하기', `
      ${group('자료 종류', `<div class="hd-line">${C.KINDS.map(([v, t]) => radio('kind', v, t, v === (now?.kind || 'book'))).join('')}</div>`)}
      <div class="hd-stack cite-in">${C.FIELDS.map(([k, t]) => field(k, t, now?.[k] || '', k === 'title' ? 'required' : k === 'authors' ? 'placeholder="예: 김하늘; 이바다"' : '')).join('')}</div>`, { okLabel: now ? '고치기' : '더하기', width: 520, onOpen: (f) => {
      const show = () => { for (const [k] of C.FIELDS) { const l = f.elements[k].closest('label'); l.hidden = !C.USES[f.kind.value].includes(k); if (k === 'publisher') l.querySelector('span').textContent = { thesis: '학교', web: '누리집 이름', report: '낸 기관' }[f.kind.value] || '펴낸 곳'; } };
      for (const r of f.querySelectorAll('[name=kind]')) r.addEventListener('change', show); show();
      f.elements.authors.focus();
    } });
    if (!fd) return null;
    const use = C.USES[fd.get('kind')];
    return C.cleanSource({ id: now?.id, kind: fd.get('kind'), ...Object.fromEntries(C.FIELDS.map(([k]) => [k, use.includes(k) ? fd.get(k) : ''])) });
  }

  async function sources() {
    if (!editor.onlyBody('참고 문헌을 넣을')) return;
    let list = load(), pick = null, style = last('cite-style', 'date'), marks = null;
    for (;;) {
      const cited = C.citedIn(editor.ops, list), order = C.sorted(list), t = C.tails(list), on = (s) => (marks ? marks.has(s.id) : cited.has(s.id));
      const fd = await dialog('참고 문헌', `
        <div class="hd-line">${select('style', '적는 방식', C.STYLES, style)}${field('q', '찾기')}</div>
        <div class="cite-list" role="group" aria-label="자료 목록">${order.map((s) => `<div data-q="${esc(C.plain(C.entry(s, style)).toLowerCase())}"><input type="checkbox" name="use" value="${esc(s.id)}" ${on(s) ? 'checked' : ''} aria-label="목록에 넣기"/><label><input type="radio" name="one" value="${esc(s.id)}" ${s.id === (pick || order[0].id) ? 'checked' : ''}/><span>${C.entry(s, style, t.get(s.id) || '').map((x) => (x.i ? `<i>${esc(x.t)}</i>` : esc(x.t))).join('')}${cited.has(s.id) ? '<em>인용함</em>' : ''}</span></label></div>`).join('') || '<p class="hint">자료 없음</p>'}</div>
        <div class="hd-line">${field('page', '인용한 쪽', '', 'size="8" placeholder="예: 12-15"')}${radio('where', 'text', '본문에', true)}${radio('where', 'note', '각주로')}</div>
        <div class="hd-line">${check('title', '목록 위에 ‘참고 문헌’ 제목 넣기', true)}</div>`, { okLabel: '인용 넣기', width: 640, side: actions([['list', '목록 만들기', !list.length], ['add', '더하기…'], ['edit', '고치기…', !list.length], ['remove', '지우기', !list.length], ['read', '불러오기…'], ['restyle', '넣은 인용 바꾸기', !cited.size]]), onOpen: (f) => {
        f.querySelector('.hd-ok').disabled = !list.length;
        f.elements.q.addEventListener('input', () => { const q = f.elements.q.value.trim().toLowerCase(); for (const d of f.querySelectorAll('.cite-list > div')) d.hidden = !!q && !d.dataset.q.includes(q); });
        f.elements.style.addEventListener('change', () => { f.elements.act.value = 'style'; f.requestSubmit(); });
      } });
      if (!fd) return;
      const act = fd.get('act'); style = fd.get('style'); keep('cite-style', style);
      pick = fd.get('one'); marks = new Set(fd.getAll('use'));
      const now = list.find((s) => s.id === pick);
      if (act === 'style') continue;
      if (act === 'add') { const s = await sourceDialog(); if (s) { list = [...list, s]; pick = s.id; save(list); } continue; }
      if (act === 'edit') { const s = now && await sourceDialog(now); if (s) { list = list.map((x) => (x.id === s.id ? s : x)); save(list); } continue; }
      if (act === 'remove') { if (now && await dialog('자료 지우기', `<p>자료를 지우시겠습니까?</p><p>${esc(now.title)}</p>`, { okLabel: '지우기', width: 380, danger: true })) { list = list.filter((x) => x.id !== now.id); save(list); pick = null; } continue; }
      if (act === 'read') {
        const [f] = await pickFiles({ exts: ['bib', 'ris', 'txt'], multiple: false, title: '자료 파일 고르기', label: 'BibTeX·RIS' });
        if (!f) continue;
        const { decodeText } = await import('./records.js'), got = C.readSources(decodeText(f.bytes)), had = new Set(list.map((s) => `${s.title}/${s.year}`)), fresh = got.filter((s) => !had.has(`${s.title}/${s.year}`));
        list = [...list, ...fresh]; save(list);
        notify(got.length ? `자료 ${fresh.length}개를 더했습니다.${got.length > fresh.length ? ` 이미 있는 ${got.length - fresh.length}개는 뺐습니다.` : ''}` : '자료가 없습니다. BibTeX(.bib)나 RIS(.ris) 파일을 고르십시오.');
        continue;
      }
      if (act === 'restyle') {
        if (!editor.onlyBody('인용의 방식을 바꿀', false)) return;
        let n = null; editor.edit((c) => { n = C.restyle(editor.ops, list, style, places(editor.ops).filter((x) => x.p)); return n.cites || n.rows ? { ...c, off: 0 } : false; }, { table: true, batch: true });
        notify(n?.cites || n?.rows ? `본문의 인용 ${n.cites}곳과 목록·각주 ${n.rows}줄을 바꿨습니다.` : '바꿀 인용이 없습니다.');
        return;
      }
      if (act === 'list') {
        const use = list.filter((s) => marks.has(s.id));
        if (!use.length) { notify('목록에 넣을 자료에 표시(✓)하십시오.'); continue; }
        if (!editor.onlyBody('목록을 만들', false)) return;
        // 같은 이름·연도를 가르는 a, b는 모아 둔 자료 전체에서 정해야 본문 인용과 맞는다
        editor.edit((p) => C.putList(editor.ops, p, use, { style, title: fd.has('title') ? '참고 문헌' : '', tails: t }));
        return;
      }
      if (!now) return;
      if (fd.get('where') === 'note') {
        if (!editor.onlyBody('각주를 넣을', false)) return;
        editor.insertNote('footnote'); editor.typeText(C.plain(C.entry(now, style, t.get(now.id) || '')) + (fd.get('page').trim() ? ` ${fd.get('page').trim()}쪽.` : ''));
      } else editor.typeText(C.cite(now, style, { page: fd.get('page'), tail: t.get(now.id) || '' }));
      return;
    }
  }
  return { async command(cmd) { if (cmd !== 'sources') return false; await sources(); if (!document.querySelector('.od-dlg')) editor.focus(); return true; } };
}
