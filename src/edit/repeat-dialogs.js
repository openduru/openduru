// 되풀이하는 일의 창: 문서 끼워 넣기, 상용구, 메일 머지, 라벨, 문서마당
import { either } from '../i18n/index.js';
import { group, num, radio, check, field, select } from './hwp-dialog.js';
import { askName } from './table-dialogs.js';
import { LABELS, labelFits } from './repeat-ops.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const load = (k, d) => { try { return localStorage.getItem(`openduru-${k}`) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(`openduru-${k}`, v); } catch { /* 저장 못 함 */ } };
const ACT = '<input type="hidden" name="act" value=""/>';
const act = (v, t) => `<button type="button" data-act="${v}">${t}</button>`;

/** 끼워 넣을 파일들과 방법. files: [{ name, … }], pick(): 파일 더 고르기 → { files, how, mark } */
export async function insertFileDialog(dialog, files, pick, { page = true } = {}) {
  const list = [...files], on = (k, d) => load(`insertfile-${k}`, d) === '1';
  const fd = await dialog('문서 끼워 넣기', `
    ${group('넣을 문서', `<div class="hd-withlist"><select name="file" size="6" class="hd-list" aria-label="넣을 문서"></select>
      <span><button type="button" data-do="add">더하기…</button><button type="button" data-do="up">위로</button><button type="button" data-do="down">아래로</button><button type="button" data-do="del">빼기</button></span></div>`)}
    ${group('선택 사항', `<div class="hd-checks">
      ${check('keepCharShape', '글자 모양 유지', on('char', '1'))}${check('keepParaShape', '문단 모양 유지', on('para', '1'))}
      ${check('copyStyles', '스타일 유지', on('style', '0'))}
      ${check('keepPageShape', '쪽 모양 유지', page && on('page', '0'), !page)}
      ${check('mark', '파일 이름으로 책갈피 넣기', on('mark', '0'))}</div>
      ${page ? '' : '<p class="hint">표나 글상자 안에서는 쪽 모양을 유지할 수 없습니다.</p>'}`)}`, { okLabel: '넣기', width: 480, onOpen: (form) => {
    const s = form.file, show = (i) => { s.innerHTML = list.map((f, k) => `<option value="${k}">${esc(f.name)}</option>`).join(''); s.selectedIndex = Math.max(0, Math.min(i, list.length - 1)); form.querySelector('.hd-ok').disabled = !list.length; };
    form.addEventListener('click', async (e) => {
      const what = e.target.closest('[data-do]')?.dataset.do, i = s.selectedIndex;
      if (what === 'add') { const n = list.length; list.push(...await pick()); show(n); }
      if (what === 'del' && i >= 0) { list.splice(i, 1); show(i); }
      const to = what === 'up' ? i - 1 : what === 'down' ? i + 1 : -1;
      if (i >= 0 && to >= 0 && to < list.length) { [list[i], list[to]] = [list[to], list[i]]; show(to); }
    });
    show(0);
  } });
  if (!fd || !list.length) return null;
  const has = (k) => fd.has(k);
  for (const [k, v] of [['char', 'keepCharShape'], ['para', 'keepParaShape'], ['style', 'copyStyles'], ['mark', 'mark'], ...(page ? [['page', 'keepPageShape']] : [])]) save(`insertfile-${k}`, has(v) ? '1' : '0');
  return { files: list, how: { keepCharShape: has('keepCharShape'), keepParaShape: has('keepParaShape'), copyStyles: has('copyStyles'), keepPageShape: page && has('keepPageShape') }, mark: has('mark') };
}

/** 상용구 등록·고치기. now: 고칠 것, text: 고른 글, plain: 글자 상용구로도 담을 수 있는가 → { kind, key, desc, text } */
export async function phraseDialog(dialog, { now = null, text = '', plain = true, body = true, taken = () => false } = {}) {
  const kind = now?.kind || (plain && load('phrase-kind', 'body') === 'text' ? 'text' : body ? 'body' : 'text');
  const fd = await dialog(now ? '상용구 고치기' : '상용구 등록', `
    ${group('종류', `<div class="hd-stack">${radio('kind', 'text', '글자 상용구 (글만)', kind === 'text', !plain || (!!now && now.kind !== 'text'))}${radio('kind', 'body', '본문 상용구 (모양·표·그림 포함)', kind === 'body', !body || (!!now && now.kind !== 'body'))}</div>`)}
    ${field('key', '준말', now?.key || '', 'maxlength="10" placeholder="예: ㅎㄱㅈ"')}
    ${field('desc', '설명', now?.desc || '', 'maxlength="60"')}
    <label class="hd-stack"><b>본말</b><textarea name="text" rows="5" ${kind === 'text' && (now || !text) ? '' : 'readonly'}>${esc(now?.text ?? text)}</textarea></label>
    <p class="hint" data-hint></p>`, { okLabel: now ? '고치기' : '등록', width: 460, onOpen: (form) => {
    const hint = form.querySelector('[data-hint]'), base = hint.textContent, ok = form.querySelector('.hd-ok');
    const see = () => { const k = form.key.value.trim(); ok.disabled = !k || !form.text.value; hint.textContent = k && taken(k) ? `'${k}'은(는) 이미 있는 준말입니다.` : base; };
    form.addEventListener('input', see); see();
    form.key.focus();
  } });
  const key = fd && String(fd.get('key') || '').trim();
  if (!key) return null;
  if (!now) save('phrase-kind', fd.get('kind'));
  return { kind: now?.kind || fd.get('kind'), key, desc: String(fd.get('desc') || '').trim(), text: String(fd.get('text') || '').replace(/\r\n?/g, '\n') };
}
/** 상용구 목록 → { act: 'put' | 'add' | 'edit' | 'del' | 'up' | 'down' | 'load' | 'save', id } */
export async function phraseListDialog(dialog, list, id = null) {
  const fd = await dialog('상용구', `
    <label class="hd-f"><span>찾기</span><input type="search" data-q autocomplete="off" placeholder="준말·설명·본말"/></label>
    <div class="hd-table" role="radiogroup" aria-label="상용구 목록">${list.length ? '' : '<p class="hint">상용구 없음</p>'}
      ${list.map((x, i) => `<label data-s="${esc(`${x.key} ${x.desc} ${x.text}`.toLowerCase())}"><input type="radio" name="id" value="${x.id}" ${x.id === id || (id == null && !i) ? 'checked' : ''}/><b>${esc(x.key)}</b><em>${x.kind === 'text' ? '글자' : '본문'}</em><span>${esc(x.desc || x.text.replace(/\s+/g, ' ').slice(0, 80))}</span></label>`).join('')}</div>
    <pre class="hd-pre" data-see></pre>`, { okLabel: '넣기', width: 560, side: `${ACT}${act('add', '추가…')}${act('edit', '고치기…')}${act('del', '지우기')}${act('up', '위로')}${act('down', '아래로')}${act('load', '불러오기…')}${act('save', '파일로 저장…')}`, onOpen: (form) => {
    const q = form.querySelector('[data-q]'), pre = form.querySelector('[data-see]');
    const see = () => {
      const x = list.find((p) => p.id === form.querySelector('[name=id]:checked')?.value);
      pre.textContent = x?.text || '';
      form.querySelector('.hd-ok').disabled = !x;
      for (const a of ['edit', 'del', 'up', 'down']) form.querySelector(`[data-act=${a}]`).disabled = !x;
      form.querySelector('[data-act=save]').disabled = !list.length;
    };
    q.addEventListener('input', () => {
      const w = q.value.trim().toLowerCase(), rows = [...form.querySelectorAll('[data-s]')];
      for (const r of rows) r.hidden = !r.dataset.s.includes(w);
      const now = rows.find((r) => !r.hidden && r.querySelector('input').checked) || rows.find((r) => !r.hidden);
      for (const r of rows) r.querySelector('input').checked = r === now;
      see();
    });
    form.addEventListener('change', see);
    form.addEventListener('dblclick', (e) => { if (e.target.closest('[data-s]')) form.requestSubmit(); });
    see(); form.querySelector('[name=id]:checked')?.scrollIntoView({ block: 'nearest' });
  } });
  return fd && { act: fd.get('act') || 'put', id: fd.get('id') };
}

/** 메일 머지 표시 달기. names: 자료 파일의 항목 이름 → 이름 | { load: true } */
export async function markDialog(dialog, names) {
  const fd = await dialog('메일 머지 표시 달기', `
    ${field('name', '이름', '', 'maxlength="40" placeholder="예: 이름, 주소"')}
    ${names.length ? `<label class="hd-stack"><b>자료 파일의 항목</b><select name="from" size="8" class="hd-list">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>` : ''}`, { okLabel: '넣기', width: 420, side: `${ACT}${act('load', '자료 읽기…')}`, onOpen: (form) => {
    const ok = form.querySelector('.hd-ok'), see = () => { ok.disabled = !form.elements.name.value.trim(); };
    form.addEventListener('input', see); see();
    form.from?.addEventListener('change', () => { form.elements.name.value = form.from.value; see(); });
    form.from?.addEventListener('dblclick', () => form.requestSubmit());
  } });
  if (!fd) return null;
  if (fd.get('act') === 'load') return { load: true };
  return String(fd.get('name') || '').replace(/[{}\n]/g, '').trim() || null;
}

/** 메일 머지 만들기. fields: 문서의 표시들, sheets: [{ name, names, list }], label: 라벨 칸 수(라벨이 아니면 0) → { sheet, rows: [번호], map: { 표시: 항목 번호 }, label, goOn } */
export async function mergeDialog(dialog, fields, sheets, fileName, label) {
  const first = Math.max(0, sheets.findIndex((s) => fields.some((f) => s.names.includes(f)) && s.list.length));
  const fd = await dialog('메일 머지 만들기', `
    <div class="hd-line"><b>자료</b><span class="hd-ell" title="${esc(fileName)}">${esc(fileName)}</span></div>
    ${sheets.length > 1 ? select('sheet', '시트', sheets.map((s, i) => [i, `${esc(s.name)} (${s.list.length}줄)`]), first) : `<input type="hidden" name="sheet" value="${first}"/>`}
    ${group('표시마다 넣을 항목', '<div class="hd-map" data-map></div>')}
    ${group('넣을 줄', '<div class="hd-line"><label class="hd-c"><input type="checkbox" data-all checked/>모두</label><output data-count></output></div><div class="hd-rows" data-rows></div>')}
    <div class="hd-checks">${label ? check('label', `라벨 용지에 채우기 (한 쪽에 ${label}개)`, true) : ''}${check('goOn', '쪽 번호 잇기', load('merge-goon', '0') === '1')}</div>`, { okLabel: '만들기', width: 620, onOpen: (form) => {
    const map = form.querySelector('[data-map]'), rows = form.querySelector('[data-rows]'), all = form.querySelector('[data-all]'), count = form.querySelector('[data-count]');
    const see = () => { const b = [...rows.querySelectorAll('input')], n = b.filter((x) => x.checked).length; all.checked = n === b.length && n > 0; all.indeterminate = n > 0 && n < b.length; count.textContent = `${b.length}줄 가운데 ${n}줄`; form.querySelector('.hd-ok').disabled = !n; };
    const show = () => {
      const s = sheets[Number(form.sheet.value)], same = (f) => { const t = (x) => x.replace(/\s/g, '').toLowerCase(); return s.names.findIndex((n) => t(n) === t(f)); };
      map.innerHTML = fields.map((f, i) => select(`map${i}`, esc(f), [[-1, '(그대로 둠)'], ...s.names.map((n, k) => [k, esc(n)])], same(f))).join('');
      rows.innerHTML = `<table><thead><tr><th></th>${s.names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${s.list.map((r, i) => `<tr><td><input type="checkbox" name="row" value="${i}" checked aria-label="${i + 1}번째 줄"/></td>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      see();
    };
    form.sheet.addEventListener('change', show);
    all.addEventListener('change', () => { for (const b of rows.querySelectorAll('input')) b.checked = all.checked; see(); });
    rows.addEventListener('change', see);
    show();
  } });
  if (!fd) return null;
  save('merge-goon', fd.has('goOn') ? '1' : '0');
  return { sheet: Number(fd.get('sheet')), rows: fd.getAll('row').map(Number), map: Object.fromEntries(fields.map((f, i) => [f, Number(fd.get(`map${i}`))]).filter(([, k]) => k >= 0)), label: fd.has('label'), goOn: fd.has('goOn') };
}

/** 원고지 창. hasText면 지금 문서의 글을 옮길 수 있다 → { sheet, ink, move, indent } | null */
export async function manuscriptDialog(dialog, sheets, inks, hasText = false) {
  const pic = (s, ink) => { const w = 40, c = w / s.cols, g = (s.gap / s.cell) * c, H = s.rows * (c + g) - g; return `<svg viewBox="-1 -1 ${w + 2} ${H + 2}" aria-hidden="true" style="max-height:110px">${Array.from({ length: s.rows }, (_, r) => `<rect x="0" y="${r * (c + g)}" width="${w}" height="${c}" fill="#fff" stroke="${ink}" stroke-width=".25"/><path d="${Array.from({ length: s.cols - 1 }, (_, i) => `M${(i + 1) * c} ${r * (c + g)}v${c}`).join('')}" stroke="${ink}" stroke-width=".2"/>`).join('')}</svg>`; };
  const last = load('manuscript-last', '400'), at = Math.max(0, sheets.findIndex((s) => s.id === last));
  const fd = await dialog('원고지 새 문서', `<div class="hd-cards looks" role="radiogroup" aria-label="원고지 종류">${sheets.map((s, i) => `<label><input type="radio" name="sheet" value="${i}" ${i === at ? 'checked' : ''}/><span>${pic(s, inks[0][0])}<b>${s.name}</b></span></label>`).join('')}</div>
    <div class="hd-line">${inks.map(([c, t], i) => `<label class="hd-c"><input type="radio" name="ink" value="${c}" ${i ? '' : 'checked'}/><i style="display:inline-block;width:12px;height:12px;border-radius:2px;background:${c}"></i>${t}</label>`).join('')}</div>
    ${hasText ? `<div class="hd-line">${check('move', '지금 문서의 글을 옮겨 담기', false)}${check('indent', '문단의 첫 칸 비우기', true)}</div>` : ''}`, { okLabel: '만들기', width: 560, onOpen: (form) => { const e = form.elements, show = () => { if (e.move) e.indent.disabled = !e.move.checked; }; form.addEventListener('change', show); show(); } });
  if (!fd) return null;
  const sheet = sheets[Number(fd.get('sheet'))];
  save('manuscript-last', sheet.id);
  return { sheet, ink: fd.get('ink'), move: fd.has('move'), indent: fd.has('indent') };
}
/** 라벨 문서 만들기 → { label, line, pages } */
export async function labelDialog(dialog) {
  const read1 = (k) => { try { return JSON.parse(load(k, '')); } catch { return null; } };
  const own = read1('label-own') || { ...LABELS[0] };
  let mine = (read1('label-mine') || []).filter((l) => l?.name && labelFits(l));
  const kindOf = (v) => (v === 'own' ? null : v.startsWith('my') ? mine[Number(v.slice(2))] : LABELS[Number(v)]);
  const now = load('label-last', '0');
  const N = [['top', '위쪽 여백', 0, 200], ['left', '왼쪽 여백', 0, 150], ['w', '이름표 폭', 5, 210], ['h', '이름표 길이', 5, 297], ['gapX', '가로 사이', 0, 50], ['gapY', '세로 사이', 0, 50]];
  const fd = await dialog('라벨 문서 만들기', `<div class="hd-two"><div class="hd-stack">
      <label class="hd-stack"><b>라벨 용지(A4)</b><select name="kind" size="12" class="hd-list"></select></label>
      ${num('pages', '쪽 수', 1, { min: 1, max: 50 })}
      ${check('line', '이름표 둘레에 선 긋기', false)}</div>
    <div class="hd-stack"><div class="hd-labelsee" data-see></div>
      ${group('크기', `<div class="hd-grid" data-own>${N.map(([k, t, min, max]) => num(k, t, own[k], { min, max, step: 0.1, unit: 'mm' })).join('')}${num('cols', '칸 수', own.cols, { min: 1, max: 20 })}${num('rows', '줄 수', own.rows, { min: 1, max: 40 })}</div>`)}</div></div>
    <p class="hint" data-hint></p>`, { okLabel: '만들기', width: 720, side: '<button type="button" data-do="keep">크기 담기…</button><button type="button" data-do="drop">지우기</button>', onOpen: (form) => {
    const fill = (on) => { form.kind.innerHTML = [...LABELS.map((l, i) => [String(i), l.name]), ...mine.map((l, i) => [`my${i}`, `${l.name} (내 용지)`]), ['own', '직접 정하기']].map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(''); form.kind.value = on; if (form.kind.selectedIndex < 0) form.kind.value = '0'; };
    fill(now);
    form.addEventListener('click', async (e) => {
      const what = e.target.closest('[data-do]')?.dataset.do;
      if (what === 'keep') {
        const l = read(), name = await askName(dialog, '라벨 용지 담기', `내 라벨 ${mine.length + 1}`);
        if (!name) { form.focus(); return; }
        mine = [...mine, { ...l, name }]; fill(`my${mine.length - 1}`);
      } else if (what === 'drop') { mine = mine.filter((_, i) => `my${i}` !== form.kind.value); fill('own'); }
      else return;
      save('label-mine', JSON.stringify(mine)); show(); form.focus();
    });
    const see = form.querySelector('[data-see]'), hint = form.querySelector('[data-hint]');
    const read = () => Object.fromEntries([...N.map(([k]) => k), 'cols', 'rows'].map((k) => [k, Number(form.elements[k].value) || 0]));
    const show = (e) => {
      const set = kindOf(form.kind.value), free = !set;
      if (set && !['line', 'pages'].includes(e?.target?.name)) for (const [k, v] of Object.entries(set)) if (form.elements[k] && k !== 'name') form.elements[k].value = Math.round(v * 10) / 10;
      for (const i of form.querySelectorAll('[data-own] input')) i.disabled = !free;
      form.querySelector('[data-do=drop]').disabled = !form.kind.value.startsWith('my');
      const l = free ? read() : set, fits = labelFits(l) && l.cols >= 1 && l.rows >= 1 && l.cols * l.rows <= 400;
      see.innerHTML = `<svg viewBox="-2 -2 214 301" role="img" aria-label="라벨 용지 모양"><rect width="210" height="297" fill="#fff" stroke="#555"/>${fits ? Array.from({ length: l.rows * l.cols }, (_, i) => `<rect x="${l.left + (i % l.cols) * (l.w + l.gapX)}" y="${l.top + Math.floor(i / l.cols) * (l.h + l.gapY)}" width="${l.w}" height="${l.h}" rx="2" fill="#e8f1ef" stroke="#0d9488"/>`).join('') : ''}</svg>`;
      hint.textContent = fits ? '' : 'A4 용지를 벗어나는 크기입니다.';
      form.querySelector('.hd-ok').disabled = !fits;
      form.querySelector('[data-do=keep]').disabled = !fits;
    };
    form.addEventListener('input', show); show();
  } });
  if (!fd) return null;
  const kind = fd.get('kind');
  save('label-last', kind);
  const line = fd.has('line'), pages = Math.max(1, Math.min(50, Number(fd.get('pages')) || 1));
  if (kind !== 'own') return { label: kindOf(kind), line, pages };
  const label = Object.fromEntries([...N.map(([k]) => k), 'cols', 'rows'].map((k) => [k, Number(fd.get(k)) || 0]));
  save('label-own', JSON.stringify(label));
  return { label, line, pages };
}

/** 문서마당. list: [{ id, group, name, desc, mine }], add: 지금 문서를 내 서식으로 담을 수 있는가 → { id, act: 'open' | 'add' | 'del' } */
export async function madangDialog(dialog, list, { add = false, tab = null } = {}) {
  const last = load('madang-last', '').split('|'), groups = [...new Set(list.map((t) => t.group))], names = ['모두', ...(list.some((t) => last.includes(t.id)) ? ['최근에 쓴 서식'] : []), ...groups];
  const fd = await dialog('문서마당', `
    <label class="hd-f"><span>찾기</span><input type="text" data-find placeholder="서식 이름" autocomplete="off"/></label>
    <div class="hd-goto"><select data-group size="8" class="hd-list" aria-label="꾸러미">${names.map((g) => `<option ${g === (tab || '모두') ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
      <div class="hd-mad" role="radiogroup" aria-label="서식">${list.map((t) => `<label data-g="${esc(t.group)}" data-id="${t.id}"><input type="radio" name="id" value="${t.id}"/><b>${esc(t.name)}</b></label>`).join('')}<p class="hint" data-none hidden>${list.length ? '이 꾸러미에 서식 없음' : '서식은 준비 중입니다. 지금 연 문서는 내 서식으로 담을 수 있습니다.'}</p></div></div>`, { okLabel: '열기', width: 600, side: `${ACT}<button type="button" data-act="add" ${add ? '' : 'disabled'}>담기…</button>${act('del', '지우기')}`, onOpen: (form) => {
    const find = form.querySelector('[data-find]'), box = form.querySelector('.hd-mad'), g = form.querySelector('[data-group]'), cards = [...form.querySelectorAll('[data-g]')];
    const see = () => { const t = list.find((x) => x.id === form.querySelector('[name=id]:checked')?.value); form.querySelector('.hd-ok').disabled = !t; form.querySelector('[data-act=del]').disabled = !t?.mine; };
    const show = () => {
      const want = find.value.replace(/\s+/g, ''), late = g.value === '최근에 쓴 서식', order = late ? last.map((id) => cards.find((c) => c.dataset.id === id)).filter(Boolean) : cards;
      for (const c of cards) { c.hidden = want ? !c.textContent.replace(/\s+/g, '').includes(want) : late ? !order.includes(c) : g.value !== '모두' && c.dataset.g !== g.value; c.querySelector('input').checked = false; }
      for (const c of want ? cards : order) box.appendChild(c);
      g.disabled = !!want;
      const first = (want ? cards : order).find((c) => !c.hidden);
      if (first) first.querySelector('input').checked = true;
      form.querySelector('[data-none]').hidden = !!first || !!want;
      see();
    };
    g.addEventListener('change', show); find.addEventListener('input', show); form.addEventListener('change', see);
    form.addEventListener('dblclick', (e) => { if (e.target.closest('[data-g]')) form.requestSubmit(); });
    show();
  } });
  if (fd && !fd.get('act') && fd.get('id')) save('madang-last', [fd.get('id'), ...last.filter((x) => x && x !== fd.get('id'))].slice(0, 6).join('|'));
  return fd && { id: fd.get('id'), act: fd.get('act') || 'open' };
}
/** groups: 담을 묶음을 고르게 할 때, 이미 있는 묶음들 */
export async function nameDialog(dialog, title, value, groups = null) {
  const fd = await dialog(title, `${field('name', '이름', value, 'maxlength="40"')}${groups ? `${field('group', either('묶음', 'Category'), groups[0], 'maxlength="20" list="hd-groups"')}<datalist id="hd-groups">${groups.map((g) => `<option value="${esc(g)}"></option>`).join('')}</datalist>` : ''}${field('desc', '설명', '', 'maxlength="60"')}`, { okLabel: '담기', width: 380 });
  const name = fd && String(fd.get('name') || '').trim();
  return name ? { name, desc: String(fd.get('desc') || '').trim(), ...(groups ? { group: String(fd.get('group') || '').trim() || groups[0] } : {}) } : null;
}

/** 메일 머지의 자료를 어디서 가져올지 → 'file' | 'book' | null */
export async function dataFromDialog(dialog) {
  const fd = await dialog('메일 머지 자료', group('자료', `<div class="hd-stack">${radio('from', 'file', '엑셀·CSV·DBF 파일', load('merge-from', 'file') !== 'book')}${radio('from', 'book', '주소록', load('merge-from', 'file') === 'book')}</div>`), { okLabel: '다음', width: 340 });
  if (fd) save('merge-from', fd.get('from'));
  return fd && fd.get('from');
}
