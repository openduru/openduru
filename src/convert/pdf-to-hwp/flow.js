// 글자 → 줄 → 문단. 줄이 끝까지 찼는지, 들여쓰기·글머리·줄 사이가 이어지는지를 보고 한 문단으로 잇는다.
const isSpace = (c) => /^[\s\u00a0\u3000]*$/.test(c);
const CJK = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
const HANGUL = /[\uac00-\ud7af]/;
export const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
/** 가장 많은 값(반올림해서 센다) */
export function mode(a, unit = 1) { const m = new Map(); let best = null, n = 0; for (const v of a) { const k = Math.round(v / unit) * unit, c = (m.get(k) || 0) + 1; m.set(k, c); if (c > n) { n = c; best = k; } } return best; }

/** 같은 자리에 겹쳐 찍은 글자(굵게 흉내·그림자)를 하나로 */
export function dedupe(chars) {
  const seen = new Map(), out = [];
  for (const c of chars) {
    const kx = Math.round(c.x / 4), ky = Math.round(c.y / 4); let twin = null;
    for (let a = -1; a <= 1 && !twin; a++) for (let b = -1; b <= 1 && !twin; b++) twin = (seen.get(`${c.c}|${kx + a}|${ky + b}`) || []).find((d) => Math.abs(d.x - c.x) < c.size * 0.12 && Math.abs(d.y - c.y) < c.size * 0.12 && Math.abs(d.size - c.size) < 0.5);
    if (twin && isSpace(c.c)) continue;
    if (twin) { if (twin.color !== c.color) twin.color = c.color; else if (Math.abs(twin.x - c.x) > 0.05 || Math.abs(twin.y - c.y) > 0.05) twin.bold = true; /* 그림자면 위에 찍은 색을 쓴다 */ if (twin.hidden && !c.hidden) Object.assign(twin, c); continue; }
    const k = `${c.c}|${kx}|${ky}`; if (!seen.has(k)) seen.set(k, []); seen.get(k).push(c); out.push(c);
  }
  return out;
}

/** 글자들을 줄로 묶는다. 줄 = { chars, x0, x1(끝 빈칸 빼고), y(바탕선), size, endSpace, turn } */
export function linesOf(chars, { gapSplit = Infinity } = {}) {
  const flat = chars.filter((c) => !c.turn), turned = chars.filter((c) => c.turn), rows = [];
  // 큰 글자부터 줄을 세우고 작은 글자(위 첨자 등)를 붙인다
  const solid = flat.filter((c) => !isSpace(c.c)).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const c of solid) {
    let best = null;
    for (let k = rows.length - 1; k >= 0 && k > rows.length - 8; k--) {
      const r = rows[k], big = Math.max(r.size, c.size), d = Math.abs(r.y - c.y);
      const same = d <= big * 0.22 || (Math.min(r.size, c.size) < big * 0.8 && d < big * 0.55 && (c.x > r.x0 - big && c.x < r.x1 + big));
      if (same && (!best || d < Math.abs(best.y - c.y))) best = r;
    }
    if (best) { best.chars.push(c); if (c.size > best.size * 1.15) { best.y = c.y; best.size = c.size; } best.x0 = Math.min(best.x0, c.x); best.x1 = Math.max(best.x1, c.x + c.w); }
    else rows.push({ chars: [c], y: c.y, size: c.size, x0: c.x, x1: c.x + c.w });
  }
  // 위 첨자만 먼저 줄이 되었으면 제 줄에 붙인다
  for (let i = rows.length - 1; i >= 0; i--) {
    const a = rows[i], home = rows.find((r) => r !== a && a.size < r.size * 0.8 && Math.abs(a.y - r.y) < r.size * 0.55 && a.x0 > r.x0 - r.size && a.x1 < r.x1 + r.size);
    if (home) { home.chars.push(...a.chars); home.x0 = Math.min(home.x0, a.x0); home.x1 = Math.max(home.x1, a.x1); rows.splice(i, 1); }
  }
  const blanks = [];
  for (const c of flat) if (isSpace(c.c)) {
    let best = null;
    for (const r of rows) { const d = Math.abs(r.y - c.y); if (d <= Math.max(r.size, c.size) * 0.3 && (!best || d < Math.abs(best.y - c.y))) best = r; }
    if (best) best.chars.push(c); else blanks.push(c);
  }
  const out = [];
  for (const r of rows) {
    r.chars.sort((a, b) => a.x - b.x || (isSpace(a.c) ? -1 : 0));
    let part = [];
    const flush = () => { const l = lineOf(part); if (l) out.push(l); part = []; };
    let last = null;
    for (const c of r.chars) {
      if (last && c.x - (last.x + last.w) > gapSplit * r.size) flush();
      part.push(c); if (!isSpace(c.c)) last = c;
    }
    flush();
  }
  // 돌려 쓴 글: 같은 방향끼리 이어 한 줄로
  const turns = new Map();
  for (const c of turned) { const up = c.turn > 45 && c.turn < 135, down = c.turn > 225 && c.turn < 315, k = up || down ? `${c.turn}|${Math.round(c.x / (c.size * 0.6))}` : `${c.turn}|${Math.round((c.x * Math.sin(c.turn * Math.PI / 180) + c.y * Math.cos(c.turn * Math.PI / 180)) / (c.size * 0.6))}`; if (!turns.has(k)) turns.set(k, []); turns.get(k).push(c); }
  for (const cs of turns.values()) {
    const t = cs[0].turn, along = (c) => c.x * Math.cos(t * Math.PI / 180) - c.y * Math.sin(t * Math.PI / 180); cs.sort((a, b) => along(a) - along(b));
    if (!cs.some((c) => !isSpace(c.c))) continue;
    const xs = cs.map((c) => c.x), ys = cs.map((c) => c.y), size = median(cs.map((c) => c.size));
    out.push({ chars: cs, x0: Math.min(...xs) - (t === 90 ? size : 0), x1: Math.max(...xs) + size * 0.2, y: Math.min(...ys) + size, y1: Math.max(...ys), size, endSpace: false, turn: t });
  }
  return out.sort((a, b) => a.y - b.y || a.x0 - b.x0);
}

const clamp = (a, b, v) => Math.min(b, Math.max(a, v));
function lineOf(part) {
  let a = 0, b = part.length;
  while (b && isSpace(part[b - 1].c)) b--;
  if (!b) return null;
  const endSpace = b < part.length, solid = part.slice(0, b).filter((c) => !isSpace(c.c)), cs = part.slice(a, b);
  // 빈칸 글자가 없는 PDF: 벌어진 곳에 빈칸을 넣는다
  const gaps = []; for (let i = 1; i < cs.length; i++) if (!isSpace(cs[i].c) && !isSpace(cs[i - 1].c)) gaps.push((cs[i].x - cs[i - 1].x - cs[i - 1].w) / Math.max(cs[i].size, 1));
  const usual = clamp(0, 0.7, gaps.length < 5 ? Math.min(...gaps, median(gaps)) : median(gaps)), out = [];
  cs.forEach((c, i) => {
    const p = cs[i - 1];
    if (p) {
      const gap = c.x - p.x - p.w, em = Math.max(c.size, p.size);
      if (!isSpace(c.c) && !isSpace(p.c)) {
        const lat = !CJK.test(c.c) && !CJK.test(p.c), need = lat ? Math.max(0.13, usual + 0.11) : Math.max(0.17, usual + 0.13);
        if (gap > em * need && !(gap < em * 0.28 && /^[.,)\]’”]/.test(c.c))) { const n = Math.min(60, Math.max(1, Math.round(gap / em / (gap > em * 1.2 ? 0.5 : 5)))); for (let k = 0; k < n; k++) out.push({ ...p, c: ' ', x: p.x + p.w + gap * k / n, w: gap / n, made: true, half: gap > em * 1.2 }); }
      } else if (gap > em * 1.2) { // 탭처럼 크게 벌어진 곳은 반각 빈칸(half)으로 채운다
        const n = Math.min(60, Math.round(gap / em / 0.5)); for (let k = 0; k < n; k++) out.push({ ...p, c: ' ', x: p.x + p.w + gap * k / n, w: gap / n, made: true, half: gap > em * 1.2 }); }
    }
    out.push(isSpace(c.c) && c.c !== '\u3000' ? { ...c, c: c.c === '\u00a0' ? '\u00a0' : ' ' } : c);
  });
  const w = new Map(); for (const c of solid) { const k = Math.round(c.size * 2) / 2; w.set(k, (w.get(k) || 0) + c.c.length); }
  const size = [...w].sort((p, q) => q[1] - p[1])[0][0], max = Math.max(...solid.map((c) => c.size));
  const body = solid.filter((c) => Math.abs(c.size - max) < max * 0.15);
  return { chars: out, x0: out[0].x, ink0: solid[0].x, x1: solid[solid.length - 1].x + solid[solid.length - 1].w, y: median(body.map((c) => c.y)), size, max, endSpace, turn: 0 };
}
export const textOf = (l) => l.chars.map((c) => c.c).join('');

const BULLET = /^\s*(?:[□■○●◦∙•▪▫◆◇▶▷►☞※★☆✓✔❍❏❑◈▣◎￭⦁·󰏚-󰏿\ue000-\uf8ff]|[-–—‐*＊]\s*(?=\S)|[ㅇoO][ \t]+(?=\S)|[⇨⇒→➡➔➢➤▸►]|[①-⑳㉠-㉻ⓐ-ⓩ㈀-㈜⑴-⒇]|\(?(?:\d{1,2}|[가-하]|[a-zA-Z]|[ivxIVX]{1,4})[.)](?=\s|[가-힣(])(?!\s*\d{1,2}\s*\.)|\[(?:서식|별표|붙임|별지)|<\s*\S|\[\s*[√✓∨]?\s*\]|제\s?\d+(?:조|장|절|관|편)(?:의\d+)?[\s(]|(?:붙임|별첨|비고|주)\s?\d*\s?[.:)])/u;
export const startsList = (t) => BULLET.test(t);

/**
 * 한 칸(또는 단) 안의 줄 → 문단. region: { x0, x1 } 글이 들어가는 폭.  spaced: 이 PDF가 줄 끝의 빈칸을 남기는지
 * 문단 = { kind:'para', lines, align, left(왼쪽 여백), indent(첫 줄), pitch(줄 사이) }
 */
export function parasOf(lines, region, { spaced = false, pitch = 0, tight = 0 } = {}) {
  const out = []; let cur = null;
  const width = region.x1 - region.x0;
  const unit = (l, whole) => { // 다음 줄에서 앞 줄로 올라갈 수 있었을 가장 짧은 덩어리의 폭
    let end = 0, on = false;
    for (const c of l.chars) { if (isSpace(c.c)) { if (on) break; continue; } on = true; end = c.x + c.w; if (!whole && CJK.test(c.c)) break; }
    return end - l.ink0;
  };
  const centred = (l) => Math.abs((l.ink0 + l.x1) / 2 - (region.x0 + region.x1) / 2) < Math.max(1.5, l.size * 0.45);
  const joins = (p, l) => {
    const a = p.lines[p.lines.length - 1], n = p.lines.length, em = l.size, d = l.y - a.y;
    if (a.turn || l.turn || a.box || l.box) return false;
    if (d < em * 0.5) return false; // 같은 높이에 따로 놓인 글
    if (Math.abs(a.size - l.size) > Math.max(a.size, l.size) * 0.12) return false;
    if (n > 1 ? d > (a.y - p.lines[0].y) / (n - 1) * 1.18 + 0.6 : d > Math.max(em * 2.3, pitch * 1.15)) return false;
    const t = textOf(l);
    const word = a.endSpace || !spaced || !CJK.test(t.trim()[0] || ''), both = centred(a) && centred(l) && a.ink0 - region.x0 > em * 0.5;
    const room = (both ? width + tight - (a.x1 - a.ink0) : region.x1 - a.x1) - (a.endSpace || !spaced ? em * 0.22 : 0);
    const need = unit(l, word), slack = Math.min(em * 0.35, 3);
    if (room > need + slack) return false; // 앞 줄에 자리가 남았는데도 줄이 바뀌었다
    if (startsList(t) && !(n > 1 && Math.abs(l.x0 - a.x0) < em * 0.15 && !startsList(textOf(p.lines[0])) && /^\s*[(\d]/.test(t))) return false;
    if (centred(a) && centred(l) && a.ink0 - region.x0 > em * 0.8) return true;
    const dx = l.x0 - (n > 1 ? a.x0 : p.lines[0].x0);
    if (n > 1) return Math.abs(dx) < em * 0.45;
    if (dx > 0) return dx < em * 0.45 || (startsList(textOf(a)) || /^\s*\S{1,8}\s*[:：]/.test(textOf(a))) && dx < Math.min(em * 9, width * 0.5);
    return -dx < Math.min(em * 4.5, width * 0.4);
  };
  for (const l of lines) {
    if (cur && joins(cur, l)) { cur.lines.push(l); continue; }
    out.push(cur = { kind: 'para', lines: [l] });
  }
  for (const p of out) shape(p, region, centred, tight);
  return out;
}

/** 문단 모양: 정렬, 여백, 들여쓰기, 줄 사이 */
function shape(p, region, centred, tight) {
  const ls = p.lines, f = ls[0], em = f.size, n = ls.length, width = region.x1 - region.x0;
  p.x0 = Math.min(...ls.map((l) => l.x0)); p.x1 = Math.max(...ls.map((l) => l.x1)); p.y0 = f.y - f.max * 0.86; p.y1 = ls[n - 1].y + ls[n - 1].max * 0.14;
  if (f.turn) p.y1 = f.y1;
  p.pitch = n > 1 ? (ls[n - 1].y - f.y) / (n - 1) : 0;
  p.left = 0; p.indent = 0; p.align = 'JUSTIFY';
  const lGap = f.ink0 - region.x0, rGap = region.x1 - f.x1;
  const wide = ls.some((l) => l.x1 - l.ink0 > width * 0.93);
  if (ls.every(centred) && (n > 1 ? ls.some((l) => l.ink0 - region.x0 > em * 0.6) && !(Math.abs(ls[0].x0 - ls[1].x0) < em * 0.2) : lGap > em * 0.6 || (tight && lGap > 1.5)) && (n > 1 || !wide)) p.align = 'CENTER';
  else if (rGap < em * 0.5 && lGap > Math.max(em * 3, width * 0.25) && ls.every((l) => region.x1 - l.x1 < em * 0.5) && (n === 1 || Math.abs(ls[0].x0 - ls[1].x0) > em * 0.3)) p.align = 'RIGHT';
  else {
    const rest = n > 1 ? median(ls.slice(1).map((l) => l.x0)) : f.x0;
    p.indent = f.x0 - rest; p.left = Math.max(0, Math.min(rest, f.x0) - region.x0); // 내어쓰기면 첫 줄이 왼쪽 여백에, 나머지 줄이 그만큼 들어간 곳에 놓인다
    if (p.left < em * 0.12) p.left = 0;
    if (Math.abs(p.indent) < em * 0.12) p.indent = 0;
  }
  if (p.align !== 'JUSTIFY') for (const l of ls) while (l.chars.length && isSpace(l.chars[0].c)) l.chars.shift();
}

/** 문단의 글자를 이어 붙인다. 줄이 바뀐 곳에 빈칸이 있어야 하는지도 정한다 */
export function charsOf(p, spaced) {
  const out = [];
  p.lines.forEach((l, i) => {
    if (i) {
      const a = p.lines[i - 1], x = a.chars[a.chars.length - 1], y = l.chars.find((c) => !isSpace(c.c));
      let gap = a.endSpace;
      if (!gap && !spaced) gap = CJK.test(x.c) && CJK.test(y.c) ? HANGUL.test(x.c) && HANGUL.test(y.c) : !/[-‐/(]$/.test(x.c) || !/[a-z\d]/i.test(y.c); // 빈칸을 남기지 않는 PDF: 한글은 낱말에서 줄을 바꾼 것으로 본다
      if (!gap && spaced && !CJK.test(x.c) && !CJK.test(y.c) && /[a-z,.;:]/i.test(x.c) && /[a-z]/i.test(y.c)) gap = true;
      if (gap) out.push({ ...x, c: ' ', x: x.x + x.w, made: true, brk: true });
      const s = [...l.chars]; while (s.length && isSpace(s[0].c)) s.shift();
      out.push(...s);
    } else out.push(...l.chars);
  });
  return out;
}
/** 두 단 찾기. rows: 본문 줄(벌어진 곳에서 나눈 것). → 가운데 빈 띠 { x0, x1, y0, y1 } 목록 */
export function columnsOf(rows, box) {
  const w = box.x1 - box.x0; if (rows.length < 10 || w < 200) return [];
  const many = manyColumns(rows, box, w); if (many.length) return many;
  let best = null;
  for (let x = box.x0 + w * 0.2; x <= box.x0 + w * 0.8; x += 2) {
    const L = rows.filter((r) => r.x1 <= x + 1), R = rows.filter((r) => r.ink0 >= x - 1), X = rows.filter((r) => r.x1 > x + 1 && r.ink0 < x - 1);
    if (L.length < 5 || R.length < 5) continue;
    const g0 = Math.max(...L.map((r) => r.x1)), g1 = Math.min(...R.map((r) => r.ink0)), score = Math.min(L.length, R.length) - X.length * 0.7 + Math.min(4, (g1 - g0) / 8);
    if (g1 - g0 > 5 && (!best || score > best.score)) best = { score, x, g0, g1, X };
  }
  if (!best || best.score < 3) return [];
  // 가운데를 가로지르는 줄에서 끊어, 양쪽에 줄이 넉넉한 띠만 단으로 본다
  const cuts = [-1e9, ...best.X.map((r) => r.y).sort((a, b) => a - b), 1e9], out = [];
  for (let i = 1; i < cuts.length; i++) {
    const inside = rows.filter((r) => r.y > cuts[i - 1] + 1 && r.y < cuts[i] - 1), L = inside.filter((r) => r.x1 <= best.x + 1), R = inside.filter((r) => r.ink0 >= best.x - 1);
    if (L.length < 4 || R.length < 4) continue;
    const full = (s, a, b) => s.filter((r) => r.x1 - r.ink0 > (b - a) * 0.55).length / s.length;
    if (full(L, box.x0, best.g0) < 0.45 || full(R, best.g1, box.x1) < 0.45) continue;
    out.push({ gaps: [[best.g0, best.g1]], y0: Math.min(...inside.map((r) => r.y - r.size)), y1: Math.max(...inside.map((r) => r.y + r.size * 0.2)) });
  }
  return out;
}
/** 세 단에서 다섯 단: 줄 시작 자리가 단마다 뭉치고, 단의 폭이 서로 비슷하고, 단마다 줄이 꽉 차 있을 때만 단으로 본다 */
function manyColumns(rows, box, w) {
  const at = []; for (const r of [...rows].sort((a, b) => a.ink0 - b.ink0)) { const g = at[at.length - 1]; if (g && r.ink0 - g.x < 4) g.rows.push(r); else at.push({ x: r.ink0, rows: [r] }); }
  const starts = []; for (const g of at.filter((k) => k.rows.length >= 6)) { const l = starts[starts.length - 1]; if (l && g.x - l.x < w * 0.12) { if (g.rows.length > l.rows.length * 2) starts[starts.length - 1] = g; } else starts.push(g); } // 들여 쓴 줄은 앞 단에 든다
  const n = starts.length; if (n < 3 || n > 5) return [];
  const step = (starts[n - 1].x - starts[0].x) / (n - 1); if (starts.some((s, k) => k && Math.abs(s.x - starts[k - 1].x - step) > step * 0.08)) return [];
  const of = (r) => { for (let k = n - 1; k >= 0; k--) if (r.ink0 >= starts[k].x - 3) return k; return 0; };
  const cross = (r) => { const k = of(r); return k < n - 1 && r.x1 > starts[k + 1].x - 1; };
  const cuts = [-1e9, ...rows.filter(cross).map((r) => r.y).sort((a, b) => a - b), 1e9], out = [];
  for (let i = 1; i < cuts.length; i++) {
    const inside = rows.filter((r) => r.y > cuts[i - 1] + 1 && r.y < cuts[i] - 1), cols = starts.map((_, k) => inside.filter((r) => of(r) === k)); if (cols.some((c) => c.length < 4)) continue;
    const ends = cols.map((c) => Math.max(...c.map((r) => r.x1))), gaps = starts.slice(1).map((s, k) => [ends[k], s.x]); if (gaps.some(([a, b]) => b - a < 5)) continue;
    if (cols.some((c, k) => c.filter((r) => r.x1 - r.ink0 > (ends[k] - starts[k].x) * 0.6).length < c.length * 0.45 || ends[k] - starts[k].x < step * 0.6)) continue;
    out.push({ gaps, y0: Math.min(...inside.map((r) => r.y - r.size)), y1: Math.max(...inside.map((r) => r.y + r.size * 0.2)) });
  }
  return out;
}
export { isSpace };
