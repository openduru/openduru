// 정렬, 글자 바꾸기(대소문자·전각/반각), 조판 부호 지우기의 셈. 화면(DOM)을 모른다.
import { at, cmp } from './doc-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);

// ---------------- 정렬 ----------------
const words = new Intl.Collator('ko', { numeric: false, sensitivity: 'base' });
/** 글에서 처음 나오는 수. "1,234원"은 1234. 없으면 null */
export function numberIn(s) {
  const m = /[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/.exec(s);
  return m ? Number(m[0].replace(/,/g, '')) : null;
}
const YMD = [
  /(?<!\d)(\d{4}|['’]\d{2})\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})(?!\d)/, // 2026. 3. 5. / 2026-03-05 / 2026년 3월 5일 / '26.3.5.
  /(?<!\d)((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/, // 20260305
  /(?<!\d)(\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})(?!\d)/, // 26.3.5.
  /(?<!\d)(\d{4})\s*[년.\-/]\s*(\d{1,2})(?!\d)()/, // 2026년 3월
  /()(?<!\d)(\d{1,2})\s*[월./]\s*(\d{1,2})(?!\d)/, // 3월 5일, 3/5
  /(?<!\d)(\d{4})\s*년()()/,
];
/** 글에서 처음 나오는 날짜와 시각을 견줄 수 있는 수로. 해가 없는 날짜는 해가 있는 것보다 앞이다. 없으면 null */
export function dateIn(s) {
  for (const re of YMD) {
    const m = re.exec(s); if (!m) continue;
    let y = Number(m[1].replace(/\D/g, '') || 0); const mo = Number(m[2] || 0), d = Number(m[3] || 0);
    if (y && y < 100) y += y < 50 ? 2000 : 1900;
    if (mo > 12 || d > 31 || (m[2] && !mo) || (m[3] && !d)) continue;
    const t = /(오전|오후|[ap]\.?m\.?)?\s*(\d{1,2})\s*(?::|시)\s*(\d{1,2})?(?:\s*[:분]\s*(\d{1,2}))?/i.exec(s.slice(m.index + m[0].length));
    let h = t ? Number(t[2]) : 0; if (t?.[1]) h = h % 12 + (/오후|^p/i.test(t[1]) ? 12 : 0);
    return ((((y * 13 + mo) * 32 + d) * 24 + h) * 60 + Number(t?.[3] || 0)) * 60 + Number(t?.[4] || 0);
  }
  return null;
}
/** 한글 한 글자를 받침 → 가운뎃소리 → 첫소리 차례로 견주도록 다른 음절로 바꿔 놓는다 */
const byEnd = (s) => s.normalize('NFC').replace(/[가-힣]/g, (c) => { const n = c.charCodeAt(0) - 0xac00, jong = n % 28, jung = Math.floor(n / 28) % 21, cho = Math.floor(n / 588); return String.fromCharCode(0xac00 + (jong * 21 + jung) * 19 + cho); });
/** keys를 차례대로 놓을 순서. order[새 자리] = 옛 자리. 같은 것은 원래 차례대로, 빈 것은 늘 뒤로 */
export function sortOrder(keys, { by = 'text', desc = false } = {}) {
  const v = keys.map((k) => { const s = String(k).trim(); return by === 'number' ? numberIn(s) : s || null; });
  const d = desc ? -1 : 1;
  return keys.map((_, i) => i).sort((i, j) => {
    if (v[i] === null || v[j] === null) return (v[i] === null) - (v[j] === null) || i - j;
    return d * (by === 'number' ? v[i] - v[j] : words.compare(v[i], v[j])) || i - j;
  });
}

/** 문단을 필드로 나눈다. by: 구분 기호들(그대로의 글자), merge: 이어진 기호는 한 번으로 */
export function fieldsOf(text, by, merge = false) {
  const set = new Set(by), out = ['']; let last = false;
  for (const c of text) { const cut = set.has(c); if (!cut) out[out.length - 1] += c; else if (!merge || !last) out.push(''); last = cut; }
  return out;
}
/**
 * 여러 자리로 차례를 정한다. rows: 줄마다의 글들, spots: 앞의 것부터 견줄 [{ at: 몇 번째 글, by, desc }]
 * by: 'text' | 'number' | 'date' | 'end'(받침부터), back: 뒤에서 앞으로 견준다. 빈 것은 늘 뒤로, 모두 같으면 원래 차례대로
 */
export function orderBy(rows, spots, { back = false } = {}) {
  const keys = spots.map(({ at: k, by }) => rows.map((r) => { const s = String(r[k] ?? '').trim(); return by === 'number' ? numberIn(s) : by === 'date' ? dateIn(s) : s ? ((t) => (by === 'end' ? byEnd(t) : t))(back ? [...s].reverse().join('') : s) : null; }));
  return rows.map((_, i) => i).sort((i, j) => {
    for (const [n, { by, desc }] of spots.entries()) {
      const a = keys[n][i], b = keys[n][j];
      const d = a === null || b === null ? (a === null) - (b === null) : (desc ? -1 : 1) * (typeof a === 'number' ? a - b : by === 'end' ? (a < b ? -1 : a > b ? 1 : 0) : words.compare(a, b));
      if (d) return d;
    }
    return i - j;
  });
}

/** 고른 문단들을 정렬한다. opts.spots가 있으면 여러 자리로(at 0은 문단 전체, 1부터 필드). 바뀐 것이 없으면 false */
export function sortParagraphs(ops, a, b, opts) {
  if (cmp(a, b) > 0) [a, b] = [b, a];
  const last = b.para > a.para && b.off === 0 ? b.para - 1 : b.para; // 다음 문단 처음까지 끌어 고른 때
  const list = Array.from({ length: last - a.para + 1 }, (_, i) => ops.text(at(a, a.para + i, 0)));
  const order = opts.spots ? orderBy(list.map((t) => [t, ...fieldsOf(t, opts.cut || '\t', opts.merge)]), opts.spots, opts) : sortOrder(list, opts);
  return !order.every((v, i) => v === i) && reorder(ops, a, order);
}
/** a.para부터 order.length개 문단의 차례를 바꾼다. order[새 자리] = 옛 자리 */
export function reorder(ops, a, order) {
  // 본문의 첫 문단은 구역 설정을 담고 있다. 앞에 빈 문단을 두고 차례를 바꾼 뒤 다시 합친다
  const head = !a.cell && a.para === 0;
  const shape = head && ops.paraProps(a);
  if (head) ops.split(at(a, 0, 0));
  const start = a.para + (head ? 1 : 0);
  ops.doc.reorderParagraphs(a.sec, a.cell?.ppi ?? 0, a.cell ? JSON.stringify(a.cell.path) : '', start, JSON.stringify(order));
  if (head) {
    const first = ops.paraProps(at(a, 1, 0));
    ops.mergeBack(at(a, 1, 0));
    if (first && JSON.stringify(first) !== JSON.stringify(shape)) ops.applyPara(at(a, 0, 0), at(a, 0, 0), first);
  }
  ops.traced = false; // 문단의 차례는 변경 기록에 남지 않는다
  return true;
}

/** 표에서 고른 줄들을 col 칸의 글로 정렬한다. g: 고른 네모, header: 첫 줄은 그대로 둔다, opts.spots: 여러 칸으로(at은 칸 번호) */
export function sortRows(tableOps, p, g, col, { header = false, ...opts }) {
  const r0 = g.r0 + (header ? 1 : 0);
  const text = (r, k) => { const c = tableOps.cellAt(p, r, k); return c ? tableOps.text(p, c.cellIdx) : ''; }, cols = opts.spots ? opts.spots.map((s) => s.at) : [col];
  const rows = Array.from({ length: g.r1 - r0 + 1 }, (_, i) => cols.map((k) => text(r0 + i, k)));
  const order = opts.spots ? orderBy(rows, opts.spots.map((s, i) => ({ ...s, at: i })), opts) : sortOrder(rows.map((r) => r[0]), opts);
  if (order.every((v, i) => v === i)) return false;
  tableOps.doc.reorderTableRows(p.sec, p.cell.ppi, JSON.stringify(p.cell.path), r0, g.c0, g.c1, JSON.stringify(order));
  return true;
}

// ---------------- 글자 바꾸기 ----------------
/** 고른 문단들을 한 문단 위(-1)·아래(1)로 옮긴다. 옮긴 뒤의 [a, b], 갈 곳이 없으면 null */
export function moveParagraphs(ops, a, b, dir) {
  if (cmp(a, b) > 0) [a, b] = [b, a];
  const last = b.para > a.para && b.off === 0 ? b.para - 1 : b.para, n = last - a.para + 1;
  if (dir < 0 ? a.para === 0 : last + 1 >= ops.paraCount(a)) return null;
  const order = Array.from({ length: n }, (_, i) => i);
  if (dir < 0) reorder(ops, at(a, a.para - 1, 0), [...order.map((i) => i + 1), 0]);
  else reorder(ops, a, [n, ...order]);
  return [at(a, a.para + dir, a.off), at(b, b.para + dir, b.off)];
}

const LETTER = /[\p{L}\p{N}'’]/u;
const one = (s, c) => (s.length === c.length ? s : c); // 'ß' → 'SS'처럼 길이가 바뀌는 글자는 두고 간다
const up = (c) => one(c.toUpperCase(), c), low = (c) => one(c.toLowerCase(), c);
const FULL = { ' ': '\u3000', '\\': '\uffe6' }, HALF = { '\u3000': ' ', '\uffe6': '\\' };
const kana = (from, d) => (s) => s.replace(from, (c) => String.fromCharCode(c.charCodeAt(0) + d));
export const CHANGES = {
  kata: kana(/[\u3041-\u3096\u309d\u309e]/g, 0x60),
  hira: kana(/[\u30a1-\u30f6\u30fd\u30fe]/g, -0x60),
  upper: (s) => [...s].map(up).join(''),
  lower: (s) => [...s].map(low).join(''),
  sentence: (s) => { let on = true; return [...s].map((c) => { if (!/\p{L}/u.test(c)) { if (/[.!?]/.test(c)) on = true; return c; } const v = on ? up(c) : low(c); on = false; return v; }).join(''); },
  word: (s) => { let on = true; return [...s].map((c) => { const v = on ? up(c) : low(c); on = !LETTER.test(c); return v; }).join(''); },
  swap: (s) => [...s].map((c) => (up(c) !== c ? up(c) : low(c))).join(''),
  full: (s) => [...s].map((c) => FULL[c] || (c >= '!' && c <= '~' ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c)).join(''),
  half: (s) => [...s].map((c) => HALF[c] || (c >= '\uff01' && c <= '\uff5e' ? String.fromCharCode(c.charCodeAt(0) - 0xfee0) : c)).join(''),
};
/** a~b의 글자를 바꾼다. how: CHANGES의 이름이나 (글) => 글. 글자마다의 모양은 그대로 둔다. 바꾼 문단 수 */
export function changeText(ops, a, b, how) {
  if (cmp(a, b) > 0) [a, b] = [b, a];
  let n = 0;
  for (let para = a.para; para <= b.para; para++) {
    const q = at(a, para, 0), text = ops.shownText(q);
    const s = para === a.para ? a.off : 0, e = para === b.para ? b.off : text.length;
    const now = text.slice(s, e), next = (typeof how === 'function' ? how : CHANGES[how])(now);
    if (now === next || next.length !== now.length) continue;
    n++;
    // 모양이 같은 구간마다 바꾼다. 넣은 글은 앞 글자의 모양을 따르므로 구간의 모양을 다시 입힌다
    // 뒤에서부터: 변경 내용 추적 중이면 옛 글이 남아 뒤 자리가 밀린다
    for (const [from, to] of ops.sameRuns(at(q, para, s), at(q, para, e)).reverse()) {
      for (const m of [...next.slice(from - s, to - s).matchAll(/[^\uFFFC]+/g)].reverse()) {
        const i = from + m.index, j = i + m[0].length;
        if (text.slice(i, j) === m[0]) continue;
        const shape = ops.charShape(at(q, para, i));
        ops.replaceShort(at(q, para, i), j - i, m[0]);
        ops.applyCharShape(at(q, para, i), at(q, para, j), shape);
      }
    }
  }
  return n;
}

// ---------------- 조판 부호 지우기 ----------------
// 지워도 글과 표·그림이 남는 부호만 다룬다. 표·그림·글상자는 골라서 지운다
export const CODES = ['강제 줄 나눔', '강제 쪽 나눔', '탭', '묶음 빈 칸', '고정폭 빈 칸', '문단 번호 모양', '개요 문단', '하이퍼링크', '책갈피', '누름틀', '덧말', '글자 겹치기', '숨은 설명', '메모', '찾아보기', '제목 차례', '감추기', '새 쪽 번호', '쪽 번호 위치', '머리말', '꼬리말', '각주', '미주'];
/** 문서에 든 부호와 개수 [[이름, 개수]] */
export function codesIn(ops) {
  const out = [];
  for (const k of CODES) {
    let n = 0;
    try { n = parse(ops.doc.getControlCodes(JSON.stringify([k]))).length; } catch { /* 엔진이 모르는 이름 */ }
    if (n) out.push([k, n]);
  }
  return out;
}
export const eraseCodes = (ops, kinds) => parse(ops.doc.eraseControlCodes(JSON.stringify(kinds), 'null')).count || 0;
