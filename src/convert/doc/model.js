// 문서끼리 바꿀 때 거치는 가운데 자료. 읽개(read-*.js)가 만들고 쓰개(write-*.js)가 읽는다. 길이는 모두 포인트.
//
// 문서  { sections, lost: Lost }
// 구역  { page: { w, h, left, right, top, bottom, head, foot, start }, cols: { n, gap, share(폭이 서로 다르면 [폭, 사이, 폭…]) }, continuous, heads: [{ kind: 'header'|'footer', on: 'both'|'odd'|'even'|'first', blocks }], pageNum, blocks }
//       top·bottom은 종이 끝에서 본문까지, head·foot은 종이 끝에서 머리말·꼬리말까지(워드와 같다)
// 문단  { t: 'p', shape, runs, pageBreak, columnBreak, rows(한글이 나눠 둔 줄 수. 모르면 없다) }
//       shape { align, left, right, indent, before, after, line: { pct } | { pt, exact } , list, keepNext, level, fill, borders }
//       left는 둘째 줄부터의 자리, indent는 첫 줄이 거기서 더 들어간 만큼(내어 쓰면 음수. 워드와 같다)
//       list { kind: 'bullet'|'number', id, level, fmt, text, start, char }  text는 `%1.` 꼴
// 글    { text, char } — \t는 탭, \n은 줄 나눔 / { image, char } / { draw, char }(선·도형. shapes.js) / { art: { text, font, bold, italic, w, h, fill, line, rot, float }, char }(글맵시) / { eq(한글 수식 글), char }(equation.js) / { memo: { id, author, date(ISO), blocks } } … { memoEnd: id }(메모가 달린 글의 앞과 뒤) / { note: { end, blocks }, char } / { field: 'page'|'pages', char } / { table, char }(글자처럼 놓거나 문단에 매단 표. ODT) / { bookmark: 이름, open·close, char }
//       char { font, latin, size, bold, italic, color, under, strike, shade, sup, ratio, spacing, link }  color·shade는 #RRGGBB
//       image { bytes, ext, w, h, crop: { l, t, r, b }(비율), float, alt }
// 표    { t: 'table', widths, heights, cells: [{ row, col, rs, cs, left, right, top, bottom(선), fill, valign, margin, protect, head, blocks }], align, indent, repeat, split, float, over·under(표 위와 아래에 더 비울 자리. 모르면 없다) }
//       선 { w, color, dash, double }
// float { x, y, relX: 'paper'|'margin'|'column', relY: 'paper'|'margin'|'para', alignX, wrap: 'top'|'square'|'front'|'behind' }

/** 옮기지 못했거나 다르게 옮긴 것을 센다 */
export class Lost {
  constructor() { this.map = new Map(); }
  add(what, n = 1) { this.map.set(what, (this.map.get(what) || 0) + n); }
  get list() { return [...this.map].map(([what, n]) => (n > 1 ? `${what} ${n}곳` : what)); }
}

export const plainChar = { font: '바탕', size: 10, color: '#000000' };
/** 이어진 같은 모양의 글을 하나로 */
export function joinRuns(runs) {
  const out = []; let key;
  for (const r of runs) {
    if (r.text === '') continue;
    if (out.length === 1 && out[0].noteMark && r.text?.startsWith(' ')) { if (r.text !== ' ') { out.push({ ...r, text: r.text.slice(1) }); key = JSON.stringify(r.char); } continue; } // 각주 번호 뒤의 빈칸은 쓰개가 넣는다
    const k = r.text !== undefined && !r.ruby ? JSON.stringify(r.char) : null, last = out[out.length - 1];
    if (k !== null && k === key && last) last.text += r.text; else out.push(k === null ? r : { ...r });
    key = k;
  }
  return out;
}
/** 자리에 상관없이 모든 문단을 훑는다(칸·머리말·각주까지) */
export function* paragraphs(blocks) {
  for (const b of blocks) {
    if (b.t === 'p') { yield b; for (const r of b.runs) if (r.note || r.memo) yield* paragraphs((r.note || r.memo).blocks); } else for (const c of b.cells) yield* paragraphs(c.blocks);
  }
}
/** 메모가 달린 글이 문단을 넘으면 그 문단의 끝에서 닫고, 짝이 없는 끝은 뺀다 */
export function pairMemos(runs) {
  if (!runs.some((r) => r.memo || r.memoEnd !== undefined)) return runs; const open = [], out = [];
  for (const r of runs) { if (r.memo) open.push(r.memo.id); else if (r.memoEnd !== undefined) { const i = open.indexOf(r.memoEnd); if (i < 0) continue; open.splice(i, 1); } out.push(r); }
  return [...out, ...open.reverse().map((id) => ({ memoEnd: id }))];
}
export const hasObject = (p) => p.runs.some((r) => { const o = r.image || r.draw || r.art; return o && !o.float; });
export const sizeOf = (p) => Math.max(0, ...p.runs.map((r) => (r.text === undefined || r.text.trim() ? r.char?.size || 0 : 0))) || p.runs[0]?.char?.size || p.mark?.size || 10;

/** 한글은 빈 자리가 있거나 칸이 하나도 시작하지 않는 줄이 있는 표를 열지 못한다. 빈 자리는 선 없는 빈 칸으로 채우고, 그런 줄은 위 줄에 합친다 */
export function wholeGrid(t) {
  const cols = t.widths.length, rows = t.heights.length, own = Array.from({ length: rows }, () => Array(cols).fill(null)), cells = [];
  for (const c of [...t.cells].sort((a, b) => a.row - b.row || a.col - b.col)) {
    if (c.row >= rows || c.col >= cols || own[c.row][c.col]) continue;
    let cs = 1, rs = 1; while (cs < c.cs && c.col + cs < cols && !own[c.row][c.col + cs]) cs++;
    const free = (r) => { for (let i = 0; i < cs; i++) if (own[r][c.col + i]) return false; return true; }; while (rs < c.rs && c.row + rs < rows && free(c.row + rs)) rs++;
    const cell = { ...c, rs, cs }; for (let i = 0; i < rs; i++) for (let k = 0; k < cs; k++) own[c.row + i][c.col + k] = cell; cells.push(cell);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!own[r][c]) {
    let cs = 0; while (c + cs < cols && !own[r][c + cs]) cs++;
    const cell = { row: r, col: c, rs: 1, cs, margin: { l: 0, r: 0, t: 0, b: 0 }, valign: 'top', blocks: [{ t: 'p', shape: { align: 'left', line: { pct: 100 } }, runs: [], mark: { ...plainChar, size: 1 } }] }; for (let k = 0; k < cs; k++) own[r][c + k] = cell; cells.push(cell);
  }
  const heights = [...t.heights];
  for (let r = rows - 1; r > 0; r--) if (!cells.some((c) => c.row === r)) { heights[r - 1] += heights[r]; heights.splice(r, 1); for (const c of cells) if (c.row > r) c.row--; else if (c.row + c.rs > r) c.rs--; }
  return { ...t, heights, cells };
}

/** 칸들의 폭과 자리로 세로줄 자리를 되살린다. spans: [{ at, n, size }] → 길이 count */
export function solveTracks(count, spans, least = 1) {
  const pos = Array(count + 1).fill(null); pos[0] = 0;
  const list = [...spans].sort((a, b) => a.n - b.n);
  for (let turn = 0, more = true; more && turn < count + 2; turn++) {
    more = false;
    for (const s of list) {
      const a = pos[s.at], b = pos[s.at + s.n];
      if (a !== null && b === null) { pos[s.at + s.n] = a + s.size; more = true; } else if (a === null && b !== null) { pos[s.at] = b - s.size; more = true; }
    }
  }
  for (let i = 1; i <= count; i++) if (pos[i] === null) { // 아무 칸도 알려 주지 않는 줄: 아는 자리 사이를 고르게
    let j = i; while (j <= count && pos[j] === null) j++;
    const a = pos[i - 1], step = j <= count ? Math.max(least, (pos[j] - a) / (j - i + 1)) : 40;
    for (let k = i; k < j; k++) pos[k] = a + step * (k - i + 1);
  }
  return Array.from({ length: count }, (_, i) => Math.max(least, pos[i + 1] - pos[i]));
}

const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', tiff: 'image/tiff', wmf: 'image/x-wmf', emf: 'image/x-emf', svg: 'image/svg+xml' };
export const mimeOf = (ext) => TYPES[ext] || 'application/octet-stream';
/** 파일 앞부분으로 그림 종류를 안다 */
export function imageKind(b) {
  const is = (...v) => v.every((x, i) => b[i] === x);
  if (is(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (is(0xff, 0xd8)) return 'jpg';
  if (is(0x47, 0x49, 0x46)) return 'gif';
  if (is(0x42, 0x4d)) return 'bmp';
  if (is(0x49, 0x49, 0x2a) || is(0x4d, 0x4d, 0, 0x2a)) return 'tiff';
  if (is(0xd7, 0xcd, 0xc6, 0x9a) || is(1, 0, 9, 0)) return 'wmf';
  if (is(1, 0, 0, 0) && b[40] === 0x20 && b[41] === 0x45) return 'emf';
  return null;
}
/** 그림의 점 수 */
export function imageSize(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), kind = imageKind(b);
  if (kind === 'png' && b.length > 24) return [v.getUint32(16), v.getUint32(20)];
  if (kind === 'gif') return [v.getUint16(6, true), v.getUint16(8, true)];
  if (kind === 'bmp') return [Math.abs(v.getInt32(18, true)), Math.abs(v.getInt32(22, true))];
  if (kind === 'jpg') for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [v.getUint16(i + 7), v.getUint16(i + 5)]; if (m === 0xff) { i++; continue; } i += m >= 0xd0 && m <= 0xd9 ? 2 : 2 + v.getUint16(i + 2); }
  return null;
}
