// 엑셀 필터의 셈: 어디에 걸지, 파일에 적힌 조건, 남길 줄, 엔진에 시킬 말. 화면(DOM)을 모른다.
import { attrs, sheetFiles } from './pages.js';
import { parseRef } from './model.js';
import { compare, region } from './sort.js';

const no = (m) => { throw Object.assign(new Error(m), { code: 'refused' }); };
export const MANY = 10000; // 한 열에서 고를 수 있는 값의 수(엑셀과 같다)

/** 이 시트에 걸린 필터 → { at: [줄1, 칸1, 줄2, 칸2] | null, columns: Map(칸 → { values: Set(소문자 글), days: [[연, 월, …]], blank }), odd: 여기서 다루지 못하는 조건이 있는지, tables: 엑셀 표들 } */
export async function readFilter(bytes, name) {
  const { book, list, get } = await sheetFiles(bytes), part = list.find((s) => s.name === name)?.part, out = { at: null, columns: new Map(), odd: false, tables: [] }; if (!part) return out;
  const rel = part.replace(/([^/]+)$/, '_rels/$1.rels'), files = await get((n) => n === part || n === rel || /^xl\/tables\//i.test(n)), xml = files.get(part) || '';
  for (const m of (files.get(rel) || '').matchAll(/Target="[^"]*?(tables\/[^"/]+)"/g)) { const t = [...files].find(([n]) => n.toLowerCase() === `xl/${m[1]}`.toLowerCase())?.[1], r = t && parseRef(attrs(/<(?:\w+:)?table\b([^>]*)>/.exec(t)?.[1] || '').ref); if (r) out.tables.push(r); }
  const m = /<(?:\w+:)?autoFilter\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?autoFilter>)/.exec(xml), r = m && parseRef(attrs(m[1]).ref); if (!r) return out;
  out.at = [r.r1, r.c1, r.r2, r.c2]; const old = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(book);
  for (const c of (m[2] || '').matchAll(/<(?:\w+:)?filterColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?filterColumn>)/g)) {
    const a = attrs(c[1]), body = c[2] || '', f = /<(?:\w+:)?filters\b([^>]*)>/.exec(body); if (a.hiddenButton === '1' || a.showButton === '0' || !f || /<(?:\w+:)?extLst\b/.test(body)) { out.odd = true; if (body) out.columns.set(r.c1 + Number(a.colId), { values: new Set(), days: [], blank: false }); continue; }
    const one = { values: new Set(), days: [], blank: /^(1|true)$/.test(attrs(f[1]).blank || '') }; if (attrs(f[1]).calendarType && attrs(f[1]).calendarType !== 'none') out.odd = true;
    for (const x of body.matchAll(/<(?:\w+:)?filter\b([^>]*)>/g)) one.values.add(bare(attrs(x[1]).val ?? '').toLowerCase());
    for (const x of body.matchAll(/<(?:\w+:)?dateGroupItem\b([^>]*)>/g)) { const d = attrs(x[1]), all = ['year', 'month', 'day', 'hour', 'minute', 'second']; one.days.push(all.slice(0, all.indexOf(d.dateTimeGrouping) + 1).map((k) => Number(d[k] || 0))); if (old) out.odd = true; }
    out.columns.set(r.c1 + Number(a.colId), one);
  }
  return out;
}

/** 필터를 걸 곳. 첫 줄이 제목이다. 칸 하나면 이어진 표, 한 줄이면 그 아래 표 끝까지 */
export function filterArea(sheet, pick) {
  const one = pick.r1 === pick.r2 && pick.c1 === pick.c2, a = one ? region(sheet, pick.r1, pick.c1) : { ...pick, c2: Math.min(pick.c2, sheet.lastCol), r2: Math.min(pick.r2, sheet.lastRow) };
  if (!one && pick.r1 === pick.r2) for (let c = a.c1; c <= a.c2; c++) if (sheet.cell(a.r1, c)?.t) a.r2 = Math.max(a.r2, region(sheet, a.r1, c).r2);
  while (!one && a.r1 < a.r2 && !filled(sheet, a.r1, a)) a.r1++; // 위쪽 빈 줄은 뺀다
  if (a.r2 <= a.r1 || a.c2 < a.c1) no('필터를 걸 표 안의 칸을 고르십시오.'); return a;
}
const filled = (sheet, r, a) => { for (let c = a.c1; c <= a.c2; c++) if (sheet.cell(r, c)?.t) return true; return false; };
/** 표 아래에 이어 친 줄까지 넣는다 */
export function grown(sheet, [r1, c1, r2, c2]) { while (r2 < sheet.lastRow && filled(sheet, r2 + 1, { c1, c2 })) r2++; return [r1, c1, r2, c2]; }

/** 견줄 글. 엑셀은 앞뒤 빈칸(회계 형식의 것도)과 대소문자를 가리지 않는다 */
const bare = (t) => t.replace(/^ +| +$/g, ''), textOf = (x) => bare(x?.t ?? ''), keyOf = (x) => textOf(x).toLowerCase();
/** 엑셀 날짜 수 → [연, 월, 일, 시, 분, 초] */
const parts = (v) => { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400) * 1000); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]; };
export function passes(x, f) {
  const k = keyOf(x); if (k === '') return f.blank; if (f.values.has(k)) return true;
  return f.days.length > 0 && x.kind === 'n' && x.v != null && ((p) => f.days.some((d) => d.every((n, i) => n === p[i])))(parts(x.v));
}
/** 그 열에서 고를 값들(다른 열의 조건을 통과한 줄에서) → [{ key, t, on, n: 줄 수 }]. 빈 칸은 key ''로 맨 끝 */
export function choices(sheet, at, columns, col) {
  const others = [...columns].filter(([c]) => c !== col), mine = columns.get(col), all = new Map();
  for (let r = at[0] + 1; r <= at[2]; r++) { if (!others.every(([c, f]) => passes(sheet.cell(r, c), f))) continue; const x = sheet.cell(r, col), k = keyOf(x), old = all.get(k); if (old) { old.n++; old.on ||= !mine || passes(x, mine); } else all.set(k, { key: k, t: textOf(x), on: !mine || passes(x, mine), n: 1, x }); }
  return [...all.values()].sort((a, b) => (a.key === '') - (b.key === '') || compare(a.x, b.x)).map(({ x, ...o }) => o);
}
/** 새 조건 → 엔진의 filter 명령. at이 null이면 필터를 없애고 모두 보인다. was: 지금 걸린 곳 */
export function plan(sheet, at, columns, was = at) {
  const hidden = sheet.hidden, rows = [], put = (r, hide) => { if (hidden.has(r) === hide) return; const last = rows.at(-1); if (last && last[2] === hide && last[0] + last[1] === r) last[1]++; else rows.push([r, 1, hide]); };
  if (!at) { for (let r = was[0] + 1; r <= was[2]; r++) put(r, false); return { range: null, columns: [], rows }; }
  const conds = [...columns], list = [];
  for (const [c, f] of conds) {
    if (c < at[1] || c > at[3]) continue; const seen = new Set(), values = [], left = new Set(f.values);
    for (let r = at[0] + 1; r <= at[2]; r++) { const x = sheet.cell(r, c), k = keyOf(x); if (k === '' || !passes(x, f)) continue; left.delete(k); const id = x.kind === 'n' ? `${k}\n${x.v}` : k; if (!seen.has(id)) { seen.add(id); values.push([r, textOf(x)]); } }
    for (const k of left) values.push([null, k]); if (values.length > MANY) no('값이 너무 많아 필터를 걸 수 없습니다.'); // 지금은 없는 값도 조건에 남긴다
    if (values.length || f.blank) list.push([c, f, { at: c - at[1], values, blank: f.blank }]);
  }
  let shown = 0; for (let r = at[0] + 1; r <= at[2]; r++) { const ok = list.every(([c, f]) => passes(sheet.cell(r, c), f)); if (ok) shown++; put(r, !ok); }
  return { range: at, columns: list.map((x) => x[2]).sort((a, b) => a.at - b.at), rows, shown, of: at[2] - at[0] };
}
/** 고른 곳에서 필터에 걸러진 줄을 뺀 조각들. 걸러진 줄이 없으면 [a] */
export function visible(sheet, a) {
  const f = sheet.filter; if (!f?.at || !f.columns.size) return [a]; const out = [], gone = (r) => r > f.at[0] && r <= f.at[2] && sheet.hidden.has(r);
  const from = Math.max(a.r1, f.at[0] + 1), to = Math.min(a.r2, f.at[2]); if (from > to) return [a]; let start = a.r1;
  for (let r = from; r <= to; r++) if (gone(r)) { if (r > start) out.push({ ...a, r1: start, r2: r - 1 }); start = r + 1; }
  if (start <= a.r2) out.push({ ...a, r1: start }); return out;
}
/** 고른 곳에서 걸러진 줄들 [[줄, 개수], …] */
export function gaps(sheet, a) { const out = []; let at = a.r1; for (const v of visible(sheet, a)) { if (v.r1 > at) out.push([at, v.r1 - at]); at = v.r2 + 1; } if (at <= a.r2) out.push([at, a.r2 - at + 1]); return out; }
