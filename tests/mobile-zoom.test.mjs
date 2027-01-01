// 두 손가락 확대와 스크롤: 손을 뗀 순간 문서가 튀지 않는지, 짧은 문서가 가운데에 놓이는지. 브라우저의 자리 잡기를 흉내 낸 가짜 화면으로 잰다.
import assert from 'node:assert/strict';

let pass = 0; const ok = (name, fn) => { fn(); pass++; console.log('  통과', name); };
const px = (v) => parseFloat(v) || 0;
class El extends EventTarget {
  children = []; dataset = {}; className = ''; style = { setProperty() {} }; marks = new Set(); classList = { toggle: (k, on) => { if (on) this.marks.add(k); else this.marks.delete(k); }, add() {}, remove() {}, contains: (k) => this.marks.has(k) };
  set innerHTML(v) { if (this === pages) this.children = []; } get innerHTML() { return ''; }
  append(...a) { this.children.push(...a); } appendChild(a) { this.children.push(a); return a; } setAttribute() {} contains() { return true; } closest() { return null; } remove() {}
  get offsetTop() { return at(this).top; } get offsetWidth() { return px(this.style.width); }
  getBoundingClientRect() { return rect(this); }
}
// #viewer는 폭 W, 높이 H이고 위에 56px의 막대가 있다. #pages는 쪽을 세로로 쌓고, 화면보다 작으면 가운데에 놓는다
let W = 412, H = 700; const TOP = 56, PAD = { x: 7, y: 10 }, GAP = 10;
const pages = new El(), box = new El();
const size = () => { const h = pages.children.reduce((s, e) => s + px(e.style.height), 0) + GAP * (pages.children.length - 1) + 2 * PAD.y, w = Math.max(...pages.children.map((e) => px(e.style.width))) + 2 * PAD.x; return { w: Math.max(W, w), h: Math.max(H, h), body: h }; };
function at(e) { const s = size(); let y = (s.h - s.body) / 2 + PAD.y; for (const c of pages.children) { if (c === e) break; y += px(c.style.height) + GAP; } return { top: y, left: (s.w - px(e.style.width)) / 2 }; }
let sx = 0, sy = 0;
const clampTo = (v, max) => Math.max(0, Math.min(max, v));
Object.defineProperties(box, {
  clientWidth: { get: () => W }, clientHeight: { get: () => H },
  scrollLeft: { get: () => (sx = clampTo(sx, size().w - W)), set: (v) => { sx = clampTo(v, size().w - W); } }, scrollTop: { get: () => (sy = clampTo(sy, size().h - H)), set: (v) => { sy = clampTo(v, size().h - H); } },
});
box.scrollTo = ({ left = box.scrollLeft, top = box.scrollTop }) => { box.scrollLeft = left; box.scrollTop = top; }; box.scrollBy = ({ left = 0, top = 0 }) => box.scrollTo({ left: box.scrollLeft + left, top: box.scrollTop + top });
/** 화면에 보이는 자리. 두 손가락으로 움직이는 동안의 transform까지 셈한다 */
function rect(e) {
  if (e === box) return { left: 0, right: W, top: TOP, bottom: TOP + H, width: W, height: H };
  const s = size(), base = { x: -box.scrollLeft, y: TOP - box.scrollTop }, p = e === pages ? { left: 0, top: 0, w: s.w, h: s.h } : { ...at(e), w: px(e.style.width), h: px(e.style.height) };
  let l = base.x + p.left, t = base.y + p.top, w = p.w, h = p.h;
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(pages.style.transform || '');
  if (m) { const [dx, dy, k] = m.slice(1).map(Number), [ox, oy] = pages.style.transformOrigin.split(' ').map(px), X = base.x + ox, Y = base.y + oy; l = X + (l - X) * k + dx; t = Y + (t - Y) * k + dy; w *= k; h *= k; }
  return { left: l, right: l + w, top: t, bottom: t + h, width: w, height: h };
}
const win = new EventTarget();
Object.assign(globalThis, {
  window: win, innerWidth: W, innerHeight: 860, document: { createElement: () => new El(), body: new El(), elementFromPoint: () => pages },
  IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} }, ResizeObserver: class { observe() {} },
  getComputedStyle: () => ({ paddingLeft: `${PAD.x}px`, paddingRight: `${PAD.x}px`, paddingTop: `${PAD.y}px`, paddingBottom: `${PAD.y}px` }),
});
win.devicePixelRatio = 3;
const { PageViewer } = await import('../src/viewer.js'), { setupTouch } = await import('../src/mobile/touch.js'), { sidePad, least, nearFit, shift } = await import('../src/mobile/zoom.js');
const viewer = new PageViewer(box, pages), A4 = { width: 794, height: 1123 };
viewer.pad = () => sidePad(box); viewer.steady = () => least(viewer);
const open = (n) => { sx = sy = 0; viewer.fit = 'width'; viewer.open({ vector: true, pageCount: () => n, pageSize: () => A4, renderPage: async () => {} }); viewer.setZoom('fit'); viewer.visible = new Set(Array(n).keys()); };
setupTouch({ viewer, editing: () => false, onTap: () => {}, floor: () => least(viewer), onZoom: (z, p) => (nearFit(viewer, z) ? viewer.setZoom('fit', p) : viewer.setZoom(Math.max(least(viewer), z), p)) });
const send = (type, ...pts) => { const e = new Event(type, { cancelable: true }); e.touches = pts.map(([clientX, clientY]) => ({ clientX, clientY })); box.dispatchEvent(e); };
/** 두 손가락: c0에서 벌린 폭 g0 → c1에서 g1. 떼기 직전과 직후의 그 쪽 자리 */
const pinch = (c0, g0, c1, g1, page = 0) => { const two = ([x, y], g) => [[x - g / 2, y], [x + g / 2, y]]; send('touchstart', ...two(c0, g0)); for (let i = 1; i <= 6; i++) send('touchmove', ...two([c0[0] + ((c1[0] - c0[0]) * i) / 6, c0[1] + ((c1[1] - c0[1]) * i) / 6], g0 + ((g1 - g0) * i) / 6)); const e = pages.children[page], before = rect(e); send('touchend'); return [before, rect(e)]; };
const still = ([a, b], by = 2.5) => { for (const k of ['left', 'right', 'top', 'bottom']) assert.ok(Math.abs(a[k] - b[k]) <= by, `${k}: ${a[k].toFixed(1)} → ${b[k].toFixed(1)}`); };
const page = (i = 0) => rect(pages.children[i]);

open(1);
ok('열면 쪽이 화면 폭에 거의 꽉 차고, 한 쪽 문서는 위아래 가운데에 놓여 움직이지 않는다', () => { const r = page(); assert.ok(Math.abs(r.width / W - 0.964) < 0.005); assert.ok(Math.abs(r.top - TOP - (TOP + H - r.bottom)) <= 1); assert.equal(size().h, H); assert.equal(size().w, W); });
ok('한껏 오므리면 폭의 86%에서 멈추고, 손을 떼도 그 자리다', () => { const p = pinch([200, 400], 300, [210, 380], 40); still(p, 1); assert.ok(Math.abs(p[1].width / W - 0.86) < 0.005); assert.ok(Math.abs(p[1].left - (W - p[1].right)) <= 1); });
ok('더 오므려도 더 작아지지 않는다', () => { const p = pinch([200, 400], 300, [200, 400], 60); still(p, 1); assert.ok(Math.abs(p[1].width / W - 0.86) < 0.005); });
ok('폭에 거의 맞으면 폭 맞춤이 된다', () => { pinch([200, 400], 100, [200, 400], 112); assert.equal(viewer.fit, 'width'); });
ok('벌리며 옮겨도 손을 뗄 때 튀지 않는다', () => { still(pinch([120, 300], 100, [200, 420], 260)); still(pinch([200, 420], 100, [40, 200], 150)); });
ok('확대한 쪽의 끝은 여백보다 안쪽으로 들어오지 않는다', () => { still(pinch([200, 400], 200, [400, 750], 203)); assert.ok(page().left <= PAD.x + 1); still(pinch([200, 400], 200, [10, 60], 204)); assert.ok(page().right >= W - PAD.x - 1); });
ok('확대는 500%까지', () => { for (let i = 0; i < 5; i++) still(pinch([200, 400], 60, [200, 400], 300), 4); assert.equal(viewer.scale, 5); });
open(30); box.scrollTop = 9000;
ok('여러 쪽 문서의 가운데에서도 튀지 않는다', () => { const i = viewer.pageEls.findIndex((e) => rect(e).bottom > 300); still(pinch([150, 330], 100, [180, 420], 220, i)); still(pinch([200, 400], 220, [200, 400], 100, i)); still(pinch([200, 400], 300, [200, 400], 100, i)); });
ok('자판이 올라와 높이만 줄면 보던 곳이 그대로다', () => { pinch([200, 400], 100, [200, 400], 180); const y = box.scrollTop; H = 380; win.dispatchEvent(new Event('resize')); assert.equal(box.scrollTop, y); H = 700; win.dispatchEvent(new Event('resize')); assert.equal(box.scrollTop, y); });
ok('돌려도 보던 쪽에 있고, 가장 작은 배율보다 작아지지 않는다', () => { viewer.setZoom('fit'); viewer.goTo(12, false); W = 860; globalThis.innerWidth = 860; globalThis.innerHeight = 412; H = 300; win.dispatchEvent(new Event('resize')); const r = page(12); assert.ok(r.top < TOP + H && r.bottom > TOP); assert.ok(Math.abs(r.width / W - 0.9) < 0.01); });
ok('옮길 만큼의 셈: 작으면 가운데, 크면 끝까지만', () => { assert.equal(shift({ from: 10, to: 90, lo: 0, hi: 100, m: 50, k: 1, d: 30 }), 0); assert.equal(shift({ from: 0, to: 100, lo: 0, hi: 100, m: 0, k: 2, d: 30 }), 0); assert.equal(shift({ from: 0, to: 100, lo: 0, hi: 100, m: 0, k: 2, d: -300 }), -100); });
W = 412; H = 700; globalThis.innerWidth = 412; globalThis.innerHeight = 860;
ok('쪽이 화면보다 좁으면 옆으로 움직이지 않는다', () => {
  assert.equal(shift({ from: 10, to: 90, lo: 0, hi: 100, m: 50, k: 1.2, d: 30, pad: [7, 7], snug: true }), 0); open(3); const snug = () => box.classList.contains('snug');
  assert.ok(snug()); viewer.setZoom(viewer.widthScale * 1.02); assert.ok(snug(), '여백까지 더하면 넘쳐도'); viewer.setZoom(viewer.widthScale * 1.5); assert.ok(!snug());
});
ok('확대하는 동안 손가락이 닿은 그림이 새 그림으로 바뀌어도 끝까지 듣는다(화면이 하얗게 비던 까닭)', () => {
  open(43); viewer.goTo(36, false); const pic = new El(), at = (type, g, on = pic) => { const e = new Event(type, { cancelable: true }); e.touches = g ? [[200 - g / 2, 300], [200 + g / 2, 300]].map(([clientX, clientY]) => ({ clientX, clientY, target: pic })) : []; on.dispatchEvent(e); };
  pic.isConnected = true; at('touchstart', 60, box); pic.isConnected = false; for (let g = 80; g <= 320; g += 60) at('touchmove', g); at('touchend', 0);
  assert.ok(viewer.scale > 2.5); assert.ok(!pages.style.transform, '밀린 채로 남지 않는다'); const r = page(36); assert.ok(r.top < TOP + H && r.bottom > TOP, '보던 쪽이 그대로 화면에 있다');
});
ok('빠르게 여러 번 키우고 줄여도 보던 쪽이 화면에 있다', () => { open(43); viewer.goTo(36, false); viewer.visible = new Set([35, 36, 37]); for (const g of [300, 40, 300, 300, 20, 300, 300]) { pinch([200, 350], 100, [205, 345], g); const near = [35, 36, 37].map(page).some((r) => r.top < TOP + H && r.bottom > TOP && r.left < W && r.right > 0); assert.ok(near && !pages.style.transform, `${g}`); } });
ok('끝을 듣지 못한 확대가 있어도 다음 손가락에서 제자리로', () => { open(1); send('touchstart', [100, 300], [200, 300]); send('touchmove', [50, 300], [300, 300]); assert.ok(pages.style.transform); send('touchstart', [100, 300]); assert.ok(!pages.style.transform); });
for (const [name, w, h] of [['사진 한 장이 한 쪽인 큰 PDF', 4032, 3024], ['세로로 아주 긴 쪽', 800, 9000], ['가장 큰 쪽', 14400, 14400]]) ok(`${name}: 열면 폭에 맞고, 가장 작게 줄이면 폭과 높이가 다 들어온다`, () => {
  sx = sy = 0; viewer.fit = 'width'; viewer.open({ vector: true, pageCount: () => 2, pageSize: () => ({ width: w, height: h }), renderPage: async () => {} }); viewer.setZoom('fit'); viewer.visible = new Set([0]);
  assert.ok(Math.abs(page().width / W - 0.964) < 0.02, `폭 ${page().width}`); for (let i = 0; i < 4; i++) pinch([200, 300], 300, [200, 300], 30); const r = page(); assert.ok(r.width <= W + 1 && r.height <= H + 1, `${r.width.toFixed()}×${r.height.toFixed()}`); assert.ok(r.width > W * 0.8 || r.height > H * 0.8, '더 작아지지는 않는다');
});
console.log(`확대와 스크롤 ${pass}가지 통과`);
process.exit(0);
