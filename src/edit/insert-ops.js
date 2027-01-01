// 쪽 꾸미기(쪽 번호·감추기·테두리·구역)와 넣기(링크·책갈피·덧말·글자 겹치기·누름틀·메모)의 엔진 쪽 층. 화면(DOM)을 모른다.
import { at, cmp } from './doc-ops.js';
import { walk } from './find-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const cellPath = (p) => (p.cell ? p.cell.path.map((s, i, all) => [s.controlIndex, s.cellIndex, i === all.length - 1 ? p.para : s.cellParaIndex]) : []);
/** 엔진의 주소 꼴: 본문 문단이거나, 그 문단에 달린 표 칸 안의 문단 */
export const place = (p) => ({ section: p.sec, para: p.cell ? p.cell.ppi : p.para, cellPath: cellPath(p) });
/** 주소 꼴 → 자리 */
export function fromPlace(q, off = 0) {
  const path = (q.cellPath || []).map(([controlIndex, cellIndex, cellParaIndex]) => ({ controlIndex, cellIndex, cellParaIndex }));
  return path.length ? { sec: q.section, para: path[path.length - 1].cellParaIndex, off, cell: { ppi: q.para, path } } : { sec: q.section, para: q.para, off, cell: null };
}
const byPath = (p) => [p.sec, p.cell.ppi, JSON.stringify(p.cell.path)];

// ---------------- 쪽 ----------------
/** 번호 모양(HWP 문서 형식의 차례) */
export const NUMBERS = [[0, '1, 2, 3'], [1, '①, ②, ③'], [2, 'Ⅰ, Ⅱ, Ⅲ'], [3, 'ⅰ, ⅱ, ⅲ'], [4, 'A, B, C'], [5, 'a, b, c'], [8, '가, 나, 다'], [9, '㉮, ㉯, ㉰'], [10, 'ㄱ, ㄴ, ㄷ'], [11, '㉠, ㉡, ㉢'], [12, '일, 이, 삼'], [13, '一, 二, 三']];

/** 이 구역의 쪽 번호 → { position(0이면 없음), format, dash, start(0이면 앞 구역에 이어서) } */
export function pageNumber(ops, sec) {
  const n = parse(ops.doc.getPageNumberPosition(sec)), s = parse(ops.doc.getSectionDef(sec));
  return { position: n.exists ? n.position : 0, format: n.format || 0, dash: n.exists ? !!n.dash : true, start: s.pageNum || 0 };
}
export function setPageNumber(ops, sec, { position, format, dash, start }) {
  ops.doc.setPageNumberPosition(sec, position, format, dash);
  const s = parse(ops.doc.getSectionDef(sec));
  if ((s.pageNum || 0) !== start) ops.doc.setSectionDef(sec, JSON.stringify({ ...s, pageNum: start }));
}
/** 커서가 든 본문 문단부터 쪽 번호를 새로 매긴다 */
/** 새 번호를 매길 수 있는 것들(차례가 엔진의 번호) */
export const NEWNUM = [['page', '쪽 번호'], ['footnote', '각주 번호'], ['endnote', '미주 번호'], ['picture', '그림 번호'], ['table', '표 번호'], ['equation', '수식 번호']];
export function newNumber(ops, p, n, what = 'page') {
  const kind = Math.max(0, NEWNUM.findIndex(([k]) => k === what)), at0 = [p.sec, p.cell ? p.cell.ppi : p.para, p.cell ? 0 : ops.plain(p), n];
  if (kind) { ops.doc.insertNewNumberOf(...at0, kind); ops.layoutChanged(); } else ops.doc.insertNewNumber(...at0);
  return p;
}

export const HIDE = [['hideHeader', '머리말'], ['hideFooter', '꼬리말'], ['hidePageNum', '쪽 번호'], ['hideBorder', '쪽 테두리'], ['hideFill', '쪽 배경'], ['hideMasterPage', '바탕쪽']];
/** 이 쪽에서 감춘 것 { hideHeader: bool, … } */
export function pageHide(ops, page) { const l = parse(ops.doc.getPageHidesOnPage(page)).hides || [], h = l[l.length - 1] || {}; return Object.fromEntries(HIDE.map(([k]) => [k, !!h[k]])); }
export function setPageHide(ops, page, p, v) {
  const q = place(p);
  ops.doc.setPageHideOnPage(page, q.para, JSON.stringify(q.cellPath), ops.plain(p), v.hideHeader, v.hideFooter, v.hideMasterPage, v.hideBorder, v.hideFill, v.hidePageNum);
  return p;
}

export const pageBorder = (ops, sec) => parse(ops.doc.getPageBorderFill(sec));
/** 쪽 테두리·배경. all이면 모든 구역 */
export function setPageBorder(ops, sec, props, all = false) {
  const n = ops.doc.getSectionCount();
  for (const s of all ? Array.from({ length: n }, (_, i) => i) : [sec]) ops.doc.setPageBorderFill(s, JSON.stringify(props));
}

/** 커서 뒤를 새 구역으로. 새 구역 첫 자리 */
export function splitSection(ops, p) {
  const r = parse(ops.doc.splitSection(p.sec, p.para, ops.plain(p)));
  return { sec: r.section, para: r.para || 0, off: r.charOffset || 0, cell: null };
}

// ---------------- 하이퍼링크 ----------------
/** 커서에 걸린 링크 { fieldId, start, end, text, uri | bookmark } 또는 null */
export function linkAt(ops, p) {
  if (p.box) return null;
  try {
    const off = ops.plain(p);
    return (parse(ops.doc.getHyperlinkContext(JSON.stringify(place(p)))).links || []).find((l) => off >= l.start && off <= l.end) || null;
  } catch { return null; }
}
/** 개체에 건 링크 { uri | bookmark } 또는 null. 문서에는 '주소;종류;0;0;'으로 적힌다 */
export function objectLink(props) {
  const m = /^([\s\S]*?)(?:;(\d+);\d+;\d+;)?$/.exec(props?.href || ''), to = m?.[1];
  return !to ? null : to.startsWith('?') && m[2] !== '1' ? { bookmark: to.slice(1) } : { uri: to };
}
export const hrefOf = (to) => (to.bookmark ? `?${to.bookmark};0;0;0;` : `${to.uri};${/^mailto:/i.test(to.uri) ? 2 : 1};0;0;`);
/** 문서의 모든 링크 [{ uri | bookmark, text, n: 쓴 곳 수 }] — 같은 곳으로 가는 것은 하나로 */
export function allLinks(ops) {
  const out = new Map();
  for (const { p } of walk(ops)) {
    let list = []; try { list = parse(ops.doc.getHyperlinkContext(JSON.stringify(place(p)))).links || []; } catch { /* 링크를 물을 수 없는 자리 */ }
    for (const l of list) { const k = l.uri || `#${l.bookmark}`; if (out.has(k)) out.get(k).n++; else out.set(k, { uri: l.uri, bookmark: l.bookmark, text: l.text || '', n: 1 }); }
  }
  return [...out.values()];
}
/** a~b(한 문단)에 링크를 건다. to: { uri } 또는 { bookmark }. 링크 뒤 자리 */
export function addLink(ops, a, b, to) {
  const id = ops.doc.insertHyperlinkEx(JSON.stringify({ target: place(a), start: ops.plain(a), end: ops.plain(b), ...to }));
  // 한글이 새 링크에 주는 모양과 같게 파란 글자에 밑줄
  ops.applyChar(a, b, { textColor: '#0000ff', underline: true, underlineType: 'Bottom' });
  return id;
}
export function changeLink(ops, p, link, to) { return ops.doc.updateHyperlinkEx(JSON.stringify({ target: place(p), fieldId: link.fieldId, ...to })); }
export function removeLink(ops, p, link) {
  ops.doc.removeHyperlinkEx(JSON.stringify({ target: place(p), fieldId: link.fieldId, restoreFormatting: false }));
  ops.applyChar(at(p, p.para, ops.logical(p, link.start)), at(p, p.para, ops.logical(p, link.end)), { textColor: '#000000', underline: false, underlineType: 'None' });
}
/** 파일로 잇는 링크의 자리. 문서만 받는다(프로그램·네트워크 폴더는 아니다). 상대 자리는 문서 폴더에서 찾는다. 아니면 null */
export function linkFile(s, folder = '') {
  let t = String(s || '').trim().replace(/^file:\/{2,3}(?=[a-z]:)/i, '');
  if (!t || /^\\\\|^\/\/|[<>"|?*\u0000-\u001f]/.test(t) || /^[a-z][a-z\d+.-]+:/i.test(t) || !/\.(hwpx?|docx|pdf)$/i.test(t)) return null;
  t = t.replace(/\//g, '\\');
  if (/^[a-z]:\\/i.test(t)) return /:/.test(t.slice(2)) ? null : t;
  return /[:]/.test(t) || t.startsWith('\\') || !folder || /^\\\\/.test(folder) ? null : `${folder.replace(/\\?$/, '\\')}${t}`;
}
/** 적은 주소를 열 수 있는 꼴로. 'a@b.kr'은 mailto:, 'www…'은 https://를 붙인다. 열 수 없는 주소면 null */
export function linkUri(s) {
  const t = String(s || '').trim();
  if (!t || /[\s"<>\\^`{|}]/.test(t)) return null;
  if (/^(https?:\/\/[^/]+|mailto:[^@]+@.+)/i.test(t)) return t;
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(t)) return `mailto:${t}`;
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+([:/?#].*)?$/u.test(t) ? `https://${t}` : null;
}

// ---------------- 책갈피 ----------------
/** [{ name, pos, key, movable }] 문서 순서 */
export function bookmarks(ops) {
  return parse(ops.doc.getBookmarks()).map((b) => ({ name: b.name, sec: b.sec, para: b.para, ctrl: b.ctrlIdx, pos: b.place && !b.place.headerFooter ? fromPlace(b.place, b.start ?? 0) : null }))
    .map((b) => ({ ...b, pos: b.pos && { ...b.pos, off: safe(() => ops.logical(b.pos, b.pos.off), 0) }, body: !!b.pos && !b.pos.cell }));
}
const safe = (f, d) => { try { return f(); } catch { return d; } };
export function addBookmark(ops, p, name) {
  if (bookmarks(ops).some((b) => b.name === name)) return false;
  const r = parse(p.cell ? ops.doc.addBookmarkAt(JSON.stringify(place(p)), ops.plain(p), name) : ops.doc.addBookmark(p.sec, p.para, ops.plain(p), name));
  if (r.ok === false) throw new Error(r.error || '책갈피를 넣지 못했습니다');
  return true;
}
export const renameBookmark = (ops, b, name) => parse(ops.doc.renameBookmark(b.sec, b.para, b.ctrl, name)).ok !== false;
/** 이 갈래의 조판 부호 가운데 i번째 것만 지운다. 엔진의 책갈피·메모 지우기는 앞에 링크·덧말이 있는 문단에서 거절하므로 그때 쓴다 */
function eraseOne(ops, kind, i, total) {
  const k = JSON.stringify([kind]);
  if (i < 0 || parse(ops.doc.getControlCodes(k)).length !== total) return false;
  return parse(ops.doc.eraseControlCodes(k, JSON.stringify([i]))).count === 1;
}
export function deleteBookmark(ops, b) {
  if (b.body && safe(() => parse(ops.doc.deleteBookmark(b.sec, b.para, b.ctrl)).ok, false)) return true;
  const all = bookmarks(ops);
  return eraseOne(ops, '책갈피', all.findIndex((x) => x.name === b.name), all.length);
}

// ---------------- 덧말·글자 겹치기·누름틀 ----------------
const put = (ops, p, body, inCell, ...rest) => { parse(p.cell ? ops.doc[inCell](...byPath(p), ops.plain(p), ...rest) : ops.doc[body](p.sec, p.para, ops.plain(p), ...rest)); return p; };
/** 덧말. 본말은 덧말과 한 덩어리가 되어 한 글자처럼 움직인다 */
export const addRuby = (ops, p, mainText, rubyText, below = false) => { put(ops, p, 'insertRuby', 'insertRubyByPath', JSON.stringify({ mainText, rubyText, below, styleId: null })); return at(p, p.para, p.off + 1); };
export const addOverlap = (ops, p, { text, shape, innerSize }) => { put(ops, p, 'insertCharOverlap', 'insertCharOverlapByPath', JSON.stringify({ text, shape, innerSize, overlap: true })); return at(p, p.para, p.off + 1); };
export const addField = (ops, p, { guide, memo = '', name = '' }) => put(ops, p, 'insertClickHereField', 'insertClickHereFieldByPath', guide, memo, name, true);

/** 누름틀 안이면 { id, start, end, guide } (커서 자리로) */
export function fieldAt(ops, p) {
  if (!p || p.box) return null;
  try {
    const i = parse(p.cell ? ops.doc.getFieldInfoAtByPath(...byPath(p), ops.plain(p)) : ops.doc.getFieldInfoAt(p.sec, p.para, ops.plain(p)));
    return i.inField && i.fieldType === 'clickhere' ? { id: i.fieldId, start: ops.logical(p, i.startCharIdx), end: ops.logical(p, i.endCharIdx), empty: i.startCharIdx === i.endCharIdx, guide: i.guideName || '' } : null;
  } catch { return null; }
}
/** 이제부터 치는 글이 누름틀 안에 들어가게(on) 하거나 밖에 놓이게 한다. 그림이 달라졌으면 true */
export function holdField(ops, p, on) {
  if (!on) { ops.doc.clearActiveField(); return true; }
  return p.cell ? ops.doc.setActiveFieldByPath(...byPath(p), ops.plain(p)) : ops.doc.setActiveField(p.sec, p.para, ops.plain(p));
}
/** 누름틀을 지우고 안에 적은 글은 남긴다(엔진은 글까지 지우므로 다시 넣는다). 겹친 표 안에서는 엔진이 못 한다 */
export function removeField(ops, p) {
  const f = fieldAt(ops, p);
  if (!f || (p.cell && p.cell.path.length > 1)) return false;
  const head = at(p, p.para, f.start), text = ops.text(head, f.start, f.end - f.start);
  if (!p.cell) ops.doc.removeFieldAt(p.sec, p.para, ops.plain(p));
  else { const c = p.cell.path[0]; ops.doc.removeFieldAtInCell(p.sec, p.cell.ppi, c.controlIndex, c.cellIndex, p.para, ops.plain(p), false); }
  return text ? ops.insert(head, text) : head;
}

// ---------------- 메모 ----------------
/** [{ id, author, date, text, a, b, page, editable, parentId }] 문서 순서 */
export function memos(ops) {
  return safe(() => parse(ops.doc.getMemoList()), []).map((m) => {
    let a = null, b = null;
    const path = (m.path || []).map((x) => ({ controlIndex: x.controlIndex, cellIndex: x.cellIndex, cellParaIndex: x.paraIndex }));
    if (m.place === 'body' || (m.place === 'tableCell' && path.length && (m.path || []).every((x) => x.type === 'cell'))) {
      const q = path.length ? { sec: m.sectionIndex, para: path[path.length - 1].cellParaIndex, off: 0, cell: { ppi: m.paraIndex, path } } : { sec: m.sectionIndex, para: m.paraIndex, off: 0, cell: null };
      a = at(q, q.para, safe(() => ops.logical(q, m.startCharIdx), 0)); b = at(q, q.para, safe(() => ops.logical(q, m.endCharIdx), 0)); }
    return { id: m.id, author: m.author || '', date: m.date || '', text: m.text || '', a, b, page: (m.page || 1) - 1, editable: m.editable !== false, why: m.readOnlyReason || '', parentId: m.parentId };
  });
}
/** a~b(한 문단)에 메모를 단다. 새 메모 번호 */
export function addMemo(ops, a, b, author, text) {
  const v = JSON.stringify({ author, text });
  const r = parse(a.cell ? ops.doc.insertMemoByPath(...byPath(a), ops.plain(a), ops.plain(b), v) : ops.doc.insertMemo(a.sec, a.para, ops.plain(a), ops.plain(b), v));
  if (r.ok === false) throw new Error('메모를 달지 못했습니다');
  return r.id;
}
export const setMemo = (ops, id, text) => ops.doc.setMemoText(id, text);
export function removeMemo(ops, id) {
  if (safe(() => { ops.doc.removeMemo(id); return true; }, false)) return true;
  const all = memos(ops);
  return eraseOne(ops, '메모', all.findIndex((m) => m.id === id), all.length);
}

// ---------------- 날짜 ----------------
const DAY = '일월화수목금토', EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], two = (n) => String(n).padStart(2, '0');
/** 날짜·시간을 적는 여러 꼴 */
export function dateForms(d = new Date()) {
  const y = d.getFullYear(), m = d.getMonth() + 1, n = d.getDate(), w = DAY[d.getDay()], h = d.getHours(), mi = two(d.getMinutes()), half = h < 12 ? '오전' : '오후', h12 = h % 12 || 12;
  return [`${y}년 ${m}월 ${n}일`, `${y}년 ${m}월 ${n}일 ${w}요일`, `${y}. ${m}. ${n}.`, `${y}. ${m}. ${n}. (${w})`, `${y}-${two(m)}-${two(n)}`, `${y}/${two(m)}/${two(n)}`, `${m}월 ${n}일 (${w})`, `${EN[m - 1]} ${n}, ${y}`,
    `${y}년 ${m}월 ${n}일 ${half} ${h12}:${mi}`, `${half} ${h12}:${mi}`, `${two(h)}:${mi}`];
}

/** 자주 쓰는 문자표 묶음 */
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
export const SYMBOLS = [
  ['문장 부호', [...'·…‥※§¶†‡°′″‘’“”〈〉《》「」『』【】〔〕（）［］｛｝―～∥＼´¨ˇ˘˝˚˙¸˛¡¿ː']],
  ['도형', [...'○●◎◇◆□■△▲▽▼☆★▷▶◁◀♤♠♡♥♧♣⊙◈▣◐◑▒▤▥▨▧▦▩♨☏☎☜☞♭♩♪♬㉿❍❏❑❖✔✓✗✘']],
  ['화살표', [...'→←↑↓↔↕↗↙↖↘⇒⇐⇔⇑⇓➔➜➡⟶⤴⤵↩↪']],
  ['원 문자', [...span(0x2460, 0x2473), ...span(0x24b6, 0x24cf), ...span(0x24d0, 0x24e9), ...span(0x3260, 0x327b), ...span(0x2776, 0x277f), ...span(0x2474, 0x2487), ...span(0x3200, 0x321c)]],
  ['수학', [...'±×÷≠≤≥∞∴∵∠⊥⌒∂∇≡≒≪≫√∽∝∫∬∈∋⊆⊇⊂⊃∪∩∧∨￢∀∃∮∑∏≈≅∅½⅓⅔¼¾⅛⅜⅝⅞¹²³⁴ⁿ₁₂₃₄']],
  ['단위', [...'₩$€£¥¢％‰℃℉Å', ...span(0x3380, 0x33dd)]],
  ['로마자·그리스', [...span(0x2160, 0x216b), ...span(0x2170, 0x217b), ...span(0x391, 0x3a1), ...span(0x3a3, 0x3a9), ...span(0x3b1, 0x3c1), ...span(0x3c3, 0x3c9)]],
  ['선', span(0x2500, 0x254b)],
  ['가나', [...span(0x3041, 0x3093), ...span(0x30a1, 0x30f6)]],
  ['옛한글 낱자', [...span(0x3165, 0x318e)]],
];
/** 유니코드 차례로 보는 묶음 [이름, 처음, 끝]. 글꼴에 없는 글자는 네모로 보인다 */
export const BLOCKS = [['기본 라틴', 0x21, 0x7e], ['라틴 보충', 0xa1, 0xff], ['라틴 확장', 0x100, 0x24f], ['발음 기호', 0x250, 0x2ff], ['그리스', 0x370, 0x3ff], ['키릴', 0x400, 0x4ff], ['한글 자모', 0x1100, 0x11ff], ['일반 문장 부호', 0x2010, 0x205e], ['위 첨자·아래 첨자', 0x2070, 0x209c], ['통화', 0x20a0, 0x20bf], ['글자꼴 기호', 0x2100, 0x214f], ['숫자꼴', 0x2150, 0x218b], ['화살표', 0x2190, 0x21ff], ['수학 연산자', 0x2200, 0x22ff], ['기술 기호', 0x2300, 0x23ff], ['괄호 문자', 0x2460, 0x24ff], ['선 그리기', 0x2500, 0x257f], ['도형', 0x2580, 0x25ff], ['여러 기호', 0x2600, 0x26ff], ['딩뱃', 0x2701, 0x27bf], ['화살표 보충', 0x2900, 0x297f], ['한중일 기호', 0x3001, 0x303f], ['히라가나·가타카나', 0x3041, 0x30ff], ['한글 호환 자모', 0x3131, 0x318e], ['한중일 괄호 문자', 0x3200, 0x32ff], ['한중일 단위', 0x3300, 0x33ff], ['한자 확장 A', 0x3400, 0x4dbf], ['한자', 0x4e00, 0x9fff], ['한글 음절', 0xac00, 0xd7a3], ['한자 호환', 0xf900, 0xfad9], ['전각·반각', 0xff01, 0xffee]];
export const blockChars = ([, a, b], from = 0, n = 512) => span(a + from, Math.min(b, a + from + n - 1)).filter((c) => /[^\p{Cn}\p{Cc}\p{Cf}\p{Mn}\p{Zs}]/u.test(c));
/** '2460', 'U+2460', '0x2460' → 그 글자, 아니면 null */
export function charOfCode(s) { const m = /^(?:u\+|0x)?([0-9a-f]{2,6})$/i.exec(String(s).trim()), n = m && parseInt(m[1], 16); return n >= 0x20 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) && !(n >= 0x7f && n < 0xa0) ? String.fromCodePoint(n) : null; }

/** 커서 자리를 셈할 때 쓰려고: 두 자리가 같은 문단인가 */
export const onePara = (a, b) => a.para === b.para && cmp(a, b) !== 0;
