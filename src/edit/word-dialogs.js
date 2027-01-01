// 수식과 한자 창
import { either } from '../i18n/index.js';
import { group, num, radio, check, field, colorField, select } from './hwp-dialog.js';
import { PALETTE, putTool, nextHole, fromColor } from './equation-ops.js';
import { FORMS, isKs } from './hanja-ops.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const load = (k, d) => { try { return localStorage.getItem(`openduru-${k}`) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(`openduru-${k}`, v); } catch { /* 저장 못 함 */ } };

/** 수식 편집기. now: 고칠 수식, draw(글, 크기, 색) → 그림 → { script, fontSize, color } */
export async function equationDialog(dialog, now, base, draw) {
  const size = now?.fontSize ?? base, color = now ? fromColor(now.color) : '#000000';
  const tools = (i) => PALETTE[i][1].map(([n, , look], k) => `<button type="button" data-tool="${i}.${k}" title="${esc(n)}" aria-label="${esc(n)}">${draw(look, 1000, '#111111') || esc(n)}</button>`).join('');
  const fd = await dialog(now ? '수식 고치기' : '수식', `
    <div class="hd-eq-tabs" role="tablist">${PALETTE.map(([n], i) => `<button type="button" role="tab" data-set="${i}" aria-selected="${!i}">${n}</button>`).join('')}</div>
    <div class="hd-eq-tools" role="group" aria-label="수식 도구">${tools(0)}</div>
    <div class="hd-eq-look" role="img" aria-label="미리 보기"></div>
    <label class="hd-eq-text"><span>수식 글 <small>예: x = {-b +- sqrt {b^2 -4ac}} over {2a}</small></span><textarea name="script" rows="3" spellcheck="false" autocomplete="off">${esc(now?.script ?? '')}</textarea></label>
    <div class="hd-line">${num('size', '글자 크기', size / 100, { min: 4, max: 127, step: 0.5, unit: 'pt' })}<div class="hd-f"><span>글자 색</span>${colorField('color', color)}</div></div>
    <p class="hint">한 칸 띄우기 ~, 줄 바꾸기 #</p>`, { okLabel: now ? '고치기' : '넣기', width: 620, onOpen: (form) => {
    const t = form.script, look = form.querySelector('.hd-eq-look'), box = form.querySelector('.hd-eq-tools'), ok = form.querySelector('.hd-ok');
    const show = () => {
      ok.disabled = !t.value.trim();
      const svg = t.value.trim() && draw(t.value, Math.round((Number(form.size.value) || 10) * 100), form.elements.color.value || '#000000');
      look.innerHTML = svg || '';
    };
    t.addEventListener('input', show); form.addEventListener('change', show);
    form.addEventListener('click', (e) => {
      const set = e.target.closest('[data-set]'), b = e.target.closest('[data-tool]');
      if (set) { for (const x of form.querySelectorAll('[data-set]')) x.setAttribute('aria-selected', String(x === set)); box.innerHTML = tools(Number(set.dataset.set)); }
      if (b) {
        const [i, k] = b.dataset.tool.split('.').map(Number), [text, caret] = putTool(t.value, t.selectionStart, t.selectionEnd, PALETTE[i][1][k][1]);
        t.value = text; t.focus(); t.setSelectionRange(caret, caret); show();
      }
    });
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey) { const i = nextHole(t.value, t.selectionEnd); if (i >= 0) { e.preventDefault(); e.stopPropagation(); t.setSelectionRange(i, i); } }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
      if (e.key === 'Escape' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); if (t.value.trim()) form.requestSubmit(); }
    });
    show(); queueMicrotask(() => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
  } });
  const script = fd && String(fd.get('script') || '').trim();
  return script ? { script, fontSize: Math.round(Math.min(127, Math.max(4, Number(fd.get('size')) || 10)) * 100), color: fd.get('color') || '#000000' } : null;
}

const forms = (on) => group('입력 형식', `<div class="hd-line">${FORMS.map(([v, t]) => radio('form', v, t, v === on)).join('')}</div>`);
const rows = (list) => list.map(({ h, t }) => `<option value="${esc(h)}" class="${[...h].every(isKs) ? '' : 'rare'}">${esc(h)}${t ? `　${esc(t)}` : ''}</option>`).join('');

/** 한자로 바꾸기. words: 바꿀 수 있는 한글들(앞의 것이 알맞음), more: 고른 글을 이어서 바꾸는 중 → { word, han, form } | { skip } */
export async function hanjaDialog(dialog, dict, words, more = false) {
  const fd = await dialog('한자로 바꾸기', `
    ${words.length > 1 ? select('word', '바꿀 글', words.map((w, i) => [i, w]), 0) : `<p class="hd-ko">${esc(words[0])}</p><input type="hidden" name="word" value="0"/>`}
    <label class="hd-stack"><b>한자 목록</b><select name="han" size="10" class="hd-list hanja" aria-label="한자 목록"></select></label>
    <div class="hd-line">${check('ks', '자주 쓰는 한자만', load('hanja-ks', '') === '1')}</div>
    ${forms(load('hanja-form', 'han'))}`, { okLabel: either('바꾸기', 'Convert'), width: 420, side: more ? '<input type="hidden" name="act" value=""/><button type="button" data-act="skip">지나가기</button>' : '', onOpen: (form) => {
    const show = () => {
      const all = dict.lookup(words[Number(form.word.value)]), ks = all.filter(({ h }) => [...h].every(isKs)), list = form.ks.checked && ks.length ? ks : all;
      form.han.innerHTML = rows(list); form.han.selectedIndex = 0;
    };
    form.word.addEventListener('change', show); form.ks.addEventListener('change', show);
    form.han.addEventListener('dblclick', () => { if (form.han.value) form.requestSubmit(); });
    show(); queueMicrotask(() => form.han.focus());
  } });
  if (!fd) return null;
  if (fd.get('act') === 'skip') return { skip: true };
  save('hanja-form', fd.get('form')); save('hanja-ks', fd.has('ks') ? '1' : '');
  return { word: Number(fd.get('word')), han: fd.get('han'), form: fd.get('form') };
}
/** 소리가 여럿인 한자 하나를 한글로 → 고른 소리 */
export async function soundDialog(dialog, h, list) {
  const fd = await dialog('한글 선택하여 바꾸기', `<p class="hd-ko">${esc(h)}</p><label class="hd-stack"><b>한글 목록</b><select name="ko" size="${Math.max(3, list.length)}" class="hd-list" aria-label="한글 목록">${list.map((k, i) => `<option ${i ? '' : 'selected'}>${k}</option>`).join('')}</select></label>`, { okLabel: either('바꾸기', 'Convert'), width: 260, onOpen: (form) => { form.ko.addEventListener('dblclick', () => form.requestSubmit()); } });
  return fd ? fd.get('ko') : null;
}
export async function toHangulDialog(dialog) {
  const fd = await dialog('한글로 바꾸기', `${group('표시 방식', `<div class="hd-line">${radio('form', 'ko', '한글', true)}${radio('form', 'han-ko', '漢字(한글)')}</div>`)}`, { okLabel: either('바꾸기', 'Convert'), width: 380 });
  return fd ? fd.get('form') : null;
}
/** 한자 낱말 등록. list: [{ ko, han }], guess(한글): 한자 후보 글자들 → 새 목록 */
export async function myHanjaDialog(dialog, dict, list, first = '') {
  let now = [...list];
  const fd = await dialog('한자 낱말 등록', `
    <div class="hd-grid">${field('ko', '한글', first, 'maxlength="10" placeholder="예: 자람"')}${field('han', '한자', '', 'maxlength="10"')}</div>
    <div class="hd-pickhan" role="group" aria-label="글자마다 한자 고르기"></div>
    <div class="hd-line"><button type="button" data-add disabled>등록</button><output data-why></output></div>
    <label class="hd-stack"><b>등록한 낱말</b><select name="mine" size="7" class="hd-list hanja" aria-label="등록한 낱말"></select></label>
    <div class="hd-line"><button type="button" data-lose disabled>지우기</button></div>`, { okLabel: '저장', width: 480, onOpen: (form) => {
    const ko = form.elements.ko, han = form.elements.han, box = form.querySelector('.hd-pickhan'), add = form.querySelector('[data-add]'), lose = form.querySelector('[data-lose]'), why = form.querySelector('[data-why]');
    const show = () => { form.elements.mine.innerHTML = now.map((x, i) => `<option value="${i}">${esc(x.ko)}　${esc(x.han)}</option>`).join(''); lose.disabled = true; };
    const say = () => { const a = ko.value.trim(), b = han.value.trim(), good = /^[가-힣]+$/.test(a) && /^[\p{Script=Han}]+$/u.test(b), twin = now.some((x) => x.ko === a && x.han === b); add.disabled = !good || twin; why.textContent = twin ? '이미 있는 낱말입니다.' : a && b && !good ? '한글과 한자만 넣을 수 있습니다.' : ''; };
    const picks = () => { box.innerHTML = [...ko.value.trim()].map((c, i) => { const l = dict.ones.get(c) || []; return l.length ? `<select data-i="${i}" aria-label="${c}의 한자"><option value="">${c}</option>${l.map(({ h, t }) => `<option value="${esc(h)}">${esc(h)} ${esc(t.split(',')[0])}</option>`).join('')}</select>` : ''; }).join(''); say(); };
    ko.addEventListener('input', picks); han.addEventListener('input', say);
    box.addEventListener('change', () => { han.value = [...box.querySelectorAll('select')].map((s) => s.value).join(''); say(); });
    add.addEventListener('click', () => { now = [{ ko: ko.value.trim(), han: han.value.trim() }, ...now].slice(0, 2000); ko.value = ''; han.value = ''; picks(); show(); ko.focus(); });
    form.elements.mine.addEventListener('change', () => { lose.disabled = form.elements.mine.selectedIndex < 0; });
    lose.addEventListener('click', () => { now.splice(Number(form.elements.mine.value), 1); show(); });
    show(); picks();
  } });
  return fd ? now : null;
}
/** 로마자·외래어 표기 → 넣을 글 */
export async function romanDialog(dialog, text, { romanizeWith, loanwords, table, mine = [] }) {
  const romanize = (...a) => romanizeWith(mine, ...a);
  const fd = await dialog('로마자·외래어 표기', `
    ${field('q', '한글', text, 'maxlength="300"')}
    ${group('로마자', `<div class="hd-line">${radio('kind', 'word', '보통 글', true)}${radio('kind', 'name', '사람 이름')}${radio('kind', 'place', '주소·행정 구역')}</div>
      <div class="hd-line">${check('caps', '낱말 첫 글자를 크게')}${check('hyphen', '이름 사이에 붙임표')}${check('usual', '성은 많이 쓰는 적기로(Kim, Lee)')}</div>
      <div class="hd-line"><output class="hd-roman" data-out></output></div>`)}
    ${group('외래어', '<div data-loan class="hd-col"></div>')}`, { okLabel: '넣기', width: 520, onOpen: (form) => {
    const out = form.querySelector('[data-out]'), loan = form.querySelector('[data-loan]'), ok = form.querySelector('.hd-ok');
    const show = () => {
      const q = form.elements.q.value, kind = form.elements.kind.value, roman = romanize(q, kind, { caps: form.elements.caps.checked, hyphen: form.elements.hyphen.checked, usual: form.elements.usual.checked });
      form.elements.caps.disabled = kind !== 'word'; form.elements.hyphen.disabled = form.elements.usual.disabled = kind !== 'name';
      out.textContent = roman; ok.disabled = !/[가-힣]/.test(q);
      const l = loanwords(q, table);
      const html = l.length ? l.map((x) => `<label class="hd-c">${esc(x.from)} → <b>${esc(x.to)}</b> <button type="button" class="hd-mini" data-to="${esc(x.to)}" data-from="${esc(x.from)}">바꾸기</button></label>`).join('') : `<p class="hint">${q ? '자주 틀리는 외래어 없음' : ''}</p>`;
      if (loan.dataset.now !== html) { loan.dataset.now = html; loan.innerHTML = html; } // 누르던 단추가 사라지지 않게 바뀐 때만 그린다
    };
    form.addEventListener('input', show); form.addEventListener('change', show);
    loan.addEventListener('click', (e) => { const b = e.target.closest('[data-to]'); if (b) { form.elements.q.value = form.elements.q.value.replaceAll(b.dataset.from, b.dataset.to); show(); } });
    show();
  }, side: '<input type="hidden" name="act" value=""/><button type="button" data-act="korean">한글로 넣기</button>' });
  if (!fd) return null;
  if (fd.get('act') === 'korean') return fd.get('q');
  return romanize(fd.get('q'), fd.get('kind'), { caps: fd.has('caps'), hyphen: fd.has('hyphen'), usual: fd.has('usual') });
}
/** 한자를 뜻·소리나 부수·획수로 찾아 넣기. radicals(): 부수 자료를 읽는 약속 → 넣을 한자 */
export async function meaningDialog(dialog, dict, radicals) {
  const by = load('hanja-by', 'mean'), hint = '';
  const fd = await dialog('한자 찾아 넣기', `
    <div class="hd-line" role="radiogroup" aria-label="찾는 법">${radio('by', 'mean', '뜻과 소리', by !== 'radical')}${radio('by', 'radical', '부수와 획수', by === 'radical')}</div>
    <div data-by="mean">${field('q', '새김이나 소리', '', 'placeholder="예: 집 가, 나라, 학"')}</div>
    <div data-by="radical"><div class="hd-line">${field('rq', '부수 찾기', '', 'placeholder="예: 물 수, 氵, 4획"')}</div>
      <div class="hd-line">${num('strokes', '획수', '', { min: 0, max: 64, unit: '획' })}${radio('count', 'rest', '부수 빼고', true)}${radio('count', 'total', '부수까지 모두')}</div></div>
    <div class="hd-find-han">
      <label class="hd-stack" data-by="radical"><b>부수</b><select name="rad" size="10" class="hd-list hanja" aria-label="부수"></select></label>
      <label class="hd-stack"><b>한자 목록</b><select name="han" size="10" class="hd-list hanja" aria-label="한자 목록"></select></label></div>
    <div data-by="radical"><div class="hd-line">${check('ks', '자주 쓰는 한자만', load('hanja-find-ks', '1') === '1')}</div><p class="hint" aria-live="polite">${hint}</p></div>
    <div class="hd-line">${field('text', '넣을 한자')}<button type="button" data-more>고른 한자 더하기</button></div>`, { okLabel: '넣기', width: 500, onOpen: (form) => {
    const ok = form.querySelector('.hd-ok'), say = () => { ok.disabled = !form.text.value && !form.han.value; }, box = form.querySelector('.hd-find-han'), tip = form.querySelector('[data-by] .hint');
    const radical = () => form.by.value === 'radical', put = (html) => { form.han.innerHTML = html; form.han.selectedIndex = form.han.options.length ? 0 : -1; say(); };
    let book = null, last = '';
    const showRadicals = () => {
      const old = form.rad.value, list = book.find(form.rq.value), sets = Map.groupBy ? Map.groupBy(list, (r) => r.strokes) : list.reduce((m, r) => m.set(r.strokes, [...(m.get(r.strokes) || []), r]), new Map());
      form.rad.innerHTML = `<option value="0">모든 부수</option>${[...sets].map(([n, rs]) => `<optgroup label="${n}획">${rs.map((r) => `<option value="${r.no}">${r.h}　${esc(r.name)}</option>`).join('')}</optgroup>`).join('')}`;
      form.rad.value = !form.rq.value.trim() ? old || '0' : String(book.best(form.rq.value)?.no ?? 0);
    };
    const showHan = () => {
      const no = Number(form.rad.value) || 0, raw = form.strokes.value.trim(), strokes = raw === '' ? null : Number(raw), key = [no, raw, form.count.value, form.ks.checked].join();
      if (key === last) return; // 획수 칸을 떠날 때 오는 신호로 목록을 다시 그리면 방금 고른 한자가 풀린다
      last = key;
      const found = book.search({ no, strokes, by: form.count.value });
      // 획수마다 묶고, 자주 쓰는 것과 소리를 아는 것을 앞에
      const rank = (h) => (isKs(h) ? 0 : dict.mean.has(h) || dict.sound.has(h) ? 1 : 2), all = found.map(({ n, chars }) => ({ n, chars: (form.ks.checked ? chars.filter(isKs) : chars).map((h) => [rank(h), h]).sort((a, b) => a[0] - b[0]).map((x) => x[1]) })).filter((g) => g.chars.length);
      put(all.map(({ n, chars }) => `<optgroup label="${n}획">${rows(chars.map((h) => ({ h, t: dict.mean.get(h) || dict.sounds(h).join(', ') })))}</optgroup>`).join(''));
      const count = all.reduce((a, g) => a + g.chars.length, 0);
      tip.textContent = !no && strokes == null ? hint : count ? `${count.toLocaleString()}자를 찾았습니다.` : found.length ? '자주 쓰는 한자에는 없습니다.' : '찾는 한자가 없습니다.';
    };
    const mode = async () => {
      const on = radical();
      for (const x of form.querySelectorAll('[data-by]')) x.hidden = x.dataset.by !== form.by.value;
      box.classList.toggle('two', on);
      if (!on) { put(rows(dict.byMeaning(form.q.value))); return; }
      put(''); last = '';
      if (!book) { try { book = await radicals(); } catch { tip.textContent = '부수 자료를 읽지 못했습니다.'; return; } if (!radical()) return; showRadicals(); }
      showHan();
    };
    const add = () => { if (!form.han.value) return; form.text.value += form.han.value; if (radical()) { say(); return; } form.q.value = ''; put(''); form.q.focus(); };
    const down = (from, to) => from.addEventListener('keydown', (e) => { if ((e.key === 'ArrowDown' || (e.key === 'Enter' && from !== form.q)) && to.options.length && !e.isComposing) { e.preventDefault(); if (to.selectedIndex < 0) to.selectedIndex = 0; to.focus(); } });
    for (const x of form.querySelectorAll('[name=by]')) x.addEventListener('change', mode);
    form.q.addEventListener('input', () => put(rows(dict.byMeaning(form.q.value))));
    form.rq.addEventListener('input', () => { if (book) { showRadicals(); showHan(); } });
    form.rad.addEventListener('change', () => showHan()); form.ks.addEventListener('change', () => book && showHan());
    form.strokes.addEventListener('input', () => book && showHan()); form.strokes.addEventListener('change', () => book && showHan());
    for (const x of form.querySelectorAll('[name=count]')) x.addEventListener('change', () => book && showHan());
    down(form.q, form.han); down(form.rq, form.rad);
    form.text.addEventListener('input', say); form.han.addEventListener('change', say); form.han.addEventListener('dblclick', add); form.querySelector('[data-more]').addEventListener('click', add);
    mode(); if (radical()) queueMicrotask(() => form.rq.focus());
  } });
  if (!fd) return null;
  save('hanja-by', fd.get('by')); save('hanja-find-ks', fd.has('ks') ? '1' : '');
  return fd.get('text') || fd.get('han') || null;
}

/** 고른 숫자의 셈 → { text, replace } */
export async function calcTextDialog(dialog, list, show) {
  const fd = await dialog('고른 숫자 셈하기', `
    ${group('넣을 답', `<div class="hd-stack hd-calc">${list.map(([k], i) => radio('i', i, `<b>${k}</b><output data-i="${i}"></output>`, !i)).join('')}</div>`)}
    ${group('적는 꼴', `<div class="hd-line">${check('comma', '세 자리마다 쉼표', true)}${select('places', '소수 자리', [['auto', '있는 대로'], ['0', '없음'], ['1', '한 자리'], ['2', '두 자리'], ['3', '세 자리']], 'auto')}</div>
      <div class="hd-line">${radio('where', 'after', '고른 글 뒤에 넣기', true)}${radio('where', 'over', '고른 글을 답으로 바꾸기')}</div>`)}`, { okLabel: '넣기', width: 400, onOpen: (f) => {
    const draw = () => { for (const o of f.querySelectorAll('output[data-i]')) o.textContent = show(list[o.dataset.i][1], { comma: f.comma.checked, places: f.places.value }); };
    f.addEventListener('change', draw); draw();
  } });
  return fd && { text: show(list[Number(fd.get('i'))][1], { comma: fd.has('comma'), places: fd.get('places') }), replace: fd.get('where') === 'over' };
}
