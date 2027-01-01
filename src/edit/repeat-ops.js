// 되풀이하는 일(문서 끼워 넣기·상용구·메일 머지·라벨)의 엔진 쪽 층. 화면(DOM)을 모른다.
import { DocOps, at } from './doc-ops.js';
import { TableOps } from './table-ops.js';
import { place, addBookmark, bookmarks } from './insert-ops.js';
import { setPage } from './page-ops.js';
import { walk, replaceHits } from './find-ops.js';

const HU_PER_MM = 7200 / 25.4;
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const KEEP = { keepCharShape: true, keepParaShape: true };
const target = (p, more) => JSON.stringify({ target: place(p), offset: p.off, ...more });
/** 엔진이 준 자리 → 커서 */
function after(p, r) {
  if (r.section != null) return { sec: r.section, para: r.paraIdx, off: r.charOffset ?? 0, cell: null };
  return at(p, r.cellParaIdx ?? r.paraIdx ?? p.para, r.charOffset ?? p.off);
}

// ---------------- 문서 끼워 넣기 ----------------
/**
 * source(엔진 문서)를 p에 넣는다. how: { keepCharShape, keepParaShape, copyStyles, keepPageShape }, mark: 책갈피 이름(없으면 안 단다)
 * 넣은 글 바로 뒤 자리를 돌려준다
 */
export function insertDocument(ops, p, source, how = KEEP, mark = '') {
  const r = parse(ops.doc.insertDocument(source, target(p, how)));
  ops.layoutChanged();
  let end = after(p, r);
  if (mark) {
    const start = r.firstSection != null ? { sec: r.firstSection, para: 0, off: 0, cell: null } : p;
    const used = new Set(bookmarks(ops).map((b) => b.name));
    let name = mark;
    for (let n = 2; used.has(name); n++) name = `${mark} (${n})`;
    addBookmark(ops, start, name);
  }
  return end;
}

// ---------------- 상용구 ----------------
/** 엔진 클립보드에 담긴 것을 작은 문서로 만든다(HWPX 바이트). blank: 빈 문서 바이트 */
export function clipToBytes(HwpDocument, ops, blank, done = (d) => d.exportHwpx()) {
  const d = new HwpDocument(blank);
  try {
    d.insertClipboardOf(ops.doc, target({ sec: 0, para: 0, off: 0, cell: null }, KEEP));
    return done(d);
  } finally { d.free(); }
}
/** 준말 찾기: 커서 앞에 적힌 글과 맞는 준말. list: [{ key, … }] 긴 준말이 먼저, 같으면 앞의 것 → { entry, start } */
export function findAbbr(list, text, off) {
  const head = text.slice(0, off);
  let best = null;
  for (const entry of list) if (entry.key && head.endsWith(entry.key) && (!best || entry.key.length > best.entry.key.length)) {
    const start = off - entry.key.length, before = head[start - 1];
    // 영문·숫자 준말은 낱말 가운데에서 바꾸지 않는다('ab'가 'grab' 뒤에서 풀리지 않게)
    if (/^[A-Za-z0-9]/.test(entry.key) && before && /[A-Za-z0-9]/.test(before)) continue;
    best = { entry, start };
  }
  return best;
}

// ---------------- 메일 머지 ----------------
const MARK = /\{\{\s*([^{}\n]+?)\s*\}\}/gu;
export const markText = (name) => `{{${name}}}`;
const marksOf = (ops) => {
  const out = [];
  for (const { p } of walk(ops)) for (const m of ops.text(p).matchAll(MARK)) out.push({ p: at(p, p.para, m.index), len: m[0].length, name: m[1] });
  return out;
};
const fieldsOf = (ops) => { try { return (parse(ops.doc.getFieldList()) || []).filter((f) => f.fieldType === 'clickhere' && f.name); } catch { return []; } };
/** 문서에 단 표시의 이름들(누름틀 이름 포함) 문서 차례 */
export const mergeNames = (ops) => [...new Set([...marksOf(ops).map((m) => m.name), ...fieldsOf(ops).map((f) => f.name)])];

/** 표시를 값으로 바꾼다. value(이름) → 글 또는 null(그대로 둠). hits를 주면 그것만 */
function fill(ops, value, hits = marksOf(ops)) {
  for (const h of [...hits].reverse()) { const v = value(h.name); if (v != null) replaceHits(ops, [h], v); }
}
function fillFields(ops, value) {
  for (const f of fieldsOf(ops)) { const v = value(f.name); if (v != null) ops.doc.setFieldValue(f.fieldId, v); }
}
/** 표시가 든 라벨 표: 표시가 모두 한 표의 한 칸에 있고 크기가 같은 칸이 더 있으면 { p, cells: [칸 번호], from } */
export function labelSheet(ops) {
  const hits = marksOf(ops);
  if (!hits.length || fieldsOf(ops).length || !hits.every((h) => h.p.cell?.path.length === 1)) return null;
  const { ppi, path } = hits[0].p.cell, [s] = path;
  if (!hits.every((h) => h.p.sec === hits[0].p.sec && h.p.cell.ppi === ppi && h.p.cell.path[0].controlIndex === s.controlIndex && h.p.cell.path[0].cellIndex === s.cellIndex)) return null;
  const t = new TableOps(ops), all = t.cells(hits[0].p), me = all.find((c) => c.cellIdx === s.cellIndex);
  const size = (c) => { const x = t.props(hits[0].p, c.cellIdx); return [x.width, x.height]; };
  const [w, h] = size(me), near = (c) => { const [a, b] = size(c); return Math.abs(a - w) < 60 && Math.abs(b - h) < 60; };
  // 나머지 칸이 비어 있어야 라벨이다(글이 든 표를 덮어쓰지 않는다)
  const cells = all.filter((c) => c.cellIdx >= me.cellIdx && near(c)).filter((c) => c === me || !t.text(hits[0].p, c.cellIdx).trim());
  return cells.length > 1 ? { p: hits[0].p, cells: cells.map((c) => c.cellIdx) } : null;
}

/**
 * 메일 머지. bytes: 서식 문서, records: [{ 이름: 글 }], label: 라벨 용지로 채운다, goOn: 쪽 번호를 잇는다
 * onStep(한 것, 모두)이 false를 주면 그만두고 null. 결과 문서(엔진)를 돌려준다. 다 쓰면 free
 */
export async function mergeDocuments(HwpDocument, bytes, records, { label = false, goOn = false, onStep = null } = {}) {
  const value = (r) => (name) => (Object.hasOwn(r, name) ? r[name] : null);
  const jobs = [];
  let sheet = null, base = bytes;
  if (label) {
    // 첫 이름표의 글을 나머지 이름표에 서식째 옮겨 둔 서식을 먼저 만든다
    const d = new HwpDocument(bytes);
    try {
      const ops = new DocOps(d);
      sheet = labelSheet(ops);
      if (!sheet) throw new Error('라벨 표를 찾지 못했습니다.');
      const t = new TableOps(ops), [a, b] = t.content(sheet.p, sheet.cells[0]);
      ops.copy(a, b);
      d.beginBatch();
      try { for (const c of sheet.cells.slice(1)) ops.pasteInternal(ops.cellStart(sheet.p, c)); } finally { d.endBatch(); }
      base = d.exportHwpx();
    } finally { d.free(); }
    for (let i = 0; i < records.length; i += sheet.cells.length) jobs.push(records.slice(i, i + sheet.cells.length));
  } else for (const r of records) jobs.push([r]);

  // 하나씩 이어 붙이면 붙일 때마다 앞의 쪽을 모두 다시 나눈다. 크기가 같은 것끼리 둘씩 합쳐 간다
  const piles = [];
  const append = (a, b) => {
    const sec = a.getSectionCount() - 1, para = a.getParagraphCount(sec) - 1, end = { sec, para, off: 0, cell: null };
    end.off = new DocOps(a).len(end);
    try { a.insertDocument(b, target(end, { ...KEEP, keepPageShape: true })); } finally { b.free(); }
  };
  const join = () => { const b = piles.pop(), a = piles[piles.length - 1]; append(a.d, b.d); a.n += b.n; };
  try {
    for (let i = 0; i < jobs.length; i++) {
      const d = new HwpDocument(base);
      let keep = false;
      try {
        const ops = new DocOps(d);
        d.beginBatch();
        try {
          if (sheet) {
            const by = new Map(sheet.cells.map((c, k) => [c, jobs[i][k]])), left = sheet.cells.slice(jobs[i].length);
            if (left.length) { const t = new TableOps(ops); t.clear(sheet.p, { cells: t.cells(sheet.p).filter((c) => left.includes(c.cellIdx)) }); }
            for (const h of marksOf(ops).reverse()) { const r = by.get(h.p.cell?.path[0].cellIndex); if (r) fill(ops, value(r), [h]); }
          } else { fill(ops, value(jobs[i][0])); fillFields(ops, value(jobs[i][0])); }
        } finally { d.endBatch(); }
        if (!goOn) { const s = parse(d.getSectionDef(0)); if (!s.pageNum) d.setSectionDef(0, JSON.stringify({ ...s, pageNum: 1 })); }
        piles.push({ d, n: 1 }); keep = true;
      } finally { if (!keep) d.free(); }
      while (piles.length > 1 && piles.at(-1).n === piles.at(-2).n) join();
      if (onStep && (await onStep(i + 1, jobs.length)) === false) { for (const x of piles) x.d.free(); return null; }
    }
    while (piles.length > 1) join();
    return piles[0]?.d ?? null;
  } catch (e) { for (const x of piles) x.d.free(); throw e; }
}

// ---------------- 라벨 ----------------
const A4 = [210, 297];
const sheet = (name, w, h, cols, rows, gapX = 0) => ({ name: `${name} ${cols * rows}칸 (${w}×${h}mm)`, w, h, cols, rows, gapX, gapY: 0, left: (A4[0] - cols * w - (cols - 1) * gapX) / 2, top: (A4[1] - rows * h) / 2 });
/** A4 라벨 용지. 크기는 mm */
export const LABELS = [
  sheet('주소', 99.1, 33.9, 2, 8, 2.5), sheet('주소', 99.1, 38.1, 2, 7, 2.5), sheet('주소', 63.5, 33.9, 3, 8, 2.5), sheet('주소', 63.5, 38.1, 3, 7, 2.5), sheet('주소', 63.5, 46.6, 3, 6, 2.5),
  sheet('물류', 99.1, 57, 2, 5, 2.5), sheet('물류', 99.1, 67.7, 2, 4, 2.5), sheet('물류', 99.1, 139, 2, 2, 2.5),
  sheet('분류', 38.1, 21.2, 5, 13, 2.5), sheet('명함', 90, 50, 2, 5), sheet('이름표', 95, 65, 2, 4),
];
export const labelFits = (l) => l.left >= 0 && l.top >= 0 && l.w >= 5 && l.h >= 5 && l.left + l.cols * l.w + (l.cols - 1) * l.gapX <= A4[0] + 0.5 && l.top + l.rows * l.h + (l.rows - 1) * l.gapY <= A4[1] + 0.5;
/** 빈 문서를 라벨 용지로 만든다. 첫 이름표 자리를 돌려준다. line: 이름표 선을 그린다 */
export function makeLabels(ops, l, line = false, pages = 1) {
  const hu = (mm) => Math.round(mm * HU_PER_MM), m = hu(5);
  setPage(ops, 0, { width: hu(A4[0]), height: hu(A4[1]), landscape: false, marginLeft: m, marginRight: m, marginTop: m, marginBottom: m, marginHeader: 0, marginFooter: 0, marginGutter: 0 }, true);
  const gx = l.gapX > 0 && l.cols > 1, gy = l.gapY > 0 && l.rows > 1, cols = gx ? l.cols * 2 - 1 : l.cols, rows = gy ? l.rows * 2 - 1 : l.rows;
  /** 한 쪽 */
  const page = (from) => {
    const p = ops.table(from, rows, cols);
    ops.layoutChanged();
    const t = new TableOps(ops), all = t.cells(p), gap = (c) => (gx && c.col % 2 === 1) || (gy && c.row % 2 === 1);
    // 종이에 자리를 못 박는다. 글을 밀지 않고, 쪽을 넘어도 나누지 않는다
    t.setTableProps(p, { treatAsChar: false, textWrap: 'InFrontOfText', horzRelTo: 'Paper', horzAlign: 'Left', horzOffset: hu(l.left), vertRelTo: 'Paper', vertAlign: 'Top', vertOffset: hu(l.top), restrictInPage: false, pageBreak: 0, repeatHeader: false, outerLeft: 0, outerRight: 0, outerTop: 0, outerBottom: 0 });
    const pad = (x, y) => ({ paddingLeft: hu(x), paddingRight: hu(x), paddingTop: hu(y), paddingBottom: hu(y) });
    t.setProps(p, { cells: all.filter(gap) }, { ...pad(0, 0), applyInnerMargin: true });
    t.setProps(p, { cells: all.filter((c) => !gap(c)) }, { ...pad(3, 1), applyInnerMargin: true, verticalAlign: 1 });
    ops.doc.resizeTableCellsByPath(p.sec, p.cell.ppi, JSON.stringify(p.cell.path), JSON.stringify(all.map((c) => {
      const now = t.props(p, c.cellIdx);
      return { cellIdx: c.cellIdx, widthDelta: hu(gx && c.col % 2 ? l.gapX : l.w) - now.width, heightDelta: hu(gy && c.row % 2 ? l.gapY : l.h) - now.height };
    })));
    for (const c of [...all.filter(gap), ...all.filter((x) => !gap(x))]) { // 맞닿은 선은 나중에 그은 것이 남으므로 이름표를 뒤에
      const v = line && !gap(c) ? { type: 1, width: 0, color: '#999999' } : { type: 0, width: 0, color: '#000000' };
      t.setProps(p, { cells: [c] }, { borderLeft: v, borderRight: v, borderTop: v, borderBottom: v });
    }
    ops.layoutChanged();
    return ops.cellStart(p, 0);
  };
  const first = page({ sec: 0, para: 0, off: 0, cell: null });
  for (let n = 1; n < pages; n++) page(ops.pageBreak({ sec: 0, para: ops.doc.getParagraphCount(0) - 1, off: 0, cell: null }));
  return first;
}
