// 활동 사진첩: 사진 여러 장을 표에 담은 한글 문서를 만든다. 화면(DOM)을 모른다.
import { DocOps, at } from '../edit/doc-ops.js';
import { stampNew } from '../sample-content.js';

/** 한 쪽에 놓는 꼴: [열, 줄] */
export const LAYOUTS = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 6: [2, 3], 9: [3, 3] };
const HU = 7200 / 25.4; // 1mm

/** 사진을 칸에 맞춘 크기(HWPUNIT). 자르지 않고 비율을 지킨다 */
export function fitIn(w, h, boxW, boxH) { const k = Math.min(boxW / w, boxH / h); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }

/**
 * photos: [{ bytes, ext, w, h, caption }], 결과는 다 쓰고 나서 부른 쪽이 free()한다.
 * title: 첫 쪽 맨 위 제목(없으면 없음), captions: 설명 줄을 둘지, wide: 용지를 가로로
 */
export function buildAlbum(HwpDocument, photos, { title = '', perPage = 4, captions = true, wide = false } = {}) {
  const doc = HwpDocument.createEmpty();
  try {
    doc.createBlankDocument(); stampNew(doc);
    const page = JSON.parse(doc.getPageDef(0)), side = Math.round(15 * HU);
    const next = { ...page, landscape: wide, marginLeft: side, marginRight: side, marginTop: side, marginBottom: side, marginHeader: 0, marginFooter: 0 };
    doc.setPageDef(0, JSON.stringify(next));
    const paperW = wide ? Math.max(page.width, page.height) : Math.min(page.width, page.height), paperH = wide ? Math.min(page.width, page.height) : Math.max(page.width, page.height);
    const ops = new DocOps(doc);
    let [cols, rows] = LAYOUTS[perPage] || LAYOUTS[4]; if (wide && cols !== rows) [cols, rows] = [rows, cols];
    const bodyW = paperW - side * 2 - 600, colW = Math.floor(bodyW / cols), size = cols > 2 ? 900 : 1000;
    // 설명이 길어 줄이 바뀌면 그만큼 칸을 높인다(한글 한 자의 폭은 글자 크기와 같다)
    const linesOf = (t) => Math.min(4, Math.max(1, Math.ceil([...(t || '')].reduce((n, c) => n + (c > '\u1100' ? 1 : 0.6), 0) * size / (colW - 1100))));
    let p = { sec: 0, para: 0, off: 0, cell: null };
    for (let first = 0; first < photos.length; first += cols * rows) {
      const some = photos.slice(first, first + cols * rows), head = !first && title ? title : '';
      if (head) { // 줄을 먼저 나누고 적어야 표에 제목 모양이 옮지 않는다
        const next = JSON.parse(doc.splitParagraph(0, p.para, 0)).paraIdx;
        doc.insertText(0, p.para, 0, head);
        ops.applyChar(at(p, p.para, 0), at(p, p.para, head.length), { fontSize: 2000, bold: true });
        doc.applyParaFormat(0, p.para, JSON.stringify({ alignment: 'center' }));
        p = at(p, next, 0);
      }
      const capH = captions ? Math.round((3 + 5.2 * Math.max(...some.map((f) => linesOf(f.caption)))) * HU) : 0;
      // 표 아래 빈 줄과 위아래 여백까지 한 쪽에 들어가게 높이를 정한다
      const tableH = paperH - side * 2 - Math.round((head ? 16 : 3) * HU) - Math.round(6 * HU), picH = Math.floor(tableH / rows) - capH;
      const lines = Math.ceil(some.length / cols), step = captions ? 2 : 1;
      const rowHeights = Array.from({ length: lines * step }, (_, i) => (i % step ? capH : picH));
      const t = JSON.parse(doc.createTableEx(JSON.stringify({ sectionIdx: 0, paraIdx: p.para, charOffset: 0, rowCount: lines * step, colCount: cols, treatAsChar: true, colWidths: Array(cols).fill(colW), rowHeights })));
      const cell = (i, pic) => ({ sec: 0, para: 0, off: 0, cell: { ppi: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: (Math.floor(i / cols) * step + (pic ? 0 : 1)) * cols + (i % cols), cellParaIndex: 0 }] } });
      for (let i = 0; i < lines * cols; i++) {
        const f = some[i], c = cell(i, true);
        doc.applyParaFormatInCell(0, t.paraIdx, t.controlIdx, c.cell.path[0].cellIndex, 0, JSON.stringify({ alignment: 'center' }));
        if (f) { const [w, h] = fitIn(f.w, f.h, colW - 1200, picH - 700); ops.picture(c, f.bytes, w, h, f.w, f.h, f.ext); }
        if (!captions) continue;
        const k = cell(i, false), text = f?.caption || '';
        if (text) { ops.insert(k, text); ops.applyChar(k, at(k, 0, text.length), { fontSize: size }); }
        doc.applyParaFormatInCell(0, t.paraIdx, t.controlIdx, k.cell.path[0].cellIndex, 0, JSON.stringify({ alignment: 'center' }));
      }
      if (first + cols * rows < photos.length) { const q = ops.pageBreak(at(p, t.paraIdx, ops.len(at(p, t.paraIdx, 0)))); p = at(p, q.para, 0); }
    }
    return doc;
  } catch (e) { doc.free(); throw e; }
}
