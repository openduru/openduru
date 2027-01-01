// PDF 도구의 실제 일: 여러 PDF 합치기, PDF→그림, 그림→PDF. 화면(tools-panel.js)과 떼어 두어 시험하기 쉽게 한다.
import { PDFDocument } from 'pdf-lib';
import { mergePdfs as mergeWithBookmarks } from '../convert/merge.js';

/** 암호가 걸린 PDF인지 (pdf-lib는 암호 PDF를 풀지 못하므로 합치거나 고치기 전에 거른다) */
export async function isEncryptedPdf(bytes) {
  try { await PDFDocument.load(bytes, { parseSpeed: 1500, updateMetadata: false }); return false; } catch (e) { return /encrypt/i.test(e?.message || '') || e?.name === 'EncryptedPDFError'; }
}

/** 여러 PDF를 차례대로 한 파일로 [{ name, bytes }] → { bytes, pages }. 파일마다 책갈피를 단다 */
export async function mergePdfFiles(files, opts = {}) {
  for (const f of files) if (await isEncryptedPdf(f.bytes)) throw new Error(`${f.name}: 암호가 걸린 PDF는 합칠 수 없습니다.`);
  return mergeWithBookmarks(files, opts);
}

/** "1-3, 5, 8-" 같은 쪽 범위 → 0부터 센 쪽 번호 목록. 빈 글이면 전체 */
export function parsePageRange(text, count) {
  const t = String(text || '').trim();
  if (!t) return [...Array(count).keys()];
  const out = new Set();
  for (const part of t.split(/[,，\s]+/).filter(Boolean)) {
    const m = /^(\d*)\s*[-~]\s*(\d*)$/.exec(part);
    if (m) {
      const a = m[1] ? Number(m[1]) : 1, b = m[2] ? Number(m[2]) : count;
      for (let p = Math.max(1, a); p <= Math.min(count, b); p++) out.add(p - 1);
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= count) out.add(p - 1);
    } else throw new Error(`쪽 범위가 올바르지 않습니다: ${part}`);
  }
  if (!out.size) throw new Error('고른 쪽이 없습니다.');
  return [...out].sort((a, b) => a - b);
}

/**
 * PDF 쪽을 그림 파일로. pages: 0부터 센 번호, format: 'png' | 'jpeg', dpi.
 * 반환 [{ name, bytes }] — 이름은 "문서_001.png"처럼 쪽 번호를 붙인다.
 */
export async function pdfToImages(bytes, { pages = null, format = 'png', dpi = 150, quality = 0.9, baseName = '문서', onProgress } = {}) {
  const { pdfjs } = await import('../pdfjs.js');
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const list = pages || [...Array(pdf.numPages).keys()];
  const width = String(pdf.numPages).length < 3 ? 3 : String(pdf.numPages).length;
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const out = [];
  try {
    for (let k = 0; k < list.length; k++) {
      const page = await pdf.getPage(list[k] + 1);
      const vp = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise((r) => canvas.toBlob(r, mime, quality));
      out.push({ name: `${baseName}_${String(list[k] + 1).padStart(width, '0')}.${ext}`, bytes: new Uint8Array(await blob.arrayBuffer()) });
      canvas.width = canvas.height = 0;
      onProgress?.((k + 1) / list.length);
    }
  } finally { pdf.loadingTask.destroy(); }
  return out;
}

const MM = 72 / 25.4;
export const PAGE_SIZES = {
  image: null,
  a4: [210 * MM, 297 * MM],
  a4auto: [210 * MM, 297 * MM],
  letter: [612, 792],
};

/** JPEG의 EXIF 방향(1~8). 없으면 1 */
export function jpegOrientation(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let p = 2;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) return 1;
    const marker = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      const t = p + 10, le = b[t] === 0x49;
      const u16 = (o) => (le ? b[t + o] | (b[t + o + 1] << 8) : (b[t + o] << 8) | b[t + o + 1]);
      const u32 = (o) => (le ? (b[t + o] | (b[t + o + 1] << 8) | (b[t + o + 2] << 16) | (b[t + o + 3] << 24)) >>> 0 : ((b[t + o] << 24) | (b[t + o + 1] << 16) | (b[t + o + 2] << 8) | b[t + o + 3]) >>> 0);
      const ifd = u32(4), n = u16(ifd);
      for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === 0x0112) return u16(e + 8) || 1; }
      return 1;
    }
    if (marker === 0xda) return 1;
    p += 2 + len;
  }
  return 1;
}

/**
 * 그림 파일 여러 개 → 한 PDF. images: [{ name, bytes, mime }].
 * pageSize: 'image'(그림 크기 그대로, 96dpi 기준) | 'a4'(세로) | 'a4auto'(그림 방향에 맞춰 가로·세로) | 'letter'.
 * margin: mm. toPngOrJpeg(bytes, mime) → { bytes, mime }: JPEG·PNG가 아닌 그림이나 방향이 돌아간 JPEG를 바꿀 때(브라우저).
 */
export async function imagesToPdf(images, { pageSize = 'a4auto', margin = 10, convert = null, onProgress } = {}) {
  const doc = await PDFDocument.create();
  for (const [k, im] of images.entries()) {
    onProgress?.(k); // 여기서 오류를 던지면 멈춘다
    let { bytes, mime } = im;
    if (!mime) mime = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : mimeOfName(im.name || '');
    const needs = !(mime === 'image/jpeg' || mime === 'image/png') || (mime === 'image/jpeg' && jpegOrientation(bytes) !== 1);
    if (needs) {
      if (!convert) throw new Error(`${im.name}: 이 그림 형식은 넣을 수 없습니다.`);
      ({ bytes, mime } = await convert(bytes, mime));
    }
    const img = mime === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const iw = img.width * 72 / 96, ih = img.height * 72 / 96; // 화면 96dpi 기준 크기
    let pw, ph;
    if (pageSize === 'image') { pw = iw + margin * MM * 2; ph = ih + margin * MM * 2; }
    else {
      [pw, ph] = PAGE_SIZES[pageSize] || PAGE_SIZES.a4;
      if (pageSize === 'a4auto' && img.width > img.height) [pw, ph] = [ph, pw];
    }
    const page = doc.addPage([pw, ph]);
    const m = margin * MM;
    const bw = pw - m * 2, bh = ph - m * 2;
    const s = pageSize === 'image' ? 1 : Math.min(bw / iw, bh / ih, pageSize === 'image' ? 1 : Infinity);
    const w = iw * s, h = ih * s;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return doc.save({ objectsPerTick: 1500 });
}

export const IMAGE_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', bmp: 'image/bmp', gif: 'image/gif', webp: 'image/webp' };
export function mimeOfName(name) { return IMAGE_TYPES[(name.split('.').pop() || '').toLowerCase()] || null; }
