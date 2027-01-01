// 찾아가기, 서식으로 찾기·바꾸기, 문서 통계의 셈. 화면(DOM)을 모른다.
import { at, cmp } from './doc-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const body = (sec, para, off = 0) => ({ sec, para, off, cell: null });

/** 문서의 모든 글 자리(본문 문단 → 그 문단의 표·글상자 안)를 읽는 차례로 돌려준다 */
export function* walk(ops) {
  const doc = ops.doc, inside = new Map(), known = new Map();
  let lists = []; try { lists = parse(doc.getCursorModel()).lists; } catch { /* 표가 없는 문서 */ }
  for (const l of lists) { const k = `${l.hostListId}/${l.hostListId ? '' : l.sectionIndex}/${l.hostPara}`; if (!inside.has(k)) inside.set(k, []); inside.get(k).push(l); known.set(l.listId, l); }
  function* into(k, sec, ppi, path) {
    for (const l of inside.get(k) || []) {
      const here = [...path, { controlIndex: l.controlIndex, cellIndex: l.cellIndex, cellParaIndex: 0 }];
      for (let i = 0; i < l.paraCount; i++) {
        const p = at({ sec, para: 0, off: 0, cell: { ppi, path: here } }, i, 0);
        try { ops.len(p); } catch { break; } // 머리말·각주 목록은 본문 자리가 아니다
        yield { p, cell: l.isCell };
        yield* into(`${l.listId}//${i}`, sec, ppi, p.cell.path);
      }
    }
  }
  for (let s = 0, n = doc.getSectionCount(); s < n; s++) for (let k = 0, m = doc.getParagraphCount(s); k < m; k++) {
    yield { p: body(s, k), cell: false };
    yield* into(`0/${s}/${k}`, s, k, []);
  }
}

// ---------------- 서식으로 찾기 ----------------
const sameColor = (a, b) => String(a || '#000000').toLowerCase() === String(b).toLowerCase();
/** cond: { font, size(pt), bold, italic, underline, strike, color, align, style } — 적은 것만 본다. 켜고 끄기는 true/false */
function charFits(c, w) {
  return (w.font == null || c.fontFamily === w.font) && (w.size == null || c.fontSize === Math.round(w.size * 100)) && (w.color == null || sameColor(c.textColor, w.color))
    && (w.bold == null || !!c.bold === w.bold) && (w.italic == null || !!c.italic === w.italic) && (w.underline == null || !!c.underline === w.underline) && (w.strike == null || !!c.strikethrough === w.strike);
}
export const hasCond = (w) => !!w && Object.values(w).some((v) => v != null);
const escRe = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const FIRST = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', MID = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', LAST = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const syl = (f, m, l) => String.fromCharCode(0xac00 + (f * 21 + m) * 28 + l);
/** 자소 단위: 가 → 가~갛, ㄱ → ㄱ으로 시작하는 글자, ㅏ → 그 홀소리가 든 글자, ~ㄴ → 받침이 ㄴ인 글자 */
function jamo(cs) {
  let out = '';
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], n = c.charCodeAt(0) - 0xac00, last = c === '~' && cs[i + 1] ? LAST.indexOf(cs[i + 1]) : -1;
    if (last > 0) { out += `[${[...FIRST].map((_, f) => [...MID].map((__, m) => syl(f, m, last)).join('')).join('')}]`; i++; }
    else if (n >= 0 && n < 11172 && n % 28 === 0) out += `[${c}-${String.fromCharCode(0xac00 + n + 27)}]`;
    else if (FIRST.includes(c)) { const f = FIRST.indexOf(c); out += `[${c}${syl(f, 0, 0)}-${syl(f, 20, 27)}]`; }
    else if (MID.includes(c)) { const m = MID.indexOf(c); out += `[${c}${[...FIRST].map((_, f) => `${syl(f, m, 0)}-${syl(f, m, 27)}`).join('')}]`; }
    else out += escRe(c);
  }
  return out;
}
const HREG = { a: 'A-Za-z0-9', b: ' \\t', c: 'A-Za-z', d: '0-9', h: '0-9A-Fa-f', k: '가-힣ㄱ-ㅣ' }, HWORD = { w: '[A-Za-z가-힣]+', z: '[0-9]+' };
/** 한글의 조건식을 자바스크립트 정규식으로. { }는 되짚을 묶음(\\0부터), ( )는 그냥 묶음, 맨 앞의 ^는 낱말의 처음 */
function hwpRegex(q) {
  let out = '', set = false;
  const cs = [...q];
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (c === '\\' && i + 1 < cs.length) {
      const n = cs[++i];
      if (HREG[n]) out += set ? HREG[n] : `[${HREG[n]}]`;
      else if (HWORD[n] && !set) out += HWORD[n];
      else if (/[0-9]/.test(n) && !set) out += `(?:\\${Number(n) + 1})`;
      else out += n === '-' ? (set ? '\\-' : '-') : escRe(n);
    } else if (set) { if (c === ']') set = false; out += c === '[' ? '\\[' : c; }
    else if (c === '[') { set = true; out += c; }
    else if (c === '{') out += '('; else if (c === '}') out += ')'; else if (c === '(') out += '(?:';
    else if (c === '^') out += i ? '\\^' : '(?<![\\p{L}\\p{N}])'; else if (c === '$') out += '\\$';
    else out += c;
  }
  return out;
}
/** 찾을 내용과 선택 사항 → 정규식. 조건식이 틀렸으면 오류를 던진다 */
export function toRegex({ q, caseSensitive = false, many = false, spaces = false, wild = false, jamos = false, regex = false }) {
  const one = (s) => {
    if (regex) return hwpRegex(s);
    if (spaces) s = s.replace(/\s+/g, '');
    const cs = [...s];
    if (jamos) return jamo(cs);
    return cs.map((c) => (wild && c === '?' ? '[^\\s\uFFFC]' : wild && c === '*' ? '[^\\s\uFFFC]*' : escRe(c))).join(spaces ? '\\s*' : '');
  };
  const list = (many && !regex ? q.split(/[,;]/).map((s) => s.trim()) : [q]).filter(Boolean).sort((a, b) => b.length - a.length);
  return list.length ? new RegExp(list.map((s) => `(?:${one(s)})`).join('|'), caseSensitive ? 'gu' : 'giu') : null;
}
/** 조건에 맞는 글을 모두 찾는다. read: 한자를 한글로 읽는 함수(글자 수가 같다). what: toRegex의 선택 사항과 word(온전한 낱말), cond(서식). q가 비면 서식만으로 찾는다. [{ p, len }] */
export function findAll(ops, { q = '', word = false, cond = null, read = null, ...how }, limit = 5000) {
  const out = [], w = cond || {}, byChar = ['font', 'size', 'bold', 'italic', 'underline', 'strike', 'color'].some((k) => w[k] != null);
  const need = q && toRegex({ q, ...how }), letter = /[\p{L}\p{N}_]/u;
  for (const { p } of walk(ops)) {
    const t = ops.shownText(p);
    if (!t) continue;
    if (w.align != null && ops.paraProps(p)?.alignment !== w.align) continue;
    if (w.style != null && ops.styleAt(p)?.id !== w.style) continue;
    let runs = null;
    const okRuns = () => {
      if (runs) return runs;
      runs = [];
      for (const [s, e] of byChar ? ops.sameRuns(at(p, p.para, 0), at(p, p.para, t.length)) : [[0, t.length]]) {
        if (byChar && !charFits(ops.charProps(at(p, p.para, s)) || {}, w)) continue;
        if (runs.length && runs[runs.length - 1][1] === s) runs[runs.length - 1][1] = e; else runs.push([s, e]);
      }
      return runs;
    };
    if (!need) { for (const [s, e] of okRuns()) if (t.slice(s, e).replace(/[\s\uFFFC]/g, '')) out.push({ p: at(p, p.para, s), len: e - s }); }
    else for (const m of (read ? read(t) : t).matchAll(need)) {
      const i = m.index, e = i + m[0].length;
      if (e === i) continue;
      if (word && (letter.test(t[i - 1] || '') || letter.test(t[e] || ''))) continue;
      if (okRuns().some(([s, f]) => s <= i && e <= f)) out.push({ p: at(p, p.para, i), len: e - i });
    }
    if (out.length >= limit) break;
  }
  return out;
}
const JOSA = [['은', '는'], ['이', '가'], ['을', '를'], ['과', '와'], ['으로', '로'], ['이나', '나'], ['이라', '라'], ['이며', '며'], ['이랑', '랑'], ['아', '야']];
/** 받침이 있는가. 한글로 끝나지 않으면 null. road: '으로'에서는 ㄹ 받침을 없는 것으로 본다 */
const closed = (s, road) => { const n = s.charCodeAt(s.length - 1) - 0xac00; return n >= 0 && n < 11172 ? n % 28 > 0 && !(road && n % 28 === 8) : null; };
/** 낱말 old를 next로 바꿀 때 뒤(after)의 조사를 어떻게 고칠까 → [지울 글자 수, 새 조사] | null */
export function fixJosa(old, next, after) {
  const word = after.match(/^[가-힣]+/)?.[0];
  for (const [a, b] of JOSA) {
    if (word !== a && word !== b) continue;
    const road = a === '으로', was = closed(old, road), now = closed(next, road);
    return was == null || now == null || was === now || word !== (was ? a : b) ? null : [word.length, now ? a : b];
  }
  return null;
}
/** 찾은 곳들을 바꾼다. text가 null이면 글은 두고 서식만, to: { char, para, style, josa(조사 자동 교정) }. 뒤에서부터 바꿔 앞 자리가 밀리지 않는다 */
export function replaceHits(ops, hits, text, to = {}) {
  let n = 0;
  for (const h of [...hits].reverse()) {
    let end = at(h.p, h.p.para, h.p.off + h.len);
    if (text != null) {
      const shape = ops.charShape(h.p), t = to.josa ? ops.text(h.p) : '', j = to.josa && text && fixJosa(t.slice(h.p.off, end.off), text, t.slice(end.off));
      if (j) { const js = ops.charShape(at(end, end.para, end.off + 1)); ops.replaceShort(end, j[0], j[1]); ops.applyCharShape(end, at(end, end.para, end.off + j[1].length), js); }
      end = ops.replaceShort(h.p, h.len, text);
      if (text) ops.applyCharShape(h.p, at(h.p, h.p.para, h.p.off + text.length), shape);
      end = at(h.p, h.p.para, h.p.off + text.length);
    }
    if (to.char && end.off > h.p.off) ops.applyChar(h.p, end, to.char);
    if (to.para) ops.applyPara(h.p, h.p, to.para);
    if (to.style != null) ops.applyStyle(h.p, h.p, to.style);
    n++;
  }
  return n;
}

// ---------------- 찾아가기 ----------------
/** 본문 문단마다의 줄 수로 온 문서의 줄을 센다. { total, at(n), of(p) } */
export function lineIndex(ops) {
  const doc = ops.doc, list = []; let total = 0;
  for (let s = 0; s < doc.getSectionCount(); s++) for (let k = 0; k < doc.getParagraphCount(s); k++) {
    let n = 1; try { n = Math.max(1, ops.lineInfo(body(s, k)).lineCount); } catch { /* 빈 문단 */ }
    list.push({ s, k, from: total, n }); total += n;
  }
  const lineOf = (p) => { const e = list.find((x) => x.s === p.sec && x.k === (p.cell ? p.cell.ppi : p.para)); return e ? e.from + (p.cell || p.box ? 0 : ops.lineInfo(p).lineIndex) + 1 : 1; };
  return { total, of: lineOf, at: (n) => {
    const e = list.findLast((x) => x.from < n); if (!e) return body(0, 0);
    let p = body(e.s, e.k); const end = ops.len(p);
    for (let i = n - e.from - 1; i > 0 && p.off < end; i--) p = at(p, p.para, Math.min(end, ops.lineInfo(p).charEnd)); // 한 줄씩 다음 줄 처음으로
    return p;
  } };
}
export const pageStart = (ops, i) => { const r = parse(ops.doc.getPositionOfPage(i)); return body(r.sec ?? r.sectionIndex, r.para ?? r.paraIndex, ops.logical(body(r.sec ?? r.sectionIndex, r.para ?? r.paraIndex), r.charOffset || 0)); };
const KINDS = { tbl: '표', gso: '그림·도형', eqed: '수식', head: '머리말', foot: '꼬리말', fn: '각주', en: '미주', bokm: '책갈피', '%hlk': '하이퍼링크', '%clk': '누름틀', pgnp: '쪽 번호 위치', pghd: '감추기', nwno: '새 번호', secd: '구역 정의', cold: '단 정의' };
/** 그림·도형은 종류까지: 'gso:그림', 'gso:사각형' */
const kindOf = (c) => { const id = c.ctrlId.trim(); return id === 'gso' && c.userDesc ? `gso:${c.userDesc}` : id; };
/** 본문에 있는 조판 부호 [{ id, name, count }] */
export function controlKinds(ops) {
  const n = new Map();
  for (const c of parse(ops.doc.getControls())) { const id = kindOf(c); if (KINDS[id.split(':')[0]]) n.set(id, (n.get(id) || 0) + 1); }
  return [...n].map(([id, count]) => ({ id, name: id.split(':')[1] || KINDS[id], count }));
}
/** p 다음에 나오는 이 부호의 자리(끝까지 없으면 처음부터 다시). 없으면 null */
export function nextControl(ops, p, id) {
  const starts = []; let sum = 0;
  for (let s = 0; s < ops.doc.getSectionCount(); s++) { starts.push(sum); sum += ops.doc.getParagraphCount(s); }
  const list = parse(ops.doc.getControls()).filter((c) => kindOf(c) === id && c.list === 0).map((c) => {
    const s = starts.findLastIndex((x) => x <= c.para), k = c.para - starts[s];
    return body(s, k, Math.min(ops.len(body(s, k)), ops.objectOffset(s, k, c.controlIndex)));
  });
  return after(list, p);
}
export function nextStyle(ops, p, id) {
  const list = []; for (const { p: q } of walk(ops)) if (!q.cell && ops.styleAt(q)?.id === id) list.push(q);
  return after(list, p, true);
}
const order = (p) => [p.sec, p.cell ? p.cell.ppi : p.para, p.cell || p.box ? 0 : p.off];
function after(list, p, wholePara = false) {
  const me = order(p), later = (q) => { const o = order(q); return o[0] - me[0] || o[1] - me[1] || (wholePara ? 0 : o[2] - me[2]); };
  return list.find((q) => later(q) > 0) || list[0] || null;
}

// ---------------- 문서 통계 ----------------
/** 표 안의 글까지 센다. a·b를 주면 그 사이(고른 글)만 */
export function stats(ops, sel = null) {
  const r = { chars: 0, letters: 0, hanja: 0, words: 0, paras: 0, lines: 0, tables: 0, pictures: 0, boxes: 0 };
  const add = (t) => {
    const s = [...t.replace(/[\uFFFC\n\r]/g, '')];
    r.chars += s.length; r.letters += s.filter((c) => !/\s/.test(c)).length; r.hanja += s.filter((c) => /\p{Script=Han}/u.test(c)).length;
    r.words += (t.replace(/\uFFFC/g, ' ').match(/\S+/g) || []).length; r.paras++;
  };
  if (sel) { const [a, b] = sel; for (let k = a.para; k <= b.para; k++) { const t = ops.text(at(a, k, 0)); add(t.slice(k === a.para ? a.off : 0, k === b.para ? b.off : t.length)); } return r; }
  for (const { p } of walk(ops)) { add(ops.text(p)); try { r.lines += Math.max(1, ops.lineInfo(p).lineCount); } catch { r.lines++; } }
  for (const c of parse(ops.doc.getControls())) { const id = c.ctrlId.trim(); if (id === 'tbl') r.tables++; else if (id === 'gso') { if (/그림/.test(c.userDesc)) r.pictures++; else r.boxes++; } }
  r.pages = ops.doc.pageCount();
  r.manuscript = Math.ceil(r.chars / 200);
  return r;
}
export { cmp };
