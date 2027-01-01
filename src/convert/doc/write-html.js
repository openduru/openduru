// 가운데 자료 → 웹 문서 한 파일. 그림은 파일 안에 넣어 인터넷이 없어도 보인다
import { Counter } from './numbers.js';
import { esc } from './xml.js';
import { mimeOf } from './model.js';
import { fromScript, toMathml } from './equation.js';
import { artSvg, shapeSvg } from './shapes.js';

const n = (v) => +(v || 0).toFixed(2), css = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== '').map(([k, v]) => `${k}:${v}`).join(';'), attr = (o) => { const s = css(o); return s ? ` style="${esc(s)}"` : ''; };
const SHOWN = new Set(['png', 'jpg', 'gif', 'bmp', 'svg']);
const font = (f) => `'${String(f).replace(/['"\\;<>]/g, '')}'`;
const base64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const line = (b) => (b ? `${n(Math.max(0.5, b.w))}pt ${b.double ? 'double' : b.dash ? 'dashed' : 'solid'} ${b.color}` : null);

/** 문서에서 옮긴 것만 보인다. 앱 밖(브라우저)에서 열리므로, 스크립트와 바깥 연결은 파일 스스로 막는다 */
const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
export function writeHtml(doc, title = '문서') {
  const num = new Counter(), notes = [], classes = new Map(), pics = new Map();
  const cls = (s) => { if (!s) return ''; if (!classes.has(s)) classes.set(s, `c${classes.size}`); return ` class="${classes.get(s)}"`; };
  const charCss = (c) => (!c ? '' : css({ 'font-family': [c.latin, c.font].filter(Boolean).map(font).join(','), 'font-size': `${n(c.sup ? c.size * 0.65 : c.size)}pt`, color: c.color && c.color !== '#000000' ? c.color : null, 'font-weight': c.bold ? 'bold' : null, 'font-style': c.italic ? 'italic' : null, 'text-decoration': [c.under && 'underline', c.strike && 'line-through'].filter(Boolean).join(' '), background: c.shade || null, 'vertical-align': c.sup ? (c.sup > 0 ? 'super' : 'sub') : null, 'letter-spacing': c.spacing ? `${n(Math.max(-0.08, c.spacing / 100))}em` /* 웹에는 장평이 없어 많이 좁히면 글자가 겹친다 */ : null }));
  const image = (im) => {
    if (!SHOWN.has(im.ext)) { doc.lost?.add('웹 문서에서 볼 수 없는 꼴의 그림'); return ''; }
    if (!pics.has(im.bytes)) pics.set(im.bytes, `data:${mimeOf(im.ext)};base64,${base64(im.bytes)}`);
    const c = im.crop, src = pics.get(im.bytes), f = im.float, place = f ? (f.wrap === 'square' ? { float: f.alignX === 'right' ? 'right' : 'left', margin: '0 8pt 4pt 0' } : { display: 'block', margin: f.alignX === 'center' ? '0 auto' : null }) : {};
    if (!c) return `<img src="${src}" alt="${esc(im.alt || '')}"${attr({ width: `${n(im.w)}pt`, height: `${n(im.h)}pt`, ...place })}>`;
    const w = im.w / Math.max(0.01, 1 - c.l - c.r), h = im.h / Math.max(0.01, 1 - c.t - c.b);
    return `<span${attr({ display: 'inline-block', overflow: 'hidden', width: `${n(im.w)}pt`, height: `${n(im.h)}pt`, ...place })}><img src="${src}" alt="${esc(im.alt || '')}"${attr({ width: `${n(w)}pt`, height: `${n(h)}pt`, 'max-width': 'none', margin: `${n(-c.t * h)}pt 0 0 ${n(-c.l * w)}pt` })}></span>`;
  };
  const run = (r) => {
    if (r.image) return image(r.image);
    if (r.draw) return shapeSvg(r.draw, attr(r.draw.float?.wrap === 'square' ? { float: 'left', margin: '0 8pt 4pt 0' } : {}));
    if (r.art) return artSvg(r.art);
    if (r.eq !== undefined) { try { return toMathml(fromScript(r.eq), attr({ 'font-size': `${n(r.char?.size || 10)}pt`, color: r.char?.color && r.char.color !== '#000000' ? r.char.color : null })); } catch { return esc(r.eq); } }
    if (r.memo) { doc.lost?.add('메모'); return ''; }
    if (r.note) { notes.push(r.note); const i = notes.length; return `<sup><a id="r${i}" href="#n${i}">${i}</a></sup>`; }
    if (r.text === undefined) return '';
    let t = esc(r.text).replace(/\t/g, '<span class="tab">\t</span>').replace(/\n/g, '<br>').replace(/ {2,}/g, (s) => '\u00a0'.repeat(s.length - 1) + ' '); if (r.ruby) t = `<ruby>${t}<rt>${esc(r.ruby)}</rt></ruby>`;
    const k = cls(charCss(r.char)), url = r.char?.link; return url && /^(https?:|mailto:|ftp:)/i.test(url) ? `<a href="${esc(url)}"${k}>${t}</a>` : `<span${k}>${t}</span>`;
  };
  const para = (p) => {
    const s = p.shape, l = s.line, mark = num.next(s.list), b = s.borders || {}, tag = s.level >= 0 && s.level < 6 && p.runs.some((r) => r.text?.trim()) ? `h${s.level + 1}` : 'p';
    const style = css({ 'text-align': { center: 'center', right: 'right', justify: 'justify', dist: 'justify' }[s.align] || null, 'margin-left': s.left ? `${n(s.left)}pt` : null, 'margin-right': s.right ? `${n(s.right)}pt` : null, 'text-indent': s.indent ? `${n(s.indent)}pt` : null, 'margin-top': s.before ? `${n(s.before)}pt` : null, 'margin-bottom': s.after ? `${n(s.after)}pt` : null, 'line-height': l?.pt ? `${n(l.pt)}pt` : l?.pct ? n(l.pct / 100) : null, background: s.fill || null, 'border-top': line(b.top), 'border-bottom': line(b.bottom), 'border-left': line(b.left), 'border-right': line(b.right) });
    const first = p.runs.find((r) => r.char)?.char || p.mark;
    return `<${tag}${cls(style)}>${mark ? `<span${cls(charCss(first))}>${esc(mark)} </span>` : ''}${p.runs.map(run).join('') || '<br>'}</${tag}>`;
  };
  const table = (t) => {
    const total = t.widths.reduce((a, b) => a + b, 0), f = t.float, rows = t.heights.map(() => []);
    for (const c of t.cells) {
      const m = c.margin || { l: 5, r: 5, t: 1.4, b: 1.4 }, st = css({ 'border-top': line(c.top), 'border-bottom': line(c.bottom), 'border-left': line(c.left), 'border-right': line(c.right), background: c.fill || null, 'vertical-align': { center: 'middle', bottom: 'bottom' }[c.valign] || 'top', padding: `${n(m.t)}pt ${n(m.r)}pt ${n(m.b)}pt ${n(m.l)}pt`, 'writing-mode': c.vertical ? 'vertical-rl' : null });
      rows[c.row]?.push([c.col, `<td${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${cls(st)}>${flow(c.blocks)}</td>`]);
    }
    const side = t.align === 'center' || f?.alignX === 'center' ? '0 auto' : t.align === 'right' ? '0 0 0 auto' : t.indent ? `0 0 0 ${n(t.indent)}pt` : null;
    const wrap = f?.wrap === 'square' && f.alignX !== 'center' ? ['', ''] : ['<div class="tw">', '</div>']; // 글이 옆으로 흐르는 표는 감싸지 않는다
    return `${wrap[0]}<table${attr({ width: `${n(total)}pt`, margin: side, 'margin-bottom': t.after ? `${n(t.after)}pt` : null, float: f?.wrap === 'square' && f.alignX !== 'center' ? (f.alignX === 'right' ? 'right' : 'left') : null })}><colgroup>${t.widths.map((w) => `<col style="width:${n(w)}pt">`).join('')}</colgroup>${rows.map((r, i) => `<tr style="height:${n(t.heights[i])}pt">${r.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('')}</tr>`).join('\n')}</table>${wrap[1]}`;
  };
  const flow = (blocks) => blocks.map((b) => (b.t === 'p' ? para(b) : table(b))).join('\n');
  const body = doc.sections.map((s) => { const p = s.page, inner = flow(s.blocks); return `<section${attr({ 'max-width': `${n(p.w - p.left - p.right)}pt`, columns: s.cols.n > 1 ? s.cols.n : null, 'column-gap': s.cols.n > 1 ? `${n(s.cols.gap)}pt` : null })}>\n${inner}\n</section>`; }).join('\n');
  let foot = ''; for (let i = 0; i < notes.length; i++) foot += `<li id="n${i + 1}">${flow(notes[i].blocks)} <a href="#r${i + 1}" aria-label="본문으로">↩</a></li>\n`;
  const style = [...classes].map(([s, k]) => `.${k}{${s}}`).join('\n');
  return new TextEncoder().encode(`<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
body{margin:24pt;background:#fff;color:#000;word-break:keep-all;overflow-wrap:anywhere}
section{margin:0 auto 24pt}
p,h1,h2,h3,h4,h5,h6{margin:0;font-weight:normal;font-size:10pt}
table{border-collapse:collapse;table-layout:fixed}
td{overflow-wrap:anywhere}
img{max-width:100%}
.tw{overflow-x:auto}
@media (max-width:600px){
body{margin:12pt;-webkit-text-size-adjust:100%;text-size-adjust:100%}
section{columns:1!important}
p,li{line-height:1.7!important}
table{float:none!important}
img:not([style*="max-width"]){height:auto!important}
}
.tab{white-space:pre;tab-size:4}
.notes{border-top:1px solid #999;font-size:9pt;max-width:480pt;margin:0 auto}
${style.replace(/<\//g, '<\\/')}
</style>
</head>
<body>
${body}
${foot ? `<ol class="notes">\n${foot}</ol>\n` : ''}</body>
</html>
`);
}
