// PDF 한 쪽에서 글자·선·칠한 네모·그림의 자리를 읽는다. pdf.js가 풀어 준 그리기 명령을 차례로 따라가며 자리를 셈한다.
// 자리는 모두 쪽 왼쪽 위를 (0, 0)으로 하는 포인트(1/72인치)다.
import { fontOf } from './fonts.js';

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** 네모(x0,y0,x1,y1)를 옮긴 뒤 둘러싸는 네모 */
export function boxOf(m, x0, y0, x1, y1) {
  const p = [pt(m, x0, y0), pt(m, x1, y0), pt(m, x0, y1), pt(m, x1, y1)], xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
const meet = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
const isWhite = (c) => /^#f[c-f]f[c-f]f[c-f]$/i.test(c);
const THIN = 3; // 이보다 얇은 칠은 선으로 본다(워드·크롬은 표 선을 얇은 네모로 칠한다)

/** 지금 상태를 베낀다 */
const copy = (s) => ({ ...s });
const fresh = (ctm, clip) => ({ ctm, clip, font: null, size: 0, char: 0, word: 0, h: 1, rise: 0, lead: 0, mode: 0, fill: '#000000', stroke: '#000000', width: 1, dash: false, alpha: 1 });

/** 쪽의 객체(글꼴·그림)를 기다려 받는다 */
function objectOf(page, id) {
  const store = id.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((done) => {
    const t = setTimeout(() => done(null), 15000);
    try { store.get(id, (o) => { clearTimeout(t); done(o); }); } catch { clearTimeout(t); done(null); }
  });
}

// 그림 글꼴(Wingdings)의 글자는 PDF에 윈도우 라틴 글자로 적힌다. 한글과 워드가 쓰는 전용 영역(U+F0xx)으로 돌려야 화살표가 è로 바뀌지 않는다
const LATIN = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
export function dingbat(c) { const k = LATIN.indexOf(c), n = k >= 0 ? 0x80 + k : c.charCodeAt(0); return n > 0x20 && n < 0x100 && n !== 0xa0 ? String.fromCharCode(0xf000 + n) : c; }

/**
 * 한 쪽 읽기. → { w, h, chars, lines, fills, clips, images, shapes, hidden, rotation(읽은 방향) }
 *  chars: { c, x, y(글자 바탕선), w, size, font, bold, italic, color, turn }  lines: { x0, y0, x1, y1, w, color, dash }(가로·세로 선만)
 *  fills: { x0, y0, x1, y1, color }  clips: 글자를 담던 자르기 네모  shapes: 선으로 볼 수 없는 그림 조각 { 네모, from, to }(명령 번호)
 */
export async function readPage(page, OPS) {
  const pg = await readTurned(page, OPS, page.rotate), n = {}; // 글이 거의 다 옆으로 눕거나 뒤집힌 쪽은 바로 세워 다시 읽는다
  for (const c of pg.chars) { const t = Math.round(c.turn / 90) % 4 * 90; if (Math.abs((c.turn + 45) % 360 - 45 - t) <= 3) n[t] = (n[t] || 0) + 1; }
  const turn = [90, 180, 270].find((t) => n[t] >= 20 && n[t] > pg.chars.length * 0.8);
  return turn ? readTurned(page, OPS, (page.rotate + turn) % 360) : pg;
}
async function readTurned(page, OPS, rotation) {
  const vp = page.getViewport({ scale: 1, rotation });
  const list = await page.getOperatorList();
  const whole = { x0: 0, y0: 0, x1: vp.width, y1: vp.height };
  const out = { w: vp.width, h: vp.height, chars: [], lines: [], fills: [], clips: [], images: [], shapes: [], hidden: 0, rotation };
  let st = fresh(vp.transform, whole), tm = [1, 0, 0, 1, 0, 0], lx = 0, ly = 0, x = 0, y = 0, pendingClip = false;
  const stack = [], fonts = new Map(), clips = new Map();
  const save = () => stack.push(copy(st));
  const restore = () => { if (stack.length) st = stack.pop(); };
  const N = new Map(Object.entries(OPS).map(([k, v]) => [v, k]));

  const addLine = (a, b, w, color, dash, thinBox = false) => {
    if (isWhite(color)) return;
    const c = st.clip, tol = 1.5;
    let x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    if (x1 < c.x0 - tol || x0 > c.x1 + tol || y1 < c.y0 - tol || y0 > c.y1 + tol) return;
    const flat = y1 - y0 <= x1 - x0, short = Math.max(x1 - x0, y1 - y0);
    if (flat) { x0 = Math.max(x0, c.x0 - tol); x1 = Math.min(x1, c.x1 + tol); y0 = y1 = (y0 + y1) / 2; } else { y0 = Math.max(y0, c.y0 - tol); y1 = Math.min(y1, c.y1 + tol); x0 = x1 = (x0 + x1) / 2; }
    if (short < 0.05) return;
    out.lines.push({ x0, y0, x1, y1, w, color, dash, dir: flat ? 'h' : 'v', thinBox });
  };

  const path = (op, data, i) => {
    const name = N.get(op), stroke = /stroke/i.test(name), fill = /fill/i.test(name);
    const subs = []; let cur = null, curved = false, bb = null;
    const see = (p) => { bb = bb ? { x0: Math.min(bb.x0, p[0]), y0: Math.min(bb.y0, p[1]), x1: Math.max(bb.x1, p[0]), y1: Math.max(bb.y1, p[1]) } : { x0: p[0], y0: p[1], x1: p[0], y1: p[1] }; return p; };
    for (let k = 0; data && k < data.length;) {
      const t = data[k++];
      if (t === 0) { cur = { p: [see(pt(st.ctm, data[k], data[k + 1]))], closed: false }; subs.push(cur); k += 2; }
      else if (t === 1) { const q = see(pt(st.ctm, data[k], data[k + 1])); if (!cur) subs.push(cur = { p: [] }); cur.p.push(q); k += 2; }
      else if (t === 2 || t === 3) { curved = true; const n = t === 2 ? 6 : 4; for (let j = 0; j < n; j += 2) { const q = see(pt(st.ctm, data[k + j], data[k + j + 1])); if (j === n - 2 && cur) cur.p.push(q); } k += n; }
      else if (t === 4) { if (cur && cur.p.length) { cur.closed = true; const f = cur.p[0]; cur = { p: [f] }; subs.push(cur); } }
      else break;
    }
    if (pendingClip) { pendingClip = false; if (bb) st.clip = meet(st.clip, bb); return done(); }
    done();
    function done() {
      if (!bb || (!stroke && !fill) || st.alpha < 0.02) return;
      const scale = Math.sqrt(Math.abs(st.ctm[0] * st.ctm[3] - st.ctm[1] * st.ctm[2])) || 1, lw = Math.max(0.1, st.width * scale);
      const flat = (a, b) => Math.abs(a[0] - b[0]) < 0.6 || Math.abs(a[1] - b[1]) < 0.6;
      const pieces = subs.filter((s) => s.p.length > 1);
      const straight = !curved && pieces.every((s) => s.p.every((p, k) => !k || flat(s.p[k - 1], p)));
      if (!straight) { const b = meet(bb, st.clip); if (b.x1 > b.x0 - 1 && b.y1 > b.y0 - 1 && !(fill && !stroke && isWhite(st.fill))) out.shapes.push({ ...b, at: i }); return; }
      for (const s of pieces) {
        const xs = s.p.map((p) => p[0]), ys = s.p.map((p) => p[1]);
        const b = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, w = b.x1 - b.x0, h = b.y1 - b.y0;
        if (fill && s.p.length > 2) {
          if (Math.min(w, h) <= THIN && Math.max(w, h) > Math.min(w, h) * 1.5) {
            if (!stroke) { if (w >= h) addLine([b.x0, (b.y0 + b.y1) / 2], [b.x1, (b.y0 + b.y1) / 2], h, st.fill, false, true); else addLine([(b.x0 + b.x1) / 2, b.y0], [(b.x0 + b.x1) / 2, b.y1], w, st.fill, false, true); }
          } else if (s.p.length > 6) out.shapes.push({ ...meet(b, st.clip), at: i });
          else { const c = meet(b, st.clip); if (c.x1 - c.x0 > 1 && c.y1 - c.y0 > 1) out.fills.push({ ...c, color: st.fill, at: i }); }
        }
        if (stroke) {
          const p = s.closed ? [...s.p, s.p[0]] : s.p;
          for (let k = 1; k < p.length; k++) if (Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]) > 0.3) addLine(p[k - 1], p[k], lw, st.stroke, st.dash);
        }
      }
    }
  };

  const show = (glyphs) => {
    const f = st.font; if (!f || !Array.isArray(glyphs)) return;
    const fs = st.size, scale = fs * f.unit;
    for (const g of glyphs) {
      if (typeof g === 'number') { if (f.vertical) y += -g * fs / 1000; else x += -g * fs / 1000 * st.h; continue; }
      if (!g) continue;
      const wide = (g.width || 0) * scale, space = st.char + (g.isSpace ? st.word : 0);
      const m = mul(st.ctm, tm), adv = (wide + space) * st.h;
      const o = pt(m, x, y + st.rise), e = pt(m, x + wide * st.h, y + st.rise);
      const up = Math.hypot(m[2], m[3]), size = fs * up * (f.type3 ? f.unit * 1000 : 1);
      const turn = ((Math.round(Math.atan2(-(e[1] - o[1]), e[0] - o[0]) * 180 / Math.PI) % 360) + 360) % 360;
      let c = g.unicode ?? ''; if (c.length === 1 && /ingdings/i.test(f.name)) c = dingbat(c);
      const w = Math.hypot(e[0] - o[0], e[1] - o[1]), mid = [(o[0] + e[0]) / 2, (o[1] + e[1]) / 2 - (turn ? 0 : size * 0.3)];
      const seen = mid[0] >= st.clip.x0 - 1.5 && mid[0] <= st.clip.x1 + 1.5 && mid[1] >= st.clip.y0 - 2 && mid[1] <= st.clip.y1 + 2;
      if (c && size > 0.5 && !(st.mode === 7) && (seen || f.vertical)) {
        const sx = Math.hypot(m[0], m[1]) / (up || 1) * st.h; // 가로로 눌린 만큼(장평)
        const ch = { c, x: o[0], y: o[1], w, size, sx, font: f.name, bold: f.bold || st.mode === 2 || st.mode === 6, italic: f.italic || Math.abs(m[2]) > Math.abs(m[3]) * 0.12 && Math.abs(m[1]) < 1e-6, color: st.mode === 1 || st.mode === 5 ? st.stroke : st.fill, turn, vert: f.vertical };
        if (f.vertical) { ch.x = o[0] - size / 2; ch.y = o[1] + size * 0.86; ch.w = size; ch.turn = 0; }
        if (st.mode === 3) { ch.hidden = true; out.hidden++; }
        out.chars.push(ch);
        const k = `${st.clip.x0.toFixed(1)},${st.clip.y0.toFixed(1)},${st.clip.x1.toFixed(1)},${st.clip.y1.toFixed(1)}`;
        const q = clips.get(k); if (q) q.n++; else clips.set(k, { ...st.clip, n: 1 });
      }
      if (f.vertical) y -= ((g.vmetric?.[0] ? Math.abs(g.vmetric[0]) : 1000) * scale * (f.unit ? 0.001 / f.unit : 1)) + space; else x += adv;
    }
  };

  const image = (id, data, w, h, mask) => {
    const b = boxOf(st.ctm, 0, 0, 1, 1), c = meet(b, st.clip);
    if (c.x1 - c.x0 < 1 || c.y1 - c.y0 < 1 || st.alpha < 0.02) return;
    out.images.push({ ...c, full: b, id, data, w, h, mask: mask ? st.fill : null, m: st.ctm, turned: Math.abs(st.ctm[1]) > Math.abs(st.ctm[0]) * 0.02, flipY: st.ctm[3] > 0, flipX: st.ctm[0] < 0 });
  };

  for (let i = 0; i < list.fnArray.length; i++) {
    const a = list.argsArray[i];
    switch (N.get(list.fnArray[i])) {
      case 'save': save(); break;
      case 'restore': restore(); break;
      case 'transform': st.ctm = mul(st.ctm, a); break;
      case 'paintFormXObjectBegin': save(); if (a[0]) st.ctm = mul(st.ctm, a[0]); if (a[1]) st.clip = meet(st.clip, boxOf(st.ctm, ...a[1])); break;
      case 'paintFormXObjectEnd': restore(); break;
      case 'beginAnnotation': save(); st = fresh(vp.transform, whole); if (a[1]) st.clip = boxOf(st.ctm, ...a[1]); if (a[2]) st.ctm = mul(st.ctm, a[2]); if (a[3]) st.ctm = mul(st.ctm, a[3]); break;
      case 'endAnnotation': restore(); break;
      case 'clip': case 'eoClip': pendingClip = true; break;
      case 'constructPath': {
        const d = a[1]?.[0];
        if (d && d.length !== undefined) path(a[0], d, i); else pendingClip = false;
        break;
      }
      case 'setLineWidth': st.width = a[0]; break;
      case 'setDash': st.dash = !!(a[0] && a[0].length && a[0].some((v) => v > 0)); break;
      case 'setFillRGBColor': st.fill = a[0]; break;
      case 'setStrokeRGBColor': st.stroke = a[0]; break;
      case 'setFillColorN': case 'shadingFill': st.fill = '#c0c0c0'; break;
      case 'setFillTransparent': st.fill = '#ffffff'; break;
      case 'setStrokeTransparent': st.stroke = '#ffffff'; break;
      case 'setGState': for (const [k, v] of a[0]) { if (k === 'ca') st.alpha = v; else if (k === 'LW') st.width = v; else if (k === 'D') st.dash = !!v?.[0]?.length; else if (k === 'Font') { st.size = v[1]; st.font = await font(v[0]); } } break;
      case 'beginText': tm = [1, 0, 0, 1, 0, 0]; x = y = lx = ly = 0; break;
      case 'setCharSpacing': st.char = a[0]; break;
      case 'setWordSpacing': st.word = a[0]; break;
      case 'setHScale': st.h = a[0] / 100; break;
      case 'setLeading': st.lead = -a[0]; break;
      case 'setTextRise': st.rise = a[0]; break;
      case 'setTextRenderingMode': st.mode = a[0]; break;
      case 'setFont': st.font = await font(a[0]); st.size = a[1]; if (st.size < 0) { st.size = -st.size; } break;
      case 'moveText': x = lx += a[0]; y = ly += a[1]; break;
      case 'setLeadingMoveText': st.lead = a[1]; x = lx += a[0]; y = ly += a[1]; break;
      case 'setTextMatrix': tm = [...a[0]]; x = y = lx = ly = 0; break;
      case 'nextLine': x = lx; y = ly += st.lead; break;
      case 'showText': case 'showSpacedText': show(a[0]); break;
      case 'nextLineShowText': x = lx; y = ly += st.lead; show(a[0]); break;
      case 'nextLineSetSpacingShowText': st.word = a[0]; st.char = a[1]; x = lx; y = ly += st.lead; show(a[2]); break;
      case 'paintImageXObject': image(a[0], null, a[1], a[2], false); break;
      case 'paintInlineImageXObject': image(null, a[0], a[0]?.width, a[0]?.height, false); break;
      case 'paintImageMaskXObject': image(typeof a[0]?.data === 'string' ? a[0].data : null, a[0], a[0]?.width, a[0]?.height, true); break;
      case 'paintImageXObjectRepeat': for (let k = 0; k < a[3].length; k += 2) { save(); st.ctm = mul(st.ctm, [a[1], 0, 0, a[2], a[3][k], a[3][k + 1]]); image(a[0], null, 0, 0, false); restore(); } break;
      case 'paintImageMaskXObjectGroup': for (const g of a[0]) { save(); st.ctm = mul(st.ctm, g.transform); image(typeof g.data === 'string' ? g.data : null, g, g.width, g.height, true); restore(); } break;
      case 'paintInlineImageXObjectGroup': case 'paintImageMaskXObjectRepeat': { const b = meet(boxOf(st.ctm, 0, 0, 1, 1), st.clip); if (b.x1 > b.x0) out.shapes.push({ ...b, at: i }); break; }
      default: break;
    }
  }
  out.lines = joinDots(out.lines);
  out.clips = [...clips.values()].filter((c) => c.x1 - c.x0 > 4 && c.y1 - c.y0 > 4);
  out.list = list;
  return out;

  async function font(id) {
    if (!fonts.has(id)) fonts.set(id, fontOf(await objectOf(page, id)));
    return fonts.get(id);
  }
}

/** 점선을 점마다 따로 그은 것을 한 줄로 잇는다 */
function joinDots(lines) {
  const out = [], rows = new Map();
  for (const l of lines) {
    const h = l.dir === 'h', len = h ? l.x1 - l.x0 : l.y1 - l.y0;
    if (len > 9) { out.push(l); continue; }
    const k = `${l.dir}|${Math.round((h ? l.y0 : l.x0) * 2)}|${l.color}`; if (!rows.has(k)) rows.set(k, []); rows.get(k).push(l);
  }
  for (const list of rows.values()) {
    const h = list[0].dir === 'h', a = h ? 'x0' : 'y0', b = h ? 'x1' : 'y1'; list.sort((p, q) => p[a] - q[a]);
    let cur = null, n = 0; const end = () => { if (!cur) return; const len = cur[b] - cur[a]; if (n > 3 && len > 6) out.push({ ...cur, dash: true }); else if (len > 0.5) out.push(cur); cur = null; };
    for (const l of list) { if (cur && l[a] - cur[b] < 4.5) { cur[b] = Math.max(cur[b], l[b]); n++; } else { end(); cur = { ...l }; n = 1; } }
    end();
  }
  return out;
}

/** 그림 하나의 점들을 RGBA로 바꾼다. → { w, h, rgba, opaque } | null */
export async function pixelsOf(page, im) {
  let d = im.data && typeof im.data.data !== 'string' ? im.data : null;
  if (!d && im.id) d = await objectOf(page, im.id);
  if (!d || !d.width || !d.height) return null;
  const w = d.width, h = d.height, src = d.data;
  if (!src || w * h > 120e6) return null;
  const out = new Uint8Array(w * h * 4);
  let opaque = true;
  if (im.mask) {
    const [r, g, b] = [1, 3, 5].map((k) => parseInt(im.mask.slice(k, k + 2), 16)), row = (w + 7) >> 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, on = !((src[y * row + (x >> 3)] >> (7 - (x & 7))) & 1); out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = on ? 255 : 0; }
    opaque = false;
  } else if (d.kind === 1) {
    const row = (w + 7) >> 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, v = (src[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0; out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255; }
  } else if (d.kind === 2) {
    for (let i = 0, o = 0; o < out.length; i += 3, o += 4) { out[o] = src[i]; out[o + 1] = src[i + 1]; out[o + 2] = src[i + 2]; out[o + 3] = 255; }
  } else {
    out.set(src.subarray(0, out.length));
    for (let o = 3; o < out.length; o += 4) if (out[o] !== 255) { opaque = false; break; }
  }
  return { w, h, rgba: out, opaque };
}
