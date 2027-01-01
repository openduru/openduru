// 워드 문서를 고칠 때 도구 모음의 단추가 할 일. 단추와 그림은 한글 편집과 함께 쓰고, 아직 못 하는 것은 흐리게 둔다.
import { styleLabel } from '../i18n/index.js';
import { MARGINS } from '../edit/page-ops.js';
import { WordEditor, charProps, paraProps, charLook, paraLook } from './word-editor.js';
import { cropDialog } from './picture-crop.js';
import { openDialog, group, num, select, check, radio, picks, colorField, field, actions } from '../edit/hwp-dialog.js';
import { newTableDialog, splitCellDialog, borderFillDialog } from '../edit/table-dialogs.js';
import { pageDialog, columnsDialog } from '../edit/page-dialogs.js';
import { LINE_WIDTHS } from '../edit/table-ops.js';
import { inBlock } from './layout.js';
import { symbolDialog, dateDialog, lastDate } from '../edit/insert-dialogs.js';

/** 워드 문서에서 되는 단추 */
export const WORD_CMDS = new Set(['cut', 'copy', 'paste', 'charshape', 'parashape', 'style', 'pagebreak', 'table', 'picture', 'find', 'replace', 'symbol', 'date', 'spell', 'bullet', 'numbering', 'level-down', 'level-up',
  'row-above', 'row-below', 'col-left', 'col-right', 'row-delete', 'col-delete', 'table-delete', 'undo', 'redo', 'bold', 'italic', 'underline', 'strikethrough', 'size-up', 'size-down', 'align-justify', 'align-left', 'align-center', 'align-right', 'align-distribute', 'madang', 'labels', 'manuscript',
  'cell-merge', 'cell-split', 'cell-border', 'cell-fill', 'cell-props', 'same-width', 'same-height', 'valign', 'pagesetup', 'portrait', 'landscape', 'margins', 'margins-normal', 'margins-narrow', 'margins-wide', 'columns', 'section', 'header', 'footer', 'footnote', 'endnote', 'pagenum']);

// 한글의 선 번호 ↔ 워드의 선 이름
const LINES = { 1: 'single', 2: 'dashed', 3: 'dotted', 4: 'dotDash', 5: 'dotDotDash', 8: 'double', 9: 'thinThickSmallGap', 10: 'thickThinSmallGap', 11: 'thinThickThinSmallGap', 12: 'wave', 13: 'doubleWave' };
const MM_PT = 72 / 25.4;
const WRAPS = [['inline', '글자처럼'], ['square', '어울림'], ['topBottom', '자리 차지'], ['front', '글 앞으로'], ['behind', '글 뒤로']];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (v) => Math.round((v || 0) * 10) / 10;

export function setupWord({ viewer, notify, onChange, onState, run, menu, marginMenu, fontNames, prepareFont }) {
  const word = new WordEditor({ viewer, notify, onChange, onState, onCommand: (c) => run(c), onContextMenu: (x, y) => context(x, y) });
  const dialog = (title, body, opts) => openDialog(word, title, body, opts);

  function context(x, y) {
    const s = word.state(), sel = s.hasSel;
    if (s.object) {
      const now = s.object.wrap || 'inline';
      menu([['cut', '오려 두기(T)', 'Ctrl+X', 'cut'], ['copy', '복사하기(C)', 'Ctrl+C', 'copy'], ['paste', '붙이기(P)', 'Ctrl+V', 'paste'], null, ...WRAPS.map(([k, t]) => [`wrap-${k}`, `${now === k ? '✓ ' : ''}${t}`, '', '']), null, ['pic-crop', '자르기(O)…', '', 'crop'], ['pic-right', '오른쪽으로 90도(R)', '', 'rotr'], ['pic-left', '왼쪽으로 90도(L)', '', 'rotl'], ['pic-fliph', '좌우 뒤집기(H)', '', ''], ['pic-flipv', '상하 뒤집기(V)', '', '']], x, y);
      return;
    }
    menu([...(word.spell?.menu(x, y) || []), ['cut', '오려 두기(T)', 'Ctrl+X', 'cut', !sel], ['copy', '복사하기(C)', 'Ctrl+C', 'copy', !sel], ['paste', '붙이기(P)', 'Ctrl+V', 'paste'], null,
      ['charshape', '글자 모양(L)', 'Alt+L', 'charshape'], ['parashape', '문단 모양(M)', 'Alt+T', 'parashape'], ['style', '스타일(S)', 'F6', 'style'],
      ...(s.inCell ? [null, ['row-above', '위에 줄(A)', '', 'rowabove'], ['row-below', '아래에 줄(B)', 'Ctrl+Enter', 'rowbelow'], ['col-left', '왼쪽에 칸(E)', '', 'colleft'], ['col-right', '오른쪽에 칸(R)', '', 'colright'], ['row-delete', '줄 지우기(D)', 'Ctrl+Backspace', 'rowdel'], ['col-delete', '칸 지우기(K)', '', 'coldel'], ['table-delete', '표 지우기(X)', '', 'tabledel'], null,
        ['cell-merge', '셀 합치기(G)', 'M', 'cellmerge', !s.many], ['cell-split', '셀 나누기(S)…', 'S', 'cellsplit'], ['same-width', '칸 너비를 같게', 'W', '', !s.many], ['same-height', '줄 높이를 같게', 'H', '', !s.many], ['cell-border', '셀 테두리(L)…', 'L', ''], ['cell-fill', '셀 배경(C)…', 'C', ''], ['cell-props', '셀 속성(P)…', 'P', '']] : [])], x, y);
  }

  /** 글자 모양 창 → 바뀐 값만 | null */
  async function charDialog(c = word.state().char, title = '글자 모양') {
    const v = await dialog(title, `
      ${group('기본', `<label class="hd-f"><span>글꼴</span><input type="text" name="font" list="wd-fonts" value="${esc(c.fontFamily)}" autocomplete="off"/><datalist id="wd-fonts">${fontNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
        <div class="hd-grid">${num('size', '크기', c.fontSize / 100, { min: 1, max: 1638, step: 0.5, unit: 'pt' })}
        ${num('scale', '장평', c.scale, { min: 1, max: 600, unit: '%' })}${num('spacing', '자간', r1(c.spacing), { min: -50, max: 100, step: 0.1, unit: 'pt' })}</div>`)}
      ${group('속성', `<div class="hd-grid">${check('bold', '굵게', c.bold)}${check('italic', '기울임', c.italic)}${check('underline', '밑줄', c.underline)}${check('strikethrough', '취소선', c.strikethrough)}</div>
        <div class="hd-line">${radio('script', 'none', '보통', !c.superscript && !c.subscript)}${radio('script', 'super', '위 첨자', c.superscript)}${radio('script', 'sub', '아래 첨자', c.subscript)}</div>`)}
      ${group('색', `<div class="hd-grid"><div class="hd-f"><span>글자 색</span>${colorField('textColor', c.textColor)}</div><div class="hd-f"><span>형광펜</span>${colorField('shadeColor', c.shadeColor === '#ffffff' ? '' : c.shadeColor, '없음')}</div></div>`)}`, { width: 460 });
    if (!v) return;
    const out = {}, on = (k) => v.has(k) !== v.first.has(k);
    if (v.changed('font') && v.get('font').trim()) out.fontName = v.get('font').trim();
    if (v.changed('size')) out.fontSize = Math.round(parseFloat(v.get('size')) * 2) * 50 || 1000;
    if (v.changed('scale')) out.scale = Number(v.get('scale')) || 100;
    if (v.changed('spacing')) out.spacing = Number(v.get('spacing')) || 0;
    for (const k of ['bold', 'italic', 'underline', 'strikethrough']) if (on(k)) out[k] = v.has(k);
    if (v.changed('script')) Object.assign(out, { superscript: v.get('script') === 'super', subscript: v.get('script') === 'sub' });
    if (v.changed('textColor')) out.textColor = v.get('textColor');
    if (v.changed('shadeColor')) out.shadeColor = v.get('shadeColor') || '#ffffff';
    if (out.fontName) await prepareFont(out.fontName);
    return Object.keys(out).length ? out : null;
  }

  /** 문단 모양 창 → 바뀐 값만 | null */
  async function paraDialog(p = word.state().para, title = '문단 모양') {
    const pct = p.lineSpacingType === 'Percent';
    const v = await dialog(title, `
      ${group('정렬', `<div class="hd-line">${[['justify', '양쪽'], ['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽'], ['distribute', '배분']].map(([k, t]) => radio('align', k, t, p.alignment === k)).join('')}</div>`)}
      ${group('여백', `<div class="hd-grid">${num('left', '왼쪽', r1(p.left), { min: -500, max: 1000, step: 0.5, unit: 'pt' })}${num('right', '오른쪽', r1(p.right), { min: -500, max: 1000, step: 0.5, unit: 'pt' })}</div>
        <div class="hd-grid">${select('kind', '첫 줄', [['0', '보통'], ['1', '들여쓰기'], ['-1', '내어쓰기']], Math.sign(p.first || 0))}${num('first', '크기', Math.abs(r1(p.first)), { min: 0, max: 500, step: 0.5, unit: 'pt' })}</div>`)}
      ${group('간격', `<div class="hd-grid">${select('rule', '줄 간격', [['pct', '글자에 따라'], ['pt', '고정 값']], pct ? 'pct' : 'pt')}${num('line', '값', r1(p.lineSpacing), { min: 1, max: 1600, step: pct ? 5 : 0.5, unit: pct ? '%' : 'pt' })}
        ${num('before', '문단 위', r1(p.before), { min: 0, max: 500, step: 0.5, unit: 'pt' })}${num('after', '문단 아래', r1(p.after), { min: 0, max: 500, step: 0.5, unit: 'pt' })}</div>`)}`, { width: 460, onOpen: (f) => {
      f.rule.addEventListener('change', () => { const now = f.rule.value === 'pct'; f.line.value = now ? 160 : 16; f.line.step = now ? 5 : 0.5; f.line.nextElementSibling.textContent = now ? '%' : 'pt'; });
    } });
    if (!v) return;
    const out = {}, n = (k) => parseFloat(v.get(k)) || 0;
    if (v.changed('align')) out.alignment = v.get('align');
    for (const k of ['left', 'right', 'before', 'after']) if (v.changed(k)) out[k] = n(k);
    if (v.changed('kind') || v.changed('first')) out.first = n('first') * Number(v.get('kind'));
    if ((v.changed('line') || v.changed('rule')) && n('line') > 0) { if (v.get('rule') === 'pct') out.lineSpacing = n('line'); else out.lineExact = n('line'); }
    return Object.keys(out).length ? out : null;
  }

  async function styleDialog(pick = null) {
    const ask = (q) => word.adapter.session.ask(q);
    await word.settle();
    const list = (await ask({ op: 'info' })).a.styles, here = word.state().style?.id, now = pick || here;
    const own = new Map();
    const v = await dialog('스타일', `${group('스타일 목록', `<select name="id" size="${Math.min(14, Math.max(6, list.length))}" class="hd-list" aria-label="스타일">${list.map(([id, name]) => `<option value="${esc(id)}" ${id === now ? 'selected' : ''}>${esc(styleLabel(name))}</option>`).join('')}</select>`)}
      <div class="hd-line">${actions([['new', '추가하기…'], ['name', '이름 바꾸기…'], ['char', '글자 모양…'], ['para', '문단 모양…']])}</div>`, { width: 400, onOpen: (f) => {
      const show = async () => { // 워드가 처음부터 지닌 스타일은 이름을 바꾸지 못한다
        const id = f.id.value;
        for (const b of f.querySelectorAll('[data-act=char], [data-act=para]')) b.disabled = !id;
        f.querySelector('[data-act=name]').disabled = true;
        if (id && !own.has(id)) own.set(id, (await ask({ op: 'styleinfo', id }).catch(() => ({ a: {} }))).a.custom);
        if (f.id.value === id) f.querySelector('[data-act=name]').disabled = !own.get(id);
      };
      f.id.addEventListener('change', show); f.id.addEventListener('dblclick', () => f.requestSubmit()); show();
    } });
    if (!v) return;
    const id = v.get('id'), act = v.get('act');
    if (!act) { if (id) word.setStyle(id); return; }
    if (act === 'new') {
      const name = await styleName('스타일 추가하기', '', '추가');
      if (name) await word.edit({ t: 'style', name });
      return;
    }
    const s = (await ask({ op: 'styleinfo', id })).a;
    if (act === 'name') { const name = await styleName('이름 바꾸기', s.name); if (name && name !== s.name) await word.edit({ t: 'style', id, name }); }
    if (act === 'char') { const c = await charDialog(charLook(s.char), `글자 모양: ${s.name}`); if (c) await word.edit({ t: 'style', id, char: charProps(c) }); }
    if (act === 'para') { const p = await paraDialog(paraLook(s.para), `문단 모양: ${s.name}`); if (p) await word.edit({ t: 'style', id, para: paraProps(p) }); }
    await styleDialog(id);
  }
  async function styleName(title, name, okLabel) {
    const v = await dialog(title, field('name', '이름', name, 'maxlength="100"'), { width: 340, okLabel, onOpen: (f) => { const ok = f.querySelector('.hd-ok'), show = () => { ok.disabled = !f.elements.name.value.trim(); }; f.elements.name.addEventListener('input', show); show(); } });
    return v ? v.get('name').trim() : '';
  }

  // ---------------- 그림 ----------------
  async function picture(what) {
    const turn = { right: { turn: 1 }, left: { turn: -1 }, fliph: { flip: 'h' }, flipv: { flip: 'v' } }[what], o = word.object, at = [o.para, o.at];
    const send = (c) => { word.anchor = null; word.caret = at; return word.edit({ t: 'look', ...c }); };
    if (turn) { await send(turn); return; }
    let r;
    try { r = await word.adapter.session.ask({ op: 'picinfo', at }); } catch (e) { notify(e.message); return; }
    const crop = await cropDialog(dialog, r.a, r.bin.slice());
    if (crop) await send({ crop });
  }

  // ---------------- 표의 칸 ----------------
  const cellInfo = async () => (await word.adapter.session.ask({ op: 'cellinfo', at: word.block() ? firstOf(word.block()) : word.caret })).a;
  /** 고른 네모의 왼쪽 위 칸 */
  function firstOf(g) {
    const a = word.anchor, c = word.caret;
    for (let i = 0; i < word.adapter.pageCount(); i++) { const x = inBlock(word.adapter.cellsOf(i), g).sort((p, q) => p.row - q.row || p.col - q.col)[0]; if (x && !x.up) return [x.para, 0]; }
    return a[0] < c[0] ? a : c;
  }
  let line = { type: 1, width: 1, color: '#000000' };
  async function borderDialog(tab) {
    const g = word.block(), info = await cellInfo();
    const of = (b) => (b ? { type: Number(Object.keys(LINES).find((k) => LINES[k] === b.style)) || 1, width: LINE_WIDTHS.reduce((best, w, i) => (Math.abs(w - b.size / MM_PT) < Math.abs(LINE_WIDTHS[best] - b.size / MM_PT) ? i : best), 0), color: b.color || '#000000' } : { type: 0, width: 0, color: '#000000' });
    const cells = g ? [{ row: g.r0, col: g.c0 }, { row: g.r1 - 1, col: g.c1 - 1 }] : [{ row: 0, col: 0 }];
    await borderFillDialog(dialog, { plain: true, tab, notify, line, g: { r0: cells[0].row, c0: cells[0].col, cells },
      C: { borderLeft: of(info.borders.left), borderRight: of(info.borders.right), borderTop: of(info.borders.top), borderBottom: of(info.borders.bottom), fillType: info.shade ? 'solid' : 'none', fillColor: info.shade || '#ffffff' },
      registerImage: null,
      apply: (list, used) => {
        if (used.type) line = used;
        const props = {};
        for (const x of list) {
          for (const b of x.borders || []) for (const [k, to] of [['left', 'left'], ['right', 'right'], ['top', 'top'], ['bottom', 'bottom'], ['innerH', 'h'], ['innerV', 'v']]) if (b.sides[k]) (props.borders ||= {})[to] = b.line.type ? { style: LINES[b.line.type] || 'single', size: Math.max(0.25, Math.round(LINE_WIDTHS[b.line.width] * MM_PT * 8) / 8), color: b.line.color } : null;
          if (x.fill) props.shade = x.fill.fillType === 'solid' ? x.fill.fillColor : null;
        }
        word.edit({ t: 'dress', props });
      } });
  }
  async function cellDialog() {
    const c = await cellInfo(), mmOf = (pt) => Math.round((pt / MM_PT) * 100) / 100, m = c.margin;
    const v = await dialog('셀 속성', `
      ${group('세로 정렬', `<div class="hd-line">${[['top', '위'], ['center', '가운데'], ['bottom', '아래']].map(([k, t]) => radio('valign', k, t, c.valign === k)).join('')}</div>`)}
      ${group('안 여백', `<div class="hd-grid">${[['left', '왼쪽'], ['right', '오른쪽'], ['top', '위쪽'], ['bottom', '아래쪽']].map(([k, t]) => num(k, t, mmOf(m[k]), { min: 0, max: 100, step: 0.5, unit: 'mm' })).join('')}</div>`)}
      ${group('줄', `<div class="hd-grid">${select('rule', '높이', [['auto', '글에 맞춤'], ['atLeast', '이보다 높게'], ['exact', '고정']], c.rule)}${num('height', '값', mmOf(c.height || 28), { min: 1, max: 500, step: 0.5, unit: 'mm' })}</div>${check('header', '여러 쪽에 걸치면 이 줄을 쪽마다 반복', c.header)}`)}`, { width: 440, onOpen: (f) => { const show = () => { f.height.disabled = f.rule.value === 'auto'; }; f.rule.addEventListener('change', show); show(); } });
    if (!v) return;
    const p = {};
    if (v.changed('valign')) p.valign = v.get('valign');
    for (const k of ['left', 'right', 'top', 'bottom']) if (v.changed(k)) (p.margin ||= {})[k] = (parseFloat(v.get(k)) || 0) * MM_PT;
    if (v.changed('rule') || (v.has('height') && v.changed('height'))) { p.rule = v.get('rule'); p.height = p.rule === 'auto' ? null : (parseFloat(v.get('height')) || 10) * MM_PT; }
    if (v.has('header') !== c.header) p.header = v.has('header');
    if (Object.keys(p).length) word.edit({ t: 'dress', props: p });
  }
  function sameSize(wide) {
    const g = word.block();
    if (!g) { notify('크기를 같게 할 칸을 두 개 이상 고르십시오.'); return; }
    if (wide) { const c = word.cell(); word.edit({ t: 'evencols', edges: word.edges(g.table, c?.page ?? word.page) }); return; }
    const list = []; for (let i = 0; i < word.adapter.pageCount(); i++) { const x = inBlock(word.adapter.cellsOf(i), g); if (x.length) list.push((Math.max(...x.map((c) => c.y + c.h)) - Math.min(...x.map((c) => c.y))) * 0.75); }
    word.edit({ t: 'evenrows', h: list.reduce((a, b) => a + b, 0) / (g.r1 - g.r0) });
  }

  // ---------------- 쪽 ----------------
  const pageInfo = async () => (await word.adapter.session.ask({ op: 'page', at: word.caret })).a;
  const hu = (pt) => Math.round(pt * 100);
  /** 워드의 여백(본문까지)과 한글의 여백(머리말까지 + 머리말)은 나누는 법이 달라 서로 바꾼다 */
  function pageOf(p) {
    const wide = p.w > p.h, up = Math.min(p.header, p.top), down = Math.min(p.footer, p.bottom);
    return { width: hu(wide ? p.h : p.w), height: hu(wide ? p.w : p.h), landscape: wide, binding: 0, marginLeft: hu(p.left), marginRight: hu(p.right), marginGutter: hu(p.gutter), marginTop: hu(up), marginHeader: hu(p.top - up), marginBottom: hu(down), marginFooter: hu(p.bottom - down) };
  }
  async function pageSetup() {
    const p = await pageInfo(), D = pageOf(p), r = await pageDialog(dialog, D, p.count > 1, true);
    if (r) changePage(D, r);
  }
  /** 바뀐 값(r.props, 한글 단위)만 워드의 값으로 옮겨 적는다 */
  function changePage(D, r) {
    const n = { ...D, ...r.props }, props = {}, has = (...k) => k.some((x) => x in r.props);
    if (has('width', 'height', 'landscape')) Object.assign(props, n.landscape ? { w: n.height / 100, h: n.width / 100 } : { w: n.width / 100, h: n.height / 100 });
    if (has('marginTop', 'marginHeader')) Object.assign(props, { top: (n.marginTop + n.marginHeader) / 100, header: n.marginTop / 100 });
    if (has('marginBottom', 'marginFooter')) Object.assign(props, { bottom: (n.marginBottom + n.marginFooter) / 100, footer: n.marginBottom / 100 });
    for (const [k, to] of [['marginLeft', 'left'], ['marginRight', 'right'], ['marginGutter', 'gutter']]) if (k in r.props) props[to] = n[k] / 100;
    word.edit({ t: 'page', scope: r.here ? 'here' : r.all ? 'all' : 'section', props });
  }
  async function columns() {
    const p = await pageInfo(), r = await columnsDialog(dialog, { columnCount: p.cols, spacing: hu(p.space), separator: p.line }, p.count > 1, true);
    if (r) word.edit({ t: 'page', scope: r.here ? 'here' : r.all ? 'all' : 'section', props: { cols: r.count, space: r.spacing / 100, line: r.separator, ...(r.here ? { type: 'continuous' } : {}) } });
  }
  const POS = (x, y) => `<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M${x} ${y}h3" stroke-width="2.5"/>`;
  async function pageNumber() {
    const v = await dialog('쪽 번호', `${group('번호 위치', picks('at', '위치', [['header-left', '왼쪽 위', POS(7, 6)], ['header-center', '가운데 위', POS(10.5, 6)], ['header-right', '오른쪽 위', POS(14, 6)], ['footer-left', '왼쪽 아래', POS(7, 18)], ['footer-center', '가운데 아래', POS(10.5, 18)], ['footer-right', '오른쪽 아래', POS(14, 18)]], 'footer-center'))}
      ${group('번호 모양', `<div class="hd-line">${radio('look', 'n', '1', true)}${radio('look', 'dash', '- 1 -')}${radio('look', 'all', '1 / 10')}</div>`)}`, { okLabel: '넣기', width: 470 });
    if (!v) return;
    const [where, align] = v.get('at').split('-'), look = v.get('look'), page = { t: 'field', kind: 'page' };
    if (!await word.editAside({ t: where })) return;
    const full = !!word.now?.len;
    const cmds = [...(look === 'dash' ? [{ t: 'insert', text: '- ' }] : []), page, ...(look === 'dash' ? [{ t: 'insert', text: ' -' }] : look === 'all' ? [{ t: 'insert', text: ' / ' }, { t: 'field', kind: 'pages' }] : [])];
    // 이미 글이 있으면 그 줄의 모양은 건드리지 않고 앞에 번호만 넣는다
    if (await word.edit(full ? [...cmds, { t: 'insert', text: ' ' }] : [{ t: 'para', props: { align } }, ...cmds]) && full) notify(`${where === 'header' ? '머리말' : '꼬리말'}의 글 앞에 쪽 번호를 넣었습니다.`);
    word.leave();
  }

  function pickPicture() {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.png,.jpg,.jpeg,.gif,.bmp' });
    inp.onchange = async () => { const f = inp.files?.[0]; if (f) await word.insertPicture(new Uint8Array(await f.arrayBuffer())); word.focus(); };
    inp.oncancel = () => word.focus();
    inp.click();
  }

  const last = { rows: 3, cols: 3, treatAsChar: true };
  async function command(cmd, from = null) {
    if (!word.enabled) { notify(word.adapter?.readOnlyReason || '지금은 고칠 수 없습니다.'); return; }
    if (cmd.startsWith('wrap-') && word.object) { const o = word.object; word.edit({ t: 'place', wrap: cmd.slice(5), x: Math.max(0, o.wrap ? 0 : (o.x - word.lineLeft(o)) * 0.75), y: 0 }); return; }
    if (cmd.startsWith('pic-') && word.object) { await picture(cmd.slice(4)); return; }
    if (cmd.startsWith('valign-')) { word.edit({ t: 'dress', props: { valign: cmd.slice(7) } }); return; }
    if (!WORD_CMDS.has(cmd)) { notify('워드 문서에서는 지원하지 않습니다.'); return; }
    word.focus();
    const list = word.state().para.list;
    if (/^(cell-|same-|valign)/.test(cmd) && !word.state().inCell) { notify('표 안을 누르십시오.'); return; }
    switch (cmd) {
      case 'cut': case 'copy': case 'paste': await word.clipboard(cmd); break;
      case 'undo': word.undo(); word.focus(); break;
      case 'redo': word.redo(); word.focus(); break;
      case 'bold': case 'italic': case 'underline': case 'strikethrough': word.toggle(cmd); break;
      case 'size-up': word.growFont(1); break;
      case 'size-down': word.growFont(-1); break;
      case 'charshape': { const v = await charDialog(); if (v) word.setChar(v); break; }
      case 'parashape': { const v = await paraDialog(); if (v) word.setPara(v); break; }
      case 'style': await styleDialog(); break;
      case 'pagebreak': word.typeText('\f'); break;
      case 'symbol': { const t = await symbolDialog(dialog); if (t) word.typeText(t); break; }
      case 'date': { const t = await dateDialog(dialog); if (t) word.typeText(t); break; }
      case 'date-now': word.typeText(lastDate()); break;
      case 'picture': pickPicture(); break;
      case 'table': { const t = await newTableDialog(dialog, last, true); if (t) { Object.assign(last, t); word.edit({ t: 'table', rows: t.rows, cols: t.cols }); } break; }
      case 'bullet': case 'numbering': word.edit({ t: 'list', kind: list ? 'none' : cmd === 'bullet' ? 'bullet' : 'number' }); break;
      case 'level-down': case 'level-up': if (list) word.edit({ t: 'level', d: cmd === 'level-down' ? 1 : -1 }); else notify('글머리표나 번호가 있는 문단에서 쓸 수 있습니다.'); break;
      case 'row-above': case 'row-below': word.edit({ t: 'row', after: cmd === 'row-below' }); break;
      case 'col-left': case 'col-right': word.edit({ t: 'col', after: cmd === 'col-right' }); break;
      case 'row-delete': word.edit({ t: 'rowdel' }); break;
      case 'col-delete': word.edit({ t: 'coldel' }); break;
      case 'table-delete': word.edit({ t: 'tabledel' }); break;
      case 'cell-merge': if (word.block()) word.edit({ t: 'merge' }); else notify('합칠 칸을 두 개 이상 고르십시오.'); break;
      case 'cell-split': { const r = await splitCellDialog(dialog, false); if (r) word.edit({ t: 'cellsplit', rows: r.rows, cols: r.cols }); break; }
      case 'cell-border': await borderDialog('border'); break;
      case 'cell-fill': await borderDialog('fill'); break;
      case 'cell-props': await cellDialog(); break;
      case 'same-width': case 'same-height': sameSize(cmd === 'same-width'); break;
      case 'valign': { const r = (from || document.querySelector('[data-ed=valign]')).getBoundingClientRect(); menu([['valign-top', '위쪽'], ['valign-center', '가운데'], ['valign-bottom', '아래쪽']], r.left, r.bottom + 2); break; }
      case 'pagesetup': await pageSetup(); break;
      case 'portrait': case 'landscape': { const p = await pageInfo(); if ((p.w > p.h) !== (cmd === 'landscape')) word.edit({ t: 'page', scope: 'section', props: { w: p.h, h: p.w } }); break; }
      case 'margins': marginMenu(from, pageOf(await pageInfo())); break;
      case 'margins-normal': case 'margins-narrow': case 'margins-wide': changePage(pageOf(await pageInfo()), { props: MARGINS[cmd.slice(8)] }); break;
      case 'columns': await columns(); break;
      case 'section': if (word.adapter.place(word.caret[0]) === 'body') word.edit({ t: 'page', scope: 'here', props: {} }); else notify('구역은 본문에서만 나눌 수 있습니다.'); break;
      case 'header': case 'footer': await word.editAside({ t: cmd }); break;
      case 'footnote': case 'endnote': await word.editAside({ t: 'note', end: cmd === 'endnote' }); break;
      case 'pagenum': await pageNumber(); break;
      default: if (cmd.startsWith('align-')) word.setPara({ alignment: cmd.slice(6) });
    }
  }
  return { word, command };
}
