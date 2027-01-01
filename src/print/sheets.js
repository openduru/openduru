// 인쇄 배치: 고른 쪽들을 종이 위에 어떻게 놓을지 셈한다. 길이는 mm. 화면(DOM)을 모른다.
export const PAPERS = [['same', '문서와 같게', 0, 0], ['a4', 'A4 (210 × 297)', 210, 297], ['a3', 'A3 (297 × 420)', 297, 420], ['a5', 'A5 (148 × 210)', 148, 210], ['b4', 'B4 (257 × 364)', 257, 364], ['b5', 'B5 (182 × 257)', 182, 257], ['letter', '레터 (215.9 × 279.4)', 215.9, 279.4], ['legal', '리걸 (215.9 × 355.6)', 215.9, 355.6]];
export const NUPS = [2, 3, 4, 6, 8, 9, 16];
export const DEFAULTS = { range: 'all', pages: '', side: 'all', reverse: false, method: 'normal', paper: 'same', scale: 100, overlap: 10, frame: false, noPicture: false, gray: false, head: ['', '', ''], foot: ['', '', ''], mark: 'none', markText: '대외비', markSize: 60, markColor: '#64748b', markClear: 75, markTurn: 45, markWide: 60, markTile: false, holes: 'none' };

/** '1,3,5-7' → [0, 2, 4, 5, 6]. 적은 차례를 지킨다. 범위 밖과 잘못 적은 것은 뺀다 */
export function pickPages(text, count) {
  const out = [];
  for (const part of String(text).split(/[,\s]+/)) {
    const m = /^(\d+)(?:[-~](\d*))?$/.exec(part);
    if (!m) continue;
    const a = +m[1], b = m[2] === undefined ? a : m[2] === '' ? count : Math.min(+m[2], count);
    for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) if (i >= 1 && i <= count) out.push(i - 1);
  }
  return out;
}
/** at: { page, section: [첫, 끝], picked: [첫, 끝] } (0부터) */
export function pagesOf(o, count, at = {}) {
  const seq = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i), cur = at.page ?? 0;
  let p = { all: () => seq(0, count - 1), now: () => [cur], upto: () => seq(0, cur), from: () => seq(cur, count - 1), section: () => seq(...(at.section || [0, count - 1])), picked: () => seq(...(at.picked || [cur, cur])), some: () => pickPages(o.pages, count) }[o.range]();
  if (o.side !== 'all') p = p.filter((i) => i % 2 === (o.side === 'odd' ? 0 : 1));
  return o.reverse && o.method !== 'booklet' ? p.reverse() : p;
}

const turn = (s) => ({ w: s.h, h: s.w });
/** n쪽을 놓는 가장 크게 보이는 줄·칸과 종이 방향 */
export function bestGrid(n, paper, page, gap = 0) {
  let best = null;
  for (const sheet of [paper, turn(paper)]) for (let cols = 1; cols <= n; cols++) {
    if (n % cols) continue;
    const rows = n / cols, k = Math.min((sheet.w - gap * (cols + 1)) / cols / page.w, (sheet.h - gap * (rows + 1)) / rows / page.h);
    if (!best || k > best.k + 1e-9) best = { cols, rows, k, sheet };
  }
  return best;
}
/** 책 차례: 한 면에 [왼쪽, 오른쪽]. 비는 쪽은 null */
export function bookletOrder(pages) {
  const n = Math.ceil(pages.length / 4) * 4, at = (i) => pages[i] ?? null, out = [];
  for (let i = 0; i < n / 2; i++) out.push(i % 2 ? [at(i), at(n - 1 - i)] : [at(n - 1 - i), at(i)]);
  return out;
}

/**
 * pages: 찍을 쪽 번호들, sizes: 쪽마다 { w, h } mm
 * → [{ w, h, cells: [{ page, x, y, w, h, clip? }] }]  (w·h는 놓일 쪽 전체 크기, clip이 있으면 그 네모만 보인다)
 */
export function makeSheets(pages, sizes, o) {
  const row = PAPERS.find((p) => p[0] === o.paper) || PAPERS[0], paper = (s) => (row[2] ? (s.w > s.h ? { w: row[3], h: row[2] } : { w: row[2], h: row[3] }) : { w: s.w, h: s.h });
  const mid = (page, box, k) => { const s = sizes[page], w = s.w * k, h = s.h * k; return { page, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }; };
  const nup = /^n(\d+)$/.exec(o.method);
  if (nup || o.method === 'booklet') {
    const n = nup ? +nup[1] : 2, book = o.method === 'booklet', gap = book ? 0 : 3, sheets = [];
    const groups = book ? bookletOrder(pages) : Array.from({ length: Math.ceil(pages.length / n) }, (_, i) => pages.slice(i * n, i * n + n));
    for (const g of groups) {
      const first = sizes[g.find((p) => p != null) ?? pages[0]], up = paper(first), base = up.w > up.h ? turn(up) : up;
      const { cols, rows, sheet } = book ? { cols: 2, rows: 1, sheet: first.w > first.h ? base : turn(base) } : bestGrid(n, base, first, gap);
      const cw = (sheet.w - gap * (cols + 1)) / cols, ch = (sheet.h - gap * (rows + 1)) / rows;
      sheets.push({ ...sheet, cells: g.flatMap((p, i) => (p == null ? [] : [mid(p, { x: gap + (i % cols) * (cw + gap), y: gap + Math.floor(i / cols) * (ch + gap), w: cw, h: ch }, Math.min(1, cw / sizes[p].w, ch / sizes[p].h))])) });
    }
    return sheets;
  }
  if (o.method === 'split') {
    return pages.flatMap((p) => {
      const s = sizes[p], k = o.scale / 100, W = s.w * k, H = s.h * k, lap = Math.max(0, o.overlap), tiles = (sheet) => [Math.max(1, Math.ceil((W - lap - 0.01) / (sheet.w - lap))), Math.max(1, Math.ceil((H - lap - 0.01) / (sheet.h - lap)))];
      const a = paper(s), sheet = [a, turn(a)].reduce((x, y) => (tiles(y)[0] * tiles(y)[1] < tiles(x)[0] * tiles(x)[1] ? y : x)), [cols, rows] = tiles(sheet), out = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ ...sheet, part: [r * cols + c + 1, rows * cols], cells: [{ page: p, x: -c * (sheet.w - lap), y: -r * (sheet.h - lap), w: W, h: H }] });
      return out;
    });
  }
  return pages.map((p) => {
    const s = sizes[p], sheet = o.method === 'fit' ? paper(s) : { w: s.w, h: s.h };
    if (o.method === 'fit') return { ...sheet, cells: [mid(p, { x: 0, y: 0, ...sheet }, Math.min(sheet.w / s.w, sheet.h / s.h))] };
    return { ...sheet, cells: [{ page: p, x: 0, y: 0, w: (s.w * o.scale) / 100, h: (s.h * o.scale) / 100 }] };
  });
}

/** 바둑판처럼 늘어놓을 자리들. 한 칸 w×h mm, 줄마다 반 칸씩 어긋난다. 돌려도 쪽을 다 덮도록 넉넉히 */
export function tiles(cell, w, h) {
  const R = Math.hypot(cell.w, cell.h) / 2 + Math.max(w, h), out = [];
  const gx = Math.max(8, w), gy = Math.max(8, h);
  for (let r = -Math.ceil(R / gy); r <= R / gy; r++) for (let c = -Math.ceil(R / gx) - 1; c <= R / gx + 1; c++) out.push([cell.w / 2 + (c + (r % 2 ? 0.5 : 0)) * gx, cell.h / 2 + r * gy]);
  return out;
}
/** 바인더 구멍 자리(종이 왼쪽 끝에서 12mm, ISO 838). n: 2 = 80mm 사이, 4 = 80mm씩 */
export const HOLES = [['none', '없음'], ['2', '구멍 2개'], ['3', '구멍 3개'], ['4', '구멍 4개']];
export function holesOf(sheet, kind) {
  const n = Number(kind) || 0, gap = n === 3 ? 108 : 80;
  return Array.from({ length: n }, (_, i) => ({ x: 12, y: sheet.h / 2 + (i - (n - 1) / 2) * gap })).filter((p) => p.y > 5 && p.y < sheet.h - 5);
}

/** 인쇄용 머리말·꼬리말의 부호: ^f 파일 이름, ^d 경로까지, ^t 날짜, ^p 지금 쪽, ^P 모든 쪽 */
export function fillCodes(text, { name = '', path = '', date = new Date(), pages = [], count = 0 } = {}) {
  const nums = pages.map((p) => p + 1), run = nums.every((v, i) => !i || v === nums[i - 1] + 1), now = nums.length > 1 ? (run ? `${nums[0]}-${nums[nums.length - 1]}` : nums.join(', ')) : `${nums[0] ?? ''}`;
  return String(text).replace(/\^([fdtpP])/g, (_, c) => ({ f: name, d: path || name, t: date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }), p: now, P: String(count) }[c]));
}
