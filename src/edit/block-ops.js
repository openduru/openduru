// 블록 저장: 빈 문서에 고른 것을 넣은 뒤 다듬는다. 화면(DOM)을 모른다.
import { DocOps, at, cmp } from './doc-ops.js';

/**
 * 본문에서 고른 글(a~b)만 남긴 문서를 만든다(HWPX 바이트). 사본에서 나머지를 지우므로 용지·머리말·바탕쪽·쪽 테두리·스타일이 그대로다.
 * 구역이 여럿이거나 표·글상자 안이면 null(부르는 쪽이 빈 문서에 붙인다)
 */
export function keepRange(HwpDocument, ops, a, b) {
  if (a.cell || b.cell || a.box || b.box || ops.doc.getSectionCount() > 1) return null;
  if (cmp(a, b) > 0) [a, b] = [b, a];
  const d = new HwpDocument(ops.doc.exportHwpx());
  try {
    const o = new DocOps(d), n = d.getParagraphCount(0) - 1;
    if (n + 1 !== ops.doc.getParagraphCount(0) || o.len(a) !== ops.len(a) || o.len(b) !== ops.len(b)) return null; // 저장하며 자리가 달라졌으면 믿지 않는다
    d.beginBatch();
    try { o.deleteRange(b, at(b, n, o.len(at(b, n, 0)))); o.deleteRange(at(a, 0, 0), a); } finally { d.endBatch(); }
    trimBlock(d);
    return d.exportHwpx();
  } finally { d.free(); }
}

/** 넣은 글 뒤에 남은 빈 문단(빈 문서의 것)을 지운다. 표·개체 뒤의 빈 문단은 한글처럼 둔다 */
export function trimBlock(doc, object = false) {
  const ops = new DocOps(doc), sec = doc.getSectionCount() - 1, last = doc.getParagraphCount(sec) - 1, end = { sec, para: last, off: 0, cell: null };
  if (object || last < 1 || ops.len(end)) return;
  const prev = { ...end, para: last - 1 }; prev.off = ops.len(prev);
  ops.deleteRange(prev, end);
}
