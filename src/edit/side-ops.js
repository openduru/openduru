// 본문 밖의 글(머리말·꼬리말·각주·미주)을 고치는 엔진 쪽 층.
// 자리(pos)에 box가 있으면 본문이 아니라 이 글 상자 안이다: { sec, para, off, cell: null, box }
// - 머리말·꼬리말: box = { kind: 'header' | 'footer', apply, page }  apply 0 양쪽, 1 짝수 쪽, 2 홀수 쪽
// - 각주·미주:     box = { kind: 'footnote' | 'endnote', host, ctrl, page, min }  host 문단의 ctrl번째 개체, min 번호 뒤 첫 자리
// 글이 짧아서 줄·고르기·위아래 옮기기는 글자마다 커서 자리를 물어 셈한다.

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
export const isNote = (box) => box?.kind === 'footnote' || box?.kind === 'endnote';
export const sameSide = (a, b) => (!a && !b) || (!!a && !!b && a.kind === b.kind && a.apply === b.apply && a.host === b.host && a.ctrl === b.ctrl);

/** 세로쓰기 각주의 커서를 눕혀 가로쓰기처럼 셈한다(줄을 따라가는 쪽이 x, 다음 줄이 y) */
const flat = (r) => (r?.lying ? { ...r, x: r.y, y: -r.x - r.width, height: r.width } : r);

export class SideOps {
  constructor(doc) { this.doc = doc; this.cache = null; }
  /** 엔진 함수에 넘길 앞자리 */
  #to(p) { const b = p.box; return isNote(b) ? [p.sec, b.host, b.ctrl] : [p.sec, b.kind === 'header', b.apply]; }
  /** 머리말 함수 이름과 각주 함수 이름 가운데 맞는 것 */
  #call(p, hf, note, ...rest) { return parse(this.doc[isNote(p.box) ? note : hf](...this.#to(p), ...rest)); }

  texts(p) {
    if (isNote(p.box)) return parse(this.doc.getFootnoteInfo(...this.#to(p))).texts;
    const first = parse(this.doc.getHeaderFooterParaInfo(...this.#to(p), 0)), out = [first.text];
    for (let i = 1; i < first.paraCount; i++) out.push(parse(this.doc.getHeaderFooterParaInfo(...this.#to(p), i)).text);
    return out;
  }
  paraCount(p) { return this.texts(p).length; }
  text(p) { const t = this.texts(p)[p.para]; if (t == null) throw new Error('없는 문단'); return t; }
  len(p) { return [...this.text(p)].length; }
  /** 이 문단에서 커서가 갈 수 있는 첫 자리(각주 번호 앞에는 못 간다) */
  min(p) { return p.para === 0 && isNote(p.box) ? Math.min(p.box.min ?? 2, this.len(p)) : 0; }

  rect(p) {
    const r = isNote(p.box) ? parse(this.doc.getCursorRectInNote(...this.#to(p), p.para, p.off)) : parse(this.doc.getCursorRectInHeaderFooter(...this.#to(p), p.para, p.off, p.box.page ?? -1));
    return r && r.pageIndex != null ? r : null;
  }
  charProps(p) { return this.#call(p, 'getCharPropertiesInHeaderFooter', 'getCharPropertiesInFootnote', p.para, Math.max(this.min(p), Math.min(p.off, Math.max(0, this.len(p) - 1)))); }
  paraProps(p) { return this.#call(p, 'getParaPropertiesInHf', 'getParaPropertiesInFootnote', p.para); }

  /** 모든 글자 자리를 줄로 묶는다 [{ para, page, y, h, at: [[off, x], ...] }] */
  lines(p, version = 0) {
    const key = JSON.stringify([this.#to(p), p.box.kind, p.box.page, version]);
    if (this.cache?.key === key) return this.cache.lines;
    const lines = [];
    this.texts(p).forEach((t, para) => {
      const q = { ...p, para };
      for (let off = this.min(q); off <= [...t].length; off++) {
        const r = flat(this.rect({ ...q, off })), l = lines[lines.length - 1];
        if (!r) continue;
        if (l && l.para === para && l.page === r.pageIndex && Math.abs(l.y - r.y) < Math.max(l.h, r.height) * 0.6 && r.x >= l.at[l.at.length - 1][1] - 0.5) { l.at.push([off, r.x]); l.y = Math.min(l.y, r.y); l.h = Math.max(l.h, r.height); } else lines.push({ para, page: r.pageIndex, y: r.y, h: r.height, at: [[off, r.x]], lying: r.lying });
      }
    });
    this.cache = { key, lines };
    return lines;
  }
  #lineOf(p, v) { const ls = this.lines(p, v); return Math.max(0, ls.findIndex((l) => l.para === p.para && p.off <= l.at[l.at.length - 1][0] && p.off >= l.at[0][0])); }
  lineInfo(p, v) { const ls = this.lines(p, v), i = this.#lineOf(p, v), l = ls[i], same = ls.filter((x) => x.para === p.para); return l ? { lineIndex: same.indexOf(l), lineCount: same.length, charStart: l.at[0][0], charEnd: l.at[l.at.length - 1][0] } : { charStart: 0, charEnd: this.len(p) }; }
  static near(l, x) { return l.at.reduce((a, b) => (Math.abs(b[1] - x) < Math.abs(a[1] - x) ? b : a))[0]; }
  vertical(p, delta, prefX, v) {
    const ls = this.lines(p, v), i = this.#lineOf(p, v), l = ls[i + delta], x = prefX >= 0 ? prefX : flat(this.rect(p))?.x ?? 0;
    return l ? { pos: { ...p, para: l.para, off: SideOps.near(l, x) }, preferredX: x } : null;
  }
  /** 쪽 안 한 점에서 가장 가까운 글 자리 */
  hit(p, x, y, v) {
    let best = null, d = Infinity;
    if (this.lines(p, v)[0]?.lying) [x, y] = [y, -x];
    for (const l of this.lines(p, v)) { const k = y < l.y ? l.y - y : y > l.y + l.h ? y - l.y - l.h : 0; if (k < d) { d = k; best = l; } }
    return best ? { ...p, para: best.para, off: SideOps.near(best, x) } : { ...p, para: 0, off: 0 };
  }
  selectionRects(a, b, v) {
    const out = [], n = (q) => q.para * 1e5 + q.off;
    for (const l of this.lines(a, v)) {
      const inside = l.at.filter(([off]) => n({ para: l.para, off }) >= n(a) && n({ para: l.para, off }) <= n(b));
      if (!inside.length || (inside.length === 1 && a.para === b.para)) continue;
      const r = { pageIndex: l.page, x: inside[0][1], y: l.y, width: Math.max(4, inside[inside.length - 1][1] - inside[0][1]), height: l.h };
      out.push(l.lying ? { pageIndex: r.pageIndex, x: -r.y - r.height, y: r.x, width: r.height, height: r.width, lying: true } : r);
    }
    return out;
  }

  // ---------------- 고치기 ----------------
  insert(p, line) { const r = this.#call(p, 'insertTextInHeaderFooter', 'insertTextInFootnote', p.para, Math.max(this.min(p), p.off), line); return { ...p, off: r.charOffset ?? p.off + [...line].length }; }
  split(p) { const r = this.#call(p, 'splitParagraphInHeaderFooter', 'splitParagraphInFootnote', p.para, Math.max(this.min(p), p.off)); return { ...p, para: r.hfParaIndex ?? r.fnParaIndex ?? p.para + 1, off: 0 }; }
  mergeBack(p) { if (p.para <= 0) return p; const join = this.len({ ...p, para: p.para - 1 }); this.#call(p, 'mergeParagraphInHeaderFooter', 'mergeParagraphInFootnote', p.para); return { ...p, para: p.para - 1, off: join }; }
  #cut(p, from, to) { from = Math.max(this.min(p), from); if (to > from) this.#call(p, 'deleteTextInHeaderFooter', 'deleteTextInFootnote', p.para, from, to - from); return from; }
  deleteRange(a, b) {
    if (a.para === b.para) return { ...a, off: this.#cut(a, a.off, b.off) };
    this.#cut(b, 0, b.off);
    for (let k = b.para - 1; k > a.para; k--) this.#cut({ ...a, para: k }, 0, this.len({ ...a, para: k }));
    const off = this.#cut(a, a.off, this.len(a));
    for (let k = b.para; k > a.para; k--) this.mergeBack({ ...a, para: k });
    return { ...a, off };
  }
  applyChar(p, s, e, json) {
    s = Math.max(this.min(p), s);
    if (e <= s) return;
    if (isNote(p.box)) this.doc.applyCharFormatInFootnote(...this.#to(p), p.para, s, e, json); else this.doc.applyCharFormatInHeaderFooter(...this.#to(p), p.para, s, p.para, e, json);
  }
  applyPara(p, json) { this.#call(p, 'applyParaFormatInHf', 'applyParaFormatInFootnote', p.para, json); }

  // ---------------- 만들기·찾기 ----------------
  /** 이 쪽의 머리말(꼬리말) 끝 자리. 없으면 만든다. apply를 주면 그 종류로 */
  openHeader(page, header, apply = null) {
    const t = parse(this.doc.getHeaderFooterEditTarget(page, header)), sec = t.sectionIndex ?? 0, kind = apply ?? t.applyTo ?? 0;
    if (!parse(this.doc.getHeaderFooter(sec, header, kind)).exists) this.doc.createHeaderFooter(sec, header, kind);
    const p = { sec, para: 0, off: 0, cell: null, box: { kind: header ? 'header' : 'footer', apply: kind, page } }, n = this.paraCount(p) - 1;
    return { ...p, para: n, off: this.len({ ...p, para: n }) };
  }
  headerExists(page, header) { try { const t = parse(this.doc.getHeaderFooterEditTarget(page, header)); return parse(this.doc.getHeaderFooter(t.sectionIndex ?? 0, header, t.applyTo ?? 0)).exists; } catch { return false; } }
  /** 본문 문단의 각주·미주 안 첫 자리. end면 글 끝 */
  openNote(sec, host, ctrl, end = false) {
    const i = parse(this.doc.getNoteEditInfo(sec, host, ctrl)), p = { sec, para: 0, off: i.charOffset ?? 2, cell: null, box: { kind: i.kind, host, ctrl, page: i.pageNum, min: i.charOffset ?? 2 } };
    if (!end) return p;
    const n = this.paraCount(p) - 1;
    return { ...p, para: n, off: this.len({ ...p, para: n }) };
  }
  insertNote(p, kind, off = p.off) { const r = parse(this.doc[kind === 'endnote' ? 'insertEndnote' : 'insertFootnote'](p.sec, p.para, off)); return this.openNote(p.sec, r.paraIdx ?? p.para, r.controlIdx, true); }
  /** 한 점이 머리말·꼬리말 자리인가 → { header, sec, apply } */
  headerAt(page, x, y) { try { const r = parse(this.doc.hitTestHeaderFooter(page, x, y)); return r.hit ? { header: r.isHeader, sec: r.sectionIndex, apply: r.applyTo } : null; } catch { return null; } }
  /** 한 점이 각주·미주 글이면 그 안의 자리 */
  noteAt(page, x, y, v) {
    try {
      const f = parse(this.doc.hitTestFootnote(page, x, y)); // hitTestInFootnote는 본문을 눌러도 맞았다고 한다
      if (f.hit) { const i = parse(this.doc.getPageFootnoteInfo(page, f.footnoteIndex)); return this.hit(this.openNote(i.sectionIdx ?? i.sectionIndex ?? 0, i.paraIdx ?? i.paraIndex, i.controlIdx ?? i.controlIndex), x, y, v); }
      const b = parse(this.doc.hitTest(page, x, y));
      if (b.parentParaIndex != null || b.paragraphIndex < this.doc.getParagraphCount(b.sectionIndex)) return null;
      const s = parse(this.doc.getEndnoteSourceAt(b.sectionIndex, b.paragraphIndex));
      return s.ok && !s.notePath?.length ? this.hit(this.openNote(s.sectionIdx, s.paraIdx, s.noteControlIdx), x, y, v) : null;
    } catch { return null; }
  }
  /** 본문의 각주 번호를 눌렀나 */
  markerAt(page, x, y) { try { const m = parse(this.doc.hitTestBodyFootnoteMarker(page, x, y)); return m.hit ? { sec: m.sectionIndex, para: m.paragraphIndex, ctrl: m.controlIndex, box: m.bbox } : null; } catch { return null; } }
  /** 고치던 상자를 지운다 */
  remove(p) { if (p.box.master != null) this.doc.deleteMasterPage(p.sec, p.box.apply); else if (isNote(p.box)) this.doc.deleteFootnote(...this.#to(p)); else this.doc.deleteHeaderFooter(...this.#to(p)); }
  /** 머리말에 자동으로 바뀌는 글을 넣는다. 1 쪽 번호, 2 전체 쪽수, 3 파일 이름 */
  field(p, type) { const r = parse(this.doc.insertFieldInHf(...this.#to(p), p.para, p.off, type)); return { ...p, off: r.charOffset ?? p.off + 1 }; }
}
