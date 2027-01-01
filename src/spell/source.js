// 맞춤법 검사가 문서를 보는 창구. 한글과 워드 문서를 같은 모양으로 읽고 고친다.
// 항목 { p 또는 id, text }: 문단 하나. 자리는 글자 번호(자바스크립트 문자열 기준).
import { at, cmp, sameBox } from '../edit/doc-ops.js';
import { walk } from '../edit/find-ops.js';
import { sidePlaces } from '../edit/privacy-ops.js';
import { rectsOf } from '../word/layout.js';

/** 한글 문서 */
export class HwpSource {
  constructor(editor) { this.ed = editor; this.ops = editor.ops; }
  get alive() { return this.ed.ops === this.ops && this.ed.enabled; }
  get version() { return this.ops.version; }
  get busy() { return this.ed.composing; }
  get viewer() { return this.ed.viewer; }
  async idle() {}
  async list() { const out = []; for (const { p } of walk(this.ops)) { const text = this.ops.shownText(p); if (/[가-힣]/.test(text)) out.push({ p, text }); } for (const { p, text } of sidePlaces(this.ops)) if (/[가-힣]/.test(text)) out.push({ p, text }); return out; } // 머리말·꼬리말·각주·미주는 본문 뒤에
  #ends(item, from, to) { return [at(item.p, item.p.para, from), at(item.p, item.p.para, to)]; }
  /** 두 문단이 같은 상자(본문, 한 칸, 한 각주)에 있는가 */
  together(a, b) { return sameBox(a.p, b.p); }
  /** 화면의 자리 [{ page, x, y, width, height }] */
  rects(item, from, to) { try { return (this.ops.selectionRects(...this.#ends(item, from, to)) || []).map((r) => ({ page: r.pageIndex, x: r.x, y: r.y, width: r.width, height: r.height })); } catch { return []; } }
  /** 고친 뒤 다시 재기 전까지, 이 자리의 표시가 아직 맞는가(커서보다 위인가) */
  above(r) { const c = this.ed.caretRect; return !c || r.page < c.pageIndex || (r.page === c.pageIndex && (r.y + r.height <= c.y + 1 || (r.y < c.y + c.height && r.x + r.width <= c.x))); }
  same(item, text) { try { return this.ops.shownText(item.p) === text; } catch { return false; } }
  show(item, from, to, focus = false) {
    const { box } = item.p;
    if (box && box.page == null) try { const r = this.ops.rect(at(item.p, item.p.para, to)); if (r) item.p = { ...item.p, box: { ...box, page: r.pageIndex } }; } catch { /* 화면에 없는 머리말 */ }
    this.ed.select(...this.#ends(item, from, to), { focus });
  }
  /** 한꺼번에 바꾼다(되돌리기 한 번). list: [{ item, from, to, text }] */
  async replace(list) {
    const back = [...list].sort((a, b) => cmp(b.item.p, a.item.p) || b.from - a.from);
    let end = null;
    this.ed.edit((c) => {
      for (const h of back) end = this.#put(h);
      return list.length === 1 && !end.box === !c.box ? end : { ...c, off: 0 };
    }, list.length > 1 ? { table: true, batch: true } : undefined);
  }
  #put({ item, from, to, text }) {
    const [a, b] = this.#ends(item, from, to), { ops } = this, shape = ops.charShape(a);
    // 앞뒤로 같은 글은 두고 달라진 글자만 바꾼다(글자마다 다른 모양이 덜 흐트러진다)
    const old = ops.shownText(item.p).slice(from, to);
    let i = 0, j = 0;
    while (i < old.length && i < text.length && old[i] === text[i]) i++;
    while (j < old.length - i && j < text.length - i && old.at(-1 - j) === text.at(-1 - j)) j++;
    const s = at(a, a.para, from + i), put = text.slice(i, text.length - j), own = i ? shape : ops.charShape(s);
    ops.replaceShort(s, b.off - j - s.off, put);
    if (put) ops.applyCharShape(s, at(s, s.para, s.off + put.length), own);
    return at(a, a.para, from + text.length);
  }
  /** 커서가 든 문단과 자리, 고른 글 */
  async caret(list) {
    const c = this.ed.caret, a = this.ed.anchor; if (!c) return { index: 0, off: 0 };
    const find = (p) => list.findIndex(({ p: q }) => q.para === p.para && sameBox(q, p) && q.sec === p.sec), i = find(c);
    if (a && (a.para !== c.para || a.off !== c.off) && sameBox(a, c)) { const [s, e] = cmp(a, c) < 0 ? [a, c] : [c, a]; return { index: Math.max(0, find(s)), off: s.off, sel: [{ para: s.para, off: s.off }, { para: e.para, off: e.off }], holds: ({ p }, from, to) => sameBox(p, s) && p.sec === s.sec && (p.para > s.para || (p.para === s.para && from >= s.off)) && (p.para < e.para || (p.para === e.para && to <= e.off)) }; }
    if (i >= 0) return { index: i, off: c.off };
    if (c.box) return { index: 0, off: 0 };
    const k = list.findIndex(({ p }) => !p.cell && (p.sec > c.sec || (p.sec === c.sec && p.para >= (c.cell ? c.cell.ppi : c.para))));
    return { index: Math.max(0, k), off: 0 };
  }
  /** 치고 있는 문단: { item, off } */
  typing() { const c = this.ed.caret; if (!c || c.box || this.ed.anchor) return null; try { return { item: { p: at(c, c.para, 0), text: this.ops.shownText(c) }, off: c.off }; } catch { return null; } }
  get undone() { return !!this.ed.history?.canRedo; }
}

const cps = (s, i) => [...s.slice(0, i)].length;
/** 워드 문서. 엔진의 글자 번호는 유니코드 글자 하나가 하나다 */
export class WordSource {
  constructor(word) { this.ed = word; this.a = word.adapter; }
  get alive() { return this.ed.adapter === this.a && this.ed.enabled; }
  get version() { return this.a.edits; }
  get busy() { return !!this.ed.comp || this.ed.waiting > 0; }
  get viewer() { return this.ed.viewer; }
  async idle() { await this.ed.chain; }
  async list() { const { a } = await this.a.session.ask({ op: 'texts' }); return a.filter(([, t]) => /[가-힣]/.test(t)).map(([id, text]) => ({ id, text })); }
  #ends(item, from, to) { return [[item.id, cps(item.text, from)], [item.id, cps(item.text, to)]]; }
  /** 지금 줄 자리를 아는 쪽에서만. 쪽이 바뀌면 그때 다시 묻는다 */
  rectsOn(page, item, from, to) { const lines = this.a.linesOf(page); return lines ? rectsOf(lines, ...this.#ends(item, from, to)).map((r) => ({ page, ...r, height: Math.min(r.height, Math.max(4, r.foot - r.y)) })) : []; } // 줄 간격이 넓어도 글자 바로 아래에
  known({ item, h }) { const c = this.ed.caret; return !c || item.id < c[0] || (item.id === c[0] && cps(item.text, h.to) <= c[1]); }
  same() { return true; }
  together() { return true; }
  show(item, from, to, focus = false) { this.ed.select(...this.#ends(item, from, to), { focus }); }
  #span({ item, from, to }) { const [a, b] = this.#ends(item, from, to); return [...a, b[1]]; }
  async replace(list) {
    const back = [...list].sort((a, b) => b.item.id - a.item.id || b.from - a.from), one = list.length === 1 && list[0];
    if (one) { const [a, b] = this.#ends(one.item, one.from, one.to); await this.ed.swap(a, b, one.text); return; }
    await this.ed.edit([...new Set(back.map((h) => h.text))].length === 1 ? { t: 'replace', list: back.map((h) => this.#span(h)), text: back[0].text } : back.map((h) => ({ t: 'replace', list: [this.#span(h)], text: h.text })));
  }
  async caret(list) {
    const c = this.ed.caret, a = this.ed.anchor, before = a && (a[0] < c[0] || (a[0] === c[0] && a[1] < c[1])), [s, e] = !a ? [c, c] : before ? [a, c] : [c, a];
    const i = Math.max(0, list.findIndex((x) => x.id >= s[0])), it = list[i], off = it?.id === s[0] ? [...it.text].slice(0, s[1]).join('').length : 0;
    return { index: i, off, ...(a ? { holds: (x, from, to) => { const [p, q] = this.#ends(x, from, to); return (p[0] > s[0] || (p[0] === s[0] && p[1] >= s[1])) && (q[0] < e[0] || (q[0] === e[0] && q[1] <= e[1])); } } : {}) };
  }
  typing() {
    const c = this.ed.caret; if (!c || this.ed.anchor || this.busy) return null;
    const cs = this.ed.textOf(c[0]); if (!cs.length || cs.includes(undefined)) return null;
    return { item: { id: c[0], text: cs.join('') }, off: cs.slice(0, c[1]).join('').length };
  }
  get undone() { return !!this.ed.now?.redo; }
}
