// PDF 쪽 목록으로 새 PDF를 만든다 (pdf-lib만 쓰므로 Node 시험에서도 돌릴 수 있다).
// sources: [Uint8Array], entries: [{ src, page, rot, crop?, marks?, ocr?, edits? }]
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { localBox } from './pdf/marks.js';

/**
 * extra: { forms: { src번호: { 칸 이름: 값 } }, images: Map(이름 → PNG 바이트), font: () => 글꼴 바이트,
 *          like: (갈래) => 비슷한 글꼴 바이트(있는 글을 고칠 때), raster(표시, 네모) => PNG 바이트(글꼴에 없는 글자가 든 글), textWidth(글, 크기) 그 그림의 폭, onWarn(글) }
 *          apart: 고른 쪽만 새 파일로 떼어 낼 때. 책갈피·붙인 파일처럼 문서 전체의 것은 따라가지 않는다
 * 첫 파일은 그 안에서 쪽을 옮기고 빼서 책갈피·양식·링크를 지키고, 다른 파일의 쪽은 옮겨 담는다(양식은 글로 새긴다).
 */
export async function buildPdf(sources, entries, extra = {}) {
  const { forms = {}, images = new Map(), font = null, like = null, raster = null, textWidth = null, onWarn = () => {}, apart = false } = extra;
  const { fillForm, flattenForm, hasForm } = await import('./pdf/forms.js'), used = [...new Set(entries.map((e) => e.src))], home = used.includes(0) ? 0 : used[0], others = new Map();
  const embed = async (doc) => (await import('./pdf/embed-font.js')).embedFont(doc, await font());
  const load = async (s) => {
    const doc = await PDFDocument.load(sources[s], { parseSpeed: 1500, ignoreEncryption: true, updateMetadata: false });
    if (forms[s] && Object.keys(forms[s]).length) await fillForm(doc, forms[s], font && (() => embed(doc)), onWarn);
    return doc;
  };
  const out = apart ? await PDFDocument.create() : await load(home), own = apart ? [] : out.getPages(), pages = [], taken = new Set();
  for (const e of entries) {
    let page = e.src === home && !taken.has(e.page) ? own[e.page] : null; if (page) taken.add(e.page);
    if (!page) {
      if (!others.has(e.src)) { const doc = await load(e.src); if (hasForm(doc)) flattenForm(doc, onWarn); others.set(e.src, doc); } // 옮겨 담으면 양식의 이음이 끊기므로 적힌 값을 글로 새긴다
      [page] = await out.copyPages(others.get(e.src), [e.page]);
    }
    pages.push(page);
  }
  if (apart) pages.forEach((p) => out.addPage(p));
  else if (pages.length !== own.length || pages.some((p, i) => p !== own[i])) {
    try { (await import('./pdf/arrange.js')).arrange(out, pages); } catch (e) { // 쪽 묶음이 깨진 PDF
      console.warn('쪽 옮기기', e); onWarn('이 PDF의 책갈피와 입력 칸은 저장한 파일에 남지 않습니다.');
      return buildPdf(sources, entries, { ...extra, apart: true });
    }
  }
  for (const [i, e] of entries.entries()) {
    const page = pages[i];
    if (e.edits?.length) await (await import('./pdf/retext.js')).applyEdits(out, page, e.edits, { font: like });
    if (e.rot) page.setRotation(degrees(((page.getRotation().angle || 0) + e.rot) % 360));
    if (e.crop) { const [l, b, r, t] = e.crop; page.setCropBox(l, b, r - l, t - b); for (const k of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(PDFName.of(k)); }
  }
  if (entries.some((e) => e.marks?.length || e.ocr?.length)) {
    const { writeMarks, writeHidden, embedPng } = await import('./pdf/save-marks.js'), all = entries.flatMap((e) => e.marks || []), pics = new Map();
    for (const id of new Set(all.map((m) => m.img).filter(Boolean))) pics.set(id, await embedPng(out, images.get(id)));
    const f = all.some((m) => m.type === 'text') || entries.some((e) => e.ocr?.length) ? await embed(out) : null;
    const known = f && new Set(f.getCharacterSet()), odd = (m) => m.type === 'text' && [...m.text].some((c) => c !== '\n' && !known.has(c.codePointAt(0)));
    if (raster) for (const m of all.filter(odd)) { const box = localBox(m, textWidth || ((t, size) => f.widthOfTextAtSize(t, size))); pics.set(m, { ...(await embedPng(out, await raster(m, box), false)), box }); }
    const env = { images: pics, font: f, width: (s, size) => (f ? f.widthOfTextAtSize(s, size) : 0) };
    entries.forEach((e, i) => { if (e.ocr?.length) writeHidden(out, pages[i], e.ocr, f, known); if (e.marks?.length) writeMarks(out, pages[i], e.marks, env); });
  }
  out.setProducer('OpenDuru');
  return out.save({ objectsPerTick: 1500, updateFieldAppearances: false });
}
