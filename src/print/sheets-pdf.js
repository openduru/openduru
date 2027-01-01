// 인쇄 창이 놓은 종이들을 PDF로 만든다(안드로이드). 기기의 인쇄 창은 다 만든 PDF를 받아 용지와 쪽을 스스로 고른다.
import { PDFDocument } from 'pdf-lib';
import { addImagePage, canvasPixels } from '../convert/raster-pdf.js';

const DPI = 200, K = DPI / 25.4, PT = 72 / 25.4;
const mm = (el, k) => parseFloat(el.style[k]) || 0;
const picture = async (url) => { const i = new Image(); i.src = url; await i.decode(); return i; };
async function svgPicture(text) { const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' })); try { return await picture(url); } finally { URL.revokeObjectURL(url); } }
/** 크기를 적어 준 SVG 글. 적지 않으면 그림으로 그릴 때 크기를 모른다 */
const sized = (svg, w, h) => { const s = svg.cloneNode(true); s.setAttribute('width', Math.round(w)); s.setAttribute('height', Math.round(h)); s.removeAttribute('style'); return new XMLSerializer().serializeToString(s); };

/** 다 그린 종이 한 장(el)을 캔버스에 옮긴다. svg(k): k번째 칸의 쪽 그림(글꼴이 든 것) | undefined */
async function paint(ctx, el, sheet, svg) {
  let k = 0;
  for (const c of el.children) {
    if (c.classList.contains('pr-cell')) {
      const [x, y, w, h] = ['left', 'top', 'width', 'height'].map((n) => mm(c, n) * K), page = svg?.(k++);
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); if (c.classList.contains('gray')) ctx.filter = 'grayscale(1)';
      if (page) ctx.drawImage(await svgPicture(await page), x, y, w, h);
      for (const p of c.children) {
        if (p.tagName === 'IMG') ctx.drawImage(p, x, y, w, h);
        else if (p.tagName.toLowerCase() === 'svg' && (!page || p.classList.contains('pr-mark'))) ctx.drawImage(await svgPicture(sized(p, w, h)), x, y, w, h);
      }
      ctx.restore();
      if (c.classList.contains('framed')) { ctx.lineWidth = 0.2 * K; ctx.strokeStyle = '#65726c'; ctx.strokeRect(x, y, w, h); }
    } else if (c.classList.contains('pr-holes')) ctx.drawImage(await svgPicture(sized(c, sheet.w * K, sheet.h * K)), 0, 0, sheet.w * K, sheet.h * K);
    else if (c.classList.contains('pr-line')) {
      ctx.fillStyle = '#000'; ctx.font = `${(9 * DPI) / 72}px sans-serif`; const head = c.classList.contains('head'); ctx.textBaseline = head ? 'top' : 'bottom';
      const y = (head ? 6 : sheet.h - 6) * K, at = [['left', 10], ['center', sheet.w / 2], ['right', sheet.w - 10]];
      [...c.children].forEach((s, i) => { ctx.textAlign = at[i][0]; ctx.fillText(s.textContent, at[i][1] * K, y, ((sheet.w - 20) / 3) * K); });
    }
  }
}

/** sheets: 종이들(mm), draw(i, el): 종이 한 장을 el에 그리기, svg(쪽, 그림 빼기): 글꼴이 든 쪽 그림(없으면 그려진 것을 옮긴다) → PDF */
export async function sheetsPdf(sheets, draw, { svg = null, title = '', onPage } = {}) {
  const pdf = await PDFDocument.create();
  for (const [i, s] of sheets.entries()) {
    const el = document.createElement('div'); await draw(i, el);
    const c = document.createElement('canvas'); c.width = Math.round(s.w * K); c.height = Math.round(s.h * K);
    const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await paint(ctx, el, s, svg && ((k) => svg(s.cells[k].page)));
    addImagePage(pdf, canvasPixels(c), c.width, c.height, s.w * PT, s.h * PT); c.width = 0; onPage?.(i + 1, sheets.length);
  }
  if (title) pdf.setTitle(title); pdf.setProducer('OpenDuru');
  return pdf.save({ objectsPerTick: 1500 });
}
