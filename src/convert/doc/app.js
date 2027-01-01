// 앱에서 연 문서를 다른 문서 형식으로 바꾼다. 원본은 건드리지 않고 새 파일의 내용만 만든다.
import { convertDoc } from './index.js';

const engine = async () => { const [{ initHwp }, { HwpDocument }, { blankBytes }] = await Promise.all([import('../../hwp-doc.js'), import('@rhwp/core'), import('../../sample-content.js')]); await initHwp(); return { HwpDocument, blank: () => blankBytes(HwpDocument, 'hwpx') }; };

/** 새 HWPX를 엔진이 다시 읽어 저장하게 해, 앱에서 고치고 저장한 문서와 같은 꼴로 만든다 */
async function settle(bytes, to) { const { HwpDocument } = await engine(), d = new HwpDocument(bytes); try { return { bytes: to === 'hwp' ? d.exportHwp() : d.exportHwpx(), pages: d.pageCount() }; } finally { d.free(); } }

/** adapter: 연 문서, kind: 'hwp' | 'word' → { bytes, lost } */
export async function convertOpen(adapter, kind, to, title) {
  const src = kind === 'word' ? await adapter.export('docx') : adapter.finalHwpx(), hwp = to === 'hwp' || to === 'hwpx';
  const r = await convertDoc(src, kind === 'word' ? 'docx' : 'hwpx', hwp ? 'hwpx' : to, { title, blank: async () => (await engine()).blank() });
  if (kind === 'hwp' && adapter.password != null) r.lost.unshift('문서 암호 (새 파일은 암호 없음)');
  if (hwp) Object.assign(r, await settle(r.bytes, to));
  return r;
}

/** PDF → 워드·웹 문서·텍스트. 문단과 표를 되살리는 일은 PDF→HWP와 같다 */
export async function convertPdfTo(pdf, to, { title, pages = null, progress } = {}) {
  const { convertPdf } = await import('../pdf-to-hwp/app.js'), h = await convertPdf(pdf, { format: 'hwpx', pages, progress }), r = await convertDoc(h.bytes, 'hwpx', to, { title });
  return { bytes: r.bytes, pages: h.pages, warnings: [...(h.warnings || []), ...r.lost.map((x) => `빠졌거나 다르게 옮긴 내용: ${x}`)] };
}
