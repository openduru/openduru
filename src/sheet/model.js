// 엑셀 시트의 셈: 칸 찾기, 줄과 칸의 자리, 조건부 서식, 차트 값, 고른 곳의 합계. 화면(DOM)을 모른다.
export const colName = (c) => { let s = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
export const cellName = (r, c) => colName(c) + (r + 1);
const colAt = (s) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
/** '시트'!$A$1:$B$2 → { sheet, r1, c1, r2, c2 } | null */
export function parseRef(text) {
  const m = /^(?:(?:'((?:[^']|'')+)'|([^'!:]+))!)?\$?([A-Za-z]{1,3})\$?(\d{1,7})(?::\$?([A-Za-z]{1,3})\$?(\d{1,7}))?$/.exec(String(text || '').trim());
  if (!m) return null;
  const c1 = colAt(m[3]), r1 = m[4] - 1, c2 = m[5] ? colAt(m[5]) : c1, r2 = m[6] ? m[6] - 1 : r1;
  return { sheet: m[1]?.replace(/''/g, "'") ?? m[2] ?? null, r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
}

/** 엑셀의 '일반' 형식: most글자(점과 부호까지)를 넘으면 소수점 아래를 줄이고, 그래도 넘으면 1.2E+15 꼴로 */
export function general(v, most = 11) {
  const whole = String(v); if (whole.length <= most && !/e/i.test(whole)) return whole;
  const a = Math.abs(v), int = a >= 1 ? Math.floor(Math.log10(a) + 1e-12) + 1 : 1, sign = v < 0 ? 1 : 0;
  if (a !== 0 && (int + sign > most || a < 1e-9 || (a < 1e-4 && whole.length > most))) { const e = (n) => v.toExponential(n).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2').toUpperCase(); for (let n = 5; n > 0; n--) if (e(n).length <= most) return e(n); return e(0); }
  for (let n = Math.max(0, most - int - sign - 1); n >= 0; n--) { const s = v.toFixed(n), t = n ? s.replace(/\.?0+$/, '') : s; if (t.length <= most) return t === '-0' ? '0' : t; }
  return whole;
}

/** 엔진이 준 시트를 그리기 좋게 다듬는다 */
/** 엔진이 다 읽지 못한 시트가 하나라도 있나(숨긴 시트도 본다). 칸의 글 속 따옴표는 \\"로 적히므로 이 표시와 헷갈리지 않는다 */
export function cutShort(book) { for (const s of JSON.parse(book.sheets()).sheets) if (book.sheet(s.at)?.includes('"more":true')) return true; return false; }

export class Sheet {
  constructor(raw) {
    this.raw = raw; this.rows = new Map(); this.lastRow = -1; this.lastCol = -1;
    const put = (r, c, cell) => { let row = this.rows.get(r); if (!row) this.rows.set(r, row = new Map()); row.set(c, cell); if (r > this.lastRow) this.lastRow = r; if (c > this.lastCol) this.lastCol = c; };
    for (const [r, c, look] of raw.blanks) put(r, c, { t: '', look, kind: 't' });
    for (const [r, c, t, look, kind, x] of raw.cells) put(r, c, { t: x?.g && x.v != null && kind === 'n' ? general(x.v) : t, look, kind, ...(x || {}) });
    this.merges = raw.merges.filter(([a, b, c, d]) => c >= a && d >= b && (c > a || d > b));
    for (const [, , r2, c2] of this.merges) { if (r2 - this.lastRow < 5000) this.lastRow = Math.max(this.lastRow, r2); if (c2 - this.lastCol < 500) this.lastCol = Math.max(this.lastCol, c2); }
    for (const d of raw.draws) { const e = d.to || d.from; if (e) { this.lastRow = Math.max(this.lastRow, e[0] + (d.to ? 1 : 18)); this.lastCol = Math.max(this.lastCol, e[1] + (d.to ? 1 : 8)); } }
    this.rowLook = new Map(raw.rowLooks); this.colLook = new Map(raw.colLooks);
    this.notes = new Map(raw.notes.map(([r, c, text, who]) => [`${r},${c}`, { text, who }]));
    this.conds = null;
  }
  cell(r, c) { return this.rows.get(r)?.get(c) || null; }
  /** 고친 칸을 바꿔 넣는다. patch: 달라진 모양만(없앨 것은 null) */
  change(r, c, { t, patch, kind, v, f, g, k, p, q }) {
    const old = this.cell(r, c); let look = old?.look ?? null;
    if (patch) {
      const l = { ...this.look(r, c, old) }; for (const [n, x] of Object.entries(patch)) if (x == null) delete l[n]; else l[n] = x;
      this.looks ||= new Map(this.raw.looks.map((x, i) => [JSON.stringify(x), i])); const key = JSON.stringify(l); look = this.looks.get(key); if (look == null) { look = this.raw.looks.push(l) - 1; this.looks.set(key, look); }
    }
    let row = this.rows.get(r); this.conds = null;
    if (t === '' && look == null && !f) { row?.delete(c); return; }
    if (!row) this.rows.set(r, row = new Map()); row.set(c, { t: g && v != null && kind === 'n' ? general(v) : t, look, kind, ...(v != null ? { v } : {}), ...(f ? { f } : {}), ...(g ? { g } : {}), ...(k ? { k } : {}), ...(p ? { p } : {}), ...(q ? { q } : {}), ...(old?.l && t !== '' ? { l: old.l } : {}) });
    this.lastRow = Math.max(this.lastRow, r); this.lastCol = Math.max(this.lastCol, c);
  }
  merge(r, c) { return this.merges.find(([r1, c1, r2, c2]) => r >= r1 && r <= r2 && c >= c1 && c <= c2) || null; }
  /** 칸의 모양 번호: 칸 > 줄 > 열 > 시트 기본 */
  lookId(r, c, cell = this.cell(r, c)) { return cell?.look ?? this.rowLook.get(r) ?? this.colLook.get(c) ?? this.raw.base; }
  look(r, c, cell) { const id = this.lookId(r, c, cell); return id == null ? {} : this.raw.looks[id] || {}; }

  /** 조건부 서식으로 덧입힐 모양 { ink, fill, bold, bar } | null. 셈하지 못하는 규칙은 건너뛴다 */
  cond(r, c) {
    if (!this.raw.conds.length) return null;
    this.conds ||= this.#prepare();
    let out = null;
    for (const k of this.conds) {
      const [r1, c1, r2, c2] = k.at; if (r < r1 || r > r2 || c < c1 || c > c2) continue;
      const got = k.test(this.cell(r, c), r, c); if (!got) continue;
      out = { ...got, ...(out || {}) }; // 앞선 규칙이 이긴다
      if (k.stop) break;
    }
    return out;
  }
  get skipped() { this.conds ||= this.#prepare(); return this.raw.conds.length - this.conds.length; }
  /** 식으로 된 규칙이 있어 고치기 엔진에 물어야 하는지 */
  get asks() { this.conds ||= this.#prepare(); return this.byHits; }
  /** 고치기 엔진이 셈한 것: [[규칙의 차례, [줄, 칸, 줄, 칸, …] | null], …] */
  hits(list) {
    this.found = new Map(); for (const [order, l] of list) { if (!l) continue; const on = this.found.get(order) || new Set(); for (let i = 0; i < l.length; i += 2) on.add(l[i] * 16384 + l[i + 1]); this.found.set(order, on); }
    this.conds = null;
  }
  #numbers([r1, c1, r2, c2]) { const out = []; for (const [r, row] of this.rows) if (r >= r1 && r <= r2) for (const [c, x] of row) if (c >= c1 && c <= c2 && x.kind === 'n' && x.v != null) out.push(x.v); return out; }
  #value(text) { // 조건에 적힌 값: 수, "글", 칸 하나
    if (text == null) return undefined;
    const s = String(text).trim().replace(/^=/, ''); if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) return Number(s);
    const q = /^"((?:[^"]|"")*)"$/.exec(s); if (q) return q[1].replace(/""/g, '"');
    const ref = parseRef(s); if (ref && !ref.sheet && ref.r1 === ref.r2 && ref.c1 === ref.c2) { const x = this.cell(ref.r1, ref.c1); return x ? x.v ?? x.t : 0; }
    return undefined;
  }
  #prepare() {
    const list = this.raw.conds.map((c, i) => ({ ...c, i })).sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.i - b.i), out = [];
    this.byHits = false;
    for (const { at, rule, look, stop, order } of list) {
      if (!rule) continue;
      // 엔진은 바탕색이 없는 규칙에도 검정을 적어 준다. 모양이 따로 있으면 그것만 믿는다
      const wear = look || (rule.fill && rule.fill !== '#000000' ? { fill: rule.fill } : null), add = (test) => out.push({ at, stop, test });
      const byEngine = () => { this.byHits = true; const on = this.found?.get(order); if (on) add((x, r, c) => (on.has(r * 16384 + c) ? wear || {} : null)); };
      if (rule.k === 'formula') { byEngine(); continue; }
      if (rule.k === 'is') {
        const a = this.#value(rule.a), b = this.#value(rule.b); if (a === undefined || (/between|outside/.test(rule.op) && typeof b !== 'number')) { byEngine(); continue; } if (!wear) continue;
        add((x) => {
          const v = x ? (x.kind === 'n' ? x.v : x.t) : ''; if (typeof v !== typeof a || (v === '' && a !== '')) return rule.op === '<>' && v !== '' ? wear : null;
          const same = typeof v === 'string' ? v.toLowerCase() === a.toLowerCase() : v === a;
          return { '=': same, '<>': !same, '>': v > a, '<': v < a, '>=': v >= a, '<=': v <= a, between: v >= Math.min(a, b) && v <= Math.max(a, b), outside: v < Math.min(a, b) || v > Math.max(a, b) }[rule.op] ? wear : null;
        });
        continue;
      }
      if (rule.k === 'twice') { if (!wear) continue; const n = new Map(); for (const [r, row] of this.rows) if (r >= at[0] && r <= at[2]) for (const [c, x] of row) if (c >= at[1] && c <= at[3] && x.t !== '') { const k = x.t.toLowerCase(); n.set(k, (n.get(k) || 0) + 1); } add((x) => (x && x.t !== '' && (n.get(x.t.toLowerCase()) > 1) !== rule.unique ? wear : null)); continue; }
      const nums = this.#numbers(at).sort((a, b) => a - b), num = (f) => add((x) => (x?.kind === 'n' && x.v != null ? f(x.v) : null)); if (!nums.length) { if (['scale', 'bar', 'top', 'average'].includes(rule.k)) add(() => null); continue; }
      const lo = nums[0], hi = nums.at(-1);
      if (rule.k === 'scale') { const mid = pick(nums, 0.5), c = rule.colors.map(rgb); num((v) => ({ fill: hexOf(c.length === 2 ? mix(c[0], c[1], hi > lo ? (v - lo) / (hi - lo) : 0) : v <= mid ? mix(c[0], c[1], mid > lo ? (v - lo) / (mid - lo) : 1) : mix(c[1], c[2], hi > mid ? (v - mid) / (hi - mid) : 0)) })); }
      if (rule.k === 'bar') { const low = Math.min(0, lo), top = Math.max(0, hi); num((v) => ({ bar: { from: top > low ? (Math.min(0, v) - low) / (top - low) : 0, to: top > low ? (Math.max(0, v) - low) / (top - low) : 0, color: rule.fill } })); }
      if (rule.k === 'top' && wear) { const n = Math.max(1, rule.percent ? Math.floor(nums.length * rule.n / 100) : rule.n), edge = rule.bottom ? nums[Math.min(nums.length, n) - 1] : nums[Math.max(0, nums.length - n)]; num((v) => ((rule.bottom ? v <= edge : v >= edge) ? wear : null)); }
      if (rule.k === 'average' && wear) { const mean = nums.reduce((a, b) => a + b, 0) / nums.length; num((v) => ((rule.below ? v < mean : v > mean) ? wear : null)); }
    }
    return out;
  }

  /** 숨은 줄들 */
  get hidden() { return this.hides ||= new Set(this.raw.hideRows); }
  /** 고른 곳의 값들: { count(빈칸 아닌 칸), nums, sum } */
  sum({ r1, c1, r2, c2 }) {
    let count = 0, nums = 0, sum = 0;
    const each = (r, row) => { for (const [c, x] of row) if (c >= c1 && c <= c2 && x.t !== '' && !this.hidden.has(r)) { count++; if (x.kind === 'n' && x.v != null) { nums++; sum += x.v; } } };
    if (r2 - r1 < this.rows.size) for (let r = r1; r <= r2; r++) { const row = this.rows.get(r); if (row) each(r, row); } else for (const [r, row] of this.rows) if (r >= r1 && r <= r2) each(r, row);
    return { count, nums, sum };
  }
  /** 내용이 든 칸들 [[줄, 칸], …]. 빈 글로 보이는 수식도 내용이다 */
  used({ r1, c1, r2, c2 }) { const out = []; for (const [r, row] of this.rows) if (r >= r1 && r <= r2) for (const [c, x] of row) if (c >= c1 && c <= c2 && (x.t !== '' || x.f)) out.push([r, c]); return out; }
  /** 붙여 넣을 수 있는 글(탭으로 나눔). 숨긴 줄과 칸은 뺀다 */
  text({ r1, c1, r2, c2 }, hidden = { rows: new Set(), cols: new Set() }) {
    const out = [], q = (t) => (/[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
    for (let r = r1; r <= Math.min(r2, this.lastRow); r++) { if (hidden.rows.has(r)) continue; const row = []; for (let c = c1; c <= Math.min(c2, this.lastCol); c++) if (!hidden.cols.has(c)) row.push(q(this.cell(r, c)?.t ?? '')); out.push(row.join('\t')); }
    return out.join('\n');
  }
  /** 글이 든 칸을 차례로 찾는다. from 다음부터 돌아 [r, c] | null */
  find(word, [r0, c0] = [0, -1], back = false) {
    const w = word.trim().toLowerCase(); if (!w) return null;
    const all = []; for (const [r, row] of this.rows) for (const [c, x] of row) if (x.t.toLowerCase().includes(w)) all.push([r, c]);
    if (!all.length) return null;
    all.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const after = (p) => p[0] > r0 || (p[0] === r0 && p[1] > c0), before = (p) => p[0] < r0 || (p[0] === r0 && p[1] < c0);
    const hit = back ? all.findLast(before) || all.at(-1) : all.find(after) || all[0];
    return Object.assign([...hit], { at: all.indexOf(hit) + 1, of: all.length });
  }
}

const pick = (a, p) => { const k = (a.length - 1) * p, i = Math.floor(k); return a[i] + ((a[i + 1] ?? a[i]) - a[i]) * (k - i); };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), hexOf = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`, mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * Math.min(1, Math.max(0, k)));

/** 한 방향(줄 또는 칸)의 크기와 자리. size(i) → px, 숨기면 0 */
export class Axis {
  constructor(n, size) { this.n = n; this.at = new Float64Array(n + 1); for (let i = 0; i < n; i++) this.at[i + 1] = this.at[i] + size(i); }
  /** 몇 개의 크기를 바꾼다. sizes: Map(번호 → px), n: 늘어난 개수, more(i): 늘어난 것의 크기 */
  resize(sizes, n = this.n, more = () => 0) { const at = new Float64Array(n + 1); for (let i = 0; i < n; i++) at[i + 1] = at[i] + (sizes.get(i) ?? (i < this.n ? this.size(i) : more(i))); this.at = at; this.n = n; }
  get total() { return this.at[this.n]; }
  size(i) { return i < this.n ? this.at[i + 1] - this.at[i] : 0; }
  /** 자리(px)에 있는 번호. 숨긴 것은 건너뛴다 */
  hit(px) { let a = 0, b = this.n - 1; if (px >= this.total) return b; while (a < b) { const m = (a + b + 1) >> 1; if (this.at[m] <= px) a = m; else b = m - 1; } while (a < this.n - 1 && this.size(a) === 0) a++; return a; }
}

/** 차트가 쓰는 값. 엑셀처럼 칸의 값이 먼저다(차트에 저장된 값은 칸을 고친 뒤에 옛것으로 남는다). 시트를 읽지 못할 때만 저장된 값을 쓴다. sheetOf(이름) → Sheet | null */
export function chartData(chart, draw, sheetOf) {
  const kept = (pts, text) => { if (!pts?.length) return null; const out = []; for (const [i, v] of pts) if (i < 5000) out[i] = text ? v : v === '' || isNaN(v) ? null : Number(v); return Array.from(out, (v) => v ?? (text ? '' : null)); };
  return chart.series.map((s, i) => {
    const k = draw?.series?.[i] || {}, old = kept(k.vals), at = parseRef(s.vals), across = !!at && at.r1 === at.r2 && at.c2 > at.c1, count = at ? (at.r2 - at.r1 + 1) * (at.c2 - at.c1 + 1) : 0;
    /** 값이 놓인 쪽으로 하나씩: [[칸, …], …]. 이름이 두 단이면 한 묶음에 여러 칸이 든다. 엑셀처럼 숨긴 줄과 열은 뺀다(차트에 숨긴 것까지 든 때는 넣는다) */
    const lines = (ref) => {
      const r = parseRef(ref), m = r && sheetOf(r.sheet); if (!m) return null;
      const span = (a, b, most, hide) => { const gone = new Set(old?.length === count ? [] : hide), out = []; for (let n = a; n <= Math.min(b, a + most); n++) if (!gone.has(n)) out.push(n); return out; };
      const ys = span(r.r1, r.r2, 5000, m.raw.hideRows), xs = span(r.c1, r.c2, 500, m.raw.hideCols), side = r.r2 > r.r1 && r.c2 > r.c1 ? across : r.c2 > r.c1;
      return side ? xs.map((x) => ys.map((y) => m.cell(y, x))) : ys.map((y) => xs.map((x) => m.cell(y, x)));
    };
    const read = (ref, text) => lines(ref)?.map((c) => (text ? c.map((v) => v?.t ?? '').filter((t, n) => t || !n).join(' ').trim() : c.at(-1)?.kind === 'n' ? c.at(-1).v : null)) || null;
    const get = (pts, ref, text) => (ref && read(ref, text)) || kept(pts, text) || null, vals = get(k.vals, s.vals) || [];
    return { name: get(k.name, s.name, true)?.[0] || (s.name && !parseRef(s.name) ? s.name : `계열 ${i + 1}`), cats: get(k.cats, s.cats, true) || vals.map((_, n) => String(n + 1)), xs: get(k.cats, s.cats), vals };
  });
}
/** 눈금: [아래, 위, 간격] */
export function ticks(lo, hi, want = 5) {
  if (!(hi > lo)) { hi = lo + 1; } const raw = (hi - lo) / want, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw * 0.999);
  return [Math.floor(lo / step + 1e-9) * step, Math.ceil(hi / step - 1e-9) * step, step];
}
