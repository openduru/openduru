// 한글 문서 고치기의 엔진 쪽 층. 화면(DOM)을 모르므로 Node 시험에서도 그대로 쓴다.
//
// 자리(pos)는 { sec, para, off, cell } 이다.
// - 본문: cell = null, para = 구역 안 문단 번호, off = 문단 안 글자 자리
// - 표 칸(글상자 포함): cell = { ppi, path }. ppi = 표를 품은 본문 문단, path = 엔진의 칸 경로
//   [{ controlIndex, cellIndex, cellParaIndex }, ...](겹친 표는 여러 단계). para는 path 마지막 단계의 cellParaIndex와 같다.
// - 머리말·꼬리말·각주·미주: box가 있다. 엔진 함수가 따로라 side-ops.js가 맡는다
// 한 번에 고르는 범위(선택)는 같은 '그릇'(본문 또는 같은 칸) 안에서만 다룬다.

import { registerWidths } from '../font-widths.js';
import { SideOps, sameSide } from './side-ops.js';

const NONE = 0xFFFFFFFF;

const parse = (s) => {
  if (typeof s !== 'string') return s;
  try { return JSON.parse(s); } catch { return s; }
};
const textOf = (s) => {
  const j = parse(s);
  return typeof j === 'string' ? j : (j && typeof j.text === 'string' ? j.text : String(s ?? ''));
};

/** 같은 그릇(본문, 또는 같은 표 칸)인가 */
export function sameBox(a, b) {
  if (!a || !b || a.sec !== b.sec || !sameSide(a.box, b.box)) return false;
  if (!a.cell && !b.cell) return true;
  if (!a.cell || !b.cell || a.cell.ppi !== b.cell.ppi || a.cell.path.length !== b.cell.path.length) return false;
  return a.cell.path.every((s, i) => {
    const t = b.cell.path[i];
    const last = i === a.cell.path.length - 1;
    return s.controlIndex === t.controlIndex && s.cellIndex === t.cellIndex && (last || s.cellParaIndex === t.cellParaIndex);
  });
}

/** 같은 그릇 안에서 앞뒤 비교: 음수면 a가 앞 */
export function cmp(a, b) { return a.para !== b.para ? a.para - b.para : a.off - b.off; }
export function samePos(a, b) { return !!a && !!b && sameBox(a, b) && a.para === b.para && a.off === b.off; }

/** 같은 그릇의 다른 문단·자리 */
export function at(p, para, off) {
  if (!p.cell) return p.box ? { sec: p.sec, para, off, cell: null, box: p.box } : { sec: p.sec, para, off, cell: null };
  const path = p.cell.path.map((s) => ({ ...s }));
  path[path.length - 1].cellParaIndex = para;
  return { sec: p.sec, para, off, cell: { ppi: p.cell.ppi, path } };
}

/** 엔진이 돌려준 자리(hitTest·moveVertical 등) → pos */
export function fromEngine(j) {
  j = parse(j);
  if (!j || typeof j !== 'object' || j.sectionIndex == null) return null;
  const sec = j.sectionIndex;
  const off = j.charOffset ?? 0;
  if (j.parentParaIndex != null && j.parentParaIndex !== NONE) {
    let path = Array.isArray(j.cellPath) && j.cellPath.length ? j.cellPath : null;
    if (!path && j.controlIndex != null) path = [{ controlIndex: j.controlIndex, cellIndex: j.cellIndex ?? 0, cellParaIndex: j.cellParaIndex ?? 0 }];
    if (path) {
      path = path.map((s) => ({ controlIndex: s.controlIndex, cellIndex: s.cellIndex, cellParaIndex: s.cellParaIndex ?? 0 }));
      return { sec, para: path[path.length - 1].cellParaIndex, off, cell: { ppi: j.parentParaIndex, path } };
    }
  }
  return { sec, para: j.paragraphIndex ?? 0, off, cell: null };
}

const LENGTHS = ['marginLeft', 'marginRight', 'indent', 'spacingBefore', 'spacingAfter'];
/** 엔진의 문단 모양 → 길이를 HWPUNIT으로. 파일에는 두 배 값(…Raw)이 들어 있고, 엔진이 주는 marginLeft 등은 화면 픽셀이라 쓰지 않는다 */
export function fromEnginePara(json) {
  const p = typeof json === 'string' ? parse(json) : json;
  if (!p) return p;
  const o = { ...p };
  for (const k of LENGTHS) o[k] = Number.isFinite(p[`${k}Raw`]) ? p[`${k}Raw`] / 2 : Math.round((p[k] || 0) * 75);
  if (p.tabStops) o.tabStops = p.tabStops.map((t) => ({ ...t, position: t.position / 2 })); // 탭 자리도 두 배로 들어 있다
  if (p.lineSpacingType && p.lineSpacingType !== 'Percent') o.lineSpacing = Math.round(p.lineSpacing * 7.5) * 10; // 엔진이 0.1픽셀까지만 주어 0.1pt로 맞춘다
  return o;
}
/** HWPUNIT 길이 → 엔진에 쓸 두 배 값 */
export function toEnginePara(props) {
  const o = { ...props };
  if (o.tabStops) o.tabStops = o.tabStops.map((t) => ({ ...t, position: Math.round(t.position * 2) }));
  for (const k of LENGTHS) if (k in o) o[k] = Math.round(o[k] * 2);
  if (o.lineSpacingType && o.lineSpacingType !== 'Percent' && 'lineSpacing' in o) o.lineSpacing = Math.round(o.lineSpacing * 2);
  return o;
}

export class DocOps {
  /** doc: rhwp HwpDocument */
  constructor(doc) { this.doc = doc; this.version = 0; this.side = new SideOps(doc); }

  #path(p) { return JSON.stringify(p.cell.path); }
  /** 한 단계짜리 칸이면 [ctrl, cell, cellPara] (경로판이 없는 엔진 함수용) */
  #flat(p) {
    if (!p.cell || p.cell.path.length !== 1) return null;
    const s = p.cell.path[0];
    return [s.controlIndex, s.cellIndex, s.cellParaIndex];
  }

  // ---------------- 읽기 ----------------
  paraCount(p) {
    if (p.box) return this.side.paraCount(p);
    return p.cell ? this.doc.getCellParagraphCountByPath(p.sec, p.cell.ppi, this.#path(p)) : this.doc.getParagraphCount(p.sec);
  }

  /** 문단 길이. 글자처럼 놓인 그림·수식도 한 글자로 센다(커서 자리와 같은 셈) */
  len(p) {
    if (p.box) return this.side.len(p);
    return p.cell ? this.doc.getCellLogicalLengthByPath(p.sec, p.cell.ppi, this.#path(p)) : this.doc.getLogicalLength(p.sec, p.para);
  }
  /** 개체를 세지 않은 글자 수 */
  #plainLen(p) { return p.cell ? this.doc.getCellParagraphLengthByPath(p.sec, p.cell.ppi, this.#path(p)) : this.doc.getParagraphLength(p.sec, p.para); }

  // 엔진의 커서·나누기·표 넣기는 글자처럼 놓인 개체를 한 글자로 세지만, 글자 서식·그림 넣기·HTML 내보내기와 칸 안의 글 넣기는 세지 않는다.
  // pos.off는 늘 개체를 세는 쪽이고, 세지 않는 함수에 넘길 때만 바꾼다.
  #hasObjects(p) { return !p.box && this.len(p) !== this.#plainLen(p); }
  #textOff(p) {
    if (!this.#hasObjects(p)) return p.off;
    return p.cell ? this.doc.cellLogicalToTextOffset(p.sec, p.cell.ppi, this.#path(p), p.off) : this.doc.logicalToTextOffset(p.sec, p.para, p.off);
  }
  /** 거꾸로: 글자만 센 자리 → 커서 자리 */
  #caretOff(p, off) {
    if (!this.#hasObjects(p)) return off;
    return p.cell ? this.doc.cellTextToLogicalOffset(p.sec, p.cell.ppi, this.#path(p), off) : this.doc.textToLogicalOffset(p.sec, p.para, off);
  }

  /** 커서 자리 ↔ 개체를 세지 않은 글자 자리(링크·책갈피처럼 글자만 세는 엔진 함수용) */
  plain(p) { return this.#textOff(p); }
  logical(p, off) { return this.#caretOff(p, off); }

  /** 본문 문단의 몇 번째 자리에 이 개체가 있는가(글자처럼 놓인 앞 개체도 한 글자로 센다) */
  objectOffset(sec, para, ctrl) {
    const pos = parse(this.doc.getControlTextPositions(sec, para));
    const at = pos[ctrl] ?? 0, here = pos.map((_, i) => i).filter((i) => pos[i] === at);
    const from = this.doc.textToLogicalOffset(sec, para, at); // 이 글자 자리에 놓인 개체들의 앞
    if (here.length < 2) return from;
    let n = 0;
    for (const i of here) if (i < ctrl && (this.#inline(sec, para, i) || this.#noteLike(sec, para, i))) n++;
    return from + n;
  }
  /** 각주·미주·덧말·글자 겹치기처럼 늘 한 글자 자리를 차지하는 것 */
  #noteLike(sec, para, ctrl) {
    let at = para; // 엔진은 문서 전체에서 몇 번째 문단인지로 센다
    for (let s = 0; s < sec; s++) at += this.doc.getParagraphCount(s);
    const c = parse(this.doc.getControls()).find((x) => x.list === 0 && x.para === at && x.controlIndex === ctrl);
    return !!c && (['fn', 'en'].includes(c.ctrlId.trim()) || !c.ctrlId);
  }
  #inline(sec, para, ctrl) {
    for (const get of ['getTableProperties', 'getPictureProperties', 'getShapeProperties']) {
      try { return !!parse(this.doc[get](sec, para, ctrl)).treatAsChar; } catch { /* 다른 개체 */ }
    }
    return false;
  }

  /** 문단 글(앞에서 n자). 칸 안은 경로판 함수로 */
  text(p, start = 0, count = null) {
    if (p.box) return [...this.side.text(p)].slice(start, count == null ? undefined : start + count).join('').replace(/[\u0015-\u0017]/g, '#'); // 쪽 번호 자리
    const n = Math.max(0, (count == null ? this.len(p) - start : count));
    if (!n) return '';
    if (this.#hasObjects(p)) { // 개체 자리는 대신 글자(U+FFFC)로 채워 자리를 맞춘다
      const len = this.#plainLen(p);
      const plain = textOf(p.cell ? this.doc.getTextInCellByPath(p.sec, p.cell.ppi, this.#path(p), 0, len) : this.doc.getTextRange(p.sec, p.para, 0, len));
      const out = Array(this.len(p)).fill('\uFFFC');
      for (let i = 0; i < plain.length; i++) { // 개체 바로 앞 글자의 다음 자리가 아니라 글자 자신의 자리
        const k = this.#caretOff(p, i + 1) - 1;
        out[k] = plain[i];
      }
      return out.slice(start, start + n).join('');
    }
    if (!p.cell) return textOf(this.doc.getTextRange(p.sec, p.para, start, n));
    if (typeof this.doc.getTextAtCellCaretByPath === 'function') return textOf(this.doc.getTextAtCellCaretByPath(p.sec, p.cell.ppi, this.#path(p), start, n));
    const f = this.#flat(p);
    return f ? textOf(this.doc.getTextInCell(p.sec, p.cell.ppi, f[0], f[1], f[2], start, n)) : '';
  }

  /** 커서 사각형 { pageIndex, x, y, height } (쪽 안 문서 px) */
  rect(p) {
    try {
      if (p.box) return this.side.rect(p);
      if (!p.cell) return parse(this.doc.getCursorRect(p.sec, p.para, p.off));
      // 여러 쪽에 걸친 표의 칸은 첫 쪽부터 찾아 느리다. 줄 배치가 그대로인 이어 치기에서는 앞에서 찾은 쪽부터 본다.
      // 앞 자리보다 뒤로 간 커서에만 쓴다(쪽 경계에서는 뒤쪽부터 찾으면 다른 자리가 나온다).
      const path = this.#path(p), s = this.seen, near = s && s.sec === p.sec && s.ppi === p.cell.ppi && s.path === path && p.off >= s.off;
      const r = parse(near ? this.doc.getCursorRectByPathNear(p.sec, p.cell.ppi, path, p.off, s.page) : this.doc.getCursorRectByPath(p.sec, p.cell.ppi, path, p.off));
      if (r) this.seen = { sec: p.sec, ppi: p.cell.ppi, path, off: p.off, page: r.pageIndex };
      return r;
    } catch { return null; }
  }

  /** 커서부터 그 문단 끝까지 놓인 쪽들. 모르면 null */
  pagesFrom(p) {
    const a = this.rect(p), seen = this.seen, b = a && this.rect(at(p, p.para, this.len(p)));
    this.seen = seen; // 문단 끝을 찾은 자리는 다음 치기의 실마리로 쓰지 않는다
    if (!a || !b || b.pageIndex < a.pageIndex) return null;
    return Array.from({ length: b.pageIndex - a.pageIndex + 1 }, (_, i) => a.pageIndex + i);
  }

  /** 고른 범위의 줄마다 사각형 [{ pageIndex, x, y, width, height }] */
  selectionRects(a, b) {
    if (cmp(a, b) > 0) [a, b] = [b, a];
    try {
      if (a.box) return this.side.selectionRects(a, b, this.version);
      if (this.noteOf(a)) return this.#noteCellRects(a, b);
      return parse(a.cell
        ? this.doc.getSelectionRectsInCellByPath(a.sec, a.cell.ppi, this.#path(a), a.para, a.off, b.para, b.off)
        : this.doc.getSelectionRects(a.sec, a.para, a.off, b.para, b.off)) || [];
    } catch { return []; }
  }

  /** 각주 안 표의 칸: 글자마다 커서 자리를 물어 줄마다 묶는다(칸의 글은 짧다) */
  #noteCellRects(a, b) {
    const out = [];
    for (let para = a.para; para <= b.para; para++) {
      const p = at(a, para, 0), end = para === b.para ? b.off : this.len(p);
      let last = null;
      for (let off = para === a.para ? a.off : 0; off <= end; off++) {
        const r = this.rect(at(p, para, off)); if (!r) continue;
        if (last && last.pageIndex === r.pageIndex && Math.abs(last.y - r.y) < 2) last.width = r.x - last.x;
        else out.push(last = { pageIndex: r.pageIndex, x: r.x, y: r.y, width: 0, height: r.height });
      }
    }
    return out.filter((r) => r.width > 0 || a.para !== b.para).map((r) => ({ ...r, width: Math.max(4, r.width) }));
  }

  /** 문서를 고치거나 글꼴이 바뀌어 배치가 달라졌을 때 */
  layoutChanged() { if (!this.steady) this.seen = null; this.steady = false; this.trees = null; this.objects = null; this.version++; }

  /** 쪽의 줄과 본문 표 자리(배치가 바뀌기 전까지 담아 둔다). lines: { pi, box, area }, tables: { pi, box, area } */
  #pageLines(page) {
    this.trees ||= new Map();
    let t = this.trees.get(page);
    if (t) return t;
    t = { lines: [], tables: [] };
    const walk = (n, area, inTable) => {
      if (n.type === 'TextLine') t.lines.push({ pi: n.children?.find((c) => c.pi != null)?.pi ?? n.pi, box: n.bbox, area, inTable });
      if (n.type === 'Table' && !inTable && n.pi != null) t.tables.push({ pi: n.pi, box: n.bbox, area });
      const next = n.type === 'Column' || n.type === 'Cell' ? n.bbox : area;
      for (const c of n.children || []) walk(c, next, inTable || n.type === 'Table');
    };
    try { walk(parse(this.doc.getPageRenderTree(page)), null, false); } catch { /* 빈 쪽으로 */ }
    this.trees.set(page, t);
    return t;
  }

  /**
   * 고른 범위를 한글처럼 칠할 사각형. 줄마다 줄 간격과 문단 위·아래 간격까지 채워 다음 줄과 맞닿고,
   * 첫 줄은 고르기 시작한 자리부터, 다음 줄부터는 문단 왼쪽부터 칠한다. 고른 범위 안의 표는 통째로 칠한다.
   */
  blockRects(a, b) {
    if (cmp(a, b) > 0) [a, b] = [b, a];
    let raw = this.selectionRects(a, b);
    if (a.box || raw[0]?.lying || this.noteOf(a)) return raw; // 세로쓰기는 줄마다 글자 폭으로 칠한다
    if (!raw.length) return a.cell ? raw : this.#coverObjects(a, b, []).map(({ area, pi, ...r }) => r);
    const start = this.rect(a);
    // 줄이 바뀌는 자리에서 고르기 시작하면 엔진은 앞줄 끝도 준다
    if (start && raw.length > 1 && raw[0].pageIndex === start.pageIndex && raw[0].y + raw[0].height <= start.y) raw = raw.slice(1);
    raw = this.#joinLines(raw, start);
    const props = new Map();
    const paraAt = (pi) => { if (!props.has(pi)) props.set(pi, this.paraProps(at(a, pi, 0)) || {}); return props.get(pi); };
    const inCell = !!a.cell;
    const out = raw.map((r) => {
      let best = null;
      for (const l of this.#pageLines(r.pageIndex).lines) {
        if (l.inTable !== inCell || l.pi < a.para || l.pi > b.para || r.y < l.box.y - 1 || r.y + r.height > l.box.y + l.box.h + 1) continue;
        if (r.x < l.box.x - 1 || (l.area && r.x > l.area.x + l.area.w + 1)) continue;
        if (!best || l.box.x >= best.box.x) best = l;
      }
      return { r, line: best };
    });
    const first = this.lineInfo(a), last = this.lineInfo(b);
    const rects = out.map(({ r, line }, i) => {
      const o = { pageIndex: r.pageIndex, x: r.x, y: r.y, width: r.width, height: r.height, area: line?.area, pi: line?.pi };
      if (i === 0 && start && start.pageIndex === r.pageIndex) { o.x = start.x; o.width = Math.max(0, r.x + r.width - start.x); }
      if (!line) return o;
      const p = paraAt(line.pi);
      const h = Math.max(line.box.h, r.height), ls = p.lineSpacingType && p.lineSpacingType !== 'Percent' ? p.lineSpacing / 75 : p.lineSpacing || 160;
      const pitch = p.lineSpacingType === 'Fixed' ? ls : p.lineSpacingType === 'SpaceOnly' ? h + ls : p.lineSpacingType === 'Minimum' ? Math.max(h, ls) : h + r.height * (ls / 100 - 1); // 그림 줄은 글자 높이만큼만 간격이 붙는다
      let top = line.box.y, bottom = top + Math.max(pitch, 1);
      const isFirst = i === 0 ? !first.lineIndex : out[i - 1].line?.pi !== line.pi;
      const isLast = i === out.length - 1 ? last.lineIndex == null || last.lineIndex + 1 >= last.lineCount : out[i + 1].line?.pi !== line.pi;
      if (isFirst) top -= p.spacingBeforePx || 0;
      if (isLast) bottom += p.spacingAfterPx || 0;
      if (line.area) { top = Math.max(top, line.area.y); if (inCell) bottom = Math.min(bottom, line.area.y + line.area.h); }
      return Object.assign(o, { y: top, height: bottom - top });
    });
    if (!inCell) this.#coverObjects(a, b, rects);
    // 셈의 작은 어긋남으로 줄 사이에 틈이나 겹침이 생기지 않게 다음 줄에 맞춘다
    for (let i = 0; i + 1 < rects.length; i++) {
      const p = rects[i], n = rects[i + 1];
      if (p.pageIndex === n.pageIndex && n.y > p.y && p.area?.x === n.area?.x && n.y - (p.y + p.height) < 6) p.height = n.y - p.y;
    }
    return rects.map(({ area, pi, ...r }) => r);
  }

  /** 엔진(0.9.3부터)은 글자처럼 놓인 그림을 한 줄에서 따로 떼어 준다. 같은 줄끼리 잇고, 높이는 글자의 것을 쓴다 */
  #joinLines(raw, start) {
    const out = [], pic = (r) => this.#pageObjects(r.pageIndex).some((t) => Math.abs(t.x - r.x) < 1 && Math.abs(t.y - r.y) < 1 && Math.abs(t.h - r.height) < 1);
    for (const r of raw) {
      const p = out.at(-1), meet = p && p.pageIndex === r.pageIndex && Math.abs(p.x + p.width - r.x) < 1.5 && r.y < p.y + p.height && p.y < r.y + r.height;
      if (!meet) { out.push({ ...r }); continue; }
      const low = r.height < p.height ? r : p;
      Object.assign(p, { width: r.x + r.width - p.x, y: low.y, height: low.height });
    }
    for (const r of out) if (start && r.height > start.height && pic(r)) Object.assign(r, { y: r.y + (r.height - start.height) / 2, height: start.height });
    return out;
  }
  /** 고른 범위에 든 본문 표·그림·도형: 그 줄을 개체 크기로 넓히고, 다음 쪽으로 이어진 표 조각도 넣는다 */
  #coverObjects(a, b, rects) {
    const page0 = rects[0]?.pageIndex ?? this.#objectPage(a), end = Math.max(rects[rects.length - 1]?.pageIndex ?? 0, this.#objectPage(b));
    for (let page = page0; page <= end; page++) {
      for (const t of this.#pageObjects(page)) {
        if (t.sec !== a.sec || t.pi < a.para || t.pi > b.para || !this.#covers(a, b, t)) continue;
        const area = t.kind === 'table' ? this.#pageLines(page).tables.find((x) => x.pi === t.pi)?.area : null;
        const gap = area ? Math.max(0, t.x - area.x) : 0;
        const box = { pageIndex: page, x: t.x - gap, y: t.y - gap, width: t.w + gap * 2, height: t.h + gap * 2, area, pi: t.pi };
        const k = rects.findIndex((r) => r.pageIndex === page && r.pi === t.pi && r.y < box.y + box.height && box.y < r.y + r.height);
        if (k >= 0) {
          const r = rects[k], top = Math.min(r.y, box.y), bottom = Math.max(box.y + box.height, r.y + r.height), left = Math.min(r.x, box.x);
          Object.assign(r, { width: Math.max(r.x + r.width, box.x + box.width) - left, x: left, y: top, height: bottom - top });
        } else {
          const at0 = rects.findIndex((r) => r.pageIndex > page || (r.pageIndex === page && r.y >= box.y));
          rects.splice(at0 < 0 ? rects.length : at0, 0, box);
        }
      }
    }
    return rects;
  }
  /** 자리의 쪽. 개체만 든 문단은 커서 상자가 다른 쪽을 가리킬 수 있어 개체가 그려진 쪽을 먼저 본다 */
  #objectPage(p) { return this.rect(p)?.pageIndex ?? 0; }
  /** 쪽에 놓인 본문 개체 [{ kind, sec, pi, ci, x, y, w, h }] */
  #pageObjects(page) {
    this.objects ||= new Map();
    let list = this.objects.get(page);
    if (list) return list;
    list = [];
    try {
      for (const c of parse(this.doc.getPageControlLayout(page)).controls || []) {
        if (c.cellPath?.length || c.paraIdx == null || c.controlIdx == null || c.secIdx == null || list.some((o) => o.sec === c.secIdx && o.pi === c.paraIdx && o.ci === c.controlIdx && o.w >= c.w)) continue;
        list.push({ kind: c.type, sec: c.secIdx, pi: c.paraIdx, ci: c.controlIdx, x: c.x, y: c.y, w: c.w, h: c.h });
      }
    } catch { /* 빈 쪽으로 */ }
    this.objects.set(page, list);
    return list;
  }
  /** 글자처럼 놓인 개체는 그 한 글자가, 떠 있는 개체는 딸린 문단의 처음이 범위에 들어야 한다 */
  #covers(a, b, t) {
    const off = this.objectOffset(t.sec, t.pi, t.ci), inline = this.#inline(t.sec, t.pi, t.ci) ? 1 : 0;
    const from = { para: t.pi, off }, to = { para: t.pi, off: off + inline };
    return cmp(a, from) <= 0 && (inline ? cmp(to, b) <= 0 : t.pi < b.para || b.off > off);
  }

  charProps(p) {
    try {
      if (p.box) return this.side.charProps(p);
      return parse(p.cell
        ? this.doc.getCellCharPropertiesAtByPath(p.sec, p.cell.ppi, this.#path(p), this.#textOff(p))
        : this.doc.getCharPropertiesAt(p.sec, p.para, this.#textOff(p)));
    } catch { return null; }
  }

  /** 길이(여백·들여쓰기·문단 간격·고정 줄 간격)는 HWPUNIT(1/100pt). applyPara에도 같은 단위로 준다 */
  paraProps(p) {
    try {
      if (p.box) return fromEnginePara(this.side.paraProps(p));
      return fromEnginePara(p.cell
        ? this.doc.getCellParaPropertiesAtByPath(p.sec, p.cell.ppi, this.#path(p))
        : this.doc.getParaPropertiesAt(p.sec, p.para));
    } catch { return null; }
  }

  /** { id, name } 또는 null(겹친 표 칸처럼 엔진이 스타일을 못 읽는 곳) */
  styleAt(p) {
    if (p.box) return null;
    try {
      if (!p.cell) return parse(this.doc.getStyleAt(p.sec, p.para));
      const f = this.#flat(p);
      return f ? parse(this.doc.getCellStyleAt(p.sec, p.cell.ppi, f[0], f[1], f[2])) : null;
    } catch { return null; }
  }

  styles() { try { return parse(this.doc.getStyleList()) || []; } catch { return []; } }

  /** 줄의 처음·끝 글자 자리(Home·End) */
  lineInfo(p) {
    try {
      if (p.box) return this.side.lineInfo(p, this.version);
      if (!p.cell) return parse(this.doc.getLineInfo(p.sec, p.para, p.off));
      const f = this.#flat(p);
      if (f) return parse(this.doc.getLineInfoInCell(p.sec, p.cell.ppi, f[0], f[1], f[2], p.off));
    } catch { /* 아래로 */ }
    return { charStart: 0, charEnd: this.len(p) };
  }

  /** 위·아래 줄로(엔진이 줄·문단·표·쪽 경계를 모두 처리). → { pos, preferredX } */
  vertical(p, delta, preferredX = -1) {
    try {
      if (p.box) return this.side.vertical(p, delta, preferredX, this.version);
      const r = parse(p.cell
        ? this.doc.moveVerticalByPath(p.sec, p.cell.ppi, this.#path(p), p.off, delta, preferredX)
        : this.doc.moveVertical(p.sec, p.para, p.off, delta, preferredX, NONE, NONE, NONE, NONE));
      let pos = fromEngine(r);
      if (pos && p.cell?.path.length === 2 && pos.off === p.off && sameBox(p, pos) && pos.para === p.para) { // 각주 안 표의 끝 줄이면 각주의 앞뒤 문단으로
        const note = this.noteOf(p), para = p.cell.path[0].cellParaIndex + delta, box = note && this.side.openNote(note.sec, note.host, note.ctrl);
        if (box && para >= 0 && para < this.side.paraCount(box)) { pos = { ...box, para, off: 0 }; pos.off = delta < 0 ? this.side.len(pos) : this.side.min(pos); }
      }
      return pos ? { pos, preferredX: r.preferredX ?? preferredX } : null;
    } catch { return null; }
  }

  /** 쪽 안 한 점 → pos */
  hit(page, x, y) {
    try { const p = fromEngine(this.doc.hitTest(page, x, y)); return p?.cell?.ppi > 0xffff0000 ? this.#inNote(p, page, x, y) : p; } catch { return null; }
  }
  /** 각주 안의 표: 엔진은 쪽의 몇 번째 각주인지(sec)와 표시 번호(ppi)로 알린다. 본문 문단에서 시작해 각주를 지나는 경로로 바꾼다. 표 밖이면 null */
  #inNote(p, page, x, y) {
    const i = parse(this.doc.getPageFootnoteInfo(page, p.sec));
    if (i.sourceType !== 'body') return null; // 표 칸에 달린 각주는 아직 고치지 못한다
    const q = { ...p, sec: i.sectionIdx, cell: { ppi: i.paraIdx, path: [{ controlIndex: i.controlIdx, cellIndex: 0, cellParaIndex: 0xffffffff - 2000 - p.cell.ppi }, ...p.cell.path] } };
    const boxes = parse(this.doc.getTableCellBboxesOnPage(q.sec, q.cell.ppi, JSON.stringify(q.cell.path.slice(0, 2)), page));
    return boxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ? q : null;
  }
  /** 각주 안의 표 칸이면 그 각주 { sec, host, ctrl } */
  noteOf(p) {
    const s = p?.cell?.path[0];
    if (!s || p.box) return null;
    if (this.notes?.version !== this.version) this.notes = { version: this.version, known: new Map() };
    const key = `${p.sec}:${p.cell.ppi}:${s.controlIndex}`, { known } = this.notes;
    if (!known.has(key)) { let on = false; try { on = parse(this.doc.getNoteEditInfo(p.sec, p.cell.ppi, s.controlIndex)).kind === 'footnote'; } catch { /* 표나 글상자 */ } known.set(key, on); }
    return known.get(key) ? { sec: p.sec, host: p.cell.ppi, ctrl: s.controlIndex } : null;
  }
  /** 각주 안의 표에서 한 겹 나온 자리는 각주의 글이다 */
  settled(p) {
    if (p?.cell?.path.length !== 1) return p;
    const n = this.noteOf(p); if (!n) return p;
    const q = { ...this.side.openNote(n.sec, n.host, n.ctrl), para: p.para };
    return { ...q, off: Math.max(this.side.min(q), Math.min(p.off, this.side.len(q))) };
  }

  // ---------------- 고치기 (모두 고친 뒤 커서 자리를 돌려준다) ----------------
  insert(p, text) {
    if (!text) return p;
    // 줄바꿈이 든 글은 문단을 나누며 넣는다
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    let cur = p;
    lines.forEach((line, i) => {
      if (i > 0) cur = this.split(cur);
      if (!line) return;
      if (cur.box) { cur = this.side.insert(cur, line); return; }
      if (cur.cell && cur.off && this.#hasObjects(cur)) { cur = this.#insertBeside(cur, line); return; }
      const r = parse(cur.cell
        ? this.doc.insertTextInCellByPath(cur.sec, cur.cell.ppi, this.#path(cur), cur.off, line)
        : this.doc.insertTextLogical(cur.sec, cur.para, cur.off, line));
      cur = at(cur, cur.para, r?.logicalOffset ?? r?.charOffset ?? cur.off + line.length);
    });
    return cur;
  }
  /** 글자처럼 놓인 개체가 든 칸 문단에 넣기. 엔진은 개체 바로 뒤에는 넣지 못해(앞에 들어간다) 거기서 문단을 나눠 넣고 다시 합친다 */
  #insertBeside(p, line) {
    const put = (q, off) => this.doc.insertTextInCellByPath(q.sec, q.cell.ppi, this.#path(q), off, line);
    if (this.text(p, p.off - 1, 1) === '\uFFFC') { const q = this.split(p); put(q, 0); this.mergeBack(q); } else put(p, this.#textOff(p));
    return at(p, p.para, p.off + [...line].length);
  }

  /** 줄이 늘거나 줄었으면 바로 쪽을 나눈다. 겹친 칸이고 hold면 표 높이를 맞춘 뒤 한 번만 나누게 settleFlow까지 미룬다 */
  #flow(r, nested) {
    this.steady = r.cellFlowChanged === false;
    if (this.steady) return;
    if (this.hold && nested) this.owed = true; else this.settle();
  }
  settleFlow() { this.hold = false; if (this.owed) { this.owed = false; this.settle(); } }

  /** a~b 지우기(같은 그릇). 문단을 넘으면 합쳐진다. */
  /**
   * 한 문단 안의 짧은 글 바꾸기(입력기 조합·글자 치기): a부터 count글자를 text로.
   * 본문 문단이면 엔진의 빠른 길을 쓴다 — 줄 구성만 다시 하고, 문단 높이가 그대로면 쪽을 다시 나누지 않는다.
   * 지우기+넣기는 그때마다 문서 전체 쪽 나눔을 두 번 해서 한글 입력이 느렸다(0.3.1 의견).
   */
  replaceShort(a, count, text) {
    this.steady = false; // 참이면 줄 배치가 그대로라 표 높이도 그대로다
    if (!a.cell && !a.box && !this.#hasObjects(a) && count <= 8 && [...text].length <= 8 && !/[\r\n\t]/.test(text) && typeof this.doc.replaceBodyTextLocal === 'function') {
      try {
        const r = parse(this.doc.replaceBodyTextLocal(a.sec, a.para, a.off, count, text));
        return at(a, a.para, r && r.charOffset != null ? r.charOffset : a.off + text.length);
      } catch { /* 아래 보통 길로 */ }
    }
    // 표 칸·글상자(목차 틀 등) 안: 지우기+넣기는 글자마다 문서 전체 쪽 나눔을 두 번 한다(0.3.3 의견: 목차 입력이 느림).
    // 줄 높이가 그대로면 쪽 나눔을 미루고(settle), 줄이 늘거나 줄면 바로 다시 나눈다.
    const f = !(a.cell && this.#hasObjects(a)) && this.#flat(a);
    if (f && (count || text) && count <= 8 && [...text].length <= 8 && !/[\r\n\t]/.test(text) && typeof this.doc.replaceTextInCellDeferredPagination === 'function') {
      try {
        const to = [a.sec, a.cell.ppi, ...f, a.off];
        const r = parse(!count ? this.doc.insertTextInCellDeferredPagination(...to, text)
          : !text ? this.doc.deleteTextInCellDeferredPagination(...to, count)
            : this.doc.replaceTextInCellDeferredPagination(...to, count, text));
        this.unsettled = true;
        this.#flow(r, false);
        return at(a, a.para, r.charOffset ?? a.off + text.length);
      } catch { /* 아래 보통 길로 */ }
    }
    // 겹친 표의 칸
    if (a.cell && !a.box && a.cell.path.length > 1 && !this.#hasObjects(a) && (count || text) && count <= 8 && [...text].length <= 8 && !/[\r\n\t]/.test(text) && typeof this.doc.replaceTextInCellByPathDeferredPagination === 'function') {
      const r = parse(this.doc.replaceTextInCellByPathDeferredPagination(a.sec, a.cell.ppi, this.#path(a), a.off, count, text));
      this.unsettled = true;
      this.#flow(r, true);
      return at(a, a.para, r.charOffset ?? a.off + text.length);
    }
    const s = count ? this.deleteRange(a, at(a, a.para, a.off + count)) : a;
    return text ? this.insert(s, text) : s;
  }

  /** 커서 뒤의 count글자 지우기 → 새 커서 */
  deleteForward(a, count) { return this.replaceShort(a, count, ''); }
  /** 도구가 읽을 글(찾기·맞춤법·계산). 지운 것으로 적힌 글은 빠진다(track-ops.js) */
  shownText(p) { return this.text(p); }
  /** 변경 내용 추적이 켜져 있어도 적지 않고 고친다(track-ops.js) */
  raw(fn) { return fn(); }

  /** 미뤄 둔 쪽 나눔을 마친다 */
  settle() {
    if (!this.unsettled) return;
    this.unsettled = false;
    const t = performance.now();
    this.doc.flushDeferredPagination();
    const cost = performance.now() - t;
    if (cost > 5) this.settleCost = cost; // 이미 나눠 둔 것을 마칠 때는 재지 않는다
  }

  deleteRange(a, b) {
    if (cmp(a, b) > 0) [a, b] = [b, a];
    if (cmp(a, b) === 0) return a;
    if (a.box) return this.side.deleteRange(a, b);
    if (a.cell && (this.#hasObjects(a) || (b.para !== a.para && this.#hasObjects(b)))) { this.doc.deleteRangeInCellByPathLogical(a.sec, a.cell.ppi, this.#path(a), a.para, a.off, b.para, b.off); return a; }
    if (a.para === b.para) {
      if (a.cell) this.doc.deleteTextInCellByPath(a.sec, a.cell.ppi, this.#path(a), a.off, b.off - a.off);
      else if (this.#hasObjects(a)) this.doc.deleteRangeLogical(a.sec, a.para, a.off, b.para, b.off);
      else this.doc.deleteText(a.sec, a.para, a.off, b.off - a.off);
      return a;
    }
    if (a.cell) this.doc.deleteRangeInCellByPath(a.sec, a.cell.ppi, this.#path(a), a.para, a.off, b.para, b.off);
    else this.doc.deleteRangeLogical(a.sec, a.para, a.off, b.para, b.off);
    return a;
  }

  /** Shift+Enter: 문단은 그대로 두고 줄만 바꾼다(강제 줄 나누기) */
  lineBreak(p) {
    if (p.box) return this.side.insert(p, '\n');
    if (p.cell && this.#hasObjects(p)) return this.#insertBeside(p, '\n');
    const r = parse(p.cell
      ? this.doc.insertTextInCellByPath(p.sec, p.cell.ppi, this.#path(p), p.off, '\n')
      : this.doc.insertTextLogical(p.sec, p.para, p.off, '\n'));
    return at(p, p.para, r?.logicalOffset ?? r?.charOffset ?? p.off + 1);
  }

  /** Enter: 문단 나누기 */
  split(p) {
    if (p.box) return this.side.split(p);
    const r = parse(p.cell
      ? this.doc.splitParagraphInCellByPath(p.sec, p.cell.ppi, this.#path(p), p.off)
      : this.doc.splitParagraph(p.sec, p.para, p.off));
    const np = r && (r.cellParaIndex ?? r.paraIdx);
    return at(p, np != null ? np : p.para + 1, 0);
  }

  /** 문단 맨 앞에서 Backspace: 앞 문단과 합치기 */
  mergeBack(p) {
    if (p.para <= 0) return p;
    if (p.box) return this.side.mergeBack(p);
    const join = this.len(at(p, p.para - 1, 0));
    const r = parse(p.cell
      ? this.doc.mergeParagraphInCellByPath(p.sec, p.cell.ppi, this.#path(p))
      : this.doc.mergeParagraph(p.sec, p.para));
    const np = r && (r.cellParaIndex ?? r.paraIdx);
    return at(p, np != null ? np : p.para - 1, join);
  }

  /** 문단 맨 끝에서 Delete: 다음 문단을 끌어오기 */
  mergeForward(p) {
    if (p.para + 1 >= this.paraCount(p)) return p;
    const next = at(p, p.para + 1, 0);
    this.mergeBack(next);
    return p;
  }

  /** 범위의 문단들마다 [시작, 끝] 글자 자리 */
  #spans(a, b) {
    if (cmp(a, b) > 0) [a, b] = [b, a];
    const out = [];
    for (let k = a.para; k <= b.para; k++) {
      const q = at(a, k, 0);
      const s = k === a.para ? a.off : 0;
      const e = k === b.para ? b.off : this.len(q);
      out.push([q, s, e]);
    }
    return out;
  }

  // ---------------- 표 (커서가 표 칸 안일 때) ----------------
  /** 칸의 행·열 {row, col, rowSpan, colSpan} */
  cellInfo(p) {
    if (!p.cell) return null;
    try { return parse(this.doc.getCellInfoByPath(p.sec, p.cell.ppi, this.#path(p))); } catch { return null; }
  }
  /** 표 크기 {rowCount, colCount, cellCount} */
  tableDims(p) {
    if (!p.cell) return null;
    try { return parse(this.doc.getTableDimensionsByPath(p.sec, p.cell.ppi, this.#path(p))); } catch { return null; }
  }
  /** 같은 표의 다른 칸(번호) 첫 자리 */
  cellStart(p, cellIndex) {
    const path = p.cell.path.map((s) => ({ ...s }));
    path[path.length - 1].cellIndex = cellIndex;
    path[path.length - 1].cellParaIndex = 0;
    return { sec: p.sec, para: 0, off: 0, cell: { ppi: p.cell.ppi, path } };
  }
  /** 행 넣기(below면 아래). 새 행 첫 칸 자리를 돌려준다 */
  insertRow(p, below = true) {
    const info = this.cellInfo(p);
    if (!info) return null;
    this.doc.insertTableRowByPath(p.sec, p.cell.ppi, this.#path(p), info.row, below);
    return p;
  }
  /** 커서가 있는 행 지우기. 한 행뿐이면 false */
  deleteRow(p) {
    const info = this.cellInfo(p), dims = this.tableDims(p);
    if (!info || !dims || dims.rowCount <= 1) return false;
    this.doc.deleteTableRowByPath(p.sec, p.cell.ppi, this.#path(p), info.row);
    return true;
  }

  /** props.langs({ fontNames, ratios, … }: 일곱 칸, 그대로 둘 칸은 null)를 엔진 형식으로 푼다. base: 지금 글자 모양 */
  expandLangs({ langs, ...props }, base) {
    if (!langs) return props;
    for (const [key, list] of Object.entries(langs)) {
      if (key !== 'fontNames') { props[key] = list.map((v, i) => v ?? base[key]?.[i] ?? (key === 'ratios' || key === 'relativeSizes' ? 100 : 0)); continue; }
      for (const v of new Set(list)) if (v) this.#measureFont(v);
      props.fontIds = list.map((v, i) => this.doc.findOrCreateFontIdForLang(i, v ?? base.fontFamilies?.[i] ?? base.fontFamily));
      if (props.fontIds.some((id) => id < 0)) throw new Error('글꼴을 문서에 넣지 못했습니다');
      delete props.fontName;
    }
    return props;
  }
  /** 글자 서식(굵게·크기·글꼴·색 등). props는 엔진 형식 그대로 */
  applyChar(a, b, props) {
    if (props.langs) { // 언어마다 다른 값: 모양이 같은 구간마다 나머지 언어 값을 지키며 입힌다
      for (const [q, s, e] of this.#spans(a, b)) if (e > s) for (const [i, j] of this.sameRuns(at(q, q.para, s), at(q, q.para, e))) this.applyChar(at(q, q.para, i), at(q, q.para, j), this.expandLangs(props, this.charProps(at(q, q.para, i)) || {}));
      return;
    }
    const json = JSON.stringify(props);
    for (const [q, s, e] of this.#spans(a, b)) {
      if (e <= s) continue;
      if (q.box) { this.side.applyChar(q, s, e, json); continue; }
      const from = this.#textOff(at(q, q.para, s)), to = this.#textOff(at(q, q.para, e));
      if (to <= from) continue; // 개체만 고른 때
      if (q.cell) this.doc.applyCharFormatInCellByPath(q.sec, q.cell.ppi, this.#path(q), from, to, json);
      else this.doc.applyCharFormat(q.sec, q.para, from, to, json);
    }
  }

  /** 문단 서식(정렬·줄 간격·여백). a~b가 걸친 문단 모두 */
  applyPara(a, b, props) {
    // 기본 탭 간격은 문단이 아니라 구역의 값이다
    const { defaultTab, ...rest } = props;
    if (defaultTab) for (let s = a.sec; s <= b.sec; s++) this.doc.setSectionDef(s, JSON.stringify({ ...parse(this.doc.getSectionDef(s)), defaultTabSpacing: defaultTab }));
    if (!Object.keys(rest).length) return;
    const json = JSON.stringify(toEnginePara(rest));
    for (const [q] of this.#spans(a, b)) {
      if (q.box) this.side.applyPara(q, json);
      else if (q.cell) this.doc.applyParaFormatInCellByPath(q.sec, q.cell.ppi, this.#path(q), json);
      else this.doc.applyParaFormat(q.sec, q.para, json);
    }
  }

  /** 글자 모양을 통째로. shape: { id, props }. 같은 문서면 번호로 그대로 입히고, 번호가 바뀌었거나 다른 문서면 항목마다 입힌다 */
  applyCharShape(a, b, shape, same = true) {
    for (const [q, s, e] of this.#spans(a, b)) {
      if (e <= s) continue;
      const from = this.#textOff(at(q, q.para, s)), to = this.#textOff(at(q, q.para, e));
      let ok = to <= from;
      if (same && !ok && !q.box) try {
        if (q.cell) this.doc.setCharShapeIdInCellByPath(q.sec, q.cell.ppi, this.#path(q), from, to, shape.id);
        else this.doc.setCharShapeId(q.sec, q.para, from, to, shape.id);
        ok = sameProps(this.charProps(at(q, q.para, s)), shape.props);
      } catch { /* 되돌리기로 사라진 번호 */ }
      if (!ok) this.applyChar(at(q, q.para, s), at(q, q.para, e), shape.props);
    }
  }
  /** 문단 모양을 통째로. shape: { id, props } */
  applyParaShape(a, b, shape, same = true) {
    for (const [q] of this.#spans(a, b)) {
      let ok = false;
      if (same && !q.box) try {
        if (q.cell) this.doc.setCellParaShapeIdByPath(q.sec, q.cell.ppi, this.#path(q), shape.id);
        else this.doc.setParaShapeId(q.sec, q.para, shape.id);
        ok = sameProps(this.paraProps(q), shape.props);
      } catch { /* 되돌리기로 사라진 번호 */ }
      if (!ok) this.applyPara(q, q, same ? shape.props : { ...shape.props, headType: 'None', numberingId: 0 });
    }
  }
  /** 한 문단의 a~b에서 글자 모양이 같은 구간들 [[시작, 끝]] */
  sameRuns(a, b) {
    if (a.box) return this.#sideRuns(a, b);
    const from = this.#textOff(a), to = this.#textOff(b);
    if (to <= from) return [];
    const runs = parse(a.cell ? this.doc.getCharShapeRunsInCellByPath(a.sec, a.cell.ppi, this.#path(a), from, to) : this.doc.getCharShapeRuns(a.sec, a.para, from, to));
    return runs.map((r) => [this.#caretOff(a, r.startOffset), this.#caretOff(a, r.endOffset)]).filter(([s, e]) => e > s);
  }
  /** 머리말·각주 안: 글자마다 모양 번호를 물어 묶는다 */
  #sideRuns(a, b) {
    const out = [];
    for (let k = Math.max(a.off, this.side.min(a)), last = null; k < b.off; k++) { const id = this.side.charProps(at(a, a.para, k))?.charShapeId; if (out.length && id === last) out[out.length - 1][1] = k + 1; else out.push([k, k + 1]); last = id; }
    return out;
  }
  /** p 바로 뒤 글자의 모양(applyCharShape에 넘길 꼴) */
  charShape(p) { return { id: this.charProps(p)?.charShapeId, props: {} }; }
  /** 글자 모양이 다른 구간마다 자간·장평 같은 묶음 값을 d씩 바꾼다. 처음 구간의 바뀐 값을 돌려준다 */
  stepChar(a, b, key, d, lo, hi) {
    let first = null;
    const one = (n) => Math.max(lo, Math.min(hi, n + d)), move = (v) => (Array.isArray(v) ? v.map(one) : one(v));
    for (const [q, s, e] of this.#spans(a, b)) {
      if (e <= s) continue;
      if (q.box) {
        for (const [i, j] of this.#sideRuns(at(q, q.para, s), at(q, q.para, e))) { const v = move(this.side.charProps(at(q, q.para, i))[key]); first ??= [v].flat()[0]; this.side.applyChar(q, i, j, JSON.stringify({ [key]: v })); }
        continue;
      }
      const from = this.#textOff(at(q, q.para, s)), to = this.#textOff(at(q, q.para, e));
      if (to <= from) continue;
      const runs = parse(q.cell ? this.doc.getCharShapeRunsInCellByPath(q.sec, q.cell.ppi, this.#path(q), from, to) : this.doc.getCharShapeRuns(q.sec, q.para, from, to));
      for (const r of runs) {
        const now = parse(q.cell ? this.doc.getCellCharPropertiesAtByPath(q.sec, q.cell.ppi, this.#path(q), r.startOffset) : this.doc.getCharPropertiesAt(q.sec, q.para, r.startOffset))[key];
        const json = JSON.stringify({ [key]: move(now) });
        first ??= [move(now)].flat()[0];
        if (q.cell) this.doc.applyCharFormatInCellByPath(q.sec, q.cell.ppi, this.#path(q), r.startOffset, r.endOffset, json);
        else this.doc.applyCharFormat(q.sec, q.para, r.startOffset, r.endOffset, json);
      }
    }
    return first;
  }

  /** 고른 곳들에서 값이 서로 다른 항목 이름. kind: 'char' | 'para'. 아주 길면 앞쪽만 본다 */
  mixed(spans, kind) {
    const out = new Set(), seen = new Set();
    let first = null, left = 400;
    const look = (v) => { if (!v) return; if (!first) { first = v; return; } for (const k of Object.keys(first)) if (JSON.stringify(first[k]) !== JSON.stringify(v[k])) out.add(k); };
    for (const [a, b] of spans) for (const [q, s, e] of this.#spans(a, b)) {
      if (left <= 0) return out;
      if (kind === 'para') { left--; look(this.paraProps(q)); continue; }
      if (e <= s) continue;
      if (q.box) { for (const [i] of this.#sideRuns(at(q, q.para, s), at(q, q.para, e))) { left--; look(this.side.charProps(at(q, q.para, i))); } continue; }
      const from = this.#textOff(at(q, q.para, s)), to = this.#textOff(at(q, q.para, e));
      if (to <= from) continue;
      for (const r of parse(q.cell ? this.doc.getCharShapeRunsInCellByPath(q.sec, q.cell.ppi, this.#path(q), from, to) : this.doc.getCharShapeRuns(q.sec, q.para, from, to))) {
        const v = parse(q.cell ? this.doc.getCellCharPropertiesAtByPath(q.sec, q.cell.ppi, this.#path(q), r.startOffset) : this.doc.getCharPropertiesAt(q.sec, q.para, r.startOffset));
        left--;
        if (!seen.has(v.charShapeId)) { seen.add(v.charShapeId); look(v); }
      }
    }
    return out;
  }

  /** 스타일. 겹친 표 칸은 엔진이 받지 않아 false */
  applyStyle(a, b, styleId) {
    let done = false;
    if (a.box) return false;
    for (const [q] of this.#spans(a, b)) {
      if (!q.cell) { this.doc.applyStyle(q.sec, q.para, styleId); done = true; continue; }
      const f = this.#flat(q);
      if (f) { this.doc.applyCellStyle(q.sec, q.cell.ppi, f[0], f[1], f[2], styleId); done = true; }
    }
    return done;
  }

  /** 글꼴 이름 → 엔진 글꼴 번호(없으면 문서에 새로 등록) */
  fontId(name) { this.#measureFont(name); return this.doc.findOrCreateFontId(name); }
  /** 엔진은 글꼴을 주는 순간 배치하므로 폭을 모르는 글꼴은 먼저 재어 알려 준다 */
  #measureFont(name) { try { registerWidths(this.doc.constructor, [name]); } catch (e) { console.warn('글꼴 폭', name, e); } }

  pageBreak(p) {
    if (p.cell || p.box) return null; // 표 칸 안에서는 쪽을 나누지 않는다(한글과 같음)
    const r = parse(this.doc.insertPageBreak(p.sec, p.para, p.off));
    return at(p, r && r.paraIdx != null ? r.paraIdx : p.para + 1, r && r.charOffset != null ? r.charOffset : 0);
  }

  table(p, rows, cols) {
    if (p.cell) { // 표 안의 표(글자처럼 놓인다)
      const c = parse(this.doc.createTableInCellByPath(p.sec, p.cell.ppi, this.#path(p), p.off, JSON.stringify({ rowCount: rows, colCount: cols })));
      return c && c.ok !== false && c.cellPath ? { sec: p.sec, para: 0, off: 0, cell: { ppi: p.cell.ppi, path: c.cellPath } } : null;
    }
    const r = parse(this.doc.createTable(p.sec, p.para, p.off, rows, cols));
    if (!r || r.ok === false) return null;
    // 한글의 새 표와 같게: 쪽을 넘으면 나누고(칸 단위), 제목 줄은 되풀이. 엔진 기본값은 나누지 않아 긴 표가 쪽 밖으로 잘린다. '쪽 영역 안으로 제한'도 엔진은 켜졌다고만 알리고 문서에는 적지 않는다
    this.doc.setTableProperties(p.sec, r.paraIdx ?? p.para, r.controlIdx ?? 0, JSON.stringify({ pageBreak: 2, repeatHeader: true, restrictInPage: true }));
    // 새 표의 첫 칸으로
    return { sec: p.sec, para: 0, off: 0, cell: { ppi: r.paraIdx ?? p.para, path: [{ controlIndex: r.controlIdx ?? 0, cellIndex: 0, cellParaIndex: 0 }] } };
  }

  /** 그림 넣기(글자처럼). w·h는 HWPUNIT, nw·nh는 원본 픽셀. 그림 바로 뒤 자리를 돌려준다 */
  picture(p, bytes, w, h, nw, nh, ext) {
    if (p.cell) { // 엔진은 칸 안에 떠 있는 그림만 넣는다. 표가 든 문단 끝에 글자처럼 넣은 뒤 칸 안 글 사이로 옮긴다
      const host = at({ sec: p.sec, cell: null }, p.cell.ppi, 0), end = at(host, host.para, this.len(host));
      const put = this.picture(end, bytes, w, h, nw, nh, ext);
      if (!put) return null;
      const owner = (cellPath, paragraphIndex = host.para) => ({ kind: 'body', sectionIndex: p.sec, paragraphIndex, cellPath });
      const path = p.cell.path.map((s, i, all) => [s.controlIndex, s.cellIndex, i === all.length - 1 ? p.para : s.cellParaIndex]);
      this.doc.moveInlineControl(JSON.stringify({ owner: owner([]), controlIndex: this.lastPicture }), JSON.stringify({ owner: owner(path), charOffset: p.off }));
      return at(p, p.para, p.off + 1);
    }
    const r = parse(this.doc.insertPicture(p.sec, p.para, this.#textOff(p), '', bytes, w, h, nw, nh, ext, ''));
    if (!r || r.ok === false) return null;
    // 엔진은 종이 왼쪽 위에 떠 있는 그림으로 넣는다
    const para = r.paraIdx ?? p.para;
    this.lastPicture = r.controlIdx;
    this.doc.setPictureProperties(p.sec, para, r.controlIdx, JSON.stringify({ treatAsChar: true }));
    return at(p, para, r.logicalOffset ?? p.off + 1);
  }

  // ---------------- 클립보드(엔진 안 클립보드: 서식 그대로) ----------------
  copy(a, b) {
    if (cmp(a, b) > 0) [a, b] = [b, a];
    if (a.box) return this.#spans(a, b).map(([q, s, e]) => this.text(q, s, e - s)).join('\n');
    const r = parse(a.cell
      ? this.doc.copySelectionInCellByPathLogical(a.sec, a.cell.ppi, this.#path(a), a.para, a.off, b.para, b.off)
      : this.doc.copySelectionLogical(a.sec, a.para, a.off, b.para, b.off));
    return r && typeof r.text === 'string' ? r.text : '';
  }

  html(a, b) {
    if (a.box) return '';
    if (cmp(a, b) > 0) [a, b] = [b, a];
    try {
      if (!a.cell) return this.doc.exportSelectionHtml(a.sec, a.para, this.#textOff(a), b.para, this.#textOff(b));
      return this.doc.exportSelectionInCellHtmlByPath(a.sec, a.cell.ppi, this.#path(a), a.para, this.#textOff(a), b.para, this.#textOff(b));
    } catch { return ''; }
  }

  pasteInternal(p) {
    if (p.box) return null;
    const before = this.len(p);
    const r = parse(p.cell
      ? this.doc.pasteInternalInCellByPathLogical(p.sec, p.cell.ppi, this.#path(p), p.off)
      : this.doc.pasteInternalLogical(p.sec, p.para, p.off));
    if (!r || r.ok === false) return null;
    const para = r.cellParaIndex ?? r.paraIdx ?? p.para;
    // 한 문단 안에 붙었으면 늘어난 만큼 뒤(엔진은 그림을 세지 않은 자리를 준다)
    return at(p, para, para === p.para ? p.off + this.len(p) - before : r.charOffset ?? p.off);
  }

  pasteHtml(p, html) {
    if (p.box) return null;
    const r = parse(p.cell
      ? this.doc.pasteHtmlInCellByPathLogical(p.sec, p.cell.ppi, this.#path(p), p.off, html)
      : this.doc.pasteHtml(p.sec, p.para, p.off, html));
    if (!r || r.ok === false) return null;
    return at(p, r.cellParaIndex ?? r.paraIdx ?? p.para, r.charOffset ?? p.off);
  }

  // ---------------- 되돌리기(엔진 스냅숏) ----------------
  snapshot() { return this.doc.saveSnapshot(); }
  restore(id) { return parse(this.doc.restoreSnapshot(id)); }
  discard(id) { try { this.doc.discardSnapshot(id); } catch { /* 이미 없음 */ } }
}

/** 글자 서식 두 벌을 합친다(뒤가 이긴다). 언어별 값은 칸마다 합친다 */
export function mergeChar(a, b) {
  const out = { ...a, ...b }, langs = { ...(a?.langs || {}) };
  if (b.fontName) delete langs.fontNames;
  for (const k of Object.keys(b)) if (k in langs) delete langs[k];
  for (const [k, list] of Object.entries(b.langs || {})) langs[k] = list.map((v, i) => v ?? langs[k]?.[i] ?? (k === 'fontNames' ? a?.fontName : a?.[k]?.[i]) ?? null);
  if (Object.keys(langs).length) out.langs = langs; else delete out.langs;
  return out;
}

/** 지금 글자 모양에 아직 입히지 않은 서식을 얹어 본다(도구 줄·창에 보일 값) */
export function overlayChar(base, more) {
  if (!more) return base;
  const { langs, fontName, ...rest } = more, out = { ...base, ...rest };
  if (fontName) { out.fontFamily = fontName; out.fontFamilies = Array(7).fill(fontName); }
  for (const [k, list] of Object.entries(langs || {})) { const key = k === 'fontNames' ? 'fontFamilies' : k; out[key] = list.map((v, i) => v ?? base[key]?.[i]); }
  if (langs?.fontNames) out.fontFamily = out.fontFamilies[0];
  return out;
}

/** 되돌리기·다시 실행. 명령 하나마다 고치기 전 스냅숏을 둔다. */
const sameProps = (now, want) => !!now && Object.keys(want).every((k) => k === 'fontName' || JSON.stringify(now[k]) === JSON.stringify(want[k]));

export class History {
  constructor(ops, { limit = 40 } = {}) {
    this.ops = ops;
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }

  /** 고치기 직전에 부른다. group이 같고 이어진 입력이면(글자 치기) 한 덩어리로 묶는다. */
  /** 고친 뒤 커서만 옮겼을 때(표를 다시 고르는 등) 다음 고치기도 한 묶음이 되게 한다 */
  keep(caret) { const e = this.undoStack[this.undoStack.length - 1]; if (e) e.caretAfter = caret; }
  begin(caret, group = null) {
    const top = this.undoStack[this.undoStack.length - 1];
    const now = Date.now();
    if (group && top && top.group === group && now - top.at < 1500 && samePos(top.caretAfter, caret)) {
      top.at = now;
      return top;
    }
    for (const e of this.redoStack) this.ops.discard(e.snap);
    this.redoStack = [];
    const entry = { snap: this.ops.snapshot(), caret, caretAfter: null, group, at: now };
    this.undoStack.push(entry);
    while (this.undoStack.length > this.limit) this.ops.discard(this.undoStack.shift().snap);
    return entry;
  }

  /** 고친 뒤 커서 자리를 적는다(이어 치기 묶음 판단용) */
  end(entry, caretAfter) { if (entry) entry.caretAfter = caretAfter; }

  /** 마지막 덩어리를 끊는다(커서를 옮겼을 때 등) */
  seal() { const top = this.undoStack[this.undoStack.length - 1]; if (top) top.group = null; }

  /** 엔진을 되살린 뒤 없어진 되돌리기 자리를 뺀다 */
  prune(has) { for (const k of ['undoStack', 'redoStack']) this[k] = this[k].filter((e) => has(e.snap)); }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  undo(currentCaret) {
    const e = this.undoStack.pop();
    if (!e) return null;
    const now = this.ops.snapshot();
    this.ops.restore(e.snap);
    this.ops.discard(e.snap);
    this.redoStack.push({ snap: now, caret: currentCaret, caretAfter: null, group: null, at: 0 });
    return e.caret;
  }

  redo(currentCaret) {
    const e = this.redoStack.pop();
    if (!e) return null;
    const now = this.ops.snapshot();
    this.ops.restore(e.snap);
    this.ops.discard(e.snap);
    this.undoStack.push({ snap: now, caret: currentCaret, caretAfter: null, group: null, at: 0 });
    return e.caret;
  }

  clear() {
    for (const e of [...this.undoStack, ...this.redoStack]) this.ops.discard(e.snap);
    this.undoStack = []; this.redoStack = [];
  }
}
