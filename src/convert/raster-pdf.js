// 오픈두루 자체 변환 ②: 이미지 PDF (모든 플랫폼: 윈도우·안드로이드·웹 데모)
//
// 쪽 SVG를 정한 해상도로 그림으로 그려 PDF 쪽에 붙인다. 모양은 화면과 같지만 글자를 고르거나 찾을 수는 없다.
// 글꼴은 이 PC(기기)에 설치된 글꼴만 쓰인다. 브라우저는 SVG를 그림으로 그릴 때 창에 불러온 글꼴(FontFace)을 쓰지 않는다.
//
// 용량: 쪽마다 PNG(RGB)를 넣으면 200dpi A4 한 쪽이 200KB를 넘는다. 대부분의 쪽은 흑백(회색)뿐이라,
// 색이 없는 쪽은 회색 한 채널로, 색이 있는 쪽은 RGB로 압축(Flate)해 넣는다. 회색 쪽은 약 1/3 크기가 된다.
import { PDFDocument, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } from 'pdf-lib';

const PX_TO_PT = 72 / 96;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('쪽 그림을 그리지 못했습니다'));
    img.src = url;
  });
}

/** 그림을 흰 바탕 캔버스에 dpi대로 그린다 */
function drawToCanvas(source, widthPx, heightPx, dpi) {
  const scale = dpi / 96;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(widthPx * scale));
  canvas.height = Math.max(1, Math.round(heightPx * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** 캔버스 픽셀 → { gray, bytes } (색이 없으면 한 채널, 있으면 RGB) */
export function canvasPixels(canvas) {
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  const n = canvas.width * canvas.height;
  let gray = true;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.abs(r - g) > 6 || Math.abs(g - b) > 6 || Math.abs(r - b) > 6) { gray = false; break; }
  }
  const out = new Uint8Array(gray ? n : n * 3);
  for (let i = 0, j = 0; i < data.length; i += 4) {
    if (gray) out[j++] = data[i + 1];
    else { out[j++] = data[i]; out[j++] = data[i + 1]; out[j++] = data[i + 2]; }
  }
  return { gray, bytes: out };
}

/** 압축한 그림 하나로 PDF 쪽 하나를 채운다 */
export function addImagePage(pdf, { gray, bytes }, wPx, hPx, wPt, hPt) {
  const stream = pdf.context.flateStream(bytes, {
    Type: 'XObject', Subtype: 'Image', Width: wPx, Height: hPx,
    ColorSpace: gray ? 'DeviceGray' : 'DeviceRGB', BitsPerComponent: 8,
  });
  const ref = pdf.context.register(stream);
  const page = pdf.addPage([wPt, hPt]);
  const name = page.node.newXObject('Im', ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(wPt, 0, 0, hPt, 0, 0), drawObject(name), popGraphicsState());
  return page;
}

/** SVG 문자열 한 쪽 → 캔버스 */
export async function svgToCanvas(svg, widthPx, heightPx, dpi) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try { return drawToCanvas(await loadImage(url), widthPx, heightPx, dpi); } finally { URL.revokeObjectURL(url); }
}

/**
 * adapter: { pageCount(), pageSize(i), svg(i) } (오픈두루 HwpAdapter)
 * dpi: 150(가벼움) · 200(기본) · 300(인쇄용)
 */
export async function rasterAdapterToPdf(adapter, { dpi = 200, title, onPage, cancelled } = {}) {
  const out = await PDFDocument.create();
  const n = adapter.pageCount();
  for (let i = 0; i < n; i++) {
    if (cancelled && cancelled()) throw new Error('취소됨');
    const { width, height } = adapter.pageSize(i);
    await adapter.ready?.(i);
    const canvas = await svgToCanvas(adapter.svg(i), width, height, dpi);
    addImagePage(out, canvasPixels(canvas), canvas.width, canvas.height, width * PX_TO_PT, height * PX_TO_PT);
    if (onPage) onPage(i + 1, n);
  }
  if (title) out.setTitle(title);
  out.setProducer('OpenDuru');
  return out.save({ objectsPerTick: 1500 });
}

/**
 * 이미 있는 PDF(한글이 만든 PDF)를 이미지 PDF로 바꾼다. pdfjs: pdf.js 모듈.
 * 한글 방식에서 "이미지 PDF"를 고르면 쓴다(한글의 "이미지로 인쇄"는 자동화로 켜지지 않음).
 */
export async function rasterPdfBytes(pdfjs, bytes, { dpi = 200, title, cancelled, onPage } = {}) {
  const src = await pdfjs.getDocument({ data: bytes }).promise;
  const out = await PDFDocument.create();
  try {
    for (let p = 1; p <= src.numPages; p++) {
      if (cancelled && cancelled()) throw new Error('취소됨');
      const page = await src.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      addImagePage(out, canvasPixels(canvas), canvas.width, canvas.height, vp1.width, vp1.height);
      onPage?.(p, src.numPages); // 여기서 오류를 던지면 멈춘다
    }
  } finally { src.loadingTask.destroy(); }
  if (title) out.setTitle(title);
  out.setProducer('OpenDuru');
  return out.save({ objectsPerTick: 1500 });
}
