// 편집 용지·단·도형처럼 쪽 짜임을 고치는 엔진 쪽 층. 화면(DOM)을 모른다.
import { at } from './doc-ops.js';
import { ARCS } from './draw-path.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);

export const pageDef = (ops, sec) => parse(ops.doc.getPageDef(sec));
export const columnDef = (ops, sec) => parse(ops.doc.getColumnDef(sec));

const mm = (v) => Math.round(v * 7200 / 25.4), around = (top, bottom, side, head, foot = head) => ({ marginTop: mm(top), marginBottom: mm(bottom), marginLeft: mm(side), marginRight: mm(side), marginHeader: mm(head), marginFooter: mm(foot) });
/** 많이 쓰는 쪽 여백(머리말·꼬리말까지) */
export const MARGINS = { normal: around(20, 15, 30, 15), narrow: around(10, 10, 15, 10), wide: around(30, 25, 40, 15) };
export const sameMargins = (d, m) => Object.keys(m).every((k) => Math.abs(d[k] - m[k]) < 30);

/** 편집 용지. props: 바꿀 값(HWPUNIT). all이면 모든 구역. 본문이 남지 않게 되면 고치지 않고 false */
export function setPage(ops, sec, props, all = false) {
  const n = ops.doc.getSectionCount();
  const secs = all ? Array.from({ length: n }, (_, i) => i) : [sec];
  const next = secs.map((s) => [s, { ...pageDef(ops, s), ...props }]);
  if (!next.every(([, d]) => pageFits(d))) return false;
  for (const [s, d] of next) ops.doc.setPageDef(s, JSON.stringify(d));
  return true;
}
/** 줄 격자(HWPUNIT, 0이면 안 씀) */
export const lineGrid = (ops, sec) => parse(ops.doc.getSectionDef(sec)).lineGrid || 0;
export function setLineGrid(ops, sec, v, all = false) {
  for (let s = all ? 0 : sec, n = all ? ops.doc.getSectionCount() : sec + 1; s < n; s++) ops.doc.setSectionDef(s, JSON.stringify({ ...parse(ops.doc.getSectionDef(s)), lineGrid: v }));
}
/** 본문 자리의 높이 */
export const bodyHeight = (d) => (d.landscape ? d.width : d.height) - d.marginTop - d.marginBottom - d.marginHeader - d.marginFooter - (d.binding === 2 ? d.marginGutter : 0);
/** 글이 들어갈 자리가 가로세로 1cm는 남는가 */
export function pageFits(d) {
  const [w, h] = d.landscape ? [d.height, d.width] : [d.width, d.height];
  const side = d.marginLeft + d.marginRight + (d.binding === 2 ? 0 : d.marginGutter), up = d.marginTop + d.marginBottom + d.marginHeader + d.marginFooter + (d.binding === 2 ? d.marginGutter : 0);
  return w - side >= 2835 && h - up >= 2835;
}

/** 문단에 걸린 단 설정. first·end: 같은 단 설정이 이어지는 문단(end는 다음 묶음의 첫 문단), zones: 구역의 묶음 수 */
export function columnsAt(ops, sec, para) {
  const d = parse(ops.doc.getColumnDefAt(sec, para));
  let zones = 0;
  for (let i = 0, n = ops.doc.getParagraphCount(sec); i < n; i = parse(ops.doc.getColumnDefAt(sec, i)).end) zones++;
  return { ...d, zones };
}
/**
 * 단. scope: zone 지금 묶음, here 커서부터, sel 고른 글만, sec 구역 전체, all 문서 전체. from·to: 본문 자리
 * line: { type, width } 구분선(table-ops.js의 번호, 없으면 type 0). 고친 뒤 커서 { sec, para, off }를 돌려준다
 */
export function setColumns(ops, sec, { count, type = 0, spacing = 2268, line = { type: 0, width: 0 }, scope = 'sec' }, from = null, to = null) {
  const put = (s, para, off, v, split) => parse(ops.doc.setColumnDefAt(s, para, off, v.count, v.type, v.spacing, v.count > 1 ? v.line.type : 0, v.line.width, split));
  const v = { count, type, spacing, line };
  if (scope === 'zone') { put(sec, from.para, 0, v, false); return from; }
  if (scope === 'here' || scope === 'sel') {
    if (scope === 'sel') { // 뒤의 글은 전과 같은 단으로 새 묶음을 연다. 뒤부터 해야 앞자리가 밀리지 않는다
      const n = ops.doc.getParagraphCount(sec), end = to.off && to.off >= ops.doc.getParagraphLength(sec, to.para) ? { para: to.para + 1, off: 0 } : to;
      const was = parse(ops.doc.getColumnDefAt(sec, to.para));
      if (end.para < n && end.para < was.end) put(sec, end.para, end.off, { count: was.columnCount, type: was.columnType, spacing: was.spacing, line: { type: was.separatorType, width: was.separatorWidth } }, true);
    }
    const r = put(sec, from.para, from.off, v, true);
    return { ...from, para: r.paraIdx, off: r.charOffset };
  }
  for (let s = scope === 'all' ? 0 : sec, last = scope === 'all' ? ops.doc.getSectionCount() - 1 : sec; s <= last; s++) {
    for (let i = 0, n = ops.doc.getParagraphCount(s); i < n; i = parse(ops.doc.getColumnDefAt(s, i)).end) put(s, i, 0, v, false);
  }
  return from;
}
/** 다단 나누기: 커서부터 같은 단 수로 새 묶음을 연다. 앞 묶음의 단 길이는 고르게 맞춰진다 */
export function splitColumns(ops, p) {
  const d = parse(ops.doc.getColumnDefAt(p.sec, p.para));
  return setColumns(ops, p.sec, { count: d.columnCount, type: d.columnType, spacing: d.spacing, line: { type: d.separatorType, width: d.separatorWidth }, scope: 'here' }, p);
}

/** 단 나누기: 커서 뒤를 다음 단으로 */
export function columnBreak(ops, p) {
  const r = parse(ops.doc.insertColumnBreak(p.sec, p.para, p.off));
  return at(p, r?.paraIdx ?? p.para + 1, r?.charOffset ?? 0);
}

/**
 * 도형을 넣는다. host: 매달 본문 문단 { sec, para }, type: textbox | rectangle | ellipse | line | arc | sector | chord | polygon | curve, w·h: HWPUNIT, flip: 선이 오른쪽 위로 가는가
 * quarter: 호가 볼록한 쪽(draw-path.js), points: 다각형·곡선의 점(HWPUNIT)
 * 종이 왼쪽 위에 놓인다. 놓을 자리로 옮기는 것은 ObjectMove가 한다. 새 개체의 { sec, para, ctrl }
 */
export function addShape(ops, host, type, w, h, flip = false, { quarter = 0, points = null } = {}) {
  const r = parse(ops.doc.createShapeControl(JSON.stringify({ sectionIdx: host.sec, paraIdx: host.para, charOffset: 0, width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)), treatAsChar: false, textWrap: 'InFrontOfText', shapeType: type in ARCS ? 'arc' : type, lineFlipX: false, lineFlipY: flip, ...(type in ARCS && { quarter, arcType: ARCS[type] }), ...(points && { polygonPoints: points }) })));
  if (!r || r.ok === false) throw new Error('도형을 넣지 못했습니다');
  ops.doc.setShapeProperties(host.sec, r.paraIdx, r.controlIdx, JSON.stringify({ horzRelTo: 'Para', vertRelTo: 'Para' }));
  return { sec: host.sec, para: r.paraIdx, ctrl: r.controlIdx, path: null };
}
