// '서식' 묶음의 엔진 쪽: 글머리표·문단 번호, 문단 첫 글자 장식, 스타일, 문자열 ↔ 표. 화면(DOM)을 모른다.
import { at, cmp, fromEnginePara, toEnginePara } from './doc-ops.js';
import { addShape } from './page-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);

// ---------------- 글머리표·문단 번호 ----------------
export const BULLETS = ['●', '○', '■', '□', '◆', '◇', '▶', '▷', '★', '☆', '✓', '❖', '➢', '※', '☞', '-'];
const lv = (...f) => [...f, ...Array(10 - f.length).fill('')];
// 번호 글자: 0 1,2,3  1 ①  2 I  3 i  4 A  5 a  8 가  9 ㉮  12 일  13 一
export const NUMBERINGS = [
  { name: '1. 가. 1) 가) (1) (가) ①', f: lv('^1.', '^2.', '^3)', '^4)', '(^5)', '(^6)', '^7'), n: [0, 8, 0, 8, 0, 8, 1] },
  { name: '1. 1.1. 1.1.1.', f: lv('^1.', '^1.^2.', '^1.^2.^3.', '^1.^2.^3.^4.', '^1.^2.^3.^4.^5.', '^1.^2.^3.^4.^5.^6.', '^1.^2.^3.^4.^5.^6.^7.'), n: [0, 0, 0, 0, 0, 0, 0] },
  { name: 'Ⅰ. 1. 가. 1) 가) (1) (가)', f: lv('^1.', '^2.', '^3.', '^4)', '^5)', '(^6)', '(^7)'), n: [2, 0, 8, 0, 8, 0, 8] },
  { name: '① ㉮ 1) 가) (1) (가)', f: lv('^1', '^2', '^3)', '^4)', '(^5)', '(^6)', '^7'), n: [1, 9, 0, 8, 0, 8, 1] },
  { name: '1) 가) (1) (가) ①', f: lv('^1)', '^2)', '(^3)', '(^4)', '^5', '^6.', '^7.'), n: [0, 8, 0, 8, 1, 0, 8] },
  { name: '가. 1) 가) (1) (가) ①', f: lv('^1.', '^2)', '^3)', '(^4)', '(^5)', '^6', '^7.'), n: [8, 0, 8, 0, 8, 1, 0] },
  { name: 'A. 1. a. (1) (a)', f: lv('^1.', '^2.', '^3.', '(^4)', '(^5)', '^6)', '^7)'), n: [4, 0, 5, 0, 5, 0, 5] },
  { name: '제1장 제1절 제1조 1. 가.', f: lv('제^1장', '제^2절', '제^3조', '^4.', '^5.', '(^6)', '(^7)'), n: [0, 0, 0, 0, 8, 0, 8] },
];
/** 번호로 쓸 수 있는 글자. 앞 번호는 저장 형식의 번호 */
export const NUMBER_GLYPHS = [[0, '1, 2, 3'], [1, '①, ②, ③'], [2, 'Ⅰ, Ⅱ, Ⅲ'], [3, 'i, ii, iii'], [4, 'A, B, C'], [5, 'a, b, c'], [8, '가, 나, 다'], [9, '㉮, ㉯, ㉰'], [12, '일, 이, 삼'], [13, '一, 二, 三']];
const SAMPLE = { 0: ['1', '2', '3'], 1: ['①', '②', '③'], 2: ['Ⅰ', 'Ⅱ', 'Ⅲ'], 3: ['i', 'ii', 'iii'], 4: ['A', 'B', 'C'], 5: ['a', 'b', 'c'], 8: ['가', '나', '다'], 9: ['㉮', '㉯', '㉰'], 12: ['일', '이', '삼'], 13: ['一', '二', '三'] };
/** 고르는 창에 보일 보기 글: 앞 네 수준의 첫 번호 */
export const numberingSample = (k, levels = 4) => k.f.slice(0, levels).map((f) => f.replace(/\^(\d)/g, (_, i) => SAMPLE[k.n[i - 1]]?.[0] ?? '1'));

/** 문단 머리 { type: 'None' | 'Bullet' | 'Number' | 'Outline', id, level, mode, start } */
export function headOf(ops, p) {
  const x = ops.paraProps(p) || {};
  return { type: x.headType || 'None', id: x.numberingId || 0, level: x.paraLevel || 0, mode: x.numberingRestartMode || 0, start: x.numberingStartNum || 1 };
}
export const bulletOf = (ops, id) => { try { return parse(ops.doc.getBulletList()).find((b) => b.id === id)?.char ?? null; } catch { return null; } };
/** 그림 글머리표를 새로 만든다. 엔진의 목록에는 그림인지 적혀 있지 않아, 고르는 글자와 겹치지 않는 글자로 표시해 둔다 */
export const PICTURE_MARK = '\u2751';
export function pictureBullet(ops, bytes, ext) { const id = ops.doc.createBullet(JSON.stringify({ char: PICTURE_MARK }), bytes, ext); if (!(id > 0)) throw new Error('그림 글머리표를 만들지 못했습니다'); return id; }
/** 이 글머리표를 문서에 만든다(이미 있으면 그것) */
export function bulletId(ops, char) {
  const same = (parse(ops.doc.getBulletList()) || []).find((b) => b.char === char);
  return same ? same.id : ops.doc.createBullet(JSON.stringify({ char }));
}
export const numberingIndex = (ops, id) => {
  const it = (parse(ops.doc.getNumberingList()) || []).find((x) => x.id === id);
  return it ? NUMBERINGS.findIndex((k) => k.f.every((f, i) => i > 6 || f === (it.levelFormats[i] || ''))) : -1;
};
/** 이 번호 정의의 모양: 목록에 있으면 그 번호, 직접 만든 것이면 { f, n } */
export function numberingKind(ops, id) {
  const it = (parse(ops.doc.getNumberingList()) || []).find((x) => x.id === id), k = numberingIndex(ops, id);
  return !it ? null : k >= 0 ? k : { f: it.levelFormats.slice(0, 7), n: it.numberFormats.slice(0, 7) };
}
const shapeOf = (k) => (typeof k === 'object' ? k : NUMBERINGS[k]);
export const createNumbering = (ops, k, start = 1) => ops.doc.createNumbering(JSON.stringify({ levelFormats: shapeOf(k).f, numberFormats: [...shapeOf(k).n, 0, 0, 0], startNumber: start }));
export const isKind = (ops, id, k) => { const now = numberingKind(ops, id); return typeof k === 'object' ? !!now && typeof now === 'object' && JSON.stringify([now.f, now.n]) === JSON.stringify([k.f, k.n]) : now === k; };
/** 번호 모양을 문서에 만든다. k: NUMBERINGS의 번호나 { f, n }. 같은 꼴이 있으면 가장 나중 것을 써서 번호가 이어진다. fresh면 늘 새로 만든다 */
export function numberingId(ops, k, fresh = false, start = 1) {
  if (!fresh) {
    const same = (parse(ops.doc.getNumberingList()) || []).filter((x) => isKind(ops, x.id, k) && x.id > 1);
    if (same.length) return same[same.length - 1].id;
  }
  return createNumbering(ops, k, start);
}
/** a~b 문단에 머리를 입힌다. head: { type, id } — type이 None이면 뗀다. 수준은 그대로 둔다 */
export function setHead(ops, a, b, head) {
  for (const q of paras(a, b)) {
    const now = headOf(ops, q);
    ops.applyPara(q, q, head.type === 'None' ? { headType: 'None', numberingId: 0, paraLevel: 0 } : { headType: head.type, numberingId: head.id, paraLevel: now.type === 'None' ? 0 : now.level });
  }
}
/** 한 수준 아래로(1)·위로(-1). 머리가 없는 문단은 두고 간다. 바꾼 문단 수 */
export function stepLevel(ops, a, b, d) {
  let n = 0;
  for (const q of paras(a, b)) {
    const h = headOf(ops, q), to = Math.max(0, Math.min(6, h.level + d));
    if (h.type === 'None' || to === h.level) continue;
    ops.applyPara(q, q, { headType: h.type, numberingId: h.id, paraLevel: to }); n++;
  }
  return n;
}
/** p 앞쪽에 나온 번호 목록들의 번호(가까운 것부터, 같은 것은 한 번) */
export function listsBefore(ops, p) {
  const out = [];
  for (let k = p.para - 1; k >= 0; k--) { const h = headOf(ops, at(p, k, 0)); if (h.type === 'Number' && !out.includes(h.id)) out.push(h.id); }
  return out;
}
/** p부터 뒤로 같은 번호 목록에 든 문단들을 다른 목록 id로 옮긴다. 파일에는 '몇 번부터'가 문단이 아니라 목록에 적힌다 */
export function changeList(ops, p, id) {
  const old = headOf(ops, p);
  if (old.type !== 'Number' || old.id === id) return;
  for (let k = p.para, n = ops.paraCount(p); k < n; k++) { const q = at(p, k, 0), h = headOf(ops, q); if (h.type === 'Number' && h.id === old.id) ops.applyPara(q, q, { headType: 'Number', numberingId: id, paraLevel: h.level }); }
}
function* paras(a, b) {
  if (cmp(a, b) > 0) [a, b] = [b, a];
  const last = b.para > a.para && b.off === 0 ? b.para - 1 : b.para;
  for (let k = a.para; k <= last; k++) yield at(a, k, 0);
}

// ---------------- 문단 첫 글자 장식 ----------------
const CAPS = { 2: 'DoubleLine', 3: 'TripleLine', margin: 'Margin' };
const bgr = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n & 255) << 16) | (n & 0xff00) | (n >> 16); };
const inCap = (sec, para, ctrl) => ({ sec, para: 0, off: 0, cell: { ppi: para, path: [{ controlIndex: ctrl, cellIndex: 0, cellParaIndex: 0 }] } });
/** 이 문단의 첫 글자 장식 { ctrl, shape: 2|3|'margin', props, char } | null */
export function dropCap(ops, p) {
  const n = parse(ops.doc.getControlTextPositions(p.sec, p.para)).length;
  for (let ctrl = 0; ctrl < n; ctrl++) {
    let props; try { props = parse(ops.doc.getShapeProperties(p.sec, p.para, ctrl)); } catch { continue; }
    const shape = Object.keys(CAPS).find((k) => CAPS[k] === props.dropCapStyle);
    if (shape) { const q = inCap(p.sec, p.para, ctrl); return { ctrl, shape: shape === 'margin' ? shape : Number(shape), props, char: ops.text(q), font: ops.charProps(q)?.fontFamily }; }
  }
  return null;
}
/** 장식을 떼고 글자를 문단 앞에 돌려 놓는다 */
export function removeDropCap(ops, p) {
  const cap = dropCap(ops, p);
  if (!cap) return false;
  ops.doc.deleteShapeControl(p.sec, p.para, cap.ctrl);
  ops.replaceShort(at(p, p.para, 0), 0, cap.char);
  return true;
}
/** o: { shape: 2 | 3 | 'margin', font, line: { type, width(HWPUNIT), color } | null, fill: 색 | '', gap: HWPUNIT } */
export function setDropCap(ops, p, o) {
  removeDropCap(ops, p);
  const head = at(p, p.para, 0), char = [...ops.text(head)][0];
  if (!char || /\s|\uFFFC/.test(char)) throw new Error('문단이 글자로 시작해야 합니다');
  const c = ops.charProps(head), q = ops.paraProps(head), lines = o.shape === 2 ? 2 : 3;
  const pitch = q.lineSpacingType === 'Percent' ? (c.fontSize * q.lineSpacing) / 100 : Math.max(c.fontSize, q.lineSpacing || 0);
  const size = Math.round(pitch * (lines - 1) + c.fontSize); // 첫 줄 글자 위에서 끝 줄 글자 아래까지
  const s = addShape(ops, head, 'textbox', Math.round(size * (/[\u1100-\uD7A3\u3000-\u9FFF\uFF00-\uFF60]/.test(char) ? 1 : 0.72)), size);
  // '여백'은 문단 왼쪽 밖에 놓는다. 종이 왼쪽에서 잰다
  const out = o.shape === 'margin', wide = parse(ops.doc.getShapeProperties(s.sec, s.para, s.ctrl)).width;
  const away = out ? Math.max(0, Math.round((ops.rect(head)?.x ?? 0) * 75) - wide - o.gap) : 0;
  ops.doc.setShapeProperties(s.sec, s.para, s.ctrl, JSON.stringify({ dropCapStyle: CAPS[o.shape], treatAsChar: false, textWrap: 'Square', horzRelTo: out ? 'Paper' : 'Column', vertRelTo: 'Para', horzAlign: 'Left', vertAlign: 'Top', horzOffset: away, vertOffset: 0,
    outerMarginLeft: 0, outerMarginTop: 0, outerMarginBottom: 0, outerMarginRight: o.gap, tbMarginLeft: 0, tbMarginRight: 0, tbMarginTop: 0, tbMarginBottom: 0, tbVerticalAlign: 'Center',
    lineType: o.line ? o.line.type : 0, borderWidth: o.line ? o.line.width : 0, borderColor: o.line ? bgr(o.line.color) : 0, ...(o.fill ? { fillType: 'solid', fillBgColor: bgr(o.fill) } : { fillType: 'none' }) }));
  ops.replaceShort(head, char.length, '');
  const inside = inCap(s.sec, s.para, s.ctrl), end = ops.insert(inside, char);
  ops.applyChar(inside, end, { ...pick(c), fontSize: size, fontName: o.font || c.fontFamily });
  ops.applyPara(inside, inside, { alignment: 'center', lineSpacing: 100, lineSpacingType: 'Percent', indent: 0, marginLeft: 0, marginRight: 0, spacingBefore: 0, spacingAfter: 0 });
  return head;
}
const pick = (c) => ({ bold: !!c.bold, italic: !!c.italic, textColor: c.textColor || '#000000' });

// ---------------- 스타일 ----------------
export function styleDetail(ops, id) { const d = parse(ops.doc.getStyleDetail(id)); return d && { ...d, paraProps: fromEnginePara(d.paraProps) }; }
/** 스타일의 글꼴 이름을 번호로 푼다. 엔진의 updateStyleShapes는 이름을 읽지 않는다 */
const withFont = (ops, char) => { const { fontName, ...rest } = char || {}; return fontName ? ops.expandLangs({ ...rest, langs: { fontNames: Array(7).fill(fontName) } }, {}) : rest; };
/** 새 스타일. char·para: 바꿀 모양(없으면 바탕글). 새 번호 */
export function createStyle(ops, { name, englishName = '', next = null }, char, para) {
  const id = ops.doc.createStyle(JSON.stringify({ name, englishName, type: 0, nextStyleId: next ?? 0 }));
  if (id < 0) throw new Error('스타일을 만들지 못했습니다');
  if (next == null) ops.doc.updateStyle(id, JSON.stringify({ name, englishName, nextStyleId: id }));
  ops.doc.updateStyleShapes(id, JSON.stringify(withFont(ops, char)), JSON.stringify(toEnginePara(para || {})));
  return id;
}
export function changeStyle(ops, id, { name, englishName, next }, char, para) {
  ops.doc.updateStyle(id, JSON.stringify({ name, englishName, nextStyleId: next ?? id }));
  if (char || para) ops.doc.updateStyleShapes(id, JSON.stringify(withFont(ops, char)), JSON.stringify(toEnginePara(para || {})));
}
export const deleteStyle = (ops, id) => { if (!ops.doc.deleteStyle(id)) throw new Error('지울 수 없는 스타일입니다'); };

// ---------------- 문자열 ↔ 표 ----------------
/** 한 줄을 칸으로 가른다. by: 'auto' | 'tab' | 'comma' | 'space' | 'text'(with를 구분 글자로) */
export function splitCells(line, { by = 'auto', with: mark = '', keep = false } = {}) {
  const re = { auto: /\t| {3,}/g, tab: /\t/g, comma: /,/g, space: / {3,}/g }[by] || (mark ? new RegExp(mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : null);
  if (!re) return [[0, line.length]];
  const out = []; let from = 0;
  for (const m of line.matchAll(re)) { out.push([from, m.index + (keep ? m[0].length : 0)]); from = m.index + m[0].length; }
  out.push([from, line.length]);
  return out;
}
/** 고른 문단들을 표로 바꾼다. 글자 모양은 칸마다 처음 글자의 것을 따른다. 첫 칸 자리 */
export const textToTable = (ops, ...rest) => ops.raw(() => toTable(ops, ...rest)); // 변경 기록에는 남지 않는다
function toTable(ops, a, b, how) {
  if (cmp(a, b) > 0) [a, b] = [b, a];
  const last = b.para > a.para && b.off === 0 ? b.para - 1 : b.para, rows = [];
  for (let k = a.para; k <= last; k++) {
    const q = at(a, k, 0), t = ops.text(q);
    if (t.includes('\uFFFC')) throw new Error('표나 그림이 든 문단은 표로 바꿀 수 없습니다');
    rows.push(splitCells(t, how).map(([s, e]) => { const raw = t.slice(s, e), cut = how.by === 'comma' || how.by === 'auto' ? raw.trim() : raw; return { text: cut, shape: e > s ? ops.charShape(at(q, k, s + Math.max(0, raw.indexOf(cut)))) : null, align: ops.paraProps(q)?.alignment }; }));
  }
  while (rows.length > 1 && rows[rows.length - 1].length === 1 && !rows[rows.length - 1][0].text) rows.pop();
  const cols = Math.max(...rows.map((r) => r.length));
  if (rows.length > 512 || cols > 63) throw new Error('줄은 512개, 칸은 63개까지 만들 수 있습니다');
  const start = ops.deleteRange(at(a, a.para, 0), at(a, last, ops.len(at(a, last, 0))));
  const first = ops.table(start, rows.length, cols);
  if (!first) throw new Error('표를 넣을 수 없는 자리입니다');
  // 표를 넣으면 뒤에 빈 문단이 하나 생긴다. 고른 글 뒤에 다른 문단이 있으면 지운다
  const rest = start.cell ? null : at(start, first.cell.ppi + 1, 0);
  if (rest && rest.para + 1 < ops.paraCount(rest) && !ops.len(rest)) ops.deleteRange(rest, at(rest, rest.para + 1, 0));
  rows.forEach((r, i) => r.forEach((c, j) => {
    if (!c.text) return;
    const q = ops.cellStart(first, i * cols + j), e = ops.insert(q, c.text);
    if (c.shape) ops.applyCharShape(q, e, c.shape);
  }));
  return first;
}
/** 커서가 든 표를 글로 바꾼다. mark: 칸 사이에 넣을 글자. t: 표 다루는 것(TableOps). 글의 처음 자리 */
export const tableToText = (ops, ...rest) => ops.raw(() => toText(ops, ...rest));
function toText(ops, t, p, mark) {
  const dims = ops.tableDims(p), lines = [];
  for (let r = 0; r < dims.rowCount; r++) {
    const row = t.cells(p).filter((c) => c.row === r).sort((x, y) => x.col - y.col);
    lines.push(row.map((c) => t.text(p, c.cellIdx)).join(mark));
  }
  const text = lines.join('\n');
  if (text.includes('\uFFFC')) throw new Error('그림이나 표가 든 칸이 있어 글로 바꿀 수 없습니다');
  const at0 = p.cell.path.length === 1 ? { sec: p.sec, para: p.cell.ppi, off: ops.objectOffset(p.sec, p.cell.ppi, p.cell.path[0].controlIndex), cell: null } : null;
  const back = t.deleteTable(p), q = at0 || back;
  const start = at(q, q.para, Math.min(q.off, ops.len(q)));
  ops.insert(start, text);
  return start;
}
