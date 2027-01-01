// 긴 문서를 다루는 일(차례·상호 참조·바탕쪽·각주/미주 모양·개요 번호·줄 번호·구역 합치기)의 엔진 쪽 층. 화면(DOM)을 모른다.
import { at, cmp } from './doc-ops.js';
import { place, fromPlace, bookmarks } from './insert-ops.js';
import { numberingKind, createNumbering } from './format-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const clean = (s) => String(s || '').replace(/[\uFFFC\u0000-\u001F]/g, ' ').replace(/ {2,}/g, ' ').trim();
const sections = (ops, sec, all) => (all ? Array.from({ length: ops.doc.getSectionCount() }, (_, i) => i) : [sec]);

// ---------------- 상호 참조 ----------------
/** 참조할 수 있는 것. num은 저장 형식의 번호, 내용 0 쪽 번호, 1 번호(이름), 2 글, 3 위/아래 */
export const REF_KINDS = [
  { key: 'table', num: 0, name: '표', contents: [[1, '표 번호'], [2, '표 캡션 내용'], [0, '표가 있는 쪽 번호'], [3, '위/아래']] },
  { key: 'picture', num: 1, name: '그림', contents: [[1, '그림 번호'], [2, '그림 캡션 내용'], [0, '그림이 있는 쪽 번호'], [3, '위/아래']] },
  { key: 'equation', num: 2, name: '수식', contents: [[1, '수식 번호'], [2, '수식 캡션 내용'], [0, '수식이 있는 쪽 번호'], [3, '위/아래']] },
  { key: 'footnote', num: 3, name: '각주', contents: [[1, '각주 번호'], [0, '각주가 있는 쪽 번호'], [2, '위/아래']] },
  { key: 'endnote', num: 4, name: '미주', contents: [[1, '미주 번호'], [0, '미주가 있는 쪽 번호'], [2, '위/아래']] },
  { key: 'outline', num: 5, name: '개요', contents: [[1, '개요 번호'], [2, '개요 내용'], [0, '개요가 있는 쪽 번호'], [3, '위/아래']] },
  { key: 'bookmark', num: 6, name: '책갈피', contents: [[1, '책갈피 이름'], [0, '책갈피가 있는 쪽 번호'], [3, '위/아래']] },
];
const kindOf = (num) => REF_KINDS.find((k) => k.num === num);
const isNoteKind = (key) => key === 'footnote' || key === 'endnote';

/** 이 문서에서 참조할 수 있는 것들 [{ kind, id, pos, control, number, text, level }] 문서 차례 */
export function targets(ops) {
  const outline = new Map((parse(ops.doc.getOutlineNavigation()).outline || []).map((o) => [`${o.section}/${o.paragraph}`, o]));
  const list = parse(ops.doc.getReferenceTargets()).filter((t) => t.kind !== 'shape').map((t) => {
    const o = t.kind === 'outline' ? outline.get(`${t.section}/${t.para}`) : null;
    return { kind: t.kind, id: t.id, place: { section: t.section, para: t.para, cellPath: t.cellPath }, control: t.control, number: o ? o.number : t.number, text: clean(isNoteKind(t.kind) ? String(t.text).replace(/^\s*\S+\s/, '') : t.text), level: o?.level ?? 0 };
  }).filter((t) => t.kind !== 'outline' || t.text);
  for (const b of bookmarks(ops)) if (b.pos) list.push({ kind: 'bookmark', id: b.name, place: place(b.pos), off: b.pos.off, control: null, number: b.name, text: '', level: 0 });
  return list;
}
/** 대상이 있는 자리. 개체면 개체 앞 */
function posOf(ops, t) {
  const p = fromPlace(t.place, t.off || 0);
  if (t.control == null || p.cell) return p;
  try { return { ...p, off: Math.max(0, ops.objectOffset(p.sec, p.para, t.control)) }; } catch { return p; }
}
/** 그 자리가 있는 쪽에 적힌 번호 */
export function pageNumberAt(ops, p, cache = new Map()) {
  let page = null;
  try { page = ops.rect(p)?.pageIndex; } catch { /* 아래로 */ }
  if (page == null) page = parse(ops.doc.getPageOfPosition(p.sec, p.cell ? p.cell.ppi : p.para)).page ?? 0;
  if (!cache.has(page)) cache.set(page, parse(ops.doc.getPageInfo(page)).pageNumber ?? page + 1);
  return cache.get(page);
}
const body = (p) => ({ sec: p.sec, para: p.cell ? p.cell.ppi : p.para, off: p.cell ? 0 : p.off });
const before = (a, b) => { const x = body(a), y = body(b); return x.sec !== y.sec ? x.sec < y.sec : cmp({ ...x, cell: null }, { ...y, cell: null }) < 0; };
/** 이 참조가 보여 줄 글. from: 참조가 놓인 자리 */
export function refText(ops, t, content, from, cache) {
  const upDown = isNoteKind(t.kind) ? 2 : 3;
  if (content === upDown) return before(posOf(ops, t), from) ? '위' : '아래';
  if (content === 0) return String(pageNumberAt(ops, posOf(ops, t), cache));
  if (content === 1) return t.number == null ? '?' : String(t.number);
  return t.text || '?';
}
/** 커서 자리에 상호 참조를 넣는다. 뒤 자리 */
export function addReference(ops, p, t, content, link = true) {
  const id = t.kind === 'bookmark' ? t.id : `#${ops.doc.ensureReferenceId(JSON.stringify({ target: t.place, ...(t.control == null ? {} : { control: t.control }) }))}`;
  const text = refText(ops, t, content, p), end = ops.insert(p, text);
  wrap(ops, p, end, `?${id};${REF_KINDS.find((k) => k.key === t.kind).num};${content};${link ? 1 : 0};0;`);
  return end;
}
const wrap = (ops, a, b, command) => ops.doc.insertCrossReferenceEx(JSON.stringify({ target: place(a), start: ops.plain(a), end: ops.plain(b), command }));

/** 저장된 명령 → { id, kind, content, link } */
export function readCommand(command) {
  const m = /^\?(#?)(.*);(\d);(\d);(\d);(\d);?$/.exec(command || '');
  return m && kindOf(Number(m[3])) ? { id: m[1] ? Number(m[2]) : m[2], kind: kindOf(Number(m[3])).key, content: Number(m[4]), link: m[5] === '1' } : null;
}
export const references = (ops) => parse(ops.doc.getFieldList()).filter((f) => f.fieldType === 'crossref').map((f) => ({ field: f, ref: readCommand(f.command) })).filter((x) => x.ref);
const find = (list, ref) => list.find((t) => t.kind === ref.kind && t.id === ref.id);
/** 모든 상호 참조의 글을 지금 문서에 맞춘다 → { changed, lost } */
export function refreshReferences(ops) {
  const list = targets(ops), cache = new Map(); let changed = 0, lost = 0;
  const all = references(ops), values = all.map(({ field, ref }) => {
    const t = find(list, ref), loc = field.location;
    return t ? refText(ops, t, ref.content, { sec: loc.sectionIndex, para: loc.paraIndex, off: ops.logical({ sec: loc.sectionIndex, para: loc.paraIndex, off: 0, cell: null }, field.startCharIdx || 0), cell: null }, cache) : null;
  });
  all.forEach(({ field }, i) => {
    if (values[i] == null) { lost++; return; }
    if (values[i] !== field.value) { ops.doc.setFieldValue(field.fieldId, values[i]); changed++; }
  });
  return { changed, lost };
}
/** 커서가 든 상호 참조가 가리키는 자리 | null */
export function referenceAt(ops, p) {
  if (!p || p.box || p.cell) return null;
  const off = ops.plain(p), f = references(ops).find(({ field: x }) => x.location.sectionIndex === p.sec && x.location.paraIndex === p.para && !x.location.nestedPath?.length && ((off >= x.startCharIdx && off <= x.endCharIdx) || tocParas(ops).has(`${p.sec}/${p.para}`))); // 차례 줄은 어디를 눌러도 그 제목으로
  if (!f) return null;
  const t = find(targets(ops), f.ref);
  return { ...f, pos: t ? posOf(ops, t) : null };
}

// ---------------- 차례 ----------------
/** 문단에 단 제목 차례 표시 → Map('구역/문단' → 1 넣기, 2 빼기) */
export const titleMarks = (ops) => new Map(parse(ops.doc.getTitleMarks()).map((m) => [`${m.sec}/${m.para}`, m.kind]));
/** a~b 문단에 표시를 단다. kind 0 지우기, 1 차례에 넣기, 2 차례에서 빼기 */
export function setTitleMarks(ops, a, b, kind) { for (let k = a.para; k <= b.para; k++) if (!kind || clean(ops.text(at(a, k, 0)))) ops.doc.setTitleMark(a.sec, k, kind); ops.layoutChanged(); }
/** 차례가 지금 문서와 맞는가 → { pages: 쪽이 달라진 줄, heads: 차례에 없는 새 제목 } | null(차례가 없거나 맞음) */
export function staleToc(ops) {
  const own = tocParas(ops);
  if (!own.size) return null;
  const list = targets(ops), cache = new Map(), listed = new Set(), had = new Set();
  let pages = 0, level = 0;
  for (const { field, ref } of references(ops)) {
    if (ref.content !== 0 || !own.has(`${field.location.sectionIndex}/${field.location.paraIndex}`)) continue;
    const t = find(list, ref); had.add(ref.kind);
    if (!t) { pages++; continue; }
    listed.add(`${t.place.section}/${t.place.para}`); if (t.kind === 'outline') level = Math.max(level, t.level);
    if (String(pageNumberAt(ops, posOf(ops, t), cache)) !== field.value) pages++;
  }
  const out = titleMarks(ops);
  const heads = had.has('outline') ? list.filter((t) => t.kind === 'outline' && t.level <= level && !t.place.cellPath.length && !listed.has(`${t.place.section}/${t.place.para}`) && !own.has(`${t.place.section}/${t.place.para}`) && out.get(`${t.place.section}/${t.place.para}`) !== 2).length : 0;
  return pages || heads ? { pages, heads } : null;
}

/** 차례에 넣을 것. marked: 표시한 문단도, levels: 개요 몇 수준까지(0이면 안 넣음), styles: 이 스타일의 문단도 */
export function tocEntries(ops, { levels = 3, styles = [], marked = true, tables = false, pictures = false, equations = false }) {
  const marks = titleMarks(ops), out0 = (t) => !t.place.cellPath.length && marks.get(`${t.place.section}/${t.place.para}`) === 2;
  const list = targets(ops), own = tocParas(ops), mine = (t) => !t.place.cellPath.length && own.has(`${t.place.section}/${t.place.para}`), out = { heads: [], tables: [], pictures: [], equations: [] };
  for (const t of list) {
    if (mine(t)) continue;
    if (t.kind === 'outline' && t.level <= levels && !out0(t)) out.heads.push({ t, level: t.level, text: clean(`${t.number || ''} ${t.text}`) });
    if (t.kind === 'table' && tables && t.text) out.tables.push({ t, level: 1, text: t.text });
    if (t.kind === 'picture' && pictures && t.text) out.pictures.push({ t, level: 1, text: t.text });
    if (t.kind === 'equation' && equations && t.number != null) out.equations.push({ t, level: 1, text: t.text });
  }
  if (styles.length) {
    const had = new Set(out.heads.map((h) => `${h.t.place.section}/${h.t.place.para}`));
    for (let sec = 0; sec < ops.doc.getSectionCount(); sec++) {
      for (let para = 0, n = ops.doc.getParagraphCount(sec); para < n; para++) {
        const p = { sec, para, off: 0, cell: null }, i = styles.indexOf(ops.styleAt(p)?.id), key = `${sec}/${para}`;
        if (i < 0 || had.has(key) || own.has(key) || marks.get(key) === 2) continue;
        const text = clean(ops.text(p));
        if (text) out.heads.push({ t: { kind: 'para', place: place(p), control: null }, level: i + 1, text });
      }
    }
  }
  if (marked) {
    const had = new Set(out.heads.map((h) => `${h.t.place.section}/${h.t.place.para}`));
    for (const [key, kind] of marks) {
      if (kind !== 1 || had.has(key) || own.has(key)) continue;
      const [sec, para] = key.split('/').map(Number), p = { sec, para, off: 0, cell: null }, text = clean(ops.text(p));
      if (text) out.heads.push({ t: { kind: 'para', place: place(p), control: null }, level: 1, text });
    }
  }
  if (styles.length || marked) {
    out.heads.sort((a, b) => a.t.place.section - b.t.place.section || a.t.place.para - b.t.place.para);
  }
  return out;
}
/** 차례 줄은 '글 ⇥ 쪽 번호(개요·표·그림의 쪽을 가리키는 상호 참조)'로 끝난다 → '구역/문단' 모음 */
function tocParas(ops) {
  const out = new Set();
  for (const { field, ref } of references(ops)) {
    const l = field.location, p = { sec: l.sectionIndex, para: l.paraIndex, off: 0, cell: null };
    if (ref.content !== 0 || l.nestedPath?.length) continue;
    const s = ops.doc.getTextRange(p.sec, p.para, 0, ops.doc.getParagraphLength(p.sec, p.para));
    if (s[field.startCharIdx - 1] === '\t' && field.endCharIdx === s.length) out.add(`${p.sec}/${p.para}`);
  }
  return out;
}
/** 이어진 차례 줄 묶음의 처음과 끝 { sec, from, to } | null. 커서가 든 묶음, 없으면 첫 묶음 */
export function tocAt(ops, p = null) {
  const own = tocParas(ops), groups = [];
  for (const key of [...own].map((k) => k.split('/').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const g = groups[groups.length - 1];
    if (g && g.sec === key[0] && g.to === key[1] - 1) g.to++; else groups.push({ sec: key[0], from: key[1], to: key[1] });
  }
  return (p && groups.find((g) => g.sec === p.sec && p.para >= g.from && p.para <= g.to)) || (p ? null : groups[0]) || null;
}
/** 커서 자리에 차례를 넣는다. o: tocEntries의 것 + { title, leader(탭 채움), link }. 끝 자리, 넣을 것이 없으면 null */
export function makeToc(ops, p, o) {
  const got = tocEntries(ops, o), groups = [[o.title ? '<제목 차례>' : '', got.heads], [o.title ? '<표 차례>' : '', got.tables], [o.title ? '<그림 차례>' : '', got.pictures], [o.title ? '<수식 차례>' : '', got.equations]].filter(([, l]) => l.length);
  if (!groups.length) return null;
  const rows = groups.flatMap(([title, l], i) => [...(title ? [{ title, gap: i > 0 }] : []), ...l]);
  // 번호를 먼저 붙인다. 줄을 넣으면 문단 자리가 밀리지만 번호는 그대로다
  for (const r of rows) if (r.t && r.t.kind !== 'para') r.id = ops.doc.ensureReferenceId(JSON.stringify({ target: r.t.place, ...(r.t.control == null ? {} : { control: r.t.control }) }));
  let head = at(p, p.para, p.off);
  if (head.off > 0) head = ops.split(head);
  const start = head.para, tail = ops.len(head) > 0;
  const from = place(head), shift = (q) => (q.section === from.section && q.para >= start ? { ...q, para: q.para + rows.length - (tail ? 0 : 1) } : q);
  const lines = rows.map((r) => r.title || `${r.text}\t0`);
  ops.insert(head, lines.join('\n') + (tail ? '\n' : ''));
  const wide = textWidth(ops, p.sec);
  rows.forEach((r, i) => {
    const a = at(head, start + i, 0), b = at(head, start + i, ops.len(at(head, start + i, 0)));
    ops.applyStyle(a, a, 0);
    ops.applyPara(a, a, { headType: 'None', numberingId: 0, paraLevel: 0, alignment: r.title ? 'center' : 'left', indent: 0, marginRight: 0, marginLeft: r.title ? 0 : (r.level - 1) * 1000, spacingBefore: r.title && r.gap ? 1000 : 0, spacingAfter: r.title ? 500 : 0, pageBreakBefore: false, tabStops: r.title ? [] : [{ position: wide, type: 1, fill: o.leader ?? 3 }] });
    if (b.off) ops.applyChar(a, b, { bold: !!r.title });
    if (r.id) { const cut = b.off - 1; wrap(ops, at(a, a.para, cut), b, `?#${r.id};${REF_KINDS.find((k) => k.key === r.t.kind).num};0;${o.link === false ? 0 : 1};0;`); }
  });
  // 스타일로 모은 줄은 가리킬 번호가 없어 쪽 번호를 글로 적는다
  const cache = new Map();
  rows.forEach((r, i) => { if (r.t?.kind === 'para') { const a = at(head, start + i, 0), n = ops.len(a), q = shift(r.t.place); ops.replaceShort(at(a, a.para, n - 1), 1, String(pageNumberAt(ops, fromPlace(q), cache))); } });
  refreshReferences(ops);
  const last = at(head, start + rows.length - 1, 0);
  return at(last, last.para, ops.len(last));
}
/** 이미 넣은 차례를 지금 제목으로 다시 만든다. 지운 뒤 같은 자리에 넣는다 */
export const remakeToc = (ops, ...rest) => ops.raw(() => remake(ops, ...rest)); // 저절로 만드는 글이라 변경 기록에 남기지 않는다
function remake(ops, g, o) {
  let from = g.from;
  const first = { sec: g.sec, para: from - 1, off: 0, cell: null };
  if (o.title && from > 0 && /^<.+ 차례>$/.test(ops.text(first))) from--;
  const a = { sec: g.sec, para: from, off: 0, cell: null }, b = { ...a, para: g.to }, p = ops.deleteRange(a, { ...b, off: ops.len(b) });
  return makeToc(ops, p, o);
}
/** 이 구역 글 폭(HWPUNIT) */
export function textWidth(ops, sec) {
  const d = parse(ops.doc.getPageDef(sec)), w = d.landscape ? Math.max(d.width, d.height) : d.width;
  let one = null; try { const i = parse(ops.doc.getPageInfo(parse(ops.doc.getPageOfPosition(sec, 0)).page)); one = i.columns?.[0]?.width; } catch { /* 용지로 */ }
  return one ? Math.round(one * 75) : w - d.marginLeft - d.marginRight - (d.marginGutter || 0);
}

// ---------------- 바탕쪽 ----------------
export const MASTER = 16; // 엔진은 바탕쪽을 '머리말 종류 16+번호'로 다룬다
export const masterPages = (ops, sec) => parse(ops.doc.getMasterPages(sec)).masterPages || [];
/** kind: 0 양쪽, 1 짝수 쪽, 2 홀수 쪽, 'last' 구역의 마지막 쪽. 이미 있으면 그것. 고칠 자리 */
export function openMaster(ops, sec, kind, page) {
  const list = masterPages(ops, sec), had = list.find((m) => (kind === 'last' ? m.isExtension && m.pageNumber == null : !m.isExtension && m.applyTo === kind));
  const apply = had ? MASTER + had.index : parse(ops.doc.createMasterPage(sec, JSON.stringify(kind === 'last' ? { kind: 'last' } : { applyTo: kind }))).applyTo;
  return { sec, para: 0, off: 0, cell: null, box: { kind: 'header', apply, page, master: kind } };
}
/** 본문 개체를 바탕쪽으로 옮긴다. at0: { x, y } 종이 왼쪽 위에서 잰 자리(HWPUNIT). write(속성): 개체의 속성을 적는다 */
export function sendToMaster(ops, o, kind, page, at0, write) {
  const { box } = openMaster(ops, o.sec, kind, page);
  write({ treatAsChar: false, horzRelTo: 'Paper', vertRelTo: 'Paper', horzAlign: 'Left', vertAlign: 'Top', horzOffset: Math.max(0, Math.round(at0.x)), vertOffset: Math.max(0, Math.round(at0.y)) });
  if (parse(ops.doc.moveObjectToMaster(o.sec, o.para, o.ctrl, box.apply)).ok === false) throw new Error('바탕쪽으로 옮길 수 없는 개체입니다');
}
/** 바탕쪽에 마지막으로 놓인 개체를 본문 문단 para로 꺼낸다. 꺼낸 것이 없으면 false */
export function takeFromMaster(ops, sec, apply, para) { return parse(ops.doc.takeObjectFromMaster(sec, apply, para)).moved ? { sec, para, off: 0, cell: null } : false; }
export const deleteMaster = (ops, sec, apply) => parse(ops.doc.deleteMasterPage(sec, apply)).ok !== false;

// ---------------- 각주/미주 모양 ----------------
export const NOTE_NUMBERS = [['digit', '1, 2, 3'], ['circledDigit', '①, ②, ③'], ['upperRoman', 'Ⅰ, Ⅱ, Ⅲ'], ['lowerRoman', 'ⅰ, ⅱ, ⅲ'], ['upperAlpha', 'A, B, C'], ['lowerAlpha', 'a, b, c'], ['hangulSyllable', '가, 나, 다'], ['circledHangulSyllable', '㉮, ㉯, ㉰'], ['hanjaDigit', '一, 二, 三'], ['userChar', '기호']];
export const noteShape = (ops, sec, end) => parse(end ? ops.doc.getEndnoteShape(sec) : ops.doc.getFootnoteShape(sec));
export function setNoteShape(ops, sec, end, v, all = false) { for (const s of sections(ops, sec, all)) (end ? ops.doc.applyEndnoteShape : ops.doc.applyFootnoteShape).call(ops.doc, s, JSON.stringify(v)); }

// ---------------- 개요 번호·줄 번호·구역 ----------------
export function outlineNumbering(ops, sec) {
  const id = parse(ops.doc.getSectionDef(sec)).outlineNumberingId, kind = numberingKind(ops, id);
  return { id, index: typeof kind === 'number' ? kind : -1, kind };
}
/** 개요 번호 모양. k: NUMBERINGS의 번호나 { f, n }. 문단 번호와 함께 쓰는 정의를 고치지 않게 늘 새로 만든다 */
export function setOutlineNumbering(ops, sec, k, start = 1, all = false) {
  setSections(ops, sec, { outlineNumberingId: createNumbering(ops, k, start) }, all);
}
function setSections(ops, sec, v, all) { for (const s of sections(ops, sec, all)) ops.doc.setSectionDef(s, JSON.stringify({ ...parse(ops.doc.getSectionDef(s)), ...v })); }
export function lineNumbers(ops, sec) {
  const s = parse(ops.doc.getSectionDef(sec));
  return { on: !!s.showLineNumber, restart: s.lineNumberRestart || 0, every: Math.max(1, s.lineNumberCountBy || 1), distance: s.lineNumberDistance || 0, start: Math.max(1, s.lineNumberStart || 1) };
}
export function setLineNumbers(ops, sec, { on, restart, every, distance, start }, all = false) {
  setSections(ops, sec, { showLineNumber: on, lineNumberRestart: restart, lineNumberCountBy: every, lineNumberDistance: distance, lineNumberStart: start }, all);
}
/** 이 구역을 앞 구역에 합친다. 옮겨 온 첫 자리 */
export function joinSection(ops, sec) {
  const r = parse(ops.doc.mergeSection(sec));
  return { sec: r.section, para: r.para || 0, off: 0, cell: null };
}
