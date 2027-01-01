// '쪽'·'입력' 탭의 창들. 창은 묻기만 하고 문서는 고치지 않는다. 이름과 차례는 한글 사용자에게 익숙한 것을 따르고 그림은 오픈두루 것이다.
import { either } from '../i18n/index.js';
import { GRAD_KEYS, IMG_MODE, gradFields, fileField, pickFile } from './table-dialogs.js';
import { group, mm, num, select, check, radio, picks, color, colorField, field, actions, later, SVG, fromMm, allOf } from './hwp-dialog.js';
import { borderBox, edgesOf, firstLine, EDGES, PATTERN } from './border-box.js';
import { NUMBERS, HIDE, SYMBOLS, dateForms, linkUri, NEWNUM, BLOCKS, blockChars, charOfCode, linkFile } from './insert-ops.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const int = (fd, k, lo, hi, d = lo) => { const v = parseInt(fd.get(k), 10); return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : d)); };
const form2 = (form) => new FormData(form);
const stored = (k, d) => { try { return JSON.parse(localStorage.getItem(`openduru-${k}`)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(`openduru-${k}`, JSON.stringify(v)); } catch { /* 저장 못 함 */ } };

// ---------------- 쪽 ----------------
export async function headerDialog(dialog, header, had) {
  const fd = await dialog('머리말/꼬리말', `
    ${group('종류', `<div class="hd-line">${radio('kind', 'h', '머리말', header)}${radio('kind', 'f', '꼬리말', !header)}</div>`)}
    ${group('위치', `<div class="hd-line">${radio('apply', '0', either('양쪽', 'Both pages'), true)}${radio('apply', '2', '홀수 쪽')}${radio('apply', '1', '짝수 쪽')}</div>`)}`, { okLabel: '만들기', width: 420 });
  return fd && { header: fd.get('kind') === 'h', apply: Number(fd.get('apply')) };
}

const SPOT = { 1: '왼쪽 위', 2: '가운데 위', 3: '오른쪽 위', 4: '왼쪽 아래', 5: '가운데 아래', 6: '오른쪽 아래', 9: '안쪽 위', 7: '바깥쪽 위', 10: '안쪽 아래', 8: '바깥쪽 아래', 0: '쪽 번호 없음' };
/** 쪽 번호 매기기. N: { position, format, dash, start } */
export async function pageNumberDialog(dialog, N) {
  const at = N.position || 5, dot = (v, text = '') => `<label class="hd-c p${v}" title="${SPOT[v]}"><input type="radio" name="position" value="${v}" ${v === at ? 'checked' : ''} aria-label="${SPOT[v]}"/>${text}</label>`;
  const fd = await dialog('쪽 번호 매기기', `
    ${group('번호 위치', `<div class="hd-spots"><div class="one">${dot(1)}${dot(2)}${dot(3)}<div class="sheet"><output></output></div>${dot(4)}${dot(5)}${dot(6)}</div><div class="two">${dot(9, SPOT[9])}${dot(7, SPOT[7])}<div class="sheet"><output></output><output></output></div>${dot(10, SPOT[10])}${dot(8, SPOT[8])}</div></div>${dot(0, SPOT[0])}`)}
    ${group('번호 모양', `<div class="hd-line">${select('format', '번호 모양', NUMBERS, N.format)}${check('dash', '줄표 넣기', N.dash)}</div>${num('start', '시작 번호', N.start, { min: 0, max: 65535 })}`)}`, { okLabel: '넣기', width: 500, onOpen: (form) => {
    const [one, left, right] = form.querySelectorAll('output');
    const show = () => {
      const v = Number(form.elements.position.value), t = (NUMBERS.find(([k]) => String(k) === form.format.value)?.[1] || '1').split(/[,\s]/)[0], text = form.dash.checked ? `- ${t} -` : t, y = [1, 2, 3, 7, 9].includes(v) ? 'top:4px' : 'bottom:4px';
      one.textContent = v >= 1 && v <= 6 ? text : ''; one.style.cssText = `${y};text-align:${['', 'left', 'center', 'right', 'left', 'center', 'right'][v] || 'left'}`;
      const out = v === 7 || v === 8;
      for (const [el, side] of [[left, out ? 'left' : 'right'], [right, out ? 'right' : 'left']]) { el.textContent = v >= 7 ? text : ''; el.style.cssText = `${y};text-align:${side}`; }
    };
    form.addEventListener('change', show); show();
  } });
  return fd && { position: Number(fd.get('position')), format: Number(fd.get('format')), dash: fd.has('dash'), start: int(fd, 'start', 0, 65535, 0) };
}
export async function newNumberDialog(dialog, now) {
  const fd = await dialog('새 번호로 시작', `${group('번호 종류', `<div class="hd-grid">${NEWNUM.map(([k, t], i) => radio('what', k, t, !i)).join('')}</div>${num('n', '시작 번호', now, { min: 1, max: 65535 })}`)}`, { okLabel: '넣기', width: 380 });
  return fd && { what: fd.get('what'), n: int(fd, 'n', 1, 65535, 1) };
}
export async function hideDialog(dialog, H) {
  const fd = await dialog('현재 쪽만 감추기', `${group('감출 내용', `<div class="hd-grid">${HIDE.map(([k, l]) => check(k, l, H[k])).join('')}</div><div class="hd-line"><button type="button" data-every>모두 선택</button></div>`)}`, { width: 400, onOpen: (form) => { form.querySelector('[data-every]').addEventListener('click', () => { const all = HIDE.map(([k]) => form.elements[k]), v = !all.every((b) => b.checked); for (const b of all) b.checked = v; }); } });
  return fd && Object.fromEntries(HIDE.map(([k]) => [k, fd.has(k)]));
}

/** 쪽 테두리/배경. B: 지금 값, many: 구역이 둘 이상인가 → { props, all } */
export async function pageBorderDialog(dialog, B, many, side = 0, first = 'all', registerImage = null) {
  const box = borderBox({ line: firstLine(B), now: edgesOf(B) }), filled = B.fillType === 'solid', grad = B.fillType === 'gradient', pic = B.fillType === 'image';
  let picture = null;
  const pages = (name, now) => `<span class="hd-line">${[['all', '모두'], ['only', '첫 쪽만'], ['except', '첫 쪽 제외']].map(([v, t]) => radio(name, v, t, v === now)).join('')}</span>`;
  const fd = await dialog('쪽 테두리/배경', [
    { id: 'line', label: '테두리', html: `
      ${group('테두리/배경 종류', `<span class="hd-line">${[[0, either('양쪽', 'Both pages')], [2, '홀수 쪽'], [1, '짝수 쪽']].map(([v, t]) => radio('which', v, t, v === side)).join('')}</span>${side ? '' : ''}`)}
      ${box.html}
      ${group('위치', `<div class="hd-line">${radio('basis', 'paper', '종이 기준', B.basis === 'paper')}${radio('basis', 'page', '쪽 기준', B.basis !== 'paper')}</div>
        <div class="hd-grid four">${[['Left', '왼쪽'], ['Top', '위쪽'], ['Right', '오른쪽'], ['Bottom', '아래쪽']].map(([k, l]) => mm(`sp${k}`, l, B[`spacing${k}`], { max: 100 })).join('')}${allOf('sp')}</div>
        <div class="hd-line">${check('headerInside', '머리말 포함', B.headerInside)}${check('footerInside', '꼬리말 포함', B.footerInside)}</div>`)}
      ${group('테두리를 넣을 쪽', pages('pages', B.firstBorder ? 'only' : first))}
      <div class="hd-line">${select('scope', '적용 범위', [['sec', '현재 구역'], ['all', '문서 전체']], many ? 'sec' : 'all')}</div>` },
    { id: 'fill', label: '배경', html: `
      ${group('채우기', `<div class="hd-line">${radio('fill', 'none', '색 채우기 없음', !filled && !grad && !pic)}</div>
        <div class="hd-line">${radio('fill', 'solid', '색', filled)}</div>
        <div class="hd-grid in" data-fill="solid">${color('fillColor', '면 색', filled ? B.fillColor : '#fff9e6')}${select('patternType', '무늬 모양', PATTERN, filled ? B.patternType ?? -1 : -1)}${color('patternColor', '무늬 색', filled && B.patternColor ? B.patternColor : '#000000')}</div>
        <div class="hd-line">${radio('fill', 'gradient', '그러데이션', grad)}</div>
        <div class="hd-grid in" data-fill="gradient">${gradFields(B)}</div>
        <div class="hd-line">${radio('fill', 'image', '그림', pic)}</div>
        <div class="hd-grid in" data-fill="image">${fileField(pic)}${select('imageFillMode', '채우기 유형', IMG_MODE, B.imageFillMode || 'fitToSize')}</div>`)}
      ${group('배경을 넣을 쪽', pages('fillPages', B.firstFill ? 'only' : B.hideFill ? 'except' : 'all'))}
      ${group('채울 영역', `<div class="hd-line">${radio('area', 'paper', '종이', B.fillArea !== 'page' && B.fillArea !== 'border')}${radio('area', 'page', '쪽', B.fillArea === 'page')}${radio('area', 'border', '테두리', B.fillArea === 'border')}</div>`)}` },
  ], { width: 640, onOpen: (form) => {
    box.bind(form);
    for (const r of form.querySelectorAll('[name=which]')) r.addEventListener('change', () => { form.insertAdjacentHTML('beforeend', '<input type="hidden" name="turn" value="1"/>'); form.requestSubmit(); });
    const pickFill = (k) => { form.querySelector(`[name=fill][value=${k}]`).checked = true; };
    for (const el of form.querySelectorAll('[data-fill]')) for (const ev of ['input', 'change']) el.addEventListener(ev, () => pickFill(el.dataset.fill));
    pickFile(form, (f) => { picture = f; pickFill('image'); });
  } });
  if (!fd) return null;
  const props = { basis: fd.get('basis'), fillArea: fd.get('area'), headerInside: fd.has('headerInside'), footerInside: fd.has('footerInside') };
  for (const [k, K] of Object.entries(EDGES)) { props[`border${K}`] = box.at(k) || { type: 0, width: 0, color: '#000000' }; props[`spacing${K}`] = fromMm(fd.get(`sp${K}`)); }
  if (B.borderFillId) props.borderFillId = B.borderFillId; // 적지 않은 것은 지금 정의를 이어받는다
  if (fd.get('fill')) props.fillType = fd.get('fill');
  if (props.fillType === 'solid') Object.assign(props, { fillColor: fd.get('fillColor'), patternType: Number(fd.get('patternType')), patternColor: fd.get('patternColor') });
  if (props.fillType === 'gradient') for (const k of GRAD_KEYS) props[k] = /Color/.test(k) ? fd.get(k) : Number(fd.get(k)) || 0;
  if (props.fillType === 'image') {
    const id = picture && registerImage ? await registerImage(picture) : B.imageBinDataId;
    if (id) Object.assign(props, { imageBinDataId: id, imageFillMode: fd.get('imageFillMode'), imageEffect: 0, imageBrightness: 0, imageContrast: 0 }); else props.fillType = 'none';
  }
  const near = (n) => fd.get(n), at1 = { firstBorder: near('pages') === 'only', hideBorder: near('pages') === 'except', firstFill: near('fillPages') === 'only', hideFill: near('fillPages') === 'except' };
  Object.assign(props, at1);
  return { props, all: many && fd.get('scope') === 'all',  turn: fd.has('turn') ? Number(fd.get('which')) : null };
}

// ---------------- 입력 ----------------
/** 문자표 → 넣을 글자 */
export async function symbolDialog(dialog) {
  const recent = stored('symbols', []), mine = stored('my-symbols', []), sets = [...SYMBOLS, ['내 문자', mine], ...BLOCKS.map((b) => [`코드: ${b[0]}`, null, b])], many = 512;
  const fd = await dialog('문자표', `<div class="hd-sym"><b>문자 영역</b><b>문자 선택</b><select name="set"size="${Math.min(12, sets.length + 1)}" aria-label="문자 영역">${sets.map(([n], i) => `<option value="${i}" ${i ? '' : 'selected'}>${n}</option>`).join('')}</select>
      <div class="hd-chars" role="group" aria-label="문자 고르기"></div></div>
    ${recent.length ? `<div class="hd-recent"><b>최근 사용한 문자</b><div class="hd-chars" role="group" aria-label="최근 사용한 문자">${recent.slice(0, 13).map((c) => `<button type="button" data-ch="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>` : ''}
    <div class="hd-line">${field('text', '입력 문자', '', 'placeholder=""')}<output class="hd-code"></output></div>
    <div class="hd-line">${field('code', '문자 코드', '', 'placeholder="예: 2460" maxlength="8" size="8"')}<button type="button" data-code disabled>코드로 더하기</button><button type="button" data-mine disabled>내 문자에 담기</button></div>`, { okLabel: '넣기', width: 600, onOpen: (form) => {
    const box = form.querySelector('.hd-chars'), code = form.querySelector('.hd-code'), ok = form.querySelector('.hd-ok');
    let page = 0;
    const show = () => { const [, own, b] = sets[Number(form.set.value)], list = own || blockChars(b, page, many), next = b && b[2] - b[1] >= many; box.innerHTML = (!list.length ? '<p class="hint hd-none">담은 글자 없음</p>' : '') + list.map((c, i) => `<button type="button" tabindex="${i ? -1 : 0}" data-ch="${esc(c)}">${esc(c)}</button>`).join('') + (next ? `<span class="hd-turn"><button type="button" data-turn="-1" ${page ? '' : 'disabled'}>앞으로</button><button type="button" data-turn="1" ${b[1] + page + many > b[2] ? 'disabled' : ''}>다음 글자들</button></span>` : ''); box.scrollTop = 0; };
    const say = () => { ok.disabled = !form.text.value; form.querySelector('[data-mine]').disabled = !form.text.value; const c = [...form.text.value].pop(); code.textContent = c ? `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}` : ''; };
    form.set.addEventListener('change', () => { page = 0; show(); });
    form.code.addEventListener('input', () => { form.querySelector('[data-code]').disabled = !charOfCode(form.code.value); });
    form.code.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); form.querySelector('[data-code]').click(); } }); form.text.addEventListener('input', say);
    form.addEventListener('click', (e) => { const b = e.target.closest('[data-ch]'); if (b) { form.text.value += b.dataset.ch; say(); }
      const t = e.target.closest('[data-turn]'); if (t) { page += Number(t.dataset.turn) * many; show(); }
      if (e.target.closest('[data-code]')) { form.text.value += charOfCode(form.code.value) || ''; form.code.value = ''; e.target.disabled = true; say(); }
      if (e.target.closest('[data-mine]')) { mine.splice(0, mine.length, ...new Set([...mine, ...form.text.value].filter((c) => c.trim()))); store('my-symbols', mine.slice(0, 300)); form.set.value = String(SYMBOLS.length); page = 0; show(); } });
    form.addEventListener('dblclick', (e) => { if (e.target.closest('[data-ch]')) { form.text.value = [...form.text.value].slice(0, -1).join(''); form.requestSubmit(); } }); // 두 번 누르면 하나만 넣고 닫는다
    box.addEventListener('keydown', (e) => {
      const all = [...box.querySelectorAll('[data-ch]')], i = all.indexOf(document.activeElement), per = Math.max(1, all.findIndex((b) => b.offsetTop > all[0].offsetTop)), d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: per, ArrowUp: -per }[e.key];
      if (d && all[i + d]) { e.preventDefault(); all[i].tabIndex = -1; all[i + d].tabIndex = 0; all[i + d].focus(); }
    });
    show(); say();
  } });
  const text = fd && String(fd.get('text') || '');
  if (text) store('symbols', [...new Set([...text, ...recent])].slice(0, 60));
  return text || null;
}

/** 하이퍼링크. now: 지금 링크, text: 고른 글(없으면 ''), marks: 책갈피 이름들 → { act, text, uri | bookmark } */
export async function linkDialog(dialog, { now, text, marks, pickFile = null, object = false }) {
  const toMark = !!now?.bookmark, toFile = !toMark && now?.uri && !linkUri(now.uri) ? now.uri : '';
  const fd = await dialog(now ? '하이퍼링크 고치기' : '하이퍼링크', `
    ${object ? '' : field('text', '표시할 문자열', now?.text ?? text, now || text ? 'readonly' : 'placeholder="주소와 같게"')}${object ? '' : later(field('tip', '설명할 문자열', '', 'disabled'))}
    ${group('연결 대상', `<div class="hd-col">${radio('kind', 'web', '웹 주소 / 전자 우편', !toMark && !toFile)}</div>${field('uri', '주소', toMark || toFile ? '' : now?.uri || '', 'placeholder="https://"')}
      <div class="hd-col">${radio('kind', 'mark', `한글 문서: 이 문서의 책갈피${marks.length ? '' : '  (없음)'}`, toMark, !marks.length)}</div>${marks.length ? select('mark', '책갈피', marks.map((m) => [esc(m), esc(m)]), now?.bookmark) : ''}
      <div class="hd-col">${radio('kind', 'file', '다른 문서 파일', !!toFile)}</div><div class="hd-line">${field('file', '파일', toFile, 'placeholder="한글·워드·PDF 문서"')}${pickFile ? '<button type="button" data-pick>찾기…</button>' : ''}</div>`)}
    <p class="hint" data-badfile role="alert" hidden>한글·워드·PDF 문서의 파일 이름을 적으십시오.</p>
    <p class="hint" data-bad role="alert" hidden>웹 주소(https://)나 전자 우편 주소를 적으십시오.</p>`, { okLabel: now ? '고치기' : '넣기', width: 500, side: now ? actions([['remove', '연결 풀기']]) : '', onOpen: (form) => {
    const say = () => { const kind = form.elements.kind.value, web = kind === 'web', bad = web && !linkUri(form.uri.value), badFile = kind === 'file' && !linkFile(form.elements.file.value, 'C:\\'); form.querySelector('.hd-ok').disabled = bad || badFile; form.querySelector('[data-badfile]').hidden = !badFile || !form.elements.file.value; form.querySelector('[data-bad]').hidden = !bad || !form.uri.value; };
    form.uri.addEventListener('input', () => { form.querySelector('[name=kind][value=web]').checked = true; say(); });
    form.elements.file.addEventListener('input', () => { form.querySelector('[name=kind][value=file]').checked = true; say(); });
    form.querySelector('[data-pick]')?.addEventListener('click', async () => { const p = await pickFile(); if (p) { form.elements.file.value = p; form.querySelector('[name=kind][value=file]').checked = true; say(); } });
    form.addEventListener('change', (e) => { if (e.target.name === 'mark') form.querySelector('[name=kind][value=mark]').checked = true; say(); });
    say();
    if (now || text) setTimeout(() => form.uri.focus(), 0);
  } });
  if (!fd) return null;
  if (fd.get('act') === 'remove') return { act: 'remove' };
  const to = fd.get('kind') === 'mark' ? { bookmark: fd.get('mark') } : fd.get('kind') === 'file' ? { uri: String(fd.get('file')).trim() } : { uri: linkUri(fd.get('uri')) };
  return to.bookmark || to.uri ? { act: 'set', text: String(fd.get('text') || '').trim() || to.bookmark || to.uri.replace(/^mailto:/, '').replace(/^.*[\\/](?=[^\\/]+\.(hwpx?|docx|pdf)$)/i, ''), to } : null;
}

/** 책갈피. list: 이름들(문서 차례), now: 새 이름 후보 → { act: add|go|rename|remove, name, i } */
export async function bookmarkDialog(dialog, list, now) {
  const rows = (by) => { const all = list.map((n, i) => [n, i]); if (by === 'name') all.sort((a, b) => a[0].localeCompare(b[0], 'ko')); return all.map(([n, i]) => `<option value="${i}">${esc(n)}</option>`).join(''); };
  const fd = await dialog('책갈피', `${group('책갈피 이름', field('name', '', now, 'maxlength="80" aria-label="책갈피 이름"'))}
    ${group('책갈피 목록', `<div class="hd-line">${radio('by', 'name', '이름')}${radio('by', 'pos', '위치', true)}</div>${list.length ? `<select name="i" size="8" class="hd-list" aria-label="책갈피 목록">${rows()}</select>` : '<p class="hint hd-none">책갈피 없음</p>'}
      <div class="hd-line"><button type="button" data-act="rename" disabled>이름 바꾸기</button><button type="button" data-act="remove" disabled>지우기</button></div>`)}`, { okLabel: '넣기', width: 460, side: actions([['go', '이동', true]]), onOpen: (form) => {
    const sel = form.elements.i, act = (k) => form.querySelector(`[data-act=${k}]`);
    const say = () => { const has = !!sel && sel.selectedIndex >= 0, name = form.elements.name.value.trim(), taken = list.includes(name); act('go').disabled = !has; act('remove').disabled = !has; act('rename').disabled = !has || !name || taken; form.querySelector('.hd-ok').disabled = !name || taken; };
    sel?.addEventListener('change', () => { form.elements.name.value = list[Number(sel.value)]; say(); });
    sel?.addEventListener('dblclick', () => { if (sel.selectedIndex >= 0) act('go').click(); });
    if (sel) for (const r of form.elements.by) r.addEventListener('change', () => { const keep = sel.value; sel.innerHTML = rows(r.value); sel.value = keep; });
    form.elements.name.addEventListener('input', say); say(); form.elements.name.select();
  } });
  return fd && { act: fd.get('act') || 'add', name: String(fd.get('name') || '').trim(), i: Number(fd.get('i')) };
}

export async function rubyDialog(dialog, text) {
  const fd = await dialog('덧말 넣기', `${field('main', '본말', text)}${field('ruby', '덧말')}
    ${group('덧말 위치', `<div class="hd-line">${radio('below', '0', '위', true)}${radio('below', '1', '아래')}</div>`)}<div class="hd-ruby" aria-hidden="true"></div>
    ${group('덧말 스타일', later(select('rstyle', '적용할 스타일', [['', '(없음)']], '').replace('<select', '<select disabled')))}`, { okLabel: '넣기', width: 430, onOpen: (form) => {
    const say = () => { const m = esc(form.main.value) || '본말', r = `<rt>${esc(form.ruby.value) || '덧말'}</rt>`; form.querySelector('.hd-ruby').innerHTML = `<ruby style="ruby-position:${form.elements.below.value === '1' ? 'under' : 'over'}">${m}${r}</ruby>`; form.querySelector('.hd-ok').disabled = !form.main.value || !form.ruby.value; };
    form.addEventListener('input', say); form.addEventListener('change', say); say(); if (text) setTimeout(() => form.ruby.focus(), 0);
  } });
  return fd && { main: fd.get('main'), ruby: fd.get('ruby'), below: fd.get('below') === '1' };
}

const RING = [[0, '없음', ''], [1, '동그라미', '<circle cx="12" cy="12" r="8.5"/>'], [2, '검은 동그라미', '<circle cx="12" cy="12" r="8.5" fill="currentColor"/>'], [3, '네모', '<rect x="4" y="4" width="16" height="16"/>'], [4, '검은 네모', '<rect x="4" y="4" width="16" height="16" fill="currentColor"/>'], [5, '세모', '<path d="M12 3.5L21 20H3z"/>'], [6, '검은 세모', '<path d="M12 3.5L21 20H3z" fill="currentColor"/>'], [7, '해', '<circle cx="12" cy="12" r="6"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M5 19l2-2"/>'], [8, '마름모', '<path d="M12 3l9 9-9 9-9-9z"/>'], [9, '검은 마름모', '<path d="M12 3l9 9-9 9-9-9z" fill="currentColor"/>'], [10, '둥근 네모', '<rect x="4" y="4" width="16" height="16" rx="5"/>'], [11, '검은 둥근 네모', '<rect x="4" y="4" width="16" height="16" rx="5" fill="currentColor"/>']];
export async function overlapDialog(dialog, text) {
  const fd = await dialog('글자 겹치기', `${field('text', '겹쳐 쓸 글자', text, 'maxlength="9"')}
    ${group('겹치기 종류', `<div class="hd-ring"><div class="hd-stack">${picks('shape', '모양', RING, 1, true)}${num('inner', '글자 크기 조절', 70, { min: 20, max: 120, step: 10, unit: '%' })}</div><div class="see" aria-hidden="true"></div></div>`)}`, { okLabel: '넣기', width: 500, onOpen: (form) => { const say = () => { const t = form.text.value.trim(), v = Number(form.elements.shape.value); form.querySelector('.hd-ok').disabled = !t; form.querySelector('.see').innerHTML = `${SVG(RING[v][2])}<b style="font-size:${(int(form2(form), 'inner', 20, 120, 70) / 100) * 60}px;color:${[2, 4, 6, 9, 11].includes(v) ? '#fff' : '#000'}">${esc(t || '1')}</b>`; }; form.addEventListener('change', say); form.addEventListener('input', say); say(); } });
  return fd && { text: fd.get('text').trim(), shape: Number(fd.get('shape')), innerSize: Math.max(-8, Math.min(2, Math.round((int(fd, 'inner', 20, 120, 70) - 100) / 10))) };
}

export async function fieldDialog(dialog) {
  const fd = await dialog('필드 입력', `${group('누름틀', `${field('guide', '입력할 내용의 안내문', '이곳을 눌러 내용을 적으십시오')}<label class="hd-stack">메모 내용<textarea name="memo" rows="4"></textarea></label>${field('name', '필드 이름')}${later(check('editable', '양식 모드에서 편집 가능', true, true))}`, 'hd-tall')}`, { okLabel: '넣기', width: 460, onOpen: (form) => { const say = () => { form.querySelector('.hd-ok').disabled = !form.guide.value.trim(); }; form.addEventListener('input', say); say(); } });
  return fd && { guide: fd.get('guide').trim(), memo: fd.get('memo'), name: fd.get('name').trim() };
}

/** 날짜/시간 → 넣을 글 */
export async function dateDialog(dialog) {
  const list = dateForms(), last = Math.min(stored('date-form', 0), list.length - 1);
  const fd = await dialog('날짜/시간', group('모양', `<select name="i" size="${list.length}" class="hd-list" aria-label="날짜 모양">${list.map((s, i) => `<option value="${i}" ${i === last ? 'selected' : ''}>${s}</option>`).join('')}</select>`) + group('입력 형식', `<div class="hd-col">${radio('as', 'text', '문자열로 넣기', true)}${later(radio('as', 'code', '코드로 넣기', false, true))}</div>`), { okLabel: '넣기', width: 420, onOpen: (form) => { form.i.addEventListener('dblclick', () => form.requestSubmit()); } });
  if (!fd) return null;
  store('date-form', Number(fd.get('i')));
  return list[Number(fd.get('i'))];
}
export const lastDate = () => { const l = dateForms(); return l[Math.min(stored('date-form', 0), l.length - 1)]; };

/** 메모. m: 지금 메모(새로 달면 null) → { act: set|remove, author, text } */
export async function memoDialog(dialog, m) {
  const when = m?.date ? new Date(m.date).toLocaleString('ko-KR') : '';
  const fd = await dialog(m ? '메모' : '메모 넣기', `${field('author', '작성자', m ? m.author : stored('author', ''), m ? 'readonly' : '')}${when ? `<p class="hint">${esc(when)}</p>` : ''}
    <textarea name="text" rows="6" aria-label="메모 내용" ${m && !m.editable ? 'readonly' : ''}>${esc(m?.text)}</textarea>${m && !m.editable ? `<p class="hint">${esc(m.why || '고칠 수 없는 메모입니다.')}</p>` : ''}`, { okLabel: m ? '고치기' : '넣기', width: 460, side: m ? actions([['remove', '메모 지우기']]) : '', onOpen: (form) => {
    const say = () => { form.querySelector('.hd-ok').disabled = !form.elements.text.value.trim() || (!!m && !m.editable); };
    form.addEventListener('input', say); say(); setTimeout(() => form.elements.text.focus(), 0);
  } });
  if (!fd) return null;
  if (!m) store('author', String(fd.get('author') || '').trim());
  return { act: fd.get('act') || 'set', author: String(fd.get('author') || '').trim(), text: String(fd.get('text') || '').replace(/\r\n?/g, '\n').trim() };
}

/** 문서의 링크를 열기 전에 주소를 보여 주고 묻는다 */
export async function openLinkDialog(dialog, uri) {
  return !!(await dialog('링크 열기', `<p>링크를 여시겠습니까?</p><p class="hd-uri">${esc(uri)}</p>`, { okLabel: '열기', width: 460 }));
}
