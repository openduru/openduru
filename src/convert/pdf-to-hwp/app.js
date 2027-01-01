// 앱에서 PDF → HWP(고치기 쉽게)를 돌린다: pdf.js·캔버스·엔진을 이어 준다.
import { pdfjs } from '../../pdfjs.js';
import { HwpDocument } from '@rhwp/core';
import { initHwp } from '../../hwp-doc.js';
import { blankBytes } from '../../sample-content.js';
import { pdfToHwpx } from './index.js';
import { measurer } from './measure.js';

const blobBytes = async (canvas, type, q) => { const b = await new Promise((r) => canvas.toBlob(r, type, q)); canvas.width = canvas.height = 0; return b && new Uint8Array(await b.arrayBuffer()); };

/** 그림 점들 → 파일. 비치는 곳이 없는 큰 사진은 JPEG, 나머지는 PNG */
async function encode(rgba, w, h, opaque) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, w * h * 4), w, h), 0, 0);
  const photo = opaque && w * h > 60000 && colours(rgba) > 600, ext = photo ? 'jpg' : 'png';
  const bytes = await blobBytes(c, photo ? 'image/jpeg' : 'image/png', 0.92);
  return bytes ? { bytes, ext } : null;
}
function colours(rgba) { const px = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length >> 2), seen = new Set(), step = Math.max(1, Math.floor(px.length / 4000)); for (let i = 0; i < px.length; i += step) seen.add(px[i]); return seen.size; }

/** 쪽의 한 부분을 그림으로. text: 글자도 그릴지 */
async function draw(page, list, b, text, rotation) {
  const { OPS } = pdfjs, skip = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
  const k = Math.min(3, 4000 / Math.max(b.x1 - b.x0, b.y1 - b.y0)), c = document.createElement('canvas');
  c.width = Math.ceil((b.x1 - b.x0) * k); c.height = Math.ceil((b.y1 - b.y0) * k);
  try {
    await page.render({ canvas: null, canvasContext: c.getContext('2d'), viewport: page.getViewport({ scale: k, rotation, offsetX: -b.x0 * k, offsetY: -b.y0 * k }), background: 'rgba(0,0,0,0)', operationsFilter: text ? undefined : (i) => !skip.has(list.fnArray[i]) }).promise;
  } catch { return null; }
  const bytes = await blobBytes(c, 'image/png');
  return bytes ? { bytes, ext: 'png' } : null;
}

/** pages: 0부터 센 쪽 번호(생략하면 전부) → { bytes, pages, warnings } */
export async function convertPdf(pdfBytes, { format = 'hwpx', pages = null, progress } = {}) {
  await initHwp();
  // 그림을 점으로 받아야 하므로 pdf.js가 ImageBitmap으로 바꾸지 않게 한다. 글꼴 이름은 fontExtraProperties를 켜야 온다(pdf.js 6부터)
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(pdfBytes).slice(), isOffscreenCanvasSupported: false, isImageDecoderSupported: false, fontExtraProperties: true }).promise;
  try {
    const r = await pdfToHwpx(pdf, pdfjs.OPS, { pages, blank: blankBytes(HwpDocument, 'hwpx'), draw, encode, measure: measurer(HwpDocument), progress });
    const doc = new HwpDocument(r.bytes); // 엔진이 다시 읽어 저장하게 해, 앱에서 고치고 저장한 문서와 같은 꼴로 만든다
    try { return { bytes: format === 'hwpx' ? doc.exportHwpx() : doc.exportHwp(), pages: r.pages, warnings: r.notes }; } finally { doc.free(); }
  } finally { await pdf.loadingTask.destroy(); }
}
