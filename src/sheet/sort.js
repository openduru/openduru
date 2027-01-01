// 엑셀 정렬과 바꾸기의 셈: 어디를 정렬할지, 줄의 차례, 식의 줄 번호, 바꿀 글. 화면(DOM)을 모른다.
import { attrs, sheetFiles } from './pages.js';
import { koreanEntry } from './typed.js';
import { cellName, parseRef } from './model.js';

const no = (m) => { throw Object.assign(new Error(m), { code: 'refused' }); };
const full = (x) => !!x && (x.t !== '' || !!x.f);

/** 고른 칸 하나에서 빈 줄과 빈 칸을 만날 때까지 넓힌다(엑셀의 '현재 영역') */
export function region(sheet, r, c) {
  const a = { r1: r, c1: c, r2: r, c2: c }, any = (r1, c1, r2, c2) => { for (let y = Math.max(0, r1); y <= r2; y++) for (let x = Math.max(0, c1); x <= c2; x++) if (full(sheet.cell(y, x))) return true; return false; };
  for (let grew = true; grew;) {
    grew = false;
    if (a.r1 > 0 && any(a.r1 - 1, a.c1 - 1, a.r1 - 1, a.c2 + 1)) { a.r1--; grew = true; } if (a.r2 < sheet.lastRow && any(a.r2 + 1, a.c1 - 1, a.r2 + 1, a.c2 + 1)) { a.r2++; grew = true; }
    if (a.c1 > 0 && any(a.r1 - 1, a.c1 - 1, a.r2 + 1, a.c1 - 1)) { a.c1--; grew = true; } if (a.c2 < sheet.lastCol && any(a.r1 - 1, a.c2 + 1, a.r2 + 1, a.c2 + 1)) { a.c2++; grew = true; }
  }
  return a;
}
/** 첫 줄이 제목 줄인가: 모두 글이고, 아래 줄과 종류나 모양이 다르다 */
export function hasHead(sheet, { r1, c1, r2, c2 }) {
  if (r2 <= r1) return false; let differs = false, seen = 0;
  for (let c = c1; c <= c2; c++) {
    const a = sheet.cell(r1, c), b = sheet.cell(r1 + 1, c); if (!full(a)) continue; if (a.kind !== 't' || a.f) return false; seen++;
    const [x, y] = [sheet.look(r1, c, a), sheet.look(r1 + 1, c, b)]; if ((full(b) && b.kind !== 't') || x.bold !== y.bold || x.fill !== y.fill || x.h !== y.h) differs = true;
  }
  return seen > 0 && differs;
}

const words = new Intl.Collator('en', { sensitivity: 'base' }); // 엑셀처럼 숫자·기호, 영문, 한글 차례. 대소문자는 가리지 않는다
const rank = (x) => (!x || (x.t === '' && !x.f) ? 9 : { n: 0, t: 1, b: 2, e: 3 }[x.kind] ?? 1);
/** 엑셀의 차례: 수 < 글 < 참거짓 < 오류. 빈칸은 늘 맨 아래 */
export function compare(a, b, down = false) {
  const [x, y] = [rank(a), rank(b)]; if (x === 9 || y === 9) return x - y;
  const d = x !== y ? x - y : x === 0 ? a.v - b.v : words.compare(a.t, b.t); return down ? -d : d;
}
/** keys: [{ c, down }] → 새 차례의 줄 번호들. 같으면 본디 차례 */
export function order(sheet, { r1, r2 }, keys) {
  const rows = Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i);
  return rows.sort((a, b) => { for (const k of keys) { const d = compare(sheet.cell(a, k.c), sheet.cell(b, k.c), k.down); if (d) return d; } return a - b; });
}

/** 줄 from의 식을 줄 to로 옮긴 글. 같은 줄을 쓰는 자리만 따라 바뀐다. 다른 줄을 쓰면 null(정렬하면 셈이 달라진다). area: 정렬하는 줄들 */
export function shiftRow(f, from, to, { r1, r2 }) {
  if (/\[|(?:^|[^A-Za-z0-9_$])\$?\d+:\$?\d+/.test(f.replace(/"(?:[^"]|"")*"/g, '""'))) return null; // 표 이름으로 적은 자리, 통째로 고른 줄
  let bad = false; const all = (a, b) => Math.min(a, b) - 1 <= r1 && Math.max(a, b) - 1 >= r2;
  const out = f.replace(/"(?:[^"]|"")*"|((?:'(?:[^']|'')+'|[\p{L}\p{N}_.]+)!)?(\$?[A-Za-z]{1,3})(\$?)(\d{1,7})(?::(\$?[A-Za-z]{1,3})(\$?)(\d{1,7}))?(?![\p{L}\p{N}_.(!])|[\p{L}_\\][\p{L}\p{N}_.\\]*/gu, (text, sheet, col, fix, row, col2, fix2, row2) => {
    if (!col) return text;
    if (fix && (!row2 || fix2)) { const [a, b] = [row, row2 || row].map(Number); if (!sheet && Math.min(a, b) - 1 <= r2 && Math.max(a, b) - 1 >= r1 && !all(a, b)) bad = true; return text; } // 못 박은 자리는 그대로. 정렬하는 줄의 일부만 가리키면 값이 바뀐다(RANK의 $B$2:$B$9처럼 모두면 괜찮다)
    if (sheet || fix || fix2 || row - 1 !== from || (row2 && row2 - 1 !== from)) { bad = true; return text; } return `${col}${to + 1}${row2 ? `:${col2}${to + 1}` : ''}`;
  });
  return bad ? null : out;
}

/** 저장한 파일에서 정렬에 드는 것만: 칸의 모양 번호, 일부만 모양이 다른 글, 표, 자동 필터, 고리 */
export async function readCells(bytes, name) {
  const { list, get } = await sheetFiles(bytes), part = list.find((s) => s.name === name)?.part; if (!part) no('이 시트에서는 정렬할 수 없습니다.');
  const rel = part.replace(/([^/]+)$/, '_rels/$1.rels'), files = await get((n) => n === part || n === rel || /^xl\/(sharedStrings\.xml|tables\/)/i.test(n)), xml = files.get(part), strings = files.get('xl/sharedStrings.xml') || '';
  const rich = new Set(); let i = 0; for (const m of strings.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) { if (/<(?:\w+:)?r>|<(?:\w+:)?rPr\b/.test(m[1] || '')) rich.add(i); i++; }
  const out = { styles: new Map(), rich: new Set(), rows: new Map(), cols: [], tables: [], filter: null, links: [] };
  for (const m of xml.matchAll(/<(?:\w+:)?col\b([^>]*)>/g)) { const a = attrs(m[1]); if (a.style) out.cols.push([a.min - 1, a.max - 1, Number(a.style)]); }
  for (const m of xml.matchAll(/<(?:\w+:)?row\b([^>]*)>/g)) { const a = attrs(m[1]); if (a.s && a.customFormat === '1') out.rows.set(a.r - 1, Number(a.s)); }
  for (const m of xml.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) { const a = attrs(m[1]); if (!a.r) no('이 시트에서는 정렬할 수 없습니다.'); if (a.s != null) out.styles.set(a.r, Number(a.s)); if ((a.t === 's' && rich.has(Number(/<(?:\w+:)?v>(\d+)</.exec(m[2] || '')?.[1]))) || (a.t === 'inlineStr' && /<(?:\w+:)?rPr\b/.test(m[2] || ''))) out.rich.add(a.r); }
  out.filter = parseRef(/<(?:\w+:)?autoFilter\b([^>]*)>/.exec(xml) ? attrs(/<(?:\w+:)?autoFilter\b([^>]*)>/.exec(xml)[1]).ref : '');
  for (const m of xml.matchAll(/<(?:\w+:)?hyperlink\b([^>]*)>/g)) { const r = parseRef(attrs(m[1]).ref); if (r) out.links.push(r); }
  for (const m of (files.get(rel) || '').matchAll(/Target="[^"]*?(tables\/[^"/]+)"/g)) { const t = [...files].find(([n]) => n.toLowerCase() === `xl/${m[1]}`.toLowerCase())?.[1], a = t && attrs(/<(?:\w+:)?table\b([^>]*)>/.exec(t)?.[1]), r = a && parseRef(a.ref); if (r) out.tables.push({ ...r, r1: r.r1 + Number(a.headerRowCount ?? 1), r2: r.r2 - Number(a.totalsRowCount || 0), all: r }); }
  return out;
}
/** 줄도 열도 모양이 없으면 undefined(없음과 0번은 엔진에서 다르다) */
const styleAt = (p, r, c) => p.styles.get(cellName(r, c)) ?? p.rows.get(r) ?? p.cols.find(([a, b]) => c >= a && c <= b)?.[2];
const meet = (a, b) => a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1;

/** 정렬해도 되는지 본다. 안 되면 까닭을 던진다 */
export function check(sheet, a, info) {
  if (a.r2 <= a.r1) no('정렬할 줄이 두 줄 이상이어야 합니다.');
  if (sheet.merges.some(([r1, c1, r2, c2]) => meet(a, { r1, c1, r2, c2 }))) no('합친 칸이 있는 곳은 정렬할 수 없습니다.');
  if (sheet.raw.hideRows.some((r) => r >= a.r1 && r <= a.r2)) no('숨긴 줄이 있는 곳은 정렬할 수 없습니다.');
  for (const k of sheet.notes.keys()) { const [r, c] = k.split(',').map(Number); if (meet(a, { r1: r, c1: c, r2: r, c2: c })) no('메모가 있는 곳은 정렬할 수 없습니다.'); }
  if (info.links.some((l) => meet(a, l))) no('링크가 걸린 칸이 있는 곳은 정렬할 수 없습니다.');
  for (const t of info.tables) if (meet(a, t.all) && !(a.r1 >= t.r1 && a.r2 <= t.r2 && a.c1 >= t.all.c1 && a.c2 <= t.all.c2)) no('엑셀 표의 일부와 표 밖을 함께 정렬할 수 없습니다.');
  for (const n of info.rich) if (meet(a, parseRef(n))) no(`${n} 칸은 일부 글자만 모양이 달라, 정렬하면 그 모양이 사라집니다.`);
}
/** 새 차례 → 엔진에 시킬 칸 넣기들. at: 시트, rows: 새 차례의 줄 번호들 */
export function moves(sheet, a, rows, info, at) {
  const ops = [], value = (x) => (!full(x) || (x.f && x.kind === 't' && x.t === '') ? { kind: 'empty' } : x.kind === 'n' ? { kind: 'number', value: x.v } : x.kind === 'b' ? { kind: 'bool', value: x.t.toUpperCase() === 'TRUE' } : x.kind === 'e' ? { kind: 'error', value: x.t } : { kind: 'text', value: x.t });
  rows.forEach((from, i) => {
    const to = a.r1 + i;
    for (let c = a.c1; c <= a.c2; c++) {
      const x = sheet.cell(from, c), cell = { value: value(x), style: styleAt(info, from, c) };
      if (x?.f) { cell.formula = shiftRow(x.f.replace(/^=/, ''), from, to, a); if (cell.formula == null) no(`${cellName(from, c)} 칸의 식이 다른 줄의 값을 써서 정렬할 수 없습니다. 그 줄을 빼고 고르십시오.`); }
      if (from !== to && (full(x) || full(sheet.cell(to, c)) || cell.style !== styleAt(info, to, c))) ops.push({ type: 'setCell', sheet: at, at: { row: to, col: c }, cell });
    }
  });
  return ops;
}

// ---- 찾아 바꾸기 ----
/** 바꾼 뒤에도 글이어야 할 글 앞에 '를 붙인다(007이 7이 되지 않게) */
const asText = (t) => (/^\s*[-+=@'\d.,₩$%(#]/.test(t) || /^(true|false)$/i.test(t.trim()) || koreanEntry(t) ? `'${t}` : t);
/** 한 글에서 바꾼 글 | null(없음). whole: 칸의 글이 모두 같을 때만, exact: 대소문자를 가림 */
export function swap(text, word, to, { whole = false, exact = false } = {}) {
  const [a, b] = exact ? [text, word] : [text.toLowerCase(), word.toLowerCase()]; if (!word || a.length !== text.length || b.length !== word.length) return null;
  if (whole) return a === b ? to : null; let out = '', at = 0, n = 0; for (let i = a.indexOf(b); i >= 0; i = a.indexOf(b, at)) { out += text.slice(at, i) + to; at = i + b.length; n++; } return n ? out + text.slice(at) : null;
}
/** 고칠 칸들 → { cells: [[줄, 칸, 친 글]], formulas: 건너뛴 식, others: 화면의 글과 든 값이 달라 물어봐야 하는 칸 [[줄, 칸]] } */
export function swaps(sheet, area, word, to, how = {}) {
  const cells = [], others = []; let formulas = 0;
  for (const [r, c] of sheet.used(area)) {
    const x = sheet.cell(r, c); if (x.f) { if (swap(x.t, word, to, how) != null) formulas++; continue; }
    if (x.kind === 't') { const t = swap(x.t, word, to, how); if (t != null && t !== x.t) cells.push([r, c, t === '' ? '' : asText(t)]); } else if (x.kind === 'n' && x.g) { const t = swap(String(x.v), word, to, how); if (t != null && t !== String(x.v)) cells.push([r, c, t]); } else if (x.kind === 'n') others.push([r, c]);
  }
  cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]); return { cells, formulas, others };
}
