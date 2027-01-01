// 문단 모양(Alt+T) 창과, 글자 모양 창(char-dialog.js)도 쓰는 테두리·배경 탭. 탭은 한글과 같은 차례(기본 / 확장 / 탭 설정 / 테두리·배경)다.
// 창에서 바꾼 것만 돌려준다. 고른 글의 값이 서로 다르면 그 칸은 비워 두고, 손대지 않으면 저마다 그대로 둔다.
import { PLAIN_LINES, lineType } from '../ui/line-pick.js';
import { allSpin } from '../ui/number-box.js';
import { borderBox, edgesOf, firstLine, EDGES, PATTERN } from './border-box.js';
import { group, mm, num, select, check, radio, picks, later, color, fromMm } from './hwp-dialog.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : d);
const LINES = (list) => list.map(([a, b], i) => `<path d="M${a} ${5 + i * 3.5}H${b}"/>`).join('');
const ALIGN = [['justify', '양쪽 정렬', LINES([[4, 20], [4, 20], [4, 20], [4, 20], [4, 14]])], ['left', '왼쪽 정렬', LINES([[4, 20], [4, 14], [4, 18], [4, 12], [4, 16]])], ['center', '가운데 정렬', LINES([[4, 20], [7, 17], [5, 19], [8, 16], [6, 18]])], ['right', '오른쪽 정렬', LINES([[4, 20], [10, 20], [6, 20], [12, 20], [8, 20]])],
  ['distribute', '배분 정렬', `${LINES([[4, 20], [4, 20], [4, 20], [4, 20]])}<path stroke-dasharray="1.5 2.5" d="M4 19h16"/>`], ['split', '나눔 정렬', `${LINES([[4, 20], [4, 20], [4, 20], [4, 20]])}<path stroke-dasharray="4 3" d="M4 19h16"/>`]];
const TAB_KIND = [[0, '왼쪽'], [1, '오른쪽'], [2, '가운데'], [3, '소수점']];
const TAB_FILL = [[0, '채우지 않음'], ...PLAIN_LINES.filter(([v]) => v)];

/** 테두리·배경 묶음. C: borderLeft… fillType, fillColor → { html, bind(form), of(fd, hit): 바뀐 것 } */
export function borderPane(C, more = '') {
  const box = borderBox({ line: firstLine(C, { type: 1, width: 0, color: '#000000' }), now: edgesOf(C), pre: 'b' }), solid = C.fillType === 'solid';
  const html = `${box.html}
    ${group('배경', `<div class="hd-half">${check('paint', '면 색 채우기', solid)}<span></span>${color('bFill', '면 색', hex(solid ? C.fillColor : '', '#fff2cc'))}<span></span>${select('bPattern', '무늬 모양', PATTERN, solid ? C.patternType ?? -1 : -1)}${color('bInk', '무늬 색', hex(solid ? C.patternColor : '', '#000000'))}</div>`)}${more}`;
  const bind = (form) => {
    box.bind(form);
    const f = form.elements, FILL = ['bFill', 'bPattern', 'bInk'];
    form.addEventListener('change', (e) => { if (FILL.some((k) => f[k] === e.target || f[k] === e.target.querySelector?.('input')) && !f.paint.checked) { f.paint.checked = true; f.paint.dispatchEvent(new Event('change', { bubbles: true })); } });
  };
  // 엔진은 네 변과 배경을 한 벌로 받는다. 하나만 바꿔도 나머지는 그대로 있어야 한다
  const of = (fd, hit) => {
    const v = {}, line = box.marks.size > 0, fill = hit.has('paint') || (fd.has('paint') && ['bFill', 'bPattern', 'bInk'].some((k) => fd.changed(k)));
    if (!line && !fill) return v;
    for (const [k, K] of Object.entries(EDGES)) v[`border${K}`] = box.at(k) || { type: 0, width: 0, color: '#000000' };
    if (fill) Object.assign(v, fd.has('paint') ? { fillType: 'solid', fillColor: fd.get('bFill'), patternColor: fd.get('bInk'), patternType: Number(fd.get('bPattern')) } : { fillType: 'none' });
    if (C.borderFillId) v.borderFillId = C.borderFillId; // 적지 않은 것(그러데이션·그림 배경까지)은 지금 정의를 이어받는다
    return v;
  };
  return { html, bind, of };
}

/** 값이 서로 다른 칸을 비우고, 손댄 확인란을 센다. mixed: 칸 이름 집합 */
export function watch(form, mixed, hit) {
  for (const k of mixed) {
    const el = form.elements[k];
    if (!el) continue;
    if (el instanceof RadioNodeList) { for (const r of el) r.checked = false; continue; }
    if (el.type === 'checkbox') el.indeterminate = true; else if (el.tagName === 'SELECT') el.selectedIndex = -1; else if (el.type !== 'hidden') el.value = '';
  }
  form.addEventListener('change', (e) => { if (e.target.type === 'checkbox') hit.add(e.target.name); });
}

/** p: 지금 문단 모양(길이는 HWPUNIT). 바뀐 것 | null */
export async function paraShapeDialog(dialog, p, { title = '문단 모양', mixed = [], style = false, tab = null } = {}) {
  const pt = (v) => (Number.isFinite(v) ? Math.round(v) / 100 : 0), hit = new Set(), diff = new Set(mixed);
  const names = { alignment: 'align', marginLeft: 'left', marginRight: 'right', lineSpacingType: 'lstype', lineSpacing: 'ls', spacingBefore: 'before', spacingAfter: 'after', verticalAlign: 'valign', englishBreakUnit: 'enBreak', koreanBreakUnit: 'koBreak' };
  const percent = !p.lineSpacingType || p.lineSpacingType === 'Percent', gap = p.borderSpacing || [0, 0, 0, 0];
  let tabs = (p.tabStops || []).map((t) => ({ ...t })), gone = [], tabsHit = false;
  const border = style ? null : borderPane(p, `${group('간격', `<div class="hd-grid four">${['왼쪽', '오른쪽', '위쪽', '아래쪽'].map((t, i) => mm(`gap${i}`, t, gap[i], { max: 100 })).join('')}${allSpin(['gap0', 'gap1', 'gap2', 'gap3'])}</div>`)}
        <div class="hd-line">${check('borderConnect', '문단 테두리 연결', p.borderConnect)}${check('borderIgnoreMargin', '문단 여백 무시', p.borderIgnoreMargin)}</div>`);
  const row = (t, i, back) => `<li><span>${pt(t.position)} pt</span><span>${TAB_KIND.find(([v]) => v === t.type)?.[1] || ''}</span><span>${t.fill ? TAB_FILL.find(([v]) => v === t.fill)?.[1] || '채움' : ''}</span><button type="button" data-${back ? 'back' : 'drop'}="${i}" aria-label="${pt(t.position)} pt 탭 ${back ? '되살리기' : '지우기'}">${back ? '되살리기' : '지우기'}</button></li>`;
  const kind = p.headType || 'None', firstLine = p.indent > 0 ? 'in' : p.indent < 0 ? 'out' : 'none';
  const fd = await dialog(title, [
    { id: 'base', label: '기본', html: `
      ${group('일반', picks('align', '정렬', ALIGN, p.alignment))}
      <div class="hd-half">${group('여백', `${num('left', '왼쪽', pt(p.marginLeft), { min: -2000, max: 2000, step: 'any', unit: 'pt' })}${num('right', '오른쪽', pt(p.marginRight), { min: -2000, max: 2000, step: 'any', unit: 'pt' })}`)}
      ${group('첫 줄', `<div class="hd-first"><div class="hd-col">${radio('first', 'none', '보통', firstLine === 'none')}${radio('first', 'in', '들여쓰기', firstLine === 'in')}${radio('first', 'out', '내어쓰기', firstLine === 'out')}</div>${num('indent', '', Math.abs(pt(p.indent)), { min: 0, max: 2000, step: 'any', unit: 'pt', off: firstLine === 'none' })}</div>`)}</div>
      ${group('간격', `<div class="hd-half"><div class="hd-stack">${select('lstype', '줄 간격', [['Percent', '글자에 따라'], ['Fixed', '고정 값'], ['SpaceOnly', '여백만 지정'], ['Minimum', '최소']], p.lineSpacingType || 'Percent')}<div class="hd-in">${num('ls', '', percent ? Math.round(p.lineSpacing || 160) : pt(p.lineSpacing), { min: 0, max: 2000, step: 'any', unit: percent ? '%' : 'pt' })}</div></div>
        <div class="hd-stack">${num('before', '문단 위', pt(p.spacingBefore), { max: 2000, step: 'any', unit: 'pt' })}${num('after', '문단 아래', pt(p.spacingAfter), { max: 2000, step: 'any', unit: 'pt' })}</div></div>${later(check('grid', '편집 용지의 줄 격자 사용', false, true))}`)}
      ${group('줄 나눔 기준', `<div class="hd-half"><div class="hd-stack">${select('koBreak', '한글 단위', [[1, '글자'], [0, '어절']], p.koreanBreakUnit ?? 1)}${select('enBreak', '영어 단위', [[0, '단어'], [1, '하이픈'], [2, '글자']], p.englishBreakUnit || 0)}</div><div>${num('minSpace', '최소 공백', 100 - (p.condense || 0), { min: 25, max: 100, unit: '%' })}</div></div>`)}
      <div class="hd-psample" role="img" aria-label="미리 보기"><p>${'이전 문단 '.repeat(14)}</p><p class="me">${'가나다라AaBbCc12345 '.repeat(9)}</p><p>${'이후 문단 '.repeat(14)}</p></div>` },
    { id: 'more', label: '확장', html: `
      ${style ? '' : group('문단 종류', `<div class="hd-line">${[['None', '없음'], ['Outline', '개요 문단'], ['Number', '번호 문단'], ['Bullet', '글머리표 문단']].map(([v, t]) => radio('head', v, t, kind === v)).join('')}</div>${select('level', '수준', [0, 1, 2, 3, 4, 5, 6].map((i) => [i, `${i + 1} 수준`]), p.paraLevel || 0)}`)}
      ${group('기타', `<div class="hd-col">${check('widowOrphan', '외톨이줄 보호', p.widowOrphan)}${check('keepWithNext', '다음 문단과 함께', p.keepWithNext)}${check('keepLines', '문단 보호', p.keepLines)}${check('pageBreakBefore', '문단 앞에서 항상 쪽 나눔', p.pageBreakBefore)}${check('fontLineHeight', '글꼴에 어울리는 줄 높이', p.fontLineHeight)}${check('singleLine', '한 줄로 입력', p.singleLine)}${check('autoSpaceKrEn', '한글과 영어 간격을 자동 조절', p.autoSpaceKrEn)}${check('autoSpaceKrNum', '한글과 숫자 간격을 자동 조절', p.autoSpaceKrNum)}</div>${select('valign', '세로 정렬', [[0, '글꼴 기준'], [1, '위쪽'], [2, '가운데'], [3, '아래쪽']], p.verticalAlign || 0)}`)}` },
    ...(style ? [] : [
      { id: 'tab', label: '탭 설정', html: `
        ${group('탭 종류', `<div class="hd-line">${TAB_KIND.map(([v, t]) => radio('tKind', v, t, v === 0)).join('')}</div>`)}
        ${group('탭 위치', `<div class="hd-line">${lineType('tFill', '채울 모양', TAB_FILL, 0)}${num('tPos', '탭 위치', 50, { min: 1, max: 2000, step: 1, unit: 'pt' })}<button type="button" data-add>추가</button></div>`)}
        ${group('탭 목록', '<ul class="hd-tablist" data-list="now"></ul>')}
        ${group('지운 탭 목록', '<ul class="hd-tablist low" data-list="gone"></ul>')}
        ${group('기본 탭', num('tabBase', '간격', pt((p.defaultTabSpacing || 8000) / 2), { min: 1, max: 1000, step: 0.5, unit: 'pt' }))}
        ${group('자동 탭', `<div class="hd-col">${check('tabAutoLeft', '내어쓰기용 자동 탭', p.tabAutoLeft)}${check('tabAutoRight', '문단 오른쪽 끝 자동 탭', p.tabAutoRight)}</div>`)}` },
      { id: 'border', label: '테두리/배경', html: border.html },
    ]),
  ], { width: 640, tab, keep: 'parashape', onOpen: (form) => {
    border?.bind(form);
    watch(form, [...diff].map((k) => names[k] || k), hit);
    const f = form.elements, ul = form.querySelector('[data-list=now]'), dead = form.querySelector('[data-list=gone]');
    f.lstype.addEventListener('change', () => { f.ls.value = f.lstype.value === 'Percent' ? 160 : f.lstype.value === 'SpaceOnly' ? 6 : 16; form.querySelector('.hd-in em').textContent = f.lstype.value === 'Percent' ? '%' : 'pt'; });
    if (diff.has('indent')) for (const r of f.first) r.checked = false;
    for (const r of f.first) r.addEventListener('change', () => { f.indent.disabled = f.first.value === 'none'; if (!f.indent.disabled && !(Number(f.indent.value) > 0)) f.indent.value = 10; f.indent.select(); });
    const me = form.querySelector('.hd-psample .me'), paint = () => {
      const v = (k) => Number(f[k].value) || 0, k = 0.8, first = f.first.value === 'in' ? v('indent') : f.first.value === 'out' ? -v('indent') : 0; // 견본은 실제의 0.8배쯤
      const al = { justify: 'justify', distribute: 'justify', split: 'justify' }[f.align.value] || f.align.value || 'justify';
      me.style.cssText = `text-align:${al};text-align-last:${{ distribute: 'justify', split: 'justify' }[f.align.value] || 'auto'};padding:${v('before') * k}px ${Math.max(0, v('right')) * k}px ${v('after') * k}px ${Math.max(0, v('left') + (first < 0 ? -first : 0)) * k}px;text-indent:${first * k}px;line-height:${f.lstype.value === 'Percent' ? (v('ls') || 160) / 100 * 1.05 : 1.6};word-break:${f.koBreak.value === '0' ? 'keep-all' : f.enBreak.value === '2' ? 'break-all' : 'normal'}`;
    };
    form.addEventListener('input', paint); form.addEventListener('change', paint); paint();
    if (f.head) { const lv = () => { f.level.disabled = !f.head.value || f.head.value === 'None'; }; for (const r of f.head) r.addEventListener('change', lv); lv(); }
    if (!ul) return;
    const draw = () => { ul.innerHTML = tabs.map((t, i) => row(t, i)).join('') || '<li class="hint">정한 탭 없음</li>'; dead.innerHTML = gone.map((t, i) => row(t, i, true)).join('') || '<li class="hint">없음</li>'; };
    const add = (t) => { tabs = [...tabs.filter((x) => x.position !== t.position), t].sort((a, b) => a.position - b.position); gone = gone.filter((x) => x.position !== t.position); tabsHit = true; draw(); };
    draw();
    form.querySelector('[data-add]').addEventListener('click', () => {
      const position = Math.round((parseFloat(f.tPos.value) || 0) * 100);
      if (position < 1) return;
      add({ position, type: Number(f.tKind.value), fill: Number(f.tFill.value) }); f.tPos.focus(); f.tPos.select();
    });
    ul.addEventListener('click', (e) => { const b = e.target.closest('[data-drop]'); if (b) { gone.push(...tabs.splice(Number(b.dataset.drop), 1)); tabsHit = true; draw(); } });
    dead.addEventListener('click', (e) => { const b = e.target.closest('[data-back]'); if (b) add(gone[Number(b.dataset.back)]); });
  } });
  if (!fd) return null;
  const v = {}, got = (k) => fd.changed(k) && fd.get(k) !== '', hu = (k) => Math.round((parseFloat(fd.get(k)) || 0) * 100);
  if (got('align')) v.alignment = fd.get('align');
  for (const [k, key] of [['left', 'marginLeft'], ['right', 'marginRight'], ['before', 'spacingBefore'], ['after', 'spacingAfter']]) if (got(k)) v[key] = hu(k);
  if (fd.get('first') && (fd.changed('first') || got('indent'))) v.indent = { none: 0, in: 1, out: -1 }[fd.get('first')] * (hu('indent') || 0) || 0;
  if (got('lstype') || got('ls')) { v.lineSpacingType = fd.get('lstype') || p.lineSpacingType || 'Percent'; v.lineSpacing = v.lineSpacingType === 'Percent' ? Math.max(50, Math.min(500, parseInt(fd.get('ls'), 10) || 160)) : hu('ls'); }
  for (const k of ['widowOrphan', 'keepWithNext', 'keepLines', 'pageBreakBefore', 'fontLineHeight', 'singleLine', 'autoSpaceKrEn', 'autoSpaceKrNum', 'tabAutoLeft', 'tabAutoRight', 'borderConnect', 'borderIgnoreMargin']) if (hit.has(k)) v[k] = fd.has(k);
  for (const [k, key] of [['valign', 'verticalAlign'], ['enBreak', 'englishBreakUnit'], ['koBreak', 'koreanBreakUnit']]) if (got(k)) v[key] = Number(fd.get(k));
  if (style) return v;
  if (got('minSpace')) v.condense = 100 - Math.max(25, Math.min(100, Math.round(Number(fd.get('minSpace'))) || 100));
  if (got('head') || got('level')) v.head = { type: fd.get('head') || kind, level: Number(fd.get('level')) || 0 };
  if (tabsHit) v.tabStops = tabs.map(({ position, type, fill }) => ({ position, type, fill }));
  if ([0, 1, 2, 3].some((i) => got(`gap${i}`))) v.borderSpacing = [0, 1, 2, 3].map((i) => fromMm(fd.get(`gap${i}`)));
  if (got('tabBase')) v.defaultTab = hu('tabBase') * 2;
  return Object.assign(v, border.of(fd, hit));
}
