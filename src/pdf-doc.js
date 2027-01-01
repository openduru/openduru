// PDF 어댑터 — 보기는 pdf.js(Apache-2.0), 쪽 편집·저장은 pdf-lib(MIT).
// 쪽 편집과 표시는 원본을 건드리지 않고 목록만 바꾸다가, 저장할 때 새 PDF를 만든다.
import { pdfjs } from './pdfjs.js';
import { noTicks } from './pdf/forms.js';
import { buildPdf } from './pdf-build.js';
import { PageList } from './page-list.js';
import { drawMarks } from './pdf/marks.js';
import { pieces, textLayer, findIn, quadOf } from './pdf/text.js';
import { formLayer } from './pdf/form-layer.js';
import textFont from 'pretendard/dist/public/static/alternative/Pretendard-Regular.ttf?url';
import './pdf/pdf.css';
import { canvasesOf, capped, dots, onGlass, release } from './page-canvas.js';

const CSS_PER_PT = 96 / 72;
let fontBytes = null;
/** 표시에 적은 글을 PDF에 넣을 글꼴 */
const loadFont = () => (fontBytes ??= fetch(textFont).then((r) => { if (!r.ok) throw new Error('글꼴을 읽지 못했습니다.'); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)).catch((e) => { fontBytes = null; throw e; }));
/** 원래 글꼴에 없는 글자를 적을 비슷한 글꼴(font-subst의 글꼴과 같은 파일) */
const LIKE = { serif: 'OpenDuruMyeongjo08-Regular', serifb: 'OpenDuruMyeongjo08-Bold', sansb: 'OpenDuruGothic09-Bold' }, likes = new Map();
function likeBytes(kind) {
  if (kind === 'sans') return loadFont();
  if (!likes.has(kind)) likes.set(kind, fetch(`fonts/subst/${LIKE[kind]}.woff2`).then((r) => { if (!r.ok) throw new Error('글꼴을 읽지 못했습니다.'); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)).catch((e) => { likes.delete(kind); throw e; }));
  return likes.get(kind);
}
const RD_WAIT = '가리지 않은 표시가 있습니다. ‘가리고 저장’을 쓰거나 표시를 지운 뒤 저장하십시오.';
/** PDF의 네모 [x1,y1,x2,y2] → 변환한 화면 네모 */
export function toRect(r, t) {
  const at = (x, y) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]], [a, b] = [at(r[0], r[1]), at(r[2], r[3])];
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) };
}

export class PdfAdapter extends PageList {
  vector = false;
  images = new Map(); // 표시에 쓴 그림: 이름 → { bytes: PNG, view: ImageBitmap }
  hits = []; currentHit = -1;
  onWarn = (m) => console.warn(m);

  static async open(bytes, name, password, signal) {
    const a = new PdfAdapter(name);
    a.entries = await a.load(bytes, name, password, signal);
    if (password) a.locked = '암호가 걸린 PDF는 보기와 인쇄만 할 수 있습니다.'; // 쪽 편집 저장은 암호를 푼 뒤에
    else if (a.sources[0].limited) a.locked = '고치기가 제한된 PDF는 보기와 인쇄만 할 수 있습니다.';
    a.dirty = false; a.touched = false;
    // 전자 서명은 파일이 조금만 바뀌어도 깨진다
    if (!a.locked && a.sources[0].signed) a.onFirst = () => a.onWarn('고쳐서 저장하면 PDF의 전자 서명이 깨집니다.');
    return a;
  }

  /** 고치던 모습 그대로의 복구 사본. 저장할 PDF를 만드는 것이 아니다 */
  async snapshot() { return (await import('./pdf/snapshot.js')).pack(this); }
  /** 복구 사본을 연다. 아직 저장하지 않은 문서로 */
  static async restore(bytes, name, signal) {
    const s = (await import('./pdf/snapshot.js')).unpack(bytes), a = new PdfAdapter(name);
    try {
      for (const [i, x] of s.sources.entries()) { await a.load(x.bytes, x.name, undefined, signal); a.sources[i].took = x.took; }
      for (const x of s.images) await a.addImage(x.bytes, x.id);
    } catch (e) { a.dispose(); throw e; }
    Object.assign(a, { entries: s.entries, forms: s.forms, touched: true, dirty: true }); return a;
  }

  constructor(name) {
    super();
    this.name = name;
    this.sources = []; // { name, bytes, pdf, pages: [pdf.js 쪽], texts, widgets, form }
  }

  /** 파일을 읽어 두고 그 쪽들을 돌려준다(목록에는 insert로 넣는다). 못 읽었거나 signal로 끊으면 읽던 일꾼을 치운다 */
  async load(bytes, name, password, signal) {
    const tasks = []; signal?.addEventListener('abort', () => { for (const t of tasks) t.destroy(); });
    try { return await this.#load(bytes, name, password, tasks); } catch (e) { for (const t of tasks) t.destroy(); throw e; }
  }
  async #load(bytes, name, password, tasks) {
    let copy = bytes.slice(), pdf, took = null; // pdf.js가 원본 버퍼를 넘겨받아 비우므로 저장용 사본을 둔다
    const read = (data) => { const t = pdfjs.getDocument({ data, ...(password ? { password } : {}) }); tasks.push(t); return t.promise; };
    try { pdf = await read(bytes); } catch (e) {
      if (e && e.name === 'PasswordException') { e.retryBytes = copy; e.needPassword = true; e.wrongPassword = e.code === 2; }
      throw e;
    }
    const limited = !password && (await pdf.getPermissions()) != null;
    if (this.sources.length && limited) throw new Error('고치기가 제한된 PDF는 붙일 수 없습니다.');
    const src = this.sources.length;
    // 오픈두루로 저장한 PDF면 넣었던 표시를 다시 고칠 수 있게 떼어 온다
    if (!password && !limited && /OpenDuru/.test((await pdf.getMetadata().catch(() => null))?.info?.Producer || '')) {
      const { takeMarks } = await import('./pdf/save-marks.js');
      took = await takeMarks(copy, `f${src}_`).catch((e) => { console.warn('표시 읽기', e); return null; });
      if (took) {
        for (const [id, b] of took.images) await this.addImage(b, id);
        copy = took.bytes; pdf.loadingTask.destroy(); pdf = await read(copy.slice());
      }
    }
    const signed = hasBytes(copy, '/ByteRange'), pages = [];
    for (let p = 1; p <= pdf.numPages; p++) pages.push(await pdf.getPage(p));
    const form = !password && !limited && !!(await pdf.getFieldObjects().catch(() => null))?.size;
    this.sources.push({ name, bytes: copy, pdf, pages, texts: [], widgets: [], form, limited, signed, took: !!took });
    return pages.map((_, page) => ({ src, page, rot: 0, ...(took?.pages[page]?.length ? { marks: took.pages[page] } : {}) }));
  }

  /** i번째 쪽을 k배(1pt = k px)로 볼 때의 변환과 크기. 잘라 낸 여백은 뺀다 */
  view(i, k = CSS_PER_PT) {
    const e = this.entries[i], page = this.sources[e.src].pages[e.page], o = { scale: k, rotation: (page.rotate + e.rot) % 360 }, full = page.getViewport(o);
    if (!e.crop) return { vp: full, width: full.width, height: full.height, t: full.transform, rot: o.rotation };
    const r = toRect(e.crop, full.transform), vp = page.getViewport({ ...o, offsetX: -r.x, offsetY: -r.y });
    return { vp, width: r.width, height: r.height, t: vp.transform, rot: o.rotation };
  }
  /** 쪽의 원래 네모(pt) */
  box(i) { const e = this.entries[i]; return e.crop || this.sources[e.src].pages[e.page].view; }
  pageSize(i) { const { width, height } = this.view(i); return { width, height }; }

  // ---------------- 있는 글 고치기 ----------------
  #fixed = new Map();
  /** 고친 쪽만 담은 작은 PDF. 고친 것이 없으면 원래 쪽 → { lib: pdf-lib 문서, pdf, page: pdf.js 쪽 } */
  #patched(e) {
    const key = `${e.src}|${e.page}|${JSON.stringify(e.edits || [])}`, had = this.#fixed.get(key); if (had) { this.#fixed.delete(key); this.#fixed.set(key, had); return had; }
    const s = this.sources[e.src], p = (async () => {
      const { PDFDocument } = await import('pdf-lib'); s.lib ??= PDFDocument.load(s.bytes, { parseSpeed: 1500, ignoreEncryption: true, updateMetadata: false });
      const lib = await PDFDocument.create(), [page] = await lib.copyPages(await s.lib, [e.page]); lib.addPage(page);
      if (!e.edits?.length) return { lib, page: s.pages[e.page] };
      await (await import('./pdf/retext.js')).applyEdits(lib, page, e.edits, { font: likeBytes });
      const pdf = await pdfjs.getDocument({ data: await lib.save({ updateFieldAppearances: false }) }).promise; return { lib, pdf, page: await pdf.getPage(1) };
    })();
    p.catch(() => this.#fixed.delete(key)); this.#fixed.set(key, p);
    if (this.#fixed.size > 24) { const [k, old] = this.#fixed.entries().next().value; this.#fixed.delete(k); setTimeout(() => old.then((x) => x.pdf?.loadingTask.destroy()).catch(() => {}), 5000); }
    return p;
  }
  async #page(e) { return e.edits?.length ? (await this.#patched(e)).page : this.sources[e.src].pages[e.page]; }
  /** 쪽의 문단들(retext.js). 자리를 알 수 없는 쪽이면 까닭을 던진다 */
  async blocks(i) {
    const e = this.entries[i], got = await this.#patched(e);
    got.blocks ??= import('./pdf/retext.js').then((m) => { const { list, rules } = m.glyphsOf(got.lib, got.lib.getPage(0)); return { list, all: m.blocksOf(list, rules).map((b) => ({ ...b, quad: m.blockQuad(b), kind: m.likeFont(b.lines[0].chars.find((c) => c.g).g.font) })) }; });
    return (await got.blocks).all;
  }
  /** i번째 쪽의 at번째 문단을 고치거나(text) 옮긴다(move: [dx, dy]pt). → { other: 비슷한 글꼴로 적은 글자, over: 넘친 곳 } 또는 null(달라진 것 없음) */
  async retext(i, at, text, move = null) {
    const e = this.entries[i], got = await this.#patched(e), all = await this.blocks(i), b = all[at], { list } = await got.blocks, m = await import('./pdf/retext.js'), has = m.fontHas(list), wide = new Map();
    const fonts = [...new Set(b.lines.flatMap((l) => l.chars.filter((c) => c.g).map((c) => c.g.font)))], { widthsOf } = await import('./pdf/embed-font.js');
    if ([...text].some((u) => u.trim() && fonts.some((f) => has(f, u) == null))) for (const k of new Set(fonts.map(m.likeFont))) wide.set(k, widthsOf(await likeBytes(k)));
    const r = m.retext(b, text, { has, move, measure: (u, k) => { const w = wide.get(k)(u); if (w == null) throw new Error(`‘${u}’은(는) 적을 수 없는 글자입니다.`); return w; } }); if (!r) return null;
    if (this.entries[i] !== e) return null; this.patch(new Map([[i, { edits: [...(e.edits || []), r.edit] }]]));
    // 새 글이 종이나 다른 글에 걸리는가
    let over = null; if (r.box) {
      const c = [[r.box[0], r.box[1]], [r.box[2], r.box[3]], [r.box[0], r.box[3]], [r.box[2], r.box[1]]].map(([a, h]) => [a * b.cos - h * b.sin + (move?.[0] || 0), a * b.sin + h * b.cos + (move?.[1] || 0)]), x = c.map((p) => p[0]), y = c.map((p) => p[1]), q = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)], v = this.box(i);
      if (q[0] < v[0] || q[1] < v[1] || q[2] > v[2] || q[3] > v[3]) over = 'page'; else if (all.some((o) => { if (o === b) return false; const z = o.quad, g = [Math.min(z[0], z[6]), Math.min(z[1], z[7]), Math.max(z[0], z[6]), Math.max(z[1], z[7])], was = b.quad, hit = (p, d) => p[0] < g[2] - d && p[2] > g[0] + d && p[1] < g[3] - d && p[3] > g[1] + d; return hit(q, 1.5) && !hit([Math.min(was[0], was[6]), Math.min(was[1], was[7]), Math.max(was[0], was[6]), Math.max(was[1], was[7])], 1.5); })) over = 'text';
    }
    return { other: r.other, over };
  }

  // ---------------- 완전히 가리기 ----------------
  get hasRedact() { return this.entries.some((e) => e.marks?.some((m) => m.type === 'rd')); }
  /** 글 조각의 자리를 네모로. 가릴 곳은 어림하지 않고 글자 자리를 그대로 쓴다. 맞춰 볼 수 없으면 조금 넓게 잡는다 */
  async exact(i) {
    let list = []; const m = await import('./pdf/retext.js'); try { await this.blocks(i); list = (await (await this.#patched(this.entries[i])).blocks).list; } catch { /* 자리를 알 수 없는 쪽 */ }
    return (p, f, t) => m.exactQuad(list, p, f, t) || quadOf({ ...p, s: p.s }, f, t).map((v, k) => v + (k % 4 < 2 ? -1 : 1) * 0.25 * p.size * (k % 2 ? p.uy : p.ux));
  }
  /** 찾는 글이 있는 자리들 [네모들…] */
  async redactHits(i, q) { return findIn(await this.text(i), { q, spaces: true }, 5000, undefined, await this.exact(i)).map((h) => h.quads); }
  /** 가릴 곳으로 표시한 내용을 없앤 PDF를 만들고, 다시 읽어 확인한다. 남은 것이 있으면 까닭을 던진다. → { bytes, words, images, places, again } */
  async redacted() {
    if (this.locked) throw new Error(this.locked);
    const { PDFDocument } = await import('pdf-lib'), { redact, check } = await import('./pdf/redact.js'), spots = new Map();
    this.entries.forEach((e, i) => { const q = (e.marks || []).filter((m) => m.type === 'rd').flatMap((m) => m.quads); if (q.length) spots.set(i, q); });
    const made = await this.#make(this.entries.map((e) => (e.marks ? { ...e, marks: e.marks.filter((m) => m.type !== 'rd') } : e))), open = (b) => pdfjs.getDocument({ data: b.slice() }).promise; let src = null;
    const raster = async (i) => {
      src ??= await open(made); const p = await src.getPage(i + 1), k = Math.min(200 / 72, 7000 / Math.max(...[2, 3].map((n) => p.view[n] - p.view[n - 2]))), vp = p.getViewport({ scale: k, rotation: 0 }), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      await p.render({ canvas: c, canvasContext: g, viewport: vp }).promise; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#000';
      for (const q of spots.get(i)) { const r = toRect([Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])], vp.transform); g.fillRect(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.width) + 1, Math.ceil(r.height) + 1); }
      const blob = await new Promise((r) => { c.toBlob(r, 'image/jpeg', 0.9); }); c.width = 0; if (!blob) throw new Error('쪽을 그림으로 바꾸지 못했습니다.'); return { bytes: new Uint8Array(await blob.arrayBuffer()), jpg: true };
    };
    try {
      const doc = await PDFDocument.load(made, { parseSpeed: 1500, updateMetadata: false }), report = await redact(doc, spots, { raster, font: loadFont }); doc.setProducer('OpenDuru');
      const bytes = await doc.save({ objectsPerTick: 1500, updateFieldAppearances: false }), again = await open(bytes);
      try { const bad = await check(PDFDocument, bytes, spots, report, async (i) => pieces(await (await again.getPage(i + 1)).getTextContent())); if (bad) throw new Error(`${bad}. 저장하지 않았습니다.`); } finally { again.loadingTask.destroy(); }
      return { bytes, ...report };
    } finally { src?.loadingTask.destroy(); }
  }

  /** job: 도중에 그만둘 수 있는 일. area: 쪽의 한 부분만 [x, y](화소). 캔버스 크기는 정해져 있다 */
  async #draw(i, canvas, pxScale, forms = false, job = null, area = null) {
    const e = this.entries[i], v = this.view(i, pxScale * CSS_PER_PT), page = await this.#page(e); if (job?.off) throw new Error('그만둠');
    if (!area) { canvas.width = dots(v.width); canvas.height = dots(v.height); }
    const task = page.render({ canvas, ...(area ? { transform: [1, 0, 0, 1, -area[0], -area[1]] } : {}), canvasContext: canvas.getContext('2d'), viewport: v.vp, ...(forms ? { annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS, operationsFilter: noTicks(pdfjs.OPS) } : {}) });
    if (job) job.task = task;
    await task.promise;
  }
  /** 쪽을 통째로 그릴 배율. 메모리에 담을 수 있는 만큼까지만 커진다 */
  baseScale(i, pxScale) { const { width, height } = this.pageSize(i); return capped(width, height, pxScale); }
  /** 쪽 하나를 그린다. 그 사이 다른 배율로 다시 그리게 되면 그만두고 false */
  async drawBase(i, el, canvas, pxScale, cancelled, forms = false) {
    if (pxScale) onGlass(canvas); const job = { pxScale }, was = el.job; if (was && was.pxScale !== pxScale) { was.off = true; was.task?.cancel(); } el.job = job;
    try { await this.#draw(i, canvas, this.baseScale(i, pxScale), forms, job); } catch (e) { release([canvas]); if (job.off || cancelled?.()) return false; throw e; } finally { if (el.job === job) el.job = null; }
    return !job.off && !cancelled?.();
  }
  /** 쪽의 한 부분만 pxScale배로. x, y는 그 배율의 화소 */
  drawArea(i, canvas, pxScale, x, y) { const e = this.entries[i]; return this.#draw(i, onGlass(canvas), pxScale, !!this.sources[e.src].form && !this.locked, null, [x, y]); }

  async renderPage(i, el, pxScale, cancelled) {
    const canvas = document.createElement('canvas'), e = this.entries[i], form = this.sources[e.src].form && !this.locked;
    if (!(await this.drawBase(i, el, canvas, pxScale, cancelled, form))) return;
    const old = canvasesOf(el); el.replaceChildren(canvas); release(old);
    el.__pdf = this;
    this.paint(i, el);
    const [list, widgets] = await Promise.all([this.text(i), form ? this.widgets(i) : []]);
    if ((cancelled && cancelled()) || canvas.parentNode !== el) return;
    const t = this.view(i, el.clientWidth / this.pageSize(i).width * CSS_PER_PT);
    el.querySelectorAll('.pdf-text, .pdf-form').forEach((x) => x.remove());
    if (list.length) el.append(textLayer(list, t.t));
    if (widgets.length) el.append(formLayer(widgets, t, this.forms[e.src] || {}, (name, value) => this.setForm(e.src, name, value)));
    this.onLayer?.(i, el);
  }

  /** 표시와 찾은 곳만 다시 그린다 */
  paint(i, el) {
    const e = this.entries[i]; if (!e || !el.firstChild) return;
    el.querySelectorAll('.pdf-mk, mark.hit').forEach((x) => x.remove());
    const { width, height } = this.pageSize(i), css = el.clientWidth / width, k = capped(width, height, css * Math.min(3, window.devicePixelRatio || 1)), v = this.view(i, k * CSS_PER_PT), base = el.querySelector('canvas');
    const skip = this.hidden?.page === i ? this.hidden.at : -1, marks = (e.marks || []).filter((_, n) => n !== skip);
    for (const only of ['hl', 'rest']) {
      if (!marks.some((m) => (m.type === 'hl') === (only === 'hl'))) continue;
      const c = document.createElement('canvas'); c.className = `pdf-mk ${only}`; c.width = dots(v.width); c.height = dots(v.height);
      drawMarks(c.getContext('2d'), marks, v.t, { images: this.images, only });
      (el.querySelector('.pdf-mk') || el.querySelector('canvas.sharp') || base)?.after(c);
    }
    const t = this.view(i).t;
    this.hits.forEach((h, n) => {
      if (h.page !== i) return;
      for (const q of h.quads) {
        const r = toRect([Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])], t), m = document.createElement('mark'), s = this.pageSize(i);
        m.className = `hit${n === this.currentHit ? ' current' : ''}`; m.dataset.hit = n;
        m.style.cssText = `left:${(r.x / s.width) * 100}%;top:${(r.y / s.height) * 100}%;width:${(r.width / s.width) * 100}%;height:${(r.height / s.height) * 100}%`;
        el.append(m);
      }
    });
  }

  /** 양식 값과 표시 없이 쪽 그대로(스캔 글자 읽기) */
  drawPlain(i, canvas, k) { return this.#draw(i, canvas, k); }
  async renderThumb(i, canvas, width = 240, marks = this.entries[i].marks) {
    const k = width / this.pageSize(i).width;
    await this.#draw(i, canvas, k);
    if (marks) drawMarks(canvas.getContext('2d'), marks, this.view(i, k * CSS_PER_PT).t, { images: this.images });
  }

  /** 쪽의 글 조각(pt 자리). 스캔에서 읽어 둔 글이 있으면 그것 */
  async text(i) {
    const e = this.entries[i], s = this.sources[e.src]; if (e.edits?.length) { const got = await this.#patched(e); return (got.text ??= got.page.getTextContent().then(pieces)); }
    s.texts[e.page] ??= s.pages[e.page].getTextContent().then(pieces).catch((x) => { console.warn('글 읽기', x); return []; });
    const own = await s.texts[e.page];
    return e.ocr && !own.some((p) => p.s.trim()) ? e.ocr : own;
  }
  async widgets(i) {
    const e = this.entries[i], s = this.sources[e.src];
    return (s.widgets[e.page] ??= s.pages[e.page].getAnnotations().then((l) => l.filter((x) => x.subtype === 'Widget' && !x.hidden && x.fieldName)));
  }
  get hasForm() { return !this.locked && this.entries.some((e) => this.sources[e.src].form); }
  setForm(src, name, value) {
    if (JSON.stringify(this.forms[src]?.[name]) === JSON.stringify(value)) return;
    this.change(() => { this.forms = { ...this.forms, [src]: { ...this.forms[src], [name]: value } }; });
    this.onEdit?.();
  }

  /** 모든 쪽에서 찾는다. what: 찾기 창의 조건 */
  async findText(what, limit = 5000) {
    const out = [];
    for (let i = 0; i < this.entries.length && out.length < limit; i++) {
      const t = this.view(i).t;
      for (const h of findIn(await this.text(i), what, limit - out.length)) out.push({ page: i, context: h.context, quads: h.quads, rect: toRect([h.quads[0][0], h.quads[0][1], h.quads[0][6], h.quads[0][7]], t) });
    }
    return out;
  }

  /** 그림(PNG 바이트)을 표시에 쓸 수 있게 넣는다 → 이름 */
  async addImage(bytes, id = `p${this.images.size}_${Date.now().toString(36)}`) {
    this.images.set(id, { bytes, view: await createImageBitmap(new Blob([bytes], { type: 'image/png' })) });
    return id;
  }

  /** 목차 탐색: 붙인 파일마다 든 책갈피를, 지금 쪽 순서에 맞춰 돌려준다. */
  async outline() {
    const { outlineFromPdf } = await import('./toc.js');
    const out = [];
    for (let k = 0; k < this.sources.length; k++) {
      const pageOf = (p) => this.entries.findIndex((e) => e.src === k && e.page === p);
      const items = await outlineFromPdf(this.sources[k].pdf, pageOf);
      if (this.sources.length > 1 && items.length) out.push({ title: this.sources[k].name, level: 1, page: pageOf(0) }), items.forEach((x) => { x.level++; });
      out.push(...items);
    }
    return out;
  }

  async build(indices = null) {
    if (this.locked) throw new Error(this.locked);
    const list = indices ? indices.map((i) => this.entries[i]) : this.entries;
    if (list.some((e) => e.marks?.some((m) => m.type === 'rd'))) throw new Error(RD_WAIT);
    // 고치지 않았으면 연 파일 그대로. 다시 쓰면 전자 서명이 깨진다
    const [s] = this.sources; if (!indices && !s.took && list.length === s.pages.length && !Object.keys(this.forms).length && list.every((e, i) => !e.src && e.page === i && !e.rot && !e.crop && !e.marks?.length && !e.ocr?.length && !e.edits?.length)) return s.bytes.slice();
    return this.#make(list, !!indices);
  }
  #make(list, apart = false) {
    return buildPdf(this.sources.map((s) => s.bytes), list, { forms: this.forms, images: new Map([...this.images].map(([k, v]) => [k, v.bytes])), font: loadFont, like: likeBytes, raster: textPng, textWidth, onWarn: (m) => this.onWarn(m), apart });
  }

  saveFormats() { return [{ ext: 'pdf', label: 'PDF로 저장' }]; }
  defaultExt() { return 'pdf'; }
  async export() { return this.build(); }

  dispose() { for (const p of this.#fixed.values()) p.then((x) => x.pdf?.loadingTask.destroy()).catch(() => {}); for (const s of this.sources) s.pdf.loadingTask.destroy(); for (const v of this.images.values()) v.view.close?.(); }
}

function hasBytes(b, word) { const w = [...word].map((c) => c.charCodeAt(0)); for (let i = b.indexOf(w[0]); i >= 0; i = b.indexOf(w[0], i + 1)) { let k = 1; while (k < w.length && b[i + k] === w[k]) k++; if (k === w.length) return true; } return false; }
/** 넣을 글꼴에 없는 글자(한자 등)가 든 글은 화면에 보이는 대로 그림으로 만든다. box: 글의 제 좌표 네모 → PNG 바이트 */
async function textPng(m, box) {
  const k = Math.min(8, 3000 / Math.max(box[2] - box[0], box[3] - box[1])), c = document.createElement('canvas');
  c.width = Math.ceil((box[2] - box[0]) * k); c.height = Math.ceil((box[3] - box[1]) * k);
  drawMarks(c.getContext('2d'), [{ ...m, x: 0, y: 0, rot: 0, angle: m.angle != null ? 0 : undefined, op: 1 }], [k, 0, 0, -k, -box[0] * k, box[3] * k]);
  return new Uint8Array(await (await new Promise((r) => { c.toBlob(r, 'image/png'); })).arrayBuffer());
}
/** 화면의 글꼴로 잰 글의 폭 */
let pen = null;
export function textWidth(s, size) { pen ??= document.createElement('canvas').getContext('2d'); pen.font = `100px "Pretendard Variable"`; return (pen.measureText(s).width * size) / 100; }
