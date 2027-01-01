// 긴 문서의 창들: 차례 만들기, 상호 참조, 바탕쪽, 주석 모양, 개요 번호 모양, 줄 번호 설정. 창은 묻기만 하고 문서는 고치지 않는다.
import { either, styleLabel } from '../i18n/index.js';
import { group, mm, num, select, check, radio, color, field, later, actions, fromMm } from './hwp-dialog.js';
import { PLAIN_LINES, lineType, lineWidth } from '../ui/line-pick.js';
import { NUMBERINGS, numberingSample } from './format-ops.js';
import { cards, numberShapeDialog } from './format-dialogs.js';
import { REF_KINDS, NOTE_NUMBERS } from './long-ops.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const int = (fd, k, lo, hi, d = lo) => { const v = parseInt(fd.get(k), 10); return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : d)); };
const scope = (many) => `<div class="hd-line">${select('scope', '적용 범위', many ? [['all', '문서 전체'], ['sec', '현재 구역']] : [['all', '문서 전체']], 'all')}</div>`;

// ---------------- 차례 ----------------
/** count: { 제목 수준별 수, 표·그림·수식 수 }, styles: 문단 스타일 → { levels, styles, tables, pictures, equations, leader, link, title } */
export async function tocDialog(dialog, { count, styles, again }) {
  const fd = await dialog(again ? '차례 새로 만들기' : '차례 만들기', `
    ${group('만들 차례', `
      <div class="hd-line">${check('heads', '제목 차례', true)}</div>
      <div class="hd-line hd-in">${check('outline', `개요 문단으로 모으기(${count.outline}개)`, true)}${select('levels', '', [1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n} 수준까지`]), 3)}</div>
      <div class="hd-line hd-in">${check('marked', `제목 차례 표시로 모으기(${count.marked}개)`, count.marked > 0, !count.marked)}${check('byStyle', '스타일로 모으기', !count.outline && !count.marked)}</div>
      <select name="styles" multiple size="5" aria-label="모을 스타일">${styles.map((s) => `<option value="${s.id}">${esc(styleLabel(s.name, s.englishName))}</option>`).join('')}</select>
      <div class="hd-line">${check('tables', `표 차례(${count.table}개)`, false, !count.table)}${check('pictures', `그림 차례(${count.picture}개)`, false, !count.picture)}${check('equations', `수식 차례(${count.equation}개)`, false, !count.equation)}</div>`)}
    ${group('차례 모양', `<div class="hd-line">${select('leader', '탭 채울 모양', [[3, '점선 ······'], [1, '실선 ────'], [2, '파선 ─ ─ ─'], [0, '없음']], 3)}</div>
      <div class="hd-line">${check('title', '차례 이름 넣기', true)}${check('link', '눌러서 찾아가기(하이퍼링크)', true)}</div>`)}
    ${again ? '<p class="hint">지금 있는 차례를 지우고 다시 만듭니다.</p>' : ''}`, { okLabel: '만들기', width: 480, onOpen: (form) => {
    const show = () => { const on = form.heads.checked; form.outline.disabled = !on; form.byStyle.disabled = !on; form.marked.disabled = !on || !count.marked; form.levels.disabled = !on || !form.outline.checked; form.styles.disabled = !on || !form.byStyle.checked; };
    form.addEventListener('change', show); show();
  } });
  if (!fd) return null;
  const heads = fd.has('heads');
  return { levels: heads && fd.has('outline') ? int(fd, 'levels', 1, 7, 3) : 0, styles: heads && fd.has('byStyle') ? fd.getAll('styles').map(Number) : [], marked: heads && fd.has('marked'), tables: fd.has('tables'), pictures: fd.has('pictures'), equations: fd.has('equations'), leader: int(fd, 'leader', 0, 3, 3), title: fd.has('title'), link: fd.has('link') };
}

// ---------------- 상호 참조 ----------------
/** list: long-ops의 targets → { target, content, link } */
export async function referenceDialog(dialog, list) {
  const has = (k) => list.filter((t) => t.kind === k), first = REF_KINDS.find((k) => has(k.key).length);
  const name = (k, t) => (k.key === 'bookmark' ? t.number : k.key === 'outline' ? `${'　'.repeat(Math.max(0, t.level - 1))}${t.number || ''} ${t.text}` : `${k.name} ${t.number ?? '(번호 없음)'}${t.text ? `  ${t.text}` : ''}`);
  const fd = await dialog('상호 참조', `
    <div class="hd-line">${select('kind', '참조 대상 종류', REF_KINDS.map((k) => [k.key, `${k.name}(${has(k.key).length})`]), first?.key)}${select('content', '참조 내용', first.contents, first.contents[0][0])}</div>
    ${group('참조 대상 선택', '<select name="target" size="9" class="hd-list" aria-label="참조 대상"></select>')}
    <div class="hd-line">${check('link', '하이퍼링크', true)}</div>`, { okLabel: '넣기', width: 520, onOpen: (form) => {
    const ok = form.querySelector('.hd-ok');
    const fill = () => {
      const k = REF_KINDS.find((x) => x.key === form.kind.value);
      form.content.innerHTML = k.contents.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
      form.target.innerHTML = list.map((t, i) => (t.kind === k.key ? `<option value="${i}">${esc(name(k, t)).slice(0, 120)}</option>` : '')).join('');
      form.target.selectedIndex = 0; ok.disabled = !form.target.options.length;
    };
    form.kind.addEventListener('change', fill); form.target.addEventListener('dblclick', () => { if (form.target.value) form.requestSubmit(); });
    fill(); form.target.focus();
  } });
  return fd && fd.get('target') != null ? { target: list[Number(fd.get('target'))], content: int(fd, 'content', 0, 3, 1), link: fd.has('link') } : null;
}

// ---------------- 바탕쪽 ----------------
export async function masterDialog(dialog, had) {
  const kinds = [['0', either('양쪽', 'Both pages')], ['2', '홀수 쪽'], ['1', '짝수 쪽'], ['last', '현재 구역의 마지막 쪽']];
  const fd = await dialog('바탕쪽', `
    ${group('종류', `<div class="hd-stack">${kinds.map(([v, t], i) => radio('kind', v, `${t}${had.includes(v) ? ' (있음)' : ''}`, !i)).join('')}${later(radio('kind', 'page', '현재 구역 안 임의 쪽', false, true))}</div>`)}`, { okLabel: '만들기', width: 420 });
  if (!fd) return null;
  const v = fd.get('kind');
  return { kind: v === 'last' ? v : Number(v) };
}

// ---------------- 각주/미주 모양 ----------------
const SYMBOL_ONLY = ['userChar'];
/** F·E: 각주와 미주의 지금 모양 → { foot, end, all } 바뀐 것만 담는다 */
export async function noteShapeDialog(dialog, F, E, { tab = 'foot', many = false } = {}) {
  const pane = (p, S, end) => `
    ${group('번호 서식', `<div class="hd-grid">${select(`${p}format`, '번호 모양', NOTE_NUMBERS.some(([v]) => v === S.numberFormat) ? NOTE_NUMBERS : [[S.numberFormat, '지금 모양'], ...NOTE_NUMBERS], S.numberFormat)}${field(`${p}user`, '기호 모양', S.userChar || '★', 'maxlength="1" size="3"')}${field(`${p}prefix`, '앞 장식 문자', S.prefixChar, 'maxlength="1" size="3"')}${field(`${p}suffix`, '뒤 장식 문자', S.suffixChar, 'maxlength="1" size="3"')}</div>`)}
    ${group('구분선', `<div class="hd-line">${check(`${p}line`, '구분선 넣기', S.separatorEnabled)}</div><div class="hd-grid">${select(`${p}length`, '길이', [[-1, '5 cm'], [-2, '2 cm'], [-3, '단 크기의 1/3'], [-4, '단 크기'], ...(S.separatorLength >= 0 ? [[S.separatorLength, '지금 길이']] : [])], S.separatorLength)}${lineType(`${p}type`, '종류', PLAIN_LINES.filter(([v]) => v), S.separatorLineType || 1)}${lineWidth(`${p}width`, '굵기', S.separatorLineWidth)}${color(`${p}color`, '색', S.separatorColor)}</div>`)}
    ${group('여백', `<div class="hd-grid">${mm(`${p}top`, '구분선 위', S.separatorMarginTop, { max: 100 })}${mm(`${p}bottom`, '구분선 아래', S.separatorMarginBottom, { max: 100 })}${mm(`${p}gap`, `${end ? '미주' : '각주'} 사이`, S.noteSpacing, { max: 100 })}</div>`)}
    ${group('번호 매기기', `<div class="hd-stack">${radio(`${p}num`, 'continue', '앞 구역에 이어서', S.numbering === 'continue')}${radio(`${p}num`, 'restartSection', '현재 구역부터 새로 시작', S.numbering === 'restartSection')}${end ? '' : radio(`${p}num`, 'restartPage', '쪽마다 새로 시작', S.numbering === 'restartPage')}</div>${num(`${p}start`, '시작 번호', S.startNumber || 1, { min: 1, max: 65535 })}`)}
    ${end ? group('미주 위치', `<div class="hd-line">${radio(`${p}place`, 'documentEnd', '문서의 끝', S.placement === 'documentEnd')}${radio(`${p}place`, 'sectionEnd', '구역의 끝', S.placement === 'sectionEnd')}</div>`) : group('단 각주 위치', `<div class="hd-line">${radio(`${p}place`, 'eachColumn', '각 단 아래', S.placement === 'eachColumn')}${radio(`${p}place`, 'mergedColumn', '전단', S.placement === 'mergedColumn')}${radio(`${p}place`, 'rightColumn', '오른쪽 단 아래', S.placement === 'rightColumn')}</div>`)}
    <div class="hd-line">${check(`${p}sup`, '내용 번호 작게', S.numberCodeSuperscript)}</div>`;
  const fd = await dialog('주석 모양', [{ id: 'foot', label: '각주 모양', html: pane('f', F, false) }, { id: 'end', label: '미주 모양', html: pane('e', E, true) }], { tab, width: 520, side: many ? `<div class="hd-below">${radio('scope', 'all', '문서 전체', true)}${radio('scope', 'sec', '현재 구역')}</div>` : '', onOpen: (form) => {
    const show = () => { for (const p of ['f', 'e']) { form[`${p}user`].disabled = !SYMBOL_ONLY.includes(form[`${p}format`].value); for (const k of ['length', 'type', 'width']) form[`${p}${k}`].disabled = !form[`${p}line`].checked; } };
    form.addEventListener('change', (e) => { const m = /^([fe])format$/.exec(e.target.name || ''); if (m?.[1] === 'f' && SYMBOL_ONLY.includes(e.target.value)) form.querySelector('[name=fnum][value=restartPage]').checked = true; show(); }); // 기호는 큰 수를 못 나타내 쪽마다 새로 매긴다
    show();
  } });
  if (!fd) return null;
  const read = (p, S) => {
    const v = {}, put = (k, now) => { if (now !== S[k]) v[k] = now; }, g = (k) => fd.get(`${p}${k}`);
    put('numberFormat', g('format')); if (SYMBOL_ONLY.includes(g('format'))) put('userChar', [...(g('user') || '★')][0]);
    put('prefixChar', g('prefix') || ''); put('suffixChar', g('suffix') || '');
    put('separatorEnabled', fd.has(`${p}line`));
    if (fd.has(`${p}line`)) { put('separatorLength', Number(g('length'))); put('separatorLineType', Number(g('type'))); put('separatorLineWidth', Number(g('width'))); put('separatorColor', g('color')); }
    for (const [k, n] of [['separatorMarginTop', 'top'], ['separatorMarginBottom', 'bottom'], ['noteSpacing', 'gap']]) if (Math.abs(fromMm(g(n)) - S[k]) > 3) v[k] = fromMm(g(n)); // mm로 보이며 깎인 끝자리는 바뀐 것이 아니다
    if (g('num')) put('numbering', g('num')); put('startNumber', int(fd, `${p}start`, 1, 65535, 1));
    if (g('place')) put('placement', g('place')); put('numberCodeSuperscript', fd.has(`${p}sup`));
    return Object.keys(v).length ? v : null;
  };
  return { foot: read('f', F), end: read('e', E), all: !many || fd.get('scope') === 'all' };
}

// ---------------- 개요 번호 모양·줄 번호 ----------------
export async function outlineNumberDialog(dialog, now, many) {
  // 직접 만든 모양은 맨 앞 칸에 둔다
  const own = now.kind && typeof now.kind === 'object' ? now.kind : null, list = [...(own ? [['own', '지금 모양(직접 만든 것)', own]] : []), ...NUMBERINGS.map((k, i) => [i, k.name, k])];
  const fd = await dialog('개요 번호 모양', `
    ${group('개요 번호 모양', `${cards('kind', list.map(([v, t, k]) => [v, t, numberingSample(k).map((s, j) => `<i style="padding-left:${j * 7}px">${esc(s)}</i>`).join('')]), own ? 'own' : Math.max(0, now.index), 'nums')}`)}
    ${num('start', '시작 번호', 1, { min: 1, max: 9999 })}
    ${scope(many)}`, { width: 520, side: actions([['own', '사용자 정의…']]) });
  if (!fd) return null;
  let index = fd.get('kind') === 'own' ? own : int(fd, 'kind', 0, NUMBERINGS.length - 1);
  if (fd.get('act') === 'own') { index = await numberShapeDialog(dialog, typeof index === 'object' ? index : NUMBERINGS[index]); if (!index) return null; }
  return { index, start: int(fd, 'start', 1, 9999, 1), all: fd.get('scope') === 'all' };
}
export async function lineNumberDialog(dialog, now, many) {
  const v = now.on ? now : { restart: 1, every: 1, distance: fromMm(3), start: 1 };
  const fd = await dialog('줄 번호 설정', `
    <div class="hd-line">${check('on', '줄 번호 넣기', true)}</div>
    <div class="hd-grid">${num('start', '시작 번호', v.start, { min: 1, max: 65535 })}${mm('distance', '본문과의 간격', v.distance, { max: 50 })}${num('every', '번호 간격', v.every, { min: 1, max: 100, unit: '줄' })}</div>
    ${group('번호 매기기', `<div class="hd-stack">${radio('restart', '1', '쪽마다 새 번호 시작', v.restart === 1)}${radio('restart', '2', '구역마다 새 번호 시작', v.restart === 2)}${radio('restart', '0', '이전 번호에 이어서 매기기', v.restart === 0)}</div>`)}
    ${scope(many)}`, { width: 500 });
  return fd && { on: fd.has('on'), start: int(fd, 'start', 1, 65535, 1), distance: fromMm(fd.get('distance')), every: int(fd, 'every', 1, 100, 1), restart: int(fd, 'restart', 0, 2, 1), all: fd.get('scope') === 'all' };
}

// ---------------- 찾아보기 ----------------
/** word: 고른 글 → { first, second, all } | null */
export async function indexMarkDialog(dialog, word, count) {
  const fd = await dialog('찾아보기 표시', `
    ${field('first', '낱말', word, 'maxlength="100"')}
    ${field('second', '딸린 낱말', '', 'maxlength="100" placeholder=""')}
    ${check('all', '이 낱말이 나오는 문단마다 모두 표시')}
    ${count ? `<p class="hint">찾아보기 표시: ${count}개</p>` : ''}`, { okLabel: '넣기', width: 440, onOpen: (form) => {
    const show = () => { form.querySelector('.hd-ok').disabled = !form.first.value.trim(); };
    form.first.addEventListener('input', show); show(); form.first.focus(); form.first.select();
  } });
  return fd && { first: fd.get('first'), second: fd.get('second'), all: fd.has('all') };
}
export async function indexDialog(dialog, count) {
  const fd = await dialog('찾아보기 만들기', `
    ${group('모양', `<div class="hd-stack">${check('title', "맨 위에 '찾아보기' 제목 넣기", true)}${check('heads', 'ㄱ, ㄴ, ㄷ으로 나누기', true)}</div><div class="hd-grid">${select('columns', '단', [[1, '한 단'], [2, '두 단'], [3, '세 단']], 2)}${select('leader', '채울 모양', [[0, '없음'], [3, '점선'], [1, '실선'], [2, '긴 점선']], 3)}</div>`)}
    <p class="hint">찾아보기 표시: ${count}개</p>`, { okLabel: '만들기', width: 430 });
  return fd && { title: fd.has('title'), heads: fd.has('heads'), columns: int(fd, 'columns', 1, 3), leader: Number(fd.get('leader')) };
}

/** 제목 차례 표시 → 0 지우기, 1 넣기, 2 빼기 */
export async function titleMarkDialog(dialog, now, many) {
  const fd = await dialog('제목 차례 표시', `
    ${group(many ? `고른 문단 ${many}개` : '지금 문단', `<div class="hd-stack">${radio('kind', '1', '차례에 넣기', now !== 1 && now !== 2)}${radio('kind', '2', '차례에서 빼기', now === 1)}${radio('kind', '0', '표시 지우기', now === 2, !now && !many)}</div>`)}`, { okLabel: '확인', width: 420 });
  return fd && Number(fd.get('kind'));
}
