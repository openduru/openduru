// PDF 쪽의 그리기 명령을 읽어 글자 하나하나의 자리를 알아내고, 고른 글자·선·그림을 명령에서 실제로 뺀다.
// 자리를 확실히 알 수 없는 것이 나오면 Unsure를 던진다. 부르는 쪽은 그 쪽을 그림으로 바꾸거나 고치지 않는다.
import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream } from 'pdf-lib';
import { Encodings, Font as StandardFont } from '@pdf-lib/standard-fonts';

export class Unsure extends Error {}
export const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
export const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const boxOf = (ps) => [Math.min(...ps.map((p) => p[0])), Math.min(...ps.map((p) => p[1])), Math.max(...ps.map((p) => p[0])), Math.max(...ps.map((p) => p[1]))];
const quad = (m, x0, y0, x1, y1) => [at(m, x0, y0), at(m, x1, y0), at(m, x1, y1), at(m, x0, y1)];
const enc = new TextEncoder(), latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };

// ── 읽기 ──
const WS = new Set([0, 9, 10, 12, 13, 32]), DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));
class Lexer {
  constructor(b) { this.b = b; this.i = 0; }
  skip() { const { b } = this; for (;;) { while (this.i < b.length && WS.has(b[this.i])) this.i++; if (b[this.i] !== 37) return; while (this.i < b.length && b[this.i] !== 10 && b[this.i] !== 13) this.i++; } }
  word() { const { b } = this, s = this.i; while (this.i < b.length && !WS.has(b[this.i]) && !DELIM.has(b[this.i])) this.i++; return latin(b.subarray(s, this.i)); }
  /** 값 하나 또는 { op } */
  next() {
    this.skip(); const { b } = this, c = b[this.i]; if (c === undefined) return null;
    if (c === 47) { this.i++; return { name: this.word().replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) }; }
    if (c === 40) return { str: this.string() };
    if (c === 60 && b[this.i + 1] !== 60) { this.i++; let h = ''; while (this.i < b.length && b[this.i] !== 62) { const k = String.fromCharCode(b[this.i++]); if (/[\da-f]/i.test(k)) h += k; } this.i++; if (h.length % 2) h += '0'; return { str: Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16)) }; }
    if (c === 60) { this.i += 2; const d = {}; for (;;) { this.skip(); if (b[this.i] === 62 || this.i >= b.length) { this.i += 2; return { dict: d }; } const k = this.next(), v = this.next(); if (!k || !v) return { dict: d }; d[k.name ?? k.op] = v; } }
    if (c === 91) { this.i++; const list = []; for (;;) { this.skip(); if (b[this.i] === 93 || this.i >= b.length) { this.i++; return { list }; } list.push(this.next()); } }
    if (c === 41 || c === 62 || c === 93 || c === 123 || c === 125) { this.i++; return { op: String.fromCharCode(c) }; }
    const w = this.word(); return /^[+-]*[\d.]/.test(w) ? { num: parseFloat(w.replace(/^[+-]*(?=[+-])/, '')) || 0 } : { op: w };
  }
  string() {
    const { b } = this, out = []; let deep = 1; this.i++;
    while (this.i < b.length) {
      let c = b[this.i++];
      if (c === 92) {
        c = b[this.i++]; const e = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[c];
        if (e) out.push(e); else if (c >= 48 && c <= 55) { let v = c - 48; for (let k = 0; k < 2 && b[this.i] >= 48 && b[this.i] <= 55; k++) v = v * 8 + b[this.i++] - 48; out.push(v & 255); } else if (c === 13) { if (b[this.i] === 10) this.i++; } else if (c !== 10) out.push(c);
        continue;
      }
      if (c === 40) deep++; else if (c === 41 && --deep === 0) break; else if (c === 13) { if (b[this.i] === 10) this.i++; c = 10; }
      out.push(c);
    }
    return Uint8Array.from(out);
  }
}
/** 명령 하나씩: { op, args, from, to } */
export function* operators(bytes) {
  const x = new Lexer(bytes); let args = [], from = -1;
  for (;;) {
    x.skip(); if (from < 0) from = x.i; const t = x.next(); if (!t) return;
    if (t.op === undefined || /^(true|false|null)$/.test(t.op)) { args.push(t); continue; }
    if (t.op === 'BI') { // 명령 안에 바로 든 그림
      const d = {}; for (;;) { const k = x.next(); if (!k || k.op === 'ID') break; d[k.name] = x.next(); }
      let i = x.i + 1; for (;; i++) { if (i + 2 > bytes.length) throw new Unsure('그림 끝'); if (bytes[i] === 69 && bytes[i + 1] === 73 && WS.has(bytes[i - 1]) && (i + 2 >= bytes.length || WS.has(bytes[i + 2]))) { const tail = latin(bytes.subarray(i + 2, i + 14)); if (/^[\x09-\x0d\x20-\x7e]*$/.test(tail)) break; } }
      x.i = i + 2; yield { op: 'BI', args: [{ dict: d }], from, to: x.i }; args = []; from = -1; continue;
    }
    yield { op: t.op, args, from, to: x.i }; args = []; from = -1;
  }
}

// ── 글꼴 ──
const num = (o, d = 0) => (o instanceof PDFNumber ? o.asNumber() : d);
const streamBytes = (s) => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents ? s.getUnencodedContents() : s.getContents());
const u16 = (b) => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] * 256 + b[i + 1]); return s; };
const int = (b) => b.reduce((a, c) => a * 256 + c, 0);
/** CMap: { spaces: [{ len, lo, hi }], cid: Map, uni: Map } */
function readCMap(bytes) {
  const x = new Lexer(bytes), out = { spaces: [], cid: new Map(), uni: new Map(), use: null }; let st = [];
  for (let t; (t = x.next());) {
    if (t.op === undefined) { st.push(t); continue; }
    const s = st; st = [];
    if (t.op === 'usecmap') out.use = s[s.length - 1]?.name;
    else if (t.op === 'endcodespacerange') for (let i = 0; i + 1 < s.length; i += 2) out.spaces.push({ len: s[i].str.length, lo: s[i].str, hi: s[i + 1].str });
    else if (t.op === 'endbfchar') { for (let i = 0; i + 1 < s.length; i += 2) if (s[i].str && s[i + 1].str) out.uni.set(int(s[i].str), u16(s[i + 1].str)); } else if (t.op === 'endbfrange') {
      for (let i = 0; i + 2 < s.length; i += 3) { const lo = int(s[i].str), hi = Math.min(int(s[i + 1].str), lo + 65535), to = s[i + 2]; for (let c = lo; c <= hi; c++) { if (to.list) { const v = to.list[c - lo]; if (v?.str) out.uni.set(c, u16(v.str)); } else { const b = Uint8Array.from(to.str); let k = c - lo; for (let j = b.length - 1; j >= 0 && k; j--) { k += b[j]; b[j] = k & 255; k >>= 8; } out.uni.set(c, u16(b)); } } }
    } else if (t.op === 'endcidchar') { for (let i = 0; i + 1 < s.length; i += 2) out.cid.set(int(s[i].str), s[i + 1].num); } else if (t.op === 'endcidrange') { for (let i = 0; i + 2 < s.length; i += 3) for (let c = int(s[i].str), hi = Math.min(int(s[i + 1].str), c + 65535), k = 0; c <= hi; c++, k++) out.cid.set(c, s[i + 2].num + k); }
  }
  return out;
}
const NAMES = { space: ' ', period: '.', comma: ',', hyphen: '-', colon: ':', semicolon: ';', parenleft: '(', parenright: ')', slash: '/', quotesingle: "'", quotedbl: '"', quoteright: '’', quoteleft: '‘', quotedblleft: '“', quotedblright: '”', endash: '–', emdash: '—', bullet: '•', percent: '%', ampersand: '&', at: '@', exclam: '!', question: '?', plus: '+', equal: '=', less: '<', greater: '>', asterisk: '*', underscore: '_', numbersign: '#', dollar: '$', bracketleft: '[', bracketright: ']', fi: 'fi', fl: 'fl', ellipsis: '…', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
const nameUni = (n) => NAMES[n] ?? (n.length === 1 ? n : /^uni([\da-f]{4})/i.test(n) ? String.fromCharCode(parseInt(n.slice(3, 7), 16)) : /^u[\da-f]{4,6}$/i.test(n) ? String.fromCodePoint(parseInt(n.slice(1), 16)) : null);
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const winAnsi = (c) => (c >= 128 && c < 160 ? CP1252[c - 128] : String.fromCharCode(c));
const STD = { Helvetica: 'Helvetica', Arial: 'Helvetica', 'Times-Roman': 'Times-Roman', TimesNewRoman: 'Times-Roman', Courier: 'Courier', CourierNew: 'Courier' };

/** 한글 이름은 UTF-8이나 옛 한글 부호(CP949)의 바이트로 적혀 있다 */
function fontName(s) {
  const b = Uint8Array.from(s, (c) => c.charCodeAt(0)); if (!b.some((c) => c > 127) || [...s].some((c) => c.charCodeAt(0) > 255)) return s;
  for (const k of ['utf-8', 'euc-kr']) try { return new TextDecoder(k, { fatal: true }).decode(b); } catch { /* 다음 부호 */ } return s;
}
const fonts = new WeakMap();
/** 글꼴 → { split(bytes) → [[코드, 글자 수]…], width(code)(글자 크기의 몇 배), uni(code), codeOf(글자) → 바이트 | null, ascent, descent, base, … } */
export function readFont(dict) {
  if (fonts.has(dict)) return fonts.get(dict);
  const get = (d, k) => d?.lookup(PDFName.of(k)), sub = get(dict, 'Subtype')?.asString?.(), base = fontName(get(dict, 'BaseFont')?.decodeText?.() || '').replace(/^[A-Z]{6}\+/, ''), tu = get(dict, 'ToUnicode');
  let uni = new Map(); if (tu instanceof PDFStream) try { uni = readCMap(streamBytes(tu)).uni; } catch { /* 글자는 모르지만 자리는 안다 */ }
  const f = { dict, base, sub, scale: 1 / 1000, subset: /^\/?[A-Z]{6}\+/.test(get(dict, 'BaseFont')?.asString?.() || '') }; let desc = get(dict, 'FontDescriptor');
  if (sub === '/Type0') {
    const d = get(dict, 'DescendantFonts')?.lookup(0), e = get(dict, 'Encoding'); desc = get(d, 'FontDescriptor'); let cmap = null;
    if (e instanceof PDFStream) { cmap = readCMap(streamBytes(e)); if (cmap.use && !/^Identity/.test(cmap.use)) throw new Unsure(`글자표 ${cmap.use}`); f.vertical = num(e.dict.lookup(PDFName.of('WMode'))) === 1; } else { const n = e?.asString?.(); if (n === '/Identity-V') f.vertical = true; else if (n !== '/Identity-H') throw new Unsure(`글자표 ${n}`); }
    const dw = num(get(d, 'DW'), 1000), w = new Map(), W = get(d, 'W'); if (W instanceof PDFArray) for (let i = 0; i < W.size();) { const a = num(W.lookup(i)), b = W.lookup(i + 1); if (b instanceof PDFArray) { for (let k = 0; k < b.size(); k++) w.set(a + k, num(b.lookup(k))); i += 2; } else { const z = Math.min(num(b), a + 65535), v = num(W.lookup(i + 2)); for (let k = a; k <= z; k++) w.set(k, v); i += 3; } }
    const spaces = cmap?.spaces.length ? [...cmap.spaces].sort((a, b) => a.len - b.len) : [{ len: 2, lo: [0, 0], hi: [255, 255] }];
    f.split = (b) => { const out = []; for (let i = 0; i < b.length;) { const s = spaces.find((q) => i + q.len <= b.length && Array.from({ length: q.len }, (_, k) => b[i + k] >= q.lo[k] && b[i + k] <= q.hi[k]).every(Boolean)), n = Math.min(b.length - i, s?.len || spaces[0].len); out.push([int(b.subarray(i, i + n)), n]); i += n; } return out; };
    f.width = (c) => (w.get(cmap && cmap.cid.size ? cmap.cid.get(c) ?? 0 : c) ?? dw) / 1000; f.bytes = (c) => { const n = spaces[spaces.length - 1].len, b = []; for (let i = n - 1; i >= 0; i--) { b[i] = c & 255; c >>= 8; } return Uint8Array.from(b); }; f.known = (c) => w.has(cmap && cmap.cid.size ? cmap.cid.get(c) : c) || dw > 0;
  } else {
    const first = num(get(dict, 'FirstChar')), ws = get(dict, 'Widths'), e = get(dict, 'Encoding'), diff = new Map(), D = e instanceof PDFDict ? get(e, 'Differences') : null, type3 = sub === '/Type3';
    if (D instanceof PDFArray) for (let i = 0, c = 0; i < D.size(); i++) { const v = D.lookup(i); if (v instanceof PDFNumber) c = v.asNumber(); else diff.set(c++, v.decodeText()); }
    const fm = type3 ? get(dict, 'FontMatrix')?.asArray().map((x) => num(x)) : null; if (type3 && (!fm || fm[1] || fm[2])) throw new Unsure('글꼴 틀');
    const symbolic = /symbol|dingbat/i.test(base) || (num(get(desc, 'Flags')) & 4 && !e), known = !uni.size && !type3 && !symbolic;
    for (let c = 0; c < 256; c++) if (!uni.has(c)) { const n = diff.get(c), u = n !== undefined ? nameUni(n) : known && c >= 32 ? winAnsi(c) : null; if (u) uni.set(c, u); }
    let std = null; if (!(ws instanceof PDFArray)) { const m = /^([A-Za-z-]*?)(?:PS)?(?:MT)?(?:[,-]?(Bold)?(Italic|Oblique)?(?:MT)?)$/.exec(base), fam = STD[base] || (m && STD[m[1].replace(/PS$|-$/g, '')]) || (/^Times/.test(base) ? 'Times-Roman' : null); if (!fam) throw new Unsure(`글자 폭 ${base}`); const b = /Bold/.test(base), i = /Italic|Oblique/.test(base), t = fam === 'Times-Roman'; std = StandardFont.load(t ? (b && i ? 'Times-BoldItalic' : b ? 'Times-Bold' : i ? 'Times-Italic' : 'Times-Roman') : `${fam}${b || i ? '-' : ''}${b ? 'Bold' : ''}${i ? 'Oblique' : ''}`); }
    const stdWidth = (c) => { const u = uni.get(c); if (!u) return 0; try { return std.getWidthOfGlyph(Encodings.WinAnsi.encodeUnicodeCodePoint(u.codePointAt(0)).name) || 0; } catch { return 0; } };
    const miss = num(get(desc, 'MissingWidth')); f.split = (b) => Array.from(b, (c) => [c, 1]); f.width = (c) => (std ? stdWidth(c) / 1000 : c >= first && c - first < ws.size() ? num(ws.lookup(c - first)) * (fm ? fm[0] : 1 / 1000) : miss / 1000);
    f.bytes = (c) => Uint8Array.of(c); f.single = true; f.type3 = type3; f.known = (c) => (std ? stdWidth(c) > 0 : c >= first && c - first < ws.size() && num(ws.lookup(c - first)) > 0); f.tall = fm ? Math.abs(fm[3]) * 1000 : 1;
  }
  const bb = get(desc, 'FontBBox'), up = num(get(desc, 'Ascent')) || (bb instanceof PDFArray ? num(bb.lookup(3)) : 0), down = num(get(desc, 'Descent')) || (bb instanceof PDFArray ? num(bb.lookup(1)) : 0);
  f.ascent = up > 300 && up < 1500 ? up / 1000 : 0.9; f.descent = Math.abs(down) > 20 && Math.abs(down) < 700 ? -Math.abs(down) / 1000 : -0.22; f.flags = num(get(desc, 'Flags')); f.weight = num(get(desc, 'StemV')) || num(get(desc, 'FontWeight'));
  f.uni = (c) => uni.get(c) ?? null; let back = null;
  /** 이 글꼴에 든 글자의 코드. 일부 글자만 넣은 글꼴이면 문서에 쓰인 글자만 있다 */
  f.codeOf = (ch) => { if (!back) { back = new Map(); for (const [c, u] of uni) if (!back.has(u) && f.known(c)) back.set(u, c); } return back.get(ch) ?? null; };
  fonts.set(dict, f); return f;
}

// ── 훑기와 빼기 ──
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']), start = () => ({ ctm: [1, 0, 0, 1, 0, 0], tc: 0, tw: 0, tz: 1, tl: 0, font: null, fontDict: null, size: 0, rise: 0, tr: 0, lw: 1, fill: [], stroke: [] });
const hexStr = (b) => `<${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}>`, fix = (v) => String(+v.toFixed(4));

/**
 * page: pdf-lib 쪽. see: { glyph(g) → 참이면 뺀다, path(p) → 참이면 뺀다, image(i) → 참이면 뺀다 }
 * g: { n 차례, quad, box, u 글자, code, font, size, m(글자 틀), st } / p: { box, segs } / i: { box }
 * 하나라도 뺐으면 쪽의 내용이 바뀐다. → { glyphs, removed }
 */
export function walkPage(doc, page, see) {
  const run = { n: 0, removed: 0, doc, see, depth: 0, gone: [], end: { open: 0, extra: 0 } }, node = page.node, res = node.Resources() || doc.context.obj({}), src = contentsOf(page);
  const out = walk(run, src, res, start());
  if (out) { const r = out.res || res; node.set(PDFName.of('Resources'), r); node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(out.bytes))); }
  return { glyphs: run.n, removed: run.removed, gone: run.gone, end: run.end };
}
export function contentsOf(page) {
  const c = page.node.Contents(), parts = c instanceof PDFArray ? c.asArray().map((_, i) => c.lookup(i)) : c ? [c] : [], bs = parts.filter((p) => p instanceof PDFStream).map(streamBytes);
  const all = new Uint8Array(bs.reduce((n, b) => n + b.length + 1, 0)); let i = 0; for (const b of bs) { all.set(b, i); i += b.length; all[i++] = 10; } return all;
}
export const copyDict = (doc, d) => { const o = doc.context.obj({}); for (const [k, v] of d.entries()) o.set(k, v); return o; };

function walk(run, bytes, res, st0) {
  if (run.depth > 12) throw new Unsure('겹친 그림틀'); let st = st0, tm = null, tlm = null, path = [], pathFrom = -1, clip = false, newRes = null, extra = 0; const used = new Set(), gone = new Set(), rawX = (name) => { const d = res.lookup(PDFName.of('XObject')); return d instanceof PDFDict ? d.get(PDFName.of(name)) : null; }; const stack = [], cuts = [], marked = [];
  const get = (kind, name) => { const d = res.lookup(PDFName.of(kind)); return d instanceof PDFDict ? d.lookup(PDFName.of(name)) : undefined; }, n = (o, i) => o.args[i]?.num ?? 0, cut = (from, to, s) => cuts.push([from, to, typeof s === 'string' ? enc.encode(s) : s]);
  const lineTo = (x, y) => { tlm = mul([1, 0, 0, 1, x, y], tlm); tm = tlm; };
  const touch = () => { for (const m of marked) if (m.op && !m.done) { m.done = true; cut(m.op.from, m.op.to, `/${m.tag || 'Span'} BMC`); } };
  const show = (o, parts, before = '') => {
    const f = st.font; if (!f) throw new Unsure('글꼴 없음'); if (f.vertical) throw new Unsure('세로쓰기'); const out = []; let hit = false;
    for (const p of parts) {
      if (p.num !== undefined) { tm = mul([1, 0, 0, 1, -p.num / 1000 * st.size * st.tz, 0], tm); out.push(p.num); continue; } if (!p.str) continue;
      let i = 0; for (const [code, len] of f.split(p.str)) {
        const w = f.width(code), raw = p.str.subarray(i, i + len); i += len; const word = len === 1 && code === 32 ? st.tw : 0, m = mul([st.size * st.tz, 0, 0, st.size, 0, st.rise], mul(tm, st.ctm)), q = quad(m, 0, f.descent, w, f.ascent);
        const g = { n: run.n++, quad: q, box: boxOf(q), u: f.uni(code), code, font: f, fontDict: st.fontDict, size: st.size, m, w, st, word }; const adv = w * st.size + st.tc + word;
        if (run.see.glyph?.(g)) { hit = true; run.removed++; if (st.size) out.push(-(adv / st.size) * 1000); } else if (out.length && out[out.length - 1] instanceof Array) out[out.length - 1].push(...raw); else out.push([...raw]);
        tm = mul([1, 0, 0, 1, adv * st.tz, 0], tm);
      }
    }
    if (hit) { touch(); const l = []; for (const v of out) if (typeof v === 'number' && typeof l[l.length - 1] === 'number') l[l.length - 1] += v; else l.push(v); cut(o.from, o.to, `${before}[${l.map((v) => (typeof v === 'number' ? fix(v) : hexStr(v))).join(' ')}] TJ`); }
  };
  for (const o of operators(bytes)) {
    const a = o.args;
    switch (o.op) {
      case 'q': stack.push(st); st = { ...st }; break; case 'Q': if (stack.length) st = stack.pop(); else extra++; break;
      case 'cm': st = { ...st, ctm: mul(a.map((x) => x.num ?? 0), st.ctm) }; break;
      case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break; case 'ET': break;
      case 'Tc': st = { ...st, tc: n(o, 0) }; break; case 'Tw': st = { ...st, tw: n(o, 0) }; break; case 'Tz': st = { ...st, tz: n(o, 0) / 100 }; break; case 'TL': st = { ...st, tl: n(o, 0) }; break; case 'Ts': st = { ...st, rise: n(o, 0) }; break; case 'Tr': st = { ...st, tr: n(o, 0) }; break; case 'w': st = { ...st, lw: n(o, 0) }; break;
      case 'Tf': { const d = get('Font', a[0]?.name); st = { ...st, font: d instanceof PDFDict ? readFont(d) : null, fontDict: d, size: n(o, 1) }; break; }
      case 'gs': { const d = get('ExtGState', a[0]?.name), f = d instanceof PDFDict && d.lookup(PDFName.of('Font')); if (d instanceof PDFDict && d.lookup(PDFName.of('SMask')) instanceof PDFDict && run.see.mask?.()) throw new Unsure('비치는 틀'); if (f instanceof PDFArray) { const x = f.lookup(0); st = { ...st, font: readFont(x), fontDict: x, size: num(f.lookup(1)) }; } break; }
      case 'Td': lineTo(n(o, 0), n(o, 1)); break; case 'TD': st = { ...st, tl: -n(o, 1) }; lineTo(n(o, 0), n(o, 1)); break; case 'Tm': tm = tlm = a.map((x) => x.num ?? 0); break; case 'T*': lineTo(0, -st.tl); break;
      case 'Tj': show(o, a); break; case 'TJ': show(o, a[0]?.list || []); break; case "'": lineTo(0, -st.tl); show(o, a, 'T* '); break;
      case '"': st = { ...st, tw: n(o, 0), tc: n(o, 1) }; lineTo(0, -st.tl); show(o, [a[2]], `${fix(st.tw)} Tw ${fix(st.tc)} Tc T* `); break;
      case 'g': case 'rg': case 'k': st = { ...st, fill: [{ op: o.op, args: a.map((x) => x.num) }] }; break; case 'G': case 'RG': case 'K': st = { ...st, stroke: [{ op: o.op, args: a.map((x) => x.num) }] }; break;
      case 'cs': st = { ...st, fill: [{ op: 'cs', name: a[0]?.name, obj: get('ColorSpace', a[0]?.name) }] }; break; case 'CS': st = { ...st, stroke: [{ op: 'CS', name: a[0]?.name, obj: get('ColorSpace', a[0]?.name) }] }; break;
      case 'sc': case 'scn': st = { ...st, fill: [st.fill.find((x) => x.op === 'cs'), { op: o.op, args: a.map((x) => x.num), bad: a.some((x) => x.num === undefined) }].filter(Boolean) }; break; case 'SC': case 'SCN': st = { ...st, stroke: [st.stroke.find((x) => x.op === 'CS'), { op: o.op, args: a.map((x) => x.num), bad: a.some((x) => x.num === undefined) }].filter(Boolean) }; break;
      case 'm': case 'l': case 'c': case 'v': case 'y': if (pathFrom < 0) pathFrom = o.from; for (let i = 0; i + 1 < a.length; i += 2) path.push([...at(st.ctm, n(o, i), n(o, i + 1)), o.op === 'm' ? 1 : 0]); break;
      case 're': { if (pathFrom < 0) pathFrom = o.from; const [x, y, w, h] = a.map((v) => v.num ?? 0); quad(st.ctm, x, y, x + w, y + h).forEach((p, i) => path.push([...p, i ? 0 : 1])); break; }
      case 'h': break; case 'W': case 'W*': clip = true; break;
      case 'sh': if (run.see.shade?.()) throw new Unsure('무늬 바탕'); break;
      case 'BMC': marked.push({}); break; case 'EMC': marked.pop(); break;
      case 'BDC': { const d = a[1]?.dict || {}, r = a[1]?.name ? get('Properties', a[1].name) : null; marked.push(['ActualText', 'Alt', 'E'].some((k) => d[k] || (r instanceof PDFDict && r.has(PDFName.of(k)))) ? { op: o, tag: a[0]?.name } : {}); break; }
      case 'BI': { const q = quad(st.ctm, 0, 0, 1, 1); if (run.see.image?.({ box: boxOf(q), quad: q, inline: true })) { run.removed++; touch(); cut(o.from, o.to, ''); } break; }
      case 'Do': {
        const nm = a[0]?.name, x = get('XObject', nm); if (!(x instanceof PDFStream)) break; run.see.draws?.(rawX(nm)); const kind = x.dict.lookup(PDFName.of('Subtype'))?.asString();
        if (kind === '/Image') { const q = quad(st.ctm, 0, 0, 1, 1); if (run.see.image?.({ box: boxOf(q), quad: q, dict: x.dict })) { run.removed++; touch(); cut(o.from, o.to, ''); gone.add(nm); run.gone.push(rawX(nm)); } else used.add(nm); break; }
        if (kind !== '/Form') break;
        const m = x.dict.lookup(PDFName.of('Matrix')), fm = m instanceof PDFArray ? m.asArray().map((_, i) => num(m.lookup(i))) : [1, 0, 0, 1, 0, 0], fr = x.dict.lookup(PDFName.of('Resources')), was = run.removed; run.depth++;
        const got = walk(run, streamBytes(x), fr instanceof PDFDict ? fr : res, { ...st, ctm: mul(fm, st.ctm) }); run.depth--;
        if (got && run.removed > was) { // 다른 쪽도 같은 틀을 쓸 수 있으므로 고친 사본을 따로 둔다
          gone.add(nm); run.gone.push(rawX(nm)); touch(); const s = run.doc.context.flateStream(got.bytes); for (const [k, v] of x.dict.entries()) if (!['Length', 'Filter', 'DecodeParms', 'Resources', 'Metadata', 'PieceInfo'].includes(k.decodeText())) s.dict.set(k, v); s.dict.set(PDFName.of('Resources'), got.res || (fr instanceof PDFDict ? fr : res));
          newRes ??= copyDict(run.doc, res); const old = newRes.lookup(PDFName.of('XObject')), xo = copyDict(run.doc, old), name = `OdF${run.n}_${run.removed}`; xo.set(PDFName.of(name), run.doc.context.register(s)); newRes.set(PDFName.of('XObject'), xo); cut(o.from, o.to, `/${name} Do`);
        } else used.add(nm);
        break;
      }
      default:
        if (PAINT.has(o.op)) {
          if (path.length && o.op !== 'n' && run.see.path) { const p = { st, box: boxOf(path), segs: path.length, fill: /[fFbB]/.test(o.op), points: path }; if (run.see.path(p)) { if (clip) throw new Unsure('자르기를 겸한 선'); run.removed++; touch(); cut(pathFrom, o.to, ''); } }
          path = []; pathFrom = -1; clip = false;
        }
    }
  }
  if (!run.depth) run.end = { open: stack.length, extra };
  if (!cuts.length) return null;
  const drop = [...gone].filter((x) => !used.has(x)); if (drop.length) { newRes ??= copyDict(run.doc, res); const xo = copyDict(run.doc, newRes.lookup(PDFName.of('XObject'))); for (const x of drop) xo.delete(PDFName.of(x)); newRes.set(PDFName.of('XObject'), xo); }
  cuts.sort((x, y) => x[0] - y[0]);
  const parts = []; let i = 0; for (const [from, to, b] of cuts) { parts.push(bytes.subarray(i, from), Uint8Array.of(32), b, Uint8Array.of(32)); i = to; } parts.push(bytes.subarray(i));
  const all = new Uint8Array(parts.reduce((s, b) => s + b.length, 0)); i = 0; for (const b of parts) { all.set(b, i); i += b.length; } return { bytes: all, res: newRes };
}

/** 쪽의 맨 위에 그리기 명령을 덧붙인다. 앞 내용이 바꿔 둔 상태는 되돌려 놓는다. end: walkPage가 준 것, res: { 갈래: { 이름: 값 } } */
export function appendTo(doc, page, body, end, res = {}) {
  const r = copyDict(doc, page.node.Resources() || doc.context.obj({}));
  for (const [kind, items] of Object.entries(res)) { const old = r.lookup(PDFName.of(kind)), d = old instanceof PDFDict ? copyDict(doc, old) : doc.context.obj({}); for (const [k, v] of Object.entries(items)) d.set(PDFName.of(k), v); r.set(PDFName.of(kind), d); }
  const old = contentsOf(page), a = enc.encode('q '.repeat(1 + end.extra)), b = enc.encode(`\n${'Q '.repeat(1 + end.open)}\n`), c = enc.encode(body), all = new Uint8Array(a.length + old.length + b.length + c.length);
  all.set(a); all.set(old, a.length); all.set(b, a.length + old.length); all.set(c, a.length + old.length + b.length);
  page.node.set(PDFName.of('Resources'), r); page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(all)));
}

/** 이름표에서 닿지 않는 것(지운 내용이 든 옛 조각)을 파일에서 없앤다 */
export function sweep(doc) {
  const { context } = doc, seen = new Set(), todo = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.Encrypt].filter(Boolean);
  while (todo.length) { const o = todo.pop(); if (o instanceof PDFRef) { if (seen.has(o.tag)) continue; seen.add(o.tag); const v = context.lookup(o); if (v) todo.push(v); } else if (o instanceof PDFDict) todo.push(...o.values()); else if (o instanceof PDFArray) todo.push(...o.asArray()); else if (o instanceof PDFStream) todo.push(...o.dict.values()); }
  let n = 0; for (const [ref] of context.enumerateIndirectObjects()) if (!seen.has(ref.tag)) { context.delete(ref); n++; } return n;
}
export const textOf = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : o instanceof PDFBool ? String(o.asBoolean()) : '');
