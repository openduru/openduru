// 모양 복사(Alt+C). 고른 글이 없으면 무엇을 담을지 묻고, 고른 글이나 셀이 있으면 담아 둔 모양을 입힌다.
// 담은 모양은 앱을 끌 때까지 남아 여러 번 쓴다. 창의 차례와 이름은 한글 사용자에게 익숙한 것을 따른다.

/** 다른 문서에 입히거나 번호로 입힐 수 없을 때 쓰는 항목(엔진이 고칠 수 있는 것) */
export const CHAR = ['useFontSpace', 'bold', 'italic', 'underline', 'underlineType', 'underlineColor', 'underlineShape', 'strikethrough', 'strikeColor', 'strikeShape', 'textColor', 'shadeColor', 'shadowType', 'shadowColor', 'shadowOffsetX', 'shadowOffsetY', 'outlineType', 'subscript', 'superscript', 'emboss', 'engrave', 'emphasisDot', 'kerning', 'fontSize', 'ratios', 'spacings', 'relativeSizes', 'charOffsets'];
export const PARA = ['condense', 'alignment', 'lineSpacing', 'lineSpacingType', 'marginLeft', 'marginRight', 'indent', 'spacingBefore', 'spacingAfter', 'headType', 'paraLevel', 'numberingId', 'widowOrphan', 'keepWithNext', 'keepLines', 'pageBreakBefore', 'fontLineHeight', 'singleLine', 'autoSpaceKrEn', 'autoSpaceKrNum', 'verticalAlign', 'englishBreakUnit', 'koreanBreakUnit'];
const CELL = ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'applyInnerMargin', 'verticalAlign', 'textDirection', 'lineWrap', 'cellProtect', 'editableInForm'];
const LINES = ['borderLeft', 'borderRight', 'borderTop', 'borderBottom', 'diagonalLine', 'diagonalSlash', 'diagonalBackSlash', 'diagonalWidth', 'diagonalColor', 'centerLine'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

/** 커서 자리의 모양을 담는다. want: { body: 'char'|'para'|'both'|'style'|'', cell: { props, border, fill }, target: 'both'|'cell' } */
export function takeFormat({ ops, table, caret, cellPos, char }, want) {
  const f = { doc: ops.doc, want };
  if (want.body === 'char' || want.body === 'both') f.char = { id: char.charShapeId, props: { ...pick(char, CHAR), ...(char.fontFamily ? { fontName: char.fontFamily } : {}) } };
  if (want.body === 'para' || want.body === 'both') { const p = ops.paraProps(caret) || {}; f.para = { id: p.paraShapeId, props: pick(p, PARA) }; }
  if (want.body === 'style') f.style = ops.styleAt(caret)?.id;
  if (cellPos && (want.cell.props || want.cell.border || want.cell.fill)) {
    const c = table.props(cellPos, cellPos.cell.path[cellPos.cell.path.length - 1].cellIndex);
    f.cell = { ...(want.cell.props ? pick(c, CELL) : {}), ...(want.cell.border ? pick(c, LINES) : {}), ...(want.cell.fill ? pick(c, Object.keys(c).filter((k) => /^(fill|pattern|gradient|image)/.test(k))) : {}) };
  }
  return f;
}

/** 담은 글자·문단 모양을 a~b에 */
export function giveBody(f, ops, a, b) {
  const same = f.doc === ops.doc;
  if (f.style != null && same) ops.applyStyle(a, b, f.style);
  if (f.para) ops.applyParaShape(a, b, f.para, same);
  if (f.char) ops.applyCharShape(a, b, f.char, same);
}

let last = { body: 'both', props: false, border: false, fill: false, target: 'both' }; // 셀 모양은 꺼 두고 시작한다. 한 번 쓴 설정은 앱을 끌 때까지 남는다

/** '모양 복사' 창. → takeFormat의 want, 취소면 null */
export async function formatCopyDialog(dialog, inCell) {
  const { group, radio, check } = await import('./hwp-dialog.js'); // 화면 없이도(시험) 이 파일을 쓸 수 있게
  const L = last;
  const fd = await dialog('모양 복사', `
    ${group('본문 모양 복사', `<div class="hd-col">${radio('body', 'char', '글자 모양', L.body === 'char')}${radio('body', 'para', '문단 모양', L.body === 'para')}
      ${radio('body', 'both', '글자 모양과 문단 모양 둘 다 복사', L.body === 'both')}
      <span title="지원하지 않음">${radio('body', 'charstyle', '글자 스타일', false, true)}</span>${radio('body', 'style', '문단 스타일', L.body === 'style')}</div>`)}
    ${group('셀 모양 복사', `<div class="hd-col">${check('props', '셀 속성', inCell && L.props, !inCell)}${check('border', '셀 테두리', inCell && L.border, !inCell)}${check('fill', '셀 배경', inCell && L.fill, !inCell)}</div>`, inCell ? '' : 'off')}
    ${group('표에서 적용 대상', `<div class="hd-col">${radio('target', 'both', '본문 모양과 셀 모양 둘 다', L.target === 'both', !inCell)}${radio('target', 'cell', '셀 모양만', L.target === 'cell', !inCell)}</div>`, inCell ? '' : 'off')}`,
  { okLabel: '복사', width: 420 });
  if (!fd) return null;
  const cell = { props: fd.has('props'), border: fd.has('border'), fill: fd.has('fill') };
  last = { body: fd.get('body') || L.body, ...(inCell ? { ...cell, target: fd.get('target') } : { props: L.props, border: L.border, fill: L.fill, target: L.target }) };
  return { body: last.body, cell, target: inCell ? last.target : 'both' };
}
