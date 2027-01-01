// 용량 줄이기의 그림 풀기·다시 만들기(브라우저). createImageBitmap과 캔버스를 쓴다.
const canvasOf = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
};
async function toBytes(canvas, mime, quality) {
  const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: mime, quality }) : await new Promise((r) => canvas.toBlob(r, mime, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

function hasAlpha(bitmap) {
  const s = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * s)), h = Math.max(1, Math.round(bitmap.height * s));
  const c = canvasOf(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

/** 크게 줄일 때는 반씩 줄여 가며 그려 계단·모아레를 줄인다 */
function drawScaled(bitmap, w, h, background) {
  let src = bitmap, sw = bitmap.width, sh = bitmap.height;
  while (sw / 2 >= w && sh / 2 >= h) {
    const nw = Math.round(sw / 2), nh = Math.round(sh / 2);
    const c = canvasOf(nw, nh);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, nw, nh);
    src = c; sw = nw; sh = nh;
  }
  const out = canvasOf(w, h);
  const g = out.getContext('2d');
  if (background) { g.fillStyle = background; g.fillRect(0, 0, w, h); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return out;
}

export const browserCodec = {
  release(handle) { try { handle?.close?.(); } catch { /* 이미 놓음 */ } },
  async decode(bytes, mime) {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
    return { w: bitmap.width, h: bitmap.height, alpha: mime === 'image/jpeg' ? false : hasAlpha(bitmap), handle: bitmap };
  },
  async decodeRaw({ w, h, channels, pixels }) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0, j = 0; i < w * h; i++) {
      if (channels === 1) { const v = pixels[i]; rgba[j++] = v; rgba[j++] = v; rgba[j++] = v; }
      else { rgba[j++] = pixels[i * 3]; rgba[j++] = pixels[i * 3 + 1]; rgba[j++] = pixels[i * 3 + 2]; }
      rgba[j++] = 255;
    }
    const bitmap = await createImageBitmap(new ImageData(rgba, w, h));
    return { w, h, alpha: false, handle: bitmap };
  },
  async encode(bitmap, w, h, mime, quality) {
    const c = drawScaled(bitmap, w, h, mime === 'image/jpeg' ? '#ffffff' : null);
    return toBytes(c, mime, quality);
  },
  async renderPdfPages(bytes, dpi, quality, onProgress) {
    const { pdfjs } = await import('../pdfjs.js');
    const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    const out = [];
    try {
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const base = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: dpi / 72 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        out.push({ jpeg: await toBytes(canvas, 'image/jpeg', quality), wPx: canvas.width, hPx: canvas.height, wPt: base.width, hPt: base.height });
        onProgress?.(p / pdf.numPages);
      }
    } finally { pdf.loadingTask.destroy(); }
    return out;
  },
};

/** 미리 보기: 원본과 줄인 그림의 같은 부분(가운데, 원본 화소 기준 size×size)을 같은 크기로 그린 data URL 두 개 */
export async function previewPair(fromHandle, toBytesJpg, mime, size = 220) {
  const after = await createImageBitmap(new Blob([toBytesJpg], { type: mime }));
  const W = fromHandle.width, H = fromHandle.height;
  const cw = Math.min(size, W), ch = Math.min(size, H);
  const sx = Math.max(0, Math.round((W - cw) / 2)), sy = Math.max(0, Math.round((H - ch) / 2));
  const draw = (img, kx, ky) => {
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);
    g.imageSmoothingEnabled = false; // 흐려진 정도를 그대로 보이게
    g.drawImage(img, sx * kx, sy * ky, cw * kx, ch * ky, 0, 0, cw, ch);
    return c.toDataURL('image/png');
  };
  const res = { before: draw(fromHandle, 1, 1), after: draw(after, after.width / W, after.height / H) };
  after.close?.();
  return res;
}
