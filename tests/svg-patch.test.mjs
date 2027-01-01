// 쪽 그림을 조각만 바꾸기: 결과는 통째로 갈아 끼운 것과 같고, 같은 사진의 <image>는 그 요소 그대로 남는다.
import assert from 'node:assert/strict';
import { patch } from '../src/svg-patch.js';
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; }, same = (a, b, note) => { assert.equal(a, b, note); pass++; };

// 시험에 쓸 만큼만 만든 DOM
const SPACE = { xlink: 'http://www.w3.org/1999/xlink', xml: 'http://www.w3.org/XML/1998/namespace' }, spaced = [];
class Node {
  parentNode = null; childNodes = [];
  get nextSibling() { const l = this.parentNode?.childNodes; return l ? l[l.indexOf(this) + 1] || null : null; }
  remove() { const l = this.parentNode?.childNodes; if (l) l.splice(l.indexOf(this), 1); this.parentNode = null; }
  insertBefore(n, ref) { n.moves = (n.moves || 0) + (n.parentNode === this ? 1 : 0); n.remove(); const at = ref ? this.childNodes.indexOf(ref) : this.childNodes.length; assert.ok(at >= 0, '자리 표시가 이 부모의 것이다'); this.childNodes.splice(at, 0, n); n.parentNode = this; return n; }
  isEqualNode(o) { return String(this) === String(o); }
}
class Text extends Node { nodeType = 3; nodeName = '#text'; constructor(t) { super(); this.data = t; } toString() { return this.data; } }
class Element extends Node {
  nodeType = 1; attrs = new Map(); constructor(name) { super(); this.nodeName = name; }
  getAttributeNames() { return [...this.attrs.keys()]; } hasAttribute(k) { return this.attrs.has(k); } getAttribute(k) { return this.attrs.get(k) ?? null; } setAttribute(k, v) { this.attrs.set(k, v); } get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value, namespaceURI: SPACE[name.split(':')[0]] || null })); } setAttributeNS(ns, k, v) { this.attrs.set(k, v); spaced.push([ns, k]); } removeAttribute(k) { this.attrs.delete(k); }
  querySelectorAll(name) { return this.childNodes.flatMap((n) => (n.nodeType === 1 ? [...(n.nodeName === name ? [n] : []), ...n.querySelectorAll(name)] : [])); }
  toString() { return `<${this.nodeName}${[...this.attrs].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => ` ${k}="${v}"`).join('')}>${this.childNodes.join('')}</${this.nodeName}>`; }
}
function parse(xml) {
  const top = new Element('top'); let at = top;
  for (const m of xml.matchAll(/<\/(\w+)>|<(\w+)((?:\s[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    if (m[1]) at = at.parentNode;
    else if (m[2]) { const e = new Element(m[2]); for (const a of m[3].matchAll(/([\w:-]+)="([^"]*)"/g)) e.attrs.set(a[1], a[2]); at.insertBefore(e, null); if (!m[4]) at = e; } else at.insertBefore(new Text(m[5]), null);
  }
  return top.childNodes[0];
}
/** before를 after로 고친다 → 그대로 남은 사진 요소의 수 */
function turn(before, after, note) {
  const a = parse(before), had = a.querySelectorAll('image'), hrefs = had.map((n) => n.getAttribute('href'));
  patch(a, parse(after)); same(String(a), String(parse(after)), note);
  const now = a.querySelectorAll('image'); for (const n of now) if (had.includes(n)) assert.equal(n.getAttribute('href'), hrefs[had.indexOf(n)], '남은 요소는 같은 사진이다');
  return now.filter((n) => had.includes(n) && !n.moves).length;
}
const text = (s, y) => [...s].map((c, i) => `<text x="${i * 10}" y="${y}">${c}</text>\n`).join(''), pic = (k, y, more = '') => `<image href="blob:${k}" x="1" y="${y}" width="50" height="50"${more}/>\n`;
const page = (body, id = 3) => `<svg width="100" height="200">\n<defs><clipPath id="c-${id}"><rect width="5" height="5"/></clipPath></defs>\n<g clip-path="url(#c-${id})">\n${body}</g>\n<line x1="0" x2="9"/></svg>`;

const base = page(text('가나다', 10) + pic('a', 20) + text('라마', 80) + pic('b', 90));
same(turn(base, base, '같은 그림'), 2);
same(turn(base, page(text('가하나다', 10) + pic('a', 20) + text('라마', 80) + pic('b', 90), 4), '글자를 넣음'), 2, '사진은 그대로');
same(turn(base, page(text('가', 10) + pic('a', 34) + text('라마바', 94) + pic('b', 104)), '사진이 밀림'), 2, '자리만 바뀐다');
same(turn(base, page(text('가나다', 10) + pic('b', 20) + text('라마', 80)), '앞 사진을 지움'), 1);
same(turn(base, page(text('가나다', 10) + pic('a', 20) + pic('새', 50) + text('라마', 80) + pic('b', 90)), '사진을 넣음'), 2);
same(turn(base, page(text('가나다', 10) + pic('다른', 20) + text('라마', 80) + pic('b', 90)), '사진을 바꿈'), 1);
same(turn(page(pic('a', 1) + pic('a', 2)), page(pic('a', 1) + text('가', 3) + pic('a', 9)), '같은 사진 두 번'), 2);
const boxed = (y, w) => `<g filter="f"><svg x="0" y="${y}" viewBox="0 0 ${w} 9">${pic('a', 0)}</svg></g>\n`;
same(turn(page(text('가', 1) + boxed(5, 7)), page(text('가나', 1) + boxed(9, 8)), '자른 사진과 효과'), 1);
same(turn(page(''), page(text('가', 1) + pic('a', 2)), '빈 쪽에서'), 0);
same(turn(base, page(''), '모두 지움'), 0);
same(turn('<svg><text>가</text></svg>', '<svg width="3"><g><text>나</text></g><path d="M0"/></svg>', '모양이 다름'), 0);
// 아무렇게나 섞어도 결과는 늘 같다
let seed = 7; const pick = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const any = (depth = 0) => Array.from({ length: pick(6) }, () => [() => text('가나다라'.slice(pick(4)), pick(9)), () => pic('abc'[pick(3)], pick(4)), () => (depth < 3 ? `<g id="${pick(3)}">${any(depth + 1)}</g>` : ''), () => `<path d="M${pick(5)}"/>`][pick(4)]()).join('');
for (let n = 0; n < 400; n++) turn(page(any(), pick(3)), page(any(), pick(3)), `섞기 ${n}`);
ok(pass > 400);
turn(page(pic('a', 20)), page(pic('a', 20, ' xlink:href="blob:a"')), '이름 공간이 있는 속성');
ok(spaced.length === 1 && spaced[0][0] === SPACE.xlink, 'xlink:href는 제 이름 공간으로 옮긴다');
console.log(`svg-patch: ${pass} 통과`);
