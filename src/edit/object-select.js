// 개체(그림·도형·묶음, 그리고 통째로 고른 표)를 다루는 층. 고르기·지우기·복사·크기·배치.
// 누르면 고르고, P = 개체 속성, Delete = 지우기, Ctrl+C·X = 복사·오려 두기, 모서리 점 = 크기, Esc = 그만.
import { at } from './doc-ops.js';
import { HU_PER_PX } from './table-ops.js';
import { ObjectMove, within } from './object-move.js';
import { addShape } from './page-ops.js';
import { charts } from './chart-ops.js';
import { firstLook } from './shape-first.js';
import { LINKS, angleTo, cropOf, cropTo, dropPoint, followLinks, innerSize, link, movePoint, nearSegment, nearSite, pointsOf, setEnds, setPoints, simplify, spin } from './object-points.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const KINDS = new Set(['image', 'shape', 'group', 'line', 'path', 'rect', 'ellipse', 'polygon', 'arc', 'curve', 'ole']);
const same = (a, b) => a.sec === b.sec && a.para === b.para && a.ctrl === b.ctrl && JSON.stringify(a.path) === JSON.stringify(b.path);
const EDGE = 5; // 글이 든 도형은 테두리에서 이 거리(화면 px) 안을 눌러야 고른다
const HANDLE = 8;
const TURN = 22; // 돌리기 점이 개체 위로 떨어진 거리(화면 px)
const TURNS = new Set(['image', 'shape', 'rect', 'ellipse', 'polygon', 'arc', 'curve', 'path']);
const STEP_PX = 3 * 96 / 25.4; // 겹친 자리에 붙을 때 비켜 놓는 거리(3mm)
const STEP = 56, GROW = 283; // 화살표 한 번에 옮기는 거리(0.2mm), Shift+화살표로 바꾸는 크기(1mm)

export class ObjectSelect {
  #sel = null;
  constructor(editor) { this.ed = editor; this.more = []; this.cache = new Map(); }
  /** 고른 개체. more는 Shift+누르기로 함께 고른 다른 개체들이고, sel을 바꾸면 비워진다 */
  get sel() { return this.#sel; }
  set sel(o) { if (!o || !this.#sel || !same(o, this.#sel)) this.points = null; this.#sel = o; this.more = []; }
  get all() { return this.#sel ? [this.#sel, ...this.more] : []; }
  attach(ops) { this.ops = ops; this.sel = null; this.cache.clear(); this.version = null; }

  /** 쪽의 개체들 [{ kind, sec, para, ctrl, path, page, x, y, w, h }]. path: 표 칸 안이면 그 칸 경로 */
  #onPage(page, tables = false) {
    const all = this.#all(page);
    return tables ? all : all.filter((o) => o.kind !== 'table');
  }
  /** 그 쪽의 개체와 표(안내선이 줄을 맞춘다) */
  boxes(page) { return this.#onPage(page, true).filter((o) => !o.path); }
  #all(page) {
    if (this.version !== this.ops.version) { this.cache.clear(); this.version = this.ops.version; }
    let list = this.cache.get(page);
    if (list) return list;
    list = [];
    let known = null; // 'ole'은 차트만 고른다. 다른 프로그램이 넣은 개체는 건드리지 않는다
    try {
      for (const c of parse(this.ops.doc.getPageControlLayout(page)).controls || []) {
        if (!(KINDS.has(c.type) || c.type === 'table') || c.controlIdx == null || c.secIdx == null) continue;
        if (c.type === 'ole' && !(known ??= charts(this.ops)).some((v) => (c.cellPath?.length ? v.container : v.section === c.secIdx && v.paragraph === c.paraIdx && v.control === c.controlIdx))) continue;
        const path = c.cellPath?.length ? c.cellPath : null;
        list.push({ kind: c.type, sec: c.secIdx, para: path ? c.parentParaIdx : c.paraIdx, ctrl: c.controlIdx, path, page, x: c.x, y: c.y, w: c.w, h: c.h, ...(c.x1 !== undefined && { ends: [{ x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }] }) });
      }
    } catch { /* 없는 쪽 */ }
    this.cache.set(page, list);
    return list;
  }

  /** 변경 기록이 달린 표·그림·도형에 테두리를 두른다: 넣은 것은 실선, 지운 것은 엑스 표 */
  paintTracks(page, el, size) {
    const marked = this.ops.markedObjects?.(); if (!marked) return;
    const box = { insert: '', delete: '' };
    for (const o of this.#all(page)) {
      const kind = marked.get([o.sec, o.para, JSON.stringify((o.path || []).map((s) => [s.controlIndex, s.cellIndex, s.cellParaIndex])), o.ctrl].join(':')); if (!kind) continue;
      box[kind] += `M${o.x} ${o.y}h${o.w}v${o.h}h${-o.w}z${kind === 'delete' ? `l${o.w} ${o.h}M${o.x + o.w} ${o.y}l${-o.w} ${o.h}` : ''}`;
    }
    if (box.insert || box.delete) el.insertAdjacentHTML('beforeend', `<svg class="od-track" viewBox="0 0 ${size.width} ${size.height}" preserveAspectRatio="none" aria-hidden="true"><path class="add" d="${box.insert}"/><path class="del" d="${box.delete}"/></svg>`);
  }

  /** 점에 있는 개체. p는 그 점의 글 자리(글이 든 도형 안인지 본다) */
  at(page, x, y, scale, p) {
    const near = EDGE / scale;
    const hits = this.#onPage(page).filter((o) => x >= o.x - near && x <= o.x + o.w + near && y >= o.y - near && y <= o.y + o.h + near);
    hits.sort((a, b) => a.w * a.h - b.w * b.h);
    for (const o of hits) {
      const inside = x > o.x + near && x < o.x + o.w - near && y > o.y + near && y < o.y + o.h - near;
      if (o.kind === 'image' || o.kind === 'ole') { if (inside || (x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h)) return o; continue; }
      const text = p?.cell && p.cell.path.length > (o.path?.length || 0); // 도형 안의 글
      if (!inside || !text) return o;
    }
    return null;
  }

  /** 개체가 놓인 글 자리 */
  anchor(o) {
    const base = o.path ? { sec: o.sec, para: o.path[o.path.length - 1].cellParaIndex, off: 0, cell: { ppi: o.para, path: o.path.map((s) => ({ ...s })) } } : { sec: o.sec, para: o.para, off: 0, cell: null };
    let off = 0;
    if (!o.path) try { off = this.ops.objectOffset(o.sec, o.para, o.ctrl); } catch { /* 문단 처음 */ }
    return at(base, base.para, Math.min(off, this.ops.len(base)));
  }

  select(o) {
    if (!o) return;
    const ed = this.ed;
    ed.cells.leave(false);
    ed.anchor = null; ed.blockMode = 0; ed.pending = null;
    ed.caret = this.anchor(o);
    this.sel = o;
    ed.history.seal();
    ed.paint(false);
  }
  /** 이미 고른 개체면 고른 것들을 그대로 두고 o를 끌기의 기준으로 삼는다 */
  hold(o) {
    const list = this.all, k = list.findIndex((v) => same(v, o));
    if (k < 0 || !this.more.length) return false;
    this.sel = list[k]; this.more = list.filter((_, i) => i !== k);
    return true;
  }
  /** Shift+누르기: 함께 고르거나 뺀다 */
  toggle(o) {
    if (!this.sel) { this.select(o); return; }
    const list = this.all, k = list.findIndex((v) => same(v, o));
    if (k >= 0) { list.splice(k, 1); if (!list.length) { this.leave(); return; } } else {
      if ([...list, o].some((v) => v.path || v.page !== o.page || this.propsOf(v).treatAsChar)) { this.ed.notify('같은 쪽에 떠 있는 개체끼리만 함께 고를 수 있습니다.'); return; }
      list.push(o);
    }
    this.sel = list[0]; this.more = list.slice(1);
    this.ed.paint(false);
  }
  /** 함께 고른 개체들을 옮긴다. to: 개체마다 놓을 왼쪽 위 { page, x, y } */
  #moveAll(to, group = null) {
    const list = this.all;
    if (list.some((o) => this.#refuse(o))) return;
    let now = [];
    // 하나를 옮기면 남은 것의 번호가 달라질 수 있어 모양과 자리로 다시 찾는다
    const near = (o, page, x, y) => [page, page - 1, page + 1].filter((i) => i >= 0 && i < this.ed.adapter.pageCount()).flatMap((i) => this.#onPage(i).map((v) => ({ v, d: Math.hypot(v.x - x, v.y - y) + (i === page ? 0 : 1e4) })))
      .filter(({ v }) => !v.path && v.kind === o.kind && Math.abs(v.w - o.w) < 1 && Math.abs(v.h - o.h) < 1).sort((a, b) => a.d - b.d)[0]?.v;
    const ok = this.ed.edit(() => {
      const mover = this.#mover();
      list.forEach((o, i) => { this.ops.layoutChanged(); const v = near(o, o.page, o.x, o.y); if (v && (Math.abs(to[i].x - v.x) > 0.1 || Math.abs(to[i].y - v.y) > 0.1 || to[i].page !== v.page)) mover.moveFloat(v, to[i].page, to[i].x, to[i].y); });
      this.ops.layoutChanged(); this.#follow(list[0].sec, list[0].page); if (to[0].page !== list[0].page) this.#follow(list[0].sec, to[0].page);
      now = list.map((o, i) => near(o, to[i].page, to[i].x, to[i].y)).filter(Boolean);
      if (!now.length) throw new Error('옮긴 개체를 찾지 못했습니다');
      return this.anchor(now[0]);
    }, { group, keepObject: true });
    this.sel = ok ? now[0] : null; this.more = ok ? now.slice(1) : [];
    this.ed.paint(false);
  }
  /** 맞춤. mode: left | center | right | top | middle | bottom | across(가로로 고르게) | down(세로로 고르게) */
  align(mode) {
    const l = this.all;
    if (l.length < 2) return;
    const x0 = Math.min(...l.map((o) => o.x)), x1 = Math.max(...l.map((o) => o.x + o.w)), y0 = Math.min(...l.map((o) => o.y)), y1 = Math.max(...l.map((o) => o.y + o.h));
    const to = l.map((o) => ({ page: o.page, x: { left: x0, center: (x0 + x1 - o.w) / 2, right: x1 - o.w }[mode] ?? o.x, y: { top: y0, middle: (y0 + y1 - o.h) / 2, bottom: y1 - o.h }[mode] ?? o.y }));
    const spread = (k, size, from, end) => {
      const order = l.map((_, i) => i).sort((a, b) => l[a][k] - l[b][k]), gap = (end - from - l.reduce((s, o) => s + o[size], 0)) / (l.length - 1);
      let v = from;
      for (const i of order) { to[i][k] = v; v += l[i][size] + gap; }
    };
    if (mode === 'across') spread('x', 'w', x0, x1);
    if (mode === 'down') spread('y', 'h', y0, y1);
    this.#moveAll(to);
  }
  /** 함께 고른 개체를 하나로 묶는다 */
  group() {
    const l = this.all;
    if (l.length < 2 || l.some((o) => o.sec !== l[0].sec)) return;
    let now = null;
    if (this.ed.edit(() => {
      const r = parse(this.ops.doc.groupShapes(JSON.stringify({ sectionIdx: l[0].sec, targets: l.map((o) => ({ paraIdx: o.para, controlIdx: o.ctrl })) })));
      now = this.#mover().find({ ...l[0], kind: 'group', para: r.paraIdx, ctrl: r.controlIdx });
      return now ? this.anchor(now) : this.ed.caret;
    }, { keepObject: true })) { this.sel = now; this.ed.paint(false); }
  }
  ungroup() {
    const o = this.sel;
    if (o?.kind !== 'group' || o.path) return;
    let parts = [];
    const before = this.#onPage(o.page).filter((v) => !v.path).length;
    if (this.ed.edit(() => {
      this.ops.doc.ungroupShape(o.sec, o.para, o.ctrl);
      this.ops.layoutChanged();
      const n = this.#onPage(o.page).filter((v) => !v.path).length - before + 1;
      parts = this.#onPage(o.page).filter((v) => !v.path && v.para === o.para && v.ctrl >= o.ctrl && v.ctrl < o.ctrl + n);
      return parts.length ? this.anchor(parts[0]) : this.ed.caret;
    }, { keepObject: true })) { this.sel = parts[0] || null; this.more = parts.slice(1); this.ed.paint(false); }
  }
  /** 도형을 쪽 page의 네모 자리에 넣는다. type: textbox | rectangle | ellipse | line */
  /** extra: { quarter } 호의 방향, { points } 다각형·곡선의 점(상자 왼쪽 위에서 잰 px), { made(o) } 만들자마자 할 일 */
  add(type, page, box, flip, extra = {}) {
    if (type in LINKS) { this.#addLink(LINKS[type], page, box, flip, extra); return; }
    if (type === 'free') { type = 'curve'; extra = { points: simplify(extra.points) }; }
    const p = this.ops.hit(page, box.x + 2, box.y);
    if (!p) return;
    let now = null;
    this.ed.edit(() => {
      const o = addShape(this.ops, { sec: p.sec, para: p.cell ? p.cell.ppi : p.para }, type, box.w * HU_PER_PX, box.h * HU_PER_PX, flip, { quarter: extra.quarter, points: extra.points?.map((v) => ({ x: Math.round(v.x * HU_PER_PX), y: Math.round(v.y * HU_PER_PX) })) });
      const look = type !== 'textbox' && firstLook(type);
      if (extra.made) extra.made(o); else if (look) this.ops.doc.setShapeProperties(o.sec, o.para, o.ctrl, JSON.stringify(look));
      const mover = this.#mover(), made = mover.find({ ...o, page });
      now = made && mover.moveFloat(made, page, box.x, box.y);
      if (!now) throw new Error('도형을 놓지 못했습니다');
      if (type === 'textbox') return { sec: now.sec, para: 0, off: 0, cell: { ppi: now.para, path: [{ controlIndex: now.ctrl, cellIndex: 0, cellParaIndex: 0 }] } };
      return this.anchor(now);
    }, { keepObject: true, fit: false });
    if (now && type !== 'textbox') this.sel = now;
    this.ed.paint(false);
  }
  /** 이을 수 있는 개체들 */
  linkable(page) { return this.#onPage(page).filter((o) => !o.path && o.kind !== 'line' && !this.propsOf(o).treatAsChar); }
  /** 끄는 동안 붙을 자리 */
  siteAt(page, x, y, scale) { return nearSite(this.linkable(page), x, y, 14 / scale); }
  #addLink(type, page, box, flip, { from, to }) {
    const p = this.ops.hit(page, box.x + 2, box.y), a = from.site || from, b = to.site || to;
    if (!p) return;
    let now = null;
    this.ed.edit(() => {
      const o = addShape(this.ops, { sec: p.sec, para: p.cell ? p.cell.ppi : p.para }, type, Math.abs(b.x - a.x) * HU_PER_PX, Math.abs(b.y - a.y) * HU_PER_PX, (b.x - a.x) * (b.y - a.y) < 0);
      const look = type !== 'textbox' && firstLook(type);
      if (look) this.ops.doc.setShapeProperties(o.sec, o.para, o.ctrl, JSON.stringify(look));
      const mover = this.#mover(), made = mover.find({ ...o, page });
      now = made && mover.moveFloat(made, page, Math.min(a.x, b.x), Math.min(a.y, b.y));
      if (!now) throw new Error('연결선을 놓지 못했습니다');
      setEnds(this.ops, now, this.propsOf(now), a, b);
      this.ops.layoutChanged(); now = mover.find(now);
      // 넣으면서 뒤 번호가 밀렸을 수 있어 이을 개체를 자리로 다시 찾는다
      const again = (e) => { const s = e.site && this.siteAt(page, e.site.x, e.site.y, 14); return s ? { o: s.o, at: e.site.at } : null; };
      link(this.ops, { props: (v) => this.propsOf(v), set: (v, x) => this.#set(v, x) }, now, again(from), again(to));
      now = mover.find(now);
      return this.anchor(now);
    }, { keepObject: true, fit: false });
    if (now) this.sel = now;
    this.ed.paint(false);
    if (now && !(from.site && to.site)) this.ed.notify('연결선의 두 끝이 개체에 붙어 있지 않습니다.');
  }
  #follow(sec, page) { if (this.#onPage(page).some((o) => o.kind === 'line')) followLinks(this.ops, sec, this.#onPage(page), (v) => this.propsOf(v)); }
  leave(paint = true) { if (!this.sel) return; this.sel = null; if (paint) this.ed.paint(false); }

  // ---------------- 옮기기 ----------------
  /** 지금 통째로 고른 개체. 표도 같은 꼴로 준다 */
  current() {
    if (this.sel) return this.sel;
    const b = this.ed.cells.block;
    return b?.object ? this.table(b.p) : null;
  }
  /** 표 안 자리 p의 표를 개체 꼴로 */
  table(p) {
    const path = p.cell.path, last = path[path.length - 1], outer = path.length > 1 ? path.slice(0, -1) : null;
    const boxes = this.ed.cells.ops.boxes(p);
    if (!boxes.length) return null;
    const page = Math.min(...boxes.map((b) => b.pageIndex)), on = boxes.filter((b) => b.pageIndex === page);
    const x = Math.min(...on.map((b) => b.x)), y = Math.min(...on.map((b) => b.y));
    return { kind: 'table', sec: p.sec, para: p.cell.ppi, ctrl: last.controlIndex, path: outer, page, x, y, w: Math.max(...on.map((b) => b.x + b.w)) - x, h: Math.max(...on.map((b) => b.y + b.h)) - y };
  }
  #inTable(o) { return { sec: o.sec, para: 0, off: 0, cell: { ppi: o.para, path: [...(o.path || []).map((s) => ({ ...s })), { controlIndex: o.ctrl, cellIndex: 0, cellParaIndex: 0 }] } }; }
  propsOf(o) { return o.kind === 'table' ? this.ed.cells.ops.tableProps(this.#inTable(o)) : this.props(o); }
  #set(o, v) { if (o.kind === 'table') this.ed.cells.ops.setTableProps(this.#inTable(o), v); else this.ops.doc[this.#name('set', o, 'Properties')](...this.#args(o), JSON.stringify(v)); }
  /** 엔진 순서대로 센 본문 문단 번호. 순서·보호 함수가 이 번호를 쓴다 */
  #rootPara(o) { let n = o.para; for (let s = 0; s < o.sec; s++) n += this.ops.doc.getParagraphCount(s); return n; }
  isLocked(o = this.current()) { try { return !!o && !!this.propsOf(o).locked; } catch { return false; } }
  #refuse(o) { if (!this.isLocked(o)) return false; this.ed.notify('보호된 개체입니다.'); return true; }

  #mover() { return new ObjectMove(this.ops, { props: (v) => this.propsOf(v), setProps: (v, x) => this.#set(v, x), list: (i) => this.#onPage(i, true) }); }
  /** 고른 개체 o를 fn으로 옮기거나 고친다. fn은 바뀐 개체를 돌려준다. 되돌리기 한 번 */
  #change(o, fn, group = null, quiet = false) {
    const mover = this.#mover();
    let now = null;
    const ok = this.ed.edit(() => {
      now = fn(mover) || mover.find(o);
      if (now && !now.path) { this.#follow(now.sec, now.page); if (o.page !== now.page) this.#follow(now.sec, o.page); now = mover.find(now); }
      if (!now) throw new Error('옮긴 개체를 찾지 못했습니다');
      return now.kind === 'table' ? this.ed.cells.ops.ops.cellStart(this.#inTable(now), 0) : this.anchor(now);
    }, { group, keepObject: true, fit: o.kind !== 'table', quiet });
    if (!ok && quiet) return false; // 고른 채로 제자리에
    if (!ok) { this.sel = null; return false; }
    if (now.kind === 'table') { this.ed.cells.selectObject(this.#inTable(now), !group); if (group) this.ed.history.keep(this.ed.caret); } else { this.sel = now; this.ed.paint(false); }
    return true;
  }
  /** 글 자리 p가 개체 o(표·글상자) 안인가 */
  holds(o, p) {
    const own = [...(o.path || []), { controlIndex: o.ctrl }], at = p?.cell?.path;
    return !!at && p.sec === o.sec && p.cell.ppi === o.para && at.length >= own.length && own.every((s, i) => at[i].controlIndex === s.controlIndex && (i === own.length - 1 || (at[i].cellIndex === s.cellIndex && at[i].cellParaIndex === s.cellParaIndex)));
  }
  /** 개체 o의 왼쪽 위를 쪽 page의 (x, y)로 옮길 때 실제로 갈 수 있는 자리 */
  limit(o, page, x, y, props = this.propsOf(o)) { return within(this.ed.adapter.layout(page), props, o, page, x, y); }
  /** 끌어다 놓기. 왼쪽 위를 쪽 page의 (x, y)로, 글자처럼 취급한 개체는 글 자리 p로 */
  moveTo(o, page, x, y, p) {
    if (this.more.length) { this.#moveAll(this.all.map((v) => ({ page: v.page - o.page + page, x: v.x - o.x + x, y: v.y - o.y + y }))); return true; }
    if (this.#refuse(o)) return false;
    if (this.propsOf(o).treatAsChar) {
      const a = this.anchor(o);
      if (!p || this.holds(o, p) || (JSON.stringify(a.cell) === JSON.stringify(p.cell) && a.sec === p.sec && a.para === p.para && (p.off === a.off || p.off === a.off + 1))) return false; // 제 안이나 제자리
      return this.#change(o, (m) => m.find(m.moveInline(o, p)), null, true);
    }
    let at = null;
    const ok = this.#change(o, (m) => (at = m.moveFloat(o, page, x, y)), null, true);
    if (ok && at && (at.page !== page || Math.abs(at.y - y) > 24)) this.ed.notify('가장 가까운 자리에 놓았습니다.');
    return ok;
  }
  /** 화살표: 조금씩 옮기기. 글자처럼 취급한 개체는 옮기지 않는다(false) */
  nudge(dx, dy) {
    if (this.more.length) { this.#moveAll(this.all.map((v) => ({ page: v.page, x: v.x + (dx * STEP) / HU_PER_PX, y: v.y + (dy * STEP) / HU_PER_PX })), 'object-move'); return true; }
    const o = this.current(), P = o && this.propsOf(o);
    if (!P || P.treatAsChar) return false;
    if (this.#refuse(o)) return true;
    const to = this.limit(o, o.page, o.x + (dx * STEP) / HU_PER_PX, o.y + (dy * STEP) / HU_PER_PX, P);
    const sx = Math.round((to.x - o.x) * HU_PER_PX), sy = Math.round((to.y - o.y) * HU_PER_PX);
    if (!sx && !sy) return true; // 끝에 닿았다
    // 오른쪽·아래쪽에 맞춘 개체는 거리를 반대로 잰다
    const h = (P.horzOffset || 0) + sx * (P.horzAlign === 'Right' ? -1 : 1), v = (P.vertOffset || 0) + sy * (P.vertAlign === 'Bottom' ? -1 : 1);
    const plain = !(P.vertRelTo === 'Para' && (v < 0 || (o.kind === 'table' && v > 1500)));
    this.#change(o, (m) => { if (!plain) return m.moveFloat(o, o.page, to.x, to.y); this.#set(o, dx ? { horzOffset: h } : { vertOffset: v }); return m.find(o); }, 'object-move');
    return true;
  }
  /** Shift+화살표: 1mm씩 크기 바꾸기 */
  grow(dw, dh) {
    const o = this.sel;
    if (!o || this.more.length) return;
    if (this.#refuse(o)) return;
    const P = this.props(o);
    this.#change(o, (m) => { this.#set(o, dw ? { width: Math.max(GROW, P.width + dw * GROW) } : { height: Math.max(GROW, P.height + dh * GROW) }); return m.find(o); }, 'object-size');
  }
  /** 앞뒤 순서. mode: front | back | forward | backward */
  order(mode) {
    const o = this.current();
    if (!o) return;
    this.#change(o, (m) => {
      const r = parse(o.path ? this.ops.doc.setControlZOrderByPath(o.sec, o.para, JSON.stringify(o.path), o.ctrl, mode) : this.ops.doc.setControlZOrderAt(this.#rootPara(o), o.ctrl, mode));
      if (r.ok === false) throw new Error(r.reason);
      return m.find(o);
    });
  }
  /** 개체 보호를 켜고 끈다 */
  lock(on) {
    const o = this.current();
    if (!o || o.path) return;
    this.#change(o, (m) => { this.ops.doc.setControlLock(this.#rootPara(o), o.ctrl, on); return m.find(o); });
  }

  /** 문서의 모든 개체 보호를 푼다 */
  unlockAll() {
    this.ed.edit(() => { this.ops.doc.setControlLock(4294967295, 4294967295, false); return this.ed.caret; }, { table: true, keepObject: true });
    this.refresh();
    this.ed.notify('모든 개체의 보호를 풀었습니다.');
  }
  /** 도형 안에 글을 넣을 수 있게 하거나(on) 글상자를 도형으로 되돌린다 */
  textBox(on) {
    const o = this.sel;
    if (!o || o.path || this.#refuse(o)) return;
    this.#change(o, (m) => { this.ops.doc.setTextBoxAt(this.#rootPara(o), o.ctrl, on); return m.find(o); });
  }
  /** 다각형·곡선의 점을 하나씩 고치는 상태 */
  editPoints(on = !this.points) {
    const pts = on && this.sel ? pointsOf(this.ops, this.sel) : [];
    if (on && !pts.length) { this.ed.notify('돌리거나 뒤집지 않은 다각형과 곡선만 점을 고칠 수 있습니다.'); return; }
    this.points = pts.length ? pts : null;
    if (this.points) this.ed.notify('점을 끌어 옮기십시오. (넣기·지우기: Ctrl+누르기, 끝내기: Esc)');
    this.ed.paint(false);
  }
  setPoints(pts) {
    const o = this.sel;
    if (!pts || this.#refuse(o)) return;
    this.#change(o, (m) => { setPoints(this.ops, o, pts); return m.find(o); });
    this.points = this.sel ? pointsOf(this.ops, this.sel) : null;
    if (!this.points?.length) this.points = null;
    this.ed.paint(false);
  }
  /** Ctrl+누르기: 점을 지우거나 선 위에 더한다. 처리했으면 true */
  pointClick(page, x, y, scale) {
    if (!this.points || this.sel?.page !== page) return false;
    const near = HANDLE / scale, i = this.points.findIndex((p) => Math.hypot(p.x - x, p.y - y) <= near);
    if (i >= 0) { const left = dropPoint(this.points, i); if (left) this.setPoints(left); else this.ed.notify('점을 더 지울 수 없습니다.'); return true; }
    const s = nearSegment(this.points, x, y);
    if (s.d > near * 1.5) return false;
    this.setPoints([...this.points.slice(0, s.i + 1), { x, y }, ...this.points.slice(s.i + 1)]);
    return true;
  }

  #args(o) { return o.path ? [o.sec, o.para, JSON.stringify(o.path), o.ctrl] : [o.sec, o.para, o.ctrl]; }
  #name(verb, o, tail) { const k = o.kind === 'image' ? 'Picture' : 'Shape'; return o.path ? `${verb}Cell${k}${tail}ByPath` : `${verb}${k}${tail}`; }
  props(o = this.sel) { return parse(this.ops.doc[this.#name('get', o, 'Properties')](...this.#args(o))); }
  /** 되돌리기 단위를 새로 만들지 않고 속성만 적는다(다른 고침과 함께 쓸 때) */
  write(props, o = this.sel) { this.#set(o, props); }
  setProps(props, o = this.sel) {
    this.ed.edit(() => { this.ops.doc[this.#name('set', o, 'Properties')](...this.#args(o), JSON.stringify(props)); if (!o.path) { this.ops.layoutChanged(); this.#follow(o.sec, o.page); } return this.ed.caret; }, { table: true, keepObject: true });
    this.refresh();
  }
  /** 고른 개체 모두에 같은 값을. 자리(가로·세로 거리)는 하나만 골랐을 때만 */
  setAll(props) {
    if (!this.more.length) { this.setProps(props); return; }
    const v = Object.fromEntries(Object.entries(props).filter(([k]) => !/Offset$|treatAsChar/.test(k)));
    if (Object.keys(v).length) this.#each(() => v);
  }
  /** 함께 고른 개체의 크기를 먼저 고른 것에 맞춘다. how: width | height | both */
  sameSize(how) {
    const o = this.sel;
    if (!o || !this.more.length) return;
    const P = this.props(o), v = { ...(how !== 'height' && { width: P.width }), ...(how !== 'width' && { height: P.height }) };
    this.#each((x) => (x === o ? null : v));
  }
  /** 돌리기와 뒤집기. how: right | left | horz | vert */
  turn(how) {
    const o = this.sel;
    if (!o || this.#refuse(o)) return;
    const P = this.props(o);
    this.setProps(how === 'horz' ? { horzFlip: !P.horzFlip } : how === 'vert' ? { vertFlip: !P.vertFlip } : { rotationAngle: ((((P.rotationAngle || 0) + (how === 'right' ? 90 : -90)) % 360) + 360) % 360 });
  }
  #each(of) {
    const list = this.all;
    if (list.some((o) => this.#refuse(o))) return;
    this.ed.edit(() => { for (const o of list) { const v = of(o); if (v) this.#set(o, v); } this.ops.layoutChanged(); this.#follow(list[0].sec, list[0].page); return this.ed.caret; }, { table: true, keepObject: true });
    this.ops.layoutChanged();
    const now = list.map((o) => [o.page, o.page + 1, o.page - 1].filter((i) => i >= 0 && i < this.ed.adapter.pageCount()).flatMap((i) => this.#onPage(i)).find((v) => v.kind === o.kind && same(v, o))).filter(Boolean);
    this.sel = now[0] || null; this.more = now.slice(1);
    this.ed.paint(false);
  }
  remove() {
    // 뒤 번호부터 지워야 앞 번호가 그대로 남는다
    const list = this.all.sort((a, b) => b.sec - a.sec || b.para - a.para || b.ctrl - a.ctrl), back = this.anchor(list[list.length - 1]);
    this.sel = null;
    this.ed.edit(() => { for (const o of list) if (!this.ops.strike(o)) this.ops.doc[this.#name('delete', o, 'Control')](...this.#args(o)); return at(back, back.para, Math.min(back.off, this.ops.len(back))); }, { table: true });
  }
  /** 배치가 바뀐 뒤 고른 개체의 새 자리를 찾는다 */
  refresh() {
    const o = this.sel;
    if (!o) return;
    const key = (v) => JSON.stringify([v.kind, v.sec, v.para, v.ctrl, v.path?.map((s) => [s.controlIndex, s.cellIndex, s.cellParaIndex])]);
    const pages = [o.page, o.page + 1, o.page - 1, o.page + 2].filter((i) => i >= 0 && i < this.ed.adapter.pageCount());
    this.sel = pages.flatMap((i) => this.#onPage(i)).find((v) => key(v) === key(o)) || null;
    this.ed.paint(false);
  }

  /** 함께 고른 개체들: 잠깐 하나로 묶어 담고 문서는 되돌린다. 붙일 때 다시 푼다(unpack) */
  #copyMany() {
    const l = this.all, { doc } = this.ops;
    if (l.some((o) => o.path || o.sec !== l[0].sec)) throw new Error('같은 구역의 개체가 아니다');
    // 푼 개체는 묶음의 배치를 따르므로 저마다의 배치를 적어 둔다
    const parts = l.map((o) => { const v = this.propsOf(o); return Object.fromEntries(['textWrap', 'textFlow', 'allowOverlap', 'locked'].filter((k) => v[k] !== undefined).map((k) => [k, v[k]])); });
    const id = this.ops.snapshot(); let html = '';
    try {
      const g = parse(doc.groupShapes(JSON.stringify({ sectionIdx: l[0].sec, targets: l.map((o) => ({ paraIdx: o.para, controlIdx: o.ctrl })) })));
      doc.copyControl(l[0].sec, g.paraIdx, '', g.controlIdx);
      try { html = doc.exportControlHtml(l[0].sec, g.paraIdx, '', g.controlIdx); } catch { /* 표식만 */ }
    } finally { this.ops.restore(id); this.ops.discard(id); this.ops.layoutChanged(); }
    this.parts = parts;
    return { text: '', html };
  }
  /** 붙이는 일 안에서: 방금 p에 붙은 묶음을 풀어 저마다의 배치로 돌린다 → 푼 개체들. 표 칸 안에서는 묶은 채로 둔다 */
  unpack(p, parts) {
    if (p.cell || p.box) return [];
    this.ops.layoutChanged();
    const near = this.ops.rect(p)?.pageIndex ?? 0, find = (ok) => [near, near + 1, near - 1].filter((i) => i >= 0 && i < this.ed.adapter.pageCount()).map((i) => this.#onPage(i).filter((v) => !v.path && v.sec === p.sec && ok(v))).find((l) => l.length) || [];
    const o = find((v) => v.kind === 'group' && Math.abs(v.para - p.para) <= 1).pop(); if (!o) return [];
    this.ops.doc.ungroupShape(o.sec, o.para, o.ctrl); this.ops.layoutChanged();
    const mine = () => find((v) => v.para === o.para && v.ctrl >= o.ctrl && v.ctrl < o.ctrl + parts.length).sort((x, y) => x.ctrl - y.ctrl);
    // 원래 것과 똑같은 자리에 겹치면 3mm씩 비켜 놓는다(겹치면 붙었는지 알 수 없고, 옮길 때 다른 것이 잡힌다)
    const now = mine(), rest = find(() => true).filter((v) => !now.includes(v)); let step = 0;
    while (step < 40 && now.some((v) => rest.some((o) => o.kind === v.kind && Math.abs(o.x - v.x - step * STEP_PX) < 1 && Math.abs(o.y - v.y - step * STEP_PX) < 1))) step++;
    now.forEach((v, i) => { const q = this.propsOf(v), d = Math.round(step * STEP_PX * HU_PER_PX); this.#set(v, { ...parts[i], ...(d ? { horzOffset: (q.horzOffset | 0) + d, vertOffset: (q.vertOffset | 0) + d } : {}) }); });
    this.ops.layoutChanged();
    return mine();
  }
  /** 여러 개체를 한꺼번에 고른 것으로 */
  pick(list) { this.sel = list[0] || null; this.more = list.slice(1); this.ed.paint(false); }

  /** 엔진 클립보드에 개체를 담는다. 시스템 클립보드에 쓸 { text, html } */
  copy() {
    const ed = this.ed, b = ed.cells.block;
    let args = null, text = '';
    this.parts = null;
    if (this.more.length) return this.#copyMany();
    if (this.sel) args = [this.sel.sec, this.sel.path ? this.sel.para : this.sel.para, this.sel.path ? JSON.stringify(this.sel.path) : '', this.sel.ctrl];
    else if (b?.object) {
      const path = b.p.cell.path, outer = path.slice(0, -1);
      args = [b.p.sec, b.p.cell.ppi, outer.length ? JSON.stringify(outer) : '', path[path.length - 1].controlIndex];
      text = ed.cells.ops.copy(b.p, ed.cells.region()).text;
    } else return null;
    this.ops.doc.copyControl(...args);
    let html = '';
    try { html = this.ops.doc.exportControlHtml(...args); } catch { /* 글만 */ }
    return { text, html };
  }

  /** 문서에서 다음(1)·이전(-1) 개체를 고른다. 고른 것이 없으면 커서에서 가까운 쪽부터 */
  step(dir = 1) {
    const now = this.current(), n = this.ed.adapter.pageCount(), c = this.ed.caret;
    if (!now && c?.cell?.path.length === 1) { // 글상자 안에서는 그 글상자를
      const page = this.ops.rect(c)?.pageIndex, box = page != null && this.#all(page).find((o) => !o.path && o.sec === c.sec && o.para === c.cell.ppi && o.ctrl === c.cell.path[0].controlIndex);
      if (box) { this.select(box); return; }
    }
    const start = now?.page ?? this.ops.rect(this.ed.caret)?.pageIndex ?? this.ed.viewer.current;
    const on = (i) => this.#all(i).filter((o) => !o.path && !(o.kind === 'table' && this.table(this.#inTable(o))?.page !== i)).sort((a, b) => a.y - b.y || a.x - b.x || a.ctrl - b.ctrl);
    let o = null;
    for (let k = 0; k <= n && !o; k++) {
      const i = (start + dir * k + n * (k + 1)) % n, list = on(i);
      if (!list.length) continue;
      const at0 = k || !now ? -1 : list.findIndex((v) => same(v, now));
      o = at0 >= 0 ? list[at0 + dir] : list[dir > 0 ? 0 : list.length - 1];
    }
    if (!o) { if (!now) this.ed.notify('고를 그림이나 도형, 표가 없습니다.'); return; }
    if (o.kind === 'table') { this.leave(false); this.ed.cells.selectObject(this.#inTable(o)); } else this.select(o);
    const r = this.ed.viewer.pageEls[o.page]?.getBoundingClientRect(), box = this.ed.viewer.scrollEl, b = box.getBoundingClientRect();
    if (!r) return;
    const y = r.top + (o.y / this.ed.adapter.pageSize(o.page).height) * r.height;
    if (y < b.top || y > b.bottom - 60) box.scrollTop += y - b.top - b.height / 4;
  }
  /** 그림·도형·표를 통째로 골랐을 때 함께 쓰는 글쇠. 처리했으면 true */
  commonKey(e, mod, code, done) {
    const k = e.key, cmd = (c) => { done(); this.ed.afterIme(e, () => this.ed.onCommand(c)); return true; };
    if (mod || e.altKey) return false;
    if (k === 'Tab') { done(); this.step(e.shiftKey ? -1 : 1); return true; }
    if (e.shiftKey) {
      const c = { PageUp: 'object-order-front', PageDown: 'object-order-back', Home: 'object-wrap-InFrontOfText', End: 'object-wrap-BehindText' }[k];
      return c ? cmd(c) : false;
    }
    if (k === 'Enter') { // 글이 든 개체는 안으로 들어간다
      const o = this.current(), p = o && (o.kind === 'table' || o.kind !== 'image') && this.#inTable(o);
      let text = o?.kind === 'table';
      if (p && !text) try { this.ops.len(p); text = !!this.ops.rect(p); } catch { /* 글이 없는 도형 */ }
      if (text) { done(); this.ed.goInto(p); return true; }
      return false;
    }
    return false;
  }

  /** 개체를 골랐을 때의 글쇠. 처리했으면 true */
  key(e, mod, code, done) {
    if (!this.sel) return false;
    const k = e.key;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(k)) return true;
    if (k === 'Escape') { done(); if (this.points) { this.points = null; this.ed.paint(false); } else this.leave(); return true; }
    if (this.commonKey(e, mod, code, done)) return true;
    if ((k === 'Delete' || k === 'Backspace' || (mod && code === 'e')) && !e.altKey && !e.shiftKey) { done(); this.remove(); return true; }
    if (!mod && !e.altKey && !e.shiftKey && (k.length === 1 || k === 'Process')) {
      done();
      this.ed.afterIme(e, () => { const c = { p: 'object-props', g: 'object-group', u: 'object-ungroup', l: 'object-line', c: 'object-fill' }[code]; if (c) this.ed.onCommand(c); });
      return true;
    }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (d && !mod && !e.altKey) {
      if (e.shiftKey) { done(); this.grow(...d); return true; }
      if (this.nudge(...d)) { done(); return true; }
    }
    if (mod || e.altKey || /^F\d+$/.test(k) || k === 'ContextMenu') return false; // 저장·되돌리기 등
    this.leave(); // 화살표 등은 글로 돌아간다
    return false;
  }

  // ---------------- 끌 수 있는 점 ----------------
  /** 돌릴 수 있는 개체인가 */
  #turns(o) { return TURNS.has(o.kind); }
  /** 돌리지 않았을 때의 상자. 돌린 그림은 엔진이 겉을 두른 큰 상자를 준다 */
  #frame(o) {
    if (o.kind !== 'image' || !this.#angle(o)) return o;
    const P = this.propsOf(o), c = cropOf(P), { w, h } = innerSize(o.w, o.h, P.rotationAngle, (P.originalWidth * (1 - c.Left - c.Right)) / Math.max(1, P.originalHeight * (1 - c.Top - c.Bottom)));
    return { ...o, x: o.x + (o.w - w) / 2, y: o.y + (o.h - h) / 2, w, h };
  }
  /** 옮기거나 되돌린 직후에는 새 자리를 알기 전에 한 번 그려진다. 그때의 옛 자리는 비어 있을 수 있다 */
  #angle(o) { try { return this.#turns(o) ? this.propsOf(o).rotationAngle || 0 : 0; } catch { return 0; } }
  /** 점에 있는 손잡이 { o, how: size | turn | end | point, … }. crop이면 그림의 모서리가 자르기가 된다 */
  handleAt(page, x, y, scale, crop = false) {
    const o = this.sel;
    if (!o || this.more.length || o.page !== page) return null;
    const near = (HANDLE * (this.reach || 1)) / scale, on = (p) => Math.abs(x - p.x) <= near && Math.abs(y - p.y) <= near;
    if (this.points) { const i = this.points.findIndex(on); return i < 0 ? null : { o, how: 'point', i, pts: this.points }; }
    if (o.ends && !o.path) { const i = o.ends.findIndex(on); return i < 0 ? null : { o, how: 'end', i, ends: o.ends }; }
    const turn = this.#angle(o), f = this.#frame(o);
    ({ x, y } = spin(f, x, y, -turn));
    if (this.#turns(o) && on({ x: f.x + f.w / 2, y: f.y - TURN / scale })) return { o: f, how: 'turn' };
    for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (on({ x: f.x + f.w * cx, y: f.y + f.h * cy })) return { o: f, how: crop && o.kind === 'image' && !turn ? 'crop' : 'size', cx, cy, turn };
    return null;
  }
  /** 손잡이 h를 (x, y)로 끌었을 때. { size } 상자, { line } 이을 점들, { angle } */
  drag(h, x, y, { shift = false, scale = 1 } = {}) {
    const { o } = h;
    if (h.how === 'turn') return { angle: angleTo(o, x, y, shift ? 15 : 0), size: { x: o.x, y: o.y, w: o.w, h: o.h } };
    if (h.how === 'point') return { line: movePoint(h.pts, h.i, { x, y }) };
    if (h.how === 'end') {
      const site = this.propsOf(o).connectorType !== undefined ? this.siteAt(o.page, x, y, scale) : null;
      return { site, line: h.ends.map((p, i) => (i === h.i ? { x: site?.x ?? x, y: site?.y ?? y } : p)) };
    }
    if (h.how === 'crop') { const box = this.#corner(h, x, y), c = cropTo(this.props(o), o, box); return c ? { size: c.at, crop: c.props } : null; }
    const p = spin(o, x, y, -h.turn);
    return { size: this.sizeTo(h, p.x, p.y), tilt: h.turn };
  }
  /** 끌기를 마쳤다 */
  drop(h, to) {
    const { o } = h;
    if (!to || this.#refuse(o)) return;
    if (h.how === 'turn') this.setProps({ rotationAngle: to.angle });
    else if (h.how === 'point') this.setPoints(to.line);
    else if (h.how === 'crop') this.#change(o, (m) => { this.#set(o, to.crop); const v = m.find(o); return this.propsOf(v).treatAsChar ? v : m.moveFloat(v, o.page, to.size.x, to.size.y); });
    else if (h.how === 'end') this.#change(o, (m) => {
      const P = this.propsOf(o);
      setEnds(this.ops, o, P, ...to.line);
      if (P.connectorType !== undefined) {
        const list = this.linkable(o.page), id = [P.startSubjectID, P.endSubjectID], at = [P.startSubjectIndex, P.endSubjectIndex];
        const keep = (i) => { const v = id[i] && list.find((c) => (c.kind === 'image' ? (this.propsOf(c).instanceId & 0x3fffffff) + 1 : this.propsOf(c).scInstId) === id[i]); return v ? { o: v, at: at[i] } : null; };
        const e = [keep(0), keep(1)]; e[h.i] = to.site;
        this.ops.layoutChanged();
        link(this.ops, { props: (v) => this.propsOf(v), set: (v, x) => this.#set(v, x) }, m.find(o), ...e);
      }
      return m.find(o);
    });
    else if (o.kind === 'image' && h.turn) { const P = this.propsOf(o), k = to.size.w / o.w; this.setProps({ width: Math.round(P.width * k), height: Math.round(P.height * k) }); } // 돌린 그림의 크기는 겉 상자로 적는다
    else this.resizeTo(to.size);
  }
  #corner({ o, cx, cy }, x, y) { const l = cx ? o.x : x, r = cx ? x : o.x + o.w, t = cy ? o.y : y, b = cy ? y : o.y + o.h; return { x: Math.min(l, r), y: Math.min(t, b), w: Math.abs(r - l), h: Math.abs(b - t) }; }
  /** 모서리를 (x, y)로 끌었을 때의 크기(비율 그대로) */
  sizeTo(h, x, y) {
    const { o, cx, cy } = h;
    const w = cx ? x - o.x : o.x + o.w - x, hh = cy ? y - o.y : o.y + o.h - y;
    const k = Math.max(w / o.w, hh / o.h, 12 / Math.max(1, Math.min(o.w, o.h)));
    return { w: o.w * k, h: o.h * k, x: cx ? o.x : o.x + o.w - o.w * k, y: cy ? o.y : o.y + o.h - o.h * k };
  }
  resizeTo(size) { if (this.#refuse(this.sel)) return; this.setProps({ width: Math.round(size.w * HU_PER_PX), height: Math.round(size.h * HU_PER_PX) }); }

  paint(page, el, pct, size) {
    for (const one of this.all) {
      if (one.page !== page) continue;
      const o = this.#frame(one);
      const m = document.createElement('div');
      m.className = 'od-tblbox';
      const dots = this.points || (!o.path && o.ends);
      if (this.more.length) { /* 함께 고른 것은 테두리만 */ } else if (dots) {
        m.classList.add('od-dots');
        m.innerHTML = dots.map((p) => `<i style="left:${((p.x - o.x) / Math.max(0.01, o.w)) * 100}%;top:${((p.y - o.y) / Math.max(0.01, o.h)) * 100}%"></i>`).join('');
      } else m.innerHTML = '<i></i>'.repeat(4) + (this.#turns(o) ? '<b class="od-turn"></b>' : '');
      Object.assign(m.style, { left: pct(o.x, size.width), top: pct(o.y, size.height), width: pct(o.w, size.width), height: pct(o.h, size.height), ...(!dots && this.#angle(o) && { transform: `rotate(${this.#angle(o)}deg)` }) });
      el.appendChild(m);
    }
  }
}
