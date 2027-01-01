// 가운데 자료 → 전자책(EPUB 3). 본문은 웹 문서와 같은 것을 쓰고, 화면을 읽어 주는 기기가 따라갈 수 있게 제목·차례·쓰는 말을 적는다
import { writeHtml } from './write-html.js';
import { esc } from './xml.js';
import { writeZip } from '../../tools/zip.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp' };
const NS = 'xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko"';
const plain = (s) => s.replace(/<rt>[\s\S]*?<\/rt>|<sup><a id="r[\s\S]*?<\/sup>|<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** 웹 문서 → 책의 조각 { body, style, heads: [[단계, 표시, 글]], pictures: [[이름, 종류, 바이트]] } */
export function toBook(html) {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1], seen = new Map(), pictures = [], heads = [];
  let body = html.match(/<body>([\s\S]*)<\/body>/)[1];
  // 그림은 책 안의 파일로 뺀다. 같은 그림은 한 번만
  body = body.replace(/src="data:([^;"]+);base64,([^"]*)"/g, (_, mime, b64) => {
    if (!seen.has(b64)) { const name = `images/p${seen.size + 1}.${EXT[mime] || 'bin'}`; seen.set(b64, name); pictures.push([name, mime, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]); }
    return `src="${seen.get(b64)}"`;
  });
  body = body.replace(/<(h[1-6])((?: [^>]*)?)>([\s\S]*?)<\/\1>/g, (all, tag, attr, inner) => {
    const text = plain(inner); if (!text) return all.replaceAll(`<${tag}`, '<p').replaceAll(`</${tag}>`, '</p>');
    const id = `h${heads.length + 1}`; heads.push([+tag[1], id, text]); return `<${tag} id="${id}"${attr}>${inner}</${tag}>`;
  });
  body = body.replace(/<(br|img|col|hr)((?: [^>]*)?)>/g, '<$1$2/>').replace('<ol class="notes">', '<ol class="notes" epub:type="footnotes">');
  // XML에 쓸 수 없는 글자를 뺀다
  body = body.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
  return { body, style, heads, pictures };
}

/** 제목들 → 단계대로 접힌 차례. 글은 이미 XML에 맞게 바꾼 것이다 */
export function tocList(heads) {
  let i = 0;
  const list = () => {
    const level = heads[i][0]; let out = '';
    while (i < heads.length && heads[i][0] >= level) {
      const [, id, text] = heads[i++];
      out += `<li><a href="book.xhtml#${id}">${text}</a>${heads[i]?.[0] > level ? list() : ''}</li>`;
    }
    return `<ol>${out}</ol>`;
  };
  // 2단계로 시작해 1단계가 나오면 그 앞 목록과 나란히 잇는다
  let out = ''; while (i < heads.length) out += list();
  return out.replaceAll('</ol><ol>', '');
}

export async function writeEpub(doc, title = '문서', { now = new Date(), id = crypto.randomUUID() } = {}) {
  const { body, style, heads, pictures } = toBook(new TextDecoder().decode(writeHtml(doc, title)));
  if (pictures.some(([, mime]) => mime === 'image/bmp')) doc.lost?.add('전자책 기기에 따라 보이지 않을 수 있는 BMP 그림');
  const toc = heads.length ? tocList(heads) : `<ol><li><a href="book.xhtml">${esc(title)}</a></li></ol>`, time = `${now.toISOString().slice(0, 19)}Z`;
  const page = (name, extra, inner) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html ${NS}>\n<head>\n<meta charset="utf-8"/>\n<title>${esc(name)}</title>\n${extra}</head>\n<body>\n${inner}\n</body>\n</html>\n`;
  const text = (name, data) => ({ name, data: new TextEncoder().encode(data) });
  return writeZip([
    { ...text('mimetype', 'application/epub+zip'), method: 0 },
    text('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n'),
    text('EPUB/package.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="ko">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:${id}</dc:identifier><dc:title>${esc(title)}</dc:title><dc:language>ko</dc:language>
<meta property="dcterms:modified">${time}</meta>
<meta property="schema:accessMode">textual</meta>${pictures.length ? '<meta property="schema:accessMode">visual</meta>' : ''}<meta property="schema:accessibilityFeature">tableOfContents</meta><meta property="schema:accessibilityHazard">unknown</meta>
</metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="book" href="book.xhtml" media-type="application/xhtml+xml"/><item id="css" href="book.css" media-type="text/css"/>${pictures.map(([n, m], i) => `<item id="p${i + 1}" href="${n}" media-type="${m}"/>`).join('')}</manifest>
<spine><itemref idref="book"/></spine>
</package>
`),
    text('EPUB/nav.xhtml', page('차례', '', `<nav epub:type="toc" id="toc"><h1>차례</h1>${toc}</nav>`)),
    text('EPUB/book.xhtml', page(title, '<link rel="stylesheet" type="text/css" href="book.css"/>\n', body)),
    text('EPUB/book.css', style.replace(/<\\\//g, '</').replace('margin:24pt;', 'margin:0;').replace('background:#fff;color:#000;', '')),
    ...pictures.map(([n, , data]) => ({ name: `EPUB/${n}`, data })),
  ]);
}
