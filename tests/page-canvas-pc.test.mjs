// 크게 확대한 쪽: 캔버스가 메모리 한도를 넘지 않고, 화면에 보이는 곳은 제 배율로 덧그려지는지
import assert from 'node:assert/strict';
let pass = 0; const ok = async (n, f) => { await f(); pass++; console.log('  통과', n); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
class El extends EventTarget {
  children = []; dataset = {}; style = { setProperty() {}, cssText: '' }; className = ''; attrs = {}; hidden = false; parentNode = null;
  classList = { set: new Set(), toggle() {}, add() {}, remove() {}, contains: (c) => this.className === c };
  set innerHTML(v) { this.children = []; } append(...a) { for (const x of a) this.appendChild(x); } appendChild(a) { a.parentNode = this; this.children.push(a); return a; } setAttribute() {} setPointerCapture() {}
  after(x) { const p = this.parentNode; x.parentNode = p; p.children.splice(p.children.indexOf(this) + 1, 0, x); } remove() { const p = this.parentNode; if (p) p.children = p.children.filter((c) => c !== this); this.parentNode = null; }
  querySelector(q) { if (q === 'b') return (this.b ||= new El()); return this.children.find((c) => c.tag === 'canvas' && (q === 'canvas' || c.className === 'sharp')) || null; }
  getBoundingClientRect() { return this.rect?.() || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
}
const W = 384, H = 640, A4 = { width: 794, height: 1123 }, box = new El(), pages = new El(); box.clientWidth = W; box.clientHeight = H; box.scrollTop = 0; box.scrollLeft = 0; box.rect = () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H }); box.scrollTo = ({ top = box.scrollTop, left = box.scrollLeft }) => { box.scrollTop = top; box.scrollLeft = left; };
globalThis.window = Object.assign(new EventTarget(), { devicePixelRatio: 3 }); globalThis.innerWidth = W; globalThis.document = { body: new El(), createElement: (tag) => Object.assign(new El(), { tag }) };
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }; globalThis.ResizeObserver = class { observe() {} };
const { PageViewer } = await import('../src/viewer.js'), { capped, CANVAS } = await import('../src/page-canvas.js');

const made = []; // 만든 캔버스의 화소
const adapter = { vector: false, pageCount: () => 1, pageSize: () => A4, baseScale: (i, k) => capped(A4.width, A4.height, k),
  async renderPage(i, el, px) { const c = document.createElement('canvas'), k = this.baseScale(i, px); c.width = Math.ceil(A4.width * k); c.height = Math.ceil(A4.height * k); made.push(c.width * c.height); el.children = []; el.append(c); },
  async drawArea(i, c, k, x, y) { made.push(c.width * c.height); c.drawn = { k, x, y }; } };
const v = new PageViewer(box, pages); v.open(adapter); v.visible = new Set([0]);
const el = v.pageEls[0]; el.rect = () => { const w = A4.width * v.scale, h = A4.height * v.scale; return { left: -box.scrollLeft, top: -box.scrollTop, right: w - box.scrollLeft, bottom: h - box.scrollTop, width: w, height: h }; };
const sharp = () => el.children.find((c) => c.className === 'sharp');

await ok('화면 폭에 맞춘 쪽은 그대로 한 장', async () => { v.setZoom('fit'); await wait(200); assert.equal(sharp(), undefined); });
await ok('500%로 단번에 키워도 캔버스가 한도를 넘지 않고, 보이는 곳은 제 배율로 덧그린다', async () => {
  v.setZoom(5); box.scrollTop = 2000; box.scrollLeft = 1000; await wait(200); assert.ok(Math.max(...made) <= CANVAS.pixels * 1.01, `${Math.max(...made)}`);
  const c = sharp(); assert.ok(c); assert.ok(Math.abs(c.drawn.k - 5 * 3) < 0.01); const { x, y } = c.drawn, k = c.drawn.k / 5; assert.ok(x / k <= 1000 && y / k <= 2000 && (x + c.width) / k >= 1000 + W && (y + c.height) / k >= 2000 + H, '화면을 다 덮는다');
});
await ok('넘기면 그 자리를 다시 덧그리고, 앞의 것은 메모리를 돌려준다', async () => { const old = sharp(); box.scrollTop = 4200; box.dispatchEvent(new Event('scroll')); await wait(200); const c = sharp(); assert.notEqual(c, old); assert.equal(old.width, 0); assert.equal(el.children.filter((x) => x.className === 'sharp').length, 1); });
await ok('빠르게 키우고 줄이기를 되풀이해도 쪽이 비지 않는다', async () => { for (const z of [1, 5, 2, 5, 0.6, 5, 3, 5]) { v.setZoom(z); await wait(10); assert.ok(el.children.some((c) => c.tag === 'canvas' && c.width > 0), `${z}`); } await wait(200); assert.ok(sharp()); v.setZoom('fit'); await wait(200); assert.equal(sharp(), undefined); assert.ok(Math.max(...made) <= CANVAS.pixels * 1.01); });

console.log(`PC에서 크게 확대하기 ${pass}가지 통과`);
process.exit(0);
