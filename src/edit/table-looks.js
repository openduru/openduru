// 표마당: 표의 선·배경·글자를 한꺼번에 갈아입힌다. 모양은 우리가 지은 것이고, 화면(DOM)을 모른다.
const line = (color, width = 1, type = 1) => ({ type, width, color });
const NONE = line('#000000', 1, 0);
// 굵기 번호: 1 = 0.12mm, 6 = 0.4mm, 8 = 0.6mm
// head·side·total: [배경, 글자], band: 줄무늬 배경. out 바깥선, top·bottom 위아래 끝선, h·v 안쪽 가로·세로선, under 제목 줄 아래, over 합계 줄 위
const grid = (color) => ({ out: line(color), h: line(color), v: line(color) });
const rows = (strong, soft) => ({ out: NONE, top: line(strong, 6), bottom: line(strong, 6), h: line(soft), v: NONE, under: line(strong, 6), over: line(strong) });
export const LOOKS = [
  { id: 'plain', name: '처음 모양', ...grid('#000000') },
  { id: 'gray', name: '회색 제목', head: ['#e9ecef', '#212529'], side: ['#f8f9fa', '#212529'], total: ['#f1f3f5', '#212529'], band: '#f8f9fa', ...grid('#868e96') },
  { id: 'teal', name: '청록 제목', head: ['#0f766e', '#ffffff'], side: ['#e6f4f2', '#134e4a'], total: ['#ccebe7', '#134e4a'], band: '#f1f9f8', ...grid('#99c9c4') },
  { id: 'navy', name: '남색 제목', head: ['#1e3a5f', '#ffffff'], side: ['#e8eef5', '#1e3a5f'], total: ['#d3deeb', '#1e3a5f'], band: '#f3f6fa', ...grid('#a3b5ca') },
  { id: 'orange', name: '귤색 제목', head: ['#c2540a', '#ffffff'], side: ['#fdf0e6', '#7c3407'], total: ['#fadfc9', '#7c3407'], band: '#fef8f3', ...grid('#e2b796') },
  { id: 'ink', name: '먹색 제목', head: ['#343a40', '#ffffff'], side: ['#eceef0', '#212529'], total: ['#dde0e3', '#212529'], band: '#f6f7f8', ...grid('#adb5bd') },
  { id: 'three', name: '가로줄 셋', head: [null, '#000000'], side: [null, '#000000'], total: [null, '#000000'], ...rows('#000000', '#000000'), h: NONE, band: '#f4f4f4' },
  { id: 'rows', name: '가로줄만', head: ['#eef1f4', '#212529'], side: [null, '#212529'], total: ['#eef1f4', '#212529'], band: '#f8f9fb', ...rows('#495057', '#ced4da') },
  { id: 'rows-blue', name: '파란 가로줄', head: ['#e3edf9', '#1c4a80'], side: [null, '#1c4a80'], total: ['#e3edf9', '#1c4a80'], band: '#f5f9fe', ...rows('#2f6db5', '#bfd4ec') },
  { id: 'rows-green', name: '초록 가로줄', head: ['#e4f2e5', '#22592a'], side: [null, '#22592a'], total: ['#e4f2e5', '#22592a'], band: '#f5fbf5', ...rows('#3d8b48', '#c3dfc6') },
  { id: 'soft', name: '흰 줄', head: ['#5b7083', '#ffffff'], side: ['#d5dde4', '#2b3a47'], total: ['#bcc8d2', '#2b3a47'], fill: '#f0f3f6', band: '#e3e9ee', ...grid('#ffffff'), v: line('#ffffff', 6), h: line('#ffffff', 6) },
  { id: 'frame', name: '굵은 테두리', head: ['#f1f3f5', '#212529'], side: ['#f8f9fa', '#212529'], total: ['#f1f3f5', '#212529'], band: '#fafbfc', out: line('#212529', 8), h: line('#868e96'), v: line('#868e96'), under: line('#212529', 6), over: line('#212529', 6) },
];
/** 처음에 켜 두는 것 */
export const PARTS = { head: true, side: false, total: false, band: false };

/** 칸 하나가 입을 것. c: { row, col, rowSpan, colSpan }, R×C 표 → { fill, color, bold, left, right, top, bottom } */
export function dress(look, parts, c, R, C) {
  const end = c.row + c.rowSpan, right = c.col + c.colSpan;
  const part = parts.head && c.row === 0 ? 'head' : parts.total && end === R && R > 1 ? 'total' : parts.side && c.col === 0 ? 'side' : '';
  const banded = parts.band && (c.row - (parts.head ? 1 : 0)) % 2 === 1;
  const h = (r) => (r === 0 ? look.top || look.out : r === R ? look.bottom || look.out : (parts.head && r === 1 && look.under) || (parts.total && r === R - 1 && look.over) || look.h);
  const v = (k) => (k === 0 || k === C ? look.out : look.v);
  return { fill: (part && look[part]?.[0]) || (banded && look.band) || look.fill || null, color: (part && look[part]?.[1]) || '#000000', bold: !!look[part], top: h(c.row), bottom: h(end), left: v(c.col), right: v(right) };
}
/** 지금 표에서 모양을 뽑는다. 줄무늬가 있으면 둘째·셋째 줄 배경이 다르다 → { look, parts } */
export function take(t, p) {
  const { rowCount: R, colCount: C } = t.ops.tableDims(p), cells = t.cells(p), at = (r, c) => cells.find((x) => x.row <= r && r < x.row + x.rowSpan && x.col <= c && c < x.col + x.colSpan);
  const props = (r, c) => t.props(p, at(r, c).cellIdx), edge = (b) => (b && b.type ? line(b.color, b.width, b.type) : NONE);
  const paint = (r, c) => { const x = props(r, c), k = t.ops.charProps(t.content(p, at(r, c).cellIdx)[0]) || {}; return { fill: x.fillType === 'solid' ? x.fillColor : null, color: k.textColor || '#000000', bold: !!k.bold }; };
  const mid = Math.min(1, R - 1), last = Math.min(1, C - 1), body = paint(Math.min(2, R - 1), last), other = paint(mid, last);
  const unlike = (a) => a.fill !== body.fill && a.fill !== other.fill || a.color !== body.color || a.bold !== body.bold, set = (a) => [a.fill, a.color];
  const head = paint(0, last), side = paint(mid, 0), total = paint(R - 1, last), parts = { head: R > 1 && unlike(head), side: C > 1 && unlike(side), total: R > 2 && unlike(total), band: R > 3 && other.fill !== body.fill };
  const inner = R > 3 ? edge(props(1, 0).borderBottom) : R > 1 ? edge(props(0, 0).borderBottom) : edge(props(0, 0).borderTop);
  const look = { out: edge(props(0, 0).borderLeft), top: edge(props(0, 0).borderTop), bottom: edge(props(R - 1, 0).borderBottom), h: inner, v: C > 1 ? edge(props(mid, 0).borderRight) : NONE, under: R > 1 ? edge(props(0, 0).borderBottom) : inner, over: R > 2 ? edge(props(R - 1, 0).borderTop) : inner };
  if (parts.head) look.head = set(head);
  if (parts.side) look.side = set(side);
  if (parts.total) look.total = set(total);
  // 줄무늬는 제목 줄 아래 둘째 줄부터 하나 건너 칠한다
  const base = parts.head ? other : body;
  if (parts.band) look.band = (parts.head ? body : other).fill || '#ffffff';
  if (base.fill) look.fill = base.fill;
  return { look, parts };
}
const KEY = 'openduru-table-looks';
/** 내가 담은 모양들 */
export const mine = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((l) => l?.id && l.name && l.out && l.h && l.v) : []; } catch { return []; } };
export const keep = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };

/** 표 전체에 입힌다. text가 거짓이면 글자는 그대로 둔다 */
export function wear(t, p, look, parts, text = true) {
  const { rowCount: R, colCount: C } = t.ops.tableDims(p);
  for (const c of t.cells(p)) {
    const w = dress(look, parts, c, R, C);
    t.setProps(p, { cells: [c] }, { borderLeft: w.left, borderRight: w.right, borderTop: w.top, borderBottom: w.bottom, ...(w.fill ? { fillType: 'solid', fillColor: w.fill, patternColor: '#000000', patternType: -1 } : { fillType: 'none' }) });
    const [a, b] = t.content(p, c.cellIdx);
    // 글자는 그대로 두기로 했어도, 어두운 배경이 없어진 칸의 흰 글자는 읽을 수 있게 되돌린다
    if (text) t.ops.applyChar(a, b, { textColor: w.color, bold: w.bold });
    else if (t.ops.charProps(a)?.textColor === '#ffffff' && w.color !== '#ffffff') t.ops.applyChar(a, b, { textColor: w.color });
    else if (w.color === '#ffffff') t.ops.applyChar(a, b, { textColor: w.color });
  }
}
