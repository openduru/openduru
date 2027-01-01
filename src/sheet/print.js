// 엑셀 인쇄와 PDF: 시트를 쪽으로 나눠 캔버스에 그린다. 인쇄 창(print-ui.js)과 PDF 만들기가 함께 쓴다.
import { fontOf } from './paint.js';
import { headRuns, inked, layout, noSetup, readSetups } from './pages.js';

const MOST = 2000, DPI = 200;

/** book: 보기 화면의 파일(view.js), painter(번호): 그 시트의 그림쟁이, now: 지금 보는 시트 */
export async function sheetPages({ list, now, name, bytes, painter, tell = () => {} }) {
  const sets = await readSetups(bytes).catch((e) => { console.warn('인쇄 설정', e); return new Map(); }), g = document.createElement('canvas').getContext('2d'), out = [], part = {};
  for (const [i, { at, name: title }] of list.entries()) {
    if (list.length > 3) tell(i + 1, list.length);
    const p = await painter(at), set = sets.get(title) || noSetup(), s = p.s;
    const reach = (r, c, x) => { // 옆 빈칸으로 넘친 글의 끝
      if (x.kind !== 't' || !x.t || x.t.length < 4 || c < s.lastCol - 12) return c; const l = s.look(r, c, x); if (l.wrap || l.turn || (l.h && l.h !== 'left') || s.merge(r, c)) return c;
      g.font = fontOf(l); let room = g.measureText(x.t.split('\n')[0]).width + 6 - p.cols.size(c), e = c; while (room > 0 && e + 1 < p.cols.n && !s.cell(r, e + 1)?.t && e < c + 30) room -= p.cols.size(++e); return e;
    };
    const m = layout(p, set, inked(s, reach, (d) => { const b = p.place(d); return b && [p.rows.hit(b[1] + b[3] - 1), p.cols.hit(b[0] + b[2] - 1)]; })); if (at === now && m.pages.length) part.first = out.length;
    m.pages.forEach((page, n) => out.push({ m, page, p, title, n: n + 1, of: m.pages.length })); if (at === now && m.pages.length) part.last = out.length - 1;
    if (out.length > MOST) throw new Error(`${MOST.toLocaleString('ko-KR')}쪽이 넘어 할 수 없습니다. 엑셀에서 인쇄 영역을 정하십시오.`);
  }
  if (!out.length) throw new Error('인쇄할 내용이 없습니다.');
  return new SheetPages(out, name, part.last != null ? [part.first, part.last] : null);
}

class SheetPages {
  constructor(pages, name, now) { this.pages = pages; this.name = name; this.now = now; }
  pageCount() { return this.pages.length; }
  pageSize(i) { const { width, height } = this.pages[i].m; return { width, height }; }
  async renderThumb(i, canvas, width) { await this.#draw(i, canvas, width / this.pages[i].m.width); }
  /** 한 쪽을 그린다 → PDF에 숨겨 둘 글 조각(왼쪽 위가 원점, px) */
  async #draw(i, canvas, k) {
    const { m, page: { x, y }, p, title, n, of } = this.pages[i], { box, set, scale: s } = m, g = canvas.getContext('2d', { willReadFrequently: true }); await p.pictures();
    canvas.width = Math.round(m.width * k); canvas.height = Math.round(m.height * k); g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    const span = (ax, a) => (a ? [ax.at[Math.min(ax.n, a[0])], ax.at[Math.min(ax.n, a[1] + 1)]] : null), tx = x[2] ? span(p.cols, set.cols) : null, ty = y[2] ? span(p.rows, set.rows) : null, len = (a) => (a ? a[1] - a[0] : 0);
    const left = box.x + (set.centerH ? Math.max(0, box.w - (len(tx) + len(x)) * s) / 2 : 0), top = box.y + (set.centerV ? Math.max(0, box.h - (len(ty) + len(y)) * s) / 2 : 0), words = [];
    for (const [ax, dx] of [[tx, 0], [x, len(tx)]]) for (const [ay, dy] of [[ty, 0], [y, len(ty)]]) if (ax && ay) {
      const X = left + dx * s, Y = top + dy * s; for (const w of p.area(g, k * s, [Math.round(X * k), Math.round(Y * k)], [ax[0], ay[0], ax[1], ay[1]], set.grid)) words.push({ ...w, x: X + w.x * s, y: Y + w.y * s, w: w.w * s, size: w.size * s });
    }
    g.setTransform(k, 0, 0, k, 0, 0); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    for (const [code, foot] of [[set.head, false], [set.foot, true]]) {
      const runs = headRuns(n === 1 ? code.first : n % 2 ? code.odd : code.even, { page: n, pages: of, file: this.name, sheet: title });
      for (const side of 'LCR') {
        const rows = [[]]; for (const r of runs[side]) r.s.split(/\r?\n/).forEach((t, j) => { if (j) rows.push([]); if (t) rows.at(-1).push({ ...r, s: t }); });
        const high = rows.map((l) => Math.max(10, ...l.map((r) => r.size)) * 1.6), all = high.reduce((a, b) => a + b, 0); let Y = foot ? m.height - set.margin.footer * 96 - all : set.margin.header * 96;
        rows.forEach((l, j) => { const sizes = l.map((r) => { g.font = fontOf(r); return g.measureText(r.s).width; }), sum = sizes.reduce((a, b) => a + b, 0); let X = side === 'L' ? box.x : side === 'R' ? box.x + box.w - sum : box.x + (box.w - sum) / 2; Y += high[j]; l.forEach((r, q) => { g.font = fontOf(r); g.fillStyle = r.ink || '#000'; const by = Y - high[j] * 0.25; g.fillText(r.s, X, by); if (r.under) g.fillRect(X, by + 2, sizes[q], 1); words.push({ s: r.s, x: X, y: by, w: sizes[q], size: r.size * 96 / 72, a: 0 }); X += sizes[q]; }); });
      }
    }
    return words;
  }
  async export() { return this.build(); }
  /** PDF: 쪽마다 그림 한 장(200dpi)과 찾고 복사할 수 있는 보이지 않는 글 */
  async build({ onPage } = {}) {
    const [{ PDFDocument }, { addImagePage, canvasPixels }, { writeHidden }, { embedFont }, { fontBytes }] = await Promise.all([import('pdf-lib'), import('../convert/raster-pdf.js'), import('../pdf/save-marks.js'), import('../pdf/embed-font.js'), import('../font-subst.js')]);
    const doc = await PDFDocument.create(), c = document.createElement('canvas'), u = 0.75; let font = null, has = null; doc.setTitle(this.name.replace(/\.[^.]+$/, '')); doc.setProducer('OpenDuru');
    for (let i = 0; i < this.pages.length; i++) {
      onPage?.(i + 1, this.pages.length); const { width: W, height: H } = this.pageSize(i), words = await this.#draw(i, c, Math.min(DPI / 96, 6000 / Math.max(W, H)));
      addImagePage(doc, canvasPixels(c), c.width, c.height, W * u, H * u); if (!words.some((w) => w.s.trim())) continue;
      font ||= await embedFont(doc, new Uint8Array(await fontBytes('OpenDuru Gothic 09'))); has ||= new Set(font.getCharacterSet());
      writeHidden(doc, doc.getPage(i), words.map((w) => { const a = w.a || 0, cos = Math.cos(a), sin = Math.sin(a); return { s: w.s, x: w.x * u, y: (H - w.y) * u, w: w.w * u, size: w.size * u, ux: cos, uy: -sin, vx: sin, vy: cos }; }), font, has);
    }
    c.width = 0; return doc.save({ objectsPerTick: 1500 });
  }
}
