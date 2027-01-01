// 문단 띠: 문단 사이에 가로로 넣는 장식 선. 글자처럼 다루는 선 도형 하나로 넣어 글과 함께 움직인다. 화면(DOM)을 모른다.
import { at } from './doc-ops.js';
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
/** 모양: [이름, 선 종류, 굵기(HU), 색, 끝 모양]. 끝 모양: 0 없음, 4 마름모, 5 동그라미, 6 네모 */
export const BANDS = [
  ['가는 선', 1, 34, '#000000', 0], ['굵은 선', 1, 220, '#334155', 0], ['색 띠', 1, 850, '#0f766e', 0], ['점선', 3, 57, '#475569', 0], ['긴 점선', 2, 57, '#475569', 0], ['일점쇄선', 4, 57, '#475569', 0],
  ['두 줄', 8, 200, '#334155', 0], ['동그라미 끝', 1, 85, '#0f766e', 5], ['마름모 끝', 1, 85, '#9a3412', 4], ['네모 끝', 1, 85, '#1e3a5f', 6],
];
const bgr = (hex) => parseInt(hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3), 16);
/** p가 든 문단 아래에 띠를 넣는다. room: 글이 놓이는 너비(HU). 띠 다음 자리 */
export function addBand(ops, p, [, type, width, color, end], room, part = 100) {
  const shape = ops.paraProps(p);
  const q = ops.text(p).length ? ops.split(at(p, p.para, ops.len(p))) : at(p, p.para, 0);
  // 높이가 0인 선은 정품 한글이 그리지 않는다
  const w = Math.max(1000, Math.round((room * part) / 100)), r = parse(ops.doc.createShapeControl(JSON.stringify({ sectionIdx: q.sec, paraIdx: q.para, charOffset: 0, width: w, height: 1, shapeType: 'line', treatAsChar: true, textWrap: 'TopAndBottom' })));
  if (!r?.ok) throw new Error('띠를 넣지 못했습니다');
  ops.doc.setShapeProperties(q.sec, r.paraIdx, r.controlIdx, JSON.stringify({ lineType: type, borderWidth: width, borderColor: bgr(color), arrowStart: end, arrowEnd: end, arrowStartSize: 4, arrowEndSize: 4, description: '문단 띠' }));
  ops.layoutChanged();
  const line = at(q, r.paraIdx, 0);
  ops.applyPara(line, line, { alignment: part < 100 ? 'center' : 'left', indent: 0, marginLeft: 0, marginRight: 0, headType: 'None', numberingId: 0 });
  const next = ops.split(at(q, r.paraIdx, ops.len(line)));
  if (shape) ops.applyParaShape(next, next, { id: shape.paraShapeId, props: { alignment: shape.alignment, indent: shape.indent, marginLeft: shape.marginLeft, marginRight: shape.marginRight } }); // 띠에 준 정렬이 다음 글로 이어지지 않게
  return next;
}
