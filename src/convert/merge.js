// 여러 PDF를 목록 순서대로 한 PDF로 합친다(pdf-lib, MIT). Node 시험에서도 돈다.
// hwp2pdf-plus에 들어온 요청 "여러 한글 파일을 한 개의 PDF로 합치기"를 오픈두루에서 받는 부분.
//
// items: [{ name, bytes: Uint8Array }]
// options:
//   bookmarks  파일마다 책갈피(목차)를 단다. 제목은 확장자를 뺀 파일 이름 (기본 true)
//   duplex     양면 인쇄용: 쪽 수가 홀수인 파일 뒤에 빈 쪽을 넣어 다음 파일이 앞면에서 시작하게 한다 (기본 false)
//   title      PDF 문서 제목
// 돌려주는 값: { bytes, pages: 전체 쪽 수, starts: 파일별 시작 쪽(0부터) }
import { PDFDocument, PDFName, PDFHexString, PDFNull, PDFNumber } from 'pdf-lib';

export function bookmarkTitle(name) {
  return String(name || '').split(/[\\/]/).pop().replace(/\.(hwpx?|odt|pdf)$/i, '') || '문서';
}

export async function mergePdfs(items, { bookmarks = true, duplex = false, title, onProgress } = {}) {
  if (!items.length) throw new Error('합칠 파일이 없습니다');
  const out = await PDFDocument.create();
  const starts = [];
  for (let k = 0; k < items.length; k++) {
    const { name, bytes } = items[k];
    onProgress?.(k / items.length); // 여기서 오류를 던지면 멈춘다
    let src;
    try {
      src = await PDFDocument.load(bytes, { parseSpeed: 1500, ignoreEncryption: true, updateMetadata: false });
    } catch (e) {
      throw new Error(`${bookmarkTitle(name)}: PDF를 읽지 못했습니다 (${e.message})`);
    }
    starts.push(out.getPageCount());
    const copied = await out.copyPages(src, src.getPageIndices());
    for (const p of copied) out.addPage(p);
    const isLast = k === items.length - 1;
    if (duplex && !isLast && copied.length % 2 === 1) {
      const last = copied[copied.length - 1];
      const { width, height } = last.getSize();
      out.addPage([width, height]);
    }
  }
  if (bookmarks) addOutline(out, items.map((it, i) => ({ title: bookmarkTitle(it.name), pageIndex: starts[i] })));
  if (title) out.setTitle(title, { showInWindowTitleBar: true });
  out.setProducer('OpenDuru');
  out.setCreator('OpenDuru');
  return { bytes: await out.save({ objectsPerTick: 1500 }), pages: out.getPageCount(), starts };
}

/** 한 단계짜리 책갈피(목차)를 만든다. entries: [{ title, pageIndex }] */
export function addOutline(doc, entries) {
  if (!entries.length) return;
  const ctx = doc.context;
  const root = ctx.nextRef();
  const refs = entries.map(() => ctx.nextRef());
  entries.forEach((e, i) => {
    const page = doc.getPage(e.pageIndex);
    const map = new Map();
    map.set(PDFName.of('Title'), PDFHexString.fromText(e.title));
    map.set(PDFName.of('Parent'), root);
    map.set(PDFName.of('Dest'), ctx.obj([page.ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]));
    if (i > 0) map.set(PDFName.of('Prev'), refs[i - 1]);
    if (i < refs.length - 1) map.set(PDFName.of('Next'), refs[i + 1]);
    const dict = ctx.obj({});
    for (const [k, v] of map) dict.set(k, v);
    ctx.assign(refs[i], dict);
  });
  const rootDict = ctx.obj({});
  rootDict.set(PDFName.of('Type'), PDFName.of('Outlines'));
  rootDict.set(PDFName.of('First'), refs[0]);
  rootDict.set(PDFName.of('Last'), refs[refs.length - 1]);
  rootDict.set(PDFName.of('Count'), PDFNumber.of(refs.length));
  ctx.assign(root, rootDict);
  doc.catalog.set(PDFName.of('Outlines'), root);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}
