// 엑셀 인쇄의 셈: 파일에 적힌 인쇄 설정을 읽고, 시트를 종이에 맞춰 쪽으로 나눈다. 화면(DOM)을 모른다.
import { readZip } from '../tools/zip.js';
import { parseRef } from './model.js';

const IN = 96, MM = 96 / 25.4, NEAR = 0.05; // 셈의 끝자리 오차만 봐준다
/** 용지 번호 → [가로, 세로] mm. 없는 번호와 적지 않은 것은 A4 */
const PAPER = { 1: [215.9, 279.4], 3: [279.4, 431.8], 5: [215.9, 355.6], 7: [184.2, 266.7], 8: [297, 420], 9: [210, 297], 11: [148, 210], 12: [257, 364], 13: [182, 257], 66: [420, 594], 70: [105, 148] };
/** 엑셀이 설정을 적지 않은 파일에 쓰는 여백(인치) */
export const noSetup = () => ({ own: false, areas: [], rows: null, cols: null, paper: PAPER[9], wide: null, margin: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 }, scale: 1, fit: null, over: false, centerH: false, centerV: false, grid: false, breaks: { rows: [], cols: [] }, head: {}, foot: {} });

const undo = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n.toLowerCase()]));
export const attrs = (t = '') => Object.fromEntries([...t.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], undo(m[2] ?? m[3])]));
const tag = (xml, name) => { const m = new RegExp(`<(?:\\w+:)?${name}\\b([^>]*)>`).exec(xml); return m ? attrs(m[1]) : null; };
const text = (xml, name) => { const m = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml); return m ? undo(m[1]) : ''; };
const yes = (v) => v === '1' || v === 'true';

/** 쉼표로 이은 자리들. 줄만($1:$3)·칸만($A:$C) 적은 것도 읽는다 */
export function printRefs(value) {
  const out = []; for (const m of String(value).matchAll(/(?:'(?:[^']|'')+'|[^',]+?)!(\$?[A-Z]{0,3}\$?\d*(?::\$?[A-Z]{0,3}\$?\d*)?)(?=,|$)/gi)) {
    const row = /^\$?(\d+):\$?(\d+)$/.exec(m[1]), col = /^\$?([A-Z]+):\$?([A-Z]+)$/i.exec(m[1]);
    if (row) out.push({ r1: Math.min(row[1], row[2]) - 1, r2: Math.max(row[1], row[2]) - 1, c1: 0, c2: Infinity, only: 'rows' });
    else if (col) { const a = parseRef(`${col[1]}1`).c1, b = parseRef(`${col[2]}1`).c1; out.push({ r1: 0, r2: Infinity, c1: Math.min(a, b), c2: Math.max(a, b), only: 'cols' }); } else { const r = parseRef(m[1]); if (r) out.push({ r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2 }); }
  }
  return out;
}
/** 시트 XML에서 인쇄에 관한 것만 */
export function readSetup(xml) {
  const out = noSetup(), end = xml.search(/<\/(?:\w+:)?sheetData>|<(?:\w+:)?sheetData\s*\/>/), head = xml.slice(0, Math.max(0, xml.search(/<(?:\w+:)?sheetData\b/))), tail = end < 0 ? xml : xml.slice(end), page = tag(tail, 'pageSetup'), m = tag(tail, 'pageMargins'), opt = tag(tail, 'printOptions') || {}, hf = tag(tail, 'headerFooter');
  if (m) for (const k of Object.keys(out.margin)) if (Number(m[k]) >= 0 && m[k] !== '') out.margin[k] = Math.min(10, Number(m[k]));
  if (page) {
    out.own = true; out.paper = PAPER[page.paperSize] || PAPER[9]; out.wide = page.orientation === 'landscape'; out.over = page.pageOrder === 'overThenDown';
    if (page.scale) out.scale = Math.min(4, Math.max(0.1, Number(page.scale) / 100 || 1));
  }
  if (yes(tag(head, 'pageSetUpPr')?.fitToPage)) { out.own = true; out.fit = [Number(page?.fitToWidth ?? 1), Number(page?.fitToHeight ?? 1)]; }
  Object.assign(out, { centerH: yes(opt.horizontalCentered), centerV: yes(opt.verticalCentered), grid: yes(opt.gridLines) });
  for (const [k, name] of [['rows', 'rowBreaks'], ['cols', 'colBreaks']]) out.breaks[k] = [...(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(tail)?.[1] || '').matchAll(/<(?:\w+:)?brk\b([^>]*)>/g)].map((x) => Number(attrs(x[1]).id)).filter((n) => n > 0);
  if (out.breaks.rows.length || out.breaks.cols.length) out.own = true;
  if (hf) for (const [k, name] of [['head', 'Header'], ['foot', 'Footer']]) { out[k].odd = text(tail, `odd${name}`); out[k].even = yes(hf.differentOddEven) ? text(tail, `even${name}`) : out[k].odd; out[k].first = yes(hf.differentFirst) ? text(tail, `first${name}`) : out[k].odd; }
  return out;
}
/** XLSX 바이트 → { book: 통합 문서 XML, list: [{ name, part }], get(고르기) → Map(이름 → 글) } */
export async function sheetFiles(bytes) {
  const dec = new TextDecoder(), get = async (test) => new Map((await readZip(bytes, test)).map((f) => [f.name, dec.decode(f.data)]));
  const top = await get((n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels)$/i.test(n)), at = (n) => [...top].find(([k]) => k.toLowerCase() === n)?.[1] || '', book = at('xl/workbook.xml');
  const rels = new Map([...at('xl/_rels/workbook.xml.rels').matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g)].map((m) => { const a = attrs(m[1]); return [a.Id, a.Target?.startsWith('/') ? a.Target.slice(1) : `xl/${a.Target}`]; }));
  const list = [...book.matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g)].map((m) => { const a = attrs(m[1]); return { name: a.name, part: rels.get(a['r:id'] ?? Object.entries(a).find(([k]) => /:id$/.test(k))?.[1]) }; });
  return { book, list, get };
}
/** XLSX 바이트 → Map(시트 이름 → 인쇄 설정). 읽지 못하면 빈 Map */
export async function readSetups(bytes) {
  const out = new Map(); if (!bytes || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return out;
  const { book, list, get } = await sheetFiles(bytes), parts = await get((n) => list.some((s) => s.part === n));
  for (const s of list) if (parts.has(s.part)) { out.set(s.name, readSetup(parts.get(s.part))); parts.delete(s.part); }
  for (const m of book.matchAll(/<(?:\w+:)?definedName\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?definedName>/g)) {
    const a = attrs(m[1]), set = out.get(list[a.localSheetId]?.name); if (!set) continue;
    if (a.name === '_xlnm.Print_Area') { set.areas = printRefs(undo(m[2])); }
    if (a.name === '_xlnm.Print_Titles') for (const r of printRefs(undo(m[2]))) { if (r.only === 'rows') set.rows = [r.r1, r.r2]; if (r.only === 'cols') set.cols = [r.c1, r.c2]; }
  }
  return out;
}

/** 글이나 색, 테두리가 있어 종이에 나올 곳. wide(줄, 칸, 칸 값): 옆으로 넘친 글이 닿는 칸, end(개체): 개체가 끝나는 [줄, 칸]. 없으면 null */
export function inked(sheet, wide = null, end = (d) => d.to || d.from) {
  let r2 = -1, c2 = -1; const low = new Map(), mark = (r, a, b) => { for (let c = a; c <= b; c++) if (!(low.get(c) >= r)) low.set(c, r); }, seen = (l) => l.fill || l.pattern || l.bt || l.bb || l.bl || l.br;
  for (const [r, row] of sheet.rows) for (const [c, x] of row) if (x.t !== '' || (x.look != null && seen(sheet.raw.looks[x.look] || {}))) { if (r > r2) r2 = r; const e = wide ? wide(r, c, x) : c; if (e > c2) c2 = e; mark(r, c, e); }
  for (const [a, b, c, d] of sheet.merges) if (a <= r2 && b <= c2 && sheet.cell(a, b)) { if (c < a + 5000) r2 = Math.max(r2, c); if (d < b + 500) c2 = Math.max(c2, d); mark(c < a + 5000 ? c : a, b, d < b + 500 ? d : b); }
  for (const d of sheet.raw.draws) { const e = end(d); if (e) { r2 = Math.max(r2, e[0]); c2 = Math.max(c2, e[1]); mark(e[0], Math.max(0, d.from?.[1] ?? 0), e[1]); } }
  return r2 < 0 || c2 < 0 ? null : { r1: 0, c1: 0, r2, c2, low };
}

/** 한 방향을 나눈다 → [[시작 px, 끝 px], …]. keep: 쪽마다 되풀이할 [첫, 끝] 번호 */
export function cut(axis, a, b, room, breaks = [], keep = null) {
  const out = [], stop = new Set(breaks), again = keep ? axis.at[Math.min(axis.n, keep[1] + 1)] - axis.at[Math.min(axis.n, keep[0])] : 0; b = Math.min(b, axis.n - 1);
  for (let i = a; i <= b;) {
    if (!axis.size(i)) { i++; continue; }
    const space = Math.max(20, room - (keep && i > keep[1] && again < room * 0.8 ? again : 0)), from = axis.at[i]; let j = i + 1;
    while (j <= b && !stop.has(j) && axis.at[j + 1] - from <= space + NEAR) j++;
    const to = axis.at[j]; if (to - from <= space + NEAR) out.push([from, to, i > (keep?.[1] ?? Infinity)]); else for (let p = from; p < to - 0.5; p += space) out.push([p, Math.min(to, p + space), i > (keep?.[1] ?? Infinity)]); // 종이보다 큰 줄은 이어 찍는다
    i = j;
  }
  return out;
}
/** 종이의 크기는 프린터의 점(600dpi)으로 떨어지는 만큼만 쓴다 */
const whole = (px) => Math.floor(px * 600 / IN) * IN / 600;
/** 시트 하나 → { width, height, scale, box(글이 놓일 자리), pages: [{ x: [px, px, 되풀이], y }], set } */
export function layout({ rows, cols }, set, used) {
  const areas = (set.areas.length ? set.areas : used ? [used] : []).map((a) => ({ r1: a.r1, c1: a.c1, r2: a.r2 === Infinity ? used?.r2 ?? -1 : a.r2, c2: a.c2 === Infinity ? used?.c2 ?? -1 : a.c2 })).filter((a) => a.r2 >= a.r1 && a.c2 >= a.c1);
  const span = Math.max(1, ...areas.map((a) => cols.at[Math.min(cols.n, a.c2 + 1)] - cols.at[Math.min(cols.n, a.c1)])), side = (wide) => { const [w, h] = set.paper, p = wide ? [h, w] : [w, h], m = set.margin; return { width: p[0] * MM, height: p[1] * MM, w: Math.max(40, whole(p[0] * MM) - (m.left + m.right) * IN), h: Math.max(40, whole(p[1] * MM) - (m.top + m.bottom) * IN) }; };
  let wide = !!set.wide, scale = set.scale, breaks = set.breaks;
  if (!set.own) { wide = side(false).w / span < 0.7; scale = Math.min(1, Math.max(0.4, side(wide).w / span - 0.0005)); } // 설정이 없으면 폭을 종이에 맞춘다. 너무 작아지면 옆으로 나눈다
  const p = side(wide), split = (s) => areas.map((a) => ({ xs: cut(cols, a.c1, a.c2, p.w / s, breaks.cols, set.cols), ys: cut(rows, a.r1, a.r2, p.h / s, breaks.rows, set.rows) }));
  if (set.fit) { const [fw, fh] = set.fit; breaks = { rows: [], cols: [] }; scale = 1; while (scale > 0.105 && split(scale).some((a) => (fw && a.xs.length > fw) || (fh && a.ys.length > fh))) scale = Math.round(scale * 100 - 1) / 100; }
  const pages = []; for (const { xs, ys } of split(scale)) if (set.over) for (const y of ys) for (const x of xs) pages.push({ x, y }); else for (const x of xs) for (const y of ys) pages.push({ x, y });
  // 맨 끝에 이어지는 빈 쪽은 엑셀도 찍지 않는다(가운데 낀 빈 쪽은 찍는다)
  const bare = ({ x, y }) => { for (const [c, r] of used.low) if (cols.at[Math.min(cols.n, c)] < x[1] && cols.at[Math.min(cols.n, c + 1)] > x[0] && rows.at[Math.min(rows.n, r + 1)] > y[0]) return false; return true; };
  if (!set.areas.length && used?.low) while (pages.length > 1 && bare(pages.at(-1))) pages.pop();
  return { width: p.width, height: p.height, scale, box: { x: set.margin.left * IN, y: set.margin.top * IN, w: p.w, h: p.h }, pages, set };
}

/** 엑셀 머리말·꼬리말의 부호 → { L, C, R: [{ s, size, bold, italic, under, font, ink }, …] } */
export function headRuns(code, { page = 1, pages = 1, file = '', sheet = '', date = new Date() } = {}) {
  const out = { L: [], C: [], R: [] }; let side = 'C', look = { size: 10 }; const two = (n) => String(n).padStart(2, '0'), put = (s) => { const last = out[side].at(-1); if (last && last.look === look) last.s += s; else out[side].push({ look, s }); };
  for (const m of String(code || '').matchAll(/&(?:"([^"]*)"|K([0-9A-Fa-f]{6}|\d\d[+-]\d{3})|(\d{1,3})|([\s\S]))|([^&]+)/g)) {
    const [, font, ink, size, k, s] = m;
    if (s != null) put(s); else if (font != null) { const [n, st = ''] = font.split(','); look = { ...look, font: n === '-' ? undefined : n, bold: /bold|굵/i.test(st), italic: /italic|기울/i.test(st) }; } else if (ink) look = { ...look, ink: ink.length === 6 ? `#${ink}` : undefined }; else if (size) look = { ...look, size: Math.min(100, Math.max(1, +size)) };
    else if ('LCR'.includes(k.toUpperCase())) { side = k.toUpperCase(); look = { size: 10 }; } else if (k === '&') put('&');
    else { const key = k.toUpperCase(), v = { P: page, N: pages, F: file, A: sheet, D: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`, T: `${two(date.getHours())}:${two(date.getMinutes())}` }[key]; if (v != null) put(String(v)); else if (key === 'B') look = { ...look, bold: !look.bold }; else if (key === 'I') look = { ...look, italic: !look.italic }; else if (key === 'U' || key === 'E') look = { ...look, under: !look.under }; }
  }
  for (const k of 'LCR') out[k] = out[k].map(({ s, look: l }) => ({ s, ...l }));
  return out;
}
