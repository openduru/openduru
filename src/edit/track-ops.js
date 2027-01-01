// 변경 내용 추적: 넣은 글과 지운 글을 기록하며 고친다.
// 켜져 있으면 넣은 글에는 '넣음'을 달고, 지울 글은 없애지 않고 '지움'만 단다. 내가 이번에 넣은 글을 지울 때만 정말 지운다.
// 꺼져 있어도 기록이 든 문서면 새 글이 옆 글의 기록을 물려받지 않게 벗긴다.
// 기록하는 것은 본문·표 칸·글상자·머리말·꼬리말·각주·미주의 글과 문단 나누기, 그리고 표·그림·도형·수식·각주를 통째로 넣고 지운 것이다.
// 표의 줄과 칸, 모양을 바꾼 것은 적을 자리가 한글 파일에 없어(넣음·지움·글자 모양·문단 모양 네 가지뿐이다) 남기지 않는다.
import { DocOps, at, cmp, sameBox } from './doc-ops.js';
import { isNote } from './side-ops.js';

const J = JSON.parse;
/** 글이 놓인 곳을 엔진에 알리는 글: 본문은 빈 글, 칸은 칸 경로, 머리말·각주는 그 상자 */
const path = (p) => (p.box ? JSON.stringify(isNote(p.box) ? { kind: p.box.kind, host: p.box.host, ctrl: p.box.ctrl } : { kind: p.box.kind, apply: p.box.apply }) : p.cell ? JSON.stringify(p.cell.path) : '');
const top = (p) => (p.cell ? p.cell.ppi : p.para);
export const zone = () => -new Date().getTimezoneOffset();
const now = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].join();
const STRUCK = '\uFFFC'; // 지운 글을 읽는 도구에 보일 자리. 글자 수는 그대로다

/** 개체를 새로 넣는 엔진 함수. 앞 셋은 (구역, 문단, …)을 받고 답에 개체 번호를 준다 */
const PUTS = ['createTable', 'createTableInCellByPath', 'insertPicture', 'insertEquation', 'insertChart', 'insertFootnote', 'insertEndnote', 'createShapeControl'];
const watched = new WeakMap(); // 문서 → 지금 그 문서를 고치는 TrackOps
/** 개체를 넣는 일은 여러 파일이 엔진을 바로 불러서 하므로, 문서의 그 함수들이 끝난 뒤에 기록을 단다 */
function watch(doc, ops) {
  const had = watched.has(doc); watched.set(doc, ops); if (had) return;
  for (const name of PUTS) {
    const put = doc[name]; if (typeof put !== 'function') continue;
    doc[name] = function (...args) { const n = name === 'createTable' ? this.getParagraphCount(args[0]) : 0, r = put.apply(this, args); try { watched.get(this)?.noteObject(name, args, typeof r === 'string' ? J(r) : r, n); } catch (e) { if (e?.engineStopped) throw e; console.warn('개체의 변경 기록', e); } return r; };
  }
}

export class TrackOps extends DocOps {
  #inside = 0;
  /** who: 기록에 남길 이름을 주는 함수 */
  constructor(doc, who = () => '') {
    super(doc);
    this.who = who;
    this.traced = false; // 방금 한 고치기를 기록했는가
    this.reload();
    if (typeof doc.trackMarkControl === 'function') watch(doc, this);
  }

  /** 문서에 적힌 상태를 다시 읽는다 */
  reload() {
    const s = typeof this.doc.trackState === 'function' ? J(this.doc.trackState()) : { recording: false, entries: [] };
    this.recording = s.recording; this.tracked = s.entries.length > 0;
  }
  setRecording(on) { this.doc.setTrackRecording(!!on, zone()); this.recording = !!on; }
  restore(id) { const r = super.restore(id), on = this.recording; this.reload(); if (this.recording !== on) this.setRecording(on); return r; } // 켜고 끈 것은 되돌리지 않는다

  /** 기록하지 않고 고친다(개인 정보 가리기처럼 옛 글이 남으면 안 되는 일) */
  raw(fn) { this.#inside++; try { return fn(); } finally { this.#inside--; } }
  #plain(p) { return this.#inside > 0 || !(this.recording || this.tracked); }

  #mark(q, from, to, end, action) {
    if (this.doc.trackMark(q.sec, top(q), path(q), from, to, end, action, this.who() || '이름 없음', now())) this.steady = false;
    if (action !== 'clear') this.tracked = true;
  }
  #added(a, b) {
    if (this.recording) this.traced = true;
    if (!b || !sameBox(a, b) || cmp(a, b) >= 0) return;
    for (let k = a.para; k <= b.para; k++) {
      const q = at(a, k, 0), last = k === b.para, from = k === a.para ? a.off : 0, to = last ? b.off : this.len(q);
      if (to > from || !last) this.#mark(q, from, to, !last, this.recording ? 'insert' : 'clear');
    }
  }
  #runs(q) { return J(this.doc.trackRuns(q.sec, top(q), path(q))); }
  /** 이 기록이 내가 넣고 아직 지우지 않은 것인가 */
  #mine() {
    const s = J(this.doc.trackState()), me = s.authors.indexOf(this.who() || '이름 없음') + 1;
    return (t) => me > 0 && t.ins > 0 && !t.del && s.entries[t.ins - 1]?.author === me;
  }
  /** a~b를 지운 것으로 적는다. 내가 넣은 글은 정말 지운다 → 지운 곳 바로 뒤의 자리 */
  #erase(a, b) {
    const mine = this.#mine(); let end = b;
    this.traced = true;
    this.raw(() => {
      for (let k = b.para; k >= a.para; k--) {
        const q = at(a, k, 0), n = this.len(q), from = Math.max(k === a.para ? a.off : 0, q.box ? this.side.min(q) : 0), to = k === b.para ? b.off : n, r = this.#runs(q);
        if (k < b.para) {
          if (mine(r.end)) { super.mergeBack(at(a, k + 1, 0)); end = at(end, end.para - 1, end.para === k + 1 ? end.off + n : end.off); } else this.#mark(q, n, n, true, 'delete');
        }
        for (const t of [...r.runs].reverse()) {
          const s = Math.max(from, t.from), e = Math.min(to, t.to); if (e <= s) continue;
          if (mine(t)) { super.deleteRange(at(q, k, s), at(q, k, e)); if (end.para === k) end = at(end, k, end.off - (e - s)); } else this.#mark(q, s, e, false, 'delete');
        }
      }
    });
    return end;
  }

  // ---------------- 개체 ----------------
  /** 방금 넣은 개체에 '넣음'을 단다(기록하지 않는 때면 옆 글에서 물려받은 기록을 벗긴다) */
  noteObject(name, args, r, was = 0) {
    if (this.#inside || !(this.recording || this.tracked) || !r || r.ok === false) return;
    const shape = name === 'createShapeControl' ? J(args[0]) : null, sec = shape ? shape.sectionIdx : args[0], steps = r.cellPath; let para = r.paraIdx ?? (shape ? shape.paraIdx : args[1]), where = '', ctrl = r.controlIdx;
    if (steps?.length) { ctrl = steps.at(-1).controlIndex; if (steps.length > 1) { where = JSON.stringify(steps.slice(0, -1)); para = args[1]; } }
    if (ctrl != null) this.#markObject(sec, para, where, ctrl, this.recording ? 'insert' : 'clear');
    // 표는 제 문단을 따로 만든다. 되돌리면 그 문단도 없어지게 문단 끝에도 단다
    if (name === 'createTable') for (let k = args[1], end = k + this.doc.getParagraphCount(sec) - was; k < end; k++) { const q = { sec, para: k, off: 0, cell: null }, n = this.len(q); this.#mark(q, n, n, true, this.recording ? 'insert' : 'clear'); }
  }
  #markObject(sec, para, where, ctrl, action) {
    if (this.doc.trackMarkControl(sec, para, where, ctrl, action, this.who() || '이름 없음', now())) { this.steady = false; this.layoutChanged(); }
    if (action !== 'clear') this.tracked = this.traced = true;
  }
  /** 문단에 든 개체의 종류(번호 차례) */
  #objects(p) { return J(this.doc.trackObjects(p.sec, top(p), path(p))); }
  /** 개체를 지우려 한다. 기록하는 중이면 '지움'만 달아 남기고 참. 기록하지 않거나 내가 이번에 넣은 것이면 거짓(정말 지운다) */
  strike({ sec, para, ctrl, path: steps }) {
    if (!this.recording || this.#inside || typeof this.doc.trackMarkControl !== 'function') return false;
    const where = steps?.length ? JSON.stringify(steps.map(({ controlIndex, cellIndex, cellParaIndex }) => ({ controlIndex, cellIndex, cellParaIndex }))) : '';
    this.traced = true;
    if (this.#mine()(J(this.doc.trackOfControl(sec, para, where, ctrl)))) return false;
    this.#markObject(sec, para, where, ctrl, 'delete');
    return true;
  }
  /** 기록이 달린 개체들 { '구역:문단:칸 경로:번호': 'insert' | 'delete' }. 화면에 테두리를 그릴 때 쓴다 */
  markedObjects() {
    if (!this.tracked) return null;
    if (this.marked?.version !== this.version) {
      const map = new Map();
      for (const r of J(this.doc.trackedRanges())) if (r.path) for (const [i] of r.objects || []) map.set([r.sec, r.para, JSON.stringify(r.path), i].join(':'), r.del ? 'delete' : 'insert');
      this.marked = { version: this.version, map };
    }
    return this.marked.map.size ? this.marked.map : null;
  }
  insert(p, text) {
    if (!text || this.#plain(p)) return super.insert(p, text);
    const end = this.raw(() => super.insert(p, text)); this.#added(p, end); return end;
  }
  lineBreak(p) {
    if (this.#plain(p)) return super.lineBreak(p);
    const end = this.raw(() => super.lineBreak(p)); this.#added(p, end); return end;
  }
  split(p) {
    if (this.#plain(p)) return super.split(p);
    const end = this.raw(() => super.split(p)); this.#added(p, end); return end;
  }
  pasteInternal(p) {
    if (this.#plain(p)) return super.pasteInternal(p);
    const own = !p.box && typeof this.doc.trackObjects === 'function', before = own ? this.#objects(p) : null;
    const end = this.raw(() => super.pasteInternal(p)); if (!end) return end;
    this.#added(p, end);
    // 떠 있는 개체는 커서로는 폭이 없어 위에서 빠진다: 앞뒤로 같은 것을 빼고 새로 생긴 개체에 단다
    if (own && end.para === p.para) { const after = this.#objects(p), n = after.length - before.length; let i = 0; while (i < before.length && before[i] === after[i]) i++; for (let k = 0; k < n; k++) this.#markObject(p.sec, top(p), path(p), i + k, this.recording ? 'insert' : 'clear'); }
    return end;
  }
  pasteHtml(p, html) {
    if (this.#plain(p)) return super.pasteHtml(p, html);
    const end = this.raw(() => super.pasteHtml(p, html)); if (end) this.#added(p, end); return end;
  }
  /** 바꾼 글은 지운 글 앞에 놓는다(정품과 같다). a부터 text만큼이 새 글이다 */
  replaceShort(a, count, text) {
    if (this.#plain(a)) return super.replaceShort(a, count, text);
    let own = !this.recording || !count;
    if (!own) { const mine = this.#mine(); own = this.#runs(a).runs.every((t) => t.to <= a.off || t.from >= a.off + count || mine(t)); }
    const end = this.raw(() => super.replaceShort(a, own ? count : 0, text));
    if (text) this.#added(a, end); else if (this.recording) this.traced = true;
    if (!own) this.#erase(end, at(end, end.para, end.off + count));
    return end;
  }
  deleteRange(a, b) {
    if (!this.recording || this.#plain(a)) return super.deleteRange(a, b);
    if (cmp(a, b) > 0) [a, b] = [b, a];
    if (cmp(a, b)) this.#erase(a, b);
    return a;
  }
  /** 커서 뒤 지우기: 지운 것으로 적기만 했으면 그 뒤로 넘어간다 */
  deleteForward(a, count) {
    if (!this.recording || this.#plain(a)) return super.deleteForward(a, count);
    return this.#erase(a, at(a, a.para, a.off + count));
  }
  mergeBack(p) {
    if (!this.recording || p.para <= 0 || this.#plain(p)) return super.mergeBack(p);
    const q = at(p, p.para - 1, 0), a = at(q, q.para, this.len(q));
    this.#erase(a, at(p, p.para, 0));
    return a;
  }
  mergeForward(p) {
    if (!this.recording || this.#plain(p) || p.para + 1 >= this.paraCount(p)) return super.mergeForward(p);
    return this.#erase(p, at(p, p.para + 1, 0));
  }

  /** 지운 글을 자리만 남기고 가린 글. 찾기·맞춤법·계산에 쓴다 */
  shownText(p) {
    const t = super.shownText(p); if (!this.tracked || !t) return t;
    const cs = t.split('');
    for (const r of this.#runs(p).runs) if (r.del) cs.fill(STRUCK, r.from, r.to);
    return cs.join('');
  }

  // ---------------- 정리 ----------------
  /** 문서 차례대로 모은 변경 [{ kind, id, author, date, text, objects, ends, parts, a, b }]. 이어진 자리는 하나로 묶는다. a가 없으면 각주 안의 표처럼 여기서 정리할 수 없는 곳 */
  changes() {
    const s = J(this.doc.trackState()), out = [];
    for (const r of J(this.doc.trackedRanges())) {
      const q = (r.path || r.box) && place(r), last = out.at(-1), prev = last?.parts.at(-1);
      const next = prev && last.a && q && prev.ins === r.ins && prev.del === r.del && sameBox(last.a, q) && (prev.end ? q.para === prev.q.para + 1 && r.from === 0 : q.para === prev.q.para && r.from === prev.to);
      const id = r.del || r.ins, e = s.entries[id - 1] || {}, text = r.end ? '¶' : r.text, objects = (r.objects || []).map((x) => x[1]);
      if (next) { last.parts.push({ ...r, q }); last.text += text; last.objects.push(...objects); last.b = r.end ? at(q, q.para, r.to) : at(q, q.para, r.to); continue; }
      out.push({ kind: r.del ? 'delete' : 'insert', id, author: s.authors[e.author - 1] || '', date: e.date || '', text, objects, parts: [{ ...r, q }], a: q && at(q, q.para, r.from), b: q && at(q, q.para, r.to) });
    }
    return out;
  }
  /** 변경들을 받아들이거나 되돌린다. list는 changes()가 준 차례 그대로 → 정리한 수 */
  resolve(list, accept) { return this.resolveEach(list.map((c) => [c, accept])); }
  /** 하나마다 다르게 정리한다. list: [[변경, 받아들일까]] */
  resolveEach(list) {
    let n = 0;
    this.traced = true;
    this.raw(() => {
      for (const [c, accept] of [...list].reverse()) {
        if (!c.a) continue;
        for (const r of [...c.parts].reverse()) {
          const { q } = r, drop = accept ? r.del : r.ins;
          if (!r.end) this.doc.trackSettle(q.sec, top(q), path(q), r.from, r.to, r.ins, r.del, accept);
          else if (!drop) this.doc.trackMark(q.sec, top(q), path(q), r.to, r.to, true, accept ? 'clearInsert' : 'clearDelete', '', '');
          else if (q.para + 1 < this.paraCount(q)) super.mergeForward(at(q, q.para, this.len(q)));
          else this.doc.trackMark(q.sec, top(q), path(q), r.to, r.to, true, 'clear', '', '');
        }
        n++;
      }
      this.doc.tidyTracks();
    });
    this.reload();
    return n;
  }
}
/** 머리말·각주의 변경 자리에 화면에서 쓸 쪽 번호 등을 채운다. 어느 쪽에도 보이지 않으면 null */
export function reach(ops, q) {
  const { box } = q; if (!box) return q;
  if (isNote(box)) return { ...q, box: ops.side.openNote(q.sec, box.host, box.ctrl).box };
  if (box.apply >= 16) { const m = J(ops.doc.getMasterPages(q.sec)).masterPages?.find((x) => x.index === box.apply - 16), page = J(ops.doc.getPageOfPosition(q.sec, 0)).page; return m ? { ...q, box: { ...box, page, master: m.isExtension ? 'last' : m.applyTo } } : null; }
  const header = box.kind === 'header';
  for (let page = 0, n = ops.doc.pageCount(); page < n; page++) try { const t = J(ops.doc.getHeaderFooterEditTarget(page, header)); if ((t.sectionIndex ?? 0) === q.sec && (t.applyTo ?? 0) === box.apply) return { ...q, box: { ...box, page } }; } catch { /* 머리말이 없는 쪽 */ }
  return null;
}
const place = (r) => (r.box ? { sec: r.sec, para: r.para, off: 0, cell: null, box: r.box } : r.path.length
  ? { sec: r.sec, para: r.path.at(-1)[2], off: 0, cell: { ppi: r.para, path: r.path.map(([controlIndex, cellIndex, cellParaIndex]) => ({ controlIndex, cellIndex, cellParaIndex })) } }
  : { sec: r.sec, para: r.para, off: 0, cell: null });
