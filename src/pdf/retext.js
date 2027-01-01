// PDF에 있는 글 고치기. 쪽의 글자를 줄과 문단으로 묶고, 고친 글을 다시 줄로 나눠 '뺄 글자'와 '적을 글자'의 목록(고침)을 만든다.
// 고침 { rm: [글자 번호…], put: [[본뜰 글자 번호, 코드 | -1, 글자, x, y]…] }은 차례대로 쌓이고, 쪽을 그리거나 저장할 때마다 원본에 다시 한다.
import { PDFDict, PDFName, PDFStream, decodePDFRawStream, PDFRawStream } from 'pdf-lib';
import { appendTo, walkPage, Unsure } from './content.js';

const r2 = (v) => Math.round(v * 100) / 100, HAN = /[\u1100-\u11ff\u2e80-\ud7a3\uf900-\ufaff\uff00-\uffef]/;

/** 쪽의 보이는 글자들 */
export function glyphsOf(doc, page) {
  const list = [], rules = [];
  // 가로줄·세로줄과 칠한 네모의 가장자리: 표 칸이 다르면 문단도 다르다
  const path = ({ points: p, box }) => { if (p.length > 400) return false; for (let i = 1; i < p.length; i++) if (!p[i][2]) rules.push([p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]]); if (box[2] - box[0] > 4 && box[3] - box[1] > 4 && p.length === 4) rules.push([p[3][0], p[3][1], p[0][0], p[0][1]]); return false; };
  const { end } = walkPage(doc, page, { glyph: (g) => { list.push(g); return false; }, path });
  return { list, end, rules };
}

/** 글 조각(text.js)의 from~to번째 글자가 차지하는 네모를 글자 자리로 정확히 잰다. 맞춰 볼 수 없으면 null */
export function exactQuad(list, p, from, to) {
  const near = list.filter((g) => { const x = g.m[4] - p.x, y = g.m[5] - p.y, a = x * p.ux + y * p.uy, h = -x * p.uy + y * p.ux; return Math.abs(h) < 0.35 * p.size && a > -0.3 * p.size && a < p.w + 0.05 * p.size; }).map((g) => ({ g, a: (g.m[4] - p.x) * p.ux + (g.m[5] - p.y) * p.uy, w: g.w * Math.hypot(g.m[0], g.m[1]) })).sort((x, y) => x.a - y.a);
  const plain = (s) => s.normalize('NFKC').replace(/[\s\u0000-\u001f]/g, ''), want = plain(p.s), a = plain(p.s.slice(0, from)).length, b = a + plain(p.s.slice(from, to)).length; let n = 0, lo = Infinity, hi = -Infinity;
  if (plain(near.map((x) => x.g.u || '').join('')) !== want || a === b) return null;
  for (const x of near) { const k = plain(x.g.u || '').length; if (k && n + k > a && n < b) { lo = Math.min(lo, x.a); hi = Math.max(hi, x.a + x.w); } n += k; }
  const at = (l, h) => [r2(p.x + p.ux * l + p.vx * h), r2(p.y + p.uy * l + p.vy * h)], u = p.size * 0.86, d = -p.size * 0.22; return lo < hi ? [...at(lo, u), ...at(hi, u), ...at(lo, d), ...at(hi, d)] : null;
}

/** 글자 → 문단. 문단 { cos, sin, lines: [{ b, chars }], left, right, size, pitch, just, text, soft } 글자 { u, a, w, g, more } (a: 글이 가는 쪽, b: 위쪽) */
export function blocksOf(list, rules = []) {
  const groups = new Map(), seen = new Map();
  for (const g of list) {
    const [ma, mb, mc, md, x, y] = g.m, up = Math.hypot(mc, md), along = Math.hypot(ma, mb); if (g.st.tr === 3 || g.st.tr === 7 || up < 0.5 || !along || !g.u || /^[\u0000-\u001f]$/.test(g.u)) continue;
    const cos = ma / along, sin = mb / along, key = `${Math.round(Math.atan2(sin, cos) * 180 / Math.PI)}`, a = x * cos + y * sin, b = -x * sin + y * cos;
    const c = { u: g.u === '\u00a0' ? ' ' : g.u, a, b, w: g.w * along, size: up, g, more: [] };
    // 굵게 보이려고 조금씩 옮겨 거듭 찍은 글자는 하나로 본다
    const cell = `${key}|${g.u}|${Math.round(a / up)}|${Math.round(b / up)}`, same = c.u !== ' ' && (seen.get(cell) || []).find((o) => Math.abs(o.a - a) < 0.12 * up && Math.abs(o.b - b) < 0.12 * up && Math.abs(o.size - up) < 0.1 * up);
    if (same) { same.more.push(g); continue; } seen.set(cell, [...(seen.get(cell) || []), c]);
    if (!groups.has(key)) groups.set(key, { cos, sin, chars: [] }); groups.get(key).chars.push(c);
  }
  const out = [];
  for (const { cos, sin, chars } of groups.values()) {
    const flat = [], up = []; for (const [x1, y1, x2, y2] of rules) { const a = x1 * cos + y1 * sin, b = -x1 * sin + y1 * cos, c = x2 * cos + y2 * sin, d = -x2 * sin + y2 * cos; if (Math.abs(b - d) < 0.5 && Math.abs(a - c) > 6) flat.push([Math.min(a, c), Math.max(a, c), b]); else if (Math.abs(a - c) < 0.5 && Math.abs(b - d) > 6) up.push([a, Math.min(b, d), Math.max(b, d)]); }
    const walled = (top, low) => flat.some(([l, r, b]) => b < top.b - 0.05 * top.size && b > low.b + 0.6 * low.size && l < Math.min(top.right, low.right) - 1 && r > Math.max(top.left, low.left) + 1 && r - l > 0.8 * Math.min(top.right - top.left, low.right - low.left) && !under(top, b, r - l));
    const under = (l, b, w) => l.b - b < 0.25 * l.size && Math.abs(w - (l.right - l.left)) < 0.6 * l.size; // 밑줄은 칸 선이 아니다
    const fence = (p, c, l) => c.a - p.a - p.w > 0.05 * l.size && up.some(([a, lo, hi]) => a > p.a + p.w * 0.6 && a < c.a + c.w * 0.2 && lo < l.b + 0.2 * l.size && hi > l.b + 0.4 * l.size);
    // 줄로 묶기
    const lines = []; let open = [];
    for (const c of chars.sort((p, q) => q.b - p.b || p.a - q.a)) {
      open = open.filter((l) => l.b - c.b < 1.2 * l.size); const l = open.find((o) => Math.abs(o.b - c.b) < 0.28 * Math.max(o.size, c.size));
      if (l) { l.chars.push(c); l.size = Math.max(l.size, c.size); } else { const n = { b: c.b, size: c.size, chars: [c] }; lines.push(n); open.push(n); }
    }
    const parts = [];
    for (const l of lines) {
      l.chars.sort((p, q) => p.a - q.a); let cur = [];
      const flush = () => { while (cur.length && cur[0].u === ' ') cur.shift(); if (cur.some((c) => c.u !== ' ')) parts.push({ b: l.b, size: median(cur.map((c) => c.size)), chars: cur, left: cur[0].a, right: endOf(cur) }); cur = []; };
      for (const c of l.chars) {
        const p = [...cur].reverse().find((x) => x.u !== ' ') || cur[cur.length - 1];
        if (p) { const gap = c.a - (p.a + p.w), last = cur[cur.length - 1]; if (c.u !== ' ' && (gap > 1.6 * l.size || fence(p, c, l))) flush(); else if (c.u !== ' ' && last.u !== ' ' && c.a - last.a - last.w > 0.18 * l.size) cur.push({ u: ' ', a: last.a + last.w, b: l.b, w: c.a - last.a - last.w, size: l.size, g: null, more: [], from: last.g }); }
        cur.push(c);
      }
      flush();
    }
    // 문단으로 묶기: 왼쪽이 같고 줄 사이가 고른 줄들
    parts.sort((p, q) => q.b - p.b || p.left - q.left); const taken = new Set();
    for (const first of parts) {
      if (taken.has(first)) continue; const run = [first]; taken.add(first);
      for (;;) {
        const l = run[run.length - 1], pitch = run.length > 1 ? run[run.length - 2].b - l.b : 0;
        const next = parts.find((n) => !taken.has(n) && n.b < l.b - 0.5 * l.size && l.b - n.b < 2.6 * l.size && n.left < l.right && n.right > l.left && Math.abs(n.size - l.size) < 0.06 * l.size);
        if (!next || walled(l, next) || (pitch && Math.abs(l.b - next.b - pitch) > 0.12 * pitch)) break;
        if (run.length > 1 ? Math.abs(next.left - run[1].left) > 0.35 * l.size : Math.abs(next.left - l.left) > 4 * l.size) break;
        run.push(next); taken.add(next);
      }
      const right = Math.max(...run.map((l) => l.right)); let cur = [];
      const flush = () => { if (cur.length) out.push(block(cur, right, cos, sin)); cur = []; };
      run.forEach((l, i) => {
        const p = run[i - 1];
        // 다음 줄 첫 낱말이 들어갈 자리가 있었는데도 줄이 바뀌었거나, 셋째 줄부터 첫머리가 달라지면 새 문단이다
        if (p) { const word = l.chars.findIndex((c) => c.u === ' '), w = (word < 0 ? l.right : l.chars[word].a) - l.left; if (right - p.right > w + 0.6 * l.size || (run.length === 2 && Math.abs(l.left - p.left) > 0.35 * l.size && right - p.right > 1.2 * l.size)) flush(); }
        cur.push(l);
      });
      flush();
    }
  }
  // 줄 끝에 빈칸을 적는 PDF인가. 아니면 줄이 바뀐 곳은 빈칸으로 본다
  const ends = out.flatMap((b) => b.lines.slice(0, -1)).map((l) => l.chars[l.chars.length - 1].u === ' '), spaced = ends.some(Boolean);
  // 빈칸을 적지 않는 PDF: 줄마다 다음 글자 하나도 더 들어갈 자리가 없으면 글자 가운데서 줄을 바꾼 글이다
  const tight = (b) => { const sp = b.lines.flatMap((l) => l.chars.map((c, i) => (c.u === ' ' && l.chars[i + 1] ? l.chars[i + 1].a - c.a : 0))).filter(Boolean), least = sp.length ? Math.max(Math.min(...sp), 0.2 * b.size) : 0; return b.lines.slice(0, -1).map((l, k) => b.right - l.right + l.chars.reduce((n, c, i) => n + (c.u === ' ' && l.chars[i + 1] ? l.chars[i + 1].a - c.a - least : 0), 0) < 1.05 * b.lines[k + 1].chars[0].w); };
  const page = spaced ? [] : out.flatMap(tight), mostly = page.length > 3 && page.filter(Boolean).length / page.length > 0.75;
  for (const b of out) {
    const own = spaced ? [] : tight(b), chars = own.length > 3 ? own.filter(Boolean).length / own.length > 0.85 : mostly && own.every(Boolean) && own.length > 0;
    b.soft = chars || spaced && b.lines.slice(0, -1).some((l) => l.chars[l.chars.length - 1].u !== ' ' && HAN.test(l.chars[l.chars.length - 1].u));
    b.lines.forEach((l, i) => { const last = l.chars[l.chars.length - 1]; if (i < b.lines.length - 1 && last.u !== ' ' && !/[-‐]$/.test(last.u) && !((spaced || chars) && HAN.test(last.u))) l.chars.push({ u: ' ', a: last.a + last.w, b: l.b, w: 0.25 * l.size, size: l.size, g: null, more: [], from: last.g }); });
    b.text = b.lines.map((l) => l.chars.map((c) => c.u).join('')).join('').replace(/ +$/, '');
  }
  return out;
}
const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
const endOf = (chars) => { for (let i = chars.length - 1; i >= 0; i--) if (chars[i].u !== ' ') return chars[i].a + chars[i].w; return chars[0].a; };
function block(lines, right, cos, sin) {
  const size = median(lines.map((l) => l.size)), full = lines.slice(0, -1);
  return { lines, cos, sin, size, right: lines.length > 1 ? right : lines[0].right, left: Math.min(...lines.map((l) => l.left)), pitch: lines.length > 1 ? (lines[0].b - lines[lines.length - 1].b) / (lines.length - 1) : size * 1.6, just: full.length > 0 && full.every((l) => Math.abs(l.right - right) < 0.12 * size) };
}
/** 문단 자리의 네 모서리(쪽 좌표) [왼위, 오른위, 왼아래, 오른아래] */
export function blockQuad(b) {
  const top = b.lines[0].b + b.size * 0.9, bottom = b.lines[b.lines.length - 1].b - b.size * 0.25, at = (a, h) => [r2(a * b.cos - h * b.sin), r2(a * b.sin + h * b.cos)];
  return [...at(b.left, top), ...at(b.right, top), ...at(b.left, bottom), ...at(b.right, bottom)];
}

/** 글꼴에 글자가 정말 들어 있는가: 문서에 쓰인 글자이거나, 넣어 둔 글꼴 파일에 그 모양이 있다 */
export function fontHas(list) {
  const used = new Map(), files = new WeakMap(); for (const g of list) { if (!used.has(g.font)) used.set(g.font, new Set()); used.get(g.font).add(g.code); }
  return (font, ch) => {
    const code = font.codeOf(ch); if (code == null) return null; if (used.get(font)?.has(code)) return code; if (!font.subset && !font.type3) return code;
    if (!files.has(font)) files.set(font, outlines(font)); return files.get(font)?.(code) ? code : null;
  };
}
function outlines(font) {
  try {
    const d = font.dict.lookup(PDFName.of('DescendantFonts'))?.lookup(0), map = d?.lookup(PDFName.of('CIDToGIDMap')), file = d?.lookup(PDFName.of('FontDescriptor'))?.lookup(PDFName.of('FontFile2'));
    if (!(file instanceof PDFStream) || map instanceof PDFStream || !/^\/Identity/.test(font.dict.lookup(PDFName.of('Encoding'))?.asString?.() || '')) return null;
    const b = file instanceof PDFRawStream ? decodePDFRawStream(file).decode() : file.getContents(), v = new DataView(b.buffer, b.byteOffset, b.byteLength), t = {};
    for (let i = 0, n = v.getUint16(4); i < n; i++) { const o = 12 + i * 16; t[String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])] = v.getUint32(o + 8); }
    const long = v.getInt16(t.head + 50), n = v.getUint16(t.maxp + 4), loc = (g) => (long ? v.getUint32(t.loca + g * 4) : v.getUint16(t.loca + g * 2) * 2);
    return (g) => g < n && loc(g + 1) > loc(g);
  } catch { return null; }
}
/** 비슷한 글꼴: 명조·고딕과 굵기. 'serif' | 'serifb' | 'sans' | 'sansb' */
export function likeFont(f) {
  const n = f.base || '', bold = /bold|black|heavy|extra|HY견|헤드라인|headline|Medium/i.test(n) || f.weight > 130;
  const sans = /goth|gulim|dotum|malgun|sans|arial|helvet|calibri|pretend|고딕|굴림|돋움|맑은|headline|헤드라인|round/i.test(n), serif = /batang|myeong|myungjo|serif|times|roman|gungs|mincho|mjs|바탕|명조|궁서|신문|cambria|georgia|song|ming/i.test(n) && !/sans/i.test(n);
  return (serif || (!sans && f.flags & 2) ? 'serif' : 'sans') + (bold ? 'b' : '');
}

/**
 * 문단의 글을 바꾼 고침을 만든다. has: fontHas의 결과, measure(글자, 글꼴 갈래) → 글자 크기 1일 때의 폭, move: [dx, dy](쪽 좌표)
 * → { edit, other: 비슷한 글꼴로 적은 글자들, lines: 늘어난 줄 수, box: 새 글의 자리 } 또는 null(달라진 것이 없음)
 */
export function retext(b, text, { has, measure, move = null }) {
  const old = b.lines.flatMap((l, line) => l.chars.map((c) => ({ ...c, line }))); while (old.length && old[old.length - 1].u === ' ') old.pop();
  const now = [...text.replace(/\s*\n\s*/g, ' ').replace(/ +$/, '')], was = old.map((c) => c.u), dropAll = () => old.flatMap((c) => (c.g ? [c.g.n, ...c.more.map((m) => m.n)] : []));
  const flatOld = was.join(''), rm = [], put = [], other = new Set(); if (!now.length) return { edit: { rm: dropAll(), put }, other: [], lines: 0, box: null };
  if (flatOld === now.join('') && !move) return null;
  // 앞뒤로 같은 곳은 그 글자를 그대로 쓴다(합친 글자는 두 자일 수 있어 글 길이로 센다)
  let pre = 0, at = 0; while (pre < old.length && now.slice(at, at + [...was[pre]].length).join('') === was[pre]) { at += [...was[pre]].length; pre++; }
  let post = 0, tail = now.length; while (post < old.length - pre && tail - [...was[old.length - 1 - post]].length >= at && now.slice(tail - [...was[old.length - 1 - post]].length, tail).join('') === was[old.length - 1 - post]) { tail -= [...was[old.length - 1 - post]].length; post++; }
  const style = (old[pre - 1]?.g && old[pre - 1]) || [...old.slice(0, pre)].reverse().find((c) => c.g) || old.find((c) => c.g), sg = style.g, unit = Math.hypot(sg.m[0], sg.m[1]), kind = likeFont(sg.font);
  // 원래 글자 사이를 좁히거나 넓혀 적은 글이면 새 글자도 그만큼 좁히거나 넓힌다
  const near = []; b.lines.forEach((l) => l.chars.forEach((c, i) => { const q = l.chars[i + 1]; if (q && c.g?.font === sg.font && c.u !== ' ' && q.u !== ' ' && q.g) near.push((q.a - c.a - c.w) / b.size); })); const track = near.length ? median(near) * b.size : 0;
  const fresh = now.slice(at, tail).map((u) => { const code = has(sg.font, u); let w; if (u === ' ') w = code != null ? sg.font.width(code) * unit : 0.25 * b.size; else if (code != null) w = sg.font.width(code) * unit; else { other.add(u); w = measure(u, kind) * unit; } return { u, w, adv: w + track, code: code ?? -1, g: null, s: sg, size: b.size, more: [] }; });
  const keep = (c, i, all) => { const q = all[i + 1], gap = q && q.line === c.line && c.u !== ' ' && q.u !== ' ' ? q.a - c.a : null, natural = c.u === ' ' ? (c.g ? c.g.w * unit + (c.g.st.tc + c.g.st.word || 0) * unit / (c.g.size || 1) : 0.25 * b.size) : c.w + (q ? track : 0); return { ...c, adv: gap != null && Math.abs(gap - c.w) < 0.4 * b.size ? gap : natural }; };
  const kept = old.map(keep), all = [...kept.slice(0, pre), ...fresh, ...kept.slice(kept.length - post)];
  const many = b.lines.length > 1, firstLine = move ? 0 : Math.min(old[Math.min(pre, old.length - 1)].line, old[Math.max(0, pre - 1)].line), start = old.findIndex((c) => c.line === firstLine), rest = all.slice(start);
  const width = (list) => { let n = list.length; while (n && list[n - 1].u === ' ') n--; let w = 0; for (let i = 0; i < n; i++) w += i === n - 1 ? list[i].w : list[i].adv; return w; };
  const lefts = b.lines.map((l) => l.left), leftOf = (i) => lefts[i] ?? lefts[lefts.length - 1], rows = []; let i = 0, row = firstLine, stop = null;
  if (move && flatOld === now.join('')) { for (const l of b.lines) for (const c of l.chars) if (c.g) { for (const g of [c.g, ...c.more]) { rm.push(g.n); put.push([g.n, g.code, c.u, r2(g.m[4] + move[0]), r2(g.m[5] + move[1])]); } } return { edit: { rm, put }, other: [], lines: 0, box: null }; }
  while (i < rest.length) {
    const room = many ? b.right - leftOf(row) + 0.05 * b.size : Infinity; let j = i, brk = -1, w = 0;
    for (; j < rest.length; j++) { const c = rest[j]; if (c.u !== ' ' && w + c.w > room && j > i) break; w += c.adv; if (c.u === ' ' || c.u === '-' || (rest[j + 1] && HAN.test(c.u) && (b.soft || !/[가-힣]/.test(c.u)))) brk = j + 1; }
    // 원래 줄은 원래 자리에서 바뀌던 그대로 둔다
    if (j < rest.length && brk > i) j = brk; else if (j < rest.length && rest[j].u === ' ') j++;
    while (j < rest.length && rest[j].u === ' ') j++;
    rows.push({ row, chars: rest.slice(i, j), last: j >= rest.length }); i = j; row++;
    // 바뀌지 않은 뒤 줄과 끊는 자리가 다시 맞으면 거기서 멈춘다
    const n = rest[i]; if (!move && n && n.g && n.line === row && i >= rest.length - post && (i === 0 || rest[i - 1].line !== n.line)) { stop = n; break; }
  }
  const until = stop ? stop.line : b.lines.length, gone = new Map(); for (const c of old) if (c.line >= firstLine && c.line < until && c.g) gone.set(c.g, c);
  let grown = 0, box = null; const [dx, dy] = move || [0, 0];
  for (const { row: k, chars, last } of rows) {
    const base = b.lines[k]?.b ?? b.lines[b.lines.length - 1].b - (k - b.lines.length + 1) * b.pitch; if (k >= b.lines.length) grown++;
    let n = chars.length; while (n && chars[n - 1].u === ' ') n--; const line = chars.slice(0, n), gaps = line.filter((c) => c.u === ' ').length, lack = b.right - leftOf(k) - width(line), same = b.lines[k] && line.length && line.every((c) => c.line === k);
    const add = many && b.just && !last && gaps && lack > -0.5 * b.size && lack < 0.35 * (b.right - b.left) ? lack / gaps : 0; let a = leftOf(k); const mark = put.length; let moved = !same;
    for (const c of line) {
      const s = c.g || c.s, x = a * b.cos - base * b.sin + dx, y = a * b.sin + base * b.cos + dy;
      if (c.g) {
        const h = c.b - (b.lines[c.line]?.b ?? c.b), X = x - h * b.sin, Y = y + h * b.cos, ox = X - c.g.m[4], oy = Y - c.g.m[5];
        if (Math.abs(ox) >= 0.02 || Math.abs(oy) >= 0.02) moved = true; for (const g of [c.g, ...c.more]) put.push([g.n, g.code, c.u, r2(g.m[4] + ox), r2(g.m[5] + oy)]);
      } else if (s && (c.u !== ' ' || c.code >= 0)) put.push([s.n, c.code ?? -1, c.u, r2(x), r2(y)]);
      a += c.adv + (c.u === ' ' ? add : 0);
    }
    // 달라진 것이 없는 줄은 그대로 둔다. 달라진 줄은 통째로 다시 적어 다른 프로그램에서도 한 줄로 찾고 복사되게 한다
    if (!moved && old.filter((c) => c.line === k && c.u !== ' ').length === line.filter((c) => c.u !== ' ').length) { put.length = mark; for (const c of line) if (c.g) gone.delete(c.g); }
    box = box ? [Math.min(box[0], leftOf(k)), Math.min(box[1], base - 0.2 * b.size), Math.max(box[2], a), box[3]] : [leftOf(k), base - 0.2 * b.size, a, base + 0.8 * b.size];
  }
  for (const c of gone.values()) rm.push(c.g.n, ...c.more.map((m) => m.n));
  return { edit: { rm, put }, other: [...other], lines: grown, box };
}

const n4 = (v) => String(+v.toFixed(4)), hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
/** 고침들을 쪽에 차례로 한다. font(갈래) → 글꼴 바이트 */
export async function applyEdits(doc, page, edits, { font }) {
  for (const { rm, put } of edits) {
    const out = new Set(rm), need = new Set(put.map((p) => p[0])), style = new Map();
    const { end, glyphs } = walkPage(doc, page, { glyph: (g) => { if (need.has(g.n)) style.set(g.n, g); return out.has(g.n); } });
    if ([...need].some((k) => !style.has(k)) || rm.some((k) => k >= glyphs)) throw new Unsure('고친 자리를 찾지 못함');
    if (!put.length) continue;
    const res = { Font: {}, ColorSpace: {} }, names = new Map(), kinds = new Map(), ctx = doc.context; let body = '';
    const nameOf = (o, kind, tag) => { if (!names.has(o)) { let n; do n = `Od${tag}${names.size}_${Math.random().toString(36).slice(2, 7)}`; while (res[kind][n]); names.set(o, n); res[kind][n] = o instanceof PDFDict ? ctx.getObjectRef(o) || ctx.register(o) : ctx.getObjectRef(o) || o; } return names.get(o); };
    const paint = (list) => list.map((c) => { if (c.bad) return '0 g'; if (c.op === 'cs' || c.op === 'CS') return `/${c.obj ? nameOf(c.obj, 'ColorSpace', 'C') : c.name} ${c.op}`; return `${c.args.map(n4).join(' ')} ${c.op}`; }).join(' ');
    for (const [s, code] of put) if (code < 0) { const k = likeFont(style.get(s).font); if (!kinds.has(k)) kinds.set(k, null); }
    if (kinds.size) { const { embedFont } = await import('./embed-font.js'); for (const k of kinds.keys()) kinds.set(k, await embedFont(doc, await font(k))); }
    // 같은 글꼴·색·줄에 이어지는 글자를 한 번에 적는다
    let run = null; const flush = () => { if (!run) return; let s = '', open = false; for (const v of run.items) { if (typeof v === 'number') { if (Math.abs(v) >= 0.5) { s += `${open ? '>' : ''}${n4(v)}`; open = false; } } else { s += open ? v : `<${v}`; open = true; } } body += `q ${run.look} BT /${run.font} 1 Tf ${run.m.map(n4).join(' ')} Tm [${s}${open ? '>' : ''}] TJ ET Q\n`; run = null; };
    for (const [sn, code, u, x, y] of put) {
      const g = style.get(sn), [a, b, c, d] = g.m, k = code < 0 ? likeFont(g.font) : null, pf = k && kinds.get(k); if (k && u === ' ') continue;
      const name = k ? null : nameOf(g.fontDict, 'Font', 'T'), key = `${k || name}|${[a, b, c, d].map(n4)}`, st = g.st, unit = a * a + b * b; let look = paint(st.fill); if (st.tr) look += ` ${st.tr} Tr ${paint(st.stroke)} ${n4(st.lw * Math.hypot(st.ctm[0], st.ctm[1]) / 1)} w`;
      if (run && run.key === key && run.look === look) { const px = x - run.x, py = y - run.y, off = Math.abs(px * b - py * a) / Math.sqrt(unit), gap = (px * a + py * b) / unit - run.w; if (off < 0.02 && gap > -1 && gap < 3) run.items.push(-gap * 1000); else flush(); } else flush();
      run ??= { key, look, font: k || name, kind: k, m: [a, b, c, d, x, y], items: [] };
      if (k) { run.font = nameOf(pf, 'Font', 'F'); run.items.push(pf.encodeText(u).asString()); run.w = pf.widthOfTextAtSize(u, 1); } else { run.items.push(hex(g.font.bytes(code))); run.w = g.font.width(code); } run.x = x; run.y = y;
    }
    flush();
    for (const [o, n] of names) if (kinds.size && [...kinds.values()].includes(o)) { await o.embed(); res.Font[n] = o.ref; }
    appendTo(doc, page, body, end, res);
  }
}
