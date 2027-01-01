// 워드 문서 어댑터. 처음에는 엔진이 만든 전체 PDF로 보여 주고, 고친 뒤에는 바뀐 쪽만 한 쪽짜리 PDF로 받아 바꾼다.
import { PdfAdapter } from '../pdf-doc.js';
import { pdfjs } from '../pdfjs.js';
import { textLayer } from '../pdf/text.js';
import { canvasesOf, release } from '../page-canvas.js';
import { WordSession } from './session.js';
import { readLine, readCell, readFloat } from './layout.js';

const PX = 96 / 72;
// 고칠 때마다 한 쪽짜리 PDF를 읽으니 일꾼 하나를 계속 쓴다(새로 띄우면 글자마다 느려진다)
let worker = null;
const read = (data) => pdfjs.getDocument({ data, worker: (worker ||= new pdfjs.PDFWorker({ name: 'word' })) }).promise;

export class WordAdapter extends PdfAdapter {
  pages = []; // [너비 pt, 높이 pt, 모습 번호]
  #lines = new Map(); // 쪽 → { ver, list: 줄, cells: 표 칸, floats: 띄운 그림 }
  #dirty = false; #wait = new Map();
  edits = 0; hold = 0; last = null; // 아직 엔진에 들어가지 않은 고치기의 수와 그 마지막 것

  get busy() { return this.hold > 0; }
  /** 시킨 고치기가 모두 들어갈 때까지. 다른 탭으로 옮긴 뒤에도 들어간다 */
  async idle() { while (this.hold) await this.last; }
  /** bytes가 없으면 새 문서 */
  static async open(bytes, name, spawn, signal) {
    const a = new WordAdapter(name);
    a.session = new WordSession(spawn); signal?.addEventListener('abort', () => a.session.close());
    const r = await a.session.open(bytes);
    a.info = r.a.info;
    a.pages = r.a.pages;
    try { a.entries = (await a.load(r.bin.slice(), name, undefined, signal)).map((e, i) => ({ ...e, ver: a.pages[i]?.[2] })); } catch (e) { a.session.close(); throw e; }
    a.readOnlyReason = a.info.locked || null;
    a.body = a.info.stories.findIndex((n) => /^word\/document/i.test(n));
    return a;
  }

  get dirty() { return this.#dirty; }
  set dirty(on) { this.#dirty = !!on; }
  get hasForm() { return false; }

  /** 이 문단이 든 부분: 'body' | 'header' | 'note' */
  place(para) { const k = Math.floor(para / 1e6), n = this.info.stories[k] || ''; return k === this.body ? 'body' : /\/(header|footer)/i.test(n) ? 'header' : 'note'; }

  pageCount() { return this.pages.length; }
  pageSize(i) { const p = this.pages[i] || this.pages[0]; return { width: p[0] * PX, height: p[1] * PX }; }
  view(i, k) { return super.view(this.entries[i] ? i : 0, k); }

  /** 엔진의 답을 받아들인다 → { count: 쪽 수나 크기가 바뀜, changed: 모습이 바뀐 쪽 } */
  async take({ a, bin }) {
    const old = this.pages, now = a.pages || old;
    if (a.stories) this.info.stories = a.stories; // 머리말이나 각주를 처음 만들면 늘어난다
    if (a.styles) this.info.styles = a.styles; // 스타일을 만들거나 이름을 바꾸면, 또 그것을 되돌리면 달라진다
    const more = (list, i) => list?.find((x) => x[0] === i)?.[1] || [];
    for (const [i, lines] of a.lines || []) this.#lines.set(i, { ver: now[i][2], list: lines.map(readLine), cells: more(a.cells, i).map(readCell), floats: more(a.floats, i).map(readFloat) });
    const fresh = await Promise.all((a.pdf || []).map(async ([i, ver, at, len]) => [i, ver, await read(bin.slice(at, at + len))]));
    for (const [i, ver, pdf] of fresh) {
      const src = this.sources.length;
      this.sources.push({ name: this.name, bytes: null, pdf, pages: [await pdf.getPage(1)], texts: [], widgets: [], form: false });
      this.entries[i] = { src, page: 0, rot: 0, ver };
    }
    this.pages = now;
    this.entries.length = Math.min(this.entries.length, now.length);
    if (fresh.length) this.#sweep();
    const count = old.length !== now.length || now.some((p, i) => p[0] !== old[i][0] || p[1] !== old[i][1]);
    return { count, changed: now.flatMap((p, i) => (old[i]?.[2] === p[2] ? [] : [i])) };
  }
  /** 더는 보이지 않는 한 쪽짜리 PDF를 치운다. 그리는 중일 수 있어 조금 뒤에 */
  #sweep() {
    clearTimeout(this.sweepTimer);
    this.sweepTimer = setTimeout(() => {
      const used = new Set(this.entries.map((e) => e?.src));
      this.sources.forEach((s, k) => { if (k && s && !used.has(k)) { s.pdf.loadingTask.destroy(); this.sources[k] = null; } });
    }, 3000);
  }

  fresh(i) { return this.entries[i]?.ver === this.pages[i]?.[2]; }
  have() { return this.pages.flatMap((p, i) => (this.fresh(i) ? [[i, p[2]]] : [])); }
  /** 그 쪽의 줄들. 아직 없으면 null */
  linesOf(i) { return this.#known(i)?.list || null; }
  cellsOf(i) { return this.#known(i)?.cells || []; }
  floatsOf(i) { return this.#known(i)?.floats || []; }
  #known(i) { const l = this.#lines.get(i); return l && l.ver === this.pages[i]?.[2] ? l : null; }

  /** 쪽들의 그림과 줄 자리를 지금 문서에 맞춘다. 같은 쪽을 함께 부르면 한 번만 묻는다 */
  async look(list, draw = true) {
    const need = list.filter((i) => i < this.pages.length && (!this.linesOf(i) || (draw && !this.fresh(i))));
    if (!need.length) return;
    const key = `${need}/${draw}`;
    if (!this.#wait.has(key)) this.#wait.set(key, this.session.ask({ op: 'look', view: need, have: this.have(), draw }).then((r) => this.take(r)).finally(() => this.#wait.delete(key)));
    await this.#wait.get(key);
  }

  async renderPage(i, el, pxScale, cancelled) {
    await this.look([i]);
    if (cancelled?.() || !this.entries[i]) return;
    const canvas = document.createElement('canvas'), at = this.entries[i];
    if (!(await this.drawBase(i, el, canvas, pxScale, cancelled)) || (this.entries[i] !== at && el.querySelector('canvas'))) return; // 그리는 동안 더 새 그림이 왔다
    const keep = [...el.children].filter((x) => x.matches('.od-caret, .od-sel, .od-comp, .od-cell'));
    const old = canvasesOf(el); el.replaceChildren(canvas, ...keep); release(old);
    el.__pdf = this;
    this.paint(i, el);
    if (this.readOnlyReason) { // 보기만 하는 문서는 PDF처럼 글을 긁을 수 있게
      const t = this.view(i, (el.clientWidth / this.pageSize(i).width) * PX);
      el.append(textLayer(await this.text(i), t.t));
    }
    this.afterPaint?.(i, el);
  }
  async renderThumb(i, canvas, width) { await this.look([i]); if (this.entries[i]) await super.renderThumb(i, canvas, width, null); }

  paint(i, el) {
    if (!el.firstChild) return;
    el.querySelectorAll('mark.hit').forEach((x) => x.remove());
    const s = this.pageSize(i);
    this.hits.forEach((h, n) => {
      if (h.page !== i) return;
      for (const r of h.rects) {
        const m = document.createElement('mark');
        m.className = `hit${n === this.currentHit ? ' current' : ''}`; m.dataset.hit = n;
        m.style.cssText = `left:${(r.x / s.width) * 100}%;top:${(r.y / s.height) * 100}%;width:${(r.width / s.width) * 100}%;height:${(r.height / s.height) * 100}%`;
        el.append(m);
      }
    });
  }

  async findText({ q, caseSensitive, word }, limit = 5000) {
    const { a } = await this.session.ask({ op: 'find', q, case: !!caseSensitive, word: !!word, limit });
    const list = a.filter((h) => h[5] != null);
    await this.look([...new Set(list.map((h) => h[5]))], false);
    const { rectsOf } = await import('./layout.js');
    return list.map(([para, from, to, context, locked, page]) => {
      const rects = rectsOf(this.linesOf(page) || [], [para, from], [para, to]);
      return { page, context, locked, at: [para, from], to: [para, to], rects, rect: rects[0] || { x: 0, y: 0, width: 1, height: 1 } };
    });
  }

  /** 목차. 고친 뒤에는 지금 문서로 다시 만든다 */
  async outline() {
    const { outlineFromPdf } = await import('../toc.js'), own = this.edits ? await read(await this.build()) : null;
    try { return await outlineFromPdf(own || this.sources[0].pdf, (p) => p); } finally { own?.loadingTask.destroy(); }
  }

  async export(ext) {
    if (ext === 'docx') return this.session.save();
    return this.build();
  }
  async build() { return (await this.session.ask({ op: 'pdf' })).bin.slice(); }
  saveFormats() { return [{ ext: 'docx', label: '워드 문서로 저장' }]; }
  defaultExt() { return 'docx'; }
  dispose() { clearTimeout(this.sweepTimer); this.session.close(); for (const s of this.sources) s?.pdf.loadingTask.destroy(); }
}
