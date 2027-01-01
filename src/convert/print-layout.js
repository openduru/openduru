// 오픈두루 자체 변환 ①: "인쇄"로 PDF 만들기 (글자가 살아 있는 PDF)
//
// rhwp가 그린 쪽 SVG를 화면 밖 #od-print-root에 쪽 크기(mm) 그대로 놓고, @media print에서 그것만 인쇄한다.
// - 윈도우 앱: WebView2 PrintToPdf로 대화상자 없이 파일에 바로 저장(여러 파일 일괄·합치기에 씀)
// - 어디서나: window.print() → 인쇄 대화상자에서 "PDF로 저장"/"Microsoft Print to PDF"
// 글꼴은 이 PC에 설치된 글꼴을 쓴다. 한컴오피스가 깔린 PC면 함초롬·HY 글꼴이 그대로 쓰이고,
// 없으면 rhwp가 SVG에 적어 둔 대체 글꼴 목록(맑은 고딕, Noto Sans KR …)에서 있는 것이 쓰인다.
// 사용자가 오픈두루에 불러온 글꼴(FontFace)도 이 방식에서는 쓰인다.
//
// adapter: { pageCount(), pageSize(i) → {width,height} (96dpi px), renderPage(i, el) }

import { PDFDocument, PDFName } from 'pdf-lib';
export const PX_TO_MM = 25.4 / 96;
const ROOT_ID = 'od-print-root';
const STYLE_ID = 'od-print-style';
// 맥 앱: 인쇄 창이 앱을 막지 않고 떠 있다가 '인쇄'·'PDF로 저장'을 누를 때 그린다. 그때까지 인쇄할 쪽을 남겨 둔다
const MAC_APP = !!globalThis.__TAURI_INTERNALS__ && /Mac/.test(globalThis.navigator?.platform || '');

/** 쪽 크기(mm, 소수 첫째 자리) */
export function pageSizesMm(adapter) {
  const out = [];
  for (let i = 0; i < adapter.pageCount(); i++) {
    const { width, height } = adapter.pageSize(i);
    out.push({ w: Math.round(width * PX_TO_MM * 10) / 10, h: Math.round(height * PX_TO_MM * 10) / 10 });
  }
  return out;
}

/** 크기가 같은 쪽이 이어지는 구간으로 나눈다(바로 PDF 저장은 구간마다 한 번 인쇄한다). */
export function sizeRuns(sizes, tol = 0.5) {
  const runs = [];
  sizes.forEach((s, i) => {
    const last = runs[runs.length - 1];
    if (last && Math.abs(last.w - s.w) <= tol && Math.abs(last.h - s.h) <= tol) last.to = i + 1;
    else runs.push({ from: i, to: i + 1, w: s.w, h: s.h });
  });
  return runs;
}

/** 인쇄용 CSS. sizes가 여러 가지면 이름 붙은 @page로 쪽마다 크기를 준다(인쇄 대화상자용). */
export function printCss(sizes) {
  const distinct = [];
  for (const s of sizes) if (!distinct.some((d) => d.w === s.w && d.h === s.h)) distinct.push(s);
  const named = distinct
    .map((d, k) => `@page odsz${k} { size: ${d.w}mm ${d.h}mm; margin: 0; }\n#${ROOT_ID} .od-print-page[data-sz="${k}"] { page: odsz${k}; }`)
    .join('\n');
  const first = distinct[0] || { w: 210, h: 297 };
  return `
@page { size: ${first.w}mm ${first.h}mm; margin: 0; }
${named}
@media screen { #${ROOT_ID} { position: fixed; left: -100000px; top: 0; } }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
  body > *:not(#${ROOT_ID}) { display: none !important; }
  #${ROOT_ID} { position: static; }
}
#${ROOT_ID} .od-print-page { position: relative; overflow: hidden; background: #fff; break-after: page; page-break-after: always; break-inside: avoid; }
#${ROOT_ID} .od-print-page:last-child { break-after: auto; page-break-after: auto; }
#${ROOT_ID} .od-print-page > svg { display: block; width: 100%; height: 100%;
  /* 글꼴을 적지 않은 글자(보이지 않는 점 등)가 앱 글꼴(Pretendard)을 물려받으면 PDF에 큰 Type 3 글꼴로 박힌다 */
  font-family: "Malgun Gothic", "맑은 고딕", sans-serif; }
#${ROOT_ID} mark.hit { display: none !important; }
`;
}

/** 쪽 from..to를 인쇄용으로 놓는다. 다 그린 뒤(글꼴·그림 준비 뒤) 돌려준다. 다 쓰면 unmountPrintRoot(). */
export async function mountPrintRoot(adapter, { from = 0, to = adapter.pageCount(), doc = document } = {}) {
  unmountPrintRoot(doc);
  const sizes = pageSizesMm(adapter).slice(from, to);
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = printCss(sizes);
  doc.head.appendChild(style);
  const root = doc.createElement('div');
  root.id = ROOT_ID;
  const distinct = [];
  for (let i = from; i < to; i++) {
    const s = sizes[i - from];
    let k = distinct.findIndex((d) => d.w === s.w && d.h === s.h);
    if (k < 0) { distinct.push(s); k = distinct.length - 1; }
    const el = doc.createElement('div');
    el.className = 'od-print-page';
    el.dataset.sz = String(k);
    el.style.width = `${s.w}mm`;
    // 쪽 상자를 용지보다 아주 조금(0.05mm) 낮게: 반올림으로 넘쳐 빈 쪽이 하나 더 생기는 것을 막는다
    el.style.height = `calc(${s.h}mm - 0.05mm)`;
    root.appendChild(el);
    await adapter.renderPage(i, el);
  }
  doc.body.appendChild(root);
  await waitForPaint(root, doc);
  return root;
}

export function unmountPrintRoot(doc = document) {
  doc.getElementById(ROOT_ID)?.remove();
  doc.getElementById(STYLE_ID)?.remove();
}

async function waitForPaint(root, doc) {
  const imgs = [...root.querySelectorAll('image')];
  await Promise.all(imgs.map((im) => (im.decode ? im.decode().catch(() => {}) : null)));
  if (doc.fonts && doc.fonts.ready) await doc.fonts.ready;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

/** 그림 화질 '표준': 쪽에 놓인 크기 기준 300ppi로 줄이고, 투명 없는 그림은 JPEG(80%)로 다시 담는다(더 작아질 때만). null이면 원본 그대로 */
export const IMAGES_STANDARD = { ppi: 300, quality: 0.8 };

/**
 * PDF로 찍기 전에 쪽 안 그림을 "쪽에 놓인 크기 × ppi"로 줄인다. 한글도 PDF를 만들 때 그림을 줄이고 JPEG로 다시 담는다.
 * 브라우저 인쇄(WebView2)는 원본 그림을 그대로(PNG·BMP는 무손실로) 넣어 PDF가 한글보다 몇 배 커진다. 화면 보기는 그대로 둔다.
 */
export async function fitImagesForPrint(root, { ppi = 300, quality = 0.85 } = {}, cache = new Map()) {
  const els = [...root.querySelectorAll('image')];
  for (const el of els) {
    const href = el.getAttribute('href') || el.getAttribute('xlink:href') || '';
    if (!href || href.length < 40000) continue; // 작은 그림(약 30KB 미만)은 그대로
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const tw = Math.max(1, Math.ceil((box.width / 96) * ppi)), th = Math.max(1, Math.ceil((box.height / 96) * ppi));
    const key = `${href.length}:${href.slice(-64)}:${tw}x${th}`;
    let out = cache.get(key);
    if (out === undefined) {
      out = null;
      try {
        const img = new Image();
        img.src = href;
        await img.decode();
        const nw = img.naturalWidth, nh = img.naturalHeight;
        const scale = Math.min(1, Math.max(tw / nw, th / nh));
        const w = Math.max(1, Math.round(nw * scale)), h = Math.max(1, Math.round(nh * scale));
        const isJpeg = /^data:image\/jpe?g/i.test(href);
        {
          const c = ownerDoc(root).createElement('canvas');
          c.width = w; c.height = h;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, w, h);
          const alpha = !isJpeg && hasAlpha(g, w, h);
          if (!alpha) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
          const url = c.toDataURL(alpha ? 'image/png' : 'image/jpeg', quality);
          if (url.length < href.length * 0.9) out = url;
          c.width = c.height = 0;
        }
      } catch { out = null; }
      cache.set(key, out);
    }
    if (out) {
      if (el.hasAttribute('href')) el.setAttribute('href', out);
      else el.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', out);
      // 원래 그림의 비율·자르기는 image 요소의 크기·preserveAspectRatio가 그대로 정한다
      await el.decode?.().catch?.(() => {});
    }
  }
}
const ownerDoc = (el) => el.ownerDocument || document;
const PDFName_StructParents = PDFName.of('StructParents');
function hasAlpha(g, w, h) {
  const step = Math.max(1, Math.floor(Math.max(w, h) / 256));
  const d = g.getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (d[(y * w + x) * 4 + 3] < 250) return true;
  return false;
}

/**
 * 문서 하나를 글자가 살아 있는 PDF로. printRun(wMm, hMm) → Uint8Array 는 지금 놓인 인쇄 화면을 PDF로 찍는 함수
 * (앱: WebView2 PrintToPdf, 시험: 헤드리스 크롬). 쪽 크기가 바뀌는 문서는 구간마다 찍어 합친다.
 */
export async function printAdapterToPdf(adapter, printRun, { merge, doc = document, images = IMAGES_STANDARD, check } = {}) {
  const runs = sizeRuns(pageSizesMm(adapter));
  const parts = [];
  const cache = new Map();
  try {
    for (const r of runs) {
      const root = await mountPrintRoot(adapter, { from: r.from, to: r.to, doc });
      check?.(); if (images) await fitImagesForPrint(root, images, cache);
      check?.(); // 멈췄으면 인쇄로 넘기지 않는다
      parts.push(await trimBlankExtraPages(await printRun(r.w, r.h), r.to - r.from));
    }
  } finally {
    unmountPrintRoot(doc);
  }
  let out;
  if (parts.length === 1) out = parts[0];
  else out = (await merge(parts.map((bytes) => ({ name: '', bytes })), { bookmarks: false })).bytes;
  return compactPdf(out);
}

/**
 * 크로미움 인쇄 PDF에는 SVG 글자 하나하나를 적은 접근성 구조(StructTree)가 들어 있어 PDF가 두 배쯤 커진다(한 문서에 3만여 개).
 * 쪽만 새 PDF로 옮겨 그 구조를 뺀다(그림 화질과 상관없이). 보이는 모양과 복사·검색되는 글은 그대로다.
 */
export async function compactPdf(bytes) {
  try {
    const src = await PDFDocument.load(bytes, { parseSpeed: 1500, updateMetadata: false });
    const dst = await PDFDocument.create({ updateMetadata: false });
    const pages = await dst.copyPages(src, src.getPageIndices());
    for (const p of pages) { p.node.delete(PDFName_StructParents); dst.addPage(p); }
    const title = src.getTitle(); if (title) dst.setTitle(title);
    dst.setProducer('OpenDuru'); dst.setCreator('OpenDuru');
    const out = await dst.save({ objectsPerTick: 1500, useObjectStreams: true });
    return out.length < bytes.length ? out : bytes;
  } catch { return bytes; }
}

/**
 * 인쇄로 만든 PDF가 문서보다 쪽이 많으면(쪽 상자가 넘쳐 생긴 빈 쪽), 내용이 거의 없는 쪽만 지워 맞춘다.
 * 쪽 수가 같으면 그대로 돌려준다. 내용 있는 쪽은 지우지 않는다.
 */
export async function trimBlankExtraPages(bytes, expected) {
  const { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } = await import('pdf-lib');
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { parseSpeed: 1500, ignoreEncryption: true, updateMetadata: false }); } catch { return bytes; }
  let extra = pdf.getPageCount() - expected;
  if (extra <= 0) return bytes;
  // 빈 쪽: 글자(Tj·TJ)도 그림(Do)도 없고 내용이 아주 짧은 쪽
  const blank = (page) => {
    const c = page.node.Contents();
    if (!c) return true;
    const refs = c instanceof PDFArray ? Array.from({ length: c.size() }, (_, i) => c.get(i)) : [c];
    let text = '';
    for (const r of refs) {
      const o = pdf.context.lookup(r);
      if (!(o instanceof PDFRawStream)) return false;
      try { text += new TextDecoder('latin1').decode(decodePDFRawStream(o).decode()); } catch { return false; }
    }
    return text.length < 400 && !/(^|\s)(Tj|TJ|Do|')(\s|$)/.test(text);
  };
  for (let i = pdf.getPageCount() - 1; i >= 0 && extra > 0; i--) {
    if (blank(pdf.getPage(i))) { pdf.removePage(i); extra--; }
  }
  return pdf.save({ objectsPerTick: 1500 });
}

/** 인쇄 대화상자로(어느 플랫폼이든). 사용자가 대상에서 "PDF로 저장"을 고르면 된다. */
export async function printWithDialog(adapter, { win = window } = {}) {
  if (MAC_APP) ['otx-print', 'otx-print-style'].forEach((id) => win.document.getElementById(id)?.remove()); // 남겨 둔 텍스트 탭 인쇄(src/text/view.js)
  await mountPrintRoot(adapter, { doc: win.document });
  const done = new Promise((r) => win.addEventListener('afterprint', r, { once: true }));
  win.print();
  // shortcut: 맥에서는 다음 인쇄 때까지 쪽 그림이 남는다(화면 밖). 메모리가 문제면 인쇄 창이 닫힌 때를 받아 치운다
  if (MAC_APP) return;
  await Promise.race([done, new Promise((r) => setTimeout(r, 1000))]);
  unmountPrintRoot(win.document);
}
