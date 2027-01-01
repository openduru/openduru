// 문서에서 쓴 글꼴 세기와 바꾸기
import { walk } from './find-ops.js';
import { at } from './doc-ops.js';

/** 글에 실제로 쓴 글꼴 → 쓴 언어 칸들. 엔진의 글꼴 목록에는 등록만 되고 안 쓴 것도 있다 */
export function fontUse(ops) {
  const out = new Map(), seen = new Set();
  for (const { p } of walk(ops)) {
    const len = ops.len(p);
    if (!len) continue;
    for (const [i] of ops.sameRuns(at(p, p.para, 0), at(p, p.para, len))) {
      const c = ops.charProps(at(p, p.para, i));
      if (!c || seen.has(c.charShapeId)) continue;
      seen.add(c.charShapeId);
      (c.fontFamilies || []).forEach((n, k) => { if (n) out.set(n, (out.get(n) || new Set()).add(k)); });
    }
  }
  return out;
}
/** 문서에서 글꼴 from을 to로 바꾼다. 언어마다 따로 정한 글꼴도 그 칸만 바꾼다. 바꾼 구간 수 */
export function replaceFont(ops, from, to) {
  let n = 0;
  for (const { p } of walk(ops)) {
    const len = ops.len(p);
    if (!len) continue;
    for (const [i, j] of ops.sameRuns(at(p, p.para, 0), at(p, p.para, len))) {
      const names = ops.charProps(at(p, p.para, i))?.fontFamilies || [];
      if (!names.includes(from)) continue;
      const list = Array.from({ length: 7 }, (_, k) => (names[k] === from ? to : null));
      ops.applyChar(at(p, p.para, i), at(p, p.para, j), list.every(Boolean) ? { fontName: to } : { langs: { fontNames: list } });
      n++;
    }
  }
  return n;
}
