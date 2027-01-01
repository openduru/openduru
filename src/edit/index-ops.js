// 찾아보기(색인): 낱말에 표시를 달고, 표시를 모아 낱말과 쪽 번호의 목록을 만든다. 화면(DOM)을 모른다.
import { at } from './doc-ops.js';
import { pageNumberAt, textWidth } from './long-ops.js';
import { setColumns } from './page-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const clean = (s) => String(s || '').replace(/[\uFFFC\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim();
export const indexMarks = (ops) => parse(ops.doc.getIndexMarks()) || [];

/** p 앞에 표시를 단다. 글에는 보이지 않는다. first: 찾을 낱말, second: 그 아래 딸린 낱말. all: 같은 낱말이 나오는 본문 문단마다. 단 수 */
export function addIndexMark(ops, p, { first, second = '', all = false }) {
  const a = clean(first), b = clean(second);
  if (!a) return 0;
  if (!all) { ops.doc.insertIndexMark(p.sec, p.para, p.off, a, b); return 1; }
  const had = new Set(indexMarks(ops).filter((m) => m.first === a && m.second === b).map((m) => `${m.sec}/${m.para}`));
  let n = 0;
  for (let sec = 0; sec < ops.doc.getSectionCount(); sec++) for (let para = 0, end = ops.doc.getParagraphCount(sec); para < end; para++) {
    const off = ops.text({ sec, para, off: 0, cell: null }).indexOf(a);
    if (off < 0 || had.has(`${sec}/${para}`)) continue;
    ops.doc.insertIndexMark(sec, para, off, a, b); n++;
  }
  return n;
}

const HEADS = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'], PLAIN = { ㄲ: 'ㄱ', ㄸ: 'ㄷ', ㅃ: 'ㅂ', ㅆ: 'ㅅ', ㅉ: 'ㅈ' };
/** 낱말이 들어갈 묶음: ㄱ~ㅎ, A~Z, 그 밖 */
export function headOfWord(s) {
  const c = s.normalize('NFC').codePointAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) { const h = HEADS[Math.floor((c - 0xac00) / 588)]; return PLAIN[h] || h; }
  const u = String.fromCodePoint(c).toUpperCase();
  return /[A-Z]/.test(u) ? u : /[ㄱ-ㅎ]/.test(u) ? PLAIN[u] || u : '#';
}
const korean = new Intl.Collator('ko', { numeric: true }), order = (h) => (h === '#' ? 0 : /[A-Z]/.test(h) ? 2 : 1);
/** 표시를 낱말마다 모은다 [{ head, first, pages, subs: [{ second, pages }] }]. 우리말, 영어 차례이고 기호와 숫자는 맨 앞 */
export function indexEntries(ops) {
  const words = new Map(), cache = new Map(), add = (list, n) => { if (!list.includes(n)) list.push(n); };
  for (const m of indexMarks(ops)) {
    const first = clean(m.first), second = clean(m.second);
    if (!first) continue;
    const page = pageNumberAt(ops, { sec: m.sec, para: m.para, off: m.offset, cell: null }, cache);
    if (!words.has(first)) words.set(first, { head: headOfWord(first), first, pages: [], subs: new Map() });
    const w = words.get(first);
    if (!second) { add(w.pages, page); continue; }
    if (!w.subs.has(second)) w.subs.set(second, []);
    add(w.subs.get(second), page);
  }
  return [...words.values()].sort((a, b) => order(a.head) - order(b.head) || korean.compare(a.first, b.first))
    .map((w) => ({ ...w, subs: [...w.subs].sort((a, b) => korean.compare(a[0], b[0])).map(([second, pages]) => ({ second, pages })) }));
}
/** p에 찾아보기를 만든다. o: { title, heads, leader(채움 모양), columns }. 뒤 자리, 표시가 없으면 null */
export function makeIndex(ops, p, o) {
  const list = indexEntries(ops), rows = [];
  if (!list.length) return null;
  let head = null;
  for (const w of list) {
    if (o.heads && w.head !== head) { head = w.head; rows.push({ text: head === '#' ? '기호·숫자' : head, head: true }); }
    rows.push({ text: w.first, pages: w.pages, level: 0 });
    for (const s of w.subs) rows.push({ text: s.second, pages: s.pages, level: 1 });
  }
  let q = at(p, p.para, p.off);
  if (q.off > 0) q = ops.split(q);
  const tail = ops.len(q) > 0, lines = rows.map((r) => (r.pages?.length ? `${r.text}\t${r.pages.join(', ')}` : r.text)), title = o.title ? ['<찾아보기>'] : [];
  const start = q.para, first = start + title.length;
  ops.insert(q, [...title, ...lines].join('\n') + (tail ? '\n' : ''));
  const gap = 2268, columns = Math.max(1, o.columns || 1), whole = textWidth(ops, p.sec), wide = Math.floor((whole - gap * (columns - 1)) / columns);
  const shape = (i, bold, v) => {
    const a = at(q, i, 0), b = at(q, i, ops.len(a));
    ops.applyStyle(a, a, 0);
    ops.applyPara(a, a, { headType: 'None', numberingId: 0, paraLevel: 0, alignment: 'left', indent: 0, marginLeft: 0, marginRight: 0, spacingBefore: 0, spacingAfter: 0, pageBreakBefore: false, tabStops: [], ...v });
    if (b.off) ops.applyChar(a, b, { bold });
  };
  if (title.length) shape(start, true, { alignment: 'center', spacingAfter: 500 });
  rows.forEach((r, i) => shape(first + i, !!r.head, r.head ? { spacingBefore: i ? 500 : 0 } : { marginLeft: r.level * 1000, tabStops: [{ position: wide, type: 1, fill: o.leader ?? 3 }] }));
  const end = at(q, first + rows.length - 1, 0);
  if (columns > 1) setColumns(ops, p.sec, { count: columns, spacing: gap, scope: 'sel' }, at(q, first, 0), at(q, end.para, ops.len(end)));
  return at(end, end.para, ops.len(end));
}
