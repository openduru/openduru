// 주소록: 메일 머지와 이름표에 쓸 사람들. 이 PC에만 모아 두고 설정 파일에는 담지 않는다.
import { field, actions } from './hwp-dialog.js';
import { NAMES, person as row, fromSheet } from './records.js';

const KEY = 'openduru-address-book', esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function loadBook() { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.map(row).filter((r) => r[0]) : []; } catch { return []; } }
/** 창을 연다. 메일 머지에 쓰기를 누르면 { name, sheets }, 닫으면 null. readFile() → 자료 파일의 { sheets } | null */
export async function addressBook(dialog, notify, readFile) {
  let list = loadBook(), pick = 0;
  const save = () => { list.sort((a, b) => a[0].localeCompare(b[0], 'ko')); try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { notify('주소록을 저장하지 못했습니다.'); } };
  const one = async (now) => {
    const fd = await dialog(now ? '사람 고치기' : '사람 더하기', `<div class="hd-stack cite-in">${NAMES.map((n, i) => field(`f${i}`, n, now?.[i] || '', i ? '' : 'required')).join('')}</div>`, { okLabel: now ? '고치기' : '더하기', width: 460 });
    const r = fd && row(NAMES.map((_, i) => fd.get(`f${i}`)));
    return r?.[0] ? r : null;
  };
  for (;;) {
    const fd = await dialog('주소록', `${field('q', '찾기')}
      <div class="hd-rows book"><table><thead><tr><th></th>${NAMES.map((n) => `<th>${n}</th>`).join('')}</tr></thead><tbody>${list.map((r, i) => `<tr data-q="${esc(r.join(' ').toLowerCase())}"><td><input type="radio" name="one" value="${i}" ${i === pick ? 'checked' : ''} aria-label="${esc(r[0])}"/></td>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>${list.length ? '' : '<p class="hint">주소록이 비어 있습니다.</p>'}</div>`, { okLabel: '머지하기', width: 720, side: actions([['add', '더하기…'], ['edit', '고치기…', !list.length], ['remove', '지우기', !list.length], ['read', '불러오기…']]), onOpen: (f) => {
      f.querySelector('.hd-ok').disabled = !list.length;
      f.elements.q.addEventListener('input', () => { const q = f.elements.q.value.trim().toLowerCase(); for (const t of f.querySelectorAll('tbody tr')) t.hidden = !!q && !t.dataset.q.includes(q); });
      f.querySelector('tbody').addEventListener('click', (e) => { const r = e.target.closest('tr')?.querySelector('input'); if (r) r.checked = true; });
    } });
    if (!fd) return null;
    const act = fd.get('act'); pick = Number(fd.get('one')) || 0;
    if (act === 'add') { const r = await one(); if (r) { list.push(r); save(); pick = list.indexOf(r); } }
    else if (act === 'edit') { const r = list[pick] && await one(list[pick]); if (r) { list[pick] = r; save(); pick = list.indexOf(r); } }
    else if (act === 'remove') { if (list[pick] && await dialog('주소록에서 지우기', `<p>‘${esc(list[pick][0])}’ 줄을 지우시겠습니까?</p>`, { okLabel: '지우기', width: 340, danger: true })) { list.splice(pick, 1); save(); pick = 0; } }
    else if (act === 'read') {
      const d = await readFile(); if (!d) continue;
      const had = new Set(list.map((r) => r.join('\t'))), got = d.sheets.flatMap(fromSheet), fresh = got.filter((r) => !had.has(r.join('\t')));
      list.push(...fresh); save(); notify(`${fresh.length}명을 더했습니다.${got.length > fresh.length ? ` 이미 있는 ${got.length - fresh.length}명은 뺐습니다.` : ''}`);
    } else return { name: '주소록', sheets: [{ name: '주소록', names: NAMES, list }] };
  }
}
