// 표 대화상자: 표/셀 속성, 셀 테두리/배경, 셀 나누기, 표 만들기, 줄/칸 추가·지우기, 계산식.
// 탭과 묶음의 이름·자리는 한글 사용자에게 익숙한 것을 따른다. 창은 값만 모으고, 문서는 table-ops.js로 고친다.
import { either } from '../i18n/index.js';
import { SKEWS } from './object-points.js';
import { LINE_TYPES, PLAIN_LINES, LINE_WIDTHS, lineArt, lineType, lineWidth } from '../ui/line-pick.js';
import { borderBox, edgesOf, PATTERN } from './border-box.js';
import { group, mm, num, select, check, radio, picks, color, allOf, fromMm, toMm } from './hwp-dialog.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const int = (fd, name, lo, hi, def = lo) => { const v = parseInt(fd.get(name), 10); return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : def)); };
/** 묶음 안의 칸을 켜고 끈다 */
const enable = (root, on) => { for (const x of root.querySelectorAll('input, select, button')) x.disabled = !on; root.classList.toggle('off', !on); };

// ---------------- 표/셀 속성(P) ----------------
const WRAP = [
  ['Square', '어울림', '<path d="M4 5h16M4 19h16M15 9.5h5M15 14.5h5"/><rect x="4" y="8.5" width="8" height="7" fill="currentColor" stroke="none"/>'],
  ['TopAndBottom', '자리 차지', '<path d="M4 4.5h16M4 19.5h16"/><rect x="7" y="8" width="10" height="8" fill="currentColor" stroke="none"/>'],
  ['InFrontOfText', '글 앞으로', '<path d="M4 5h16M4 9.5h16M4 14.5h16M4 19h16"/><rect x="8" y="7.5" width="8" height="9" fill="currentColor" stroke="none"/>'],
  ['BehindText', '글 뒤로', '<rect x="7" y="6.5" width="10" height="11" fill="currentColor" stroke="none" opacity=".3"/><path d="M4 5h16M4 9.5h16M4 14.5h16M4 19h16"/>'],
];
const CAPTION = [
  ['none', '없음', '<rect x="5" y="6" width="14" height="12"/><path d="m5 6 14 12"/>'],
  ['0', '왼쪽', '<rect x="10" y="6" width="10" height="12"/><path d="M4 10h3M4 14h3"/>'],
  ['1', '오른쪽', '<rect x="4" y="6" width="10" height="12"/><path d="M17 10h3M17 14h3"/>'],
  ['2', '위', '<rect x="5" y="9" width="14" height="10"/><path d="M8 5h8"/>'],
  ['3', '아래', '<rect x="5" y="5" width="14" height="10"/><path d="M8 19h8"/>'],
];
const VALIGN = [
  [0, '위', '<rect x="4" y="4" width="16" height="16"/><path d="M8 7.5h8M8 10.5h8"/>'],
  [1, '가운데', '<rect x="4" y="4" width="16" height="16"/><path d="M8 10.5h8M8 13.5h8"/>'],
  [2, '아래', '<rect x="4" y="4" width="16" height="16"/><path d="M8 13.5h8M8 16.5h8"/>'],
];
const HREL = [['Paper', '종이'], ['Page', '쪽'], ['Column', either('단', 'Column')], ['Para', '문단']];
const VREL = [['Paper', '종이'], ['Page', '쪽'], ['Para', '문단']];
const HPOS = [['Left', '왼쪽'], ['Center', '가운데'], ['Right', '오른쪽'], ['Inside', '안쪽'], ['Outside', '바깥쪽']];
const VPOS = [['Top', '위'], ['Center', '가운데'], ['Bottom', '아래'], ['Inside', '안쪽'], ['Outside', '바깥쪽']];
const four = (pre, s, off = false) => `<div class="hd-grid four">${mm(`${pre}Left`, '왼쪽', s[0], { off })}${mm(`${pre}Top`, '위쪽', s[2], { off })}${mm(`${pre}Right`, '오른쪽', s[1], { off })}${mm(`${pre}Bottom`, '아래쪽', s[3], { off })}${allOf(pre)}</div>`;

/** 그림·도형·묶음의 개체 속성. O: 지금 값 → 바꿀 값(없으면 null) */
const ARROWS = [[0, '없음'], [1, '화살'], [2, '열린 화살'], [3, '오목한 화살'], [4, '마름모'], [5, '동그라미'], [6, '네모']];
const ARROW_SIZE = [[0, either('작게', 'Small')], [4, '보통'], [8, either('크게', 'Large')]];
const SHADOWS = [[0, '없음'], [1, '왼쪽 위'], [2, '오른쪽 위'], [3, '왼쪽 아래'], [4, '오른쪽 아래']];
const EFFECTS = [['RealPic', '원래 그림에서'], ['GrayScale', '회색조로'], ['BlackWhite', '흑백으로']];
// 도형의 색은 파랑·초록·빨강 차례의 수로 온다
export const fromBgr = (v) => `#${[v & 255, (v >> 8) & 255, (v >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
export const toBgr = (h) => parseInt(h.slice(5, 7) + h.slice(3, 5) + h.slice(1, 3), 16);

/** kind: image | rect | ellipse | line | group … */
export async function objectPropsDialog(dialog, O, tab, kind = '', { registerImage = null, notify = () => {} } = {}) {
  let picture = null; // 새로 고른 채우기 그림
  const drawn = O.lineType !== undefined && kind !== 'group' && kind !== 'image', filled = drawn && kind !== 'line', open = kind === 'line' || kind === 'arc' || kind === 'curve';
  const turn = O.rotationAngle !== undefined && kind !== 'group' && !(kind === 'line');
  const skews = turn && drawn && SKEWS.has(kind);
  const alpha = (v) => Math.round(((v || 0) / 255) * 100), grad = O.fillType === 'gradient', pic = O.fillType === 'image';
  const DIR = [['none', ...CAPTION[0].slice(1)], ['Left', ...CAPTION[1].slice(1)], ['Right', ...CAPTION[2].slice(1)], ['Top', ...CAPTION[3].slice(1)], ['Bottom', ...CAPTION[4].slice(1)]];
  const out = ['Left', 'Right', 'Top', 'Bottom'].map((k) => O[`outerMargin${k}`] || 0);
  const fd = await dialog('개체 속성', [
    { id: 'base', label: '기본', html: `
      ${group('크기', `<div class="hd-grid">${mm('width', '너비', O.width, { min: 1 })}${mm('height', '높이', O.height, { min: 1 })}</div>${check('keep', '너비와 높이의 비율 지키기', true)}`)}
      ${turn ? group('회전/대칭', `<div class="hd-line">${num('rotationAngle', '회전각', ((O.rotationAngle % 360) + 360) % 360, { min: 0, max: 359, unit: '°' })}${check('horzFlip', '좌우 대칭', O.horzFlip)}${check('vertFlip', '상하 대칭', O.vertFlip)}</div>${skews ? `<div class="hd-line">${num('skewX', '가로 기울이기', O.skewX || 0, { min: -60, max: 60, unit: '°' })}${num('skewY', '세로 기울이기', O.skewY || 0, { min: -60, max: 60, unit: '°' })}</div><p class="hint">돌리거나 뒤집은 도형은 기울일 수 없습니다.</p>` : ''}`) : ''}
      ${group('위치', `${check('treatAsChar', '글자처럼 취급', O.treatAsChar)}
        <div data-pos>${picks('textWrap', '본문과의 배치', WRAP, O.textWrap)}
        <div class="hd-line">${select('horzRelTo', '가로', HREL, O.horzRelTo)}<span>의</span>${select('horzAlign', '', HPOS, O.horzAlign)}<span>기준</span>${mm('horzOffset', '', O.horzOffset, { min: -2000 })}</div>
        <div class="hd-line">${select('vertRelTo', '세로', VREL, O.vertRelTo)}<span>의</span>${select('vertAlign', '', VPOS, O.vertAlign)}<span>기준</span>${mm('vertOffset', '', O.vertOffset, { min: -2000 })}</div>
        <div class="hd-col">${check('restrictInPage', '쪽 영역 안으로 제한', O.restrictInPage)}${check('allowOverlap', '서로 겹침 허용', O.allowOverlap)}</div></div>`)}` },
    { id: 'margin', label: '여백/캡션', html: `${group('바깥 여백', four('outerMargin', out))}
      ${group('캡션', picks('caption', '위치', DIR, O.hasCaption ? O.captionDirection : 'none'))}` },
    ...(drawn ? [{ id: 'line', label: '선', html: `${group('선', `<div class="hd-grid">${lineType('lineType', '종류', PLAIN_LINES, O.lineType)}${mm('borderWidth', '굵기', O.borderWidth, { max: 20 })}${color('borderColor', '색', fromBgr(O.borderColor))}${num('lineAlpha', '투명도', alpha(O.lineAlpha), { max: 100, unit: '%' })}${select('lineEndShape', '끝 모양', [[1, '평평하게'], [0, '둥글게']], O.lineEndShape)}</div>`)}
      ${open ? group('화살표', `<div class="hd-grid">${select('arrowStart', '시작 모양', ARROWS, O.arrowStart)}${select('arrowStartSize', '시작 크기', ARROW_SIZE, O.arrowStartSize)}${select('arrowEnd', '끝 모양', ARROWS, O.arrowEnd)}${select('arrowEndSize', '끝 크기', ARROW_SIZE, O.arrowEndSize)}</div>`) : ''}
      ${O.arcType !== undefined ? group('호 테두리', select('arcType', '모양', [[0, '호'], [1, '부채꼴'], [2, '활꼴']], O.arcType)) : ''}${O.roundRate !== undefined ? group('모서리', num('roundRate', '둥글기', O.roundRate || 0, { max: 50, unit: '%' })) : ''}` }] : []),
    ...(filled ? [{ id: 'fill', label: '채우기', html: `${group('채우기', `${radio('fillType', 'none', '색 채우기 없음', O.fillType === 'none')}${radio('fillType', 'solid', '색', O.fillType === 'solid')}
        <div class="hd-grid in" data-for="solid">${color('fillBgColor', '면 색', fromBgr(O.fillBgColor ?? 0xffffff))}${select('fillPatType', '무늬', PATTERN, O.fillPatType ?? -1)}${color('fillPatColor', '무늬 색', fromBgr(O.fillPatColor || 0))}</div>
        ${radio('fillType', 'gradient', '그러데이션', grad)}
        <div class="hd-grid in" data-for="gradient">${gradFields({ ...O, gradientColor1: O.gradientColor1 != null && fromBgr(O.gradientColor1), gradientColor2: O.gradientColor2 != null && fromBgr(O.gradientColor2) })}</div>
        ${radio('fillType', 'image', '그림', pic)}
        <div class="hd-grid in" data-for="image">${fileField(pic)}${select('imageFillMode', '채우기 유형', IMG_MODE, O.imageFillMode || 'fitToSize')}</div>`)}
      <div class="hd-two">${group('미리 보기', '<div class="hd-fillbox" role="img" aria-label="채우기 미리 보기"></div>')}${group('투명도', num('fillAlpha', '', alpha(O.fillAlpha), { max: 100, unit: '%' }))}</div>` }] : []),
    ...(O.tbMarginLeft !== undefined ? [{ id: 'text', label: '글상자', html: `${group('글상자 여백', four('tbMargin', ['Left', 'Right', 'Top', 'Bottom'].map((k) => O[`tbMargin${k}`] || 0)))}
      ${group('글', select('tbVerticalAlign', '세로 자리', [['Top', '위'], ['Center', '가운데'], ['Bottom', '아래']], O.tbVerticalAlign) + select('tbTextDirection', '글 방향', [[0, '가로'], [1, '세로(영문 눕힘)'], [2, '세로(영문 세움)']], O.tbTextDirection || 0))}` }] : []),
    ...(drawn ? [{ id: 'shadow', label: '그림자', html: group('그림자', `<div class="hd-grid">${select('shadowType', '방향', O.shadowType > 4 ? [...SHADOWS, [O.shadowType, '지금 모양 그대로']] : SHADOWS, O.shadowType)}${color('shadowColor', '색', fromBgr(O.shadowType ? O.shadowColor : 0xb2b2b2))}${mm('shadowOffsetX', '가로 거리', Math.abs(O.shadowOffsetX) || 283, { min: 0, max: 50 })}${mm('shadowOffsetY', '세로 거리', Math.abs(O.shadowOffsetY) || 283, { min: 0, max: 50 })}${num('shadowAlpha', '투명도', alpha(O.shadowAlpha), { max: 100, unit: '%' })}</div>`) }] : []),
    ...(kind === 'image' ? [{ id: 'image', label: '그림', html: `${group('그림 효과', `<div class="hd-grid">${select('effect', '색', EFFECTS, O.effect)}${num('brightness', '밝기', O.brightness || 0, { min: -100, max: 100, unit: '%' })}${num('contrast', '대비', O.contrast || 0, { min: -100, max: 100, unit: '%' })}${num('transparency', '투명도', O.transparency || 0, { max: 100, unit: '%' })}</div>`)}
      ${group('자르기', four('crop', ['Left', 'Right', 'Top', 'Bottom'].map((k) => O[`crop${k}`] || 0)) + '')}
      ${group('그림 여백', four('padding', ['Left', 'Right', 'Top', 'Bottom'].map((k) => O[`padding${k}`] || 0)))}` }] : []),
  ], { tab, width: 580, keep: 'object', onOpen: (form) => {
    const fills = [...form.querySelectorAll('[name=fillType]')];
    for (const el of form.querySelectorAll('[data-for]')) for (const ev of ['input', 'change']) el.addEventListener(ev, () => { fills.find((x) => x.value === el.dataset.for).checked = true; });
    const see = () => fillPreview(form, form.elements.fillType.value, picture, ['fillBgColor', 'fillPatType', 'fillPatColor']);
    if (fills.length) {
      pickFile(form, (f) => { picture = f; fills.find((x) => x.value === 'image').checked = true; see(); });
      form.addEventListener('change', see); form.addEventListener('input', see); see();
    }
    for (const k of ['borderColor', 'borderWidth']) (form.querySelector(`[data-color=${k}]`) || form.elements[k])?.addEventListener('change', () => { if (form.elements.lineType.value === '0') form.elements.lineType.value = '1'; });
    for (const [n, l] of [['horzAlign', '가로 기준 자리'], ['vertAlign', '세로 기준 자리'], ['horzOffset', '가로 거리'], ['vertOffset', '세로 거리']]) form[n].setAttribute('aria-label', l);
    const show = () => enable(form.querySelector('[data-pos]'), !form.treatAsChar.checked);
    form.addEventListener('change', show); show();
    const ratio = O.height / Math.max(1, O.width);
    form.width.addEventListener('input', () => { if (form.keep.checked) form.height.value = (parseFloat(form.width.value || 0) * ratio).toFixed(2); });
    form.height.addEventListener('input', () => { if (form.keep.checked) form.width.value = (parseFloat(form.height.value || 0) / ratio).toFixed(2); });
  } });
  if (!fd) return null;
  const v = {};
  for (const k of ['width', 'height', 'horzOffset', 'vertOffset', 'outerMarginLeft', 'outerMarginRight', 'outerMarginTop', 'outerMarginBottom']) if (fd.changed(k)) v[k] = fromMm(fd.get(k));
  for (const k of ['textWrap', 'horzRelTo', 'horzAlign', 'vertRelTo', 'vertAlign']) if (fd.changed(k)) v[k] = fd.get(k);
  for (const [k, was] of [['treatAsChar', O.treatAsChar], ['restrictInPage', O.restrictInPage], ['allowOverlap', O.allowOverlap]]) if ((k === 'treatAsChar' || !fd.has('treatAsChar')) && fd.has(k) !== !!was) v[k] = fd.has(k);
  if (fd.changed('caption')) { v.hasCaption = fd.get('caption') !== 'none'; if (v.hasCaption) v.captionDirection = fd.get('caption'); }
  for (const k of ['lineType', 'lineEndShape', 'arrowStart', 'arrowStartSize', 'arrowEnd', 'arrowEndSize', 'roundRate', 'arcType', 'rotationAngle', 'brightness', 'contrast', 'transparency', 'skewX', 'skewY', 'tbTextDirection']) if (fd.changed(k)) v[k] = Math.round(Number(fd.get(k)) || 0);
  for (const k of ['lineAlpha', 'fillAlpha', 'shadowAlpha']) if (fd.changed(k)) v[k] = Math.round((Math.max(0, Math.min(100, Number(fd.get(k)) || 0)) / 100) * 255);
  for (const k of ['borderColor', 'shadowColor']) if (fd.changed(k)) v[k] = toBgr(fd.get(k));
  for (const k of ['borderWidth', 'tbMarginLeft', 'tbMarginRight', 'tbMarginTop', 'tbMarginBottom', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom']) if (fd.changed(k)) v[k] = fromMm(fd.get(k));
  for (const k of ['tbVerticalAlign', 'effect']) if (fd.changed(k)) v[k] = fd.get(k);
  for (const k of ['horzFlip', 'vertFlip']) if (turn && fd.has(k) !== !!O[k]) v[k] = fd.has(k);
  if (['Left', 'Right', 'Top', 'Bottom'].some((k) => fd.changed(`crop${k}`))) {
    const c = Object.fromEntries(['Left', 'Right', 'Top', 'Bottom'].map((k) => [k, Math.max(0, fd.changed(`crop${k}`) ? fromMm(fd.get(`crop${k}`)) : O[`crop${k}`] || 0)]));
    if (c.Left + c.Right > O.originalWidth * 0.98 || c.Top + c.Bottom > O.originalHeight * 0.98) notify('그림보다 많이 자를 수 없습니다.');
    else {
      const k = O.width / Math.max(1, O.originalWidth - (O.cropLeft || 0) - (O.cropRight || 0)), m = O.height / Math.max(1, O.originalHeight - (O.cropTop || 0) - (O.cropBottom || 0));
      Object.assign(v, { cropLeft: c.Left, cropRight: c.Right, cropTop: c.Top, cropBottom: c.Bottom });
      v.width ??= Math.round((O.originalWidth - c.Left - c.Right) * k); v.height ??= Math.round((O.originalHeight - c.Top - c.Bottom) * m);
    }
  }
  if (filled && (fd.changed('fillType') || (fd.get('fillType') === 'solid' && ['fillBgColor', 'fillPatType', 'fillPatColor'].some((k) => fd.changed(k))))) {
    v.fillType = fd.get('fillType');
    if (v.fillType === 'solid') Object.assign(v, { fillBgColor: toBgr(fd.get('fillBgColor')), fillPatType: Number(fd.get('fillPatType')), fillPatColor: toBgr(fd.get('fillPatColor')) });
  }
  if (filled && fd.get('fillType') === 'gradient') {
    const keys = GRAD_KEYS.filter((k) => !grad || fd.changed(k)); // 그대로 둔 값은 보내지 않는다(세 가지 색이 넘는 그러데이션을 지킨다)
    if (keys.length) v.fillType = 'gradient';
    for (const k of keys) v[k] = /Color/.test(k) ? toBgr(fd.get(k)) : Number(fd.get(k)) || 0;
  }
  if (filled && fd.get('fillType') === 'image') {
    if (picture) v.imageBinDataId = await registerImage(picture);
    if (picture || pic) { if (picture || fd.changed('imageFillMode')) Object.assign(v, { fillType: 'image', imageFillMode: fd.get('imageFillMode') }); } else { delete v.fillType; notify('채울 그림 파일을 고르십시오.'); }
  }
  if (drawn && ['shadowType', 'shadowOffsetX', 'shadowOffsetY', 'shadowColor'].some((k) => fd.changed(k))) {
    const t = Number(fd.get('shadowType'));
    v.shadowType = t;
    if (t >= 1 && t <= 4) Object.assign(v, { shadowColor: toBgr(fd.get('shadowColor')), shadowOffsetX: fromMm(fd.get('shadowOffsetX')) * (t % 2 ? -1 : 1), shadowOffsetY: fromMm(fd.get('shadowOffsetY')) * (t < 3 ? -1 : 1) });
  }
  if (!(v.width === undefined || v.width >= 100)) delete v.width;
  if (!(v.height === undefined || v.height >= 100)) delete v.height;
  return Object.keys(v).length ? v : null;
}

/** T: 표 속성, C: 첫 칸 속성(칸을 고르지 않았어도 커서 칸), tab: 처음 열 탭 */
export async function tablePropsDialog(dialog, T, C, tab) {
  const body = [
    { id: 'base', label: '기본', html: `
      ${group('크기', `<div class="hd-grid">${mm('tableWidth', '너비', T.tableWidth, { min: 1 })}${mm('tableHeight', '높이', T.tableHeight, { min: 1 })}</div>`)}
      ${group('위치', `${check('treatAsChar', '글자처럼 취급', T.treatAsChar)}
        <div data-pos>${picks('textWrap', '본문과의 배치', WRAP, T.textWrap)}
        <div class="hd-line">${select('horzRelTo', '가로', HREL, T.horzRelTo)}<span>의</span>${select('horzAlign', '', HPOS, T.horzAlign)}<span>기준</span>${mm('horzOffset', '', T.horzOffset, { min: -2000 })}</div>
        <div class="hd-line">${select('vertRelTo', '세로', VREL, T.vertRelTo)}<span>의</span>${select('vertAlign', '', VPOS, T.vertAlign)}<span>기준</span>${mm('vertOffset', '', T.vertOffset, { min: -2000 })}</div>
        <div class="hd-col">${check('restrictInPage', '쪽 영역 안으로 제한', T.restrictInPage)}${check('allowOverlap', '서로 겹침 허용', T.allowOverlap)}${check('keepWithAnchor', '표와 조판 부호를 항상 같은 쪽에 놓기', T.keepWithAnchor)}</div></div>`)}` },
    { id: 'margin', label: '여백/캡션', html: `
      ${group('바깥 여백', four('outer', [T.outerLeft, T.outerRight, T.outerTop, T.outerBottom]))}
      ${group('캡션', `${picks('caption', '위치', CAPTION, T.hasCaption ? T.captionDirection : 'none')}
        <div class="hd-grid" data-cap>${mm('captionWidth', '크기', T.captionWidth ?? 8504)}${mm('captionSpacing', '표와의 간격', T.captionSpacing ?? 850)}</div>`)}` },
    { id: 'table', label: '표', html: `
      ${group('여러 쪽 지원', `<div class="hd-line">${select('pageBreak', '쪽 경계에서', [[2, '나눔'], [1, '셀 단위로 나눔'], [0, '나누지 않음']], T.pageBreak)}</div>${check('repeatHeader', '제목 줄 자동 반복', T.repeatHeader)}`)}
      ${group('모든 셀의 안 여백', four('padding', [T.paddingLeft, T.paddingRight, T.paddingTop, T.paddingBottom]))}
      ${group('셀 간격', `<div class="hd-grid">${mm('cellSpacing', '셀과 셀 사이', T.cellSpacing)}</div>`)}` },
    { id: 'cell', label: '셀', html: `
      ${group('크기', `${check('cellSize', '셀 크기 적용')}<div class="hd-grid" data-size>${mm('cellWidth', '너비', C.width, { min: 1 })}${mm('cellHeight', '높이', C.height, { min: 1 })}</div>`)}
      ${group('안 여백', `${check('applyInnerMargin', '안 여백 지정', C.applyInnerMargin)}<div data-inner>${four('cellPadding', [C.paddingLeft, C.paddingRight, C.paddingTop, C.paddingBottom])}</div>`)}
      ${group('속성', `${picks('verticalAlign', '세로 정렬', VALIGN, C.verticalAlign)}
        <div class="hd-cols"><div class="hd-col">${check('oneLine', '한 줄로 입력', C.lineWrap === 1)}${check('vertical', '세로쓰기', C.textDirection === 1)}</div><div class="hd-col">${check('isHeader', '제목 셀', C.isHeader)}${check('cellProtect', '셀 보호', C.cellProtect)}</div></div>`)}
      ${group('필드', `<label class="hd-f"><span>필드 이름</span><input type="text" name="fieldName" /></label>${check('editableInForm', '양식 모드에서 편집 가능', C.editableInForm)}`)}` },
  ];
  const fd = await dialog('표/셀 속성', body, { tab, width: 600, keep: 'table', onOpen: (form) => {
    form.fieldName.value = C.fieldName || '';
    const q = (s) => form.querySelector(s);
    for (const [n, l] of [['horzAlign', '가로 기준 자리'], ['vertAlign', '세로 기준 자리'], ['horzOffset', '가로 거리'], ['vertOffset', '세로 거리']]) form[n].setAttribute('aria-label', l);
    const show = () => {
      enable(q('[data-pos]'), !form.treatAsChar.checked);
      enable(q('[data-cap]'), form.caption.value !== 'none');
      if (form.caption.value === '2' || form.caption.value === '3') form.captionWidth.disabled = true;
      enable(q('[data-size]'), form.cellSize.checked);
      enable(q('[data-inner]'), form.applyInnerMargin.checked);
    };
    form.addEventListener('change', show);
    show();
  } });
  if (!fd) return null;
  const table = {}, cell = {};
  for (const k of ['outerLeft', 'outerRight', 'outerTop', 'outerBottom', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'cellSpacing', 'horzOffset', 'vertOffset']) if (fd.changed(k)) table[k] = fromMm(fd.get(k));
  for (const k of ['textWrap', 'horzRelTo', 'horzAlign', 'vertRelTo', 'vertAlign']) if (fd.has(k) && fd.get(k) !== T[k]) table[k] = fd.get(k);
  const free = !fd.has('treatAsChar');
  for (const k of ['treatAsChar', 'repeatHeader', ...(free ? ['restrictInPage', 'allowOverlap', 'keepWithAnchor'] : [])]) if (fd.has(k) !== !!T[k]) table[k] = fd.has(k);
  if (fd.changed('pageBreak')) table.pageBreak = Number(fd.get('pageBreak'));
  const cap = fd.get('caption');
  if ((cap !== 'none') !== !!T.hasCaption) table.hasCaption = cap !== 'none';
  if (cap !== 'none') {
    if (table.hasCaption || Number(cap) !== T.captionDirection) table.captionDirection = Number(cap);
    for (const k of ['captionWidth', 'captionSpacing']) if (fd.has(k) && (table.hasCaption || fd.get(k) !== toMm(T[k]))) table[k] = fromMm(fd.get(k));
  }
  if (fd.changed('verticalAlign')) cell.verticalAlign = Number(fd.get('verticalAlign'));
  if (fd.has('oneLine') !== (C.lineWrap === 1)) cell.lineWrap = fd.has('oneLine') ? 1 : 0;
  if (fd.has('vertical') !== (C.textDirection === 1)) cell.textDirection = fd.has('vertical') ? 1 : 0;
  for (const k of ['isHeader', 'cellProtect', 'editableInForm', 'applyInnerMargin']) if (fd.has(k) !== !!C[k]) cell[k] = fd.has(k);
  if (fd.has('applyInnerMargin')) for (const s of ['Left', 'Right', 'Top', 'Bottom']) if (cell.applyInnerMargin || fd.get(`cellPadding${s}`) !== toMm(C[`padding${s}`])) cell[`padding${s}`] = fromMm(fd.get(`cellPadding${s}`));
  if (fd.changed('fieldName')) cell.fieldName = fd.get('fieldName');
  const size = (k) => (fd.changed(k) ? fromMm(fd.get(k)) : null);
  return { table, cell, tableSize: [size('tableWidth'), size('tableHeight')], cellSize: fd.has('cellSize') ? [fd.get('cellWidth') === toMm(C.width) ? null : fromMm(fd.get('cellWidth')), fd.get('cellHeight') === toMm(C.height) ? null : fromMm(fd.get('cellHeight'))] : [null, null] };
}

// ---------------- 셀 테두리/배경(L, C) ----------------
const PATTERN_PATH = { 0: 'M0 4h8', 1: 'M4 0v8', 2: 'M0 0l8 8M-2 6l4 4M6 -2l4 4', 3: 'M0 8l8 -8M-2 2l4 -4M6 10l4 -4', 4: 'M0 4h8M4 0v8', 5: 'M0 0l8 8M0 8l8 -8' };
const GRAD = [[1, '선형'], [2, '원형'], [3, '원뿔형'], [4, '사각형']];
export const IMG_MODE = [['fitToSize', '크기에 맞추어'], ['tileAll', '바둑판식으로 모두'], ['tileHorzTop', '바둑판식으로 가로 위'], ['tileHorzBottom', '바둑판식으로 가로 아래'], ['tileVertLeft', '바둑판식으로 세로 왼쪽'], ['tileVertRight', '바둑판식으로 세로 오른쪽'], ['center', '가운데로'], ['centerTop', '가운데 위로'], ['centerBottom', '가운데 아래로'], ['leftCenter', '왼쪽 가운데로'], ['leftTop', '왼쪽 위로'], ['leftBottom', '왼쪽 아래로'], ['rightCenter', '오른쪽 가운데로'], ['rightTop', '오른쪽 위로'], ['rightBottom', '오른쪽 아래로'], ['zoom', '비율을 지켜 맞추기']];
const DIAG = (k) => `<rect x="4" y="5" width="16" height="14"/>${{ none: '', back: '<path d="M4 5l16 14"/>', slash: '<path d="M4 19L20 5"/>', x: '<path d="M4 5l16 14M4 19L20 5"/>', h: '<path d="M4 12h16"/>', v: '<path d="M12 5v14"/>', plus: '<path d="M4 12h16M12 5v14"/>' }[k]}`;
const DIAGS = [['none', '없음'], ['back', '왼쪽 위에서 오른쪽 아래로'], ['slash', '왼쪽 아래에서 오른쪽 위로'], ['x', '두 방향 모두']].map(([v, n]) => [v, n, DIAG(v)]);
const CENTERS = [['none', '없음'], ['h', '가로'], ['v', '세로'], ['plus', '십자']].map(([v, n]) => [v, n, DIAG(v)]);

/** 표마당. looks·dress는 table-looks.js → { id, parts: { head, side, total, band }, text } */
export async function looksDialog(dialog, { looks, dress, id, parts, text, asks = {} }) {
  const W = 88, H = 60, R = 5, C = 4;
  const see = (look, on) => {
    let back = '', words = '', edge = '';
    for (let row = 0; row < R; row++) for (let col = 0; col < C; col++) {
      const d = dress(look, on, { row, col, rowSpan: 1, colSpan: 1 }, R, C), x = (col * W) / C + 1, y = (row * H) / R + 1, w = W / C, h = H / R;
      back += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${d.fill || '#ffffff'}"/>`;
      words += `<path d="M${x + 5} ${y + h / 2}h${w - 10}" stroke="${d.color}" stroke-width="${d.bold ? 2.4 : 1.2}" opacity="${d.bold ? 1 : 0.55}"/>`;
      for (const [k, p] of [['top', `M${x} ${y}h${w}`], ['bottom', `M${x} ${y + h}h${w}`], ['left', `M${x} ${y}v${h}`], ['right', `M${x + w} ${y}v${h}`]]) if (d[k].type) edge += `<path d="${p}" stroke="${d[k].color}" stroke-width="${d[k].width > 1 ? 1.8 : 0.8}"/>`;
    }
    return `<svg viewBox="0 0 ${W + 2} ${H + 2}" aria-hidden="true">${back}${words}${edge}</svg>`;
  };
  const NAMES = { head: '제목 줄', side: '제목 칸(첫 칸)', total: '합계 줄(마지막 줄)', band: '줄무늬' };
  const fd = await dialog('표마당', `
    <div class="hd-cards looks" role="radiogroup" aria-label="표 모양"></div>
    ${group('꾸밀 곳', `<div class="hd-line">${Object.entries(NAMES).map(([k, n]) => check(k, n, parts[k])).join('')}</div>`)}
    ${check('text', '글자 색과 굵기도 바꾸기', text)}`, { okLabel: '입히기', width: 560, side: '<button type="button" data-do="add">모양 담기…</button><button type="button" data-do="del">지우기</button>', onOpen: (form) => {
    const cards = form.querySelector('.looks'), drop = form.querySelector('[data-do=del]');
    const list = (on) => { cards.innerHTML = looks.map((l) => `<label><input type="radio" name="id" value="${l.id}" ${l.id === on ? 'checked' : ''}/><span><b data-look="${l.id}"></b><i>${esc(l.name)}</i></span></label>`).join(''); };
    const see1 = () => { drop.disabled = !looks.find((l) => l.id === form.elements.id.value)?.mine; };
    form.addEventListener('click', async (e) => {
      const what = e.target.closest('[data-do]')?.dataset.do;
      if (!what) return;
      const r = what === 'add' ? await asks.add?.() : asks.del?.(form.elements.id.value);
      if (!r) return;
      looks = r.looks; list(r.id);
      if (r.parts) for (const k of Object.keys(NAMES)) form.elements[k].checked = r.parts[k];
      draw(); form.focus({ preventScroll: true }); cards.querySelector(':checked')?.closest('label').scrollIntoView({ block: 'nearest' });
    });
    list(looks.some((l) => l.id === id) ? id : looks[0].id);
    const draw = () => { see1(); const on = Object.fromEntries(Object.keys(NAMES).map((k) => [k, form.elements[k].checked])); for (const l of looks) form.querySelector(`[data-look="${l.id}"]`).innerHTML = see(l, on); };
    form.addEventListener('change', draw); draw();
    form.addEventListener('dblclick', (e) => { if (e.target.closest('.looks label')) form.requestSubmit(); });
  } });
  return fd && { id: fd.get('id'), parts: Object.fromEntries(Object.keys(NAMES).map((k) => [k, fd.has(k)])), text: fd.has('text') };
}

/** 이름 하나 묻기 → 글 | null */
export async function askName(dialog, title, now = '') {
  const fd = await dialog(title, `<label class="hd-stack">이름<input name="name" value="${esc(now)}" maxlength="40" required autofocus/></label>`, { okLabel: '담기', width: 320, onOpen: (form) => form.elements.name.select() });
  return fd ? fd.get('name').trim() || null : null;
}
/** 자동 채우기에 쓸 내 목록 → 목록들 | null */
export async function fillListsDialog(dialog, lists) {
  const fd = await dialog('자동 채우기 목록', `<label class="hd-stack">목록 (한 줄에 하나)<textarea name="lists" rows="8" spellcheck="false" placeholder="국어, 수학, 사회, 과학">${esc(lists.map((l) => l.join(', ')).join('\n'))}</textarea></label>`, { okLabel: '저장', width: 440 });
  return fd && fd.get('lists').split('\n').map((l) => l.split(',').map((s) => s.trim()).filter(Boolean)).filter((l) => l.length > 1);
}

/**
 * C: 첫 칸 속성, g: 고른 네모, line: 마지막에 쓴 선, tab: 'border' | 'fill' | 'diag', image(파일) → 그림 번호
 * plain: 워드 문서(면 색만, 대각선·적용 범위 없음. 선은 워드 엔진이 제 모양으로 그리는 것만)
 * apply({ all, border: { sides, line }[], fill, diagonal }) 를 [적용]·[설정] 때 부른다
 */
export async function borderFillDialog(dialog, { C, g, line, tab, registerImage, apply, notify, plain = false }) {
  const many = { innerH: g.cells.some((c) => c.row > g.r0), innerV: g.cells.some((c) => c.col > g.c0) };
  const box = borderBox({ line, many, now: edgesOf(C), types: plain ? LINE_TYPES.filter(([v]) => v < 6 || v === 8) : LINE_TYPES }), { marks } = box; // 바꾸기로 한 자리 → 선
  let picture = null; // 새로 고른 그림 파일
  const grad = C.fillType === 'gradient', img = C.fillType === 'image';
  const centerNow = { VERTICAL: 'h', HORIZONTAL: 'v', CROSS: 'plus' }[C.centerLine] || 'none';
  const diagNow = C.diagonalBackSlash && C.diagonalSlash ? 'x' : C.diagonalBackSlash ? 'back' : C.diagonalSlash ? 'slash' : 'none';
  const scope = (n) => (plain ? '' : group('적용 범위', `<div class="hd-line">${radio(`scope${n}`, 'sel', '선택된 셀', true)}${radio(`scope${n}`, 'all', '모든 셀')}</div>`));
  const body = [
    { id: 'border', label: '테두리', html: `${box.html}
      ${scope(1)}` },
    { id: 'fill', label: '배경', html: `
      ${group('채우기', `${radio('fill', 'none', '색 채우기 없음', C.fillType === 'none')}
        ${radio('fill', 'solid', '색', C.fillType === 'solid')}
        <div class="hd-grid in" data-for="solid">${color('fillColor', '면 색', C.fillType === 'solid' ? C.fillColor : '#ffffff')}${plain ? '' : `${color('patternColor', '무늬 색', C.patternColor)}${select('patternType', '무늬 모양', PATTERN, C.fillType === 'solid' ? C.patternType : -1)}`}</div>
        ${plain ? '' : `${radio('fill', 'gradient', '그러데이션', grad)}
        <div class="hd-grid in" data-for="gradient">${gradFields(C)}</div>
        ${radio('fill', 'image', '그림', img)}
        <div class="hd-grid in" data-for="image">${fileField(img)}${select('imageFillMode', '채우기 유형', IMG_MODE, C.imageFillMode || 'fitToSize')}${select('imageEffect', '그림 효과', [[0, '효과 없음'], [1, '회색조'], [2, '흑백']], C.imageEffect || 0)}${num('imageBrightness', '밝기', C.imageBrightness || 0, { min: -100, unit: '%' })}${num('imageContrast', '대비', C.imageContrast || 0, { min: -100, unit: '%' })}</div>`}`)}
      <div class="hd-two">${group('미리 보기', '<div class="hd-fillbox" role="img" aria-label="배경 미리 보기"></div>')}${scope(2)}</div>` },
    ...(plain ? [] : [{ id: 'diag', label: '대각선', html: `<div class="hd-two"><div>
        ${group('선 모양', `${lineType('dType', '종류', LINE_TYPES.filter(([v]) => v), C.diagonalLine || 1)}${lineWidth('dWidth', '굵기', C.diagonalWidth)}${color('dColor', '색', C.diagonalColor)}`)}
        ${group('대각선', picks('diag', '모양', DIAGS, centerNow === 'none' ? diagNow : 'none'))}
        ${group('중심선', picks('center', '모양', CENTERS, centerNow))}</div>
      ${group('미리 보기', '<svg class="hd-diag" viewBox="0 0 220 140" role="img" aria-label="대각선 미리 보기"><rect x="30" y="20" width="160" height="100" fill="#fff" stroke="#b8c2cc"/><g></g></svg>')}</div>
      ${scope(3)}` }]),
  ];
  const send = async (fd) => {
    const out = [];
    if (marks.size) {
      const by = new Map();
      for (const [k, v] of marks) { const id = JSON.stringify(v); by.set(id, { ...by.get(id), [k]: true }); }
      out.push({ all: fd.get('scope1') === 'all', borders: [...by].map(([v, sides]) => ({ sides, line: JSON.parse(v) })) });
    }
    const kind = fd.get('fill');
    const keys = { none: [], solid: plain ? ['fillColor'] : ['fillColor', 'patternColor', 'patternType'], gradient: GRAD_KEYS, image: ['imageFillMode', 'imageEffect', 'imageBrightness', 'imageContrast'] }[kind] || [];
    if (kind && (fd.changed('fill') || keys.some((k) => fd.changed(k)) || picture || (!plain && fd.changed('scope2')))) {
      const fill = { fillType: kind };
      for (const k of keys) fill[k] = /Color/.test(k) || k === 'imageFillMode' ? fd.get(k) : Number(fd.get(k)) || 0;
      if (kind === 'image') fill.imageBinDataId = picture ? await registerImage(picture) : C.imageBinDataId;
      if (kind !== 'image' || fill.imageBinDataId) out.push({ all: fd.get('scope2') === 'all', fill });
      else notify('배경에 넣을 그림 파일을 고르십시오.');
      picture = null;
    }
    if (!plain && ['dType', 'dWidth', 'dColor', 'diag', 'center', 'scope3'].some((k) => fd.changed(k))) {
      const d = fd.get('diag'), c = fd.get('center');
      out.push({ all: fd.get('scope3') === 'all', fill: {
        diagonalLine: Number(fd.get('dType')), diagonalWidth: Number(fd.get('dWidth')), diagonalColor: fd.get('dColor'),
        diagonalSlash: d === 'slash' || d === 'x' ? 2 : 0, diagonalBackSlash: d === 'back' || d === 'x' ? 2 : 0,
        centerLine: { none: 'NONE', h: 'VERTICAL', v: 'HORIZONTAL', plus: 'CROSS' }[c],
      } });
    }
    if (out.length) apply(out, JSON.parse(JSON.stringify(marks.size ? [...marks.values()].pop() : line)));
    box.settle();
  };
  const fd = await dialog('셀 테두리/배경', body, { tab, width: 640, keep: 'cellborder', onApply: send, onOpen: (form) => {
    const q = (s) => form.querySelector(s);
    const draw = () => {
      const kind = form.fill.value;
      for (const d of form.querySelectorAll('[data-for]')) enable(d, d.dataset.for === kind);
      const f = form;
      fillPreview(f, kind, picture, ['fillColor', 'patternType', 'patternColor']);
      if (plain) return;
      const v = { type: Number(f.dType.value), w: Math.max(1, LINE_WIDTHS[f.dWidth.value] * 3.8), c: f.dColor.value };
      const D = { back: [[30, 20, 190, 120]], slash: [[30, 120, 190, 20]], h: [[30, 70, 190, 70]], v: [[110, 20, 110, 120]], none: [] };
      D.x = [...D.back, ...D.slash]; D.plus = [...D.h, ...D.v];
      q('.hd-diag g').innerHTML = D[f.center.value !== 'none' ? f.center.value : f.diag.value].map((d) => lineArt(v.type, v.w, d, v.c)).join('');
    };
    box.bind(form);
    pickFile(form, (f) => { picture = f; draw(); });
    form.addEventListener('change', (e) => {
      if (e.target.name === 'diag' && e.target.value !== 'none') form.querySelector('[name=center][value=none]').checked = true;
      if (e.target.name === 'center' && e.target.value !== 'none') form.querySelector('[name=diag][value=none]').checked = true;
      draw();
    });
    form.addEventListener('input', draw);
    draw();
  } });
  if (fd) await send(fd);
}
// 표의 셀과 도형이 함께 쓰는 채우기 칸
export const GRAD_KEYS = ['gradientColor1', 'gradientColor2', 'gradientType', 'gradientAngle', 'gradientCenterX', 'gradientCenterY', 'gradientBlur', 'gradientStepCenter'];
export const gradFields = (C) => `${color('gradientColor1', '시작 색', C.gradientColor1 || '#ffffff')}${color('gradientColor2', '끝 색', C.gradientColor2 || '#6182d6')}${select('gradientType', '유형', GRAD, C.gradientType || 1)}${num('gradientAngle', '기울임', C.gradientAngle ?? 0, { max: 360, unit: '도' })}${num('gradientCenterX', '가로 중심', C.gradientCenterX ?? 0, { unit: '%' })}${num('gradientCenterY', '세로 중심', C.gradientCenterY ?? 0, { unit: '%' })}${num('gradientBlur', '번짐 정도', C.gradientBlur ?? 100, { max: 255 })}${num('gradientStepCenter', '번짐 중심', C.gradientStepCenter ?? 50, { unit: '%' })}`;
export const fileField = (has) => `<div class="hd-f wide"><span>그림 파일</span><span class="hd-file"><output>${has ? '문서에 든 그림' : '고른 그림 없음'}</output><button type="button" data-file>찾기…</button></span></div>`;
export function pickFile(form, got) {
  form.addEventListener('click', (e) => {
    if (!e.target.closest('[data-file]')) return;
    const i = document.createElement('input');
    i.type = 'file'; i.accept = '.png,.jpg,.jpeg,.gif,.bmp';
    i.onchange = () => { if (!i.files?.[0]) return; form.querySelector('.hd-file output').textContent = i.files[0].name; got(i.files[0]); };
    i.click();
  });
}
/** names: 면 색·무늬·무늬 색 칸의 이름 */
function fillPreview(f, kind, picture, [face, type, ink]) {
  const pat = PATTERN_PATH[f[type]?.value];
  f.querySelector('.hd-fillbox').style.background = kind === 'solid' ? `${pat ? `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8'><path d='${pat}' stroke='${f[ink].value}' fill='none'/></svg>`)}"), ` : ''}${f[face].value}`
    : kind === 'gradient' ? gradientCss(f) : kind === 'image' && picture ? `center / ${f.imageFillMode.value === 'fitToSize' ? '100% 100%' : 'auto'} url("${URL.createObjectURL(picture)}")` : '#fff';
}
function gradientCss(f) {
  const a = f.gradientColor1.value, b = f.gradientColor2.value, x = f.gradientCenterX.value, y = f.gradientCenterY.value;
  return { 1: `linear-gradient(${180 - Number(f.gradientAngle.value)}deg, ${a}, ${b})`, 3: `conic-gradient(from ${f.gradientAngle.value}deg at ${x}% ${y}%, ${a}, ${b})` }[f.gradientType.value] || `radial-gradient(circle at ${x}% ${y}%, ${a}, ${b})`;
}

// ---------------- 작은 창 ----------------
/** → { rows, cols, equalHeight, mergeFirst } */
export async function splitCellDialog(dialog, many) {
  const row = (name, label, on, v) => `<div class="hd-line">${check(`${name}On`, label, on)}${num(name, '', v, { min: 1, max: 60 })}</div>`;
  const fd = await dialog('셀 나누기', `
    ${group('줄/칸 나누기', `${row('rows', '줄 개수', true, 2)}${row('cols', '칸 개수', false, 2)}`)}
    ${group('선택 사항', `<div class="hd-col">${check('same', '줄 높이를 같게 나누기')}${check('merge', '셀을 합친 후 나누기', false, !many)}</div>`)}`, { okLabel: '나누기', width: 370, onOpen: (form) => {
    const show = () => { for (const k of ['rows', 'cols']) form[k].disabled = !form[`${k}On`].checked; form.same.disabled = !form.rowsOn.checked; };
    form.rows.setAttribute('aria-label', '줄 개수'); form.cols.setAttribute('aria-label', '칸 개수');
    form.addEventListener('change', show);
    show(); form.rows.focus(); form.rows.select();
  } });
  if (!fd) return null;
  return { rows: fd.has('rows') ? int(fd, 'rows', 1, 60) : 1, cols: fd.has('cols') ? int(fd, 'cols', 1, 60) : 1, equalHeight: fd.has('same'), mergeFirst: fd.has('merge') };
}

/** → { rows, cols, width, height(HWPUNIT, 자동이면 null), treatAsChar } */
/** simple: 줄·칸 수만(워드 문서) */
export async function newTableDialog(dialog, last, simple = false) {
  const fd = await dialog('표 만들기', `
    ${group('줄/칸', `<div class="hd-grid">${num('rows', '줄 개수', last.rows, { min: 1, max: 200 })}${num('cols', '칸 개수', last.cols, { min: 1, max: 62 })}</div>`)}
    ${simple ? '' : group('크기 지정', `<div class="hd-line">${select('w', '너비', [['auto', '단에 맞춤'], ['mm', '임의 값']], 'auto')}${mm('width', '', 42520, { min: 1 })}</div><div class="hd-line">${select('h', '높이', [['auto', '자동'], ['mm', '임의 값']], 'auto')}${mm('height', '', 8504, { min: 1 })}</div>`)}
    ${simple ? '' : group('기타', check('treatAsChar', '글자처럼 취급', last.treatAsChar))}`, { okLabel: '만들기', width: 440, onOpen: (form) => {
    if (simple) return;
    form.width.setAttribute('aria-label', '너비'); form.height.setAttribute('aria-label', '높이');
    const show = () => { form.width.disabled = form.w.value !== 'mm'; form.height.disabled = form.h.value !== 'mm'; };
    form.addEventListener('change', show);
    show();
  } });
  if (!fd) return null;
  return { rows: int(fd, 'rows', 1, 200, 2), cols: int(fd, 'cols', 1, 62, 2), width: fd.has('width') ? fromMm(fd.get('width')) : null, height: fd.has('height') ? fromMm(fd.get('height')) : null, treatAsChar: fd.has('treatAsChar') };
}

const ARROW = (d) => `<rect x="7" y="7" width="10" height="10"/><path d="${d}"/>`;
/** → { where: 'row-above'…, n } */
export async function insertLinesDialog(dialog) {
  const fd = await dialog('줄/칸 추가하기', `
    ${group('추가할 자리', picks('where', '방향', [['row-above', '위쪽에 줄', ARROW('M7 3h10')], ['row-below', '아래쪽에 줄', ARROW('M7 21h10')], ['col-left', '왼쪽에 칸', ARROW('M3 7v10')], ['col-right', '오른쪽에 칸', ARROW('M21 7v10')]], 'row-below'))}
    ${group('개수', num('n', '줄/칸 수', 1, { min: 1, max: 63 }))}`, { okLabel: '추가', width: 370 });
  return fd && { where: fd.get('where'), n: int(fd, 'n', 1, 63) };
}
/** → 'row' | 'col' */
export async function deleteLinesDialog(dialog) {
  const fd = await dialog('줄/칸 지우기', group('지우기', `<div class="hd-line">${radio('what', 'col', either('칸', 'Column'))}${radio('what', 'row', either('줄', 'Row'), true)}</div>`), { okLabel: '지우기', width: 340 });
  return fd && fd.get('what');
}

const FUNCS = [['', '함수 고르기'], ['SUM', 'SUM 합계'], ['AVERAGE', 'AVERAGE 평균'], ['PRODUCT', 'PRODUCT 곱'], ['MIN', 'MIN 가장 작은 값'], ['MAX', 'MAX 가장 큰 값'], ['COUNT', 'COUNT 숫자 칸 수'], ['ROUND', 'ROUND 반올림'], ['ABS', 'ABS 절댓값'], ['IF', 'IF 조건'], ['INT', 'INT 정수 부분'], ['CEILING', 'CEILING 올림'], ['FLOOR', 'FLOOR 내림'], ['TRUNC', 'TRUNC 소수 버림'], ['MOD', 'MOD 나머지'], ['SIGN', 'SIGN 부호'], ['SQRT', 'SQRT 제곱근'], ['EXP', 'EXP 지수'], ['LOG', 'LOG 상용로그'], ['LN', 'LN 자연로그'], ['SIN', 'SIN 사인'], ['COS', 'COS 코사인'], ['TAN', 'TAN 탄젠트'], ['ASIN', 'ASIN 역사인'], ['ACOS', 'ACOS 역코사인'], ['ATAN', 'ATAN 역탄젠트'], ['RADIAN', 'RADIAN 도를 라디안으로']];
const RANGES = [['', '쉬운 범위'], ['LEFT', '왼쪽 칸 모두'], ['RIGHT', '오른쪽 칸 모두'], ['ABOVE', '위쪽 칸 모두'], ['BELOW', '아래쪽 칸 모두']];
/** name: 커서 칸 이름(B3) → { text, digits, comma } */
export async function formulaDialog(dialog, name, text) {
  const fd = await dialog('계산식', `
    ${group('계산식', `<label class="hd-f wide"><span>계산식</span><input type="text" name="text" autocomplete="off" spellcheck="false" /></label>
      <div class="hd-line">${select('fn', '함수', FUNCS, '')}${select('range', '범위', RANGES, '')}</div>
      <p class="hint">칸 ${name} (예: =SUM(A1:A5))</p>`)}
    ${group('결과 모양', `<div class="hd-line">${select('digits', '형식', [[-1, '기본 형식'], [0, '정수로'], [1, '소수 한 자리'], [2, '소수 두 자리'], [3, '소수 세 자리']], -1)}${check('comma', '세 자리마다 쉼표', true)}</div>`)}`, { width: 480, onOpen: (form) => {
    form.text.value = text;
    const put = (s, back = 0) => { const i = form.text, a = i.selectionStart, b = i.selectionEnd; i.value = i.value.slice(0, a) + s + i.value.slice(b); i.focus(); i.setSelectionRange(a + s.length - back, a + s.length - back); };
    form.fn.addEventListener('change', () => { if (form.fn.value) put(`${form.fn.value}()`, 1); form.fn.value = ''; });
    form.range.addEventListener('change', () => { if (form.range.value) put(form.range.value); form.range.value = ''; });
    form.text.focus(); form.text.setSelectionRange(text.length, text.length);
  } });
  return fd && { text: fd.get('text'), digits: Number(fd.get('digits')), comma: fd.has('comma') };
}
