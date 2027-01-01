// 워드에서 복사한 것과 웹 글(HTML)을 서로 바꾼다. 다른 프로그램과 주고받을 때만 쓰고, 오픈두루 안에서는 엔진의 묶음을 그대로 붙인다.
// 묶음: [JSON 길이 u32][JSON][그림 같은 부분들의 내용]. 짜임은 engines/docx/src/session/clip.rs에 있다.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const IMAGE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' };

// ---------------- 워드 → 웹 글 ----------------
const kid = (el, name) => (el ? [...el.children].find((c) => c.nodeName === name) : null);
const val = (el, name) => kid(el, name)?.getAttribute('w:val') ?? null;
const on = (el, name) => { const k = kid(el, name); return k ? !['0', 'false', 'off', 'none'].includes(k.getAttribute('w:val')) : null; };

function runLook(rpr) {
  const f = kid(rpr, 'w:rFonts'), shade = kid(rpr, 'w:shd')?.getAttribute('w:fill'), out = {
    bold: on(rpr, 'w:b'), italic: on(rpr, 'w:i'), under: on(rpr, 'w:u'), strike: on(rpr, 'w:strike'), size: val(rpr, 'w:sz'), color: val(rpr, 'w:color'), script: val(rpr, 'w:vertAlign'),
    font: f?.getAttribute('w:eastAsia') || f?.getAttribute('w:ascii'), mark: val(rpr, 'w:highlight'), shade: /^[0-9a-f]{6}$/i.test(shade || '') ? `#${shade}` : null,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v != null));
}
function runCss(o) {
  const deco = [o.under && 'underline', o.strike && 'line-through'].filter(Boolean).join(' ');
  return [o.bold && 'font-weight:bold', o.italic && 'font-style:italic', deco && `text-decoration:${deco}`, o.size && `font-size:${Number(o.size) / 2}pt`, /^[0-9a-f]{6}$/i.test(o.color || '') && `color:#${o.color}`,
    o.font && `font-family:'${o.font.replace(/['"\\;]/g, '')}'`, o.mark && o.mark !== 'none' ? `background:${o.mark.replace(/[^a-z]/gi, '')}` : o.shade && `background:${o.shade}`, o.script === 'superscript' && 'vertical-align:super', o.script === 'subscript' && 'vertical-align:sub'].filter(Boolean).join(';');
}

function base64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); }

/** 엔진이 준 묶음 → 웹 글 */
export function toHtml(bin) {
  const n = new DataView(bin.buffer, bin.byteOffset).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(bin.subarray(4, 4 + n))), data = bin.subarray(4 + n);
  const spaces = Object.entries({ ...head.ns }).map(([p, u]) => ` xmlns:${p}="${esc(u)}"`).join('');
  const parse = (xml) => { const d = new DOMParser().parseFromString(`<x${spaces}>${xml}</x>`, 'application/xml'); if (d.querySelector('parsererror')) throw new Error('XML'); return d.documentElement; };
  const styles = new Map(head.styles.map((s) => { try { const el = parse(s.xml).firstElementChild; return [s.id, { base: val(el, 'w:basedOn'), run: runLook(kid(el, 'w:rPr')), align: val(kid(el, 'w:pPr'), 'w:jc') }]; } catch { return [s.id, { run: {} }]; } }));
  const styled = (id, depth = 0) => { const s = styles.get(id); if (!s || depth > 20) return { run: {} }; const b = styled(s.base, depth + 1); return { run: { ...b.run, ...s.run }, align: s.align || b.align }; };
  const image = (d) => {
    const id = d.getElementsByTagName('a:blip')[0]?.getAttribute('r:embed'), part = head.parts[head.rels.find((r) => r.id === id)?.part], ext = part?.name.split('.').pop().toLowerCase();
    if (!IMAGE[ext]) return '';
    const e = d.getElementsByTagName('wp:extent')[0], px = (k) => Math.round(Number(e?.getAttribute(k)) / 9525) || '';
    return `<img src="data:${IMAGE[ext]};base64,${base64(data.subarray(part.at, part.at + part.len))}" width="${px('cx')}" height="${px('cy')}">`;
  };
  const inline = (el, base) => [...el.children].map((c) => {
    if (c.nodeName === 'w:del' || c.nodeName === 'w:pPr') return '';
    if (c.nodeName === 'w:hyperlink') { const t = head.rels.find((r) => r.id === c.getAttribute('r:id'))?.target, body = inline(c, base); return /^(https?|mailto):/i.test(t || '') ? `<a href="${esc(t)}">${body}</a>` : body; }
    if (c.nodeName !== 'w:r') return inline(c, base);
    const pr = kid(c, 'w:rPr'), css = runCss({ ...base, ...styled(val(pr, 'w:rStyle')).run, ...runLook(pr) });
    const body = [...c.children].map((k) => (k.nodeName === 'w:t' ? esc(k.textContent).replace(/ {2,}/g, (m) => '&nbsp;'.repeat(m.length)) : k.nodeName === 'w:tab' ? '&emsp;' : k.nodeName === 'w:br' || k.nodeName === 'w:cr' ? '<br>' : k.nodeName === 'w:noBreakHyphen' ? '\u2011' : k.nodeName === 'w:drawing' ? image(k) : '')).join('');
    return body && css ? `<span style="${esc(css)}">${body}</span>` : body;
  }).join('');
  const para = (p) => {
    const pr = kid(p, 'w:pPr'), s = styled(val(pr, 'w:pStyle')), align = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[val(pr, 'w:jc') || s.align];
    return `<p style="margin:0${align ? `;text-align:${align}` : ''}">${inline(p, s.run) || '<br>'}</p>`;
  };
  const table = (t) => {
    const rows = [...t.children].filter((x) => x.nodeName === 'w:tr').map((tr) => { let at = Number(val(kid(tr, 'w:trPr'), 'w:gridBefore')) || 0; return [...tr.children].flatMap((c) => (c.nodeName === 'w:sdt' ? [...(kid(c, 'w:sdtContent')?.children || [])] : [c])).filter((c) => c.nodeName === 'w:tc').map((el) => { const pr = kid(el, 'w:tcPr'), span = Number(val(pr, 'w:gridSpan')) || 1, m = kid(pr, 'w:vMerge'), c = { el, pr, at, span, more: !!m && m.getAttribute('w:val') !== 'restart' }; at += span; return c; }); });
    const line = (pr, k) => { const b = kid(kid(pr, 'w:tcBorders'), `w:${k}`), v = b?.getAttribute('w:val'); return b && ['nil', 'none'].includes(v) ? 'none' : `${Math.max(1, Math.round((Number(b?.getAttribute('w:sz')) || 4) / 6))}px ${{ double: 'double', dashed: 'dashed', dotted: 'dotted' }[v] || 'solid'} ${/^[0-9a-f]{6}$/i.test(b?.getAttribute('w:color') || '') ? `#${b.getAttribute('w:color')}` : '#000'}`; };
    return `<table style="border-collapse:collapse">${rows.map((r, i) => `<tr>${r.filter((c) => !c.more).map((c) => {
      let down = 1; while (rows[i + down]?.some((x) => x.at === c.at && x.more)) down++;
      const tw = kid(c.pr, 'w:tcW'), wide = tw?.getAttribute('w:type') === 'dxa' ? Number(tw.getAttribute('w:w')) / 20 : 0;
      const fill = kid(c.pr, 'w:shd')?.getAttribute('w:fill'), va = { center: 'middle', bottom: 'bottom' }[val(c.pr, 'w:vAlign')] || 'top';
      return `<td${c.span > 1 ? ` colspan="${c.span}"` : ''}${down > 1 ? ` rowspan="${down}"` : ''} style="${['top', 'left', 'bottom', 'right'].map((k) => `border-${k}:${line(c.pr, k)}`).join(';')}${wide > 0 ? `;width:${wide}pt` : ''};padding:0 5pt;vertical-align:${va}${/^[0-9a-f]{6}$/i.test(fill || '') ? `;background:#${fill}` : ''}">${blocks(c.el)}</td>`;
    }).join('')}</tr>`).join('')}</table>`;
  };
  const blocks = (el) => [...el.children].map((c) => (c.nodeName === 'w:p' ? para(c) : c.nodeName === 'w:tbl' ? table(c) : ['w:sdt', 'w:sdtContent', 'w:ins', 'w:customXml'].includes(c.nodeName) ? blocks(c) : '')).join('');
  const root = parse(head.xml);
  return head.inline ? inline(root, {}) : blocks(root);
}

// ---------------- 웹 글 → 워드 ----------------
const hex = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c || ''); return m && m[4] !== '0' ? [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('').toUpperCase() : null; };
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-.*|-apple-system|BlinkMacSystemFont|inherit|initial)$/i;

/** 다른 프로그램의 웹 글 → { bin: 붙일 묶음, lost: 가져오지 못한 그림 수 }. 붙일 것이 없으면 null */
export async function fromHtml(html) {
  // 바깥 주소에서 아무것도 받지 않게 비운 다음, 스크립트가 돌지 않는 틀에서 모양을 읽는다
  const doc = new DOMParser().parseFromString(html, 'text/html'), safe = (s) => s.replace(/@import[^;]*;?/gi, '').replace(/url\([^)]*\)/gi, 'none');
  doc.querySelectorAll('script, link, meta, base, iframe, object, embed, video, audio, svg, template, noscript, title, form > input[type=hidden]').forEach((x) => x.remove());
  doc.querySelectorAll('style').forEach((x) => { x.textContent = safe(x.textContent); });
  let lost = 0;
  doc.querySelectorAll('*').forEach((x) => {
    for (const a of [...x.attributes]) if (/^(on|srcset$|background$|poster$)/i.test(a.name)) x.removeAttribute(a.name); else if (a.name === 'style') x.setAttribute('style', safe(a.value));
    if (x.nodeName === 'IMG' && !/^data:image\/(png|jpeg|gif|bmp);base64,/i.test(x.getAttribute('src') || '')) { x.remove(); lost++; }
  });
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:640px;height:400px;visibility:hidden;border:0';
  await new Promise((done) => { frame.onload = done; frame.srcdoc = `<!doctype html><html><head><style>body{margin:0;font-size:10pt;color:#000}</style>${doc.head.innerHTML}</head><body>${doc.body.innerHTML}</body></html>`; document.body.append(frame); setTimeout(done, 3000); });
  try { return build(frame.contentDocument.body, frame.contentWindow, lost); } finally { frame.remove(); }
}

function build(body, win, lost) {
  const css = (el) => win.getComputedStyle(el), basic = css(body).fontFamily, rels = [], parts = [], blobs = [], nums = [];
  let size = 0, shape = 1, blocksSeen = false;
  const image = (el) => {
    const m = /^data:(image\/(png|jpeg|gif|bmp));base64,(.*)$/is.exec(el.getAttribute('src')), box = el.getBoundingClientRect();
    if (!m) return '';
    let bytes; try { bytes = Uint8Array.from(atob(m[3].replace(/\s/g, '')), (c) => c.charCodeAt(0)); } catch { lost++; return ''; }
    const id = `rIdH${rels.length + 1}`, ext = m[2].toLowerCase(), z = Math.min(1, 600 / Math.max(1, box.width)), [cx, cy] = [box.width, box.height].map((v) => Math.max(9525, Math.round(v * z * 9525)));
    rels.push({ id, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', part: parts.length });
    parts.push({ name: `word/media/image${parts.length + 1}.${ext}`, kind: ['ext', m[1].toLowerCase()], at: size, len: bytes.length, rels: [] });
    blobs.push(bytes); size += bytes.length; shape++;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${shape}" name="그림 ${shape}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${shape}" name="image"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  };
  const look = (s, c) => {
    const font = s.fontFamily !== basic && s.fontFamily.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '')).find((f) => f && !GENERIC.test(f)), color = hex(s.color), pt = Math.round(parseFloat(s.fontSize) * 0.75 * 2), va = c.script;
    return [font && `<w:rFonts w:ascii="${esc(font)}" w:eastAsia="${esc(font)}" w:hAnsi="${esc(font)}"/>`, Number(s.fontWeight) >= 600 && '<w:b/>', /italic|oblique/.test(s.fontStyle) && '<w:i/>', c.strike && '<w:strike/>', color && color !== '000000' && `<w:color w:val="${color}"/>`,
      pt >= 2 && `<w:sz w:val="${pt}"/><w:szCs w:val="${pt}"/>`, c.under && '<w:u w:val="single"/>', c.mark && `<w:shd w:val="clear" w:color="auto" w:fill="${c.mark}"/>`, va && `<w:vertAlign w:val="${va}"/>`].filter(Boolean).join('');
  };
  /** 블록 하나 안을 문단과 표로 푼다 */
  const flow = (root, cell) => {
    const out = [];
    let runs = [], ppr = '', space = true;
    const flush = (force) => { if (runs.length || force) out.push(`<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${runs.join('')}</w:p>`); runs = []; space = true; };
    const text = (t, el, c) => {
      const s = css(el), pre = /^pre|break-spaces/.test(s.whiteSpace);
      let v = pre ? t.replace(/\r\n?/g, '\n') : t.replace(/[ \t\r\n\f]+/g, ' ');
      if (!pre && space) v = v.replace(/^ /, '');
      if (!v) return;
      space = !pre && v.endsWith(' ');
      const pr = look(s, c), rpr = pr ? `<w:rPr>${pr}</w:rPr>` : '';
      const body = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').split(/(\n|\t)/).map((x) => (x === '\n' ? '<w:br/>' : x === '\t' ? '<w:tab/>' : x && `<w:t xml:space="preserve">${esc(x)}</w:t>`)).join('');
      if (body) runs.push(`<w:r>${rpr}${body}</w:r>`);
    };
    const walk = (el, c) => {
      for (const k of el.childNodes) {
        if (k.nodeType === 3) { text(k.data, el, c); continue; }
        if (k.nodeType !== 1) continue;
        const s = css(k), tag = k.nodeName;
        if (s.display === 'none' || tag === 'STYLE') continue;
        if (tag === 'BR') { runs.push('<w:r><w:br/></w:r>'); space = true; continue; }
        if (tag === 'IMG') { const x = image(k); if (x) { runs.push(x); space = false; } continue; }
        if (tag === 'TABLE' && k.rows.length) { blocksSeen = true; flush(); ppr = ''; out.push(table(k)); continue; }
        const line = s.textDecorationLine, va = s.verticalAlign, bg = hex(s.backgroundColor), n = { ...c, under: c.under || line.includes('underline'), strike: c.strike || line.includes('line-through'), script: { super: 'superscript', sub: 'subscript' }[va] || c.script, mark: /^inline/.test(s.display) && bg && bg !== 'FFFFFF' ? bg : c.mark };
        if (/^(inline|contents|ruby)/.test(s.display)) { walk(k, n); continue; }
        blocksSeen = true;
        flush();
        const was = ppr, jc = { center: 'center', '-webkit-center': 'center', right: 'right', end: 'right', '-webkit-right': 'right', justify: 'both' }[s.textAlign], list = k.closest('ul, ol');
        const item = tag === 'LI' && list ? `<w:numPr><w:ilvl w:val="${Math.min(8, depth(list))}"/><w:numId w:val="${number(list)}"/></w:numPr>` : '';
        ppr = `${item}${jc ? `<w:jc w:val="${jc}"/>` : ''}`;
        const before = out.length;
        walk(k, n);
        // 줄만 띄운 문단(<p>&nbsp;</p>, <p><br></p>)은 살린다
        if (runs.length === 1 && runs[0] === '<w:r><w:br/></w:r>') runs = [], flush(true); else flush(/^(P|LI|H[1-6])$/.test(tag) && out.length === before);
        ppr = was;
      }
    };
    walk(root, {});
    flush();
    if (cell && (!out.length || !out[out.length - 1].startsWith('<w:p>'))) out.push('<w:p/>');
    return out;
  };
  const depth = (l) => { let d = 0; for (let p = l.parentElement?.closest('ul, ol'); p; p = p.parentElement?.closest('ul, ol')) d++; return d; };
  const known = new Map();
  const number = (l) => {
    let top = l; for (let p = l.parentElement?.closest('ul, ol'); p; p = p.parentElement?.closest('ul, ol')) top = p;
    if (!known.has(top)) {
      const id = String(known.size + 1), kinds = Array.from({ length: 9 }, (_, i) => (i === 0 ? top : [...top.querySelectorAll('ul, ol')].find((x) => depth(x) === i))?.nodeName || top.nodeName);
      known.set(top, id);
      nums.push({ id, num: `<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`, abs: `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${kinds.map((k, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${k === 'OL' ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${k === 'OL' ? `%${i + 1}.` : ['●', '○', '■'][i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${400 * (i + 1)}" w:hanging="400"/></w:pPr></w:lvl>`).join('')}</w:abstractNum>` });
    }
    return known.get(top);
  };
  const table = (t) => {
    const grid = [], put = (r, c, v) => { (grid[r] ||= [])[c] = v; };
    [...t.rows].forEach((tr, r) => { let c = 0; for (const el of tr.cells) { while (grid[r]?.[c]) c++; const w = Math.min(62, el.colSpan || 1), h = Math.min(el.rowSpan || 1, t.rows.length - r) || 1; for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) put(r + i, c + j, { el, first: i === 0, lead: j === 0, w, h }); c += w; } });
    const cols = Math.min(62, Math.max(...grid.map((r) => r?.length || 0))), left = t.getBoundingClientRect().left, xs = Array(cols + 1).fill(null);
    for (const row of grid) for (let c = 0; c < (row?.length || 0); c++) { const g = row[c]; if (g?.lead) { const b = g.el.getBoundingClientRect(); xs[c] ??= b.left - left; if (c + g.w <= cols) xs[c + g.w] ??= b.right - left; } }
    xs[0] ??= 0; for (let c = 1; c <= cols; c++) xs[c] = Math.max(xs[c - 1] + 8, xs[c] ?? xs[c - 1] + 60);
    const z = Math.min(15, 9000 / (xs[cols] - xs[0])), width = (c, n) => Math.round((xs[Math.min(cols, c + n)] - xs[c]) * z);
    const edge = (s, k, K) => { const st = s[`border${K}Style`], w = parseFloat(s[`border${K}Width`]) || 0; return st === 'none' || st === 'hidden' || !w ? '' : `<w:${k} w:val="${{ double: 'double', dashed: 'dashed', dotted: 'dotted' }[st] || 'single'}" w:sz="${Math.max(2, Math.min(96, Math.round(w * 6)))}" w:space="0" w:color="${hex(s[`border${K}Color`]) || 'auto'}"/>`; };
    const rows = grid.map((row) => {
      const cells = [];
      for (let c = 0; c < cols;) {
        const g = row?.[c];
        if (!g?.lead) { cells.push(`<w:tc><w:tcPr><w:tcW w:w="${width(c, 1)}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`); c++; continue; }
        const s = css(g.el), n = Math.min(g.w, cols - c), b = `${edge(s, 'top', 'Top')}${edge(s, 'left', 'Left')}${edge(s, 'bottom', 'Bottom')}${edge(s, 'right', 'Right')}`, bg = hex(s.backgroundColor), va = { middle: 'center', bottom: 'bottom' }[s.verticalAlign];
        cells.push(`<w:tc><w:tcPr><w:tcW w:w="${width(c, n)}" w:type="dxa"/>${n > 1 ? `<w:gridSpan w:val="${n}"/>` : ''}${g.h > 1 ? (g.first ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>') : ''}${b ? `<w:tcBorders>${b}</w:tcBorders>` : ''}${bg && bg !== 'FFFFFF' ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ''}${va ? `<w:vAlign w:val="${va}"/>` : ''}</w:tcPr>${g.first ? flow(g.el, true).join('') : '<w:p/>'}</w:tc>`);
        c += n;
      }
      return `<w:tr>${cells.join('')}</w:tr>`;
    });
    return `<w:tbl><w:tblPr><w:tblW w:w="${width(0, cols)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${xs.slice(0, cols).map((_, c) => `<w:gridCol w:w="${width(c, 1)}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`;
  };
  const list = flow(body, false);
  if (!list.length) return null;
  // 문단을 나누지 않은 글은 커서가 든 문단에 이어진다
  const inline = !blocksSeen && list.length === 1;
  const xml = inline ? list[0].replace(/^<w:p>(<w:pPr>.*?<\/w:pPr>)?/s, '').replace(/<\/w:p>$/, '') : list.join('');
  const ns = Object.fromEntries([...NS.matchAll(/xmlns:(\w+)="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const head = new TextEncoder().encode(JSON.stringify({ od: 1, from: '', inline, xml, ns, rels, parts, notes: [], styles: [], nums })), bin = new Uint8Array(4 + head.length + size);
  new DataView(bin.buffer).setUint32(0, head.length, true);
  bin.set(head, 4);
  let at = 4 + head.length; for (const b of blobs) { bin.set(b, at); at += b.length; }
  return { bin, lost };
}
