// 묶은 문단·표·그림을 HWPX로 쓴다. 바탕은 엔진이 만든 빈 문서(글머리·스타일이 들어 있음)이고, 여기에 글꼴·글자 모양·문단 모양·테두리와 본문을 넣는다.
import { readZip, writeZip } from '../../tools/zip.js';

const U = (pt) => Math.round(pt * 100); // 포인트 → HWPUNIT
const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LANGS = ['hangul', 'latin', 'hanja', 'japanese', 'other', 'symbol', 'user'];
const each = (v) => LANGS.map((l) => `${l}="${v}"`).join(' ');
const MM = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1, 1.5, 2, 3, 4, 5];
const mm = (pt) => { const v = pt * 25.4 / 72; return MM.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)); };

/** 같은 모양은 번호 하나로 모은다 */
class Pool {
  constructor(first) { this.first = first; this.map = new Map(); this.xml = []; }
  id(body) { let i = this.map.get(body); if (i === undefined) { i = this.first + this.xml.length; this.map.set(body, i); this.xml.push(body.replace('@ID@', i)); } return i; }
}

export class HwpxWriter {
  static async from(blank) {
    const w = new this(), files = await readZip(blank);
    w.files = [...files].map((f) => (Array.isArray(f) ? { name: f[0], data: f[1] } : { name: f.name, data: f.data })).filter((f) => !/^(Preview|META-INF\/rhwp)/.test(f.name));
    const text = (n) => new TextDecoder().decode(w.files.find((f) => f.name === n).data);
    w.header = text('Contents/header.xml'); w.section = text('Contents/section0.xml'); w.hpf = text('Contents/content.hpf');
    const count = (t) => Number(new RegExp(`<hh:${t} itemCnt="(\\d+)"`).exec(w.header)[1]);
    w.borders = new Pool(count('borderFills') + 1); w.chars = new Pool(count('charProperties')); w.paras = new Pool(count('paraProperties'));
    w.fonts = [...w.header.matchAll(/<hh:font id="\d+" face="([^"]*)"/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
    w.images = []; w.seq = 1000; w.pid = 0;
    return w;
  }

  border({ left, right, top, bottom, fill, slash } = {}) {
    const line = (tag, b) => { const w = b ? mm(b.double ? Math.max(b.w * 3, 1.5) : b.w) : 0.1; return `<hh:${tag} type="${!b ? 'NONE' : b.double ? 'DOUBLE_SLIM' : b.dash ? 'DOT' : 'SOLID'}" width="${w} mm" color="${b?.color || '#000000'}"/>`; };
    return this.borders.id(`<hh:borderFill id="@ID@" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="${slash === 'up' ? 'CENTER' : 'NONE'}" Crooked="0" isCounter="0"/><hh:backSlash type="${slash === 'down' ? 'CENTER' : 'NONE'}" Crooked="0" isCounter="0"/>${line('leftBorder', left)}${line('rightBorder', right)}${line('topBorder', top)}${line('bottomBorder', bottom)}<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>${fill ? `<hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>` : ''}</hh:borderFill>`);
  }

  font(name) { let i = this.fonts.indexOf(name); if (i < 0) i = this.fonts.push(name) - 1; return i; }

  /** c: { font, size, bold, italic, color, under, strike, shade, ratio, spacing, sup } */
  char(c) {
    return this.chars.id(`<hh:charPr id="@ID@" height="${U(c.size)}" textColor="${c.color}" shadeColor="${c.shade || 'none'}" useFontSpace="${this.fontSpace && !c.half ? 1 : 0}" useKerning="0" symMark="NONE" borderFillIDRef="2"><hh:fontRef ${each(this.font(c.font))}/><hh:ratio ${each(c.ratio || 100)}/><hh:spacing ${each(c.spacing || 0)}/><hh:relSz ${each(100)}/><hh:offset ${each(c.offset || 0)}/>${c.italic ? '<hh:italic/>' : ''}${c.bold ? '<hh:bold/>' : ''}<hh:underline type="${c.under ? 'BOTTOM' : 'NONE'}" shape="SOLID" color="${c.color}"/><hh:strikeout shape="${c.strike ? 'SOLID' : 'NONE'}" color="${c.color}"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#B2B2B2" offsetX="10" offsetY="10"/>${c.sup > 0 ? '<hh:supscript/>' : c.sup < 0 ? '<hh:subscript/>' : ''}</hh:charPr>`);
  }

  // 한글 줄 나눔 기준은 이름과 거꾸로다: KEEP_WORD가 '글자', BREAK_WORD가 '어절'(한글이 저장한 파일이 그렇다)
  /** p: { align, left, right, indent, before, after, pct, word, rule } 길이는 포인트 */
  para(p) {
    const m = (k) => `<hh:margin><hc:intent value="${U(p.indent || 0) * k}" unit="HWPUNIT"/><hc:left value="${U(p.left || 0) * k}" unit="HWPUNIT"/><hc:right value="${U(p.right || 0) * k}" unit="HWPUNIT"/><hc:prev value="${U(p.before || 0) * k}" unit="HWPUNIT"/><hc:next value="${U(p.after || 0) * k}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${p.pct || 160}" unit="HWPUNIT"/>`;
    const b = p.rule ? this.border({ bottom: p.rule }) : 1;
    return this.paras.id(`<hh:paraPr id="@ID@" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0"><hh:align horizontal="${p.align || 'JUSTIFY'}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="${p.word === false ? 'KEEP_WORD' : 'BREAK_WORD'}" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">${m(1)}</hp:case><hp:default>${m(2)}</hp:default></hp:switch><hh:border borderFillIDRef="${b}" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`);
  }

  /** 문단 하나. runs: [{ text, char }] 또는 { xml, char } */
  p(runs, shape, { pageBreak = false, columnBreak = false } = {}) {
    const body = (runs.length ? runs : [{ text: '', char: { font: '바탕', size: 10, color: '#000000' } }]).map((r) => `<hp:run charPrIDRef="${typeof r.char === 'number' ? r.char : this.char(r.char)}">${r.xml || ''}${r.text !== undefined ? `<hp:t>${esc(r.text)}</hp:t>` : ''}</hp:run>`).join('');
    return `<hp:p id="${this.pid++}" paraPrIDRef="${this.para(shape)}" styleIDRef="0" pageBreak="${pageBreak ? 1 : 0}" columnBreak="${columnBreak ? 1 : 0}" merged="0">${body}</hp:p>`;
  }

  pos({ inline = true, x = 0, y = 0, rel = 'PARA' }) { return `<hp:pos treatAsChar="${inline ? 1 : 0}" affectLSpacing="0" flowWithText="${rel === 'PARA' ? 1 : 0}" allowOverlap="${rel === 'PARA' ? 0 : 1}" holdAnchorAndSO="0" vertRelTo="${rel}" horzRelTo="${rel}" vertAlign="TOP" horzAlign="LEFT" vertOffset="${U(y)}" horzOffset="${U(x)}"/>`; }

  /** 표. t: { rows, cols, xs, ys, cells:[{ row, col, rs, cs, 테두리, fill, valign, margin, body(XML) }] }, inline: 글자처럼 취급 */
  table(t, { inline = true, x = 0, repeat = false, paper = false } = {}) {
    const w = U(t.xs[t.cols] - t.xs[0]), h = U(t.ys[t.rows] - t.ys[0]);
    const rows = Array.from({ length: t.rows }, () => []);
    for (const c of t.cells) {
      const m = c.margin || { l: 1.4, r: 1.4, t: 1.4, b: 1.4 };
      rows[c.row].push([c.col, `<hp:tc name="" header="${repeat && (c.head ?? c.row === 0) ? 1 : 0}" hasMargin="1" protect="${c.protect ? 1 : 0}" editable="0" dirty="0" borderFillIDRef="${this.border(c)}"><hp:subList id="" textDirection="${c.vertical ? 'VERTICAL' : 'HORIZONTAL'}" lineWrap="BREAK" vertAlign="${c.valign || 'CENTER'}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${c.body}</hp:subList><hp:cellAddr colAddr="${c.col}" rowAddr="${c.row}"/><hp:cellSpan colSpan="${c.cs}" rowSpan="${c.rs}"/><hp:cellSz width="${U(t.xs[c.col + c.cs] - t.xs[c.col])}" height="${U(t.ys[c.row + c.rs] - t.ys[c.row])}"/><hp:cellMargin left="${U(m.l)}" right="${U(m.r)}" top="${U(m.t)}" bottom="${U(m.b)}"/></hp:tc>`]);
    }
    return `<hp:tbl id="${this.seq}" zOrder="${this.seq++ - 1000}" numberingType="TABLE" textWrap="${paper || 'TOP_AND_BOTTOM'}" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="${paper ? 'NONE' : 'CELL'}" repeatHeader="${repeat ? 1 : 0}" rowCnt="${t.rows}" colCnt="${t.cols}" cellSpacing="0" borderFillIDRef="1" noAdjust="0"><hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>${this.pos(paper ? { inline: false, x: t.xs[0], y: t.ys[0], rel: 'PAPER' } : { inline, x })}<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="141" right="141" top="141" bottom="141"/>${rows.map((r) => `<hp:tr>${r.sort((a, b) => a[0] - b[0]).map((c) => c[1]).join('')}</hp:tr>`).join('')}</hp:tbl>`;
  }

  /** 그림. im: { bytes, ext, w, h(포인트) } */
  picture(im, { inline = true, x = 0, y = 0, wrap = 'TOP_AND_BOTTOM' } = {}) {
    let i = this.images.findIndex((k) => k.bytes === im.bytes); if (i < 0) i = this.images.push(im) - 1;
    const w = U(im.w), h = U(im.h), id = this.seq++;
    // 자르기 범위는 놓인 크기가 아니라 그림 파일의 크기(1픽셀 = 75)로 적는다. 놓인 크기로 적으면 HWP에서 그림이 잘린다
    const dv = new DataView(im.bytes.buffer, im.bytes.byteOffset, 24), cw = (im.pw || dv.getUint32(16)) * 75, ch = (im.ph || dv.getUint32(20)) * 75;
    return `<hp:pic id="${id}" zOrder="${id - 1000}" numberingType="PICTURE" textWrap="${inline ? 'TOP_AND_BOTTOM' : wrap}" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id + 5000}" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${w >> 1}" centerY="${h >> 1}" rotateimage="1"/><hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo><hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect><hp:imgClip left="0" right="${cw}" top="0" bottom="${ch}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${cw}" dimheight="${ch}"/><hc:img binaryItemIDRef="image${i + 1}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects></hp:effects><hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>${this.pos({ inline, x, y, rel: inline ? 'PARA' : 'PAPER' })}<hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:pic>`;
  }

  /** 단 모양. n: 단 개수, gap: 단 사이(포인트) */
  columns(n, gap = 0, share = null) { // share: 폭이 서로 다른 단이면 [폭, 사이, 폭, 사이, 폭…]
    const all = share && share.reduce((a, b) => a + b, 0), part = (v) => Math.round(v / all * 32768);
    return `<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="${n}" sameSz="${share ? 0 : 1}" sameGap="${share ? 0 : U(gap)}"${share ? `>${Array.from({ length: n }, (_, i) => `<hp:colSz width="${part(share[i * 2])}" gap="${part(share[i * 2 + 1] || 0)}"/>`).join('')}</hp:colPr>` : '/>'}</hp:ctrl>`;
  }
  /** 각주. paras: [[runs, 문단 모양]…]. 첫 조각이 { mark: true }면 그 자리에 번호를 둔다 */
  footnote(paras) {
    const no = this.notes = (this.notes || 0) + 1, mark = `<hp:ctrl><hp:autoNum num="${no}" numType="FOOTNOTE"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/></hp:autoNum></hp:ctrl>`;
    const body = paras.map(([runs, shape]) => this.p(runs.map((r) => (r.mark ? { xml: mark, text: ' ', char: r.char } : r)), shape)).join('');
    return `<hp:ctrl><hp:footNote number="${no}" suffixChar="41" instId="${this.seq++ + 9000}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${body}</hp:subList></hp:footNote></hp:ctrl>`;
  }
  /** 쪽 번호 */
  pageNumber({ pos, dash }) { return `<hp:ctrl><hp:pageNum pos="${pos}" formatType="DIGIT" sideChar="${dash ? '-' : ''}"/></hp:ctrl>`; }
  /** 머리말·꼬리말. body: 문단 XML */
  headFoot(kind, body, width, height) { return `<hp:ctrl><hp:${kind} id="${this.seq++}" applyPageType="BOTH"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${kind === 'header' ? 'TOP' : 'BOTTOM'}" linkListIDRef="0" linkListNextIDRef="0" textWidth="${U(width)}" textHeight="${U(height)}" hasTextRef="0" hasNumRef="0">${body}</hp:subList></hp:${kind}></hp:ctrl>`; }

  /** 구역 설정. s: { w, h, left, right, top, bottom, head, foot, start } 포인트 */
  sectionSetup(s) {
    const m = /<hp:secPr [\s\S]*?<\/hp:secPr>/.exec(this.section)[0];
    const wide = s.w > s.h;
    return m.replace(/<hp:pagePr [\s\S]*?<\/hp:pagePr>/, `<hp:pagePr landscape="${wide ? 'NARROWLY' : 'WIDELY'}" width="${U(wide ? s.h : s.w)}" height="${U(wide ? s.w : s.h)}" gutterType="LEFT_ONLY"><hp:margin header="${U(s.head)}" footer="${U(s.foot)}" gutter="0" left="${U(s.left)}" right="${U(s.right)}" top="${U(s.top)}" bottom="${U(s.bottom)}"/></hp:pagePr>`)
      .replace(/(<hp:startNum [^>]*?page=")\d+/, `$1${s.start || 0}`)
      .replace(/(<hp:pageBorderFill [^>]*borderFillIDRef=")\d+("[^>]*>)<hp:offset [^>]*>/g, (all, a, b) => { // 쪽 테두리. textBorder는 CONTENT가 '종이 기준'이다
        if (!s.box) return all;
        const t = s.box, c = t.cells[0];
        return `${a}${this.border({ left: c.left, right: c.right, top: c.top, bottom: c.bottom })}${b.replace(/textBorder="\w+"/, 'textBorder="CONTENT"')}<hp:offset left="${U(t.x0)}" right="${U(s.w - t.x1)}" top="${U(t.y0)}" bottom="${U(s.h - t.y1)}"/>`;
      });
  }

  /** sections: 구역마다 본문 문단 XML */
  async build(sections) {
    const enc = new TextEncoder(), root = /<hs:sec [^>]*>/.exec(this.section)[0], decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>';
    const add = (tag, pool, close) => { if (!pool.xml.length) return; this.header = this.header.replace(new RegExp(`<hh:${tag} itemCnt="\\d+"`), `<hh:${tag} itemCnt="${pool.first + pool.xml.length - (tag === 'borderFills' ? 1 : 0)}"`).replace(`</hh:${close}>`, () => `${pool.xml.join('')}</hh:${close}>`); };
    add('borderFills', this.borders, 'borderFills'); add('charProperties', this.chars, 'charProperties'); add('paraProperties', this.paras, 'paraProperties');
    const faces = this.fonts.map((f, i) => `<hh:font id="${i}" face="${esc(f)}" type="TTF" isEmbedded="0"/>`).join('');
    this.header = this.header.replace(/<hh:fontfaces [\s\S]*?<\/hh:fontfaces>/, () => `<hh:fontfaces itemCnt="7">${['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'].map((l) => `<hh:fontface lang="${l}" fontCnt="${this.fonts.length}">${faces}</hh:fontface>`).join('')}</hh:fontfaces>`)
      .replace(/secCnt="\d+"/, `secCnt="${sections.length}"`);
    const items = sections.map((_, i) => `<opf:item id="section${i}" href="Contents/section${i}.xml" media-type="application/xml"/>`).join('');
    const pics = this.images.map((im, i) => `<opf:item id="image${i + 1}" href="BinData/image${i + 1}.${im.ext}" media-type="image/${im.ext === 'jpg' ? 'jpeg' : im.ext}" isEmbeded="1"/>`).join('');
    const hpf = this.hpf.replace(/<opf:item id="section0"[^>]*>/, () => items + pics).replace(/<opf:itemref idref="section0"[^>]*>/, () => sections.map((_, i) => `<opf:itemref idref="section${i}" linear="yes"/>`).join('')).replace(/(<opf:meta name="(?:creator|lastsaveby|date|CreatedDate|ModifiedDate)" content="text">)[^<]*/g, '$1');
    const put = new Map([['Contents/header.xml', this.header], ['Contents/content.hpf', hpf]]);
    const files = this.files.filter((f) => f.name !== 'Contents/section0.xml').map((f) => (put.has(f.name) ? { ...f, data: enc.encode(put.get(f.name)) } : f)).map((f) => ({ name: f.name, data: f.data, method: f.name === 'mimetype' ? 0 : 8 }));
    sections.forEach((s, i) => files.push({ name: `Contents/section${i}.xml`, data: enc.encode(`${decl}${root}${s}</hs:sec>`), method: 8 }));
    this.images.forEach((im, i) => files.push({ name: `BinData/image${i + 1}.${im.ext}`, data: im.bytes, method: 0 }));
    return writeZip(files.sort((a, b) => (b.name === 'mimetype') - (a.name === 'mimetype')));
  }
}
