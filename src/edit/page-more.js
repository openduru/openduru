// 쪽 복사하기·지우기, 머리말·꼬리말 마당, 단 너비와 방향, 홀수·짝수 쪽 테두리. 화면(DOM)을 모른다.
import { at } from './doc-ops.js';
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);

// ---------------- 쪽 ----------------
/** 쪽 i의 본문이 시작하는 자리. 앞쪽에서 이어진 문단이면 이 쪽의 첫 글자 */
export function pageStart(ops, i) {
  const r = parse(ops.doc.getPositionOfPage(i)), p = { sec: r.sec, para: r.para, off: 0, cell: null };
  if (i === 0) return p;
  const run = parse(ops.doc.getPageTextLayout(i)).runs.find((x) => x.secIdx === p.sec && x.paraIdx === p.para && x.controlIdx == null && x.parentParaIdx == null);
  if (!run?.charStart) return p;
  for (let off = 0, n = ops.len(p); off <= n; off++) if (ops.plain(at(p, p.para, off)) >= run.charStart) return at(p, p.para, off);
  return p;
}
/** 쪽 i에 든 본문 [처음, 끝]. 표가 쪽에 걸쳤거나 구역이 바뀌면 까닭을 담아 던진다 */
export function pageRange(ops, i) {
  const n = ops.doc.pageCount(), a = pageStart(ops, i), next = i + 1 < n ? pageStart(ops, i + 1) : null, last = ops.doc.getParagraphCount(a.sec) - 1;
  const b = next && next.sec === a.sec ? next : at(a, last, ops.len(at(a, last, 0)));
  if (a.para === b.para && a.off === b.off && next?.sec === a.sec) throw new Error('여러 쪽에 걸친 표나 개체가 있는 쪽은 나눌 수 없습니다');
  const split = (p) => p.off === 0 && p.para > 0 && [i, i + 1].some((k) => k > 0 && k < n && sameHead(ops, k, p));
  if (split(a) || (next && split(b))) throw new Error('여러 쪽에 걸친 표가 있는 쪽은 나눌 수 없습니다');
  return [a, b, next?.sec === a.sec];
}
/** 쪽 k가 p 문단(표)의 이어진 조각으로 시작하는가: 바로 앞쪽도 같은 문단을 담고 있다 */
function sameHead(ops, k, p) {
  if (parse(ops.doc.getPositionOfPage(k)).para !== p.para) return false;
  const on = (c) => c.secIdx === p.sec && c.paraIdx === p.para && c.type === 'table', list = (x) => parse(ops.doc.getPageControlLayout(x)).controls || [];
  return list(k - 1).some(on) && list(k).some(on);
}
/** 쪽을 지운다. 커서가 갈 자리 */
export function deletePage(ops, i) {
  const [a, b, more] = pageRange(ops, i);
  if (!more && a.para > 0 && a.off === 0) { const prev = at(a, a.para - 1, 0); return ops.deleteRange(at(prev, prev.para, ops.len(prev)), b); } // 마지막 쪽이면 앞 문단 끝에서부터 지워 빈 쪽이 남지 않게
  if (more && a.off === 0 && b.off === 0 && b.para > a.para) { // 문단째 지운다: 다음 쪽 첫 문단의 모양과 쪽 나눔이 살아 있게
    const shape = ops.paraProps(b), style = ops.styleAt(b), p = ops.deleteRange(a, b);
    if (style) ops.applyStyle(p, p, style.id);
    if (shape) ops.applyParaShape(p, p, { id: shape.paraShapeId, props: {} });
    return p;
  }
  return ops.deleteRange(a, b);
}
/** 쪽을 바로 뒤에 한 번 더 넣는다. 넣은 쪽의 처음 자리 */
export function copyPage(ops, i) {
  const [a, b, more] = pageRange(ops, i);
  let end = b;
  if (more && b.off === 0 && b.para > a.para) { end = at(b, b.para - 1, 0); end.off = ops.len(end); } // 다음 쪽 첫 문단 앞까지
  ops.copy(a, end);
  ops.doc.insertPageBreak(end.sec, end.para, end.off);
  ops.layoutChanged();
  const p = at(end, end.para + 1, 0);
  if (!ops.pasteInternal(p)) throw new Error('쪽을 복사하지 못했습니다');
  return p;
}

// ---------------- 머리말·꼬리말 마당 ----------------
const PAGE = 1, TOTAL = 2, FILE = 3; // 엔진의 필드 번호
/** [이름, 왼쪽, 가운데, 오른쪽, 선]. 'title'은 창에서 적은 글, 숫자는 저절로 바뀌는 것 */
export const HEADS = [
  ['가운데 쪽 번호', [], ['- ', PAGE, ' -'], [], false], ['오른쪽 쪽 번호', [], [], [PAGE], false], ['쪽/전체 쪽', [], [PAGE, ' / ', TOTAL], [], false],
  ['글과 쪽 번호', ['title'], [], [PAGE], false], ['글과 쪽 번호, 선', ['title'], [], [PAGE], true], ['가운데 글, 선', [], ['title'], [], true],
  ['파일 이름과 쪽 번호', [FILE], [], [PAGE], false], ['파일 이름과 쪽/전체, 선', [FILE], [], [PAGE, ' / ', TOTAL], true],
];
export const headSample = (part, title) => part.map((x) => (x === 'title' ? title || '적은 글' : x === PAGE ? '1' : x === TOTAL ? '9' : x === FILE ? '파일 이름' : x)).join('');
export const usesTitle = (h) => h.slice(1, 4).some((part) => part.includes('title'));
/** 머리말(top)이나 꼬리말을 마당 모양으로 새로 만든다. apply: 0 양쪽, 1 짝수, 2 홀수, room: 글 너비(HU) */
export function wearHead(ops, sec, top, apply, [, left, mid, right, rule], title, room) {
  const { doc } = ops, to = [sec, top, apply];
  if (parse(doc.getHeaderFooter(...to)).exists) doc.deleteHeaderFooter(...to);
  doc.createHeaderFooter(...to);
  let off = 0;
  const text = (t) => { if (t) { doc.insertTextInHeaderFooter(...to, 0, off, t); off += [...t].length; } }, put = (part) => { for (const x of part) if (typeof x === 'number') { doc.insertFieldInHf(...to, 0, off, x); off++; } else text(x === 'title' ? title : x); };
  const one = [left, mid, right].filter((p) => p.length).length === 1;
  put(left); if (!one && mid.length) text('\t'); put(mid); if (!one && right.length) text('\t'); put(right);
  const tabs = one ? [] : [...(mid.length ? [{ position: Math.round(room / 2), type: 2, fill: 0 }] : []), { position: room, type: 1, fill: 0 }];
  const line = { type: 1, width: 1, color: '#000000' }, none = { type: 0, width: 0, color: '#000000' };
  const props = { alignment: one ? (mid.length ? 'center' : right.length ? 'right' : 'left') : 'left', ...(tabs.length ? { tabStops: tabs.map((t) => ({ ...t, position: t.position * 2 })) } : {}), ...(rule ? { borderLeft: none, borderRight: none, borderTop: top ? none : line, borderBottom: top ? line : none, borderSpacing: top ? [0, 0, 0, 142] : [0, 0, 142, 0] } : {}) };
  doc.applyParaFormatInHf(...to, 0, JSON.stringify(props));
  ops.layoutChanged();
}

// ---------------- 구역 ----------------
export function setSection(ops, sec, props, all = false) { for (let s = all ? 0 : sec, n = all ? ops.doc.getSectionCount() : sec + 1; s < n; s++) ops.doc.setSectionDef(s, JSON.stringify({ ...parse(ops.doc.getSectionDef(s)), ...props })); ops.layoutChanged(); }
/** 구역의 글 너비(HU) */
export function roomOf(ops, sec) { const d = parse(ops.doc.getPageDef(sec)); return (d.landscape ? d.height : d.width) - d.marginLeft - d.marginRight - (d.binding === 2 ? 0 : d.marginGutter || 0); }

// ---------------- 단 ----------------
/** 지금 단의 너비와 간격(HU). room: 글 너비 */
export function columnShape(ops, sec, para, room) {
  const s = parse(ops.doc.getColumnShape(sec, para)), hu = (v) => (s.proportional ? Math.round((v * room) / 32768) : v);
  return { direction: s.direction, widths: s.widths.map(hu), gaps: s.gaps.map(hu) };
}
/** widths가 비면 같은 너비 */
export const setColumnShape = (ops, sec, para, { direction = 0, widths = [], gaps = [] }) => { ops.doc.setColumnShape(sec, para, direction, new Uint32Array(widths), new Uint32Array(gaps)); ops.layoutChanged(); };

// ---------------- 홀수·짝수 쪽 테두리 ----------------
/** side: 0 모든 쪽, 1 짝수 쪽, 2 홀수 쪽 */
export const borderOf = (ops, sec, side) => parse(ops.doc.getPageBorderFillOf(sec, side));
export function setBorderOf(ops, sec, props, side, all = false) { for (let s = all ? 0 : sec, n = all ? ops.doc.getSectionCount() : sec + 1; s < n; s++) ops.doc.setPageBorderFillOf(s, JSON.stringify(props), side); }
/** scope가 구역 전체·문서 전체면 단 묶음마다 */
export function setColumnShapes(ops, sec, para, shape, scope) {
  if (scope !== 'sec' && scope !== 'all') { setColumnShape(ops, sec, para, shape); return; }
  for (let s = scope === 'all' ? 0 : sec, last = scope === 'all' ? ops.doc.getSectionCount() - 1 : sec; s <= last; s++) for (let i = 0, n = ops.doc.getParagraphCount(s); i < n; i = parse(ops.doc.getColumnDefAt(s, i)).end) setColumnShape(ops, s, i, shape);
}
