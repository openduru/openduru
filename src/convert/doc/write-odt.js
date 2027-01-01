// 가운데 자료(model.js) → ODT(ODF 1.2). HWPX를 { keep: true }로 읽은 것이나 ODT를 읽은 것을 받는다.
// hancom: 한컴의 ODT처럼 적는다. 줄 간격 %를 한글의 뜻 그대로 두고, 글자 크기를 '12.00pt'처럼 적고(읽개가 이것으로 안다), 표를 글상자 안에 놓는다.
import { writeZip } from '../../tools/zip.js';
import { esc } from './xml.js';
import { imageSize, mimeOf, sizeOf, wholeGrid } from './model.js';
import { runHeight, spacesBeforeTable } from './line-height.js';

const NS = { office: 'office', style: 'style', text: 'text', table: 'table', draw: 'drawing', fo: 'xsl-fo-compatible', svg: 'svg-compatible', number: 'datastyle', manifest: 'manifest', meta: 'meta' };
const ROOT = `${Object.entries(NS).filter(([k]) => k !== 'manifest').map(([k, v]) => `xmlns:${k}="urn:oasis:names:tc:opendocument:xmlns:${v}:1.0"`).join(' ')} xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.2"`;
const cm = (pt) => `${(Math.round((pt || 0) * 2.54 / 72 * 1000) / 1000).toFixed(3)}cm`, HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const at = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
const NUM = { decimal: '1', decimalZero: '1', upperRoman: 'I', lowerRoman: 'i', upperLetter: 'A', lowerLetter: 'a', ganada: '가, 나, 다, ...', chosung: 'ㄱ, ㄴ, ㄷ, ...', decimalEnclosedCircle: '①, ②, ③, ...', chineseCounting: '一, 二, 三, ...', ideographDigital: '一, 二, 三, ...' };
const line = (e) => (e ? `${cm(e.double ? e.w * 3 : e.w)} ${e.double ? 'double' : e.dash ? 'dashed' : 'solid'} ${(e.color || '#000000').toLowerCase()}` : 'none');

/** 모양을 모아 두고 같은 것에는 같은 이름을 준다 */
class Pool {
  constructor(mark) { this.mark = mark; this.map = new Map(); this.n = 0; }
  id(family, body, extra = '') { const k = `${family}|${extra}|${body}`; if (!this.map.has(k)) this.map.set(k, { name: `${this.mark}${++this.n}`, family, body, extra }); return this.map.get(k).name; }
  get xml() { return [...this.map.values()].map((s) => (s.family === 'list' ? `<text:list-style style:name="${s.name}">${s.body}</text:list-style>` : `<style:style style:name="${s.name}" style:family="${s.family}"${s.extra}>${s.body}</style:style>`)).join(''); }
}

class Writer {
  constructor(doc, hancom) { this.doc = doc; this.hancom = hancom; this.lost = doc.lost; this.main = new Pool('a'); this.side = new Pool('h'); this.pool = this.main; this.fonts = new Set(); this.pics = new Map(); this.z = 0; this.frames = 0; this.notes = [0, 0]; this.listOf = new Map(); this.tables = 0; }
  pt(n) { return this.hancom ? `${n.toFixed(2)}pt` : `${Math.round(n * 100) / 100}pt`; }

  charProps(c) {
    const f = c.font || '바탕', l = c.latin || f, s = this.pt(c.size || 10), w = c.bold ? 'bold' : 'normal', i = c.italic ? 'italic' : 'normal'; this.fonts.add(f).add(l);
    return `<style:text-properties${at({ 'fo:color': (c.color || '#000000').toLowerCase(), 'style:font-name': l, 'style:font-name-asian': f, 'style:font-name-complex': f, 'fo:font-size': s, 'style:font-size-asian': s, 'style:font-size-complex': s, 'fo:letter-spacing': c.spacing ? `${((c.size || 10) * c.spacing / 100).toFixed(2)}pt` : 'normal', 'fo:font-style': i, 'style:font-style-asian': i, 'fo:font-weight': w, 'style:font-weight-asian': w, 'style:text-scale': `${c.ratio || 100}%`, 'fo:language': 'en', 'fo:country': 'US', 'style:language-asian': 'ko', 'style:country-asian': 'KR',
      'style:text-underline-style': c.under ? (c.under === 'dash' ? 'dash' : 'solid') : 'none', 'style:text-underline-type': c.under ? (c.under === 'double' ? 'double' : 'single') : undefined, 'style:text-underline-width': c.under ? 'auto' : undefined, 'style:text-underline-color': c.under ? 'font-color' : undefined, 'style:text-line-through-style': c.strike ? 'solid' : 'none', 'style:text-line-through-type': c.strike ? 'single' : undefined, 'style:text-position': c.sup > 0 ? 'super 58%' : c.sup < 0 ? 'sub 58%' : undefined, 'fo:background-color': c.shade ? c.shade.toLowerCase() : undefined })}/>`;
  }
  char(c) { return this.pool.id('text', this.charProps(c)); }

  paraStyle(p, extra = {}) {
    const s = p.shape || {}, l = s.line || { pct: 160 }, o = { 'fo:text-align': { center: 'center', right: 'end', left: 'start' }[s.align] || 'justify', 'fo:text-align-last': s.align === 'dist' ? 'justify' : undefined, 'fo:margin-left': cm(s.left), 'fo:margin-right': cm(s.right < 0 && this.hancom ? s.right + spacesBeforeTable(p) : s.right), 'fo:text-indent': cm(s.indent), 'fo:margin-top': cm(s.before), 'fo:margin-bottom': cm(s.after), 'fo:keep-with-next': s.keepNext ? 'always' : undefined, 'fo:keep-together': s.keepLines ? 'always' : undefined, 'fo:break-before': (p.pageBreak && !extra.master) || extra.page ? 'page' : p.columnBreak ? 'column' : undefined, 'fo:background-color': s.fill ? s.fill.toLowerCase() : undefined };
    if (l.pct !== undefined) o['fo:line-height'] = `${this.natural(p, l.pct)}%`; else if (l.exact) o['fo:line-height'] = this.pt(l.pt); else if (l.gap !== undefined) o['style:line-spacing'] = this.pt(l.gap); else o['style:line-height-at-least'] = this.pt(l.pt);
    if (s.borders) for (const k of ['left', 'right', 'top', 'bottom']) o[`fo:border-${k}`] = line(s.borders[k]);
    const tabs = (s.tabs || []).filter((t) => typeof t.pos === 'number'), body = `<style:paragraph-properties${at(o)}${tabs.length ? `><style:tab-stops>${tabs.map((t) => `<style:tab-stop${at({ 'style:position': cm(t.pos - (this.hancom ? 0 : s.left || 0)), 'style:type': { right: 'right', center: 'center', decimal: 'char' }[t.type] || 'left', 'style:char': t.type === 'decimal' ? '.' : undefined, 'style:leader-style': t.leader ? 'dotted' : undefined, 'style:leader-text': t.leader ? '.' : undefined })}/>`).join('')}</style:tab-stops></style:paragraph-properties>` : '/>'}`;
    return this.pool.id('paragraph', body + this.charProps(p.mark || p.runs?.find((r) => r.char)?.char || { font: '바탕', size: 10 }), at({ 'style:parent-style-name': 'Standard', 'style:master-page-name': extra.master, 'style:default-outline-level': s.level !== undefined ? s.level + 1 : undefined }));
  }
  /** 한글의 줄 간격 %(글자 크기의 배수) → ODF의 %(글꼴 한 줄 높이의 배수) */
  natural(p, pct) { const size = sizeOf(p), list = p.runs.filter((r) => r.text?.trim()), r = Math.max(...(list.length ? list : [{ text: '', char: p.mark || { font: '바탕', size } }]).map((x) => runHeight(x.char, x.text) * (x.char.size || size))) / size; return Math.max(1, Math.round(pct / r)); }

  /** 이어진 빈칸과 문단 처음의 빈칸은 text:s로 적어야 남는다 */
  text(s) {
    let out = ''; for (const m of s.matchAll(/ +|\t|\n|[^ \t\n]+/g)) { const v = m[0]; if (v === '\t') { out += '<text:tab/>'; this.space = false; } else if (v === '\n') { out += '<text:line-break/>'; this.space = true; } else if (v[0] === ' ') { const n = this.space ? v.length : v.length - 1; if (!this.space) out += ' '; if (n) out += `<text:s${n > 1 ? ` text:c="${n}"` : ''}/>`; this.space = !n; } else { out += esc(v); this.space = false; } }
    return out;
  }

  place(f, out = {}) {
    const g = { 'fo:margin-left': cm(out.l), 'fo:margin-right': cm(out.r), 'fo:margin-top': cm(out.t), 'fo:margin-bottom': cm(out.b) };
    if (!f) return { g: { ...g, 'style:vertical-pos': 'top', 'style:vertical-rel': this.hancom ? 'paragraph' : 'baseline', 'style:horizontal-pos': 'from-left', 'style:horizontal-rel': 'paragraph', 'style:wrap': 'none' }, a: { 'text:anchor-type': 'as-char' } };
    const H = { paper: 'page', margin: 'page-content' }[f.relX] || 'paragraph', V = { paper: 'page', margin: 'page-content' }[f.relY] || 'paragraph';
    return { g: { ...g, 'style:horizontal-pos': f.alignX || 'from-left', 'style:horizontal-rel': H, 'style:vertical-pos': { center: 'middle', bottom: 'bottom' }[f.alignY] || 'from-top', 'style:vertical-rel': V, 'style:wrap': { square: 'parallel', front: 'run-through', behind: 'run-through' }[f.wrap] || 'none', 'style:run-through': f.wrap === 'behind' ? 'background' : 'foreground' }, a: { 'text:anchor-type': 'paragraph', 'svg:x': cm(f.x), 'svg:y': cm(f.y) } };
  }
  graphic(props) { return this.pool.id('graphic', `<style:graphic-properties${at(props)}/>`); }
  frame(f, out, w, h, props, body, own = {}) { const p = this.place(f, out); return `<draw:frame${at({ 'draw:style-name': this.graphic({ ...p.g, ...props }), 'draw:name': `개체 ${++this.frames}`, ...p.a, ...(w ? { 'svg:width': cm(w) } : {}), ...(h ? { 'svg:height': cm(h) } : {}), 'draw:z-index': this.z++, ...own })}>${body}</draw:frame>`; }

  tableRun(t) {
    const w = t.widths.reduce((a, b) => a + b, 0), h = t.heights.reduce((a, b) => a + b, 0), f = t.inline ? null : t.float;
    if (t.box) {
      const c = t.cells[0], m = c.margin || {}; const p = { 'fo:padding-left': cm(m.l), 'fo:padding-right': cm(m.r), 'fo:padding-top': cm(m.t), 'fo:padding-bottom': cm(m.b), 'fo:border': line(c.top), 'draw:fill': c.fill ? 'solid' : 'none', 'draw:fill-color': c.fill ? c.fill.toLowerCase() : undefined, 'fo:background-color': c.fill ? c.fill.toLowerCase() : 'transparent', 'draw:textarea-vertical-align': { center: 'middle', bottom: 'bottom' }[c.valign] || 'top' }; if (t.oval || t.round) this.lost.add('둥근 글상자(네모로)');
      return this.frame(f, t.out, w, 0, p, `<draw:text-box fo:min-height="${cm(h)}">${this.inner(c.blocks)}</draw:text-box>`);
    }
    return this.frame(f, t.out, this.hancom ? 0 : w, 0, { 'fo:min-width': cm(w), 'fo:min-height': cm(h), 'fo:border': 'none', 'fo:padding': cm(0), 'draw:fill': 'none' }, `<draw:text-box${this.hancom ? '' : ` fo:min-height="${cm(h)}"`}>${this.table(t)}${this.hancom ? '' : '<text:p/>'}</draw:text-box>`);
  }
  inner(blocks) { const was = this.space; this.space = true; const x = this.flow(blocks); this.space = was; return x || '<text:p/>'; }

  table(t, extra = {}) {
    t = wholeGrid(t); const w = t.widths.reduce((a, b) => a + b, 0), name = this.pool.id('table', `<style:table-properties${at({ 'style:width': cm(w), 'table:align': t.align === 'center' ? 'center' : t.align === 'right' ? 'right' : 'left', 'fo:margin-left': cm(t.align ? 0 : t.indent), 'fo:margin-top': cm(extra.block ? t.before : 0), 'fo:margin-bottom': cm(extra.block ? t.after : 0), 'style:may-break-between-rows': t.split === false ? 'false' : 'true', 'table:border-model': 'collapsing', 'fo:break-before': extra.page ? 'page' : undefined })}/>`, at({ 'style:master-page-name': extra.master }));
    const cols = t.widths.map((x) => `<table:table-column table:style-name="${this.pool.id('table-column', `<style:table-column-properties style:column-width="${cm(x)}"/>`)}"/>`).join(''), at2 = new Map(); for (const c of t.cells) at2.set(`${c.row},${c.col}`, c);
    const covered = new Set(); for (const c of t.cells) for (let r = 0; r < c.rs; r++) for (let k = 0; k < c.cs; k++) if (r || k) covered.add(`${c.row + r},${c.col + k}`);
    const rows = t.heights.map((h, r) => {
      let x = ''; for (let k = 0; k < t.widths.length; k++) {
        const c = at2.get(`${r},${k}`); if (!c) { x += covered.has(`${r},${k}`) ? '<table:covered-table-cell/>' : '<table:table-cell><text:p/></table:table-cell>'; continue; }
        const m = c.margin || {}, o = { 'style:vertical-align': { center: 'middle', bottom: 'bottom' }[c.valign] || 'top', 'fo:background-color': c.fill ? c.fill.toLowerCase() : undefined, 'fo:padding-left': cm(m.l), 'fo:padding-right': cm(m.r), 'fo:padding-top': cm(m.t), 'fo:padding-bottom': cm(m.b), 'style:diagonal-bl-tr': c.slash === 'up' ? `${cm(0.3)} solid #000000` : undefined, 'style:diagonal-tl-br': c.slash === 'down' ? `${cm(0.3)} solid #000000` : undefined, 'style:writing-mode': c.vertical ? 'tb-rl' : undefined };
        for (const s of ['left', 'right', 'top', 'bottom']) { o[`fo:border-${s}`] = line(c[s]); if (c[s]?.double) o[`style:border-line-width-${s}`] = `${cm(c[s].w)} ${cm(c[s].w)} ${cm(c[s].w)}`; }
        x += `<table:table-cell${at({ 'table:style-name': this.pool.id('table-cell', `<style:table-cell-properties${at(o)}/>`), 'office:value-type': 'string', 'table:protected': c.protect ? 'true' : undefined, 'table:number-columns-spanned': c.cs > 1 ? c.cs : undefined, 'table:number-rows-spanned': c.rs > 1 ? c.rs : undefined })}>${this.inner(c.blocks)}</table:table-cell>`;
      }
      return `<table:table-row table:style-name="${this.pool.id('table-row', `<style:table-row-properties${at({ 'style:min-row-height': cm(h), 'fo:keep-together': 'always' })}/>`)}">${x}</table:table-row>`;
    });
    let n = 0; if (t.repeat) { while (n < rows.length && t.cells.some((c) => c.row === n && c.head)) n++; for (const c of t.cells) if (c.row < n) n = Math.max(n, c.row + c.rs); n ||= 1; }
    return `<table:table table:name="표${++this.tables}" table:style-name="${name}">${cols}${n ? `<table:table-header-rows>${rows.slice(0, n).join('')}</table:table-header-rows>` : ''}${rows.slice(n).join('')}</table:table>`;
  }

  image(im) {
    let name = [...this.pics].find(([, p]) => p.bytes === im.bytes)?.[0]; if (!name) { name = `Pictures/image${this.pics.size + 1}.${im.ext}`; this.pics.set(name, im); }
    const px = imageSize(im.bytes), c = im.crop && px ? `rect(${['t', 'r', 'b', 'l'].map((k) => cm(im.crop[k] * px[k === 't' || k === 'b' ? 1 : 0] * 0.75)).join(', ')})` : undefined;
    return this.frame(im.float, im.out, im.w, im.h, { 'fo:border': 'none', 'fo:padding': cm(0), 'fo:clip': c }, `<draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${im.alt ? `<svg:desc>${esc(im.alt)}</svg:desc>` : ''}`);
  }
  shape(d) {
    const p = this.place(d.float, {}), l = d.line, g = { ...p.g, 'draw:stroke': l ? (l.dash ? 'dash' : 'solid') : 'none', 'svg:stroke-width': l ? cm(l.w) : undefined, 'svg:stroke-color': l ? (l.color || '#000000').toLowerCase() : undefined, 'draw:fill': d.fill ? 'solid' : 'none', 'draw:fill-color': d.fill ? d.fill.toLowerCase() : undefined }, base = { 'draw:style-name': this.graphic(g), 'draw:z-index': this.z++, 'text:anchor-type': p.a['text:anchor-type'] }, x = d.float?.x || 0, y = d.float?.y || 0;
    if (d.kind === 'line') { const [a, b] = d.points; return `<draw:line${at({ ...base, 'svg:x1': cm(x + a[0]), 'svg:y1': cm(y + a[1]), 'svg:x2': cm(x + b[0]), 'svg:y2': cm(y + b[1]) })}/>`; }
    const box = { ...base, 'svg:x': cm(x), 'svg:y': cm(y), 'svg:width': cm(d.w), 'svg:height': cm(d.h) };
    if (d.kind === 'poly') return `<draw:${d.closed ? 'polygon' : 'polyline'}${at({ ...box, 'svg:viewBox': `0 0 ${Math.round(d.w * 100)} ${Math.round(d.h * 100)}`, 'draw:points': d.points.map(([a, b]) => `${Math.round(a * 100)},${Math.round(b * 100)}`).join(' ') })}/>`;
    return `<draw:${d.kind === 'ellipse' ? 'ellipse' : 'rect'}${at({ ...box, 'draw:corner-radius': d.round ? cm(Math.min(d.w, d.h) * d.round / 100) : undefined })}/>`;
  }

  run(r) {
    const wrap = (x) => (r.char ? `<text:span text:style-name="${this.char(r.char)}">${x}</text:span>` : x), solid = (x) => { this.space = false; return wrap(x); };
    if (r.table) return solid(this.tableRun(r.table)); if (r.image) return solid(this.image(r.image)); if (r.draw) return solid(this.shape(r.draw));
    if (r.bookmark !== undefined) return `<text:bookmark${r.open ? '-start' : r.close ? '-end' : ''} text:name="${esc(r.bookmark)}"/>`;
    if (r.art) { this.lost.add('글맵시(글만)'); return wrap(this.text(r.art.text)); } if (r.eq !== undefined) { this.lost.add('수식(한글 수식의 글로)'); return wrap(this.text(r.eq)); }
    if (r.field) return solid(r.field === 'page' ? '<text:page-number text:select-page="current">1</text:page-number>' : '<text:page-count>1</text:page-count>');
    if (r.noteMark) return '';
    if (r.note) { const k = r.note.end ? 1 : 0, n = ++this.notes[k], was = this.space, body = this.inner(r.note.blocks); this.space = was; return solid(`<text:note text:id="n${k}${n}" text:note-class="${k ? 'endnote' : 'footnote'}"><text:note-citation>${n}</text:note-citation><text:note-body>${body}</text:note-body></text:note>`); }
    if (r.memo) return `<office:annotation office:name="${esc(r.memo.id)}"><dc:creator>${esc(r.memo.author || '')}</dc:creator>${r.memo.date ? `<dc:date>${esc(r.memo.date)}</dc:date>` : ''}${this.inner(r.memo.blocks)}</office:annotation>`;
    if (r.memoEnd !== undefined) return `<office:annotation-end office:name="${esc(r.memoEnd)}"/>`;
    if (r.ruby) return solid(`<text:ruby><text:ruby-base>${esc(r.text)}</text:ruby-base><text:ruby-text>${esc(r.ruby)}</text:ruby-text></text:ruby>`);
    const t = this.text(r.text || ''); return r.char?.link ? `<text:a xlink:type="simple" xlink:href="${esc(r.char.link)}">${wrap(t)}</text:a>` : wrap(t);
  }

  /** 제 문단에 저 혼자 놓인 흐름 속의 표. 글상자에 넣지 않고 표로 바로 적는다 */
  alone(p) { const list = p.runs.filter((r) => r.table), t = list[0]?.table; return list.length === 1 && !t.box && p.runs.every((r) => r === list[0] || (r.text !== undefined && !r.text.trim())) && (t.inline ? list[0].char?.size <= 1 : t.float?.wrap === 'top' && t.float.relY === 'para' && (list[0].char?.size <= 1 || !this.hancom)) ? t : null; }

  para(p, extra = {}) {
    const own = this.alone(p);
    if (own) { const s = p.shape || {}, f = own.float || { alignX: { center: 'center', right: 'right' }[s.align], x: s.left || 0 }; return this.table({ ...own, align: f.alignX, indent: f.alignX ? 0 : f.x, before: p.shape?.before, after: p.shape?.after }, { block: true, page: p.pageBreak && !extra.master, master: extra.master }); }
    this.space = true; const words = p.runs.some((r) => !(r.bookmark !== undefined)), x = (words ? '' : `<text:span text:style-name="${this.char(p.mark || p.runs[0]?.char || { font: '바탕', size: 10 })}"></text:span>`) + p.runs.map((r) => this.run(r)).join(''), one = `<text:${p.shape?.level !== undefined ? `h text:outline-level="${p.shape.level + 1}"` : 'p'} text:style-name="${this.paraStyle(p, extra)}">${x}</text:${p.shape?.level !== undefined ? 'h' : 'p'}>`, l = p.shape?.list; if (!l) return one;
    const lv = l.kind === 'bullet' ? 0 : l.level || 0, style = this.list(l), open = (n) => `<text:list${n ? '' : ` text:style-name="${style}" text:continue-numbering="true"`}><text:list-item>`;
    return Array.from({ length: lv + 1 }, (_, i) => open(i)).join('') + one + '</text:list-item></text:list>'.repeat(lv + 1);
  }
  list(l) {
    const k = `${this.pool.mark}${l.id}`; if (this.listOf.has(k)) return this.listOf.get(k);
    const la = '<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="space"/></style:list-level-properties>';
    const body = l.kind === 'bullet' ? `<text:list-level-style-bullet text:level="1" text:bullet-char="${esc([...l.text][0] || '•')}">${la}</text:list-level-style-bullet>` : (l.levels || []).map((v, i) => { if (!v) return ''; const m = /^([^%]*)((?:%\d[^%]*)*)%(\d)([^%]*)$/.exec(v.text), show = (v.text.match(/%\d/g) || []).length; return `<text:list-level-style-number${at({ 'text:level': i + 1, 'style:num-format': m ? NUM[v.fmt] || '1' : '', 'style:num-prefix': (m ? m[1] : v.text) || undefined, 'style:num-suffix': m?.[4] || undefined, 'text:display-levels': show > 1 ? show : undefined, 'text:start-value': v.start ?? 1 })}>${la}</text:list-level-style-number>`; }).join('');
    const id = this.pool.id('list', body, l.id); this.listOf.set(k, id); return id;
  }

  flow(blocks, extra = {}) { return blocks.map((b, i) => { const e = i ? {} : extra; return b.t === 'p' ? this.para(b, e) : this.table({ ...b, before: b.before, after: b.after }, { block: true, page: b.pageBreak && !e.master, master: e.master }); }).join(''); }

  colsXml(c) { return c?.n > 1 ? `<style:columns fo:column-count="${c.n}" fo:column-gap="${cm(c.gap)}"/>` : ''; }
  section(s, i) {
    const p = s.page, heads = [...s.heads], name = i ? `MP${i}` : 'Standard'; this.pool = this.side;
    if (s.pageNum) { const where = /TOP/.test(s.pageNum.pos) ? 'header' : 'footer', align = /CENTER/.test(s.pageNum.pos) ? 'center' : /RIGHT|OUTSIDE/.test(s.pageNum.pos) ? 'right' : 'left', c = { font: '바탕', size: 10, color: '#000000' }, d = s.pageNum.dash, num = { t: 'p', shape: { align, line: { pct: this.hancom ? 160 : 130 } }, mark: c, runs: [...(d ? [{ text: '- ', char: c }] : []), { field: 'page', char: c }, ...(d ? [{ text: ' -', char: c }] : [])] }, had = heads.filter((h) => h.kind === where); if (had.length) for (const h of had) heads[heads.indexOf(h)] = { ...h, blocks: [...h.blocks, num] }; else heads.push({ kind: where, on: 'both', blocks: [num] }); }
    const parts = { header: '', footer: '' }, style = {};
    for (const kind of ['header', 'footer']) {
      const list = heads.filter((h) => h.kind === kind), even = list.find((h) => h.on === 'even'), first = list.find((h) => h.on === 'first'), base = list.find((h) => h.on === 'both' || h.on === 'odd'); if (!list.length) { style[kind] = `<style:${kind}-style/>`; continue; }
      const one = (tag, h) => `<style:${tag}>${h ? this.inner(h.blocks) : '<text:p/>'}</style:${tag}>`; parts[kind] = one(kind, base) + (even ? one(`${kind}-left`, even) : '') + (first ? one(`${kind}-first`, first) : ''); const room = Math.max(0, kind === 'header' ? p.top - Math.min(p.head, p.top) : p.bottom - Math.min(p.foot, p.bottom)); style[kind] = `<style:${kind}-style><style:header-footer-properties${at({ [this.hancom ? 'svg:height' : 'fo:min-height']: cm(room), 'fo:margin-left': cm(0), 'fo:margin-right': cm(0) })}/></style:${kind}-style>`;
    }
    this.pool = this.main; const b = p.box || {}, any = b.left || b.right || b.top || b.bottom;
    const o = { 'fo:page-width': cm(p.w), 'fo:page-height': cm(p.h), 'style:print-orientation': p.w > p.h ? 'landscape' : 'portrait', 'fo:margin-left': cm(p.left), 'fo:margin-right': cm(p.right), 'fo:margin-top': cm(parts.header ? Math.min(p.head, p.top) : p.top), 'fo:margin-bottom': cm(parts.footer ? Math.min(p.foot, p.bottom) : p.bottom), 'style:first-page-number': p.start || undefined, 'style:writing-mode': 'lr-tb', ...(any ? { 'fo:padding': cm(b.gap) } : {}) }; if (any) for (const k of ['left', 'right', 'top', 'bottom']) o[`fo:border-${k}`] = line(b[k]);
    this.layouts = `${this.layouts || ''}<style:page-layout style:name="PL${i}"><style:page-layout-properties${at(o)}>${s.whole ? this.colsXml(s.cols) : ''}</style:page-layout-properties>${style.header}${style.footer}</style:page-layout>`; this.masters = `${this.masters || ''}<style:master-page style:name="${name}" style:page-layout-name="PL${i}">${parts.header}${parts.footer}</style:master-page>`; return name;
  }

  async write() {
    let body = '', n = 0; const all = this.doc.sections;
    all.forEach((s, i) => {
      let master; if (!s.continuous) { const next = all[i + 1]; s = { ...s, whole: s.cols.n > 1 && !next?.continuous }; master = this.section(s, n++); }
      const x = this.flow(s.blocks, master ? { master } : {}); body += s.cols.n > 1 && !s.whole ? `<text:section text:name="구역${i + 1}" text:style-name="${this.pool.id('section', `<style:section-properties>${this.colsXml(s.cols)}</style:section-properties>`)}">${x}</text:section>` : x;
    });
    const faces = `<office:font-face-decls>${[...this.fonts].map((f) => `<style:font-face style:name="${esc(f)}" svg:font-family="${esc(/\s/.test(f) ? `'${f}'` : f)}"/>`).join('')}</office:font-face-decls>`, enc = new TextEncoder(), note = (c) => `<text:notes-configuration text:note-class="${c}" style:num-format="1" text:start-value="0" style:num-suffix=")"/>`;
    const content = `${HEAD}<office:document-content ${ROOT}>${faces}<office:automatic-styles>${this.main.xml}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
    const styles = `${HEAD}<office:document-styles ${ROOT}>${faces}<office:styles><style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="1.411cm"/>${this.charProps({ font: '바탕', size: 10 })}</style:default-style><style:style style:name="Standard" style:family="paragraph" style:class="text"/>${note('footnote')}${note('endnote')}</office:styles><office:automatic-styles>${this.side.xml}${this.layouts}</office:automatic-styles><office:master-styles>${this.masters}</office:master-styles></office:document-styles>`;
    const type = 'application/vnd.oasis.opendocument.text', item = (p, t) => `<manifest:file-entry manifest:full-path="${p}" manifest:media-type="${t}"/>`;
    const files = [{ name: 'mimetype', data: enc.encode(type), method: 0 }, { name: 'content.xml', data: enc.encode(content) }, { name: 'styles.xml', data: enc.encode(styles) }, { name: 'meta.xml', data: enc.encode(`${HEAD}<office:document-meta ${ROOT}><office:meta><meta:generator>OpenDuru</meta:generator></office:meta></office:document-meta>`) }, ...[...this.pics].map(([name, p]) => ({ name, data: p.bytes })),
      { name: 'META-INF/manifest.xml', data: enc.encode(`${HEAD}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">${item('/', type)}${item('content.xml', 'text/xml')}${item('styles.xml', 'text/xml')}${item('meta.xml', 'text/xml')}${[...this.pics].map(([name, p]) => item(name, mimeOf(p.ext))).join('')}</manifest:manifest>`) }];
    return writeZip(files);
  }
}

export async function writeOdt(doc, { hancom = true } = {}) { return new Writer(doc, hancom).write(); }
