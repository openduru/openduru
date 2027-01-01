// 편집 용지·단·정렬·글자 바꾸기·조판 부호 지우기 창. 이름과 차례는 한글 사용자에게 익숙한 것을 따르고 그림은 오픈두루 것이다.
import { either } from '../i18n/index.js';
import { group, mm, num, select, check, radio, tiles, later, fromMm, field } from './hwp-dialog.js';
import { pageFits, bodyHeight } from './page-ops.js';
import { headSample, usesTitle } from './page-more.js';
import { fieldsOf } from './text-tools.js';
import { myPapers, addPaper, dropPaper } from '../ui/papers.js';
import { PLAIN_LINES, lineType, lineWidth } from '../ui/line-pick.js';

// 용지(HWPUNIT: 1mm = 283.46). 이름은 흔히 쓰는 규격 이름
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mmHu = (v) => Math.round((v * 7200) / 25.4);
export const PAPERS = [
  ['A4', 210, 297], ['A3', 297, 420], ['A5', 148, 210], ['B4', 257, 364], ['B5', 182, 257], ['Letter', 215.9, 279.4], ['Legal', 215.9, 355.6], ['엽서', 100, 148], ['8절', 270, 390], ['16절', 190, 260],
].map(([name, w, h]) => ({ name, w: mmHu(w), h: mmHu(h) }));
/** 규격 용지와 내가 등록한 용지 */
const allPapers = () => [...PAPERS, ...myPapers()];
export const paperOf = (d) => allPapers().find((p) => Math.abs(p.w - d.width) < 60 && Math.abs(p.h - d.height) < 60)?.name || 'custom';

const PORTRAIT = '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M9 8h6M9 11h6M9 14h4"/>', LANDSCAPE = '<rect x="3" y="6" width="18" height="12" rx="1"/><path d="M7 10h10M7 13h7"/>';
const BIND = [
  ['0', '한쪽', '<rect x="6" y="3" width="12" height="18"/><path d="M9 3v18" stroke-dasharray="2 2"/>'],
  ['1', '맞쪽', '<path d="M12 4v17M3 4h18v17H3z"/><path d="M9.5 4v17M14.5 4v17" stroke-dasharray="2 2"/>'],
  ['2', either('위로', 'Top'), '<rect x="6" y="3" width="12" height="18"/><path d="M6 7h12" stroke-dasharray="2 2"/>'],
];
const MARGINS = [['marginTop', '위쪽'], ['marginHeader', '머리말'], ['marginLeft', '왼쪽'], ['marginRight', '오른쪽'], ['marginGutter', '제본'], ['marginFooter', '꼬리말'], ['marginBottom', '아래쪽']];

/**
 * 편집 용지. D: 지금 값, many: 구역이 둘 이상인가, word: 워드 문서(제본 방향 없음, 여기서부터 새 구역)
 * grid: 줄 격자(HWPUNIT, 0이면 안 씀. null이면 줄 격자 탭 없음), title: 창 이름, scope: 적용 범위를 고르는가
 * → { props, all, here, grid }, 바뀐 것이 없거나 취소면 null
 */
export async function pageDialog(dialog, D, many, word = false, { grid = null, title = '편집 용지', scope = true } = {}) {
  const sizeName = (p) => `${p.name} (${Math.round((p.w * 25.4) / 7200)}×${Math.round((p.h * 25.4) / 7200)}mm)`, papers = () => [...allPapers().map((p) => [p.name, sizeName(p)]), ['custom', '사용자 정의']];
  const now = paperOf(D), std = allPapers().find((p) => p.name === now) || { w: D.width, h: D.height };
  const basic = `
    ${group('용지 종류', `<div class="hd-line">${select('paper', '종류', papers().map(([a, t]) => [esc(a), esc(t)]), esc(now))}<button type="button" data-paper="drop" hidden>지우기</button></div>
      <div class="hd-grid">${mm('width', '폭', std.w, { min: 20 })}${mm('height', either('길이', 'Height'), std.h, { min: 20 })}</div><div class="hd-line" data-reg hidden><label class="hd-f"><span>용지 이름</span><input type="text" data-name maxlength="30" autocomplete="off" placeholder="내 용지"/></label><button type="button" data-paper="add">등록</button></div>`)}
    <div class="hd-half">${group('용지 방향', tiles('landscape', '용지 방향', [['0', either('세로', 'Portrait'), PORTRAIT], ['1', either('가로', 'Landscape'), LANDSCAPE]], D.landscape ? '1' : '0'))}${group('제본', word ? later(tiles('binding', '제본할 곳', BIND.map((b) => [...b, true]), '0')) : tiles('binding', '제본할 곳', BIND, String(D.binding || 0)))}</div>
    ${group('용지 여백', `<div class="hd-margins">${MARGINS.map(([k, l]) => mm(k, l, D[k]).replace('class="hd-f"', `class="hd-f ${k}"`)).join('')}<svg class="sheet" viewBox="0 0 90 100" aria-hidden="true"><rect width="90" height="100" fill="var(--surface-2)"/><path class="paper" fill="#fff" stroke="#333"/><path class="lines" stroke="#555" stroke-width="1.2" fill="none"/></svg></div>`)}
    ${scope ? `<div class="hd-line">${select('scope', '적용 범위', [['sec', '현재 구역'], ['all', '문서 전체'], ...(word ? [['here', '여기부터(새 구역)']] : [])], many ? 'sec' : 'all')}</div>` : ''}
    <p class="hint" data-bad role="alert" hidden>여백이 너무 커서 글이 들어갈 자리가 없습니다.</p>`;
  const lines = grid === null ? '' : `${group('줄 격자', `${radio('gridOn', '0', '격자 설정 안 함', !grid)}${radio('gridOn', '1', '줄 격자 설정', !!grid)}`)}
    ${group('줄 수 지정', `<div class="hd-grid">${num('gridLines', '한 쪽의 줄 수', 0, { min: 1, max: 400 })}${num('gridPt', '줄 간격', (grid || 1600) / 100, { min: 1, max: 1000, step: 0.1, by: 1, unit: 'pt' })}</div>`)}`;
  const fd = await dialog(title, grid === null ? basic : [{ id: 'basic', label: '기본', html: basic }, { id: 'grid', label: '줄 격자', html: lines }], { width: 520, onOpen: (form) => {
    const size = () => [fromMm(form.width.value), fromMm(form.height.value)];
    form.paper.addEventListener('change', () => { const p = allPapers().find((x) => x.name === form.paper.value); if (p) { form.width.value = ((p.w * 25.4) / 7200).toFixed(2); form.height.value = ((p.h * 25.4) / 7200).toFixed(2); } });
    for (const el of [form.width, form.height]) el.addEventListener('input', () => { const [width, height] = size(); form.paper.value = paperOf({ width, height }); });
    const relist = (v) => { form.paper.innerHTML = papers().map(([a, t]) => `<option value="${esc(a)}">${esc(t)}</option>`).join(''); form.paper.value = v; fits(); }, name = form.querySelector('[data-name]');
    const add = () => { const [width, height] = size(), n = name.value.trim(), bad = !n ? '용지 이름을 적으십시오.' : n === 'custom' || allPapers().some((p) => p.name === n) ? '같은 이름이 있습니다.' : ''; name.setCustomValidity(bad); if (bad) { name.reportValidity(); return; } addPaper({ name: n, w: width, h: height }); name.value = ''; relist(n); form.paper.focus(); };
    form.addEventListener('click', (e) => { const a = e.target.closest('[data-paper]')?.dataset.paper; if (a === 'add') add(); else if (a === 'drop') { dropPaper(form.paper.value); relist('custom'); form.paper.focus(); } });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }); name.addEventListener('input', () => name.setCustomValidity(''));
    const fits = (e) => {
      form.querySelector('[data-reg]').hidden = form.paper.value !== 'custom'; form.querySelector('[data-paper=drop]').hidden = !myPapers().some((p) => p.name === form.paper.value);
      const [width, height] = size(), v = { ...D, width, height, landscape: form.elements.landscape.value === '1', binding: word ? 0 : Number(form.binding.value) };
      for (const [k] of MARGINS) v[k] = fromMm(form[k].value);
      const ok = pageFits(v);
      if (grid !== null) {
        const on = form.elements.gridOn.value === '1', { gridLines, gridPt } = form.elements, h = bodyHeight(v) / 100;
        gridLines.disabled = gridPt.disabled = !on;
        if (ok && e?.target === gridLines) { if (Number(gridLines.value) >= 1) gridPt.value = String(Math.floor((h / Number(gridLines.value)) * 10) / 10); } else if (ok && Number(gridPt.value) > 0) gridLines.value = String(Math.max(1, Math.floor(h / Number(gridPt.value) + 1e-6)));
      }
      form.querySelector('[data-bad]').hidden = ok; form.querySelector('.hd-ok').disabled = !ok;
      // 종이와 본문 자리를 줄여 그린다
      const [w, h] = v.landscape ? [height, width] : [width, height], z = 86 / Math.max(w, h, 1), x0 = 45 - (w * z) / 2, y0 = 50 - (h * z) / 2, left = v.marginLeft + (v.binding === 2 ? 0 : v.marginGutter), top = v.marginTop + v.marginHeader + (v.binding === 2 ? v.marginGutter : 0), foot = h - v.marginBottom - v.marginFooter;
      form.querySelector('.sheet .paper').setAttribute('d', `M${x0} ${y0}h${w * z}v${h * z}h${-w * z}z`);
      let d = ''; if (ok) for (let y = y0 + top * z + 2; y < y0 + foot * z; y += 4) d += `M${x0 + left * z} ${y}H${x0 + (w - v.marginRight) * z}`;
      form.querySelector('.sheet .lines').setAttribute('d', d);
    };
    form.addEventListener('input', fits); form.addEventListener('change', fits); fits();
  } });
  if (!fd) return null;
  const props = {};
  for (const k of ['width', 'height', ...MARGINS.map(([m]) => m)]) if (fd.changed(k)) props[k] = fromMm(fd.get(k));
  if (fd.changed('landscape')) props.landscape = fd.get('landscape') === '1';
  if (fd.changed('binding')) props.binding = Number(fd.get('binding'));
  const all = many && fd.get('scope') === 'all', here = fd.get('scope') === 'here';
  if (grid !== null) { const v = fd.get('gridOn') === '1' ? Math.max(100, Math.min(100000, Math.round(Number(fd.get('gridPt')) * 100) || 1600)) : 0; if (v !== grid || all) return { props: all ? { ...D, ...props } : props, all, here, grid: v }; }
  return Object.keys(props).length || all || here ? { props: all && !word ? { ...D, ...props } : props, all, here } : null;
}

const col = (list) => `<rect x="3" y="4" width="18" height="16" rx="1"/>${list.map(([a, b]) => `<path d="M${a} 8h${b - a}M${a} 11h${b - a}M${a} 14h${b - a}M${a} 17h${b - a}" stroke-width="1.1"/>`).join('')}`;
const PRESET = [['1', '하나', col([[6, 18]])], ['2', '둘', col([[5, 11], [13, 19]])], ['3', '셋', col([[5, 8.5], [10.2, 13.8], [15.5, 19]])], ['left', '왼쪽', col([[5, 8.5], [10.5, 19]])], ['right', '오른쪽', col([[5, 13.5], [15.5, 19]])]];
/** 단. C: 지금 값, many: 구역이 둘 이상인가, word: 워드 문서, sel: 본문에서 글을 골랐는가 → { count, type, spacing, line, scope } 또는 null. 워드는 { count, spacing, separator, all, here } */
export async function columnsDialog(dialog, C, many = false, word = false, sel = false) {
  const scopes = word ? [['sec', '현재 구역'], ['all', '문서 전체'], ['here', '여기부터(새 구역)']] : [...(sel ? [['sel', '고른 글']] : []), ...(C.zones > 1 ? [['zone', '지금 다단']] : []), ['here', '커서부터(새 다단)'], ['sec', '현재 구역'], ['all', '문서 전체']];
  const scope0 = word ? (many ? 'sec' : 'all') : sel ? 'sel' : C.zones > 1 ? 'zone' : many ? 'sec' : 'all', line0 = C.separatorType ? { type: C.separatorType, width: C.separatorWidth } : { type: 1, width: 1 };
  const wide = C.shape?.widths || [], room = C.room || 0; let widths = [...wide], touched = false; // 단마다 다른 너비(HWPUNIT). 마지막 단은 남는 너비
  const fd = await dialog('단 설정', `
    ${word ? '' : group('단 종류', `<div class="hd-line">${radio('type', '0', '일반 단', !C.columnType)}${radio('type', '1', '배분 단', C.columnType === 1)}${radio('type', '2', '평행 단', C.columnType === 2)}</div>`)}
    ${group('자주 쓰이는 모양', `${tiles('preset', '모양', word ? PRESET.slice(0, 3) : PRESET, C.columnCount <= 3 && !wide.length ? C.columnCount : '')}${num('count', '단 개수', C.columnCount, { min: 1, max: 10 })}`)}
    <div class="hd-half">${group('구분선', word ? check('sep', '구분선 넣기', C.separator) : `<div class="hd-stack">${check('sep', '구분선 넣기', !!C.separatorType)}${lineType('lineType', '종류', PLAIN_LINES.filter(([v]) => v), line0.type)}${lineWidth('lineWidth', '굵기', line0.width)}</div>`)}${group('미리 보기', '<div class="hd-colview" aria-hidden="true"></div>')}</div>
    <div class="hd-half">${group('너비 및 간격', `${mm('spacing', '간격', C.columnCount > 1 ? C.spacing : 2268, { max: 100 })}${word ? '' : `${check('same', '단 너비 동일하게', !wide.length)}<div data-widths></div>`}`)}${word ? '' : group('단 방향', `<span class="hd-col">${[['0', '왼쪽부터'], ['1', '오른쪽부터'], ['2', '맞쪽']].map(([v, t]) => radio('dir', v, t, Number(v) === (C.shape?.direction || 0))).join('')}</span>`)}</div>
    <div class="hd-line">${select('scope', '적용 범위', scopes, scope0)}</div>`, { width: 540, onOpen: (form) => {
    const show = () => {
      const n = Math.max(1, Math.min(10, parseInt(form.count.value, 10) || 1));
      form.spacing.disabled = form.sep.disabled = n < 2;
      for (const k of ['lineType', 'lineWidth']) if (form[k]) form[k].disabled = n < 2 || !form.sep.checked;
      form.querySelector('.hd-colview').innerHTML = `<i class="${form.sep.checked && n > 1 ? 'sep' : ''}" style="gap:${Math.min(12, (parseFloat(form.spacing.value) || 0) / 2)}px">${Array.from({ length: n }, (_, i) => `<b style="flex:${!word && !form.same.checked && widths[i] ? widths[i] : 1}"></b>`).join('')}</i>`;
      if (word) return;
      form.same.disabled = n < 2; for (const r of form.querySelectorAll('[name=dir]')) r.disabled = n < 2;
      const box = form.querySelector('[data-widths]'), on = n > 1 && !form.same.checked, gap = fromMm(form.spacing.value);
      box.hidden = !on;
      if (!on) return;
      const free = room - gap * (n - 1), least = 1500;
      if (widths.length !== n) widths = Array(n).fill(Math.round(free / n));
      for (let i = 0, left = free; i < n - 1; i++) { widths[i] = Math.max(least, Math.min(widths[i], left - least * (n - 1 - i))); left -= widths[i]; }
      widths[n - 1] = free - widths.slice(0, -1).reduce((a, b) => a + b, 0);
      if (box.childElementCount !== n) box.innerHTML = widths.map((w, i) => mm(`w${i}`, `${i + 1}단`, w, { max: 1000 })).join('');
      widths.forEach((w, i) => { const el = form.elements[`w${i}`]; el.disabled = i === n - 1; if (document.activeElement !== el) el.value = ((w * 25.4) / 7200).toFixed(2); });
    };
    form.addEventListener('input', (e) => { if (/^w\d$/.test(e.target.name)) { widths[Number(e.target.name[1])] = fromMm(e.target.value); touched = true; } if (e.target.name === 'spacing' && !word && !form.same.checked) touched = true; show(); });
    form.addEventListener('change', (e) => { if (e.target.name === 'same') touched = true;
      if (e.target.name === 'preset' && (e.target.value === 'left' || e.target.value === 'right')) {
        const free = room - fromMm(form.spacing.value), a = Math.round(free / 3); form.count.value = 2; form.same.checked = false; widths = e.target.value === 'left' ? [a, free - a] : [free - a, a]; touched = true; show(); return;
      }
      if (e.target.name === 'preset') { form.count.value = e.target.value; if (!word) { form.same.checked = true; touched = true; } } if (e.target.name === 'count') for (const r of form.querySelectorAll('[name=preset]')) r.checked = r.value === form.count.value; show(); });
    show();
  } });
  if (!fd) return null;
  const scope = fd.get('scope'), here = scope === 'here', v = { here, scope, separator: fd.has('sep'), count: Math.max(1, Math.min(10, parseInt(fd.get('count'), 10) || 1)), type: Number(fd.get('type')), spacing: fd.has('spacing') ? Math.min(32000, fromMm(fd.get('spacing'))) : C.spacing || 2268, all: many && scope === 'all' };
  v.line = v.separator ? { type: Number(fd.get('lineType')) || 1, width: Number(fd.get('lineWidth')) || 0 } : { type: 0, width: 0 };
  if (!word) {
    const dir = Number(fd.get('dir') ?? (C.shape?.direction || 0)), even = v.count < 2 || fd.has('same');
    v.shape = { direction: dir, widths: even ? [] : widths, gaps: even ? [] : Array(v.count - 1).fill(v.spacing) };
    if (!touched && v.count === C.columnCount && wide.length) v.shape = { ...C.shape, direction: dir }; // 손대지 않았으면 다른 간격까지 그대로
    v.shaped = touched || dir !== (C.shape?.direction || 0) || v.count !== C.columnCount;
  }
  const same = !v.shaped && v.count === C.columnCount && (v.count === 1 || v.spacing === C.spacing);
  if (word) return !v.all && !here && v.separator === !!C.separator && same ? null : v;
  return (scope === scope0 || scope === 'zone') && !here && C.zones < 2 && !many && same && v.type === C.columnType && (v.count === 1 || (v.line.type === (C.separatorType || 0) && (!v.line.type || v.line.width === C.separatorWidth))) ? null : v;
}

const CUTS = [['\t', '탭'], [',', '쉼표'], [' ', '빈칸'], ['', '기호']];
/**
 * 정렬. cols: 표면 [[칸 번호, 이름]], texts: 문단이면 고른 문단들의 글
 * → text-tools의 sortRows·sortParagraphs가 받는 { spots, header, cut, merge, back }, 취소면 null
 */
export async function sortDialog(dialog, cols, texts = []) {
  const places = (cut, merge) => (cols ? cols : [[0, '문단'], ...Array.from({ length: Math.min(30, Math.max(1, ...texts.map((t) => (cut ? fieldsOf(t, cut, merge).length : 1)))) }, (_, i) => [i + 1, `필드 ${i + 1}`])]);
  const none = ['-1', '(없음)'], row = (n, name) => `<div class="hd-line hd-sort">${select(`at${n}`, name, n ? [none, ...places('\t')] : places('\t'), n ? '-1' : places('\t')[0][0])}${select(`by${n}`, '', [['text', '글자 (가나다·ABC)'], ['number', '숫자'], ['date', '날짜'], ['end', '글자 (받침부터)']], 'text')}${select(`desc${n}`, '', [['0', '오름차순'], ['1', '내림차순']], '0')}</div>`;
  const cutOf = (v, own) => (v === '3' ? own : CUTS[Number(v)]?.[0] || '\t');
  const fd = await dialog(either('정렬', 'Sort'), `
    ${group('정렬 기준', ['첫 번째 위치', '두 번째 위치', '세 번째 위치'].map((t, i) => row(i, t)).join(''))}
    ${cols ? '' : group('필드 구분', `<div class="hd-line">${CUTS.map(([, t], i) => radio('cut', String(i), t, !i)).join('')}<input type="text" name="own" class="hd-own" maxlength="10" aria-label="구분 기호" autocomplete="off"/></div>${check('merge', '연속된 구분 기호 무시')}`)}
    ${group('정렬 설정', `${cols ? check('header', '첫 줄은 제목이라 그대로 두기') : ''}${check('back', '뒤에서 앞으로 비교')}`)}`, { okLabel: '실행', width: 500, onOpen: (form) => {
    const f = form.elements, show = (e) => {
      if (!cols) {
        f.own.disabled = f.cut.value !== '3';
        if (!e || ['cut', 'own', 'merge'].includes(e.target.name)) for (const n of [0, 1, 2]) { const v = f[`at${n}`].value; f[`at${n}`].innerHTML = (n ? [none, ...places(cutOf(f.cut.value, f.own.value), f.merge.checked)] : places(cutOf(f.cut.value, f.own.value), f.merge.checked)).map(([a, t]) => `<option value="${a}">${t}</option>`).join(''); f[`at${n}`].value = v; if (f[`at${n}`].selectedIndex < 0) f[`at${n}`].selectedIndex = 0; }
      }
      for (const n of [1, 2]) f[`by${n}`].disabled = f[`desc${n}`].disabled = f[`at${n}`].value === '-1';
    };
    form.addEventListener('input', show); form.addEventListener('change', show); show();
  } });
  if (!fd) return null;
  const spots = [0, 1, 2].map((n) => ({ at: Number(fd.get(`at${n}`)), by: fd.get(`by${n}`) || 'text', desc: fd.get(`desc${n}`) === '1' })).filter((s) => s.at >= 0);
  return { spots, header: fd.has('header'), cut: cols ? '' : cutOf(fd.get('cut'), fd.get('own') || ''), merge: fd.has('merge'), back: fd.has('back') };
}

let lastChange = 'upper';
/** 글자 바꾸기 → CHANGES의 이름, 또는 'simp'(간체로)·'trad'(번체로). china: 간체·번체를 바꿀 수 있는가(윈도우 앱), first: 처음 고를 것 */
export async function changeDialog(dialog, { china = false, first = null } = {}) {
  if (first) lastChange = first;
  const r = (v, l, off = false) => radio('how', v, l, v === lastChange && !off, off);
  const fd = await dialog('글자 바꾸기', `
    ${group('영문 대문자·소문자', `<div class="hd-col">${r('upper', '모두 대문자로 (HELLO WORLD)')}${r('lower', '모두 소문자로 (hello world)')}${r('sentence', '문장 첫 글자만 대문자로 (Hello world)')}${r('word', '낱말 첫 글자만 대문자로 (Hello World)')}${r('swap', '대문자와 소문자를 서로 바꾸기')}</div>`)}
    ${group('전각·반각', `<div class="hd-col">${r('full', '전각 글자로 (ＡＢＣ１２３)')}${r('half', '반각 글자로 (ABC123)')}</div>`)}
    ${group('일어', `<div class="hd-col">${r('kata', '히라가나를 가타카나로 (ひら → ヒラ)')}${r('hira', '가타카나를 히라가나로 (カタ → かた)')}</div>`)}
    ${group('간체·번체', `<div class="hd-col" ${china ? '' : 'title="윈도우 앱에서만 사용"'}>${r('trad', '간체를 번체로 (汉 → 漢)', !china)}${r('simp', '번체를 간체로 (漢 → 汉)', !china)}</div>`)}`, { okLabel: either('바꾸기', 'Convert'), width: 420 });
  if (fd) lastChange = fd.get('how') || lastChange;
  return fd && lastChange;
}

/** 조판 부호 지우기. list: [[이름, 개수]] → 지울 이름들 */
export async function codesDialog(dialog, list) {
  const fd = await dialog('조판 부호 지우기', `
    ${group('조판 부호 목록', `<div class="hd-col hd-boxlist">${list.map(([k, n], i) => check(`k${i}`, `${k} (${n}개)`)).join('')}</div><div class="hd-line"><button type="button" data-every>모두 선택</button></div>`)}
    <p class="hint">머리말·각주에 든 글도 함께 지워집니다.</p>`, { okLabel: '지우기', width: 420, onOpen: (form) => {
    const ok = form.querySelector('.hd-ok'), show = () => { ok.disabled = !form.querySelector('input:checked'); };
    form.querySelector('[data-every]').addEventListener('click', () => { const all = [...form.querySelectorAll('.hd-boxlist input')], v = !all.every((b) => b.checked); for (const b of all) b.checked = v; show(); });
    form.addEventListener('change', show); show();
  } });
  return fd && list.filter((_, i) => fd.has(`k${i}`)).map(([k]) => k);
}

const FIRST = [['hideHeader', '머리말'], ['hideFooter', '꼬리말'], ['hideMasterPage', '바탕쪽'], ['hideBorder', '쪽 테두리'], ['hideFill', '쪽 배경']], STARTS = [['pageNum', '쪽'], ['pictureNum', '그림'], ['tableNum', '표'], ['equationNum', '수식']];
/** 구역 설정. S: getSectionDef → { props(바뀐 것만), all } | null */
export async function sectionDialog(dialog, S, many) {
  const fd = await dialog('구역 설정', `
    ${group('시작 번호', `<div class="hd-grid">${STARTS.map(([k, t]) => num(k, t, S[k] || 0, { min: 0, max: 65535 })).join('')}</div>${select('pageNumType', '시작 쪽', [[0, '이어서'], [2, '짝수 쪽에서'], [1, '홀수 쪽에서']], S.pageNumType || 0)}`)}
    ${group('첫 쪽에만 감추기', `<div class="hd-grid">${FIRST.map(([k, t]) => check(k, t, S[k])).join('')}</div>`)}
    ${group('글자 방향', `${select('textDirection', '본문', [[0, '가로쓰기'], [1, '세로쓰기(영문 눕힘)'], [2, '세로쓰기(영문 세움)']], S.textDirection || 0)}`)}
    ${group('기타', `${check('hideEmptyLine', '쪽 첫머리의 빈 줄 감추기', S.hideEmptyLine)}${mm('columnSpacing', '단 사이 간격', S.columnSpacing, { max: 100 })}`)}
    <div class="hd-line">${select('scope', '적용 범위', [['sec', '현재 구역'], ['all', '문서 전체']], many ? 'sec' : 'all')}</div>`, { width: 440 });
  if (!fd) return null;
  const props = {};
  for (const [k] of STARTS) if (fd.changed(k)) props[k] = Math.max(0, Math.min(65535, Math.round(Number(fd.get(k))) || 0));
  for (const k of [...FIRST.map(([n]) => n), 'hideEmptyLine']) if (fd.has(k) !== !!S[k]) props[k] = fd.has(k);
  if (fd.changed('pageNumType')) props.pageNumType = Number(fd.get('pageNumType'));
  if (fd.changed('textDirection')) props.textDirection = Number(fd.get('textDirection'));
  if (fd.changed('columnSpacing')) props.columnSpacing = fromMm(fd.get('columnSpacing'));
  return Object.keys(props).length ? { props, all: many && fd.get('scope') === 'all' } : null;
}
/** 머리말·꼬리말 마당 → { i, top, apply, title } | null */
export async function headsDialog(dialog, heads, top = true) {
  const row = (h) => `<span class="hd-headsee ${h[4] ? 'rule' : ''}">${[1, 2, 3].map((k) => `<i>${esc(headSample(h[k], ''))}</i>`).join('')}</span>`;
  const fd = await dialog('머리말/꼬리말 마당', `<div class="hd-line">${radio('top', '1', '머리말', top)}${radio('top', '0', '꼬리말', !top)}${select('apply', '쪽', [[0, either('양쪽', 'Both pages')], [2, '홀수 쪽'], [1, '짝수 쪽']], 0)}</div>
    <div class="hd-sets one" role="radiogroup" aria-label="모양">${heads.map((h, i) => `<label><input type="radio" name="i" value="${i}" ${i ? '' : 'checked'}/><span class="paper head">${row(h)}</span><b>${h[0]}</b></label>`).join('')}</div>
    ${field('title', '넣을 글', '', 'maxlength="60" placeholder="예: 도담 이야기"')}<p class="hint">이미 있는 머리말과 꼬리말은 바뀝니다.</p>`, { okLabel: '넣기', width: 520, onOpen: (form) => {
    const show = () => { const h = heads[Number(form.elements.i.value)], on = usesTitle(h); form.elements.title.disabled = !on; form.querySelector('.hd-ok').disabled = on && !form.elements.title.value.trim(); };
    form.addEventListener('input', show); form.addEventListener('change', show); show();
  } });
  return fd && { i: Number(fd.get('i')), top: fd.get('top') === '1', apply: Number(fd.get('apply')), title: String(fd.get('title') || '').trim() };
}
