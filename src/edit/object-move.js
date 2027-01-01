// 개체(그림·도형·묶음·표) 옮기기의 엔진 쪽 층. 화면(DOM)을 모른다.
// 자리를 잡은 개체는 가로·세로 거리를 고치고, 다른 쪽이나 먼 곳으로 끌면 놓은 곳의 문단으로 옮겨 단다.
// 글자처럼 취급한 개체는 놓은 글자 사이로 들어간다.
import { HU_PER_PX } from './table-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const PLACE = ['textWrap', 'horzRelTo', 'horzAlign', 'horzOffset', 'vertRelTo', 'vertAlign', 'vertOffset', 'restrictInPage', 'allowOverlap', 'keepWithAnchor'];

/** 개체가 든 문단의 엔진 주소 */
const owner = (sec, para, path) => ({ kind: 'body', sectionIndex: sec, paragraphIndex: para, cellPath: (path || []).map((s) => [s.controlIndex, s.cellIndex, s.cellParaIndex]) });
const ownerOf = (p) => (p.cell ? owner(p.sec, p.cell.ppi, p.cell.path.map((s, i, all) => (i === all.length - 1 ? { ...s, cellParaIndex: p.para } : s))) : owner(p.sec, p.para));
const keyOf = (o) => JSON.stringify([o.sec, o.para, o.ctrl, (o.path || []).map((s) => [s.controlIndex, s.cellIndex, s.cellParaIndex])]);

const LINE = 1500; // 한 줄쯤(HWPUNIT)

/**
 * 끌거나 화살표로 옮길 때 넘지 못하는 곳. 정품 한글에서 잰 것:
 * 가로는 기준(종이·쪽·단·문단)의 왼쪽과 오른쪽 끝에서 멈춘다. 문단 기준이면 문단 여백은 넘어도 단은 넘지 않는다.
 * 세로는 종이 기준이면 종이, 아니면 본문 영역 안이다. 이미 밖에 있던 개체는 그 자리까지는 둔다.
 * area: { width, height, left, right, top, bottom, columns }, p: 개체 속성, o: 옮기기 전, page·x·y: 놓을 자리
 */
export function within(area, p, o, page, x, y) {
  if (!area || o.path) return { x, y };
  const m = (k) => (p[`outerMargin${k}`] || 0) / HU_PER_PX;
  const paper = [0, area.width], body = [area.left, area.right];
  const mid = x + o.w / 2, far = (c) => Math.max(c.x - mid, mid - c.x - c.width, 0);
  const col = area.columns.reduce((a, c) => (far(c) < far(a) ? c : a));
  const [l, r] = p.horzRelTo === 'Paper' ? paper : p.horzRelTo === 'Page' ? body : [col.x, col.x + col.width];
  const [t, b] = p.vertRelTo === 'Paper' || (p.vertRelTo === 'Page' && p.restrictInPage === false) ? [0, area.height] : [area.top, area.bottom];
  const clamp = (v, lo, hi, now) => { if (hi < lo) hi = lo; if (now != null) { lo = Math.min(lo, now); hi = Math.max(hi, now); } return Math.min(hi, Math.max(lo, v)); };
  return {
    x: clamp(x, l + m('Left'), r - m('Right') - o.w, o.x),
    y: b - t < o.h ? Math.max(y, t) : clamp(y, t + m('Top'), b - m('Bottom') - o.h, page === o.page ? o.y : null),
  };
}

export class ObjectMove {
  /** props(o)·setProps(o, 값): 개체 속성 읽기·쓰기, list(쪽): 그 쪽의 개체들 */
  constructor(ops, { props, setProps, list }) { Object.assign(this, { ops, doc: ops.doc, props, setProps, list }); }

  /** 같은 개체의 새 자리. 쪽 둘레부터 찾는다 */
  find(o, page = o.page) {
    this.ops.layoutChanged();
    const key = keyOf(o), n = this.doc.pageCount();
    for (let d = 0; d <= 4; d++) for (const i of d ? [page + d, page - d] : [page]) {
      if (i < 0 || i >= n) continue;
      const v = this.list(i).find((c) => keyOf(c) === key);
      if (v) return v;
    }
    return null;
  }

  /** 글자처럼 취급한 개체를 글 자리 p로. 새 개체를 돌려준다. 옮길 수 없으면 null */
  moveInline(o, p) {
    const r = parse(this.doc.moveInlineControl(JSON.stringify({ owner: owner(o.sec, o.para, o.path), controlIndex: o.ctrl }), JSON.stringify({ owner: ownerOf(p), charOffset: p.off })));
    const a = r.address.owner;
    const path = a.cellPath?.length ? a.cellPath.map(([controlIndex, cellIndex, cellParaIndex]) => ({ controlIndex, cellIndex, cellParaIndex })) : null;
    return { ...o, sec: a.sectionIndex, para: a.paragraphIndex, path, ctrl: r.address.controlIndex };
  }

  /** 자리를 잡은 개체의 왼쪽 위를 (page, x, y)(문서 px)로. 놓인 개체를 돌려준다 */
  moveFloat(o, page, x, y) {
    let now = o;
    const p0 = this.props(o);
    // 문단을 기준으로 한 개체를 그 문단 위로 올리거나, 다른 쪽으로 옮기면 놓은 곳의 문단에 단다
    // 글 사이에 자리를 차지한 표는 한 줄 넘게 내릴 때도 옮겨 단다. 거리만 늘리면 표와 문단 사이로 글이 끼어든다
    const to = (p0.vertOffset || 0) + (y - o.y) * HU_PER_PX;
    const far = page !== o.page || (p0.vertRelTo === 'Para' && (to < 0 || (this.#flows(o, p0) && to > LINE)));
    if (far && !o.path) now = this.#rehang(o, p0, page, x, y) || o;
    const fix = {};
    if (p0.horzAlign && p0.horzAlign !== 'Left') Object.assign(fix, { horzAlign: 'Left', horzOffset: 0 });
    if (p0.vertAlign && p0.vertAlign !== 'Top') Object.assign(fix, { vertAlign: 'Top', vertOffset: 0 });
    if (Object.keys(fix).length) this.setProps(now, fix);
    // 기준(종이·쪽·단·문단)마다 셈이 다르고 옮기면 둘레 글도 다시 흐른다. 놓아 보고 어긋난 만큼 고친다
    let off = this.#settle(now, page, x, y);
    // 매단 문단이 개체에 밀려 자리가 왔다 갔다 하면 그 위 문단에 달아 본다
    for (let k = 0; k < 3 && off > 2 && !now.path && now.kind !== 'table' && p0.vertRelTo === 'Para' && now.para > 0; k++) {
      now = this.#hang(now, this.props(now), now.sec, now.para - 1);
      off = this.#settle(now, page, x, y);
    }
    // 표가 떠난 만큼 둘레 글이 당겨져 고른 문단이 밀려났으면, 놓은 곳에 온 문단으로 다시 단다.
    // 쪽 아래로 넘쳐 다음 쪽 처음에 놓인 표는 거리를 바꿔도 그대로라 이때 제 쪽의 문단을 얻는다
    for (let k = 0; k < 4 && off > 2 && !now.path && now.kind === 'table' && p0.vertRelTo === 'Para'; k++) {
      const at = this.find(now, page), was = off;
      const next = at && this.#rehang(at, this.props(at), page, x, at.page === page && at.y > y ? y - Math.max(at.y - y, 24) : y); // 밀려 내려갔으면 더 위의 문단에
      if (!next || next === at) break; // 이미 가장 가까운 문단이다
      now = next; off = this.#settle(now, page, x, y);
      if (off > was - 1 && !(this.find(now, page)?.y < y - 2 && (this.props(now).vertOffset || 0) < LINE * 3)) break; // 표가 빠진 자리로 글이 올라가 매단 문단도 앞쪽으로 간 때는 더 아래를 찾는다
    }
    // 쪽 맨 위에 놓으려 했는데 첫 문단 아래로 갔으면, 그 문단 앞에 달아 본다. 앞쪽에 붙으면 되돌린다
    if (off > 2 && !now.path && this.#pushes(now, p0) && now.para > 1 && this.find(now, page)?.y > y + 2) {
      const up = this.#own(now, this.props(now), now.sec, now.para - 2), far = this.#settle(up, page, x, y);
      if (far < off) { now = up; off = far; } else { now = this.#own(up, this.props(up), up.sec, up.para + 1); off = this.#settle(now, page, x, y); }
    }
    // 그래도 어긋나면 거리로 맞춘다. 표 위의 빈자리는 뒤의 글이 채운다
    if (off > 2 && this.#flows(now, p0) && this.find(now, page)?.y < y) this.#settle(now, page, x, y, 1e6);
    // 여러 줄 문단의 가운데로 내려가 글을 덮으면 한 줄 안으로 되돌린다
    if (this.#flows(now, p0) && (this.props(now).vertOffset || 0) > LINE) {
      const at = this.find(now, page);
      if (at && this.#covers(at)) { this.setProps(now, { vertOffset: 0 }); this.#settle(now, page, x, y, LINE); }
    }
    return this.find(now, page);
  }

  /** 표가 바로 뒤의 글을 덮는가 */
  #covers(o) {
    const n = this.ops.paraCount({ sec: o.sec, para: o.para, off: 0, cell: null });
    for (let para = o.para + 1, seen = 0; para < n && seen < 4; para++) {
      const len = this.ops.len({ sec: o.sec, para, off: 0, cell: null });
      if (len) seen++;
      for (let off = 0; len && off <= len; off += off < len ? Math.min(4, len - off) : 1) { // 끝 글자까지 본다
        const r = this.ops.rect({ sec: o.sec, para, off, cell: null });
        if (!r || r.pageIndex > o.page) return false;
        if (r.pageIndex === o.page && Math.min(r.y + r.height, o.y + o.h) - Math.max(r.y, o.y) > 2) return true;
      }
    }
    return false;
  }
  /** 글을 밀어내는 문단 기준의 표인가(자리 차지·어울림) */
  #pushes(o, p) { return o.kind === 'table' && p.vertRelTo === 'Para' && (p.textWrap === 'TopAndBottom' || p.textWrap === 'Square') && !o.path; }
  /** 글 사이에 자리를 차지하고 놓인 표인가 */
  #flows(o, p) { return o.kind === 'table' && p.vertRelTo === 'Para' && p.textWrap === 'TopAndBottom' && !o.path; }

  #settle(o, page, x, y, reach = LINE * 3) {
    // 글을 밀어내는 표는 제 문단보다 위로 가지 못한다. 자리를 차지하는 표는 되도록 두세 줄 안에서만 내린다
    const p0 = this.props(o), low = this.#pushes(o, p0) ? 0 : -1e6, high = this.#flows(o, p0) ? reach : 1e6;
    let best = null, last = null;
    for (let i = 0; i < 6; i++) {
      const at = this.find(o, page), p = this.props(o);
      if (!at) break;
      const step = (v) => (Math.abs(v) < 0.5 ? 0 : v); // 한 픽셀도 안 되는 어긋남에 쪽을 다시 나누지 않는다
      const dx = step(x - at.x), dy = step(y - at.y), off = at.page === page ? Math.hypot(dx, dy) : 1e6;
      const here = { off, horzOffset: p.horzOffset || 0, vertOffset: p.vertOffset || 0 };
      if (!best || off < best.off) best = here;
      if (off < 0.7) return off;
      if (last && last.page === at.page && Math.abs(last.x - at.x) < 0.5 && Math.abs(last.y - at.y) < 0.5) { if (best === here && i > 1) break; this.setProps(o, last.was); return off; } // 거리를 바꿔도 움직이지 않는다
      const next = { horzOffset: Math.round(here.horzOffset + dx * HU_PER_PX), vertOffset: at.page === page ? Math.min(high, Math.max(low, Math.round(here.vertOffset + dy * HU_PER_PX))) : 0 };
      // 고쳐도 그대로거나(한계에 닿음) 고칠수록 가까워지지 않으면 더 해 봐야 쪽만 다시 나눈다
      if (next.horzOffset === here.horzOffset && next.vertOffset === here.vertOffset) return off;
      if (i > 1 && off > best.off - 0.5 && best !== here) break;
      last = { page: at.page, x: at.x, y: at.y, was: { horzOffset: here.horzOffset, vertOffset: here.vertOffset } };
      this.setProps(o, next);
    }
    if (best) this.setProps(o, { horzOffset: best.horzOffset, vertOffset: best.vertOffset });
    return best?.off ?? 0;
  }

  /** (page, x, y)에 가까운 본문 문단 앞에 옮겨 단다. 글자처럼 취급으로 잠깐 바꿔 옮긴 뒤 배치를 되돌린다 */
  #rehang(o, p0, page, x, y) {
    let p = null;
    // 개체 바로 위 줄의 문단이 좋다. 개체와 같은 높이의 문단에 달면 그 문단이 밀려나며 개체도 따라 내려간다
    // 표가 빠지면 그 아래 글이 표 높이만큼 올라온다. 아래로 옮길 때는 그만큼 더 내려가서 찾는다
    const gone = (v) => v + (page === o.page && this.#pushes(o, p0) && v >= o.y ? o.h : 0);
    for (const dy of [-22, 0, 24, 60, 120]) { p = this.ops.hit(page, x + 2, gone(y + dy)); if (p) break; }
    if (!p) return null;
    const para = p.cell ? p.cell.ppi : p.para;
    if (p.sec === o.sec && para === o.para) return o;
    if (o.kind !== 'table' || p0.vertRelTo !== 'Para') return this.#hang(o, p0, p.sec, para);
    return this.#own(o, p0, p.sec, para);
  }
  /** 표를 문단 para 바로 뒤의 제 문단에 단다. 글이 든 문단에 달면 글과 표가 서로 밀어 놓은 자리와 달라진다 */
  #own(o, p0, sec, para) {
    return this.#batch(() => {
      const at = { sec, para, off: 0, cell: null }, n = this.ops.len(at), below = n ? para + 1 : para;
      if (n) this.ops.split({ ...at, off: n });
      const moved = o.sec === sec && o.para >= below && n ? o.para + 1 : o.para;
      const now = this.#hang({ ...o, para: moved }, { ...p0, vertOffset: 0 }, sec, below);
      // 표만 있던 문단은 비어 남으므로 지운다
      const old = { sec: o.sec, para: moved, off: 0, cell: null };
      if (now && this.ops.len(old) === 0 && this.ops.paraCount(old) > 1 && !(now.sec === o.sec && now.para === moved)) {
        this.doc.deleteParagraph(o.sec, moved);
        if (now.sec === o.sec && now.para > moved) now.para--;
      }
      return now;
    });
  }
  /** 여러 번 고치는 동안 쪽을 나누지 않고 끝에 한 번만 나눈다 */
  #batch(fn) {
    if (this.busy) return fn();
    this.busy = true;
    this.doc.beginBatch();
    try { return fn(); } finally { this.busy = false; this.doc.endBatch(); }
  }
  #hang(o, p0, sec, para) {
    if (sec === o.sec && para === o.para) return o;
    return this.#batch(() => { // 잠깐 글자처럼 바꾸는 동안에는 쪽을 나누지 않는다
      let now = null;
      this.setProps(o, { treatAsChar: true });
      try { now = this.moveInline(o, { sec, para, off: 0, cell: null }); } finally {
        const back = Object.fromEntries(PLACE.filter((k) => p0[k] !== undefined).map((k) => [k, p0[k]]));
        this.setProps(now || o, { treatAsChar: false, ...back });
      }
      return now;
    });
  }
}
