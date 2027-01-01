// 시트를 캔버스에 그린다. 보이는 칸만 그리므로 줄이 많아도 느려지지 않는다.
import { Axis, chartData, colName, general } from './model.js';
import { drawChart } from './chart.js';
import { lineHigh, lineSeat, plainChars, printSize, printWidth } from './print-size.js';

const PT = 96 / 72;
/** 본디 글꼴의 숫자 폭(px). 엑셀의 칸 폭은 이 폭의 몇 배인지로 적혀 있다 */
const DIGIT = { 'calibri|11': 7, '맑은 고딕|11': 8, 'malgun gothic|11': 8, '돋움|11': 8, '굴림|11': 8, 'arial|10': 7, '맑은 고딕|10': 7, '굴림|10': 7, '돋움|10': 7 };
const family = (n) => `"${(n || '맑은 고딕').replace(/["\\]/g, '')}", "맑은 고딕", "Malgun Gothic", Pretendard, sans-serif`;
export const fontOf = (l, k = 1) => `${l.italic ? 'italic ' : ''}${l.bold ? 'bold ' : ''}${((l.script ? 0.65 : 1) * (l.size || 11) * PT * k).toFixed(2)}px ${family(l.font)}`;
const lineH = (l) => lineHigh(l.font, l.size || 11);
const BLANK = {};
/** 줄을 나누는 조각: 빈칸, 영문 낱말, 한글·한자 한 글자(뒤따르는 문장 부호와 함께) */
const PIECE = /\s+|[^\s\u1100-\uffff]+|[\u1100-\uffff][.,!?:;)\]}%'"\u2019\u201d\u2026\u3001\u3002\u300d\u300f\uff0c\uff09]*/g;
/** 점선 테두리의 그린 길이와 띄운 길이(px). 정품 엑셀이 만든 PDF에서 쟀다 */
const DASH = { hair: [1, 1], dotted: [2, 2], dashed: [3, 1], dashDot: [9, 3, 3, 3], dashDotDot: [9, 3, 3, 3, 3, 3], mediumDashed: [9, 3], slantDashDot: [11, 1, 5, 1] };
/** 조건부 서식이 바꾸는 글자 모양과 테두리 */
const some = (names) => (c) => Object.fromEntries(names.filter((n) => c[n] != null).map((n) => [n, c[n]])), lettersOf = some(['ink', 'bold', 'italic', 'under', 'strike']), edgesOf = some(['bl', 'br', 'bt', 'bb']);

export class Painter {
  /** print: 인쇄할 때의 칸 너비와 줄 높이로 잡는다 */
  constructor(sheet, sheetOf, g, print = false) {
    this.s = sheet; this.sheetOf = sheetOf; this.widths = new Map(); const raw = sheet.raw, base = raw.looks[raw.base] || {};
    g.font = fontOf(base); this.mdw = DIGIT[`${(base.font || '').toLowerCase()}|${base.size || 11}`] || Math.max(5, Math.round(Math.max(...'0123456789'.split('').map((c) => g.measureText(c).width)))); this.step = Math.round(g.measureText(' ').width * 3); /* 들여쓰기 한 칸은 기본 글꼴의 빈칸 세 개 */
    // 화면을 채우고 조금 더 내려갈 만큼 빈 줄과 칸을 붙인다
    const cols = Math.min(16384, Math.max(26, sheet.lastCol + 6)), rows = Math.min(1048576, Math.max(60, sheet.lastRow + 30)), hc = new Set(raw.hideCols), hr = new Set(raw.hideRows); this.hidden = { rows: hr, cols: hc };
    const base0 = raw.widthBase ?? 8, defW = raw.width != null ? Math.round(raw.width * this.mdw) : Math.ceil((base0 * this.mdw + 5) / 8) * 8, defH = Math.round((raw.height || (/calibri/i.test(base.font || '') ? 15 : 16.5)) * PT), auto = new Set(raw.autoRows);
    const em = () => { g.font = fontOf({ ...base, size: 750 }); return Math.max(...'0123456789'.split('').map((c) => g.measureText(c).width)) / 1000; }, out = print ? printSize(base.font, base.size || 11, em, raw.height || 16.5) : null, plain = out && (raw.width ?? plainChars(base.font, base.size || 11, em, base0, raw.height || 16.5));
    this.cols = new Axis(cols, (c) => (hc.has(c) ? 0 : raw.widthsPt[c] != null ? Math.round(raw.widthsPt[c] * PT) : out ? printWidth(raw.widths[c] ?? plain, out.digit) : raw.widths[c] != null ? Math.round(raw.widths[c] * this.mdw) : defW));
    const need = (r) => { // 높이가 적히지 않은 줄은 엑셀처럼 글에 맞춘다
      let h = defH; const row = sheet.rows.get(r); if (!row) return h;
      for (const [c, x] of row) { if (!x.t) continue; const l = sheet.look(r, c, x); if ((l.size || 11) <= (base.size || 11) && !(l.wrap || x.t.includes('\n')) && !l.turn) continue; if (sheet.merge(r, c)) continue; h = Math.max(h, Math.round(this.lines(g, x.t, l, this.cols.size(c) - 6).length * lineH(l))); }
      return Math.min(h, 546);
    };
    const own = rows < 60000, height = (r) => (hr.has(r) ? 0 : raw.heights[r] != null && !(auto.has(r) && raw.heights[r] <= 0) ? Math.round(raw.heights[r] * PT) : own ? need(r) : defH); this.rows = new Axis(rows, !out ? height : (r) => (hr.has(r) ? 0 : out.row(raw.heights[r] > 0 ? raw.heights[r] : (own && need(r) !== defH ? need(r) / PT : raw.height || defH / PT))));
    this.kin = { g, need, defW, defH, auto };
    const [fr, fc] = raw.freeze || [0, 0]; this.freeze = [Math.min(fr, rows), Math.min(fc, cols)]; this.pics = new Map();
  }
  /**
   * 칸을 고친 뒤: 줄 높이를 글에 맞추고 시트가 길어졌으면 빈 줄을 잇는다. list: [[줄, 칸]], fit: 친 날짜·수가 들어가게 칸도 넓힐지
   * → 파일에도 적어야 할 것 { rows: 높이를 풀어 줄 줄, cols: [[칸, 너비]] }
   */
  touch(list, fit = false) {
    const { g, need, defW, defH, auto } = this.kin, s = this.s, raw = s.raw, tall = new Map(), wide = new Map(), out = { rows: [], cols: [] }; this.widths.clear();
    if (fit) for (const [r, c] of list) { // 엑셀은 손대지 않은 칸 폭을 친 날짜에 맞춰 넓힌다(일반 형식의 수는 줄여 보인다)
      const x = s.cell(r, c); if (x?.kind !== 'n' || x.g || raw.widths[c] != null || raw.widthsPt[c] != null || s.merge(r, c)) continue;
      g.font = fontOf(s.look(r, c, x)); const w = Math.ceil(g.measureText(x.t).width) + 9; if (w > (wide.get(c) ?? this.cols.size(c)) && this.cols.size(c)) wide.set(c, w);
    }
    for (const [c, w] of wide) { raw.widths[c] = w / this.mdw; out.cols.push([c, raw.widths[c]]); }
    if (wide.size || s.lastCol + 6 > this.cols.n) this.cols.resize(wide, Math.min(16384, Math.max(this.cols.n, s.lastCol + 6)), () => defW);
    for (const r of new Set(list.map((x) => x[0]))) {
      if (this.hidden.rows.has(r)) continue; const h = need(r), was = this.rows.size(r);
      if (raw.heights[r] != null) { if (!auto.has(r) || h <= was + 1) continue; delete raw.heights[r]; out.rows.push(r); } // 엑셀이 맞춰 둔 높이만 푼다. 손으로 정한 높이는 그대로
      if (h !== was) tall.set(r, h);
    }
    if (tall.size || s.lastRow + 30 > this.rows.n) this.rows.resize(tall, Math.min(1048576, Math.max(this.rows.n, s.lastRow + 30)), (r) => tall.get(r) ?? defH);
    return out;
  }
  /** 칸 폭에 맞춰 줄을 나눈다(배율 1 기준) */
  lines(g, text, l, width) {
    const out = []; g.font = fontOf(l);
    for (const p of text.split('\n')) {
      if (!l.wrap || g.measureText(p).width <= width) { out.push(p); continue; }
      let now = ''; const words = p.match(PIECE) || []; // 엑셀은 한글과 한자를 글자 사이 어디서나 나눈다
      for (const w of words) {
        if (!now || !w.trim() || g.measureText(now + w).width <= width) now += w; else { out.push(now.trimEnd()); now = w.trimStart(); }
        while (now.length > 1 && g.measureText(now).width > width) { let n = now.length; while (n > 1 && g.measureText(now.slice(0, n)).width > width) n--; out.push(now.slice(0, n)); now = now.slice(n); }
      }
      out.push(now.trimEnd());
    }
    return out;
  }
  /** 개체의 자리(배율 1, 시트 왼쪽 위 기준) */
  place(d) {
    const E = 9525, at = (cell, off) => cell && [this.cols.at[Math.min(cell[1], this.cols.n)] + Math.min((off?.[0] || 0) / E, Math.max(0, this.cols.size(cell[1]))), this.rows.at[Math.min(cell[0], this.rows.n)] + Math.min((off?.[1] || 0) / E, Math.max(0, this.rows.size(cell[0])))];
    const a = at(d.from, d.fromOff) || [0, 0], b = d.size ? [a[0] + d.size[0] / E, a[1] + d.size[1] / E] : at(d.to, d.toOff); return b && b[0] > a[0] && b[1] > a[1] ? [a[0], a[1], b[0] - a[0], b[1] - a[1]] : null;
  }

  /** view: { w, h(css px), k 배율, dpr, x, y(굴린 자리, 배율 1), pick, heads } */
  paint(g, v) {
    const { w, h, k, dpr } = v, [fr, fc] = this.freeze, H = v.heads ? 22 : 0, W = v.heads ? Math.max(34, String(this.rows.n).length * 8 + 12) : 0; this.head = [W, H];
    const fx = this.cols.at[fc] * k, fy = this.rows.at[fr] * k; this.v = v; this.knob = null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    // 고정한 줄과 칸이 있으면 네 조각으로 나눠 그린다
    const parts = [[W + fx, H + fy, w, h, v.x, v.y, true, true]]; if (fc) parts.push([W, H + fy, W + fx, h, 0, v.y, false, true]); if (fr) parts.push([W + fx, H, w, H + fy, v.x, 0, true, false]); if (fr && fc) parts.push([W, H, W + fx, H + fy, 0, 0, false, false]);
    for (const [x1, y1, x2, y2, sx, sy, mx, my] of parts) { if (x2 <= x1 || y2 <= y1) continue; g.save(); g.beginPath(); g.rect(x1, y1, Math.min(x2, w) - x1, Math.min(y2, h) - y1); g.clip(); this.#part(g, W - (mx ? sx * k : 0), H - (my ? sy * k : 0), x1, y1, Math.min(x2, w), Math.min(y2, h)); g.restore(); }
    g.lineWidth = 1; g.strokeStyle = '#7f7f7f'; if (fc && W + fx < w) { g.beginPath(); g.moveTo(Math.round(W + fx) - 0.5, H); g.lineTo(Math.round(W + fx) - 0.5, h); g.stroke(); } if (fr && H + fy < h) { g.beginPath(); g.moveTo(W, Math.round(H + fy) - 0.5); g.lineTo(w, Math.round(H + fy) - 0.5); g.stroke(); }
    if (v.heads) this.#heads(g, W, H);
  }
  /** 인쇄: 시트의 한 조각 [x1, y1, x2, y2](px, 배율 1)을 캔버스의 at(기기 px)에 q배로 그린다 → 그린 글 [{ s, x, y, w, size, a }] (조각의 왼쪽 위가 원점) */
  area(g, q, at, [x1, y1, x2, y2], lines) {
    const old = this.v, w = x2 - x1, h = y2 - y1, near = 1 / q; this.v = { k: 1, dpr: q, print: true, lines }; this.words = [];
    g.save(); g.setTransform(q, 0, 0, q, at[0], at[1]); g.beginPath(); g.rect(-near, -near, w + near + 1.5, h + near + 1.5); g.clip(); // 왼쪽과 위 테두리가 걸치는 한 점까지
    try { this.#part(g, -x1, -y1, 0, 0, w - 0.01, h - 0.01); return this.words.filter((t) => t.x < w && t.x + t.w > 0 && t.y > 0 && t.y < h + t.size); } finally { g.restore(); this.v = old; this.words = null; }
  }
  /** 이 시트의 그림을 모두 읽을 때까지 기다린다 */
  async pictures() { for (const d of this.s.raw.draws) if (d.kind === 'image' && !this.pics.has(d.at)) { this.pics.set(d.at, null); this.needPicture?.(d.at); } await Promise.all(this.loading?.values() || []); }
  /** 시트 자리(배율 1) → 화면 px */
  toScreen(c, r) { const { k, x, y } = this.v, [W, H] = this.head, [fr, fc] = this.freeze; return [W + (this.cols.at[c] - (c >= fc ? x : 0)) * k, H + (this.rows.at[r] - (r >= fr ? y : 0)) * k]; }
  /** 필터 단추 자리 [x, y, 크기](칸의 오른쪽 아래) */
  #mark(x, y, w, h) { const s = Math.min(17 * this.v.k, w - 2, h - 2); return s < 6 ? null : [x + w - s - 1, y + h - s - 1, s]; }
  /** 화면의 이 자리에 있는 필터 단추의 칸 | null. near: 손가락이면 넓게 */
  filterAt(px, py, near = 0) {
    const f = this.v?.filter; if (!f || px < this.head[0] || py < this.head[1]) return null; const [r, c] = this.cellAt(px, py), [r1, c1, , c2] = f.at; if (r !== r1 || c < c1 || c > c2) return null;
    const [x, y] = this.toScreen(c, r), m = this.#mark(x, y, this.cols.size(c) * this.v.k, this.rows.size(r) * this.v.k); return m && px >= m[0] - near && py >= m[1] - near ? c : null;
  }
  cellAt(px, py) {
    const { k, x, y } = this.v, [W, H] = this.head, [fr, fc] = this.freeze; let sx = (px - W) / k, sy = (py - H) / k;
    if (sx >= this.cols.at[fc]) sx += x; if (sy >= this.rows.at[fr]) sy += y; return [this.rows.hit(Math.max(0, sy)), this.cols.hit(Math.max(0, sx))];
  }
  #part(g, ox, oy, x1, y1, x2, y2) { // ox·oy: 시트 (0,0)이 놓인 화면 자리
    const { k, dpr } = this.v, s = this.s, raw = s.raw, C = this.cols, R = this.rows, X = (c) => ox + C.at[c] * k, Y = (r) => oy + R.at[r] * k, snap = (n) => Math.round(n * dpr) / dpr;
    const c1 = C.hit(Math.max(0, (x1 - ox) / k)), c2 = C.hit(Math.max(0, (x2 - ox) / k)), r1 = R.hit(Math.max(0, (y1 - oy) / k)), r2 = R.hit(Math.max(0, (y2 - oy) / k));
    const merges = s.merges.filter(([a, b, c, d]) => a <= r2 && c >= r1 && b <= c2 && d >= c1), under = new Map(); for (const m of merges) for (let r = Math.max(m[0], r1); r <= Math.min(m[2], r2); r++) for (let c = Math.max(m[1], c1); c <= Math.min(m[3], c2); c++) under.set(r * 16384 + c, m);
    const boxes = [], plain = []; // 그릴 칸들: { r, c, x, y, w, h, cell, look }
    for (let r = r1; r <= r2; r++) { if (!R.size(r)) continue; for (let c = c1; c <= c2; c++) { if (!C.size(c) || under.has(r * 16384 + c)) continue; const cell = s.cell(r, c), id = s.lookId(r, c, cell); if (id == null && !cell) continue; plain.push({ r, c, x: X(c), y: Y(r), w: C.size(c) * k, h: R.size(r) * k, cell, look: raw.looks[id] || BLANK }); } }
    for (const m of merges) { const cell = s.cell(m[0], m[1]), x = X(m[1]), y = Y(m[0]); boxes.push({ r: m[0], c: m[1], x, y, w: X(m[3] + 1) - x, h: Y(m[2] + 1) - y, cell, look: s.look(m[0], m[1], cell), m }); }
    const all = plain.concat(boxes);
    if (this.v.lines ?? raw.lines) { // 눈금선
      g.strokeStyle = '#d4d4d4'; g.lineWidth = 1 / dpr; g.beginPath(); const endX = Math.min(x2, X(C.n)), endY = Math.min(y2, Y(R.n));
      for (let c = c1; c <= c2 + 1 && c <= C.n; c++) { const x = snap(X(c)) - 0.5 / dpr; g.moveTo(x, y1); g.lineTo(x, endY); } for (let r = r1; r <= r2 + 1 && r <= R.n; r++) { const y = snap(Y(r)) - 0.5 / dpr; g.moveTo(x1, y); g.lineTo(endX, y); } g.stroke();
      g.fillStyle = '#fff'; for (const b of boxes) g.fillRect(snap(b.x), snap(b.y), snap(b.x + b.w) - snap(b.x) - 1 / dpr, snap(b.y + b.h) - snap(b.y) - 1 / dpr);
    }
    for (const b of all) {
      b.cond = s.cond(b.r, b.c); const fill = b.cond?.fill || b.look.fill || (b.look.pattern ? shade(b.look.pattern) : null);
      if (fill) { g.fillStyle = fill; g.fillRect(snap(b.x) - 1 / dpr, snap(b.y) - 1 / dpr, snap(b.x + b.w) - snap(b.x) + 1 / dpr, snap(b.y + b.h) - snap(b.y) + 1 / dpr); }
      if (b.cond?.bar) { const { from, to, color } = b.cond.bar; g.fillStyle = color; g.globalAlpha = 0.65; g.fillRect(b.x + 2 + (b.w - 5) * from, b.y + 2, (b.w - 5) * (to - from), b.h - 5); g.globalAlpha = 1; }
    }
    // 글. 왼쪽·오른쪽 바깥 칸에서 넘쳐 들어오는 글도 그린다
    for (let r = r1; r <= r2; r++) { const row = s.rows.get(r); if (!row || !R.size(r)) continue; for (const [c, cell] of row) if ((c < c1 && c > c1 - 40 || c > c2 && c < c2 + 40) && cell.t && cell.kind === 't' && C.size(c) && !s.merge(r, c)) all.push({ r, c, x: X(c), y: Y(r), w: C.size(c) * k, h: R.size(r) * k, cell, look: s.look(r, c, cell), cond: null }); }
    for (const b of all) if (b.cell?.t) this.#text(g, b, k);
    // 테두리는 글과 바탕 위에. 합친 칸은 가장자리 칸들의 것을 쓴다
    this.dash0 = [ox, oy];
    for (const b of plain) this.#edges(g, b.cond ? { ...b.look, ...edgesOf(b.cond) } : b.look, b.x, b.y, b.w, b.h, snap);
    for (const b of boxes) { const [a, c, d, e] = b.m; for (let r = Math.max(a, r1 - 1); r <= Math.min(d, r2 + 1); r++) for (let q = Math.max(c, c1 - 1); q <= Math.min(e, c2 + 1); q++) { if (r !== a && r !== d && q !== c && q !== e) continue; const l = s.look(r, q); this.#edges(g, { bt: r === a && l.bt, bb: r === d && l.bb, bl: q === c && l.bl, br: q === e && l.br }, X(q), Y(r), C.size(q) * k, R.size(r) * k, snap); } }
    if (!this.v.print) for (const b of all) if (s.notes.has(`${b.r},${b.c}`)) { g.fillStyle = '#c00000'; g.beginPath(); g.moveTo(b.x + b.w - 7, b.y); g.lineTo(b.x + b.w - 1, b.y); g.lineTo(b.x + b.w - 1, b.y + 6); g.fill(); }
    const f = !this.v.print && this.v.filter; if (f && f.at[0] >= r1 && f.at[0] <= r2 && R.size(f.at[0])) for (let c = Math.max(c1, f.at[1]); c <= Math.min(c2, f.at[3]); c++) {
      const m = C.size(c) && this.#mark(X(c), Y(f.at[0]), C.size(c) * k, R.size(f.at[0]) * k); if (!m) continue; const [x, y, q] = m, on = f.on.has(c);
      g.fillStyle = on ? '#1f6a52' : '#fff'; g.strokeStyle = on ? '#1f6a52' : '#9aa3ad'; g.lineWidth = 1; g.beginPath(); g.roundRect(snap(x) + 0.5, snap(y) + 0.5, q - 1, q - 1, q * 0.18); g.fill(); g.stroke();
      g.fillStyle = on ? '#fff' : '#374151'; g.beginPath(); g.moveTo(x + q * 0.27, y + q * 0.4); g.lineTo(x + q * 0.73, y + q * 0.4); g.lineTo(x + q * 0.5, y + q * 0.67); g.fill();
    }
    for (const d of [...raw.draws].sort((a, b) => (a.z ?? 0) - (b.z ?? 0))) this.#draw(g, d, ox, oy, k, x1, y1, x2, y2);
    const p = this.v.pick; if (p) { const x = snap(X(p.c1)), y = snap(Y(p.r1)), w = snap(X(Math.min(p.c2, C.n - 1) + 1)) - x, h = snap(Y(Math.min(p.r2, R.n - 1) + 1)) - y; if (p.r1 !== p.r2 || p.c1 !== p.c2) { g.fillStyle = 'rgba(31, 106, 82,.12)'; g.fillRect(x, y, w, h); } g.strokeStyle = '#1f6a52'; g.lineWidth = 2; g.strokeRect(x, y, w - 1, h - 1); if (this.v.knob && x + w > x1 && x + w <= x2 + 4 && y + h > y1 && y + h <= y2 + 4) { this.knob = [x + w - 1, y + h - 1]; g.fillStyle = '#fff'; g.fillRect(x + w - 5, y + h - 5, 8, 8); g.fillStyle = '#1f6a52'; g.fillRect(x + w - 4, y + h - 4, 6, 6); } }
    const t = this.v.ghost; if (t) { const x = snap(X(t.c1)), y = snap(Y(t.r1)); g.save(); g.setLineDash([5, 3]); g.strokeStyle = '#1f6a52'; g.lineWidth = 1.5; g.strokeRect(x, y, snap(X(Math.min(t.c2, C.n - 1) + 1)) - x - 1, snap(Y(Math.min(t.r2, R.n - 1) + 1)) - y - 1); g.restore(); }
  }
  #edges(g, l, x, y, w, h, snap) {
    const line = (e, ax, ay, bx, by) => { if (!e) return; const [kind, color, dash] = e, t = kind === 2 ? 2 : kind === 3 ? 3 : 1, o = t % 2 ? 0.5 : 0; g.strokeStyle = color || '#000'; g.lineWidth = t; const d = DASH[dash], v = ax === bx; g.lineCap = d ? 'butt' : 'square'; if (d) { g.setLineDash(d); g.lineDashOffset = v ? ay - this.dash0[1] : ax - this.dash0[0]; } g.beginPath(); const P = (n) => snap(n) - 1 + o; if (kind === 4) { for (const q of [-1, 1]) { if (v) { g.moveTo(P(ax) + q, ay); g.lineTo(P(ax) + q, by - 1); } else { g.moveTo(ax, P(ay) + q); g.lineTo(bx - 1, P(ay) + q); } } } else if (v) { g.moveTo(P(ax), snap(ay)); g.lineTo(P(ax), snap(by) - 1); } else { g.moveTo(snap(ax), P(ay)); g.lineTo(snap(bx) - 1, P(ay)); } g.stroke(); if (d) g.setLineDash([]); };
    line(l.bt, x, y, x + w, y); line(l.bb, x, y + h, x + w, y + h); line(l.bl, x, y, x, y + h); line(l.br, x + w, y, x + w, y + h);
  }
  /** '선택 영역의 가운데로': 같은 맞춤을 한 오른쪽 빈칸들까지가 글의 자리다 */
  #across(b, k) {
    let w = b.w; for (let x = b.c + 1; x < this.cols.n && !this.s.cell(b.r, x)?.t && !(this.s.merges.length && this.s.merge(b.r, x)) && this.s.look(b.r, x)?.across; x++) w += this.cols.size(x) * k;
    return w > b.w ? { ...b, w } : b;
  }
  #text(g, b, k) {
    if (b.look.across && !b.m && !b.look.turn) b = this.#across(b, k);
    const { cell, w, h, r, c } = b, l = b.cond ? { ...b.look, ...lettersOf(b.cond) } : b.look, size = (l.size || 11) * PT * k, pad = 3 * k, dent = (l.indent || 0) * this.step * k;
    if (size < 3) return; const number = cell.kind === 'n', wide2 = !number && !l.turn && (l.h === 'justify' || l.h === 'distributed') && l.h, h1 = wide2 ? 'left' : (l.h !== 'justify' && l.h !== 'distributed' && l.h) || (cell.q ? 'left' : number ? 'right' : cell.kind === 'b' || cell.kind === 'e' ? 'center' : 'left');
    g.save(); g.font = fontOf(l, k); g.fillStyle = cell.k || l.ink || '#000'; g.textBaseline = 'alphabetic';
    if (cell.l && !l.ink) g.fillStyle = '#0563c1';
    let text = cell.t, lines = [text], wide = g.measureText(text).width; const step = lineH(l) * k, seat = lineSeat(l.font, l.size || 11) * k;
    if (l.turn) { // 돌린 글(각도는 엑셀 뜻 그대로: 1~90 위로, -1~-90 아래로, 255 세로로 한 글자씩)
      g.beginPath(); g.rect(b.x, b.y, Math.max(w, 1), h); if (Math.abs(l.turn) === 90 || l.turn === 255) g.clip();
      if (l.turn === 255) { g.textAlign = 'center'; const ch = [...text]; ch.forEach((t, i) => g.fillText(t, b.x + w / 2, b.y + (h - ch.length * step) / 2 + step * (i + 0.8))); } else { const a = -l.turn * Math.PI / 180, cx = h1 === 'right' ? b.x + w - pad - size / 2 : h1 === 'center' ? b.x + w / 2 : b.x + pad + size / 2, cy = l.v === 'top' ? b.y + pad + Math.abs(Math.sin(a)) * wide / 2 + size / 2 : l.v === 'middle' ? b.y + h / 2 : b.y + h - pad - Math.abs(Math.sin(a)) * wide / 2 - size / 4; this.words?.push({ s: text, x: cx - Math.cos(a) * wide / 2 - Math.sin(a) * size * 0.35, y: cy - Math.sin(a) * wide / 2 + Math.cos(a) * size * 0.35, w: wide, size, a }); g.translate(cx, cy); g.rotate(a); g.textAlign = 'center'; g.fillText(text, 0, size * 0.35); }
      g.restore(); return;
    }
    if (l.wrap || wide2 || text.includes('\n')) { const key = `${r},${c}`; lines = this.widths.get(key); if (!lines) { lines = this.lines(g, text, wide2 ? { ...l, wrap: true } : l, (b.w / k) - 6 - (l.indent || 0) * this.step); if (this.widths.size > 20000) this.widths.clear(); this.widths.set(key, lines); } if (!l.wrap && !wide2) lines = [text.replace(/\n/g, ' ')]; g.font = fontOf(l, k); }
    let fit = 1; const room = w - pad * 2 - dent;
    if (number && lines.length === 1 && wide > room + 1) { if (l.fit) fit = room / wide; else if (cell.g && this.#shorter(g, cell.v, room)) lines = [this.#shorter(g, cell.v, room)]; else { const n = Math.max(1, Math.floor(room / g.measureText('#').width)); lines = ['#'.repeat(n)]; } } else if (l.fit && lines.length === 1 && wide > room) fit = room / wide;
    if (fit < 1) { g.font = fontOf(l, k * fit); wide = room; }
    let cl = b.x, cr = b.x + w; // 옆 칸이 비면 넘쳐 보인다
    if (!number && lines.length === 1 && !b.m && !l.wrap && !wide2 && wide > room) {
      const free = (d) => { let n = 0, x = c + d; while (x >= 0 && x < this.cols.n && !this.s.cell(r, x)?.t && !(this.s.merges.length && this.s.merge(r, x)) && n < wide) { n += this.cols.size(x) * k; x += d; } return n; };
      const over = wide + pad * 2 - w; if (h1 === 'left') cr += Math.min(over, free(1)); else if (h1 === 'right') cl -= Math.min(over, free(-1)); else { cr += Math.min(over / 2, free(1)); cl -= Math.min(over / 2, free(-1)); }
    }
    g.beginPath(); g.rect(cl, b.y, cr - cl, h); g.clip();
    const total = lines.length * step, y0 = l.v === 'top' ? b.y + 1 * k : l.v === 'middle' ? b.y + (h - total) / 2 : b.y + h - total - 1 * k;
    g.textAlign = h1; const nudge = this.v.print ? (h1 === 'left' ? 0.6 : h1 === 'right' ? 0.8 : 1) * k : 0, x = nudge + (h1 === 'left' ? b.x + pad + dent : h1 === 'right' ? b.x + w - pad - dent : b.x + w / 2); // 인쇄에서는 글이 조금 오른쪽에 놓인다
    if (cell.p && lines[0] === cell.t && fit === 1 && wide <= room) { // 회계 형식: 가운데를 채우고 앞은 왼쪽, 뒤는 오른쪽에
      const [n, fill] = cell.p, ch = [...cell.t], y = y0 + seat, a = ch.slice(0, n).join(''), z = ch.slice(n).join(''), aw = g.measureText(a).width, zw = g.measureText(z).width, lx = b.x + pad, rx = b.x + w - pad - zw, one = g.measureText(fill).width; g.textAlign = 'left';
      const put = (s, at, ww) => { if (!s.trim()) return; g.fillText(s, at, y); this.words?.push({ s, x: at, y, w: ww, size, a: 0 }); if (l.under || l.strike) this.#rule(g, l, at, y, ww, size); };
      put(a, lx, aw); put(z, rx, zw); if (fill.trim() && one > 0) { const m = Math.min(500, Math.floor((rx - lx - aw) / one)); if (m > 0) g.fillText(fill.repeat(m), rx - m * one, y); }
    } else if (cell.r && lines.length === 1 && fit === 1) { // 한 칸 안에서 모양이 바뀌는 글
      const runs = cell.r.map(([t, f]) => [t, { ...l, ...f }]), sum = runs.reduce((n, [t, f]) => { g.font = fontOf(f, k); return n + g.measureText(t).width; }, 0); let at = h1 === 'left' ? x : h1 === 'right' ? x - sum : x - sum / 2; g.textAlign = 'left';
      for (const [t, f] of runs) { g.font = fontOf(f, k); g.fillStyle = f.ink || l.ink || '#000'; const y = y0 + seat - (f.script === 1 ? size * 0.35 : f.script === -1 ? -size * 0.12 : 0), ww = g.measureText(t).width; this.words?.push({ s: t, x: at, y, w: ww, size, a: 0 }); g.fillText(t, at, y); this.#rule(g, f, at, y, ww, size); at += ww; }
    } else if (wide2) lines.forEach((t, i) => { // 양쪽 맞춤은 낱말 사이를, 균등 분할은 글자 사이를 벌린다. 양쪽 맞춤의 끝 줄은 그대로
      const y = y0 + step * i + seat, all = wide2 === 'distributed', bits = all ? t.match(/\s*(?:[^\s\u1100-\uffff]+|[\u1100-\uffff])/g) || [] : t.split(/(?=\s\S)/), gap = !all && i === lines.length - 1 ? 0 : Math.max(0, room - (all ? dent : 0) - bits.reduce((n, s) => n + g.measureText(s).width, 0)) / Math.max(1, bits.length - 1); let at = x;
      if (all && bits.length === 1) at += Math.max(0, room - g.measureText(t).width) / 2;
      for (const s of bits) { const ww = g.measureText(s).width; g.fillText(s, at, y); this.words?.push({ s, x: at, y, w: ww, size, a: 0 }); if (l.under || l.strike) this.#rule(g, l, at, y, ww, size); at += ww + gap; }
    }); else lines.forEach((t, i) => { const y = y0 + step * i + seat; if (y < b.y - step || y > b.y + h + step) return; g.fillText(t, x, y); if (this.words) { const ww = g.measureText(t).width; this.words.push({ s: t, x: h1 === 'left' ? x : h1 === 'right' ? x - ww : x - ww / 2, y, w: ww, size: size * fit, a: 0 }); } if (l.under || l.strike) { const ww = g.measureText(t).width; this.#rule(g, l, h1 === 'left' ? x : h1 === 'right' ? x - ww : x - ww / 2, y, ww, size); } });
    g.restore();
  }
  /** 일반 형식의 수를 폭에 맞춰 줄인 글. 정수 부분도 안 들어가면 빈 글 */
  #shorter(g, v, room) { for (let n = Math.min(10, Math.floor(room / g.measureText('0').width) + 1); n > 0; n--) { const s = general(v, n); if (s.length <= n && g.measureText(s).width <= room + 1) return s; } return ''; }
  #rule(g, l, x, y, w, size) { if (l.under) g.fillRect(x, y + size * 0.12, w, Math.max(1, size / 14)); if (l.strike) g.fillRect(x, y - size * 0.3, w, Math.max(1, size / 14)); }
  #draw(g, d, ox, oy, k, x1, y1, x2, y2) {
    const p = this.place(d); if (!p) return; const [x, y, w, h] = [ox + p[0] * k, oy + p[1] * k, p[2] * k, p[3] * k]; if (x > x2 || y > y2 || x + w < x1 || y + h < y1) return;
    if (d.kind === 'chart') { const c = this.s.raw.charts[d.at]; if (!c) return; d.data ||= chartData(c, d, (n) => (n ? this.sheetOf(n) : this.s)); g.save(); g.translate(x, y); g.scale(k, k); drawChart(g, p[2], p[3], c, d, d.data); g.restore(); return; }
    if (d.kind !== 'image') return;
    const b = this.pics.get(d.at); if (!b) { if (b === undefined) { this.pics.set(d.at, null); this.needPicture?.(d.at); } return; }
    const [l, t, r, m] = (d.crop || [0, 0, 0, 0]).map((n) => n / 1e6), a = (d.turn || 0) / 1000 * Math.PI / 180; g.save(); g.imageSmoothingQuality = 'high'; g.translate(x + w / 2, y + h / 2); if (a) g.rotate(a); g.drawImage(b, b.width * l, b.height * t, Math.max(1, b.width * (1 - l - r)), Math.max(1, b.height * (1 - t - m)), -w / 2, -h / 2, w, h); g.restore();
  }
  #heads(g, W, H) {
    const { w, h, k, x, y, pick: p, dpr } = this.v, [fr, fc] = this.freeze; g.fillStyle = '#f3f4f6'; g.fillRect(0, 0, w, H); g.fillRect(0, 0, W, h); g.font = '12px Pretendard, "맑은 고딕", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 1 / dpr; g.strokeStyle = '#c4c9d0';
    const col = (c, a, b) => { const X = this.toScreen(c, 0)[0], ww = this.cols.size(c) * k; if (X + ww <= a || X >= b || !ww) return; if (p && c >= p.c1 && c <= p.c2) { g.fillStyle = '#dceee4'; g.fillRect(Math.max(X, a), 0, X + ww - Math.max(X, a), H); } g.fillStyle = '#374151'; if (ww > 14) g.fillText(colName(c), X + ww / 2, H / 2 + 1); g.beginPath(); g.moveTo(X + ww - 0.5, 0); g.lineTo(X + ww - 0.5, H); g.stroke(); };
    const fx = this.toScreen(fc, 0)[0] + (fc < this.cols.n ? x * k : 0), fy = this.toScreen(0, fr)[1] + (fr < this.rows.n ? y * k : 0);
    g.save(); g.beginPath(); g.rect(fx, 0, w - fx, H); g.clip(); for (let c = this.cols.hit(this.cols.at[fc] + x); c < this.cols.n; c++) { if (this.toScreen(c, 0)[0] > w) break; col(c, fx, w); } g.restore(); for (let c = 0; c < fc; c++) col(c, W, fx);
    const row = (r, a, b) => { const Y = this.toScreen(0, r)[1], hh = this.rows.size(r) * k; if (Y + hh <= a || Y >= b || !hh) return; if (p && r >= p.r1 && r <= p.r2) { g.fillStyle = '#dceee4'; g.fillRect(0, Math.max(Y, a), W, Y + hh - Math.max(Y, a)); } g.fillStyle = '#374151'; if (hh > 9) g.fillText(String(r + 1), W / 2, Y + hh / 2 + 1); g.beginPath(); g.moveTo(0, Y + hh - 0.5); g.lineTo(W, Y + hh - 0.5); g.stroke(); };
    g.save(); g.beginPath(); g.rect(0, fy, W, h - fy); g.clip(); for (let r = this.rows.hit(this.rows.at[fr] + y); r < this.rows.n; r++) { if (this.toScreen(0, r)[1] > h) break; row(r, fy, h); } g.restore(); for (let r = 0; r < fr; r++) row(r, H, fy);
    g.fillStyle = '#f3f4f6'; g.fillRect(0, 0, W, H); g.beginPath(); g.moveTo(0, H - 0.5); g.lineTo(w, H - 0.5); g.moveTo(W - 0.5, 0); g.lineTo(W - 0.5, h); g.stroke();
  }
}
/** 무늬 바탕은 앞색과 뒤색을 섞은 한 색으로 보인다 */
function shade([name, fore, back]) {
  const k = { MediumGray: 0.5, DarkGray: 0.75, LightGray: 0.25, Gray125: 0.125, Gray0625: 0.0625 }[name] ?? (name.startsWith('Dark') ? 0.5 : 0.25), a = fore || '#000000', b = back || '#ffffff';
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * k + parseInt(b.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('')}`;
}
