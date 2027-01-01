// HWPX → 가운데 자료(model.js). HWP는 엔진이 HWPX로 바꾼 것을 읽는다.
import { readZip } from '../../tools/zip.js';
import { parseXml } from './xml.js';
import { Lost, joinRuns, pairMemos, plainChar, solveTracks, imageKind, imageSize } from './model.js';
import { fromHwpx } from './shapes.js';

const PT = 1 / 100;
const signed = (v) => (v > 0x7fffffff ? v - 0x100000000 : v);
const rgb = (c) => (/^#[\da-f]{6}$/i.test(c || '') ? c.toUpperCase() : /^#[\da-f]{8}$/i.test(c || '') ? `#${c.slice(3).toUpperCase()}` : null);
const FMT = { DIGIT: 'decimal', CIRCLED_DIGIT: 'decimalEnclosedCircle', ROMAN_CAPITAL: 'upperRoman', ROMAN_SMALL: 'lowerRoman', LATIN_CAPITAL: 'upperLetter', LATIN_SMALL: 'lowerLetter', HANGUL_SYLLABLE: 'ganada', HANGUL_JAMO: 'chosung', CIRCLED_HANGUL_SYLLABLE: 'ganada', HANGUL_PHONETIC: 'koreanCounting', IDEOGRAPH: 'ideographDigital' };
const ALIGN = { JUSTIFY: 'justify', LEFT: 'left', RIGHT: 'right', CENTER: 'center', DISTRIBUTE: 'dist', DISTRIBUTE_SPACE: 'dist' };
const num = (el, k) => signed(el?.num(k) || 0) * PT;

class Reader {
  constructor(files, keep = false) { this.keep = keep; this.files = new Map(files.map((f) => [f.name, f.data])); this.lost = new Lost(); this.pics = new Map(); }
  xml(name) { const d = this.files.get(name); return d && parseXml(d); }

  header() {
    const h = this.xml('Contents/header.xml'), ref = h.kid('hh:refList'), list = (a, b) => ref.kid(a)?.kids(b) || [];
    const byId = (a, b) => new Map(list(a, b).map((x) => [x.a.id, x]));
    this.faces = Object.fromEntries(list('hh:fontfaces', 'hh:fontface').map((f) => [f.a.lang, new Map(f.kids('hh:font').map((x) => [x.a.id, x.a.face]))]));
    this.borders = byId('hh:borderFills', 'hh:borderFill'); this.numberings = byId('hh:numberings', 'hh:numbering'); this.bullets = byId('hh:bullets', 'hh:bullet');
    const c = byId('hh:charProperties', 'hh:charPr'), p = byId('hh:paraProperties', 'hh:paraPr'), memo = (src, f) => { const m = new Map(); return (id) => { if (!m.has(id)) m.set(id, f(src.get(id))); return m.get(id); }; };
    this.char = memo(c, (x) => (x ? this.charOf(x) : { ...plainChar })); this.shape = memo(p, (x) => (x ? this.shapeOf(x) : { align: 'justify' }));
    this.outline = null;
  }

  charOf(x) {
    const f = x.kid('hh:fontRef'), face = (lang, k) => this.faces[lang]?.get(f?.a[k]), sp = x.kid('hh:spacing'), rt = x.kid('hh:ratio'), rel = x.kid('hh:relSz'), c = { font: face('HANGUL', 'hangul') || '바탕', size: x.num('height', 1000) * PT * (rel ? rel.num('hangul', 100) / 100 : 1), color: rgb(x.a.textColor) || '#000000' };
    const latin = face('LATIN', 'latin'); if (latin && latin !== c.font) c.latin = latin;
    if (x.kid('hh:bold')) c.bold = true; if (x.kid('hh:italic')) c.italic = true;
    const u = x.kid('hh:underline'); if (u && u.a.type === 'BOTTOM') { c.under = true; if (/DOUBLE/.test(u.a.shape)) c.under = 'double'; else if (/DOT|DASH/.test(u.a.shape)) c.under = 'dash'; }
    const s = x.kid('hh:strikeout'); if (s && s.a.shape && s.a.shape !== 'NONE' && s.a.shape !== '3D') c.strike = true;
    const shade = rgb(x.a.shadeColor); if (shade && shade !== '#FFFFFF') c.shade = shade;
    if (x.kid('hh:supscript')) c.sup = 1; else if (x.kid('hh:subscript')) c.sup = -1;
    const r = rt?.num('hangul', 100) ?? 100, k = sp?.num('hangul') ?? 0; if (r !== 100) c.ratio = r; if (k) c.spacing = k;
    return c;
  }

  shapeOf(x) {
    // 새 판은 hp:case(실제 길이)와 hp:default(두 배 길이)를 함께 적는다
    const sw = x.kid('hp:switch'), real = sw?.kid('hp:case'), from = real || sw?.kid('hp:default') || x, k = real ? PT : sw ? PT / 2 : PT / 2;
    const m = from.kid('hh:margin') || x.kid('hh:margin'), v = (n) => signed(m?.kid(n)?.num('value') || 0) * k, first = v('hc:intent'), left = v('hc:left'), ls = from.kid('hh:lineSpacing') || x.kid('hh:lineSpacing');
    const s = { align: ALIGN[x.kid('hh:align')?.a.horizontal] || 'justify', left: left + Math.max(0, -first), right: v('hc:right'), indent: first, before: v('hc:prev'), after: v('hc:next') }, val = ls?.num('value', 160) ?? 160;
    s.line = !ls || ls.a.type === 'PERCENT' ? { pct: val } : ls.a.type === 'FIXED' ? { pt: val * k, exact: true } : ls.a.type === 'AT_LEAST' ? { pt: val * k } : { gap: val * k };
    const br = x.kid('hh:breakSetting'); if (br?.a.keepWithNext === '1') s.keepNext = true; if (br?.a.keepLines === '1') s.keepLines = true; if (br?.a.pageBreakBefore === '1') s.pageBefore = true;
    if (br?.a.breakNonLatinWord === 'BREAK_WORD') s.word = true;
    const h = x.kid('hh:heading'); if (h && h.a.type !== 'NONE') s.list = this.listOf(h);
    if (h?.a.type === 'OUTLINE') s.level = h.num('level');
    const b = x.kid('hh:border'), bf = b && this.borders.get(b.a.borderFillIDRef); if (bf) { const e = this.edges(bf); if (e.fill) s.fill = e.fill; if (e.left || e.right || e.top || e.bottom) s.borders = e; }
    return s;
  }

  listOf(h) {
    const level = h.num('level');
    if (h.a.type === 'BULLET') { const b = this.bullets.get(h.a.idRef); return b ? { kind: 'bullet', id: `b${h.a.idRef}`, level: 0, text: b.a.char || '•' } : null; }
    return { kind: 'number', id: h.a.type === 'OUTLINE' ? 'outline' : `n${h.a.idRef}`, ref: h.a.type === 'OUTLINE' ? null : h.a.idRef, level };
  }
  /** 번호 모양은 구역이 정한 개요 번호까지 알아야 해서 문단을 읽을 때 채운다 */
  fillList(s) {
    if (s.list?.kind === 'bullet') return this.hang(s, s.list.text);
    if (s.list?.kind !== 'number') return s;
    const ref = s.list.ref ?? this.outline, nu = this.numberings.get(ref); if (!nu) return { ...s, list: null };
    const heads = nu.kids('hh:paraHead'), hd = heads.find((p) => p.num('level') === s.list.level + 1); if (!hd || !hd.text.trim()) return { ...s, list: null };
    const label = hd.text.replace(/\^[\dnN]/g, /HANGUL|CIRCLED|IDEO/.test(hd.a.numFormat) ? '가' : '1');
    return this.hang({ ...s, list: { ...s.list, id: `n${ref}`, levels: heads.map((p) => ({ fmt: FMT[p.a.numFormat] || 'decimal', text: p.text.replace(/\^(\d)/g, '%$1').replace(/\^[nN]/g, `%${p.num('level')}`), start: p.num('start', 1) })) } }, label);
  }
  /** 한글은 번호가 차지한 만큼 둘째 줄부터 저절로 들여 쓴다. size는 글자 크기를 안 뒤 곱한다 */
  hang(s, label) { let w = 0.5; for (const c of label) w += /[\u0000-\u024f]/.test(c) ? 0.5 : 1; return { ...s, hang: w }; }

  edges(bf) {
    const side = (n) => { const e = bf.kid(`hh:${n}Border`); if (!e || e.a.type === 'NONE') return null; const t = e.a.type; return { w: Math.max(0.1, parseFloat(e.a.width) || 0.12) * 72 / 25.4, color: rgb(e.a.color) || '#000000', ...(/DOUBLE|SLIM|THICK/.test(t) ? { double: true } : /DOT|DASH/.test(t) ? { dash: true } : {}) }; };
    const o = { left: side('left'), right: side('right'), top: side('top'), bottom: side('bottom') }, w = bf.kid('hc:fillBrush', 'hc:winBrush'), g = bf.kid('hc:fillBrush', 'hc:gradation'), f = rgb(w?.a.faceColor);
    if (f && (w.a.alpha === undefined || w.a.alpha !== '255')) o.fill = f; else if (g) { o.fill = rgb(g.kid('hc:color')?.a.value); this.lost.add('색이 번지는 칸 바탕(한 가지 색으로)'); }
    if (bf.kid('hh:slash') && bf.kid('hh:slash').a.type !== 'NONE' || bf.kid('hh:backSlash') && bf.kid('hh:backSlash').a.type !== 'NONE') o.slash = bf.kid('hh:slash').a.type !== 'NONE' ? 'up' : 'down';
    return o;
  }

  picture(el) {
    const id = el.find('hc:img')?.a.binaryItemIDRef; if (!id) return null;
    if (!this.pics.has(id)) { const it = this.items.get(id), d = it && (this.files.get(it) || this.files.get(`Contents/${it}`)); this.pics.set(id, d || null); }
    const bytes = this.pics.get(id); if (!bytes) { this.lost.add('파일에 들어 있지 않은 그림'); return null; }
    const ext = imageKind(bytes); if (!ext) { this.lost.add('알 수 없는 꼴의 그림'); return null; }
    const cur = el.kid('hp:sz'), im = { bytes, ext, w: num(cur, 'width'), h: num(cur, 'height') }, clip = el.kid('hp:imgClip'), dim = el.kid('hp:imgDim'), px = imageSize(bytes);
    const dw = dim?.num('dimwidth') || (px ? px[0] * 75 : 0), dh = dim?.num('dimheight') || (px ? px[1] * 75 : 0);
    if (clip && dw && dh) { const c = { l: clip.num('left') / dw, t: clip.num('top') / dh, r: 1 - clip.num('right') / dw, b: 1 - clip.num('bottom') / dh }; if (Object.values(c).every((v) => v > -0.01 && v < 0.99) && Object.values(c).some((v) => v > 0.005) && c.l + c.r < 0.98 && c.t + c.b < 0.98) im.crop = c; }
    if (!(im.w > 0 && im.h > 0)) return null;
    if (Math.abs(el.kid('hp:rotationInfo')?.num('angle') || 0) % 360) this.lost.add('돌린 그림(똑바로)');
    return im;
  }

  float(el) {
    const p = el.kid('hp:pos'); if (!p || p.a.treatAsChar === '1') return null;
    const R = { PAPER: 'paper', PAGE: 'margin', COLUMN: 'column', PARA: 'column' }, wrap = { TOP_AND_BOTTOM: 'top', SQUARE: 'square', TIGHT: 'square', THROUGH: 'square', BEHIND_TEXT: 'behind', IN_FRONT_OF_TEXT: 'front' }[el.a.textWrap] || 'top';
    const f = { x: num(p, 'horzOffset'), y: num(p, 'vertOffset'), relX: R[p.a.horzRelTo] || 'column', relY: p.a.vertRelTo === 'PARA' ? 'para' : R[p.a.vertRelTo] || 'para', wrap };
    if (p.a.horzAlign === 'CENTER' || p.a.horzAlign === 'RIGHT') f.alignX = p.a.horzAlign.toLowerCase();
    if (f.relY !== 'para' && (p.a.vertAlign === 'CENTER' || p.a.vertAlign === 'BOTTOM')) f.alignY = p.a.vertAlign.toLowerCase();
    return f;
  }

  table(el) {
    const R = el.num('rowCnt'), C = el.num('colCnt'), cells = [], im = el.kid('hp:inMargin'), box = (m) => ({ l: num(m, 'left'), r: num(m, 'right'), t: num(m, 'top'), b: num(m, 'bottom') }), base = box(im), zones = el.kid('hp:cellzoneList')?.kids('hp:cellzone') || [];
    for (const tr of el.kids('hp:tr')) for (const tc of tr.kids('hp:tc')) {
      const at = tc.kid('hp:cellAddr'), sp = tc.kid('hp:cellSpan'), sz = tc.kid('hp:cellSz'), sub = tc.kid('hp:subList'), row = at.num('rowAddr'), col = at.num('colAddr'), rs = Math.max(1, sp.num('rowSpan', 1)), cs = Math.max(1, sp.num('colSpan', 1));
      const bf = this.borders.get(tc.a.borderFillIDRef), c = { row, col, rs, cs, w: num(sz, 'width'), h: num(sz, 'height'), ...(bf ? this.edges(bf) : {}), valign: { TOP: 'top', BOTTOM: 'bottom' }[sub?.a.vertAlign] || 'center', margin: tc.a.hasMargin === '1' ? box(tc.kid('hp:cellMargin')) : base, head: tc.a.header === '1' }; if (tc.a.protect === '1') c.protect = true;
      if (sub && sub.a.textDirection === 'VERTICAL') c.vertical = true;
      for (const z of zones) { // 여러 칸에 걸친 테두리·배경
        const r0 = z.num('startRowAddr'), r1 = z.num('endRowAddr'), c0 = z.num('startColAddr'), c1 = z.num('endColAddr'), zf = this.borders.get(z.a.borderFillIDRef); if (!zf || row < r0 || row > r1 || col < c0 || col > c1) continue;
        const e = this.edges(zf); if (e.fill && !c.fill) c.fill = e.fill; if (row === r0 && e.top) c.top = e.top; if (row + rs - 1 === r1 && e.bottom) c.bottom = e.bottom; if (col === c0 && e.left) c.left = e.left; if (col + cs - 1 === c1 && e.right) c.right = e.right;
      }
      c.blocks = this.blocks(sub?.kids('hp:p') || []); cells.push(c);
    }
    if (!cells.length) return null;
    const rows = Math.max(R, ...cells.map((c) => c.row + c.rs)), cols = Math.max(C, ...cells.map((c) => c.col + c.cs));
    const t = { t: 'table', widths: solveTracks(cols, cells.map((c) => ({ at: c.col, n: c.cs, size: c.w }))), heights: solveTracks(rows, cells.map((c) => ({ at: c.row, n: c.rs, size: c.h }))), cells, repeat: el.a.repeatHeader === '1' && cells.some((c) => c.head), split: el.a.pageBreak !== 'NONE', tall: num(el.kid('hp:sz'), 'height'), gap: { t: num(el.kid('hp:outMargin'), 'top'), b: num(el.kid('hp:outMargin'), 'bottom') } };
    const cap = el.kid('hp:caption'); if (cap) { t.caption = this.blocks(cap.kid('hp:subList')?.kids('hp:p') || []); t.captionTop = cap.a.side === 'TOP'; }
    return t;
  }

  /** 글상자·도형 안의 글 → 한 칸짜리 표 */
  box(el, sz) {
    const d = el.kid('hp:drawText'); if (!d) return null;
    const blocks = this.blocks(d.kid('hp:subList')?.kids('hp:p') || []), ln = el.kid('hp:lineShape'), m = d.kid('hp:textMargin'), w = num(sz || el.kid('hp:sz'), 'width'), h = num(sz || el.kid('hp:sz'), 'height');
    const f = rgb(el.kid('hc:fillBrush', 'hc:winBrush')?.a.faceColor), b = ln && ln.a.style !== 'NONE' && ln.num('width') > 0 ? { w: ln.num('width') * PT, color: rgb(ln.a.color) || '#000000', ...(/DOT|DASH/.test(ln.a.style) ? { dash: true } : {}) } : null;
    return { t: 'table', box: true, oval: el.n === 'hp:ellipse' || undefined, round: el.num('ratio') || undefined, widths: [Math.max(10, w)], heights: [Math.max(1, h)], split: false, cells: [{ row: 0, col: 0, rs: 1, cs: 1, left: b, right: b, top: b, bottom: b, fill: f && f !== '#FFFFFF' ? f : null, valign: { TOP: 'top', BOTTOM: 'bottom' }[d.kid('hp:subList')?.a.vertAlign] || 'center', margin: { l: num(m, 'left'), r: num(m, 'right'), t: num(m, 'top'), b: num(m, 'bottom') }, blocks, ...(d.kid('hp:subList')?.a.textDirection === 'VERTICAL' ? { vertical: true } : {}) }] };
  }

  /** 문단들 → 덩이(문단·표). 표는 문단 밖으로 나온다 */
  blocks(ps) { const out = []; for (const p of ps) this.para(p, out); return out; }

  para(p, out) {
    let shape = this.fillList(this.shape(p.a.paraPrIDRef));
    if (shape.hang) { const w = shape.hang * (this.char(p.kid('hp:run')?.a.charPrIDRef).size || 10); shape = { ...shape, left: shape.left + shape.indent + w > shape.left ? shape.left + shape.indent + w : shape.left, indent: Math.min(shape.indent, -w) }; }
    let runs = [], first = true, made = 0; const whole = []; const after = [];
    const flush = (end) => {
      const list = joinRuns(pairMemos(runs)); runs = [];
      if (!list.length && !(end && !made)) return;
      const q = { t: 'p', shape, runs: list, mark }; if (first) { if (p.a.pageBreak === '1' || shape.pageBefore) q.pageBreak = true; if (p.a.columnBreak === '1') q.columnBreak = true; } else if (shape.list || shape.indent > 0) q.shape = { ...shape, list: null, indent: Math.min(0, shape.indent), before: 0 };
      first = false; whole.push(q); out.push(q);
    };
    const block = (t, f, el, char) => { if (this.keep) { const m = el?.kid('hp:outMargin'); t.out = { l: num(m, 'left'), r: num(m, 'right'), t: num(m, 'top'), b: num(m, 'bottom') }; if (f) t.float = f; else t.inline = true; runs.push({ table: t, char }); return; } // 표 하나: 글자처럼이면 앞 글 다음에, 떠 있으면 문단 앞에
      if (!f) { flush(); if (shape.align !== 'justify' && shape.align !== 'left') t.align = shape.align; else if (shape.left + shape.indent > 0.5 && !t.box) t.indent = shape.left + Math.min(0, shape.indent) + Math.max(0, shape.indent); t.before = made ? 0 : shape.before; t.after = shape.after; } else if (f.wrap === 'top' && f.relY === 'para') { if (f.alignX) t.align = f.alignX; else if (Math.abs(f.x) > 0.5 && f.relX === 'column') t.indent = f.x; } else t.float = f; // '자리 차지' 표는 글 흐름에 놓인 표와 같다
      if (first && (p.a.pageBreak === '1' || shape.pageBefore)) { t.pageBreak = true; first = false; }
      if (t.captionTop && t.caption) out.push(...t.caption);
      if (!t.box && (!f || f.wrap === 'top' && f.relY === 'para')) { // 표 위아래의 빈 자리: 바깥 여백과, 글자처럼 놓인 표에는 그 줄의 줄 간격
        const m = t.gap || {}, h = t.tall + (m.t || 0) + (m.b || 0), line = f ? null : (p.kid('hp:linesegarray')?.kids('hp:lineseg') || []).find((l) => num(l, 'vertsize') >= h - 1);
        t.over = (m.t || 0) + (made || f ? 0 : Math.max(0, shape.before || 0)); t.under = (m.b || 0) + (line ? num(line, 'spacing') : 0) + (f ? 0 : Math.max(0, shape.after || 0));
      }
      out.push(t); made++;
      if (!t.captionTop && t.caption) out.push(...t.caption);
      delete t.caption;
    };
    let mark = { ...plainChar }, link = null;
    const inside = (el, char, run) => {
      switch (el.n) {
        case 'hp:t': {
          let s = ''; const put = () => { if (s) runs.push({ text: s, char: link ? { ...char, link } : char }); s = ''; };
          let pen = null;
          for (const x of el.c) {
            if (!x.n) { if (pen) { put(); s = x; const c = { ...char, shade: pen }; runs.push({ text: s, char: c }); s = ''; } else s += x; } else if (x.n === 'hp:tab') s += '\t'; else if (x.n === 'hp:lineBreak') s += '\n'; else if (x.n === 'hp:nbSpace') s += '\u00a0'; else if (x.n === 'hp:fwSpace') s += '\u3000'; else if (x.n === 'hp:hyphen') s += '\u00ad';
            else if (x.n === 'hp:markpenBegin') { put(); pen = rgb(x.a.color); if (pen === '#FFFFFF') pen = null; } else if (x.n === 'hp:markpenEnd') pen = null; else if (x.n === 'hp:insertBegin' || x.n === 'hp:deleteBegin') this.lost.add('변경 추적 표시');
          }
          put(); break;
        }
        case 'hp:ctrl': for (const x of el.els) inside(x, char, run); break;
        case 'hp:tbl': { const t = this.table(el), f = this.float(el); if (t) block(t, f, el, char); break; }
        case 'hp:pic': { const im = this.picture(el), f = this.float(el); if (im) { if (f) im.float = f; runs.push({ image: im, char }); } const cap = el.kid('hp:caption'); if (cap) after.push(...this.blocks(cap.kid('hp:subList')?.kids('hp:p') || [])); break; }
        case 'hp:rect': case 'hp:ellipse': case 'hp:polygon': case 'hp:arc': case 'hp:curve': case 'hp:line': case 'hp:connectLine': this.shapeEl(el, el, block, runs, char); break;
        case 'hp:container': {
          // 묶은 도형은 풀어서 하나씩 제자리에. 안쪽의 자리는 묶음의 처음 크기에서 잰 값이다
          const walk = (g, f, kx, ky) => { for (const x of g.els) {
            if (!/^hp:(pic|container|rect|ellipse|polygon|arc|curve|line|connectLine)$/.test(x.n)) continue;
            const o = x.kid('hp:offset'), at = f && { ...f, alignX: undefined, alignY: undefined, x: (f.x || 0) + num(o, 'x') * kx, y: (f.y || 0) + num(o, 'y') * ky };
            if (x.n === 'hp:container') walk(x, at, kx, ky); else if (x.n === 'hp:pic') { const im = this.picture(x); if (im) { im.w *= kx; im.h *= ky; if (at) im.float = at; runs.push({ image: im, char }); } } else this.shapeEl(x, x, block, runs, char, at, kx, ky);
          } };
          const f = this.float(el), org = el.kid('hp:orgSz'), cur = el.kid('hp:curSz'); this.lost.add('묶은 도형(하나씩 풀어서)'); walk(el, f, (num(cur, 'width') || 1) / (num(org, 'width') || num(cur, 'width') || 1), (num(cur, 'height') || 1) / (num(org, 'height') || num(cur, 'height') || 1)); break;
        }
        case 'hp:equation': { const s = el.kid('hp:script')?.text || ''; if (s.trim()) runs.push({ eq: s, char: { ...char, ...(el.num('baseUnit') ? { size: el.num('baseUnit') / 100 } : {}), color: rgb(el.a.textColor) || char.color } }); break; }
        case 'hp:chart': case 'hp:ole': this.lost.add(el.n === 'hp:chart' ? '차트' : '끼워 넣은 개체'); break;
        case 'hp:switch': { const d = el.kid('hp:default') || el.kid('hp:case'); for (const x of d?.els || []) inside(x, char, run); break; }
        case 'hp:compose': runs.push({ text: el.a.composeText || '', char }); this.lost.add('글자 겹치기(이어서)'); break;
        case 'hp:dutmal': runs.push({ text: el.kid('hp:mainText')?.text || '', ruby: el.kid('hp:subText')?.text || '', char }); break;
        case 'hp:footNote': case 'hp:endNote': runs.push({ note: { end: el.n === 'hp:endNote', blocks: this.blocks(el.kid('hp:subList')?.kids('hp:p') || []) }, char }); break;
        case 'hp:autoNum': {
          const k = el.a.numType; if (k === 'PAGE') runs.push({ field: 'page', char }); else if (k === 'TOTAL_PAGE') runs.push({ field: 'pages', char }); else if (k !== 'FOOTNOTE' && k !== 'ENDNOTE') runs.push({ text: `${el.a.num || ''}`, char }); else runs.push({ noteMark: true, char }); break;
        }
        case 'hp:header': case 'hp:footer': { const on = { EVEN: 'even', ODD: 'odd' }[el.a.applyPageType] || 'both', kind = el.n.slice(3), heads = this.sec.heads.filter((h) => !(h.kind === kind && h.on === on)); if (heads.length < this.sec.heads.length) this.lost.add('구역 가운데서 바뀌는 머리말·꼬리말'); this.sec.heads = [...heads, { kind, on, blocks: this.blocks(el.kid('hp:subList')?.kids('hp:p') || []) }]; break; }
        case 'hp:pageNum': if (el.a.pos !== 'NONE') this.sec.pageNum = { pos: el.a.pos, dash: el.a.sideChar === '-', fmt: FMT[el.a.formatType] || 'decimal' }; break;
        case 'hp:newNum': if (el.a.numType === 'PAGE') { if (this.sec.blocks.length + out.length < 1) this.sec.page.start = el.num('num', 1); else if (out === this.sec.blocks && el.num('num', 1)) this.sec.page.restart = true; } break;
        case 'hp:colPr': if (out === this.sec?.blocks) this.columns(el); break;
        case 'hp:pageHiding': if (el.a.hidePageNum === '1' || el.a.hideHeader === '1') this.lost.add('한 쪽만 머리말·쪽 번호 감추기'); break;
        case 'hp:fieldBegin': if (el.a.type === 'HYPERLINK') { const cmd = [...el.all('hp:stringParam')].find((x) => /Command|Path/i.test(x.a.name || ''))?.text || '', url = cmd.split(/(?<!\\);/)[0].replace(/\\(.)/g, '$1'); link = /^(https?:|mailto:|www\.)/i.test(url) ? url.replace(/^www\./i, 'http://www.') : null; } else if (el.a.type === 'MEMO') { const p = (n) => el.kid('hp:parameters')?.els.find((x) => x.a.name === n)?.text, t = new Date(p('CreateDateTime') || ''); (this.memos ||= new Set()).add(el.a.id); runs.push({ memo: { id: el.a.id, author: p('Author') || '', date: Number.isNaN(t.getTime()) ? null : t.toISOString().replace(/\.\d+Z/, 'Z'), blocks: this.blocks(el.kid('hp:subList')?.kids('hp:p') || []) } }); } break;
        case 'hp:fieldEnd': if (this.memos?.has(el.a.beginIDRef)) runs.push({ memoEnd: el.a.beginIDRef }); else link = null; break;
        case 'hp:bookmark': if (this.keep && el.a.name) runs.push({ bookmark: el.a.name, char }); break;
        case 'hp:secPr': case 'hp:pageNumCtrl': case 'hp:indexmark': break;
        case 'hp:hiddenComment': this.lost.add('숨은 설명'); break;
        case 'hp:textart': { const pr = el.kid('hp:textartPr'), sz = el.kid('hp:sz'), cur = el.kid('hp:curSz'), ln = el.kid('hp:lineShape'), f = this.float(el), rot = el.kid('hp:rotationInfo')?.num('angle') || 0; if (el.a.text) runs.push({ art: { text: el.a.text.replace(/\r\n?/g, '\n'), font: pr?.a.fontName || '맑은 고딕', bold: /BOLD/.test(pr?.a.fontStyle || ''), italic: /ITALIC/.test(pr?.a.fontStyle || ''), w: num(sz, 'width') || num(cur, 'width'), h: num(sz, 'height') || num(cur, 'height'), fill: rgb(el.kid('hc:fillBrush', 'hc:winBrush')?.a.faceColor), line: ln && ln.a.style !== 'NONE' ? { w: num(ln, 'width'), color: rgb(ln.a.color) || '#000000' } : null, ...(rot ? { rot } : {}), ...(f ? { float: f } : {}) }, char }); if (pr && pr.a.textShape !== 'RECTANGLE') this.lost.add('휜 글맵시(반듯하게)'); } break;
        case 'hp:btn': case 'hp:radioBtn': case 'hp:checkBtn': case 'hp:comboBox': case 'hp:listBox': case 'hp:edit': case 'hp:scrollBar': this.lost.add('양식 개체'); break;
        case 'hp:video': this.lost.add('동영상'); break;
        default:
      }
    };
    for (const run of p.kids('hp:run')) { const char = this.char(run.a.charPrIDRef); if (first && !runs.length) mark = char; for (const el of run.els) inside(el, char, run); }
    flush(true); out.push(...after);
    const n = p.kid('hp:linesegarray')?.kids('hp:lineseg').length; if (n && whole.length === 1) whole[0].rows = n; // 한글이 나눠 둔 줄 수
  }

  shapeEl(el, _, block, runs, char, group, kx = 1, ky = 1) {
    const f = group || this.float(el);
    if (el.kid('hp:drawText')) { const own = el.kid('hp:sz'), sz = own?.num('width') ? own : el.kid('hp:curSz'), t = this.box(el, sz); if (t) { t.widths[0] *= kx; t.heights[0] *= ky; block(t, f, el, char); } } else if (/^hp:(rect|ellipse|polygon|arc|curve|line|connectLine)$/.test(el.n)) { const draw = fromHwpx(el, f, kx, ky); if (draw) runs.push({ draw, char }); }
  }

  /** 단 모양. 구역 가운데서 바뀌면 이어지는 구역을 새로 연다 */
  columns(el) {
    const cols = { n: Math.max(1, el.num('colCount', 1)), gap: num(el, 'sameGap') || num(el.kid('hp:colSz'), 'gap') };
    const list = el.kids('hp:colSz'), p = this.sec.page; if (cols.n > 1 && el.a.sameSz === '0' && list.length === cols.n) { const raw = list.flatMap((x, i) => (i < cols.n - 1 ? [x.num('width'), x.num('gap')] : [x.num('width')])), sum = raw.reduce((x, y) => x + y, 0); if (sum > 0) cols.share = raw.map((v) => v / sum * (p.w - p.left - p.right)); } // 폭은 온 폭에 대한 비율로 적혀 있다
    if (!this.sec.blocks.length) { this.sec.cols = cols; return; }
    if (cols.n === this.sec.cols.n) return;
    const next = { ...this.sec, page: { ...this.sec.page, start: 0 }, cols, continuous: true, blocks: [], heads: this.sec.heads };
    this.pendingSection = next;
  }

  section(x) {
    const ps = x.kids('hp:p'), pr = x.find('hp:secPr'), pg = pr?.kid('hp:pagePr'), m = pg?.kid('hp:margin'); this.outline = pr?.a.outlineShapeIDRef || this.outline;
    let w = num(pg, 'width') || 595.28, h = num(pg, 'height') || 841.89; if (pg?.a.landscape === 'NARROWLY') [w, h] = [h, w];
    const hd = num(m, 'header'), ft = num(m, 'footer'), first = { page: { w, h, left: num(m, 'left') + num(m, 'gutter'), right: num(m, 'right'), top: num(m, 'top') + hd, bottom: num(m, 'bottom') + ft, head: num(m, 'top'), foot: num(m, 'bottom'), start: pr?.kid('hp:startNum')?.num('page') || 0 }, cols: { n: 1, gap: 0 }, heads: [], pageNum: null, blocks: [] };
    this.sec = first; const out = [first];
    const bf = pr?.kids('hp:pageBorderFill').find((b) => b.a.type === 'BOTH'), e = bf && this.borders.get(bf.a.borderFillIDRef); if (e) { const k = this.edges(e); if (k.left || k.right || k.top || k.bottom) { const o = bf.kid('hp:offset'); first.page.box = { ...k, paper: bf.a.textBorder !== 'PAPER', gap: num(o, 'left') }; } }
    for (const p of ps) {
      this.pendingSection = null; const at = this.sec; this.para(p, at.blocks);
      if (this.pendingSection) { // 이 문단부터 새 단 모양
        const next = this.pendingSection, own = at.blocks.splice(this.lastStart ?? at.blocks.length); next.blocks.push(...own); this.sec = next; out.push(next);
      }
      this.lastStart = this.sec.blocks.length;
    }
    // 구역 안의 머리말·쪽 번호는 구역 전체에 걸린다
    for (const s of out) { s.heads = this.sec.heads; s.pageNum = this.sec.pageNum; }
    return out;
  }

  async read() {
    this.header();
    const hpf = this.xml('Contents/content.hpf'); this.items = new Map([...hpf.all('opf:item')].map((i) => [i.a.id, i.a.href]));
    const order = [...hpf.all('opf:itemref')].map((r) => this.items.get(r.a.idref)).filter((n) => /section\d+\.xml$/.test(n || '')), names = order.length ? order : [...this.files.keys()].filter((n) => /section\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const sections = [];
    for (const n of names) { const x = this.xml(this.files.has(n) ? n : `Contents/${n}`); if (x) { this.lastStart = 0; sections.push(...this.section(x)); } }
    if ([...this.files.keys()].some((n) => /masterpage/i.test(n))) this.lost.add('바탕쪽');
    return { sections, lost: this.lost };
  }
}

/** keep: 표를 글 사이의 제자리에 두고 책갈피도 읽는다(ODT로 저장할 때) */
export async function readHwpx(bytes, { keep = false } = {}) { return new Reader(await readZip(bytes), keep).read(); }
