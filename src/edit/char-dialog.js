// 글자 모양(Alt+L) 창. 탭과 칸의 차례는 한글과 같다(기본 / 확장 / 테두리·배경).
// 글꼴·상대 크기·장평·글자 위치·자간은 언어마다 따로 정할 수 있다. 바꾼 것만 돌려준다.
import { group, num, select, check, color, colorField, toggles, SVG } from './hwp-dialog.js';
import { SIZES } from './sizes.js';
import { LINE_TYPES, PLAIN_LINES, underType } from '../ui/line-pick.js';
import { borderPane, watch, hex } from './shape-dialogs.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const OUTLINE = [[0, '없음'], [1, '실선'], [2, '점선'], [3, '굵은 실선'], [4, '파선'], [5, '일점쇄선'], [6, '이점쇄선']];
const DOTS = [[0, '없음'], [1, '위에 점 ( ˙ )'], [2, '위에 동그라미 ( ˚ )'], [3, '위에 갈매기 ( ˇ )'], [4, '위에 물결 ( ˜ )'], [5, '왼쪽에 한 점 (거성)'], [6, '왼쪽에 두 점 (상성)']];
/** 엔진과 파일이 쓰는 언어 칸의 차례. '대표'는 일곱 칸 모두 */
export const LANGS = ['한글', '영문', '한자', '일어', '외국어', '기호', '사용자'];
const SAMPLE = [['한글', 0], ['Eng123', 1], ['漢字', 2], ['あいう', 3], ['※⊙', 5]];
// 언어별 칸: 이름, 엔진 항목, 처음 값, 끝값
const PER_LANG = { relative: ['relativeSizes', 100, 10, 250], ratio: ['ratios', 100, 50, 200], offset: ['charOffsets', 0, -100, 100], spacing: ['spacings', 0, -50, 50] };
const ga = (css) => `<b style="${css}">가</b>`;
const BOX = (at) => SVG(`<path stroke-dasharray="2 2" d="M4 4h16v16H4zM12 4v16M4 12h16"/>`) + `<b class="${at}">가</b>`;
const ATTRS = [
  ['bold', '진하게', ga('font-weight:800')], ['italic', '기울임', ga('font-style:italic')], ['underline', '밑줄', ga('text-decoration:underline;text-underline-offset:3px')], ['strike', '취소선', ga('text-decoration:line-through')],
  ['outlined', '외곽선', ga('-webkit-text-stroke:.8px currentColor;-webkit-text-fill-color:transparent')], ['shadowed', '그림자', ga('text-shadow:2px 2px 1px var(--faint)')], ['emboss', '양각', ga('color:var(--muted);text-shadow:-1px -1px 0 var(--surface),1px 1px 0 var(--text)')], ['engrave', '음각', ga('color:var(--muted);text-shadow:1px 1px 0 var(--surface),-1px -1px 0 var(--text)')],
  ['sup', '위 첨자', BOX('up')], ['sub', '아래 첨자', BOX('down')],
];

/** 언어별 값 일곱 개에서 '대표'로 보일 값. 서로 다르면 빈칸 */
export const shared = (list) => (list.every((v) => v === list[0]) ? list[0] : null);

/** c: 지금 글자 모양, mixed: 고른 글에서 값이 서로 다른 항목 이름들. 바뀐 것(엔진 형식 + langs) | null */
export async function charShapeDialog(dialog, c, { title = '글자 모양', fonts = [], mixed = [], style = false, lang = -1 } = {}) {
  const n = (v, d) => (Number.isFinite(v) ? v : d), hit = new Set(), diff = new Set(mixed);
  const names = { fontSize: 'size', strikethrough: 'strike', superscript: 'sup', subscript: 'sub', underlineType: 'ulPos', underlineShape: 'ulShape', strikeShape: 'stShape', shadowType: 'shadow', shadowOffsetX: 'shX', shadowOffsetY: 'shY', outlineType: 'outline', emphasisDot: 'dot', useFontSpace: 'fontSpace' };
  const seven = (key, list, d) => (diff.has(key) ? Array(7).fill(null) : Array.from({ length: 7 }, (_, i) => list?.[i] ?? list?.[0] ?? d));
  const now = { font: seven('fontFamilies', c.fontFamilies || [c.fontFamily || ''], '') }, touched = { font: new Set() };
  for (const [k, [key, d]] of Object.entries(PER_LANG)) { now[k] = seven(key, c[key], d); touched[k] = new Set(); }
  const unit = (name, label, title2 = '') => { const [, , min, max] = PER_LANG[name]; return num(name, label, '', { min, max, unit: '%' }).replace('<label', `<label title="${title2}"`); };
  const border = style ? null : borderPane(c);
  const fd = await dialog(title, [
    { id: 'base', label: '기본', html: `
      <div class="hd-line hd-size">${num('size', '기준 크기', n((c.fontSize || 1000) / 100, 10), { min: 1, max: 4096, step: 'any', unit: 'pt', list: SIZES, by: 1 })}</div>
      ${group('언어별 설정', `<div class="hd-lang">
        ${select('lang', '언어', [[-1, '대표'], ...LANGS.map((t, i) => [i, t])], lang)}
        <label class="hd-f"><span>글꼴</span><input type="text" name="font" list="od-font-names" autocomplete="off" spellcheck="false"/></label><datalist id="od-font-names">${fonts.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
        ${unit('relative', '상대 크기')}${unit('ratio', '장평')}${unit('offset', '글자 위치', '0보다 크면 아래로, 작으면 위로')}${unit('spacing', '자간')}</div>`)}
      ${group('속성', `<div class="hd-line hd-attrs">${toggles(ATTRS.map(([k, t, look]) => [k, t, look, { bold: c.bold, italic: c.italic, underline: c.underline, strike: c.strikethrough, outlined: c.outlineType, shadowed: c.shadowType, emboss: c.emboss, engrave: c.engrave, sup: c.superscript, sub: c.subscript }[k]]))}<button type="button" data-plain title="보통 모양" aria-label="보통 모양">가</button></div>
        <div class="hd-inks">${color('color', '글자 색', hex(c.textColor, '#000000'))}<div class="hd-f"><span>음영 색</span>${colorField('shade', c.shadeColor === '#ffffff' ? '' : hex(c.shadeColor, ''), '없음')}</div></div>`)}
      <div class="hd-sample" role="img" aria-label="미리 보기"><p></p></div>` },
    { id: 'more', label: '확장', html: `
      ${group('그림자', `<div class="hd-grid">${select('shadow', '종류', [[0, '없음'], [1, '비연속'], [2, '연속']], c.shadowType || 0)}${color('shColor', '색', hex(c.shadowColor, '#b2b2b2'))}${num('shX', 'X 방향', n(c.shadowOffsetX, 10), { min: -100, max: 100, unit: '%' })}${num('shY', 'Y 방향', n(c.shadowOffsetY, 10), { min: -100, max: 100, unit: '%' })}</div>`)}
      ${group('밑줄', `<div class="hd-grid">${select('ulPos', '위치', [['None', '없음'], ['Bottom', '아래쪽'], ['Top', '위쪽']], c.underline ? (c.underlineType === 'Top' ? 'Top' : 'Bottom') : 'None')}${underType('ulShape', '모양', LINE_TYPES, c.underlineShape || 0)}${color('ulColor', '색', hex(c.underlineColor, '#000000'))}</div>`)}
      ${group('취소선', `<div class="hd-grid">${underType('stShape', '모양', PLAIN_LINES, c.strikeShape || 0)}${color('stColor', '색', hex(c.strikeColor, '#000000'))}</div>`)}
      ${group('기타', `<div class="hd-grid">${select('outline', '외곽선', OUTLINE, c.outlineType || 0)}${select('dot', '강조점', DOTS, c.emphasisDot || 0)}</div><div class="hd-line">${check('fontSpace', '글꼴에 어울리는 빈칸', c.useFontSpace)}${check('kerning', '커닝', c.kerning)}</div>`)}` },
    ...(style ? [] : [{ id: 'border', label: '테두리/배경', html: border.html }]),
  ], { width: 620, keep: 'charshape', onOpen: (form) => {
    border?.bind(form);
    watch(form, [...diff].map((k) => names[k] || k), hit);
    if (diff.has('outlineType')) form.elements.outlined.indeterminate = true;
    if (diff.has('shadowType')) form.elements.shadowed.indeterminate = true;
    const f = form.elements, kinds = Object.keys(now);
    const show = () => { const i = Number(f.lang.value); for (const k of kinds) f[k].value = (i < 0 ? shared(now[k]) : now[k][i]) ?? ''; };
    const read = (k) => {
      const raw = f[k].value.trim(), i = Number(f.lang.value);
      if (raw === '') return;
      const [, d, lo, hi] = PER_LANG[k] || [], v = k === 'font' ? raw : Math.max(lo, Math.min(hi, Math.round(Number(raw)) || (d && lo)));
      for (const j of i < 0 ? [0, 1, 2, 3, 4, 5, 6] : [i]) { now[k][j] = v; touched[k].add(j); }
    };
    f.lang.addEventListener('change', show);
    for (const k of kinds) f[k].addEventListener('input', () => { read(k); paint(); });
    // 밑줄·외곽선·그림자 단추와 확장 탭의 칸은 같은 것이다
    const tie = (box, sel, on, off) => {
      f[box].addEventListener('change', () => { f[sel].value = f[box].checked ? on : off; });
      f[sel].addEventListener('change', () => { f[box].indeterminate = false; f[box].checked = f[sel].value !== off; hit.add(box); });
    };
    tie('underline', 'ulPos', 'Bottom', 'None'); tie('outlined', 'outline', '1', '0'); tie('shadowed', 'shadow', '1', '0');
    const turn = (box, on) => { f[box].indeterminate = false; f[box].checked = on; hit.add(box); };
    for (const k of ['stShape', 'stColor']) f[k].addEventListener('change', () => turn('strike', true));
    form.querySelector('[data-color=stColor]').addEventListener('change', () => turn('strike', true));
    form.querySelector('[data-color=ulColor]').addEventListener('change', () => { if (f.ulPos.value === 'None' || !f.ulPos.value) { f.ulPos.value = 'Bottom'; turn('underline', true); } });
    form.querySelector('[data-color=shColor]').addEventListener('change', () => { if (!(Number(f.shadow.value) > 0)) { f.shadow.value = '1'; turn('shadowed', true); } });
    for (const [a, b] of [['sup', 'sub'], ['emboss', 'engrave']]) for (const [x, y] of [[a, b], [b, a]]) f[x].addEventListener('change', () => { if (f[x].checked && (f[y].checked || f[y].indeterminate)) turn(y, false); });
    form.querySelector('[data-plain]').addEventListener('click', () => { for (const [k] of ATTRS) turn(k, false); f.ulPos.value = 'None'; f.outline.value = f.shadow.value = '0'; paint(); });

    const p = form.querySelector('.hd-sample p');
    function paint() {
      const pt = Number(f.size.value) || 10, on = (k) => f[k].checked && !f[k].indeterminate, lines = [on('underline') && (f.ulPos.value === 'Top' ? 'overline' : 'underline'), on('strike') && 'line-through'].filter(Boolean).join(' ');
      p.style.cssText = `font-size:${Math.min(pt, 96) * 4 / 3}px;color:${f.color.value};background:${f.shade.value || 'transparent'};font-weight:${on('bold') ? 700 : 400};font-style:${on('italic') ? 'italic' : 'normal'};text-decoration:${lines || 'none'};${on('outlined') ? `-webkit-text-stroke:1px ${f.color.value};-webkit-text-fill-color:#fff;` : ''}${on('shadowed') ? `text-shadow:${(Number(f.shX.value) || 0) / 100}em ${(Number(f.shY.value) || 0) / 100}em 0 ${f.shColor.value};` : ''}${on('emboss') ? 'color:#fff;text-shadow:-1px -1px 0 #bbb,1px 1px 0 #333;' : on('engrave') ? 'color:#fff;text-shadow:1px 1px 0 #bbb,-1px -1px 0 #333;' : ''}`;
      const small = on('sup') || on('sub');
      p.replaceChildren(...SAMPLE.map(([t, i]) => {
        const s = document.createElement('span'), v = (k) => now[k][i] ?? PER_LANG[k][1];
        s.textContent = t;
        s.style.cssText = `font-size:${v('relative') * (small ? 0.58 : 1)}%;letter-spacing:${v('spacing') / 100}em;top:${v('offset') / 100 + (on('sup') ? -0.7 : on('sub') ? 0.2 : 0)}em;transform:scaleX(${v('ratio') / 100})`;
        s.style.fontFamily = `"${String(now.font[i] || '').replace(/["\\]/g, '')}", "함초롬바탕", Batang, serif`;
        return s;
      }));
      for (const [k, s] of [...p.children].entries()) s.style.marginRight = `${s.offsetWidth * ((now.ratio[SAMPLE[k][1]] ?? 100) / 100 - 1)}px`; // 장평을 바꾼 만큼 자리도
    }
    form.addEventListener('input', paint); form.addEventListener('change', paint);
    show(); paint();
  } });
  if (!fd) return null;
  const v = {}, langs = {}, got = (k) => fd.changed(k) && fd.get(k) !== '', val = (k) => Number(fd.get(k));
  for (const [k, set] of Object.entries(touched)) {
    if (!set.size) continue;
    const key = k === 'font' ? 'fontNames' : PER_LANG[k][0], all = set.size === 7;
    if (all && k !== 'font') v[key] = now[k];
    else if (all && shared(now.font) != null) v.fontName = now.font[0];
    else langs[key] = now[k].map((x, i) => (set.has(i) ? x : null));
  }
  if (Object.keys(langs).length) v.langs = langs;
  if (got('size') && val('size') >= 1) v.fontSize = Math.round(val('size') * 100);
  for (const [k, key] of [['color', 'textColor'], ['shColor', 'shadowColor'], ['ulColor', 'underlineColor'], ['stColor', 'strikeColor']]) if (got(k)) v[key] = fd.get(k);
  if (fd.changed('shade')) v.shadeColor = fd.get('shade') || '#ffffff';
  for (const [k, key] of [['bold', 'bold'], ['italic', 'italic'], ['strike', 'strikethrough'], ['sup', 'superscript'], ['sub', 'subscript'], ['emboss', 'emboss'], ['engrave', 'engrave'], ['kerning', 'kerning'], ['fontSpace', 'useFontSpace']]) if (hit.has(k)) v[key] = fd.has(k);
  if (hit.has('underline') || got('ulPos')) { v.underlineType = fd.get('ulPos') || (fd.has('underline') ? 'Bottom' : 'None'); v.underline = v.underlineType !== 'None'; }
  for (const [k, key, box] of [['ulShape', 'underlineShape'], ['stShape', 'strikeShape'], ['shadow', 'shadowType', 'shadowed'], ['outline', 'outlineType', 'outlined'], ['dot', 'emphasisDot']]) if (got(k) || (box && hit.has(box))) v[key] = val(k);
  for (const [k, key] of [['shX', 'shadowOffsetX'], ['shY', 'shadowOffsetY']]) if (got(k)) v[key] = Math.max(-100, Math.min(100, Math.round(val(k))));
  if (v.shadowType && !v.shadowColor) v.shadowColor = hex(c.shadowColor, '#b2b2b2');
  if (!style) Object.assign(v, border.of(fd, hit));
  return v;
}
