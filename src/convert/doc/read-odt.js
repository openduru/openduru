// ODT → 가운데 자료(model.js). 공문에 쓰는 한컴의 ODT와 리브레오피스·워드의 ODT를 읽는다. 근거는 공개 표준(ODF 1.2)과 저장된 파일의 값이다.
// 한컴은 한글 표를 '표 하나만 든 글상자'로 적는다. 그런 글상자는 표로 되돌리고, 놓인 자리(글자처럼, 쪽의 아래 …)는 글상자의 것을 쓴다.
import { readZip } from '../../tools/zip.js';
import { parseXml } from './xml.js';
import { Lost, joinRuns, plainChar, imageKind, imageSize } from './model.js';
import { runHeight, spacesBeforeTable } from './line-height.js';

const UNIT = { cm: 72 / 2.54, mm: 72 / 25.4, in: 72, inch: 72, pt: 1, pc: 12, px: 0.75 };
/** '1.2cm' → 포인트. 길이가 아니면 d */
export function len(v, d = 0) { const m = /^\s*(-?[\d.]+)\s*(cm|mm|inch|in|pt|pc|px)\s*$/.exec(v || ''); return m ? parseFloat(m[1]) * UNIT[m[2]] : d; }
const pct = (v) => { const m = /^\s*(-?[\d.]+)%\s*$/.exec(v || ''); return m ? parseFloat(m[1]) : null; };
const rgb = (v) => (/^#[\da-f]{6}$/i.test(v || '') ? v.toUpperCase() : null);
const yes = (v) => v === 'true';
/** 'cm 굵기, 모양, 색' 하나 */
function edge(v, double) { if (!v || /^none|^hidden/.test(v)) return null; const w = /(-?[\d.]+(?:cm|mm|in|pt|pc|px))/.exec(v)?.[1], s = /\b(none|hidden|solid|double|dotted|dashed|dash-dot|dot-dash|groove|ridge|inset|outset)\b/.exec(v)?.[1]; if (s === 'none' || s === 'hidden') return null; let n = len(w, /thick/.test(v) ? 2 : 0.5); if (s === 'double') { const three = (double || '').split(/\s+/).map((x) => len(x)); if (three.length === 3) n = Math.max(0.25, (three[0] + three[2]) / 2); else n /= 3; } return n > 0 ? { w: n, color: rgb(/#[\da-f]{6}/i.exec(v)?.[0]) || '#000000', ...(s === 'double' ? { double: true } : /dot|dash/.test(s || '') ? { dash: true } : {}) } : null; }
const NUM = { 1: 'decimal', a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman', '가, 나, 다, ...': 'ganada', 'ㄱ, ㄴ, ㄷ, ...': 'chosung', '①, ②, ③, ...': 'decimalEnclosedCircle', '一, 二, 三, ...': 'chineseCounting' };
const SHAPES = new Set(['draw:frame', 'draw:rect', 'draw:ellipse', 'draw:circle', 'draw:line', 'draw:connector', 'draw:custom-shape', 'draw:g', 'draw:polygon', 'draw:polyline', 'draw:path', 'draw:control', 'draw:caption', 'draw:a']);
const PROPS = { 'style:paragraph-properties': 'p', 'style:text-properties': 'c', 'style:graphic-properties': 'g', 'style:table-properties': 't', 'style:table-column-properties': 'col', 'style:table-row-properties': 'row', 'style:table-cell-properties': 'cell', 'style:section-properties': 'sec' };

class Reader {
  constructor(files) { this.files = new Map(files.map((f) => [f.name.replace(/^\.\//, ''), f.data])); this.lost = new Lost(); this.pics = new Map(); this.lists = 0; this.counts = new Map(); }

  styles() {
    this.byName = new Map(); this.base = new Map(); this.faces = new Map(); this.listStyles = new Map(); this.layouts = new Map(); this.masters = new Map(); this.memo = new Map();
    const styles = this.files.get('styles.xml'), docs = [styles && parseXml(styles), this.doc].filter(Boolean), raw = [];
    for (const [i, d] of docs.entries()) {
      for (const f of d.kid('office:font-face-decls')?.kids('style:font-face') || []) this.faces.set(f.a['style:name'], (f.a['svg:font-family'] || f.a['style:name']).split(',')[0].replace(/^\s*['"]|['"]\s*$/g, ''));
      for (const g of ['office:styles', 'office:automatic-styles']) for (const s of d.kid(g)?.els || []) {
        if (s.n === 'style:style') this.byName.set(`${i && g === 'office:automatic-styles' ? 'a' : g === 'office:automatic-styles' ? 's' : ''}|${s.a['style:family']}|${s.a['style:name']}`, s);
        else if (s.n === 'style:default-style') this.base.set(s.a['style:family'], s); else if (s.n === 'text:list-style') this.listStyles.set(s.a['style:name'], s); else if (s.n === 'text:outline-style') this.outline = s; else if (s.n === 'style:page-layout') this.layouts.set(s.a['style:name'], s);
        raw.push(s);
      }
      for (const m of d.kid('office:master-styles')?.kids('style:master-page') || []) this.masters.set(m.a['style:name'], m);
    }
    const page = docs[0]?.kid('office:styles'); this.notes = page?.kids('text:notes-configuration') || [];
    // 한컴이 적은 파일인지: 만든 프로그램 이름이나, 글자 크기를 늘 '12.00pt'처럼 적는 버릇으로 안다. 한컴의 줄 간격 %는 한글과 같은 뜻이라 그대로 쓴다
    const maker = this.files.get('meta.xml') ? parseXml(this.files.get('meta.xml')).find('meta:generator')?.text || '' : '', sizes = raw.flatMap((s) => s.kid('style:text-properties')?.a['fo:font-size'] || []).slice(0, 40);
    this.hancom = /hancom|hwp|한글|한컴/i.test(maker) || (!/libre|openoffice|microsoft|word|google|calligra/i.test(maker) && sizes.length > 0 && sizes.every((v) => /^\d+\.\d\dpt$/.test(v)));
  }
  style(family, name) { return this.byName.get(`${this.head ? 's' : 'a'}|${family}|${name}`) || this.byName.get(`|${family}|${name}`) || this.byName.get(`${this.head ? 'a' : 's'}|${family}|${name}`); }
  /** 물려받은 것까지 합친 모양 → { p, c, g, t, col, row, cell, sec, a(스타일 자신의 값) } */
  props(family, name) {
    const key = `${this.head ? 1 : 0}|${family}|${name || ''}`; if (this.memo.has(key)) return this.memo.get(key);
    const chain = [], seen = new Set(); let s = name ? this.style(family, name) : family === 'paragraph' ? this.style(family, 'Standard') : null; while (s && !seen.has(s)) { seen.add(s); chain.unshift(s); s = s.a['style:parent-style-name'] && this.style(family, s.a['style:parent-style-name']); }
    const out = { a: chain.at(-1)?.a || {} }, base = this.base.get(family); if (base) chain.unshift(base);
    for (const x of chain) {
      for (const k of ['style:master-page-name', 'style:list-style-name', 'style:default-outline-level']) if (x.a[k] !== undefined && k !== 'style:master-page-name') out[k] = x.a[k];
      for (const e of x.els) { const p = PROPS[e.n]; if (!p) continue; const own = { ...e.a }; if (p === 'c') this.size(own, out.c); out[p] = { ...out[p], ...own }; for (const n of ['style:tab-stops', 'style:columns', 'style:background-image']) if (e.kid(n)) out[p][n] = e.kid(n); }
    }
    this.memo.set(key, out); return out;
  }
  /** '80%'로 적은 글자 크기 */
  size(own, up) { for (const k of ['fo:font-size', 'style:font-size-asian']) { const r = pct(own[k]); if (r !== null) own[k] = `${len(up?.[k], 12) * r / 100}pt`; } }

  charOf(c = {}) {
    const face = (name, fam) => this.faces.get(c[name]) || c[name] || (c[fam] || '').split(',')[0].replace(/^\s*['"]|['"]\s*$/g, ''), latin = face('style:font-name', 'fo:font-family'), font = face('style:font-name-asian', 'style:font-family-asian') || latin || '바탕';
    const size = len(c['style:font-size-asian']) || len(c['fo:font-size'], 12), o = { font, size, color: rgb(c['fo:color']) || '#000000' };
    if (latin && latin !== font) o.latin = latin;
    if (/bold|[6-9]00/.test(c['style:font-weight-asian'] || c['fo:font-weight'] || '')) o.bold = true;
    if (/italic|oblique/.test(c['style:font-style-asian'] || c['fo:font-style'] || '')) o.italic = true;
    const us = c['style:text-underline-style'], ut = c['style:text-underline-type']; if ((us && us !== 'none') || (!us && ut && ut !== 'none')) o.under = ut === 'double' ? 'double' : /dot|dash/.test(us || '') ? 'dash' : true;
    const ss = c['style:text-line-through-style'], st = c['style:text-line-through-type']; if ((ss && ss !== 'none') || (!ss && st && st !== 'none')) o.strike = true;
    const shade = rgb(c['fo:background-color']); if (shade && shade !== '#FFFFFF') o.shade = shade;
    const pos = /^\s*(super|sub|-?[\d.]+%)/.exec(c['style:text-position'] || '')?.[1]; if (pos) { const n = pos === 'super' ? 1 : pos === 'sub' ? -1 : parseFloat(pos); if (n) o.sup = n > 0 ? 1 : -1; }
    const scale = pct(c['style:text-scale']); if (scale && Math.round(scale) !== 100) o.ratio = Math.round(scale);
    const space = len(c['fo:letter-spacing']); if (space) { const n = Math.round(space / size * 100); if (n) o.spacing = n; }
    return o;
  }

  shapeOf(st) {
    const p = st.p || {}, L = (k) => len(p[k], p['fo:margin'] && /margin-/.test(k) ? len(p['fo:margin']) : 0), al = p['fo:text-align'];
    const s = { align: { center: 'center', end: 'right', right: 'right', justify: 'justify' }[al] || 'left', left: L('fo:margin-left'), right: L('fo:margin-right'), indent: L('fo:text-indent'), before: L('fo:margin-top'), after: L('fo:margin-bottom') };
    if (p['fo:text-align-last'] === 'justify' && al === 'justify') s.align = 'dist';
    const h = p['fo:line-height'], r = pct(h); s.raw = r !== null ? { pct: r } : h && h !== 'normal' ? { pt: len(h), exact: true } : p['style:line-height-at-least'] ? { pt: len(p['style:line-height-at-least']) } : p['style:line-spacing'] ? { gap: len(p['style:line-spacing']) } : { pct: 100 };
    if (p['fo:keep-with-next'] === 'always') s.keepNext = true; if (p['fo:keep-together'] === 'always') s.keepLines = true;
    s.word = false; // 우리글은 글자에서 줄을 나눈다(ODF에는 어절로 나누라는 값이 없다)
    const lv = parseInt(st['style:default-outline-level'], 10); if (lv > 0) s.level = lv - 1;
    const fill = rgb(p['fo:background-color']); if (fill && fill !== '#FFFFFF') s.fill = fill;
    const b = this.sides(p); if (b) s.borders = b;
    const tabs = p['style:tab-stops']?.kids('style:tab-stop').map((t) => ({ pos: len(t.a['style:position']) + (this.hancom ? 0 : s.left), type: { right: 'right', center: 'center', char: 'decimal' }[t.a['style:type']] || 'left', leader: !!t.a['style:leader-style'] && t.a['style:leader-style'] !== 'none' })).filter((t) => t.pos > 0); if (tabs?.length) s.tabs = tabs.sort((x, y) => x.pos - y.pos);
    return s;
  }
  sides(p) { const o = {}; let any = false; for (const k of ['left', 'right', 'top', 'bottom']) { o[k] = edge(p[`fo:border-${k}`] ?? p['fo:border'], p[`style:border-line-width-${k}`] || p['style:border-line-width']); if (o[k]) any = true; } return any ? o : null; }
  /** 한글의 %는 글자 크기의 배수, ODF의 %는 글꼴 한 줄 높이의 배수다. 한컴의 ODT 편집기도 글꼴 높이의 배수로 그린다(123%인 굴림체 12pt가 19.2pt) */
  line(raw, runs, mark) {
    if (raw.pct === undefined) return raw; const list = runs.filter((r) => r.text !== undefined && r.text.trim()), use = list.length ? list : [{ text: '', char: mark }], size = Math.max(...use.map((r) => r.char.size));
    return { pct: Math.round(Math.max(60, Math.min(500, Math.max(...use.map((r) => runHeight(r.char, r.text) * r.char.size)) / size * raw.pct))) };
  }

  picture(href) {
    const name = (href || '').replace(/^\.\//, ''); if (!name || /^[a-z]+:/i.test(name)) { this.lost.add('파일에 들어 있지 않은 그림'); return null; }
    if (!this.pics.has(name)) this.pics.set(name, this.files.get(name) || null); const bytes = this.pics.get(name), ext = bytes && imageKind(bytes); if (!ext) this.lost.add(bytes ? '알 수 없는 꼴의 그림' : '파일에 들어 있지 않은 그림'); return ext ? { bytes, ext } : null;
  }

  /** 놓인 자리. 글자처럼이면 null */
  float(el, g, w) {
    const how = el.a['text:anchor-type'] || 'paragraph'; if (how === 'as-char') return null;
    const X = { page: 'paper', 'page-start-margin': 'paper', 'page-end-margin': 'paper', 'page-content': 'margin' }, hr = g['style:horizontal-rel'], vr = g['style:vertical-rel'], hp = g['style:horizontal-pos'], vp = g['style:vertical-pos'], wr = g['style:wrap'], page = how === 'page';
    const f = { x: len(el.a['svg:x']), y: len(el.a['svg:y']), relX: X[hr] || (page && !hr ? 'paper' : 'column'), relY: { page: 'paper', 'page-content': 'margin' }[vr] || (page && !vr ? 'paper' : 'para'), wrap: { none: 'top', 'run-through': g['style:run-through'] === 'background' ? 'behind' : 'front' }[wr || 'none'] || 'square' };
    if (/^(center|right|outside|from-right)$/.test(hp || '')) { if (hp !== 'from-right') f.alignX = hp === 'center' ? 'center' : 'right'; } else if (hp && !/^from-/.test(hp)) f.x = 0;
    if (/^(middle|bottom)$/.test(vp || '')) { if (f.relY === 'para') f.y = 0; else f.alignY = vp === 'middle' ? 'center' : 'bottom'; } else if (vp && !/^from-/.test(vp)) f.y = 0;
    if (w && f.wrap === 'top' && f.relY === 'para') f.para = true;
    return f;
  }

  /** 그림·글상자·도형 하나 → run들 */
  object(el, char) {
    if (el.n === 'draw:a') return el.els.flatMap((x) => (SHAPES.has(x.n) ? this.object(x, char) : []));
    if (el.n === 'draw:g') { const f = { anchor: el.a['text:anchor-type'] || 'paragraph' }; this.lost.add('묶은 도형(하나씩 풀어서)'); return el.els.flatMap((x) => { if (!SHAPES.has(x.n)) return []; x.a['text:anchor-type'] ||= f.anchor === 'as-char' ? 'paragraph' : f.anchor; return this.object(x, char); }); }
    const g = this.props('graphic', el.a['draw:style-name']).g || {}, w = len(el.a['svg:width']) || len(g['fo:min-width']) || len(el.a['fo:min-width']), h = len(el.a['svg:height']) || len(g['fo:min-height']) || len(el.a['fo:min-height']);
    const box = el.kid('draw:text-box'), M = (k) => len(g[`fo:margin-${k}`], len(g['fo:margin'])), out = { l: M('left'), r: M('right'), t: M('top'), b: M('bottom') }, float = this.float(el, g, true);
    if (box) {
      const inner = this.blocks(box), tables = inner.filter((b) => b.t === 'table'), only = tables.length === 1 && inner.every((b) => b === tables[0] || (!b.runs.length && inner.length <= 2));
      if (only) { const t = tables[0]; if (float) t.float = float; else t.inline = true; t.out = out; t.align = undefined; t.indent = 0; t.split = t.breaks; return [{ table: t, char }]; }
      return [{ table: this.box(inner, g, w || 200, h || len(box.a['fo:min-height']) || 20, float, out), char }];
    }
    const img = el.kids('draw:image').find((i) => i.a['xlink:href'] && !/\.svm$/i.test(i.a['xlink:href']));
    if (img) {
      const p = this.picture(img.a['xlink:href']); if (!p) return []; const px = imageSize(p.bytes), im = { ...p, w: w || (px?.[0] || 100) * 0.75, h: h || (px?.[1] || 100) * 0.75, out, alt: el.kid('svg:title')?.text || el.kid('svg:desc')?.text || '' };
      const c = /rect\(([^)]*)\)/.exec(g['fo:clip'] || '')?.[1].split(/[\s,]+/).filter(Boolean).map((v) => len(v)); if (c?.length === 4 && c.some((v) => Math.abs(v) > 0.5) && px) { const W = px[0] * 0.75, H = px[1] * 0.75, k = { t: c[0] / H, r: c[1] / W, b: c[2] / H, l: c[3] / W }; if (k.l + k.r < 0.98 && k.t + k.b < 0.98 && Object.values(k).every((v) => v > -0.01)) im.crop = k; }
      if (float) im.float = float; return [{ image: im, char }];
    }
    if (el.n === 'draw:frame') { this.lost.add(el.kid('draw:object') || el.kid('draw:object-ole') ? '끼워 넣은 개체' : '알 수 없는 개체'); return []; }
    if (el.n === 'draw:control') { this.lost.add('양식 개체'); return []; }
    const line = g['draw:stroke'] === 'none' ? null : { w: Math.max(0.3, len(g['svg:stroke-width'], 0.3)), color: rgb(g['svg:stroke-color']) || '#000000', ...(g['draw:stroke'] === 'dash' ? { dash: true } : {}) }, fill = g['draw:fill'] === 'none' ? null : rgb(g['draw:fill-color']);
    if (el.n === 'draw:line' || el.n === 'draw:connector') {
      const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((k) => len(el.a[`svg:${k}`])), x = Math.min(x1, x2), y = Math.min(y1, y2), f = float && { ...float, x: float.alignX ? 0 : x, y: float.alignY ? 0 : y };
      return line ? [{ draw: { kind: 'line', w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), points: [[x1 - x, y1 - y], [x2 - x, y2 - y]], line, fill: null, ...(f ? { float: f } : {}) }, char }] : [];
    }
    const geo = el.kid('draw:enhanced-geometry')?.a['draw:type'] || '', oval = el.n === 'draw:ellipse' || el.n === 'draw:circle' || /ellipse|circle|oval/i.test(geo), rect = el.n === 'draw:rect' || /rect|text/i.test(geo) || !geo, words = el.kids('text:p').some((p) => p.text.trim());
    if (words) return [{ table: Object.assign(this.box(this.blocks(el), g, w, h, float, out, line, fill), { oval: oval || undefined, round: /round/.test(geo) || len(el.a['draw:corner-radius']) > 0 ? 17 : undefined }), char }];
    if (!oval && !rect) { this.lost.add('도형'); return []; }
    return w > 0 && h > 0 && (line || fill) ? [{ draw: { kind: oval ? 'ellipse' : 'rect', w, h, line, fill, ...(/round/.test(geo) ? { round: 17 } : {}), ...(float ? { float } : {}) }, char }] : [];
  }
  /** 글상자 → 한 칸짜리 표(box) */
  box(blocks, g, w, h, float, out, line, fill) {
    const e = line === undefined ? edge(g['fo:border-top'] ?? g['fo:border']) : line, P = (k) => len(g[`fo:padding-${k}`], len(g['fo:padding'])), b = fill === undefined ? rgb(g['fo:background-color']) || (g['draw:fill'] === 'solid' ? rgb(g['draw:fill-color']) : null) : fill;
    const t = { t: 'table', box: true, widths: [Math.max(10, w)], heights: [Math.max(1, h)], split: false, out, cells: [{ row: 0, col: 0, rs: 1, cs: 1, left: e, right: e, top: e, bottom: e, fill: b, valign: { middle: 'center', bottom: 'bottom' }[g['draw:textarea-vertical-align']] || 'top', margin: { l: P('left'), r: P('right'), t: P('top'), b: P('bottom') }, blocks: blocks.length ? blocks : [this.blank()] }] };
    if (float) t.float = float; else t.inline = true; return t;
  }
  blank() { return { t: 'p', shape: { align: 'left', line: { pct: 100 } }, runs: [], mark: { ...plainChar } }; }

  table(el) {
    const st = this.props('table', el.a['table:style-name']), p = st.t || {}, widths = [], heights = [], cells = [], REP = 'table:number-columns-repeated';
    const cols = (x) => { for (const c of x.els) if (c.n === 'table:table-column') { const w = len(this.props('table-column', c.a['table:style-name']).col?.['style:column-width']); for (let i = Math.min(1000, c.num(REP, 1)); i > 0; i--) widths.push(w); } else if (/^table:table-(header-columns|columns|column-group)$/.test(c.n)) cols(c); }; cols(el);
    const total = len(p['style:width']), known = widths.reduce((a, b) => a + b, 0), none = widths.filter((w) => !w).length; if (none) { const each = Math.max(10, ((total || Math.max(known, 400)) - known) / none); widths.forEach((w, i) => { if (!w) widths[i] = each; }); }
    let row = 0, repeat = false; const taken = new Set(); let loose = false;
    const rows = (x, head) => { for (const r of x.els) {
      if (/^table:table-(header-rows|rows|row-group)$/.test(r.n)) { if (r.n === 'table:table-header-rows') repeat = true; rows(r, head || r.n === 'table:table-header-rows'); continue; } if (r.n !== 'table:table-row') continue;
      const rp = this.props('table-row', r.a['table:style-name']).row || {}, tall = len(rp['style:row-height']) || len(rp['style:min-row-height']); if (rp['fo:keep-together'] !== 'always') loose = true;
      for (let n = Math.min(1000, r.num('table:number-rows-repeated', 1)); n > 0; n--) {
        let col = 0;
        for (const c of r.els) {
          if (c.n !== 'table:table-cell' && c.n !== 'table:covered-table-cell') continue; let k = Math.min(1000, c.num(REP, 1)); if (c.n === 'table:covered-table-cell') { col += k; continue; }
          for (; k > 0; k--) {
            const cp = this.props('table-cell', c.a['table:style-name'] || r.a['table:default-cell-style-name']).cell || {}, P = (s) => len(cp[`fo:padding-${s}`], len(cp['fo:padding'])), rs = Math.max(1, c.num('table:number-rows-spanned', 1)), cs = Math.max(1, c.num('table:number-columns-spanned', 1)), fill = rgb(cp['fo:background-color']), slash = edge(cp['style:diagonal-bl-tr']) ? 'up' : edge(cp['style:diagonal-tl-br']) ? 'down' : null;
            const cell = { row, col, rs, cs, ...(this.sides(cp) || {}), fill: fill === '#FFFFFF' ? null : fill, valign: { middle: 'center', bottom: 'bottom' }[cp['style:vertical-align']] || 'top', margin: { l: P('left'), r: P('right'), t: P('top'), b: P('bottom') }, head }; if (slash) cell.slash = slash; if (yes(c.a['table:protected'])) cell.protect = true; if (/^tb/.test(cp['style:writing-mode'] || '')) cell.vertical = true;
            const was = this.width; this.width = Math.max(10, widths.slice(col, col + cs).reduce((a, b) => a + b, 0) - P('left') - P('right')); cell.blocks = this.blocks(c); this.width = was; if (!cell.blocks.length) cell.blocks = [this.blank()];
            const key = `${row},${col}`; if (!taken.has(key)) { taken.add(key); cells.push(cell); } col += 1; if (k > 1) col += cs - 1;
          }
        }
        while (widths.length < col) widths.push(40); heights.push(tall || 12); row++;
      }
    } }; rows(el, false);
    if (!cells.length) return null; for (const c of cells) { c.cs = Math.min(c.cs, widths.length - c.col); c.rs = Math.min(c.rs, heights.length - c.row); }
    const breaks = p['style:may-break-between-rows'] !== 'false', t = { t: 'table', widths, heights, cells, repeat, breaks, split: breaks, before: len(p['fo:margin-top'], len(p['fo:margin'])), after: len(p['fo:margin-bottom'], len(p['fo:margin'])) };
    const al = p['table:align']; if (al === 'center') t.align = 'center'; else if (al === 'right') t.align = 'right'; else t.indent = len(p['fo:margin-left'], len(p['fo:margin']));
    if (p['fo:break-before'] === 'page') t.pageBreak = true; return t;
  }

  /** 문단 하나 → 덩이들에 더한다 */
  para(el, out, list) {
    const st = this.props('paragraph', el.a['text:style-name']), base = this.charOf(st.c), shape = this.shapeOf(st); let runs = [], space = true; const after = []; let soft = false;
    const put = (text, char) => { if (text) runs.push({ text, char }); }, spans = []; let first = null, last = base;
    const walk = (x, c, link) => { for (const e of x.c) {
      const now = () => { const o = this.charOf(c); if (link) o.link = link; return o; };
      if (typeof e === 'string') { let s = e.replace(/[ \t\r\n]+/g, ' '); if (space && s[0] === ' ') s = s.slice(1); if (s) { space = s.at(-1) === ' '; put(s, now()); } continue; }
      switch (e.n) {
        case 'text:span': { const more = { ...(this.props('text', e.a['text:style-name']).c || {}) }; this.size(more, c); const n = { ...c, ...more }; first ||= last = this.charOf(n); if (e.c.length) last = this.charOf(n); walk(e, n, link); break; }
        case 'text:a': { const url = e.a['xlink:href'] || '', ok = /^(https?:|mailto:)/i.test(url), more = e.a['text:style-name'] ? this.props('text', e.a['text:style-name']).c || {} : {}; walk(e, { ...c, ...more }, ok ? url : link); break; }
        case 'text:s': put(' '.repeat(Math.min(1000, e.num('text:c', 1))), now()); space = false; break;
        case 'text:tab': put('\t', now()); space = false; break;
        case 'text:line-break': put('\n', now()); space = true; break;
        case 'text:soft-hyphen': put('\u00ad', now()); break;
        case 'text:page-number': runs.push({ field: 'page', char: now() }); space = false; break;
        case 'text:page-count': runs.push({ field: 'pages', char: now() }); space = false; break;
        case 'text:note': { const end = e.a['text:note-class'] === 'endnote', body = this.blocks(e.kid('text:note-body') || { els: [] }); runs.push({ note: { end, blocks: body.length ? body : [this.blank()] }, char: now() }); space = false; break; }
        case 'office:annotation': { const id = e.a['office:name'] || `m${runs.length}`, body = this.blocks(e); runs.push({ memo: { id, author: e.kid('dc:creator')?.text || '', date: Number.isFinite(Date.parse(e.kid('dc:date')?.text)) ? e.kid('dc:date').text : null, blocks: body.length ? body : [this.blank()] } }); if (!e.a['office:name']) runs.push({ memoEnd: id }); else spans.push(id); break; }
        case 'office:annotation-end': if (spans.includes(e.a['office:name'])) { spans.splice(spans.indexOf(e.a['office:name']), 1); runs.push({ memoEnd: e.a['office:name'] }); } break;
        case 'text:ruby': { const t = e.kid('text:ruby-base')?.text || '', r = e.kid('text:ruby-text')?.text || ''; if (t) runs.push({ text: t, ruby: r, char: now() }); space = false; break; }
        case 'text:bookmark': case 'text:bookmark-start': if (e.a['text:name']) runs.push({ bookmark: e.a['text:name'], open: e.n === 'text:bookmark-start' || undefined, char: last }); break;
        case 'text:bookmark-end': if (e.a['text:name']) runs.push({ bookmark: e.a['text:name'], close: true, char: now() }); break;
        case 'text:change': case 'text:change-start': case 'text:change-end': case 'text:reference-mark': case 'text:reference-mark-start': case 'text:reference-mark-end': case 'text:toc-mark': case 'text:alphabetical-index-mark': case 'office:event-listeners': case 'text:number': break;
        case 'text:soft-page-break': soft = true; break;
        default: if (SHAPES.has(e.n)) { const l = this.object(e, now()); runs.push(...l); if (l.length) space = false; } else if (e.text) walk(e, c, link); // 날짜·제목 같은 칸은 적혀 있는 글로
      }
    } };
    walk(el, st.c || {}, null); while (spans.length) runs.push({ memoEnd: spans.pop() });
    const q = { t: 'p', shape, runs: joinRuns(runs), mark: first || base }; if (list) this.listShape(q, list, st);
    q.shape.line = this.line(shape.raw, q.runs, q.mark); delete q.shape.raw; if (this.hancom) q.shape.right -= spacesBeforeTable(q);
    const br = st.p?.['fo:break-before']; if (br === 'page') q.pageBreak = true; else if (br === 'column') q.columnBreak = true; if (this.breakNext) { q.pageBreak = true; this.breakNext = false; } if (st.p?.['fo:break-after'] === 'page') this.breakNext = true;
    const master = st.a['style:master-page-name']; if (master && !this.head) q.master = master;
    out.push(q, ...after);
  }

  listShape(q, { style, level, id, item, start }) {
    const own = style && this.listStyles.get(style), lv = own?.els.find((e) => e.num('text:level') === level + 1); if (!lv) return;
    const lp = lv.kid('style:list-level-properties'), la = lp?.kid('style:list-level-label-alignment'), min = len(lp?.a['text:min-label-width']), before = len(lp?.a['text:space-before']), p = this.pOwn(q, la);
    if (la) { if (!p.left) q.shape.left = len(la.a['fo:margin-left']); if (!p.indent) q.shape.indent = len(la.a['fo:text-indent']); } else { q.shape.left += before + min; q.shape.indent = q.shape.indent - min; }
    if (!item) return; // 한 항목의 둘째 문단부터는 번호 없이 들여 쓰기만
    if (lv.n === 'text:list-level-style-bullet') { q.shape.list = { kind: 'bullet', id: `b${lv.a['text:bullet-char']}`, level, text: lv.a['text:bullet-char'] || '•' }; return; }
    if (lv.n !== 'text:list-level-style-number' || !lv.a['style:num-format']) return;
    const levels = []; for (const e of own.els) { const n = e.num('text:level'); if (n < 1 || n > 10) continue; const show = Math.max(1, e.num('text:display-levels', 1)); let text = `${e.a['style:num-prefix'] || ''}`; for (let k = Math.max(1, n - show + 1); k <= n; k++) text += `${k > Math.max(1, n - show + 1) ? '.' : ''}%${k}`; levels[n - 1] = { fmt: NUM[e.a['style:num-format']] || 'decimal', text: text + (e.a['style:num-suffix'] || ''), start: start && n === level + 1 ? start : e.num('text:start-value', 1) }; }
    q.shape.list = { kind: 'number', id, level, levels };
  }
  /** 문단이 스스로 정한 들여쓰기가 있으면 목록의 것보다 앞선다 */
  pOwn(q) { return { left: Math.abs(q.shape.left) > 0.01, indent: Math.abs(q.shape.indent) > 0.01 }; }
  list(el, out, up = null) {
    const style = el.a['text:style-name'] || up?.style, level = up ? up.level + 1 : 0, go = yes(el.a['text:continue-numbering']) || el.a['text:continue-list'], id = up?.id || (go && this.counts.get(style)) || `o${++this.lists}`; if (!up) this.counts.set(style, id);
    for (const it of el.els) { if (it.n !== 'text:list-item' && it.n !== 'text:list-header') continue; let item = it.n === 'text:list-item'; const start = it.num('text:start-value', 0); for (const x of it.els) { if (x.n === 'text:list') this.list(x, out, { style, level, id }); else if (x.n === 'text:p' || x.n === 'text:h') { this.para(x, out, { style: style || this.props('paragraph', x.a['text:style-name'])['style:list-style-name'], level, id, item, start }); item = false; } } }
  }

  blocks(el) {
    const out = [];
    for (const x of el.els) {
      if (x.n === 'text:p' || x.n === 'text:h') this.para(x, out); else if (x.n === 'text:list') this.list(x, out); else if (x.n === 'table:table') { const t = this.table(x); if (t) out.push(t); }
      else if (x.n === 'text:section' || /^text:(table-of-content|illustration-index|table-index|object-index|user-index|alphabetical-index|bibliography|index-body|index-title)$/.test(x.n)) { const n = this.props('section', x.a['text:style-name']).sec?.['style:columns']?.num('fo:column-count') || 0, inner = this.blocks(x); if (n > 1 && this.depth === 0) out.push({ cols: x, blocks: inner }); else out.push(...inner); }
      else if (x.n === 'text:numbered-paragraph') { for (const p of x.els) if (p.n === 'text:p' || p.n === 'text:h') this.para(p, out); }
      else if (x.n === 'text:tracked-changes') { if (x.els.length) this.lost.add('변경 추적 표시'); } else if (SHAPES.has(x.n)) { const runs = this.object(x, { ...plainChar }); if (runs.length) out.push({ ...this.blank(), runs, mark: { ...plainChar, size: 1 } }); }
    }
    return out;
  }

  page(name) {
    const m = this.masters.get(name) || this.masters.get('Standard') || [...this.masters.values()][0], lay = this.layouts.get(m?.a['style:page-layout-name']), p = lay?.kid('style:page-layout-properties'), a = p?.a || {}, M = (k) => len(a[`fo:margin-${k}`], len(a['fo:margin'], 56.7));
    const page = { w: len(a['fo:page-width'], 595.28), h: len(a['fo:page-height'], 841.89), left: M('left'), right: M('right'), top: M('top'), bottom: M('bottom'), start: parseInt(a['style:first-page-number'], 10) || 0 }; page.head = page.top; page.foot = page.bottom;
    const heads = [], hf = (tag, kind, style, k) => { const hs = lay?.kid(style)?.kid('style:header-footer-properties')?.a || {}; let any = false; for (const [n, on] of [[tag, 'both'], [`${tag}-left`, 'even'], [`${tag}-first`, 'first']]) { const e = m?.kid(n); if (!e || e.a['style:display'] === 'false') continue; any = true; this.head = true; const blocks = this.blocks(e); this.head = false; heads.push({ kind, on, blocks }); } if (any) page[k] += Math.max(len(hs['svg:height']), len(hs['fo:min-height'])) + len(hs[k === 'top' ? 'fo:margin-bottom' : 'fo:margin-top']); if (any && heads.some((h) => h.kind === kind && h.on === 'even')) for (const h of heads) if (h.kind === kind && h.on === 'both') h.on = 'odd'; };
    hf('style:header', 'header', 'style:header-style', 'top'); hf('style:footer', 'footer', 'style:footer-style', 'bottom');
    const cols = this.cols(p?.kid('style:columns')), box = this.sides(a); if (box) page.box = { ...box, gap: len(a['fo:padding']) }; return { page, cols, heads, title: heads.some((h) => h.on === 'first'), pageNum: null, blocks: [] };
  }
  cols(c) { const n = Math.max(1, c?.num('fo:column-count', 1) || 1), kids = c?.kids('style:column') || []; let gap = len(c?.a['fo:column-gap']); if (!gap && kids.length > 1) gap = len(kids[0].a['fo:end-indent']) + len(kids[1].a['fo:start-indent']); return { n, gap: n > 1 ? gap : 0 }; }

  read() {
    const d = this.files.get('content.xml'); if (!d) throw new Error('ODT 문서가 아닙니다.'); if (/<manifest:encryption-data/.test(new TextDecoder().decode(this.files.get('META-INF/manifest.xml') || new Uint8Array()))) throw new Error('암호가 걸린 ODT는 열 수 없습니다.');
    this.doc = parseXml(d); this.styles(); const body = this.doc.kid('office:body', 'office:text'); if (!body) throw new Error('ODT 문서가 아닙니다.');
    const first = body.find('text:p') || body.find('text:h'), start = first && this.props('paragraph', first.a['text:style-name']).a['style:master-page-name']; let name = start || 'Standard', now = this.page(name); this.width = now.page.w - now.page.left - now.page.right; this.depth = 0; const sections = [now], all = this.blocks(body);
    for (const b of all) {
      if (b.cols) { const base = { ...now, continuous: true, page: { ...now.page, start: 0 } }, two = { ...base, cols: this.cols(this.props('section', b.cols.a['text:style-name']).sec['style:columns']), blocks: b.blocks }; if (!now.blocks.length) { Object.assign(now, { cols: two.cols, blocks: b.blocks }); } else sections.push(two); now = { ...base, blocks: [] }; sections.push(now); continue; }
      if (b.master && b.master !== name && now.blocks.length) { name = b.master; now = this.page(name); sections.push(now); delete b.pageBreak; } else if (b.master && now.blocks.length) b.pageBreak = true;
      delete b.master; now.blocks.push(b);
    }
    const left = sections.filter((s, i) => s.blocks.length || !i); if (!left[0].blocks.length && left.length === 1) left[0].blocks.push(this.blank());
    return { sections: left, lost: this.lost, hancom: this.hancom };
  }
}

export async function readOdt(bytes) { return new Reader(await readZip(bytes)).read(); }
