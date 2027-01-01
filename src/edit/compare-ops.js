// 두 한글 문서의 글을 견준다. 화면 없이 셈만 한다.
import { walk } from './find-ops.js';
import { at } from './doc-ops.js';

/** 문서의 문단들 → [{ p, text, where: '본문' | '표' | '글상자' }]. 앞뒤 빈칸만 다른 문단은 같은 문단으로 보지 않는다 */
export function paragraphs(ops, looks = false) {
  const out = [], seen = new Set();
  for (const { p, cell } of walk(ops)) {
    const x = { p, text: ops.text(p), where: p.cell ? (cell ? '표' : '글상자') : '본문' };
    if (looks) {
      x.look = lookOf(ops, p, x.text.length);
      // 표의 첫 칸에 표 크기를 적어 둔다
      const id = cell && JSON.stringify([p.sec, p.cell.ppi, p.cell.path.slice(0, -1), p.cell.path.at(-1).controlIndex]);
      if (cell && !seen.has(id)) { seen.add(id); const d = ops.tableDims(p); if (d) x.table = `${d.rowCount}줄 ${d.colCount}칸`; }
    }
    out.push(x);
  }
  return out;
}

// ---------------- 서식 견주기 ----------------
const pt = (v) => `${+((v || 0) / 100).toFixed(1)}pt`, yes = (v) => (v ? '있음' : '없음'), color = (v) => String(v || '#000000').toLowerCase(), clear = (v) => (!v || /^#f{6}$/i.test(v) || v === 'none' ? '없음' : color(v));
const CHAR = [['글꼴', (c) => c.fontFamily || ''], ['글자 크기', (c) => pt(c.fontSize)], ['진하게', (c) => yes(c.bold)], ['기울임', (c) => yes(c.italic)], ['밑줄', (c) => yes(c.underline)], ['취소선', (c) => yes(c.strikethrough)], ['글자 색', (c) => color(c.textColor)], ['음영 색', (c) => clear(c.shadeColor)], ['첨자', (c) => (c.superscript ? '위' : c.subscript ? '아래' : '없음')], ['장평', (c) => `${c.ratios?.[0] ?? 100}%`], ['자간', (c) => `${c.spacings?.[0] ?? 0}%`]];
const ALIGN = { justify: '양쪽', left: '왼쪽', center: '가운데', right: '오른쪽', distribute: '배분', split: '나눔' };
const PARA = [['정렬', (p) => ALIGN[p.alignment] || '양쪽'], ['왼쪽 여백', (p) => pt(p.marginLeft)], ['오른쪽 여백', (p) => pt(p.marginRight)], ['첫 줄', (p) => pt(p.indent)], ['문단 위', (p) => pt(p.spacingBefore)], ['문단 아래', (p) => pt(p.spacingAfter)], ['줄 간격', (p) => (p.lineSpacingType && p.lineSpacingType !== 'Percent' ? `${{ Fixed: '고정 값', SpaceOnly: '여백만', Minimum: '최소' }[p.lineSpacingType] || ''} ${pt(p.lineSpacing)}` : `${p.lineSpacing ?? 160}%`)]];
/** 문단의 모양: { para: [값…], runs: [[처음, 끝, [값…]]…] } */
function lookOf(ops, p, len) {
  const q = ops.paraProps(p) || {}, runs = [];
  if (len) for (const [s, e] of ops.sameRuns(at(p, p.para, 0), at(p, p.para, len))) {
    const c = ops.charProps(at(p, p.para, s)) || {}, v = CHAR.map(([, f]) => f(c)), last = runs.at(-1);
    if (last && String(last[2]) === String(v)) last[1] = e; else runs.push([s, e, v]);
  }
  return { para: PARA.map(([, f]) => f(q)), runs };
}
/** 글이 같은 두 문단에서 달라진 모양 → ['글자 크기 10pt → 12pt', …] */
export function lookDiff(a, b) {
  const out = [], note = (name, x, y) => { const t = `${name} ${x} → ${y}`; if (!out.includes(t)) out.push(t); };
  if (a.table !== b.table && a.table && b.table) note('표', a.table, b.table);
  if (!a.look || !b.look) return out;
  PARA.forEach(([n], i) => { if (a.look.para[i] !== b.look.para[i]) note(n, a.look.para[i], b.look.para[i]); });
  for (const [s, e, v] of a.look.runs) for (const [s2, e2, w] of b.look.runs) if (s < e2 && s2 < e) CHAR.forEach(([n], i) => { if (v[i] !== w[i]) note(n, v[i], w[i]); });
  return out;
}
/** 견준 줄 가운데 글이 같은 줄을 모양까지 본다. 달라졌으면 kind가 'look'이 된다 */
export function markLooks(rows) {
  for (const r of rows) if (r.kind === 'same' || r.kind === 'edit') { const what = r.kind === 'same' ? lookDiff(r.a, r.b) : lookDiff({ table: r.a.table }, { table: r.b.table }); if (what.length) { r.what = what; if (r.kind === 'same') r.kind = 'look'; } }
  return rows;
}

/** 마이어스 알고리즘으로 두 배열의 같은 짝을 찾는다 → [[i, j]…]. 다른 곳이 limit보다 많으면 null */
export function matches(a, b, same, limit = 4000) {
  const n = a.length, m = b.length, max = Math.min(n + m, limit), trace = [];
  let v = new Map([[1, 0]]);
  for (let d = 0; d <= max; d++) {
    const next = new Map(v);
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? v.get(k + 1) ?? 0 : (v.get(k - 1) ?? 0) + 1, y = x - k;
      while (x < n && y < m && same(a[x], b[y])) { x++; y++; }
      next.set(k, x);
      if (x >= n && y >= m) { trace.push(v); return back(trace, n, m); }
    }
    trace.push(v); v = next;
  }
  return null;
}
function back(trace, x, y) {
  const out = [];
  for (let d = trace.length - 1; d >= 0; d--) {
    const v = trace[d], k = x - y, pk = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const px = d ? v.get(pk) ?? 0 : 0, py = d ? px - pk : 0;
    while (x > px && y > py) out.push([--x, --y]);
    if (d) { x = px; y = py; }
  }
  return out.reverse();
}

/** 글을 낱말·빈칸·부호 단위로 */
const words = (s) => s.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) || [];
/** 한 문단 안에서 다른 곳 → { a: [[글, 다름?]…], b: […] } */
export function diffText(s, t) {
  const a = words(s), b = words(t), hit = matches(a, b, (x, y) => x === y, 1200);
  if (!hit) return { a: [[s, true]], b: [[t, true]] };
  const mark = (list, on) => { const out = []; list.forEach((w, i) => { const diff = !on.has(i), last = out.at(-1); if (last && last[1] === diff) last[0] += w; else out.push([w, diff]); }); return out; };
  return { a: mark(a, new Set(hit.map((h) => h[0]))), b: mark(b, new Set(hit.map((h) => h[1]))) };
}
/** 두 글이 얼마나 비슷한가(0~1). 두 글자씩 끊어 겹치는 만큼 */
export function likeness(s, t) {
  if (s === t) return 1;
  const cut = (x) => { const m = new Map(), y = x.replace(/\s+/g, ''); for (let i = 0; i < Math.max(1, y.length - 1); i++) { const g = y.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const a = cut(s), b = cut(t); let both = 0, all = 0;
  for (const [g, n] of a) { both += Math.min(n, b.get(g) || 0); all += n; }
  for (const n of b.values()) all += n;
  return all ? (2 * both) / all : 1;
}

/** 같은 번호의 셀인가(셀의 글은 통째로 바뀌어도 그 셀을 고친 것이다) */
const cellOf = (x) => x.p?.cell && x.where === '표' ? x.p.cell.path.map((s) => s.cellIndex).join('.') + ':' + x.p.para : null;
const sameCell = (x, y) => cellOf(x) !== null && cellOf(x) === cellOf(y);

/**
 * 두 문단 목록을 견준다.
 * → [{ kind: 'same' | 'edit' | 'del' | 'add', a, b, da, db }] — a·b는 문단(없으면 null), da·db는 고친 문단의 조각
 */
export function compareParagraphs(a, b) {
  const hit = matches(a, b, (x, y) => x.text === y.text) || [], rows = [];
  let i = 0, j = 0;
  const gap = (ei, ej) => {
    // 같은 문단 사이에 남은 것끼리 차례를 지키며 비슷한 것을 짝짓는다
    const A = a.slice(i, ei), B = b.slice(j, ej), n = A.length, m = B.length;
    if (n && m && n * m <= 40000) {
      const like = A.map((x) => B.map((y) => { if (!x.text.trim() || !y.text.trim()) return 0; const v = likeness(x.text, y.text); return v >= 0.35 ? v : sameCell(x, y) ? 0.3 : 0; }));
      const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
      for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) best[x][y] = Math.max(best[x + 1][y], best[x][y + 1], like[x][y] ? like[x][y] + best[x + 1][y + 1] : 0);
      for (let x = 0, y = 0; x < n || y < m;) {
        if (x < n && y < m && like[x][y] && best[x][y] === like[x][y] + best[x + 1][y + 1]) { const d = diffText(A[x].text, B[y].text); rows.push({ kind: 'edit', a: A[x++], b: B[y++], da: d.a, db: d.b }); }
        else if (x < n && (y >= m || best[x + 1][y] >= best[x][y + 1])) rows.push({ kind: 'del', a: A[x++], b: null });
        else rows.push({ kind: 'add', a: null, b: B[y++] });
      }
    } else { for (const x of A) rows.push({ kind: 'del', a: x, b: null }); for (const y of B) rows.push({ kind: 'add', a: null, b: y }); }
    i = ei; j = ej;
  };
  for (const [x, y] of hit) { gap(x, y); rows.push({ kind: 'same', a: a[x], b: b[y] }); i = x + 1; j = y + 1; }
  gap(a.length, b.length);
  // 빈 문단만 늘거나 준 것은 다른 곳으로 세지 않는다
  for (const r of rows) if ((r.kind === 'del' || r.kind === 'add') && !(r.a || r.b).text.trim()) r.blank = true;
  return rows;
}
export const countDiff = (rows) => { const n = { edit: 0, del: 0, add: 0, look: 0 }; for (const r of rows) if (r.kind !== 'same' && !r.blank) n[r.kind]++; return { ...n, all: n.edit + n.del + n.add + n.look }; };
