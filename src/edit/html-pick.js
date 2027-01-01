// 웹이나 다른 프로그램에서 복사한 글(HTML)에서 고른 서식만 남긴다. 화면(DOM)에서만 쓴다.

/** 골라 붙이기 창의 항목. 켠 것만 가져온다 */
export const PARTS = [['font', '글꼴'], ['size', '글자 크기'], ['color', '글자 색과 배경'], ['strong', '굵게·기울임·밑줄'], ['para', '문단 모양'], ['table', '표'], ['image', '그림'], ['link', '링크']];
const STYLES = { font: ['font-family', 'font'], size: ['font-size', 'font'], color: ['color', 'background', 'background-color'], strong: ['font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'font'], para: ['text-align', 'line-height', 'text-indent', 'margin', 'margin-left', 'margin-right', 'margin-top', 'margin-bottom', 'padding', 'padding-left'] };
const TAGS = { strong: 'b,strong,i,em,u,s,strike,del,ins', image: 'img,picture,svg,figure > canvas', link: 'a' };
const BLOCK = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|SECTION|ARTICLE|CENTER|TD|TH)$/;

const open = (el) => { el.replaceWith(...el.childNodes); };
/** want: { font: true, … } 가운데 거짓인 것의 서식을 뺀 HTML */
export function pickHtml(html, want) {
  const doc = new DOMParser().parseFromString(html, 'text/html'), b = doc.body, off = (k) => !want[k];
  for (const el of b.querySelectorAll('script,style,meta,link,noscript')) el.remove();
  if (off('image')) for (const el of b.querySelectorAll(TAGS.image)) el.remove();
  // 표를 글로: 한 줄은 한 문단, 칸 사이는 탭. 안쪽 표부터 푼다
  if (off('table')) for (const t of [...b.querySelectorAll('table')].reverse()) {
    const rows = [...t.rows].map((r) => { const p = doc.createElement('p'); [...r.cells].forEach((c, i) => { if (i) p.append('\t'); for (const x of c.querySelectorAll('br')) x.replaceWith(' '); for (const x of [...c.querySelectorAll('*')].filter((e) => BLOCK.test(e.tagName))) { if (x.previousSibling) x.before(' '); open(x); } p.append(...c.childNodes); }); return p; });
    const cap = t.caption && doc.createElement('p'); if (cap) { cap.append(...t.caption.childNodes); rows.unshift(cap); }
    t.replaceWith(...rows);
  }
  if (off('strong')) for (const el of b.querySelectorAll(TAGS.strong)) open(el);
  if (off('link')) for (const el of b.querySelectorAll(TAGS.link)) { const s = doc.createElement('span'); s.append(...el.childNodes); el.replaceWith(s); }
  // 제목은 글자 크기와 굵기를 품은 태그라, 둘을 모두 빼면 보통 문단으로
  if (off('size') && off('strong')) for (const el of b.querySelectorAll('h1,h2,h3,h4,h5,h6')) { const p = doc.createElement('p'); p.style.cssText = el.style.cssText; p.append(...el.childNodes); el.replaceWith(p); }
  for (const el of b.querySelectorAll('*')) {
    for (const [k, names] of Object.entries(STYLES)) if (off(k)) for (const n of names) if (n !== 'font') el.style.removeProperty(n);
    if (el.tagName === 'FONT') { if (off('font')) el.removeAttribute('face'); if (off('size')) el.removeAttribute('size'); if (off('color')) el.removeAttribute('color'); }
    if (off('color')) { el.removeAttribute('bgcolor'); el.removeAttribute('text'); }
    if (off('para')) el.removeAttribute('align');
    if (!el.getAttribute('style')) el.removeAttribute('style');
  }
  return b.innerHTML;
}
