// PDF·워드 인쇄: 쪽마다 그 쪽의 크기 그대로, 저장한 PDF와 같은 모습(표시·양식 값 포함)으로 찍을 그림을 만든다.
import { PdfAdapter } from '../pdf-doc.js';

const DPI = 200, KEEP = 12;
/** 인쇄 창이 쓰는 문서 { pageCount, pageSize, renderPage, dispose } */
export async function printSource(adapter) {
  // 고친 것이 있으면 저장할 때와 똑같이 만들어 그것을 찍는다
  const made = adapter.dirty && !adapter.locked && adapter.build ? await PdfAdapter.open(await adapter.build(), 'print.pdf') : null, a = made || adapter, urls = new Set(), kept = new Map();
  let gone = false;
  const draw = async (i) => {
    const { width, height } = a.pageSize(i), c = document.createElement('canvas');
    await a.renderThumb(i, c, width * Math.min(DPI / 96, 6000 / Math.max(width, height)));
    const blob = await new Promise((r) => { c.toBlob(r, 'image/png'); }); c.width = 0;
    if (!blob) throw new Error(`${i + 1}쪽을 그리지 못했습니다.`);
    const url = URL.createObjectURL(blob); if (gone) URL.revokeObjectURL(url); else urls.add(url);
    return url;
  };
  return {
    pageCount: () => a.pageCount(), pageSize: (i) => a.pageSize(i),
    async renderPage(i, el) {
      if (!kept.has(i)) { kept.set(i, draw(i)); if (kept.size > KEEP) kept.delete(kept.keys().next().value); } // 그린 그림의 주소는 창을 닫을 때 함께 지운다
      const img = new Image(); img.alt = ''; img.style.cssText = 'display:block;width:100%;height:100%';
      try { img.src = await kept.get(i); await img.decode(); } catch (e) { kept.delete(i); throw e; }
      el.appendChild(img);
    },
    dispose() { gone = true; urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); kept.clear(); made?.dispose(); },
  };
}
