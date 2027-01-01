// 작은 XML 읽개. 브라우저와 Node 어디서나 같게 돈다.
const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unesc = (s) => (s.includes('&') ? s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (a, k) => { if (k[0] !== '#') return NAMED[k] ?? a; const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : Number(k.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }) : s);
export const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 요소 하나. n: 이름(앞말 포함), a: 속성, c: 자식(요소 또는 글) */
export class El {
  constructor(n) { this.n = n; this.a = {}; this.c = []; }
  /** 이름이 같은 첫 자식. 여럿 적으면 차례로 따라 들어간다 */
  kid(...path) { let e = this; for (const n of path) { e = e && e.c.find((x) => x.n === n); } return e || undefined; }
  kids(n) { return this.c.filter((x) => x.n === n); }
  get els() { return this.c.filter((x) => x.n); }
  get text() { return this.c.map((x) => (x.n ? x.text : x)).join(''); }
  /** 안쪽 어디든 이름이 같은 요소 */
  * all(n) { for (const x of this.c) if (x.n) { if (x.n === n) yield x; yield* x.all(n); } }
  find(n) { for (const x of this.all(n)) return x; return undefined; }
  num(k, d = 0) { const v = parseFloat(this.a[k]); return Number.isFinite(v) ? v : d; }
}

export function parseXml(src) {
  const s = typeof src === 'string' ? src : new TextDecoder(src[0] === 0xff && src[1] === 0xfe ? 'utf-16le' : src[0] === 0xfe && src[1] === 0xff ? 'utf-16be' : 'utf-8').decode(src);
  const root = new El(''), stack = [root]; let i = 0;
  while (i < s.length) {
    const o = s.indexOf('<', i), top = stack[stack.length - 1];
    if (o < 0) break;
    if (o > i) top.c.push(unesc(s.slice(i, o)));
    if (s.startsWith('<!--', o)) { i = s.indexOf('-->', o); if (i < 0) break; i += 3; continue; }
    if (s.startsWith('<![CDATA[', o)) { const e = s.indexOf(']]>', o); if (e < 0) break; top.c.push(s.slice(o + 9, e)); i = e + 3; continue; }
    if (s[o + 1] === '?' || s[o + 1] === '!') { i = s.indexOf('>', o); if (i < 0) break; i++; continue; }
    if (s[o + 1] === '/') { i = s.indexOf('>', o); if (i < 0) break; const n = s.slice(o + 2, i).trim(); if (stack.length > 1 && top.n === n) stack.pop(); i++; continue; }
    let e = o + 1; while (e < s.length && !/[\s/>]/.test(s[e])) e++;
    const el = new El(s.slice(o + 1, e)); let shut = false;
    for (;;) {
      while (/\s/.test(s[e])) e++;
      if (e >= s.length || s[e] === '>') break;
      if (s[e] === '/') { shut = true; e++; continue; }
      const q = s.indexOf('=', e); if (q < 0) { e = s.length; break; }
      const k = s.slice(e, q).trim(); let v = q + 1; while (/\s/.test(s[v])) v++;
      const end = s.indexOf(s[v], v + 1); if (end < 0) { e = s.length; break; }
      el.a[k] = unesc(s.slice(v + 1, end)); e = end + 1;
    }
    top.c.push(el); if (!shut) stack.push(el);
    i = e + 1;
  }
  return root.els[0] || root;
}
