// 파워포인트 문서 어댑터: 슬라이드 한 장이 뷰어의 한 쪽이다. 엔진(일꾼)이 자리를 잡아 준 목록을 캔버스에 그린다.
import { DeckSession } from './session.js';
import { isMobileApp } from '../platform.js';
import { cellsOf, measuredFont, forgetFonts, tableKey } from './metrics.js';
import { assetsOf, applyEffects, paintSlide } from './paint.js';
import { findOnSlide, piecesOf, textBoxes } from './text.js';
import { textLayer } from '../pdf/text.js';
import { fontInstalled } from '../fonts.js';
import { hasSubstitute } from '../font-subst.js';
import { newCells } from './editor.js';
import { canvasesOf, capped, dots, onGlass, release } from '../page-canvas.js';

const EMU = 9525, LAST = '맑은 고딕', COMMON = '\u2100\u2200\u2500\u2600\u3000\u3131\uff01'; // 처음 고칠 때 자주 치는 기호와 낱자 칸을 함께 잰다
const makeCanvas = (w, h) => (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
const KIND = [[[0x89, 0x50], 'image/png'], [[0xff, 0xd8], 'image/jpeg'], [[0x47, 0x49], 'image/gif'], [[0x42, 0x4d], 'image/bmp'], [[0x52, 0x49], 'image/webp']];

/** 휴대폰과 태블릿은 그림을 들고 있을 만큼(바이트)과 한 변의 길이를 정해 둔다. 사진이 많은 파일을 끝까지 넘기면 화면 프로세스가 꺼진다 */
const LIMIT = isMobileApp() ? { bytes: 128 * 1048576, side: 2048 } : { bytes: Infinity, side: Infinity };
/** 풀지 않고 머리에서 읽은 PNG·JPG의 크기. 모르면 null */
export function sizeOf(b) {
  const at = (i) => (b[i] << 8) | b[i + 1];
  if (b[0] === 0x89 && b[1] === 0x50) return { w: at(16) * 65536 + at(18), h: at(20) * 65536 + at(22) };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) { const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: at(i + 7), h: at(i + 5) }; i += 2 + at(i + 2); }
  return null;
}

export class SlidesAdapter {
  limit = LIMIT;
  hits = []; currentHit = -1; dirty = false; edits = 0; vector = false; rerenderOnZoom = true;
  #lists = new Map(); #ready = new Map(); #art = new Map(); #known = new Set(); #inks = new Map(); #cells; #using = new Set(); // #using: 지금 그리는 슬라이드들이 쓰는 그림

  static async open(bytes, name, spawn, signal) {
    const a = new SlidesAdapter(); a.name = name; a.session = new DeckSession(spawn); signal?.addEventListener('abort', () => a.session.close());
    try { const r = await a.session.open(bytes); a.#cells = cellsOf(r.text); a.#take(r.deck); a.named = r.fonts; } catch (e) { a.session.close(); throw e; }
    return a;
  }
  /** 문서에 적힌 글꼴의 폭을 재어 엔진에 준다. 이미 준 것은 다시 재지 않는다 */
  async loadFonts(names = this.named) {
    const want = [...new Set([...names, LAST])].filter((n) => n && !this.#known.has(n)); if (!want.length) return;
    const g = makeCanvas(8, 8).getContext('2d'), list = [], missing = new Set(want.filter((n) => !fontInstalled(n)));
    const widths = [...missing].some(tableKey) ? (await import('./widths.json')).default : null;
    for (const n of want) {
      this.#known.add(n);
      for (const [bold, italic] of [[false, false], [true, false], [false, true], [true, true]]) list.push([n, bold, italic, measuredFont(g, n, bold, italic, !missing.has(n), widths, this.#cells), false]);
      if (n === LAST) list.push([n, false, false, list.at(-4)[3], true]);
    }
    await this.session.fonts(list);
  }
  /** 새로 친 글자나 새로 고른 글꼴의 폭을 잰다 */
  async learn(text, fonts = []) { const more = newCells(this.ready ? text : `${text}${COMMON}`, this.#cells); this.ready = true; const add = fonts.filter((n) => !this.named.includes(n)); if (add.length) this.named = [...this.named, ...add]; if (more) this.#known.clear(); if (more || add.length) await this.loadFonts(); }
  usedFonts() { return this.named; }
  fontsNotByName() { return this.named.filter((n) => !fontInstalled(n)); }
  /** 앱에 든 대체 글꼴로 바꿀 이름만. 나머지는 이 기기의 비슷한 글꼴로 그린다 */
  missingFonts() { return this.named.filter((n) => hasSubstitute(n) && !fontInstalled(n)); }
  /** 글꼴이 새로 들어왔다: 다음에 그릴 때 폭부터 다시 잰다 */
  refreshAfterFonts() { forgetFonts(); this.#known.clear(); this.#lists.clear(); }

  #take(deck) { this.deck = deck; this.slides = deck.slides; this.size = { width: deck.widthEmu / EMU, height: deck.heightEmu / EMU }; }
  /** 시킨 고치기가 아직 들어가는 중인지, 다 들어갈 때까지 기다리기. 저장과 닫기가 쓴다(typing·flush는 고치는 화면이 붙인다) */
  get busy() { return !!this.typing?.(); }
  async idle() { await this.flush?.(); await this.editor?.settle(); }
  /** 고친 뒤의 슬라이드와 도형 목록을 다시 읽는다 */
  async reread() { this.stale = false; this.#take(await this.session.call('snapshot')); }
  /** 다른 엔진으로 갈아탄다(엔진이 못 하는 일을 파일에서 고쳤을 때와 그것을 되돌릴 때). 그림은 이름이 같아도 다를 수 있어 버린다 */
  async swap(session) {
    if (session.given !== this.session.given) await session.fonts(this.session.given); const deck = await session.call('snapshot'); this.session = session; this.#take(deck); this.stale = false;
    this.#lists.clear(); this.#ready.clear(); this.#art.clear(); this.#inks.clear();
  }
  pageCount() { return this.slides.length; }
  pageSize() { return this.size; }
  isHidden(i) { return !!this.slides[i]?.hidden; }
  /** 매크로가 든 문서와 쇼는 속이 달라 그 확장자 그대로 저장한다 */
  defaultExt() { return /\.(pptm|ppsx|ppsm|potx)$/i.exec(this.name)?.[1].toLowerCase() || 'pptx'; }
  saveFormats() { return [{ ext: this.defaultExt(), label: '파워포인트 문서로 저장' }]; }

  /** 슬라이드 하나의 그림 목록. 고치기 전까지 기억해 둔다 */
  list(i) {
    if (!this.#lists.has(i)) this.#lists.set(i, this.loadFonts().then(() => this.session.draw(i)).then((l) => { this.#ready.set(i, l); return l; }).catch((e) => { this.#lists.delete(i); throw e; }));
    return this.#lists.get(i);
  }
  /** 마지막으로 그린 목록(기다리지 않는다) */
  seen(i) { return this.#ready.get(i) || null; }
  /** 바뀐 슬라이드의 그림 목록을 버린다(없으면 모두) */
  forget(i) { if (i == null) this.#lists.clear(); else this.#lists.delete(i); }

  async #image(path) {
    const bytes = await this.session.media(path); let type = KIND.find(([m]) => m.every((b, i) => bytes[i] === b))?.[1];
    if (!type && /^\s*(<\?xml|<svg|<!--)/i.test(new TextDecoder().decode(bytes.subarray(0, 200)).replace(/^\uFEFF/, ''))) type = 'image/svg+xml';
    if (type !== 'image/svg+xml') { // 화면보다 훨씬 큰 그림은 줄여서 푼다
      const z = this.limit.side < Infinity && sizeOf(bytes), k = z ? this.limit.side / Math.max(z.w, z.h) : 1;
      const im = await createImageBitmap(new Blob([bytes], type ? { type } : {}), ...(k < 1 ? [{ resizeWidth: Math.max(1, Math.round(z.w * k)), resizeQuality: 'high' }] : [])); // 높이는 폭을 따라간다(돌려 찍은 사진은 폭과 높이가 바뀐다)
      if (k < 1) im.shrunk = k;
      return im;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type })), img = new Image();
    try { img.src = url; await img.decode(); const k = Math.min(4, 2400 / Math.max(img.width || 1, img.height || 1)), c = makeCanvas(Math.max(1, Math.round((img.width || 300) * k)), Math.max(1, Math.round((img.height || 150) * k))); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c; } finally { URL.revokeObjectURL(url); }
  }
  async #images(list) {
    await Promise.all([...assetsOf(list)].map((id) => { if (!this.#art.has(id)) this.#art.set(id, this.#image(id).catch((e) => { console.warn('슬라이드 그림', id, e); return null; }).then((im) => { this.#art.set(id, im); return im; })); return this.#art.get(id); }));
    return (id, effects) => {
      const im = this.#art.get(id); if (!im || !effects?.length) return im || null;
      const key = `${id}|${JSON.stringify(effects)}`; if (this.#inks.has(key)) return this.#inks.get(key);
      const c = makeCanvas(im.width, im.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height); applyEffects(d.data, effects); g.putImageData(d, 0, 0); if (im.shrunk) c.shrunk = im.shrunk; this.#inks.set(key, c); return c;
    };
  }
  /** 정해 둔 만큼을 넘으면 오래 안 쓴 그림부터 버린다. 그 슬라이드로 돌아오면 다시 푼다 */
  trim() {
    if (this.limit.bytes === Infinity) return;
    const size = (x) => (x?.width || 0) * (x?.height || 0) * 4, held = new Set([...this.#using].flatMap((s) => [...s])); let sum = 0;
    for (const x of [...this.#art.values(), ...this.#inks.values()]) sum += size(x);
    for (const [id, im] of this.#art) {
      if (sum <= this.limit.bytes) return;
      if (held.has(id) || im instanceof Promise) continue;
      this.#art.delete(id); sum -= size(im); im?.close?.();
      for (const [key, c] of this.#inks) if (key.startsWith(`${id}|`)) { this.#inks.delete(key); sum -= size(c); c.width = 0; }
    }
  }
  get artCount() { return this.#art.size; }
  /** 캔버스 하나에 슬라이드를 k배로 그린다 */
  async drawTo(i, canvas, k, area = null) {
    const list = await this.list(i), mine = assetsOf(list); this.#using.add(mine);
    try { return await this.#draw(list, canvas, k, area); } finally { this.#using.delete(mine); this.trim(); }
  }
  baseScale(i, k) { const { width, height } = this.size; return Math.min(capped(width, height, k), 8000 / Math.max(width, height)); }
  /** 한 부분만 k배로. x, y는 그 배율의 화소이고, 캔버스 크기는 정해져 있다 */
  drawArea(i, canvas, k, x, y) { return this.drawTo(i, onGlass(canvas), k, [x, y]); }
  async #draw(list, canvas, k, area = null) {
    const image = await this.#images(list);
    for (const id of assetsOf(list)) { const im = this.#art.get(id); this.#art.delete(id); this.#art.set(id, im); } // 방금 쓴 것을 맨 뒤로
    if (!area) { canvas.width = dots(list.width * k); canvas.height = dots(list.height * k); }
    const g = canvas.getContext('2d'); if (area) g.setTransform(k, 0, 0, k, -area[0], -area[1]); else g.setTransform(canvas.width / list.width, 0, 0, canvas.height / list.height, 0, 0);
    paintSlide(g, list, { canvas: makeCanvas, image, k }); return list;
  }

  async renderPage(i, el, pxScale, cancelled) {
    el.wantK = pxScale; const canvas = document.createElement('canvas'), at = this.#lists.get(i), list = await this.drawTo(i, pxScale ? onGlass(canvas) : canvas, this.baseScale(i, pxScale || 1));
    if (cancelled?.() || el.wantK !== pxScale || (at && this.#lists.get(i) !== at && el.querySelector('canvas'))) return;
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    const keep = [...el.children].filter((x) => x.matches('.osl')), old = canvasesOf(el).filter((c) => c.parentNode === el); el.replaceChildren(canvas, ...keep); release(old); el.__pdf = this;
    this.paint(i, el);
    if (!this.editing) { const k = (el.clientWidth || this.size.width) / this.size.width / 0.75; el.append(textLayer(piecesOf(list), [k, 0, 0, -k, 0, list.height * 0.75 * k])); }
    this.afterPaint?.(i, el);
  }
  async renderThumb(i, canvas, width = 240) { await this.drawTo(i, canvas, width / this.size.width); }

  paint(i, el) {
    if (!el.firstChild) return;
    el.querySelectorAll('mark.hit').forEach((x) => x.remove());
    const { width: W, height: H } = this.size;
    this.hits.forEach((h, n) => { if (h.page === i) for (const r of h.rects) { const m = document.createElement('mark'); m.className = `hit${n === this.currentHit ? ' current' : ''}`; m.dataset.hit = n; m.style.cssText = `left:${(r.x / W) * 100}%;top:${(r.y / H) * 100}%;width:${(r.width / W) * 100}%;height:${(r.height / H) * 100}%`; el.append(m); } });
  }
  async findText(what, limit = 5000) {
    const out = [];
    for (let i = 0; i < this.pageCount() && out.length < limit; i++) for (const h of findOnSlide(await this.list(i), what, limit - out.length)) out.push({ page: i, ...h });
    return out;
  }
  /** 목차: 슬라이드마다 제목(없으면 첫 글) */
  async outline(onPage) {
    const out = [];
    for (let i = 0; i < this.pageCount(); i++) {
      const list = await this.list(i), boxes = textBoxes(list).map((b) => b.p), read = (p) => p.lines.map((l) => l.runs.map((r) => r.text).join('')).join(' ').replace(/\s+/g, ' ').trim();
      const own = boxes.filter((p) => p.shapeId && p.shapeId === list.titleShape).map(read).join(' ') || [...boxes].filter(read).sort((a, b) => Math.max(...b.lines.flatMap((l) => l.runs.map((r) => r.fontSizePx))) - Math.max(...a.lines.flatMap((l) => l.runs.map((r) => r.fontSizePx))))[0]; // 제목 자리가 없으면 가장 큰 글
      const title = typeof own === 'string' ? own : own ? read(own) : ''; out.push({ level: 1, title: (title || '제목 없는 슬라이드').slice(0, 80), page: i }); onPage?.(i + 1, this.pageCount());
    }
    return out;
  }

  /** PDF: 슬라이드마다 그림 한 장(200dpi)과 찾고 복사할 수 있는 보이지 않는 글 */
  async build({ dpi = 200, onPage } = {}) {
    const [{ PDFDocument }, { addImagePage, canvasPixels }, { writeHidden }, { embedFont }, { fontBytes }] = await Promise.all([import('pdf-lib'), import('../convert/raster-pdf.js'), import('../pdf/save-marks.js'), import('../pdf/embed-font.js'), import('../font-subst.js')]);
    const doc = await PDFDocument.create(), { width: W, height: H } = this.size, c = document.createElement('canvas'); let font = null, has = null;
    doc.setTitle(this.name.replace(/\.[^.]+$/, '')); doc.setProducer('OpenDuru');
    for (let i = 0; i < this.pageCount(); i++) {
      onPage?.(i + 1, this.pageCount());
      const list = await this.drawTo(i, c, Math.min(dpi / 96, 6000 / Math.max(W, H)));
      addImagePage(doc, canvasPixels(c), c.width, c.height, W * 0.75, H * 0.75);
      const words = piecesOf(list); if (!words.some((p) => p.s.trim())) continue;
      font ||= await embedFont(doc, new Uint8Array(await fontBytes('OpenDuru Gothic 09'))); has ||= new Set(font.getCharacterSet()); writeHidden(doc, doc.getPage(i), words, font, has);
    }
    c.width = 0; return doc.save();
  }
  async export(ext) { return ext === this.defaultExt() ? this.session.save() : this.build(); }
  /** 저장한 것을 다른 일꾼에서 다시 열어 본다 */
  async verifyExport(bytes, ext) {
    if (ext !== this.defaultExt()) return { ok: true };
    const s = new DeckSession(this.spawn); try { const r = await s.open(bytes.slice()); return r.deck.slides.length === this.pageCount() ? { ok: true } : { ok: false, reason: '슬라이드 수가 다릅니다' }; } catch { return { ok: false, reason: '다시 열리지 않습니다' }; } finally { s.close(); }
  }
  dispose() { this.session.close(); this.editor?.dispose(); for (const im of this.#art.values()) im?.close?.(); this.#art.clear(); this.#inks.clear(); this.#lists.clear(); }
}
