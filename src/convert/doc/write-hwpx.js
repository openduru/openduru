// 가운데 자료(model.js) → HWPX. 묶는 일은 PDF→HWP의 쓰개를 함께 쓴다.
import { HwpxWriter } from '../pdf-to-hwp/hwpx.js';
import { esc } from './xml.js';
import { imageSize, wholeGrid } from './model.js';
import { estimate } from './read-docx.js';
import { equationHwpx } from './equation.js';
import { artHwpx, shapeHwpx } from './shapes.js';

const U = (pt) => Math.round((pt || 0) * 100), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FMT = { decimal: 'DIGIT', decimalZero: 'DIGIT', decimalEnclosedCircle: 'CIRCLED_DIGIT', decimalEnclosedCircleChinese: 'CIRCLED_DIGIT', upperRoman: 'ROMAN_CAPITAL', lowerRoman: 'ROMAN_SMALL', upperLetter: 'LATIN_CAPITAL', lowerLetter: 'LATIN_SMALL', ganada: 'HANGUL_SYLLABLE', chosung: 'HANGUL_JAMO', koreanCounting: 'HANGUL_PHONETIC', koreanDigital: 'HANGUL_PHONETIC', ideographDigital: 'IDEOGRAPH', japaneseCounting: 'IDEOGRAPH', chineseCounting: 'IDEOGRAPH', taiwaneseCounting: 'IDEOGRAPH' };
const LANGS = ['hangul', 'latin', 'hanja', 'japanese', 'other', 'symbol', 'user'], ALIGN = { left: 'LEFT', right: 'RIGHT', center: 'CENTER', justify: 'JUSTIFY', dist: 'DISTRIBUTE' };
const each = (v, latin = v) => LANGS.map((l) => `${l}="${l === 'latin' ? latin : v}"`).join(' ');
const SUB = '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">';

class DocHwpx extends HwpxWriter {
  static async open(blank, lost) { const w = await DocHwpx.from(blank); w.lost = lost; w.lists = new Map(); w.numXml = []; w.bulXml = []; w.tabs = new Map(); w.tabXml = []; w.noteNo = [0, 0]; w.note = 0; const n = (t) => Number(new RegExp(`<hh:${t} itemCnt="(\\d+)"`).exec(w.header)?.[1] || 0); w.num0 = n('numberings'); w.bul0 = n('bullets'); w.tab0 = n('tabProperties'); w.fieldId = 2100000000; return w; }

  char(c) {
    const f = this.font(c.font), l = this.font(c.latin || c.font);
    return this.chars.id(`<hh:charPr id="@ID@" height="${clamp(U(c.size), 100, 409600)}" textColor="${c.color || '#000000'}" shadeColor="${c.shade || 'none'}" useFontSpace="1" useKerning="0" symMark="NONE" borderFillIDRef="2"><hh:fontRef ${each(f, l)}/><hh:ratio ${each(clamp(Math.round(c.ratio || 100), 50, 200))}/><hh:spacing ${each(clamp(Math.round(c.spacing || 0), -50, 50))}/><hh:relSz ${each(100)}/><hh:offset ${each(0)}/>${c.italic ? '<hh:italic/>' : ''}${c.bold ? '<hh:bold/>' : ''}<hh:underline type="${c.under ? 'BOTTOM' : 'NONE'}" shape="${{ double: 'DOUBLE_SLIM', dash: 'DASH' }[c.under] || 'SOLID'}" color="${c.color || '#000000'}"/><hh:strikeout shape="${c.strike ? 'SOLID' : 'NONE'}" color="${c.color || '#000000'}"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#B2B2B2" offsetX="10" offsetY="10"/>${c.sup > 0 ? '<hh:supscript/>' : c.sup < 0 ? '<hh:subscript/>' : ''}</hh:charPr>`);
  }

  list(l) {
    if (!this.lists.has(l.id)) {
      const head = (i, fmt, text, start) => `<hh:paraHead start="${start}" level="${i}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="${fmt}" charPrIDRef="4294967295" checkable="0"`;
      if (l.kind === 'bullet') { const id = this.bul0 + this.bulXml.length + 1; this.bulXml.push(`<hh:bullet id="${id}" char="${esc([...l.text][0] || '•')}" useImage="0">${head(0, 'DIGIT', '', 1)}/></hh:bullet>`); this.lists.set(l.id, id); } else {
        const id = this.num0 + this.numXml.length + 1;
        this.numXml.push(`<hh:numbering id="${id}" start="0">${Array.from({ length: 10 }, (_, i) => { const v = l.levels[i]; return `${head(i + 1, FMT[v?.fmt] || 'DIGIT', '', clamp(v?.start ?? 1, 0, 65535))}>${v ? esc(v.text.replace(/%(\d)/g, '^$1').trimEnd()) : ''}</hh:paraHead>`; }).join('')}</hh:numbering>`); this.lists.set(l.id, id);
      }
    }
    return this.lists.get(l.id);
  }
  tabId(tabs, width) {
    if (!tabs?.length) return 0;
    const items = tabs.map((t) => { const p = U(t.pos === 'end' ? width : t.pos), it = (k) => `<hh:tabItem pos="${Math.max(0, p * k)}" type="${t.type.toUpperCase()}" leader="${t.leader ? 'DOT' : 'NONE'}"${k === 1 ? ' unit="HWPUNIT"' : ''}/>`; return `<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">${it(1)}</hp:case><hp:default>${it(2)}</hp:default></hp:switch>`; }).join('');
    if (!this.tabs.has(items)) { const id = this.tab0 + this.tabXml.length; this.tabXml.push(`<hh:tabPr id="${id}" autoTabLeft="0" autoTabRight="0">${items}</hh:tabPr>`); this.tabs.set(items, id); }
    return this.tabs.get(items);
  }

  para(s) {
    // 한글은 내어쓰기를 첫 줄의 자리와 둘째 줄부터 더 들어간 만큼으로 적고, 번호가 차지한 폭은 저절로 들여 쓴다
    const first = s.list ? 0 : s.indent || 0, left = (s.left || 0) + Math.min(0, s.indent || 0), l = s.line || { pct: 160 };
    const line = l.pt !== undefined ? [l.exact ? 'FIXED' : 'AT_LEAST', U(l.pt)] : l.gap !== undefined ? ['BETWEEN_LINES', U(l.gap)] : ['PERCENT', Math.round(l.pct ?? 160)];
    const m = (k) => `<hh:margin><hc:intent value="${U(first) * k}" unit="HWPUNIT"/><hc:left value="${U(left) * k}" unit="HWPUNIT"/><hc:right value="${U(s.right) * k}" unit="HWPUNIT"/><hc:prev value="${U(s.before) * k}" unit="HWPUNIT"/><hc:next value="${U(s.after) * k}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="${line[0]}" value="${line[0] === 'PERCENT' ? line[1] : line[1] * k}" unit="HWPUNIT"/>`;
    const b = s.fill || s.borders ? this.border({ ...(s.borders || {}), fill: s.fill }) : 1, h = s.list ? `type="${s.list.kind === 'bullet' ? 'BULLET' : 'NUMBER'}" idRef="${this.list(s.list)}" level="${s.list.kind === 'bullet' ? 0 : clamp(s.list.level || 0, 0, 6)}"` : 'type="NONE" idRef="0" level="0"';
    return this.paras.id(`<hh:paraPr id="@ID@" tabPrIDRef="${this.tabId(s.tabs, this.width)}" condense="${s.squeeze || 0}" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0"><hh:align horizontal="${ALIGN[s.align] || 'JUSTIFY'}" vertical="BASELINE"/><hh:heading ${h}/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="${s.word === false ? 'KEEP_WORD' : 'BREAK_WORD'}" widowOrphan="0" keepWithNext="${s.keepNext ? 1 : 0}" keepLines="${s.keepLines ? 1 : 0}" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">${m(1)}</hp:case><hp:default>${m(2)}</hp:default></hp:switch><hh:border borderFillIDRef="${b}" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`);
  }

  pos(f) {
    if (!f || f.inline) return super.pos({ inline: true });
    const H = { paper: 'PAPER', margin: 'PAGE' }[f.relX] || 'COLUMN', V = { paper: 'PAPER', margin: 'PAGE' }[f.relY] || 'PARA', neg = (v) => (v < 0 ? v + 0x100000000 : v);
    return `<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="0" allowOverlap="${f.wrap === 'top' ? 0 : 1}" holdAnchorAndSO="0" vertRelTo="${V}" horzRelTo="${H}" vertAlign="${(f.alignY || 'top').toUpperCase()}" horzAlign="${(f.alignX || 'left').toUpperCase()}" vertOffset="${neg(f.alignY ? 0 : U(f.y))}" horzOffset="${neg(f.alignX ? 0 : U(f.x))}"/>`;
  }
  wrap(f) { return !f ? 'TOP_AND_BOTTOM' : { square: 'SQUARE', front: 'IN_FRONT_OF_TEXT', behind: 'BEHIND_TEXT' }[f.wrap] || 'TOP_AND_BOTTOM'; }

  image(im) {
    const px = im.px || imageSize(im.bytes) || [Math.round(im.w / 0.75), Math.round(im.h / 0.75)];
    let x = this.picture({ ...im, pw: px[0], ph: px[1] }, { inline: !im.float }); const c = im.crop, W = px[0] * 75, H = px[1] * 75;
    if (c) x = x.replace(/<hp:imgClip [^>]*>/, `<hp:imgClip left="${Math.round(c.l * W)}" right="${Math.round((1 - c.r) * W)}" top="${Math.round(c.t * H)}" bottom="${Math.round((1 - c.b) * H)}"/>`);
    if (im.float) x = x.replace(/textWrap="\w+"/, `textWrap="${this.wrap(im.float)}"`).replace(/<hp:pos [^>]*>/, this.pos(im.float));
    return x;
  }

  run(r) {
    const id = this.char(r.char || { font: '바탕', size: 10 }), R = (x) => `<hp:run charPrIDRef="${id}">${x}</hp:run>`;
    if (r.image) return R(this.image(r.image));
    if (r.table) return R(this.grid(r.table)); // 글자처럼 놓거나 이 문단에 매단 표
    if (r.bookmark !== undefined) return r.close ? '' : R(`<hp:ctrl><hp:bookmark name="${esc(r.bookmark)}"/></hp:ctrl>`);
    if (r.draw) { const d = r.draw, x = shapeHwpx(d, this.seq++, this.pos(d.float), this.wrap(d.float)); return R(d.under ? x.replace(/zOrder="\d+"/, 'zOrder="0"') : x); }
    if (r.art) return R(artHwpx(r.art, this.seq++, this.pos(r.art.float), this.wrap(r.art.float)));
    if (r.eq !== undefined) return R(equationHwpx(r.eq, this.seq++, this.pos(null), r.char?.size || 10, r.char?.color));
    if (r.memo) return this.memo(r.memo, R);
    if (r.memoEnd !== undefined) { const f = this.memoIds?.get(r.memoEnd); return f ? R(`<hp:ctrl><hp:fieldEnd beginIDRef="${f}"/></hp:ctrl>`) : ''; }
    if (r.field) return R(`<hp:ctrl><hp:autoNum num="1" numType="${r.field === 'page' ? 'PAGE' : 'TOTAL_PAGE'}"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar="" supscript="0"/></hp:autoNum></hp:ctrl>`);
    if (r.noteMark) return this.noteKind ? R(`${this.mark()}<hp:t> </hp:t>`) : '';
    if (r.note) {
      if (this.noteKind) return '';
      const k = r.note.end ? 1 : 0, n = ++this.noteNo[k]; this.noteKind = r.note.end ? 'ENDNOTE' : 'FOOTNOTE'; this.noteNum = n;
      const marked = (l) => l.some((b) => (b.t === 'p' ? b.runs.some((x) => x.noteMark) : b.cells?.some((c) => marked(c.blocks)))), first = r.note.blocks.find((b) => b.t === 'p'); if (first && !marked(r.note.blocks)) first.runs.unshift({ noteMark: true, char: first.runs[0]?.char || first.mark });
      const deep = this.inside; this.inside = true; const body = this.flow(r.note.blocks); this.inside = deep; const tag = r.note.end ? 'endNote' : 'footNote'; this.noteKind = null;
      return R(`<hp:ctrl><hp:${tag} number="${n}" suffixChar="41" instId="${this.fieldId++}">${SUB}${body}</hp:subList></hp:${tag}></hp:ctrl>`);
    }
    if (r.ruby) return R(`<hp:dutmal posType="TOP" szRatio="0" option="0" styleIDRef="0" align="CENTER"><hp:mainText>${esc(r.text)}</hp:mainText><hp:subText>${esc(r.ruby)}</hp:subText></hp:dutmal>`);
    const t = `<hp:t>${r.text.split(/([\t\n\u00ad\u00a0])/).map((s) => ({ '\t': '<hp:tab width="4000" leader="0" type="1"/>', '\n': '<hp:lineBreak/>', '\u00ad': '<hp:hyphen/>', '\u00a0': '<hp:nbSpace/>' }[s] ?? esc(s))).join('')}</hp:t>`, url = r.char?.link;
    if (!url) return R(t);
    const f = this.fieldId++, mail = /^mailto:/i.test(url), u = esc(url), cmd = esc(url.replace(/([\\;:])/g, '\\$1'));
    return R(`<hp:ctrl><hp:fieldBegin id="${f}" type="HYPERLINK" name="" editable="0" dirty="0"><hp:parameters cnt="6" name=""><hp:integerParam name="Prop">0</hp:integerParam><hp:stringParam name="Command">${cmd};${mail ? 2 : 1};0;0;</hp:stringParam><hp:stringParam name="Path">${u}</hp:stringParam><hp:stringParam name="Category">HWPHYPERLINK_TYPE_${mail ? 'EMAIL' : 'URL'}</hp:stringParam><hp:stringParam name="TargetType">HWPHYPERLINK_TARGET_BOOKMARK</hp:stringParam><hp:stringParam name="DocOpenType">HWPHYPERLINK_JUMP_CURRENTTAB</hp:stringParam></hp:parameters></hp:fieldBegin></hp:ctrl>${t}<hp:ctrl><hp:fieldEnd beginIDRef="${f}"/></hp:ctrl>`);
  }
  /** 메모가 달린 글의 앞. 때는 두 토막으로 나눈 FILETIME으로도 적는다 */
  memo(m, R) {
    if (this.noteKind || this.inMemo) return ''; const f = this.fieldId++, no = this.memoNo = (this.memoNo || 0) + 1, at = m.date ? new Date(m.date) : new Date(0), ft = (BigInt(at.getTime()) + 11644473600000n) * 10000n, who = esc(m.author.replace(/[/;\\]/g, ' ')); (this.memoIds ||= new Map()).set(m.id, f);
    this.inMemo = true; const body = this.flow(m.blocks); this.inMemo = false;
    return R(`<hp:ctrl><hp:fieldBegin id="${f}" type="MEMO" name="" editable="1" dirty="1"><hp:parameters cnt="7" name=""><hp:integerParam name="Prop">0</hp:integerParam><hp:stringParam name="Command">MEMO/65535/${no}/${ft & 0xffffffffn}/${ft >> 32n}/${who}/\\;;</hp:stringParam><hp:stringParam name="ID">memo${no}</hp:stringParam><hp:integerParam name="Number">${no}</hp:integerParam><hp:stringParam name="Author">${who}</hp:stringParam><hp:stringParam name="MemoShapeIDRef">65535</hp:stringParam><hp:stringParam name="CreateDateTime">${at.toISOString().replace(/\.\d+Z/, 'Z')}</hp:stringParam></hp:parameters>${SUB}${body}</hp:subList></hp:fieldBegin></hp:ctrl>`);
  }
  mark() { return `<hp:ctrl><hp:autoNum num="${this.noteNum}" numType="${this.noteKind}"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/></hp:autoNum></hp:ctrl>`; }

  /** 문단 하나. head: 앞에 붙일 run(구역 설정·단) */
  line(p, head = '') {
    const mark = p.mark || p.runs.find((r) => r.char)?.char || { font: '바탕', size: 10 };
    const body = p.runs.map((r) => this.run(r)).join('') || `<hp:run charPrIDRef="${this.char({ ...mark, link: undefined })}"><hp:t></hp:t></hp:run>`;
    return `<hp:p id="${this.pid++}" paraPrIDRef="${this.para(p.shape)}" styleIDRef="0" pageBreak="${p.pageBreak ? 1 : 0}" columnBreak="${p.columnBreak ? 1 : 0}" merged="0">${head}${body}</hp:p>`;
  }

  /** 글 흐름에 놓는 표: 글자처럼 놓으면 쪽을 넘겨 나뉘지 않으므로 큰 표는 '자리 차지'로 */
  grid(t, flow = false) {
    t = wholeGrid(t);
    const xs = [0], ys = [0]; for (const w of t.widths) xs.push(xs[xs.length - 1] + w); for (const h of t.heights) ys.push(ys[ys.length - 1] + h);
    const was = this.width, deep = this.inside; this.inside = true; const cells = t.cells.map((c) => { const m = c.margin || { l: 5.1, r: 5.1, t: 1.4, b: 1.4 }; this.width = Math.max(10, xs[Math.min(xs.length - 1, c.col + c.cs)] - xs[c.col] - m.l - m.r); return { ...c, margin: m, valign: { top: 'TOP', bottom: 'BOTTOM' }[c.valign] || 'CENTER', body: this.flow(c.blocks) }; }); this.width = was; this.inside = deep;
    const f = t.float; if (t.box && !t.frame) return this.textBox(cells[0], xs[1], ys[1], f, t);
    let x = this.table({ rows: t.heights.length, cols: t.widths.length, xs, ys, cells }, { repeat: t.repeat });
    if (flow && !t.inline && t.split !== false && t.heights.length > 1 && ys[ys.length - 1] > 60) x = x.replace(/<hp:pos [^>]*>/, `<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="${{ center: 'CENTER', right: 'RIGHT' }[t.align] || 'LEFT'}" vertOffset="0" horzOffset="${t.align ? 0 : U(t.indent) < 0 ? U(t.indent) + 0x100000000 : U(t.indent)}"/>`);
    else if (f) x = x.replace(/textWrap="\w+"/, `textWrap="${this.wrap(f)}"`).replace(/<hp:pos [^>]*>/, this.pos(f));
    if (t.out) x = x.replace(/<hp:outMargin [^>]*>/, `<hp:outMargin left="${U(t.out.l)}" right="${U(t.out.r)}" top="${U(t.out.t)}" bottom="${U(t.out.b)}"/>`);
    if (t.split === false) x = x.replace('pageBreak="CELL"', 'pageBreak="NONE"');
    return x;
  }

  /** 글상자 */
  textBox(c, w, h, f, t) {
    const m = c.margin, l = c.top, text = `<hp:drawText lastWidth="${U(w)}" name="" editable="0"><hp:subList id="" textDirection="${c.vertical ? 'VERTICAL' : 'HORIZONTAL'}" lineWrap="BREAK" vertAlign="${c.valign}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${c.body}</hp:subList><hp:textMargin left="${U(m.l)}" right="${U(m.r)}" top="${U(m.t)}" bottom="${U(m.b)}"/></hp:drawText>`;
    return shapeHwpx({ kind: t.oval ? 'ellipse' : 'rect', round: t.round, w, h, line: l ? { w: l.w, color: l.color || '#000000', dash: l.dash } : null, fill: c.fill }, this.seq++, this.pos(f), this.wrap(f), text);
  }

  /** 덩이들 → 문단들. 표는 문단 하나에 글자처럼 놓는다 */
  flow(blocks, head = '') {
    const out = []; let floats = [];
    for (const b of blocks) {
      if (b.t === 'p') { const own = floats.map((t) => `<hp:run charPrIDRef="${this.char(b.mark || { font: '바탕', size: 10 })}">${this.grid(t)}</hp:run>`).join(''); floats = []; out.push(this.line(b, head + own)); head = ''; continue; }
      if (b.float) { floats.push(b); continue; }
      const f = floats.map((t) => this.grid(t)).join(''); floats = [];
      out.push(this.holder(b, head + (f ? `<hp:run charPrIDRef="0">${f}</hp:run>` : ''))); head = '';
    }
    if (floats.length || !out.length || head) out.push(this.line({ shape: { align: 'left', line: { pct: 100 } }, runs: [], mark: { font: '바탕', size: out.length || floats.length ? 1 : 10 } }, head + floats.map((t) => `<hp:run charPrIDRef="0">${this.grid(t)}</hp:run>`).join('')));
    return out.join('');
  }
  holder(t, head) { const c = this.char({ font: '바탕', size: 1, color: '#000000' }); return `<hp:p id="${this.pid++}" paraPrIDRef="${this.para({ align: t.align || 'left', left: t.align ? 0 : Math.max(0, t.indent || 0), line: { pct: 100 }, before: t.before, after: t.after })}" styleIDRef="0" pageBreak="${t.pageBreak ? 1 : 0}" columnBreak="0" merged="0">${head}<hp:run charPrIDRef="${c}">${this.grid(t, !this.inside)}<hp:t></hp:t></hp:run></hp:p>`; }

  part(s, list) {
    const p = s.page, w = this.width = (p.w - p.left - p.right - (s.cols.gap || 0) * (s.cols.n - 1)) / s.cols.n, full = p.w - p.left - p.right, top = Math.min(p.head, p.top), foot = Math.min(p.foot, p.bottom);
    let ctl = this.sectionSetup({ w: p.w, h: p.h, left: p.left, right: p.right, top, bottom: foot, head: p.top - top, foot: p.bottom - foot, start: p.start, box: null }) + this.columns(s.cols.n, s.cols.gap, s.cols.share);
    if (p.box) { const b = this.border(p.box); ctl = ctl.replace(/(<hp:pageBorderFill [^>]*borderFillIDRef=")\d+("[^>]*>)<hp:offset [^>]*>/g, (a, x, y) => { const g = U(p.box.gap); return `${x}${b}${p.box.paper ? y.replace(/textBorder="\w+"/, 'textBorder="CONTENT"') : y}<hp:offset left="${g}" right="${g}" top="${g}" bottom="${g}"/>`; }); }
    const full1 = (h) => h.blocks.some((b) => b.t !== 'p' || b.runs.length), heads = s.heads.filter((h) => h.on !== 'first');
    // 한글에는 '첫 쪽만 다른 머리말'이 없다. 첫 쪽의 머리말·꼬리말을 감추고, 워드의 첫 쪽 것은 같은 자리에 띄운 테두리 없는 표로 놓는다
    const own = heads, start = [];
    if (s.title) for (const [kind, name] of [['header', 'hideFirstHeader'], ['footer', 'hideFirstFooter']]) {
      ctl = ctl.replace(`${name}="0"`, `${name}="1"`); const first = s.heads.find((h) => h.kind === kind && h.on === 'first'); if (!first || !full1(first)) continue;
      const tall = Math.max(4, estimate(first.blocks, full)), y = kind === 'header' ? p.head : p.h - p.foot - tall, inside = kind === 'header' ? y + tall <= p.top : y >= p.h - p.bottom;
      start.push({ t: 'table', box: true, frame: true, split: false, widths: [full], heights: [tall], cells: [{ row: 0, col: 0, rs: 1, cs: 1, margin: { l: 0, r: 0, t: 0, b: 0 }, valign: 'top', blocks: first.blocks }], float: { x: p.left, y, relX: 'paper', relY: 'paper', wrap: inside ? 'front' : 'top' } });
    }
    this.inside = true; this.width = full; for (const h of own) { if (!h.blocks.some((b) => b.t !== 'p' || b.runs.length)) continue; ctl += this.headFoot(h.kind, this.flow(h.blocks), full, h.kind === 'header' ? p.top - top : p.bottom - foot).replace('applyPageType="BOTH"', `applyPageType="${{ even: 'EVEN', odd: 'ODD' }[h.on] || 'BOTH'}"`); } this.width = w; this.inside = false;
    if (s.pageNum) ctl += `<hp:ctrl><hp:pageNum pos="${s.pageNum.pos}" formatType="${FMT[s.pageNum.fmt] || 'DIGIT'}" sideChar="${s.pageNum.dash ? '-' : ''}"/></hp:ctrl>`;
    let xml = this.flow([...start, ...s.blocks], `<hp:run charPrIDRef="0">${ctl}</hp:run>`);
    for (const c of list) { this.width = (full - (c.cols.gap || 0) * (c.cols.n - 1)) / c.cols.n; xml += this.flow(c.blocks, `<hp:run charPrIDRef="0">${this.columns(c.cols.n, c.cols.gap, c.cols.share)}</hp:run>`); }
    return xml;
  }

  finish(sections) {
    const add = (tag, list, n) => { if (!list.length) return; if (n || new RegExp(`<hh:${tag} `).test(this.header)) this.header = this.header.replace(new RegExp(`<hh:${tag} itemCnt="\\d+"`), `<hh:${tag} itemCnt="${n + list.length}"`).replace(new RegExp(`<hh:${tag} itemCnt="\\d+"/>`), () => `<hh:${tag} itemCnt="${list.length}"></hh:${tag}>`).replace(`</hh:${tag}>`, () => `${list.join('')}</hh:${tag}>`); else this.header = this.header.replace('<hh:paraProperties ', () => `<hh:${tag} itemCnt="${list.length}">${list.join('')}</hh:${tag}><hh:paraProperties `); };
    add('tabProperties', this.tabXml, this.tab0); add('numberings', this.numXml, this.num0); add('bullets', this.bulXml, this.bul0);
    return this.build(sections);
  }
}

/** blank: 엔진이 만든 빈 HWPX. 그림은 한글이 읽는 꼴이어야 한다 */
export async function writeHwpx(doc, blank) {
  const w = await DocHwpx.open(blank, doc.lost), out = [];
  for (let i = 0; i < doc.sections.length; i++) { const rest = []; while (doc.sections[i + 1]?.continuous) rest.push(doc.sections[(i++) + 1]); out.push(w.part(doc.sections[i - rest.length], rest)); }
  return w.finish(out);
}
