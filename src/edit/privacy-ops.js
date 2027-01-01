// 문서에서 개인 정보로 보이는 글을 찾아 가린다. 화면 없이 셈만 한다.
import { at } from './doc-ops.js';
import { walk } from './find-ops.js';
import { memos, setMemo } from './insert-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const digits = (s) => s.replace(/\D/g, '');
const realDate = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
/** 주민등록번호·외국인등록번호 끝자리 셈(2020년 10월 뒤에 받은 번호에는 맞지 않을 수 있다) */
const idSum = (s) => { const n = [...s].map(Number), t = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5].reduce((a, w, i) => a + w * n[i], 0), alien = n[6] >= 5; return ((11 - (t % 11)) % 10 + (alien ? 2 : 0)) % 10 === n[12] || (11 - (t % 11)) % 10 === n[12]; };
const luhn = (s) => [...s].reverse().reduce((a, c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); return a + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;
const bizSum = (s) => { const n = [...s].map(Number), w = [1, 3, 7, 1, 3, 7, 1, 3, 5]; const t = w.reduce((a, x, i) => a + x * n[i], 0) + Math.floor((n[8] * 5) / 10); return (10 - (t % 10)) % 10 === n[9]; };
function idFits(raw) {
  const s = digits(raw), g = Number(s[6]), century = [1, 2, 5, 6].includes(g) ? 1900 : [3, 4, 7, 8].includes(g) ? 2000 : 0;
  return !!century && realDate(century + Number(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4, 6))) && (/\D/.test(raw) || idSum(s));
}
const DASH = '[-‐‑–−]', L = '(?<![\\d-])', R = '(?![\\d])';
/** 앞에 있는 종류가 먼저 차지한다. [번호, 이름, 정규식, 맞는가(찾은 글, 온 글, 자리), 처음에 켜 둘까] */
export const KINDS = [
  ['rrn', '주민등록번호', new RegExp(`${L}\\d{6}\\s?${DASH}?\\s?[1-4]\\d{6}${R}`, 'g'), idFits, true],
  ['alien', '외국인등록번호', new RegExp(`${L}\\d{6}\\s?${DASH}?\\s?[5-8]\\d{6}${R}`, 'g'), idFits, true],
  ['mobile', '휴대 전화 번호', new RegExp(`(?<![\\d-])(?:\\+82[-. ]?1|01)[016789][-‐‑–.) ]{0,2}\\d{3,4}[-‐‑–. ]?\\d{4}${R}`, 'g'), null, true],
  ['card', '카드 번호', new RegExp(`${L}\\d{4}[-‐‑– ]\\d{4}[-‐‑– ]\\d{4}[-‐‑– ]\\d{4}${R}`, 'g'), (s) => luhn(digits(s)), true],
  ['license', '운전면허 번호', new RegExp(`${L}(?:1[1-9]|2[0-8])${DASH}\\d{2}${DASH}\\d{6}${DASH}\\d{2}${R}`, 'g'), null, true],
  ['phone', '전화번호', new RegExp(`${L}\\(?(?:02|0[3-6][1-5]|070|050\\d)\\)?[-‐‑–. ]{0,2}\\d{3,4}[-‐‑–. ]\\d{4}${R}`, 'g'), null, true],
  ['email', '전자 우편 주소', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, null, true],
  ['passport', '여권 번호', /(?<![A-Za-z0-9])[MSRODG](?:\d{8}|\d{3}[A-Z]\d{4})(?![A-Za-z0-9])/g, null, true],
  ['account', '계좌 번호', new RegExp(`${L}\\d{2,6}${DASH}\\d{2,6}${DASH}\\d{2,8}(?:${DASH}\\d{1,3})?${R}`, 'g'), (s, all, i) => { const n = digits(s).length; return n >= 10 && n <= 16 && /계좌|은행|입금|예금|농협|수협|신협|새마을금고|우체국/.test(all.slice(Math.max(0, i - 30), i + s.length + 15)); }, true],
  ['birth', '생년월일', /(?<=(?:생년월일|생\s?일|출생(?:일|연월일)?)\s{0,3}[:：)]?\s{0,3})(?:19|20)?\d{2}\s?[.년/-]\s?\d{1,2}\s?[.월/-]\s?\d{1,2}(?:\s?[.일])?/g, null, true],
  ['address', '도로명 주소', /(?:[가-힣]{2,}(?:특별자치)?(?:시|도)\s)?(?:[가-힣]{1,}(?:시|군|구)\s){1,2}(?:[가-힣]{1,}(?:읍|면)\s)?[가-힣0-9]{1,}(?:로|길)\s?\d{1,4}(?:-\d{1,4})?(?!\d)(?:(?:,\s?|\s)\d{1,4}(?:동|호|층)(?:\s?\d{1,5}호)?)?/g, null, true],
  ['business', '사업자등록번호', new RegExp(`${L}\\d{3}${DASH}\\d{2}${DASH}\\d{5}${R}`, 'g'), (s) => bizSum(digits(s)), false],
  ['ip', '인터넷 주소(IP)', /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g, null, false],
];
const NAMES = new Map([...KINDS.map(([k, n]) => [k, n]), ['mine', '적은 글']]);
export const kindName = (k) => NAMES.get(k);

/** 한 문단의 글에서 찾는다 → [{ kind, from, to, text }] 자리 차례. words: 사람이 적은 글(이름 등) */
export function scan(text, kinds, words = []) {
  const out = [], free = (a, b) => out.every((h) => b <= h.from || a >= h.to);
  const put = (kind, i, s) => { if (s && free(i, i + s.length)) out.push({ kind, from: i, to: i + s.length, text: s }); };
  for (const w of [...words].filter(Boolean).sort((a, b) => b.length - a.length)) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) put('mine', i, w);
  for (const [k, , re, fits] of KINDS) if (kinds.has(k)) for (const m of text.matchAll(re)) if (!fits || fits(m[0], text, m.index)) put(k, m.index, m[0]);
  return out.sort((a, b) => a.from - b.from);
}

/** 글의 가릴 글자를 골라 바꾼다. how: 'all' 모두, 'part' 일부만, 'text' 정한 글로 */
export function hide(kind, s, { how = 'all', mark = '*', text = '' } = {}) {
  if (how === 'text') return text;
  const cs = [...s], body = cs.map((c, i) => (/[\p{L}\p{N}]/u.test(c) ? i : -1)).filter((i) => i >= 0), keep = new Set();
  if (how === 'part') {
    const n = body.length, front = (k) => body.slice(0, k).forEach((i) => keep.add(i)), back = (k) => body.slice(n - k).forEach((i) => keep.add(i));
    if (kind === 'rrn' || kind === 'alien') front(6);
    else if (kind === 'mobile' || kind === 'phone') { front(n - 8 < 2 ? 2 : Math.max(2, n - (n >= 11 ? 8 : 7))); back(4); }
    else if (kind === 'card') { front(4); back(4); }
    else if (kind === 'email') { const a = cs.indexOf('@'); cs.forEach((_, i) => { if (i > a) keep.add(i); }); front(Math.min(2, Math.max(0, a - 1))); }
    else front(kind === 'mine' ? 1 : Math.floor(n / 2));
  }
  return cs.map((c, i) => (/[\p{L}\p{N}]/u.test(c) && !keep.has(i) ? mark : c)).join('');
}

/** 글이 있는 모든 자리 → [{ text, where, p } | { text, where, memo } | { text, where, hidden }]. missed: 읽지 못한 것 */
export function places(ops) {
  const out = [], { doc } = ops; let missed = 0;
  for (const { p, cell } of walk(ops)) out.push({ p, text: ops.text(p), where: p.cell ? (cell ? '표' : '글상자') : '본문' });
  out.push(...sidePlaces(ops));
  for (const m of memos(ops)) if (m.editable) out.push({ memo: m.id, text: m.text, where: '메모' }); else if (m.text) missed++;
  try { for (const [n, h] of parse(doc.getHiddenComments()).entries()) out.push({ hidden: n, text: h.text || '', where: '숨은 설명' }); } catch { /* 없는 문서 */ }
  return Object.assign(out.filter((x) => x.text), { missed });
}
/** 머리말·꼬리말·각주·미주의 글 자리 [{ p, text, where }] */
export function sidePlaces(ops) {
  const out = [], { doc } = ops;
  const side = (sec, box, where) => {
    const q = { sec, para: 0, off: 0, cell: null, box };
    let n; try { n = ops.side.paraCount(q); } catch { return false; }
    for (let i = 0; i < n; i++) { const p = { ...q, para: i }; out.push({ p, text: ops.side.text(p), where }); }
    return true;
  };
  for (let sec = 0; sec < doc.getSectionCount(); sec++) {
    for (const [kind, name] of [['header', '머리말'], ['footer', '꼬리말']]) for (const apply of [0, 1, 2]) side(sec, { kind, apply }, name);
    for (let para = 0; para < doc.getParagraphCount(sec); para++) {
      const some = (ops.text(at({ sec, cell: null }, para, 0)).match(/\uFFFC/g) || []).length;
      for (let ctrl = 0; some && ctrl < some + 32; ctrl++) {
        let i; try { i = parse(doc.getNoteEditInfo(sec, para, ctrl)); } catch (e) { if (/범위/.test(String(e))) break; continue; }
        side(sec, { kind: i.kind, host: para, ctrl, min: 0 }, i.kind === 'endnote' ? '미주' : '각주');
      }
    }
  }
  return out;
}

/** 고른 것을 바꾼다. hits: [{ place, from, to, kind, text }]. 뒤에서부터 고쳐 앞 자리가 밀리지 않는다 → 바꾼 수 */
export function cover(ops, hits, how) {
  const groups = new Map(); let n = 0;
  for (const h of hits) { if (!groups.has(h.place)) groups.set(h.place, []); groups.get(h.place).push(h); }
  for (const [pl, list] of [...groups].reverse()) {
    list.sort((a, b) => b.from - a.from);
    if (pl.p) {
      for (const h of list) {
        const a = at(pl.p, pl.p.para, h.from), next = hide(h.kind, h.text, how), shape = pl.p.box ? null : ops.charShape(a);
        ops.raw(() => ops.replaceShort(a, h.to - h.from, next)); // 변경 기록에 옛 글이 남으면 안 된다
        if (next && shape) ops.applyCharShape(a, at(a, a.para, h.from + next.length), shape);
        n++;
      }
      continue;
    }
    let t = pl.text;
    for (const h of list) { t = t.slice(0, h.from) + hide(h.kind, h.text, how) + t.slice(h.to); n++; }
    if (pl.memo != null) setMemo(ops, pl.memo, t); else ops.doc.setHiddenComment(pl.hidden, t);
  }
  return n;
}
