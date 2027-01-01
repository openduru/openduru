// PDF → 이어 고칠 수 있는 한글 문서. 쪽을 읽어(read) 표(grid)와 문단(flow)으로 묶고, HWPX로 쓴 뒤 엔진으로 열어 HWP·HWPX로 저장한다.
import { readPage, pixelsOf } from './read.js';
import { findTables, cellAt } from './grid.js';
import { footnotes } from './notes.js';
import { dedupe, linesOf, parasOf, charsOf, columnsOf, textOf, isSpace, median, mode } from './flow.js';
import { HwpxWriter } from './hwpx.js';
import { encodePng } from './png.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const quant = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[clamp(Math.round((s.length - 1) * q), 0, s.length - 1)]; };
const over = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const size = (r) => (r.x1 - r.x0) * (r.y1 - r.y0);
const HAN = /[\uac00-\ud7af\u4e00-\u9fff]/;

const HEADS = 2; // 첫 문단에 든 구역 설정과 단 설정

/** 밑줄·취소선·글자 바탕색: 글자에 붙은 가는 선과 칠을 글자 모양으로 돌린다 */
function marks(pg) {
  const rows = new Map();
  for (const c of pg.chars) { if (c.turn || isSpace(c.c)) continue; const k = Math.round(c.y); for (const j of [k - 1, k, k + 1]) { if (!rows.has(j)) rows.set(j, []); rows.get(j).push(c); } }
  const verticals = pg.lines.filter((l) => l.dir === 'v');
  for (const l of pg.lines) {
    if (l.dir !== 'h' || l.w > 2.2) continue;
    let hit = [], what = '';
    for (let dy = -8; dy <= 14 && !hit.length; dy++) {
      const cs = (rows.get(Math.round(l.y0) - 2 + dy) || []).filter((c) => c.x + c.w / 2 > l.x0 && c.x + c.w / 2 < l.x1);
      if (!cs.length) continue;
      const d = l.y0 - cs[0].y, em = cs[0].size; // 아래로 +
      if (d > -em * 0.02 && d < em * 0.3) { hit = cs; what = 'under'; } else if (d < -em * 0.2 && d > -em * 0.45) { hit = cs; what = 'strike'; }
    }
    if (!hit.length) continue;
    const x0 = Math.min(...hit.map((c) => c.x)), x1 = Math.max(...hit.map((c) => c.x + c.w)), em = hit[0].size;
    if (l.x0 < x0 - em * 0.8 || l.x1 > x1 + em * 0.8) continue;
    if (verticals.some((v) => (Math.abs(v.x0 - l.x0) < 2 || Math.abs(v.x0 - l.x1) < 2) && v.y0 < l.y0 + 1 && v.y1 > l.y0 - 1)) continue;
    l.used = true; for (const c of hit) c[what] = true;
  }
  return (f) => { // 글자 바탕색으로 쓴 칠인지
    const cs = pg.chars.filter((c) => !isSpace(c.c) && c.x + c.w / 2 > f.x0 && c.x + c.w / 2 < f.x1 && c.y - c.size * 0.3 > f.y0 && c.y - c.size * 0.3 < f.y1);
    if (!cs.length) return false;
    const em = cs[0].size, y = cs[0].y; if (f.y1 - f.y0 > em * 1.7 || cs.some((c) => Math.abs(c.y - y) > em * 0.3)) return false;
    const near = pg.chars.some((c) => !isSpace(c.c) && Math.abs(c.y - y) < em * 0.3 && ((c.x + c.w / 2 <= f.x0 && f.x0 - c.x - c.w < em * 0.8) || (c.x + c.w / 2 >= f.x1 && c.x - f.x1 < em * 0.8)));
    if (!near) return false;
    for (const c of cs) c.shade = f.color; return true;
  };
}

/** 선으로 볼 수 없는 그림 조각을 덩어리로 묶는다 */
function drawings(pg) {
  let boxes = pg.shapes.filter((s) => s.x1 - s.x0 < pg.w * 0.98 || s.y1 - s.y0 < pg.h * 0.6).map((s) => ({ ...s, n: 1 }));
  if (boxes.length > 4000) boxes = [{ x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)), n: boxes.length }];
  for (let again = true; again;) {
    again = false; const next = [];
    for (const b of boxes) {
      const hit = next.find((o) => b.x0 <= o.x1 + 6 && b.x1 >= o.x0 - 6 && b.y0 <= o.y1 + 6 && b.y1 >= o.y0 - 6);
      if (hit) { hit.x0 = Math.min(hit.x0, b.x0); hit.y0 = Math.min(hit.y0, b.y0); hit.x1 = Math.max(hit.x1, b.x1); hit.y1 = Math.max(hit.y1, b.y1); hit.n += b.n; again = true; } else next.push({ ...b });
    }
    boxes = next;
  }
  return boxes.filter((b) => b.x1 - b.x0 > 9 && b.y1 - b.y0 > 9);
}

/** 서식의 쪽 표시: (뒤쪽), (3쪽 중 제2쪽). 이런 줄로 시작하는 표는 앞쪽에서 이어진 것이 아니다 */
const SIDE = /^[(（]?(?:앞쪽|뒤쪽|(?:총|전체)?\d+쪽(?:중제?\d+쪽)?)[)）]?$/;

/** 쪽마다 되풀이되는 머리말·꼬리말과 쪽 번호를 본문에서 떼어 낸다 */
function running(pages) {
  const zone = (p, l) => (l.y < p.h * 0.115 ? 'top' : l.y - l.size > p.h * 0.885 ? 'bottom' : null);
  const seen = new Map(), out = { head: [], foot: [], number: null };
  pages.forEach((p, i) => { for (const l of p.lines) { const z = zone(p, l); if (!z) continue; const t = textOf(l).replace(/\s+/g, ' ').trim(), k = `${z}|${t.replace(/\d+/g, '#')}|${Math.round(l.y / 4)}`; let g = seen.get(k) || seen.get(`${z}|${t.replace(/\d+/g, '#')}|${Math.round(l.y / 4) - 1}`) || seen.get(`${z}|${t.replace(/\d+/g, '#')}|${Math.round(l.y / 4) + 1}`); if (!g) seen.set(k, g = { z, t, at: [] }); g.at.push({ i, l, t, p }); } });
  for (const g of seen.values()) {
    const nums = g.at.map((a) => Number(/\d+/.exec(a.t)?.[0])), num = /^[-–—\s<(\[]*\d+\s*(?:쪽|\/\s*\d+)?[-–—\s>)\]]*$/.test(g.t);
    const steady = num && g.at.length > 1 && g.at.filter((a, k) => !k || nums[k] - nums[k - 1] === a.i - g.at[k - 1].i).length >= g.at.length * 0.8;
    const lone = num && pages.length === 1 && g.z === 'bottom' && nums[0] < 1000 && /^\s*[-–]\s*\d+\s*[-–]\s*$/.test(g.t);
    if (steady || lone) {
      const a = g.at[0], mid = (a.l.ink0 + a.l.x1) / 2 / a.p.w, side = mid < 0.35 ? 'LEFT' : mid > 0.65 ? 'RIGHT' : 'CENTER';
      if (!out.number || g.at.length > out.number.n) out.number = { n: g.at.length, pos: `${g.z === 'top' ? 'TOP' : 'BOTTOM'}_${side}`, dash: /^\s*[-–—]/.test(g.t), start: Math.max(1, nums[0] - g.at[0].i), y: a.l.y };
    } else if (!(g.at.length >= Math.max(2, pages.length * 0.5)) || pages.length < 2) continue;
    else if (/\d/.test(g.t) && new Set(g.at.map((a) => a.t)).size > 1) continue; // 쪽마다 숫자가 다른 글은 본문에 둔다
    else out[g.z === 'top' ? 'head' : 'foot'].push(g.at[0].l);
    for (const a of g.at) a.p.lines.splice(a.p.lines.indexOf(a.l), 1);
  }
  return out;
}

/** 글자 → 같은 모양끼리 이은 조각 */
function runsOf(chars, base) {
  const out = []; let last = null;
  const names = chars.map((c) => c.font).filter(Boolean), usual = names.sort((a, b) => names.filter((n) => n === b).length - names.filter((n) => n === a).length)[0] || '';
  // 자간: 이어진 두 글자 사이가 글자 폭보다 얼마나 벌어졌나(글꼴 크기의 %). 줄을 맞추려고 줄마다 다르게 준 문서가 많아 줄·모양마다 잰다
  let part = [], from = null;
  const close = () => {
    const gap = []; for (let i = 1; i < part.length; i++) { const a = part[i - 1], b = part[i]; if (!a.made && !b.made && !isSpace(a.c) && !isSpace(b.c) && b.x > a.x) gap.push((b.x - a.x - a.w) / a.size * 100); }
    const v = gap.length > 2 ? Math.round(median(gap)) : null, ok = v === null ? null : Math.abs(v) >= 2 && Math.abs(v) <= 45 ? v : 0;
    for (const c of part) c.gap = ok; part = [];
  };
  for (const c of chars) { if (from && (c.made !== true) && (Math.abs(c.y - from.y) > 0.6 || c.size !== from.size || c.font !== from.font || c.bold !== from.bold || c.sx !== from.sx || c.x < from.x)) close(); part.push(c); if (!c.made) from = c; }
  close();
  let near = 0; for (const c of chars) { if (c.gap === null) c.gap = near; else near = c.gap; }
  for (const c of chars) {
    if (c.drop && !c.made) continue; if (c.note && !c.made) { out.push({ note: c.note, char: last?.char }); last = null; continue; }
    if (c.made && last && (!c.half || last.char.half && last.char.under === !!c.under)) { last.text += c.c; continue; }
    const s = Math.round(c.size * 10) / 10, half = Math.round(s * 2) / 2;
    const v = { font: c.font || usual || (c.size > 13.5 ? '한양견고딕' : '한양신명조'), size: Math.max(1, Math.abs(half - s) < 0.12 ? half : s), bold: !!c.bold, italic: !!c.italic, color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#000000', under: !!c.under, strike: !!c.strike, shade: c.shade, ratio: clamp(Math.round(c.sx * 100), 50, 200), spacing: c.half ? 0 : c.gap, sup: 0 };
    if (c.half) v.half = true;
    if (Math.abs(v.ratio - 100) < 2) v.ratio = 100;
    if (c.sup) { v.sup = c.sup; v.size = c.supSize; }
    const k = JSON.stringify(v);
    if (last && (last.key === k || (isSpace(c.c) && !c.half && !last.char.half && !c.under && !last.char.under && !c.shade))) last.text += c.c; else out.push(last = { key: k, text: c.c, char: v });
  }
  return out;
}

/** 위·아래 첨자 표시 */
function scripts(line) {
  const big = line.chars.filter((c) => c.size > line.max * 0.85); if (!big.length) return;
  for (const c of line.chars) if (c.size < line.max * 0.75 && !isSpace(c.c)) { const d = line.y - c.y; if (d > line.max * 0.18) { c.sup = 1; c.supSize = Math.round(line.max * 2) / 2; } else if (d < -line.max * 0.06) { c.sup = -1; c.supSize = Math.round(line.max * 2) / 2; } }
}

/**
 * pdf: pdf.js로 연 문서. OPS: pdf.js 명령 번호.
 * opts: { pages(0부터 센 쪽 번호), blank(빈 HWPX 바이트), draw(page, box, 글자도 그릴지) → { bytes, ext } | null, encode(rgba, w, h, opaque) → { bytes, ext }, progress(0~1) }
 * → { bytes(HWPX), pages, notes: [] }
 */
export async function pdfToHwpx(pdf, OPS, { pages: want = null, blank, draw = null, encode = null, measure = null, progress = () => {} }) {
  const nums = want?.length ? want : Array.from({ length: pdf.numPages }, (_, i) => i), notes = [], pages = [];
  let hancom = false; try { const { info } = await pdf.getMetadata(); hancom = /hancom|hwp/i.test(`${info.Producer} ${info.Creator}`); } catch { /* 문서 정보 없음 */ }
  const save = encode || (async (rgba, w, h) => ({ bytes: await encodePng(rgba, w, h), ext: 'png' }));
  const lost = { scan: 0, chart: 0, pics: 0 };

  for (let i = 0; i < nums.length; i++) {
    const page = await pdf.getPage(nums[i] + 1), pg = await readPage(page, OPS);
    pages.push(await layPage(page, pg)); page.cleanup?.();
    progress((i + 1) / nums.length * 0.8);
  }

  async function layPage(page, pg) {
    let chars = pg.chars; const shown = chars.filter((c) => !c.hidden && !isSpace(c.c)).length;
    if (shown > 0 && pg.hidden) chars = chars.filter((c) => !c.hidden);
    chars = dedupe(chars).filter((c) => c.x > -5 && c.x < pg.w + 5 && c.y > -5 && c.y < pg.h + 20);
    pg.chars = chars;
    const inline = marks(pg);
    // 도표처럼 글이 그림 안에 흩어진 곳은 글까지 그림으로 남긴다
    const art = [];
    for (const d of draw ? drawings(pg) : []) {
      const inside = chars.filter((c) => !isSpace(c.c) && c.x > d.x0 - 2 && c.x + c.w < d.x1 + 2 && c.y > d.y0 && c.y < d.y1 + 2);
      const chart = size(d) > 6000 && size(d) < pg.w * pg.h * 0.45 && inside.length < 300 && inside.length < shown * 0.6 && d.n > 3 && inside.length && inside.length < size(d) / 130;
      const im = await draw(page, pg.list, d, chart, pg.rotation);
      if (!im) continue;
      if (chart) { const gone = new Set(inside); chars = chars.filter((c) => !gone.has(c)); lost.chart += inside.length; pg.lines = pg.lines.filter((l) => !(l.x0 > d.x0 - 3 && l.x1 < d.x1 + 3 && l.y0 > d.y0 - 3 && l.y1 < d.y1 + 3)); pg.fills = pg.fills.filter((l) => !(l.x0 > d.x0 - 3 && l.x1 < d.x1 + 3 && l.y0 > d.y0 - 3 && l.y1 < d.y1 + 3)); }
      art.push({ kind: 'image', x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1, ...im, w: d.x1 - d.x0, h: d.y1 - d.y0, under: !chart && inside.length > 0, back: size(d) > pg.w * pg.h * 0.7 });
    }
    for (const im of pg.images.slice(0, 400)) {
      const wide = size(im) > pg.w * pg.h * 0.7;
      if (wide && !shown && pg.hidden) continue; // 글자를 읽어 둔 스캔본: 글자만 쓴다
      if (im.x1 - im.x0 < 3 || im.y1 - im.y0 < 3) continue;
      const px = await pixelsOf(page, im); if (!px) { lost.pics++; continue; }
      const set = turn(px, im), e = await save(...set, px.opaque); if (!e) { lost.pics++; continue; }
      if (wide && !chars.length) lost.scan++;
      art.push({ kind: 'image', x0: im.x0, y0: im.y0, x1: im.x1, y1: im.y1, ...e, pw: set[1], ph: set[2], w: im.x1 - im.x0, h: im.y1 - im.y0, back: wide });
    }
    const mids = chars.filter((c) => !isSpace(c.c)).map((c) => [c.x + c.w / 2, c.y - c.size * 0.3]);
    const { tables, rules, box } = findTables(pg, { useClips: hancom, inline, textAt: (t) => mids.reduce((n, [x, y]) => n + (x > t.x0 && x < t.x1 && y > t.y0 && y < t.y1 ? 1 : 0), 0) });
    const body = [];
    for (const c of chars) { const k = cellAt(tables, c.x + (c.turn ? 0 : c.w / 2), c.y - (c.turn ? 0 : c.size * 0.3)); if (k) (k.chars ||= []).push(c); else body.push(c); }
    const floats = [];
    for (const im of art) {
      const k = cellAt(tables, (im.x0 + im.x1) / 2, (im.y0 + im.y1) / 2);
      const side = k && (k.chars || []).filter((c) => !isSpace(c.c) && c.y > im.y0 + 2 && c.y - c.size * 0.6 < im.y1 - 2), apart = side?.length && !side.some((c) => c.x + c.w > im.x0 + 1 && c.x < im.x1 - 1);
      if (apart) floats.push({ ...im, apart }); // 칸 안에서 글 옆에 나란히 놓인 그림
      else if (k && im.x1 - im.x0 < (k.x1 - k.x0) * 1.15 && im.y1 - im.y0 < (k.y1 - k.y0) * 1.15 && !im.under) k.items.push(im); else floats.push(im);
    }
    return { w: pg.w, h: pg.h, box, tables, rules, images: floats, lines: linesOf(body, { gapSplit: 1.6 }), body };
  }

  // 줄 끝의 빈칸을 남기는 PDF인지(한글·워드), 줄마다 다시 계산하는 PDF인지
  const every = []; const walk = (t) => { for (const c of t.cells) { every.push(...(c.lines ||= linesOf(c.chars || []))); for (const i of c.items) if (i.kind === 'table') walk(i.t); } };
  for (const p of pages) { p.tables.forEach(walk); every.push(...p.lines); }
  const spaced = every.filter((l) => l.endSpace).length > Math.max(2, every.length * 0.04) || hancom;

  const run = running(pages);
  const cellLines = (t) => t.cells.flatMap((c) => [...c.lines, ...c.items.filter((i) => i.kind === 'table').flatMap((i) => cellLines(i.t))]);
  for (const p of pages) p.all = [...p.lines, ...p.tables.flatMap(cellLines)];
  const noted = footnotes(pages);
  // 본문 틀
  const frames = pages.map((p) => { const b = [...p.lines.map((l) => ({ x0: l.x0, x1: l.x1, y0: l.y - l.size * 0.86, y1: l.y + l.size * 0.14 })), ...p.tables, ...p.images.filter((i) => !i.back), ...(p.notes ? [p.notes] : [])]; return b.length ? { x0: Math.min(...b.map((k) => k.x0)), x1: Math.max(...b.map((k) => k.x1)), y0: Math.min(...b.map((k) => k.y0)), y1: Math.max(...b.map((k) => k.y1)) } : null; });

  let w = null, placed = [], tops = []; const forced = new Set(), fit = new Map(); // 쪽마다 간격을 얼마나 줄일지
  // 용지 크기가 바뀌는 곳에서 구역을 나눈다
  const parts = []; pages.forEach((p, i) => { const l = parts[parts.length - 1]; if (l && Math.abs(l.w - p.w) < 3 && Math.abs(l.h - p.h) < 3) l.list.push(i); else parts.push({ w: p.w, h: p.h, list: [i] }); });
  const plans = parts.map((s, k) => plan(s, k));
  // 쓴 뒤 엔진으로 줄 수를 세어, 원본보다 줄이 늘어난 문단은 자간을 조금씩 좁힌다
  let bytes, last = null, tries = !measure ? 0 : pages.length > 150 ? 1 : 6;
  for (;;) {
    w = await HwpxWriter.from(blank); w.fontSpace = !hancom; placed = []; tops = [];
    const sections = plans.map((f, k) => f(k)); bytes = await w.build(sections);
    if (!tries--) break;
    const { bad, spilled, merged } = last = await measure(bytes, placed.filter((q) => !q.p.fixed), tops); let again = false;
    for (const n of merged) if (!forced.has(n)) { forced.add(n); again = true; }
    if (!bad.length || tries < 3) for (const n of spilled) if ((fit.get(n) || 0) < 3) { fit.set(n, (fit.get(n) || 0) + 1); again = true; }
    for (const { p, lines } of bad) {
      const want = p.lines.length, step = p.nudge || 0;
      if (lines > want && step > -6) { p.nudge = step - (step ? 2 : 1); if (p.box) p.box.thin = true; again = true; } else if (lines < want && !step && want > 1) { p.nudge = 1; p.fixed = true; again = true; }
    }
    if (!again && tries) { // 칸이 좁아 끝내 넘치는 문단은 원본의 줄마다 문단으로 나눈다
      for (const { p, lines } of bad) if (p.box?.list && p.lines.length > 1 && lines > p.lines.length) { const k = p.box.list.indexOf(p); if (k < 0) continue; p.box.list.splice(k, 1, ...p.lines.map((l) => ({ ...p, lines: [l], nudge: 0, pitch: 0, indent: 0, x0: l.x0, x1: l.x1, y0: l.y - l.max * 0.86, y1: l.y + l.max * 0.14 }))); again = true; }
      tries = Math.min(tries, 2);
    }
    if (!again) break;
    progress(0.95);
  }
  if (last?.spilled.size) notes.push(`${last.spilled.size}쪽이 원본보다 길어졌습니다.`);
  if (lost.scan) notes.push(`${lost.scan}쪽은 스캔한 쪽이라 그림으로 넣었습니다.`);
  if (lost.chart) notes.push(`도표와 그림 안의 글 ${lost.chart}자는 그림으로 남겼습니다.`);
  if (lost.pics) notes.push(`그림 ${lost.pics}개를 읽지 못했습니다.`);
  return { bytes, pages: pages.length, notes, stats: { spaced, footnotes: noted, tables: pages.reduce((n, p) => n + p.tables.length, 0) } };

  function plan(s, index) {
    const fr = s.list.map((i) => frames[i]).filter(Boolean), f = fr.length ? { x0: quant(fr.map((b) => b.x0), 0.1), x1: quant(fr.map((b) => b.x1), 0.9), y0: quant(fr.map((b) => b.y0), 0.1), y1: Math.max(...fr.map((b) => b.y1)) } : { x0: 56, x1: s.w - 56, y0: 56, y1: s.h - 56 };
    f.x0 = clamp(f.x0, 8, s.w * 0.4); f.x1 = clamp(f.x1, s.w * 0.6, s.w - 8); f.y0 = clamp(f.y0, 8, s.h * 0.4); if (fr.length < 2) f.y1 = Math.max(f.y1, s.h - Math.max(f.y0, 42)); f.y1 = clamp(f.y1 + 7, s.h * 0.5, s.h - 14);
    const headY = run.head.length ? Math.min(...run.head.map((l) => l.y - l.size)) : f.y0 * 0.6, footY = run.foot.length ? Math.max(...run.foot.map((l) => l.y + l.size * 0.3)) : f.y1 + (s.h - f.y1) * 0.6;
    const setup = { w: s.w, h: s.h, left: f.x0, right: Math.max(4, s.w - f.x1 - 1), top: Math.min(headY, f.y0 - 1), head: Math.max(1, f.y0 - Math.min(headY, f.y0 - 1)), bottom: Math.max(4, s.h - Math.max(footY, f.y1 + 1)), foot: Math.max(1, Math.max(footY, f.y1 + 1) - f.y1), box: s.list.filter((i) => pages[i].box).length >= s.list.length * 0.6 ? s.list.map((i) => pages[i].box).find(Boolean) : null, start: index ? 0 : run.number?.start > 1 ? run.number.start : 0 };
    const all = s.list.flatMap((i) => pages[i].lines);
    const pitches = []; for (let i = 1; i < all.length; i++) { const d = all[i].y - all[i - 1].y; if (d > all[i].size && d < all[i].size * 2.6 && Math.abs(all[i].size - all[i - 1].size) < 0.5) pitches.push(d / all[i].size * 100); }
    const usual = clamp(mode(pitches, 5) || 160, 110, 220);
    const longs = all.filter((l) => l.x1 - l.x0 > (f.x1 - f.x0) * 0.75).map((l) => l.x1), textX1 = longs.length > 2 ? Math.min(f.x1, quant(longs, 0.97)) : f.x1;
    const env = { usual, spaced, frame: f };

    // 쪽마다 덩어리 목록을 만든다
    const lists = s.list.map((i) => blocksOf(pages[i], { x0: f.x0, x1: textX1 }, env));
    // 쪽을 넘어가는 문단과 표를 잇는다
    for (let i = 1; i < lists.length; i++) {
      const a = lists[i - 1], b = lists[i]; let x = a[a.length - 1]; const y = b[0];
      if (!x || !y) continue;
      if (x.kind === 'para' && y.kind === 'para' && (x.cols || 1) === (y.cols || 1)) {
        const last = x.lines[x.lines.length - 1], shift = last.y + (x.pitch || y.pitch || last.size * usual / 100) - y.lines[0].y;
        const moved = { ...y.lines[0], y: y.lines[0].y + shift };
        const near = last.y > f.y1 - Math.max(60, last.size * 4);
        if (near && x.region && parasOf([...x.lines.map((l) => ({ ...l, ink0: l.ink0, x0: l.x0 })), { ...moved, x0: moved.x0 - y.region.x0 + x.region.x0, ink0: moved.ink0 - y.region.x0 + x.region.x0, x1: moved.x1 - y.region.x0 + x.region.x0 }], x.region, { spaced, pitch: x.pitch }).length === 1) { x.lines.push(...y.lines); x.pitch ||= y.pitch; const end = y.lines[y.lines.length - 1]; b.shift(); if (!b.length) b.push({ kind: 'none' }); b[0].joined = true; b[0].from = end.y - end.max * 0.86 + (x.pitch || end.size * usual / 100); }
      } else if (x.kind === 'table' && y.kind === 'table' && x.y1 > f.y1 - 90 && y.y0 < f.y0 + 60 && x.t.cols === y.t.cols && x.t.xs.every((v, k) => Math.abs(v - y.t.xs[k]) < 3) && !y.t.cells.some((c) => c.row === 0 && SIDE.test((c.lines || []).map(textOf).join('').replace(/\s/g, '')))) {
        const row = (t, r) => t.cells.filter((c) => c.row === r).map((c) => (c.lines || []).map(textOf).join('')).join('|'), same = row(x.t, 0).replace(/\|/g, '') && row(x.t, 0) === row(y.t, 0);
        const skip = same && !y.t.cells.some((c) => c.row === 0 && c.rs > 1) ? 1 : 0, dy = x.t.ys[x.t.rows] - y.t.ys[skip];
        for (const c of y.t.cells) if (c.row >= skip) x.t.cells.push({ ...c, row: c.row - skip + x.t.rows });
        for (let r = skip + 1; r <= y.t.rows; r++) x.t.ys.push(y.t.ys[r] + dy);
        x.t.rows += y.t.rows - skip; x.t.flow = true; if (skip) x.t.repeat = true;
        b.shift(); if (!b.length) b.push({ kind: 'none' }); b[0].joined = true; b[0].from = y.y1;
        if (b.length === 1 && b[0].kind === 'none') lists[i] = [x]; // 표가 세 쪽 넘게 이어지면 같은 표에 계속 붙인다
      }
    }
    return emit;

    function emit() {
    const out = [], done = new Set(); let cols = 1, head = null;
    lists.forEach((list, n) => {
      let y = f.y0;
      list.forEach((b, k) => {
        if (done.has(b) || b.kind === 'none') return; done.add(b);
        const prev = n && lists[n - 1][lists[n - 1].length - 1];
        const full = prev && prev.kind === 'para' && prev.y1 > f.y1 - (prev.pitch || 16) * 1.6;
        const pageBreak = !!n && k === 0 && !b.joined && (!full || forced.has(s.list[n]));
        const nextBlock = list[k + 1];
        const colChange = (b.cols || 1) !== cols; if (colChange) cols = b.cols || 1; const lead = colChange && !out.length && !(b.y0 - f.y0 > 7 && !b.joined); if (lead) head = b;
        if (b.from) y = b.from;
        const extra = colChange && !lead ? w.columns(cols, b.gap, b.share) : '';
        const top = !!out.length && pageBreak || !out.length && !b.joined, space = top ? b.y0 - f.y0 : 0, tight = 1 - 0.3 * (fit.get(s.list[n]) || 0);
        let flag = pageBreak;
        if (space > 7) { // 쪽 맨 위에서는 '문단 위 간격'이 먹지 않는다: 빈 줄로 내린다
          const h = Math.min(space * Math.max(0.1, tight), 500); out.push(w.p([{ text: '', char: { font: '바탕', size: clamp(h / 1.6, 1, 40), color: '#000000' } }], { pct: clamp(Math.round(h / clamp(h / 1.6, 1, 40) * 100), 100, 500), align: 'LEFT' }, { pageBreak })); flag = false; y = b.y0;
        }
        env.at = { sec: index, para: out.length }; env.tight = tight; tops.push({ ...env.at, page: s.list[n], joined: !!b.joined });
        out.push(write(b, nextBlock, y, env, { pageBreak: flag, extra, columnBreak: b.columnBreak }));
        y = b.nextY ?? b.y1;
      });
    });
    if (!out.length) out.push(w.p([], { pct: 160 }));
    const firsts = [w.sectionSetup(setup), head ? w.columns(2, head.gap, head.share) : w.columns(1)];
    if (index === 0) {
      const bodyW = f.x1 - f.x0;
      for (const [kind, ls] of [['header', run.head], ['footer', run.foot]]) if (ls.length) firsts.push(w.headFoot(kind, parasOf(linesOf(ls.flatMap((l) => l.chars)), { x0: f.x0, x1: f.x1 }, { spaced }).map((p) => para(p, { ...env, at: null }, {})).join(''), bodyW, kind === 'header' ? setup.head : setup.foot));
      if (run.number) firsts.push(w.pageNumber(run.number));
    }
    // 구역 설정은 첫 문단 맨 앞에
    out[0] = out[0].replace(/(<hp:p [^>]*>)/, (m) => `${m}<hp:run charPrIDRef="0">${firsts.join('')}</hp:run>`);
    return out.join('');
    }
  }

  /** 한 쪽의 본문을 읽는 차례대로 */
  function blocksOf(p, region, env) {
    const cols = columnsOf(p.lines, region).filter((c) => !p.tables.some((t) => c.gaps.some(([a, b]) => t.x0 < a && t.x1 > b) && t.y0 < c.y1 && t.y1 > c.y0));
    const items = []; const flowImages = [], floats = [];
    for (const im of p.images) {
      const beside = p.lines.some((l) => l.y - l.size * 0.5 > im.y0 && l.y - l.size * 0.5 < im.y1 && !cols.some((c) => c.gaps.some(([a]) => (l.x1 <= a + 1) !== (im.x1 <= a + 1)) && l.y > c.y0 && l.y < c.y1)) || p.tables.some((t) => over(t, im) > 1 || (t.y0 < im.y1 - 2 && t.y1 > im.y0 + 2)) || p.images.some((o) => o !== im && o.y0 < im.y1 - 2 && o.y1 > im.y0 + 2);
      (beside || im.back || im.under ? floats : flowImages).push(im);
    }
    // 띠: 단이 아닌 곳과 단인 곳을 위에서 아래로
    const zones = []; let y = -1e9; for (const c of [...cols].sort((a, b) => a.y0 - b.y0)) { zones.push({ y0: y, y1: c.y0 }); zones.push({ y0: c.y0, y1: c.y1, c }); y = c.y1; } zones.push({ y0: y, y1: 1e9 });
    const aside = p.tables.filter((t) => t.x1 - t.x0 < (region.x1 - region.x0) * 0.55 && t.y1 - t.y0 < 700 && !cols.length && p.lines.filter((l) => l.y - l.size * 0.4 > t.y0 && l.y - l.size * 0.4 < t.y1 && (l.ink0 > t.x1 - 1 || l.x1 < t.x0 + 1)).length > 2 && !p.tables.some((o) => o !== t && o.y0 < t.y1 && o.y1 > t.y0));
    for (const t of aside) floats.push({ kind: 'table', x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1, t });
    const things = [...p.tables.filter((t) => !aside.includes(t)).map((t) => ({ kind: 'table', x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1, t })), ...flowImages, ...p.rules.filter((r) => r.x1 - r.x0 > 60 && !written(r, p.lines) && !p.images.some((o) => r.x0 > o.x0 - 4 && r.x1 < o.x1 + 4 && r.y0 > o.y0 - 4 && r.y0 < o.y1 + 4)).map((r) => ({ kind: 'rule', ...r, y1: r.y0 }))];
    for (const z of zones) {
      const inZone = (o) => { const m = o.lines || o.kind ? (o.y0 + o.y1) / 2 : o.y - o.size * 0.4; return m > z.y0 && m <= z.y1; };
      const ls = p.lines.filter(inZone), its = things.filter(inZone);
      if (!z.c) { items.push(...stack(ls, its, region, env)); continue; }
      const { gaps } = z.c, count = gaps.length + 1, at = (o) => gaps.filter(([a, b]) => (o.x0 + o.x1) / 2 >= (a + b) / 2).length;
      const parts = Array.from({ length: count }, (_, k) => ({ x0: k ? gaps[k - 1][1] : region.x0, x1: k < count - 1 ? gaps[k][0] : region.x1 })), wide = parts.map((r) => r.x1 - r.x0), sum = wide.reduce((a, b) => a + b, 0);
      const share = Math.max(...wide) - Math.min(...wide) > sum * 0.06 ? wide.flatMap((v, k) => (k < count - 1 ? [v, gaps[k][1] - gaps[k][0]] : [v])) : null;
      parts.forEach((r, k) => { const s = stack(ls.filter((l) => at(l) === k), its.filter((o) => at(o) === k), r, env); if (k && s[0]) s[0].columnBreak = true; for (const o of s) { o.cols = count; o.gap = gaps[0][1] - gaps[0][0]; if (share) o.share = share; } items.push(...s); });
    }
    for (const im of floats) { // 자리를 정해 띄운 그림은 가장 가까운 문단에 매단다
      const host = items.filter((b) => b.kind === 'para' || b.kind === 'table').sort((a, b) => Math.abs(a.y0 - im.y0) - Math.abs(b.y0 - im.y0))[0];
      const many = p.lines.reduce((n, l) => n + (l.y > im.y0 && l.y < im.y1 && l.x0 < im.x1 && l.x1 > im.x0 ? 1 : 0), 0);
      const beside = p.lines.some((l) => l.y > im.y0 && l.y - l.size < im.y1), on = !im.apart && (im.back || im.under || many > 0 || p.tables.some((t) => over(t, im) > 4));
      const put = { ...im, wrap: im.kind === 'table' ? 'SQUARE' : on ? 'BEHIND_TEXT' : beside && !im.apart ? 'SQUARE' : 'IN_FRONT_OF_TEXT' };
      if (put.wrap === 'SQUARE') { // 옆 문단이 모두 그림을 비켜 있으면 문단 여백으로 비키고, 아래까지 이어지는 문단이 있을 때만 글이 돌아가게 한다
        const near = items.filter((b) => b.kind === 'para' && b.y0 < im.y1 && b.y1 > im.y0), left = (b) => b.x0 >= im.x1 - 2, right = (b) => b.x1 <= im.x0 + 2;
        if (near.every((b) => left(b) || right(b))) { put.wrap = 'IN_FRONT_OF_TEXT'; for (const b of near) if (right(b) && b.lines.length > 1 && b.region.x1 > im.x0) b.right = Math.max(0, b.region.x1 - Math.max(...b.lines.map((l) => l.x1)) - 1); }
      }
      if (host) (host.floats ||= []).push(put); else items.push({ ...im, region });
    }
    return items;
  }

  /** 글줄에 이어 그은 빈칸 선(이름 ____ 꼴)은 밑줄 친 빈칸으로 바꾼다 */
  function written(r, lines) {
    const l = lines.find((k) => !k.turn && r.y0 - k.y > -k.size * 0.1 && r.y0 - k.y < k.size * 0.5 && r.x0 > k.ink0 && !k.chars.some((c) => !isSpace(c.c) && c.x + c.w / 2 > r.x0 && c.x + c.w / 2 < r.x1)); if (!l) return false; (l.blanks ||= []).push(r);
    const fill = (a, b, under) => { const n = Math.min(120, Math.round((b - a) / l.size / 0.5)); for (let i = 0; i < n; i++) l.chars.push({ ...l.chars[l.chars.length - 1], c: ' ', x: a + (b - a) * i / n, w: (b - a) / n, made: true, half: true, under }); };
    if (r.x0 >= l.x1 - 2) { fill(l.x1, r.x0, false); fill(r.x0, r.x1, true); l.x1 = r.x1; } else for (const c of l.chars) if (isSpace(c.c) && c.x + c.w / 2 > r.x0 && c.x + c.w / 2 < r.x1) { c.under = true; c.made = true; c.half = true; }
    return true;
  }

  /** 위에서 아래로 쌓기. 표·그림 사이의 줄끼리만 문단으로 잇는다 */
  function stack(lines, things, region, env) {
    const out = []; let rest = [...lines].sort((a, b) => a.y - b.y || a.x0 - b.x0);
    const flush = (ls) => { if (!ls.length) return; for (const p of parasOf(row(ls), region, { spaced: env.spaced, pitch: 0 })) out.push({ ...p, region }); };
    for (const o of [...things].sort((a, b) => a.y0 - b.y0)) {
      const up = rest.filter((l) => l.y - l.size * 0.35 < o.y0 + 1 || (o.kind === 'table' && l.y - l.size * 0.35 < o.y1 && l.x1 <= o.x0 + 2)); rest = rest.filter((l) => !up.includes(l)); flush(up);
      if (o.kind === 'rule') { const p = out[out.length - 1]; if (p?.kind === 'para' && o.y0 - p.y1 < 14 && o.y0 > p.y1 - 2) p.rule = o; else out.push({ kind: 'rule', x0: o.x0, x1: o.x1, y0: o.y0, y1: o.y0 + 1, rule: o, region }); } else out.push({ ...o, region });
    }
    flush(rest);
    return out;
  }

  /** 벌어진 곳에서 나눈 줄을, 같은 높이면 다시 한 줄로(사이는 빈칸) */
  function row(ls) {
    const out = [];
    for (const l of [...ls].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
      const p = out[out.length - 1];
      if (p && !p.turn && !l.turn && Math.abs(p.y - l.y) < Math.max(p.size, l.size) * 0.3) { const [a, b] = p.x0 <= l.x0 ? [p, l] : [l, p]; const n = linesOf([...a.chars.filter((c) => !c.made), ...b.chars.filter((c) => !c.made)]); if (n.length === 1) { for (const r of [...(a.blanks || []), ...(b.blanks || [])]) written(r, n); out[out.length - 1] = n[0]; continue; } }
      out.push(l);
    }
    return out;
  }

  /** 각주 하나. 번호는 한글이 매긴다 */
  function noteXml(n, env) {
    const x0 = Math.min(...n.lines.map((l) => l.ink0)), x1 = Math.max(...n.lines.map((l) => l.x1)), ps = parasOf(n.lines, { x0, x1: Math.max(x1, env.frame.x1) }, { spaced: env.spaced });
    return w.footnote(ps.map((p, k) => { p.lines.forEach(scripts); const runs = runsOf(charsOf(p, env.spaced), { font: '바탕', size: p.lines[0].size, color: '#000000' }).filter((r) => !r.note); if (!k) runs.unshift({ mark: true, char: runs[0]?.char }); return [runs, { align: 'JUSTIFY', left: 0, indent: 0, right: 0, before: 0, pct: 130, word: true }]; }));
  }

  /** 문단 → XML */
  function para(p, env, { before = 0, pct = null, pageBreak = false, columnBreak = false, extra = '', word } = {}) {
    p.lines.forEach(scripts);
    const cs = charsOf(p, env.spaced), base = { font: '바탕', size: p.lines[0].size, color: '#000000' };
    const runs = runsOf(cs, base).map(({ text, char, note }) => note ? { xml: noteXml(note, env), char: char || base } : ({ text, char: p.nudge ? { ...char, spacing: char.spacing + p.nudge } : char }));
    if (env.at && !p.lines.some((l) => l.turn)) placed.push({ p, ...env.at });
    if (extra) runs.unshift({ xml: extra, char: runs[0]?.char || base });
    for (const im of p.floats || []) runs.unshift({ xml: floating(im, env), char: runs[0]?.char || base });
    const big = Math.max(...p.lines.map((l) => l.max));
    return w.p(runs, { align: p.align, left: p.left, indent: p.indent, right: p.right || 0, before, pct: Math.round(pct ?? (p.pitch ? clamp(p.pitch / big * 100, 60, 400) : env.usual)), word: word ?? breaksAtWords(p, env), rule: p.rule }, { pageBreak, columnBreak });
  }
  // 한글 낱말 가운데서 줄이 바뀌면 '글자' 단위로 나누는 문단이다
  function breaksAtWords(p, env) { if (!env.spaced) return true; return !p.lines.slice(0, -1).some((l, i) => !l.endSpace && HAN.test(l.chars[l.chars.length - 1].c) && HAN.test(textOf(p.lines[i + 1]).trim()[0] || '')); }

  /** 덩어리 하나 → XML. y: 바로 앞 덩어리가 끝난 자리 */
  function write(b, next, y, env, { pageBreak, extra, columnBreak }) {
    const f = env.frame, tiny = { font: '바탕', size: 1, color: '#000000' }, flags = { pageBreak, columnBreak };
    let before = columnBreak || /colCount="[2-9]"/.test(extra) ? 0 : clamp(b.y0 - y, 0, 400); if (pageBreak) before = 0; before *= Math.max(0, env.tight ?? 1);
    if (b.kind === 'para') {
      const one = b.lines.length === 1, big = Math.max(...b.lines.map((l) => l.max)), room = next && next.y0 > b.y0 && !next.columnBreak ? next.y0 - b.y0 : 0; let pct = null;
      if (one) { pct = env.usual; const got = room / big * 100; if (room && got < env.usual) pct = clamp(got, 80, env.usual); else if (room && got < 235 && !next.lines?.[0]?.turn) pct = got; }
      b.nextY = b.y0 + (one ? big * pct / 100 : b.pitch * b.lines.length);
      return para(b, env, { ...flags, before, pct, extra });
    }
    if (b.kind === 'rule') { b.nextY = b.y0 + 2; return w.p([{ xml: extra, text: '', char: tiny }], { pct: 100, before, rule: b.rule }, flags); }
    const float = (b.floats || []).map((im) => floating(im, env)).join('');
    const mid = Math.abs((b.x0 + b.x1) / 2 - (b.region.x0 + b.region.x1) / 2) < 4 && b.x0 - b.region.x0 > 6, wide = b.x1 - b.x0 > b.region.x1 - b.region.x0 - 3;
    const shape = { align: mid ? 'CENTER' : 'LEFT', left: mid || wide ? 0 : Math.max(0, b.x0 - b.region.x0), pct: 100, before };
    b.nextY = b.y1;
    if (b.kind === 'image') return w.p([{ xml: extra + float + w.picture(b), char: tiny }], shape, flags);
    const ctrl = (b.floats || []).length + (extra ? 1 : 0) + (env.at && env.at.para === 0 && !env.at.cell ? HEADS : 0);
    const flow = b.t.flow || b.y1 - b.y0 > (f.y1 - f.y0) * 0.97;
    return w.p([{ xml: extra + float + table(b.t, { ...env, at: env.at && !env.at.cell ? { ...env.at, ctrl } : null }, { inline: !flow, x: flow ? Math.max(0, b.x0 - b.region.x0) : 0, repeat: b.t.repeat }), char: tiny }], flow ? { ...shape, align: 'LEFT', left: 0 } : shape, flags);
  }

  /** 자리를 정해 띄운 그림·표 */
  function floating(im, env) { return im.kind === 'table' ? table(im.t, { ...env, at: null }, { paper: im.wrap || 'SQUARE' }) : w.picture(im, { inline: false, x: im.x0, y: im.y0, wrap: im.wrap }); }

  function table(t, env, o) {
    [...t.cells].sort((a, b) => a.row - b.row || a.col - b.col).forEach((c, index) => {
      const lines = c.lines || [], its = c.items || [];
      const x0 = Math.min(c.x1, ...lines.map((l) => l.x0), ...its.map((i) => i.x0)) - c.x0, ink = lines.length ? c.x1 - Math.max(...lines.map((l) => l.x1)) : 5;
      const l = clamp(Math.floor(x0 * 10) / 10, 0, 5.1), r = clamp(Math.min(ink - 0.3, Math.max(l, 1.4)), 0, 5.1);
      const region = { x0: c.x0 + l, x1: c.x1 - r };
      const list = c.list || []; let rest = c.list ? [] : [...lines];
      const flush = (ls) => { for (const p of ls.length ? parasOf(row(ls), region, { spaced: env.spaced, tight: Math.max(0.1, l + r - 2.8) }) : []) list.push(p); };
      if (!c.list) for (const i of [...its].sort((a, b) => a.y0 - b.y0)) { const up = rest.filter((q) => q.y - q.size * 0.35 < i.y0 + 1); rest = rest.filter((q) => !up.includes(q)); flush(up); list.push({ ...i, region }); }
      flush(rest); c.list = list;
      const top = list.length ? Math.min(...list.map((b) => b.y0)) - c.y0 : 0, bottom = list.length ? c.y1 - Math.max(...list.map((b) => b.y1)) : 0;
      c.valign = Math.abs(top - bottom) <= Math.max(4, (c.y1 - c.y0) * 0.12) ? 'CENTER' : top < bottom ? 'TOP' : 'BOTTOM';
      const m = clamp(Math.min(top, bottom) - 0.5, 0, 1.4), ps = list.filter((b) => b.kind === 'para');
      // 글꼴 폭이 조금 달라도 한 줄이 두 줄로 넘치지 않게 여유를 둔다. 이어진 문단이 있으면 폭을 그대로 지킨다
      const solid = ps.some((b) => b.lines.length > 1), mid = ps.length && ps.every((b) => b.align === 'CENTER'), rr = solid ? r : clamp(ink - 2, 0, 5.1);
      c.margin = mid && !solid ? { l: Math.min(clamp(l - 2, 0, 5.1), rr), r: Math.min(clamp(l - 2, 0, 5.1), rr), t: m, b: m } : { l, r: solid ? Math.max(0, rr - 1) : rr, t: m, b: m };
      if (c.thin) { c.margin.r = Math.min(c.margin.r, 0.3); if (mid) c.margin.l = Math.min(c.margin.l, 0.3); }
      let y = c.valign === 'TOP' ? c.y0 + m : list[0]?.y0 ?? 0;
      c.body = list.map((b, k) => { const s = b.kind === 'para' && b.lines.length === 1 && !list[k + 1]; b.box = c; const xml = write(b, list[k + 1], y, { ...env, usual: s ? 100 : Math.min(env.usual, 160), frame: { ...env.frame, y0: c.y0, y1: 1e9 }, at: env.at && { ...env.at, cell: index + 1, inner: k } }, { pageBreak: false, extra: '' }); y = b.nextY ?? b.y1; return xml; }).join('') || w.p([{ text: '', char: { font: '바탕', size: clamp(Math.min(10, (c.y1 - c.y0) * 0.6), 1, 10), color: '#000000' } }], { pct: 100, align: 'CENTER' });
    });
    return w.table(squeeze(t, env.tight ?? 1), o);
  }

  /** 쪽이 넘칠 때는 표 안의 빈 줄(글 없는 가로 띠)부터 낮춘다 */
  function squeeze(t, tight) {
    if (tight >= 1) return t;
    const cut = Array.from({ length: t.rows }, (_, r) => { const cs = t.cells.filter((c) => c.row <= r && c.row + c.rs > r); return cs.every((c) => c.rs === 1 && !c.lines?.length && !c.items?.length) ? (t.ys[r + 1] - t.ys[r]) * (1 - Math.max(0.3, tight)) : 0; });
    if (!cut.some(Boolean)) return t;
    let sum = 0; const ys = t.ys.map((y, k) => { const v = y - sum; sum += cut[k] || 0; return v; });
    return { ...t, ys, cells: t.cells.map((c) => ({ ...c, y0: ys[c.row], y1: ys[c.row + c.rs] })) };
  }

  /** 뒤집히거나 눕혀 놓은 그림을 바로 놓는다 */
  function turn(px, im) {
    if (!im.turned && !im.flipY && !im.flipX) return [px.rgba, px.w, px.h];
    const { w: a, h: b, rgba } = px, swap = im.turned, W = swap ? b : a, H = swap ? a : b, src = new Uint32Array(rgba.buffer, rgba.byteOffset, a * b), out = new Uint32Array(W * H), m = im.m;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let u, v; if (!swap) { u = im.flipX ? a - 1 - x : x; v = im.flipY ? b - 1 - y : y; } else { u = m[1] > 0 ? y : a - 1 - y; v = m[2] < 0 ? x : b - 1 - x; if (m[2] > 0) v = b - 1 - x; } out[y * W + x] = src[v * a + u]; }
    return [new Uint8Array(out.buffer), W, H];
  }
}
