// 가운데 자료(model.js) → DOCX
import { writeZip } from '../../tools/zip.js';
import { esc } from './xml.js';
import { mimeOf, hasObject, sizeOf } from './model.js';
import { fromScript, toOmml } from './equation.js';
import { artVml, shapeGraphic } from './shapes.js';

// 워드의 글상자에는 다른 글상자나 띄운 개체를 넣지 못한다. 그런 것이 들었으면 한 칸 표로 둔다
const flat = (blocks) => blocks.every((b) => (b.t === 'p' ? b.runs.every((r) => !r.draw && !r.art && !r.note && !r.image?.float) : !b.box && !b.float && b.cells.every((c) => flat(c.blocks))));
const plainBox = (t) => t.cells.length === 1 && flat(t.cells[0].blocks);

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w10="urn:schemas-microsoft-com:office:word" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const T = (pt) => Math.round(pt * 20), E = (pt) => Math.round(pt * 12700), hex = (c) => (c || '#000000').slice(1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const JC = { left: 'left', center: 'center', right: 'right', justify: 'both', dist: 'distribute' };
const TINY = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>';
// 한 줄이 글자 크기의 1.6배보다 높아지는 글꼴. '적어도'로 적으면 줄이 벌어진다
const TALL = /맑은|malgun|noto|본고딕|pretendard|source han/i;

class Part { constructor(w, name) { this.w = w; this.name = name; this.rels = []; } rel(type, target, external) { const old = this.rels.find((r) => r.type === type && r.target === target); if (old) return old.id; const id = `rId${this.rels.length + 1}`; this.rels.push({ id, type, target, external }); return id; } }

class DocxWriter {
  constructor(doc) { this.doc = doc; this.media = []; this.notes = { false: [], true: [] }; this.lists = new Map(); this.comments = []; this.memoIds = new Map(); this.parts = []; this.pic = 1; this.depth = 0; }

  rpr(c, extra = '') {
    if (!c) return extra ? `<w:rPr>${extra}</w:rPr>` : '';
    const f = esc(c.font || '바탕'), l = esc(c.latin || c.font || '바탕'), sz = clamp(Math.round((c.size || 10) * 2), 2, 3276);
    return `<w:rPr><w:rFonts w:ascii="${l}" w:hAnsi="${l}" w:eastAsia="${f}" w:cs="${l}"/>${c.bold ? '<w:b/><w:bCs/>' : ''}${c.italic ? '<w:i/><w:iCs/>' : ''}${c.strike ? '<w:strike/>' : ''}<w:color w:val="${hex(c.color)}"/>${c.spacing ? `<w:spacing w:val="${clamp(T(c.spacing / 100 * (c.size || 10)), -400, 400)}"/>` : ''}${c.ratio ? `<w:w w:val="${clamp(Math.round(c.ratio), 1, 600)}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>${c.under ? `<w:u w:val="${{ double: 'double', dash: 'dash' }[c.under] || 'single'}"/>` : ''}${c.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(c.shade)}"/>` : ''}${extra || (c.sup ? `<w:vertAlign w:val="${c.sup > 0 ? 'superscript' : 'subscript'}"/>` : '')}</w:rPr>`;
  }

  run(r, part) {
    if (r.image) return `<w:r>${this.image(r.image, part)}</w:r>`;
    if (r.eq !== undefined) { try { return toOmml(fromScript(r.eq), this.rpr({ ...r.char, font: 'Cambria Math', latin: 'Cambria Math', link: undefined })); } catch { this.doc.lost?.add('수식(글자로)'); return this.run({ text: r.eq, char: r.char }, part); } }
    if (r.memo) { if (part !== this.main || this.inNote || this.inBox || this.inMemo) return ''; this.comments.push(r.memo); this.memoIds.set(r.memo.id, this.comments.length - 1); return `<w:commentRangeStart w:id="${this.comments.length - 1}"/>`; }
    if (r.memoEnd !== undefined) { const id = this.memoIds.get(r.memoEnd); if (id === undefined) return ''; this.memoIds.delete(r.memoEnd); return `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`; }
    if (r.art) return `<w:r>${artVml(r.art, this.pic++)}</w:r>`;
    if (r.boxed) return this.textBox(r.boxed, part);
    if (r.draw) return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${this.place(r.draw, `<wp:docPr id="${this.pic}" name="도형 ${this.pic}"/><wp:cNvGraphicFramePr/>${shapeGraphic(r.draw)}`)}</mc:Choice><mc:Fallback/></mc:AlternateContent></w:r>`;
    if (r.note) {
      if (this.inNote) return r.note.blocks.map((b) => (b.runs || []).map((x) => this.run(x, part)).join('')).join('');
      const list = this.notes[!!r.note.end]; list.push(r.note);
      return `<w:r>${this.rpr(r.char, '<w:vertAlign w:val="superscript"/>')}<w:${r.note.end ? 'endnote' : 'footnote'}Reference w:id="${list.length}"/></w:r>`;
    }
    if (r.noteMark) return this.inNote ? `<w:r>${this.rpr(r.char, '<w:vertAlign w:val="superscript"/>')}<w:${this.inNote}Ref/></w:r><w:r>${this.rpr(r.char)}<w:t xml:space="preserve"> </w:t></w:r>` : '';
    const pr = this.rpr(r.char);
    if (r.field) { const c = (t, x = '') => `<w:r>${pr}<w:fldChar w:fldCharType="${t}"/>${x}</w:r>`; return `${c('begin')}<w:r>${pr}<w:instrText xml:space="preserve"> ${r.field === 'page' ? 'PAGE' : 'NUMPAGES'} </w:instrText></w:r>${c('separate')}<w:r>${pr}<w:t>1</w:t></w:r>${c('end')}`; }
    if (r.ruby) { const half = Math.max(2, Math.round(r.char.size || 10)); return `<w:r>${pr}<w:ruby><w:rubyPr><w:rubyAlign w:val="distributeSpace"/><w:hps w:val="${half}"/><w:hpsRaise w:val="${half * 2 - 2}"/><w:hpsBaseText w:val="${half * 2}"/><w:lid w:val="ko-KR"/></w:rubyPr><w:rt><w:r>${this.rpr({ ...r.char, size: half / 2 })}<w:t>${esc(r.ruby)}</w:t></w:r></w:rt><w:rubyBase><w:r>${pr}<w:t>${esc(r.text)}</w:t></w:r></w:rubyBase></w:ruby></w:r>`; }
    const body = r.text.split(/([\t\n\u00ad])/).map((s) => (s === '\t' ? '<w:tab/>' : s === '\n' ? '<w:br/>' : s === '\u00ad' ? '<w:softHyphen/>' : s ? `<w:t xml:space="preserve">${esc(s)}</w:t>` : '')).join('');
    const x = `<w:r>${pr}${body}</w:r>`;
    return r.char?.link ? `<w:hyperlink r:id="${part.rel(`${REL}/hyperlink`, r.char.link, true)}">${x}</w:hyperlink>` : x;
  }

  image(im, part) {
    let i = this.media.findIndex((m) => m.bytes === im.bytes); if (i < 0) i = this.media.push(im) - 1;
    const rid = part.rel(`${REL}/image`, `media/image${i + 1}.${im.ext === 'jpg' ? 'jpeg' : im.ext}`), id = this.pic, w = Math.max(1, E(im.w)), h = Math.max(1, E(im.h)), k = (v) => Math.round((v || 0) * 100000), c = im.crop, alt = esc(im.alt || '');
    const g = `<wp:docPr id="${id}" name="그림 ${id}"${alt ? ` descr="${alt}"` : ''}/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="그림 ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/>${c ? `<a:srcRect l="${k(c.l)}" t="${k(c.t)}" r="${k(c.r)}" b="${k(c.b)}"/>` : ''}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    return this.place(im, g);
  }

  /** 그림이나 도형을 제자리에 */
  place(o, g) {
    const f = o.float, id = this.pic++, w = Math.max(o.kind ? 0 : 1, E(o.w)), h = Math.max(o.kind ? 0 : 1, E(o.h));
    if (!f || this.inNote) return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${g}</wp:inline></w:drawing>`;
    const H = f.alignX ? `<wp:align>${f.alignX}</wp:align>` : `<wp:posOffset>${E(f.x || 0)}</wp:posOffset>`, V = f.alignY ? `<wp:align>${f.alignY}</wp:align>` : `<wp:posOffset>${E(f.y || 0)}</wp:posOffset>`, side = f.wrap === 'square' ? 114300 : 0;
    return `<w:drawing><wp:anchor distT="0" distB="0" distL="${side}" distR="${side}" simplePos="0" relativeHeight="${o.under ? id : 251650000 + id}" behindDoc="${f.wrap === 'behind' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="${{ paper: 'page', margin: 'margin' }[f.relX] || 'column'}">${H}</wp:positionH><wp:positionV relativeFrom="${{ paper: 'page', margin: 'margin' }[f.relY] || 'paragraph'}">${V}</wp:positionV><wp:extent cx="${w}" cy="${h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${{ square: '<wp:wrapSquare wrapText="bothSides"/>', top: '<wp:wrapTopAndBottom/>' }[f.wrap] || '<wp:wrapNone/>'}${g}</wp:anchor></w:drawing>`;
  }

  /** 한 줄의 높이. 자동이면 모른다(NaN) */
  step(p) { const l = p.shape.line, size = sizeOf(p); return !l || l.auto ? NaN : l.pt !== undefined ? l.pt : l.gap !== undefined ? size + l.gap : size * l.pct / 100; }

  /** 한글은 칸의 마지막 줄 아래에 줄 간격을 두지 않지만 워드는 둔다. 그래서 칸이 커질 것 같으면 그만큼 줄을 조인다. room: 칸 안의 높이 */
  squeeze(blocks, room) {
    const ps = blocks.filter((b) => b.t === 'p'), last = blocks[blocks.length - 1]; if (!ps.length || ps.some((p) => !p.rows || hasObject(p) || p.runs.some((r) => r.boxed || r.eq !== undefined) || !(this.step(p) > 0))) return;
    let gaps = 0, lines = 0; for (const b of blocks) if (b.t !== 'p' && !b.float) gaps += b.heights.reduce((a, c) => a + c, 0) + (b.over || 0) + (b === last ? 0 : b.under || 0); // 안에 든 표와 글상자
    for (const p of ps) { gaps += Math.max(0, p.shape.before || 0) + Math.max(0, p.shape.after || 0); lines += p.rows * this.step(p); }
    // 적힌 높이가 글보다 낮은 칸도 있다. 한글도 글이 다 들어가게 늘려 그린다
    const need = lines - (last.t === 'p' ? Math.max(0, this.step(last) - sizeOf(last)) : 0), k = Math.max(room - gaps, need) / lines; if (k < 0.995) for (const p of ps) p.fit = Math.max(0.5, k);
  }

  /** 줄 높이. 한글의 %는 글자 크기의 배수라 길이로 바꿔 적는다 */
  line(p) {
    const l = p.shape.line, size = sizeOf(p); if (!l) return '';
    if (l.auto) return ` w:line="${Math.round(l.auto * 240)}" w:lineRule="auto"`;
    let at = this.step(p); if (p.fit < 1 && !hasObject(p)) return ` w:line="${Math.max(20, T(Math.max(at * p.fit, size)))}" w:lineRule="exact"`;
    const exact = !hasObject(p) && (l.exact || l.pct !== undefined && (l.pct < 135 || p.runs.some((r) => TALL.test(r.char?.font) || TALL.test(r.char?.latin)) || TALL.test(p.mark?.font)));
    return ` w:line="${Math.max(20, T(at))}" w:lineRule="${exact ? 'exact' : 'atLeast'}"`;
  }

  borders(tag, b, order, space) { const one = (k, v) => (v ? `<w:${k} w:val="${v.double ? 'double' : v.dash ? 'dashed' : 'single'}" w:sz="${clamp(Math.round(v.w * 8), 2, 96)}" w:space="${space?.(k) ?? 0}" w:color="${hex(v.color)}"/>` : tag === 'tcBorders' ? `<w:${k} w:val="nil"/>` : ''); const x = order.map((k) => one(k, b[k])).join(''); return x ? `<w:${tag}>${x}` + `</w:${tag}>` : ''; }

  ppr(p, sect = '') {
    const s = p.shape || {}, num = s.list ? this.list(s.list) : null, mark = p.mark || p.runs.find((r) => r.char)?.char;
    return `<w:pPr>${s.keepNext ? '<w:keepNext/>' : ''}${s.keepLines ? '<w:keepLines/>' : ''}${p.pageBreak ? '<w:pageBreakBefore/>' : ''}<w:widowControl w:val="${s.widow ? 1 : 0}"/>${num ? `<w:numPr><w:ilvl w:val="${num.level}"/><w:numId w:val="${num.id}"/></w:numPr>` : ''}${s.borders ? this.borders('pBdr', s.borders, ['top', 'left', 'bottom', 'right'], () => 1) : ''}${s.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(s.fill)}"/>` : ''}${s.word ? '' : '<w:wordWrap w:val="0"/>'}<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:spacing w:before="${T(Math.max(0, s.before || 0))}" w:after="${T(Math.max(0, s.after || 0))}"${this.line({ ...p, mark })}/><w:ind w:left="${T(s.left || 0)}" w:right="${T(s.right || 0)}"${s.indent < 0 ? ` w:hanging="${T(-s.indent)}"` : ` w:firstLine="${T(s.indent || 0)}"`}/><w:jc w:val="${JC[s.align] || 'both'}"/>${s.level !== undefined ? `<w:outlineLvl w:val="${clamp(s.level, 0, 8)}"/>` : ''}${this.rpr(mark && { ...mark, link: undefined })}${sect}</w:pPr>`;
  }

  list(l) {
    let e = this.lists.get(l.id);
    if (!e) this.lists.set(l.id, e = { n: this.lists.size + 1, levels: l.kind === 'bullet' ? Array.from({ length: 9 }, () => ({ fmt: 'bullet', text: l.text, start: 1 })) : l.levels || [] });
    return { id: e.n, level: clamp(l.level || 0, 0, 8) };
  }

  para(p, part, sect) { return `<w:p>${this.ppr(p, sect)}${p.columnBreak ? '<w:r><w:br w:type="column"/></w:r>' : ''}${p.runs.map((r) => this.run(r, part)).join('')}</w:p>`; }

  table(t, part) {
    const f = t.float, afloat = f && !this.inNote && !(f.wrap === 'top' && f.relY === 'para'), sum = t.widths.reduce((a, b) => a + b, 0), at = []; let x = 0; for (const w of t.widths) { at.push(x); x += w; } at.push(x);
    const pos = afloat ? `<w:tblpPr w:leftFromText="${f.wrap === 'square' ? 142 : 0}" w:rightFromText="${f.wrap === 'square' ? 142 : 0}" w:vertAnchor="${{ paper: 'page', margin: 'margin' }[f.relY] || 'text'}" w:horzAnchor="${{ paper: 'page', margin: 'margin' }[f.relX] || 'text'}"${f.alignX ? ` w:tblpXSpec="${f.alignX}"` : ` w:tblpX="${T(f.x) || 1}"`}${f.alignY ? ` w:tblpYSpec="${f.alignY}"` : ` w:tblpY="${T(f.y) || 1}"`}/>` : '';
    const jc = afloat ? '' : t.align === 'center' || f?.alignX === 'center' ? '<w:jc w:val="center"/>' : t.align === 'right' || f?.alignX === 'right' ? '<w:jc w:val="right"/>' : '', ind = afloat || jc ? 0 : (t.indent || 0) + (f && f.relX === 'column' ? f.x : 0);
    const own = new Map(); for (const c of t.cells) for (let r = c.row; r < c.row + c.rs; r++) own.set(`${r},${c.col}`, c);
    const head = t.repeat ? Math.max(0, ...t.cells.filter((c) => c.head && c.row === 0).map((c) => c.rs)) : 0;
    this.depth++;
    for (const c of t.cells) if (!c.vertical) this.squeeze(c.blocks, t.heights.slice(c.row, c.row + c.rs).reduce((a, b) => a + b, 0) - (c.margin?.t || 0) - (c.margin?.b || 0) - (c.top?.w || 0));
    const rows = t.heights.map((h, r) => {
      const tcs = [];
      for (let c = 0; c < t.widths.length;) {
        const k = own.get(`${r},${c}`);
        if (!k) { tcs.push(`<w:tc><w:tcPr><w:tcW w:w="${T(t.widths[c])}" w:type="dxa"/></w:tcPr>${TINY}</w:tc>`); c++; continue; }
        const top = r === k.row, m = k.margin, w = at[Math.min(at.length - 1, k.col + k.cs)] - at[k.col], edge = { left: k.left, right: k.right, top: top ? k.top : null, bottom: r === k.row + k.rs - 1 ? k.bottom : null };
        tcs.push(`<w:tc><w:tcPr><w:tcW w:w="${T(w)}" w:type="dxa"/>${k.cs > 1 ? `<w:gridSpan w:val="${k.cs}"/>` : ''}${k.rs > 1 ? (top ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>') : ''}${this.borders('tcBorders', edge, ['top', 'left', 'bottom', 'right']).replace('</w:tcBorders>', k.slash ? `<w:${k.slash === 'up' ? 'tr2bl' : 'tl2br'} w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tcBorders>` : '</w:tcBorders>')}${k.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(k.fill)}"/>` : ''}${m ? `<w:tcMar><w:top w:w="${T(m.t)}" w:type="dxa"/><w:left w:w="${T(m.l)}" w:type="dxa"/><w:bottom w:w="${T(m.b)}" w:type="dxa"/><w:right w:w="${T(m.r)}" w:type="dxa"/></w:tcMar>` : ''}${k.vertical ? '<w:textDirection w:val="tbRlV"/>' : ''}<w:vAlign w:val="${{ top: 'top', bottom: 'bottom' }[k.valign] || 'center'}"/></w:tcPr>${top ? this.flow(k.blocks, part, true) : '<w:p/>'}</w:tc>`);
        c = k.col + k.cs;
      }
      // 워드는 적힌 높이에 칸 여백(그 줄에서 가장 큰 것)과 윗선의 두께를 더해 그린다. 한글의 높이에는 그것이 들어 있다
      const mine = t.cells.filter((k) => k.row <= r && r < k.row + k.rs), most = (f) => Math.max(0, ...mine.map(f)), more = most((k) => k.margin?.t || 0) + most((k) => k.margin?.b || 0) + most((k) => (r === k.row && k.top?.w) || 0);
      return `<w:tr><w:trPr>${t.split === false ? '<w:cantSplit/>' : ''}<w:trHeight w:val="${clamp(T(h - more), 1, 31680)}" w:hRule="${t.exact?.[r] ? 'exact' : 'atLeast'}"/>${r < head ? '<w:tblHeader/>' : ''}</w:trPr>${tcs.join('')}</w:tr>`;
    }).join('');
    this.depth--;
    return `<w:tbl><w:tblPr>${pos}<w:tblW w:w="${T(sum)}" w:type="dxa"/>${jc}${ind ? `<w:tblInd w:w="${T(ind)}" w:type="dxa"/>` : ''}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${t.widths.map((w) => `<w:gridCol w:w="${T(w)}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
  }

  /** 글상자 */
  textBox(t, part) {
    const c = t.cells[0], m = c.margin || { l: 7.2, r: 7.2, t: 3.6, b: 3.6 }, l = c.top; this.inBox = true; const xml = this.flow(c.blocks, part, true); this.inBox = false;
    const o = { kind: t.oval ? 'ellipse' : 'rect', round: t.round, w: t.widths[0], h: t.heights[0], line: l ? { w: l.w, color: l.color || '#000000', dash: l.dash } : null, fill: c.fill, float: t.float };
    return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${this.place(o, `<wp:docPr id="${this.pic}" name="글상자 ${this.pic}"/><wp:cNvGraphicFramePr/>${shapeGraphic(o, { xml, margin: m, valign: c.valign, vertical: c.vertical })}`)}</mc:Choice><mc:Fallback/></mc:AlternateContent></w:r>`;
  }

  /** 덩이들. 워드는 칸의 끝이 문단이어야 하고 표 둘이 맞닿으면 하나로 합친다 */
  flow(blocks, part, cell = false, sect = '') {
    const out = [], over = (i) => (blocks[i]?.cells && !blocks[i].box && !blocks[i].pageBreak && blocks[i].over) || 0; let table = false, boxes = [], under = 0; // under: 앞의 표가 아래에 비울 자리
    blocks.forEach((b, i) => {
      if (b.box && !this.inNote && !this.inBox && plainBox(b)) { if (b.float) boxes.push(b); else { out.push(this.para({ t: 'p', shape: { align: b.align || 'left', line: { auto: 1 } }, runs: [{ boxed: b }] }, part)); table = false; } return; }
      if (b.t === 'p' && boxes.length) { b = { ...b, runs: [...boxes.map((x) => ({ boxed: x })), ...b.runs] }; boxes = []; }
      if (b.t === 'p') { const more = b.pageBreak ? 0 : under, next = over(i + 1); under = 0; if (more || next) b = { ...b, shape: { ...b.shape, before: Math.max(0, Math.max(0, b.shape.before || 0) + more), after: Math.max(0, b.shape.after || 0) + next } }; out.push(this.para(b, part, i === blocks.length - 1 ? sect : '')); table = false; if (i === blocks.length - 1) sect = ''; return; }
      if (b.pageBreak) out.push(TINY.replace('<w:pPr>', '<w:pPr><w:pageBreakBefore/>')); else if (table) out.push(TINY.replace('w:line="20"', `w:line="${Math.max(20, T(under + over(i)))}"`));
      out.push(this.table(b, part)); table = true; under = b.under || 0;
    });
    if (boxes.length) { out.push(TINY.replace('</w:p>', `${boxes.map((x) => this.run({ boxed: x }, part)).join('')}</w:p>`)); table = false; }
    if (sect || !out.length || cell && table) out.push(sect ? TINY.replace('<w:rPr><w:sz w:val="2"/></w:rPr>', `<w:rPr><w:sz w:val="2"/></w:rPr>${sect}`) : out.length ? TINY : '<w:p/>');
    return out.join('');
  }

  /** 워드의 본문을 아래로 조금 늘려 한글과 같은 줄까지 들어가게 한다. 한글은 쪽의 마지막 줄 아래에 줄 간격을 두지 않지만 워드는 두고,
      표로 끝나는 구역에는 워드가 그 뒤에 문단을 하나 꼭 둔다. 줄 간격이 넓은 문서에서는 워드가 한 줄을 더 넣어 버리므로 늘리지 않는다 */
  slack(s) {
    const n = new Map(); for (const b of s.blocks) if (b.t === 'p' && b.rows && !hasObject(b)) { const g = Math.round((this.step(b) - sizeOf(b)) * 2) / 2; if (g > 0) n.set(g, (n.get(g) || 0) + b.rows); }
    const g = Math.max([...n].sort((a, b) => b[1] - a[1])[0]?.[0] || 0, s.blocks[s.blocks.length - 1]?.cells ? 3 : 0);
    const footed = s.heads.some((h) => h.kind === 'footer') || s.pageNum && !/^TOP/.test(s.pageNum.pos);
    return clamp(s.page.bottom - Math.max(footed ? s.page.foot : 0, 14), 0, g > 12 ? 3 : Math.min(g, 10));
  }

  headFoot(kind, blocks) { const n = this.parts.filter((p) => p.kind === kind).length + 1, part = new Part(this, `word/${kind}${n}.xml`); part.kind = kind; this.parts.push(part); const tag = kind === 'header' ? 'hdr' : 'ftr'; part.xml = `${HEAD}<w:${tag} ${NS}>${this.flow(blocks, part, true)}</w:${tag}>`; return this.main.rel(`${REL}/${kind}`, `${kind}${n}.xml`); }

  sect(s, prev) {
    const p = s.page, out = [];
    let heads = s.heads; const num = s.pageNum;
    if (num) { // 쪽 번호 넣기 → 머리말·꼬리말의 한 줄
      const kind = /^TOP/.test(num.pos) ? 'header' : 'footer', side = /LEFT$/.test(num.pos) ? 'left' : /RIGHT$/.test(num.pos) ? 'right' : 'center', char = { font: '바탕', size: 10, color: '#000000' }, dash = (t) => (num.dash ? [{ text: t, char }] : []);
      const line = (align) => ({ t: 'p', shape: { align, line: { pct: 100 } }, runs: [...dash('- '), { field: 'page', char }, ...dash(' -')] }), out = /OUTSIDE|INSIDE/.test(num.pos), a = /OUTSIDE/.test(num.pos);
      const add = (on, align) => { const old = heads.find((h) => h.kind === kind && h.on === on) || (on !== 'both' && heads.find((h) => h.kind === kind && h.on === 'both')); heads = [...heads.filter((h) => !(h.kind === kind && h.on === on)), { kind, on, blocks: [...(old?.blocks || []), line(align)] }]; };
      if (out) { add('odd', a ? 'right' : 'left'); add('even', a ? 'left' : 'right'); heads = heads.filter((h) => !(h.kind === kind && h.on === 'both')); } else for (const on of heads.some((h) => h.kind === kind && h.on !== 'both') ? ['odd', 'even'] : ['both']) add(on, side);
    }
    if (!(prev && s.continuous && prev.heads === s.heads)) for (const kind of ['header', 'footer']) {
      const mine = heads.filter((h) => h.kind === kind), of = (...on) => on.map((o) => mine.find((h) => h.on === o)).find(Boolean), ref = (type, h) => out.push(`<w:${kind}Reference w:type="${type}" r:id="${this.headFoot(kind, h?.blocks || [])}"/>`);
      if (this.even && (mine.length || prev)) ref('even', of('even', 'both')); if (mine.length || prev) ref('default', of('odd', 'both')); if (mine.some((h) => h.on === 'first')) ref('first', of('first'));
    }
    const box = p.box ? this.borders('pgBorders', p.box, ['top', 'left', 'bottom', 'right'], () => clamp(Math.round(p.box.gap || 0), 0, 31)).replace('<w:pgBorders>', `<w:pgBorders w:offsetFrom="${p.box.paper ? 'page' : 'text'}">`) : '';
    return `<w:sectPr>${out.join('')}<w:type w:val="${s.continuous ? 'continuous' : 'nextPage'}"/><w:pgSz w:w="${T(p.w)}" w:h="${T(p.h)}"${p.w > p.h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${T(p.top)}" w:right="${T(p.right)}" w:bottom="${T(p.bottom - this.slack(s))}" w:left="${T(p.left)}" w:header="${T(p.head)}" w:footer="${T(Math.min(p.foot, p.bottom - this.slack(s)))}" w:gutter="0"/>${box}${p.start || num?.fmt && num.fmt !== 'decimal' ? `<w:pgNumType${num?.fmt && num.fmt !== 'decimal' ? ` w:fmt="${num.fmt === 'decimalEnclosedCircle' ? 'decimalEnclosedCircle' : num.fmt}"` : ''}${p.start ? ` w:start="${p.start}"` : ''}/>` : ''}<w:cols w:num="${s.cols.n}" w:space="${T(s.cols.gap || 0)}"${s.cols.share ? ` w:equalWidth="0">${Array.from({ length: s.cols.n }, (_, i) => `<w:col w:w="${T(s.cols.share[i * 2])}" w:space="${T(s.cols.share[i * 2 + 1] || 0)}"/>`).join('')}</w:cols>` : '/>'}${heads.some((h) => h.on === 'first') ? '<w:titlePg/>' : ''}</w:sectPr>`;
  }

  async build() {
    const S = this.doc.sections, main = this.main = new Part(this, 'word/document.xml');
    for (const [t, f] of [['styles', 'styles.xml'], ['settings', 'settings.xml'], ['fontTable', 'fontTable.xml']]) main.rel(`${REL}/${t}`, f);
    this.even = S.some((s) => s.heads.some((h) => h.on === 'even' || h.on === 'odd') || /SIDE/.test(s.pageNum?.pos || ''));
    const body = S.map((s, i) => { const x = this.sect(s, S[i - 1]); return i < S.length - 1 ? this.flow(s.blocks, main, false, x) : this.flow(s.blocks, main, true) + x; }).join('');
    const files = [], add = (name, xml) => files.push({ name, data: typeof xml === 'string' ? new TextEncoder().encode(xml) : xml }), over = [];
    for (const end of [false, true]) if (this.notes[end].length) {
      const tag = end ? 'endnote' : 'footnote', part = new Part(this, `word/${tag}s.xml`); this.inNote = tag;
      const list = this.notes[end].map((n, i) => { const first = n.blocks.find((b) => b.t === 'p'); if (first && !first.runs.some((r) => r.noteMark)) first.runs.unshift({ noteMark: true, char: first.runs[0]?.char || first.mark }); return `<w:${tag} w:id="${i + 1}">${this.flow(n.blocks, part, true)}</w:${tag}>`; });
      this.inNote = null;
      const sep = (id, type, el) => `<w:${tag} w:type="${type}" w:id="${id}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${el}/></w:r></w:p></w:${tag}>`;
      part.xml = `${HEAD}<w:${tag}s ${NS}>${sep(-1, 'separator', 'separator')}${sep(0, 'continuationSeparator', 'continuationSeparator')}${list.join('')}</w:${tag}s>`; part.kind = `${tag}s`; this.parts.push(part); main.rel(`${REL}/${tag}s`, `${tag}s.xml`);
    }
    if (this.comments.length) {
      const part = new Part(this, 'word/comments.xml'), p2 = (v) => `${v}`.padStart(2, '0'), when = (s) => { const t = new Date(s); return `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}T${p2(t.getHours())}:${p2(t.getMinutes())}:${p2(t.getSeconds())}Z`; }; this.inMemo = true;
      part.xml = `${HEAD}<w:comments ${NS}>${this.comments.map((c, i) => `<w:comment w:id="${i}" w:author="${esc(c.author)}"${c.date ? ` w:date="${when(c.date)}"` : ''} w:initials="${esc([...c.author][0] || '')}">${this.flow(c.blocks, part, true)}</w:comment>`).join('')}</w:comments>`; this.inMemo = false; part.kind = 'comments'; this.parts.push(part); main.rel(`${REL}/comments`, 'comments.xml');
    }
    if (this.lists.size) {
      const all = [...this.lists.values()], lv = (l, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="${l.start || 1}"/><w:numFmt w:val="${l.fmt}"/><w:suff w:val="tab"/><w:lvlText w:val="${esc(l.text)}"/><w:lvlJc w:val="left"/></w:lvl>`;
      add('word/numbering.xml', `${HEAD}<w:numbering ${NS}>${all.map((e) => `<w:abstractNum w:abstractNumId="${e.n}"><w:multiLevelType w:val="multilevel"/>${Array.from({ length: 9 }, (_, i) => lv(e.levels[i] || { fmt: 'none', text: '' }, i)).join('')}</w:abstractNum>`).join('')}${all.map((e) => `<w:num w:numId="${e.n}"><w:abstractNumId w:val="${e.n}"/></w:num>`).join('')}</w:numbering>`);
      over.push(['word/numbering.xml', 'numbering']); main.rel(`${REL}/numbering`, 'numbering.xml');
    }
    main.xml = `${HEAD}<w:document ${NS}><w:body>${body}</w:body></w:document>`; main.kind = 'document.main'; this.parts.unshift(main);
    for (const p of this.parts) {
      add(p.name, p.xml); over.push([p.name, p.kind]);
      if (p.rels.length) add(p.name.replace(/([^/]+)$/, '_rels/$1.rels'), `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${p.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`);
    }
    add('word/styles.xml', `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="바탕" w:hAnsi="바탕" w:eastAsia="바탕" w:cs="바탕"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="en-US" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="a1"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`);
    const special = (t) => (this.notes[t === 'endnote'].length ? `<w:${t}Pr><w:${t} w:id="-1"/><w:${t} w:id="0"/></w:${t}Pr>` : '');
    add('word/settings.xml', `${HEAD}<w:settings ${NS}><w:zoom w:percent="100"/><w:defaultTabStop w:val="800"/>${this.even ? '<w:evenAndOddHeaders/>' : ''}<w:characterSpacingControl w:val="doNotCompress"/>${special('footnote')}${special('endnote')}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="en-US" w:eastAsia="ko-KR"/></w:settings>`);
    add('word/fontTable.xml', `${HEAD}<w:fonts ${NS}/>`); over.push(['word/styles.xml', 'styles'], ['word/settings.xml', 'settings'], ['word/fontTable.xml', 'fontTable']);
    this.media.forEach((m, i) => files.push({ name: `word/media/image${i + 1}.${m.ext === 'jpg' ? 'jpeg' : m.ext}`, data: m.bytes, method: /png|jpg|gif/.test(m.ext) ? 0 : 8 }));
    add('_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`);
    const exts = [...new Set(this.media.map((m) => m.ext))];
    files.unshift({ name: '[Content_Types].xml', data: new TextEncoder().encode(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${exts.map((e) => `<Default Extension="${e === 'jpg' ? 'jpeg' : e}" ContentType="${mimeOf(e)}"/>`).join('')}${over.map(([n, k]) => `<Override PartName="/${n}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${k}+xml"/>`).join('')}</Types>`) });
    return writeZip(files.map((f) => ({ method: 8, ...f })));
  }
}

export const writeDocx = (doc) => new DocxWriter(doc).build();
