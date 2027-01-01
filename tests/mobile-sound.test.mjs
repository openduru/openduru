// 안드로이드의 소리 재생기(src/mobile/sound.js), 파워포인트 그림의 메모리, 앱이 꺼진 까닭
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('/ui/icons.js') ? { format: 'module', source: 'export const icon = (n) => n;', shortCircuit: true } : next(url, url.endsWith('.json') ? { ...ctx, importAttributes: { type: 'json' } } : ctx)) });
let pass = 0; const ok = async (n, f) => { await f(); pass++; console.log('  통과', n); };
const later = (ms = 0) => new Promise((r) => setTimeout(r, ms));

class El extends EventTarget { attrs = {}; isConnected = true; kids = {}; setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k] ?? null; } hasAttribute(k) { return k in this.attrs; } querySelector(q) { return (this.kids[q] ||= new El()); } querySelectorAll(q) { return [this.querySelector(`${q}0`), this.querySelector(`${q}1`)]; } }
globalThis.document = { createElement: () => new El() }; globalThis.window = globalThis;
const { soundPlayer, clock } = await import('../src/mobile/sound.js'), { hear } = await import('../src/mobile/native.js');
const log = []; let at = 0;
const bridge = { soundLoad: (...a) => log.push(['load', ...a]), soundDo: (w) => log.push([w]), soundSeek: (ms) => { at = ms; log.push(['seek', ms]); }, soundSet: (...a) => log.push(['set', ...a]), soundAt: () => at, unshelve: () => {} };
const el = soundPlayer('노래.m4a', bridge), seen = []; for (const t of ['loadedmetadata', 'play', 'pause', 'ended', 'error']) el.addEventListener(t, () => seen.push(t));
const turn = () => log.findLast((x) => x[0] === 'load')[1];

await ok('시각', () => assert.deepEqual([0, 185_000, 3_723_000].map(clock), ['0:00', '3:05', '1:02:03']));
await ok('앱의 재생기에 맡기고, 준비되면 길이를 안다', async () => { el.src = 'https://x/duru-media/7'; await later(); assert.deepEqual(log[0].slice(2), ['7', '노래.m4a', false]); hear.sound({ turn: turn(), what: 'ready', length: 200_000 }); assert.equal(el.duration, 200); assert.deepEqual(seen, ['loadedmetadata']); });
await ok('재생과 멈춤은 앱이 알려 준 대로 보인다(알림창에서 누른 것도)', () => { el.play(); assert.deepEqual(log.at(-1), ['play']); hear.sound({ turn: turn(), what: 'play' }); assert.equal(el.paused, false); at = 5000; hear.sound({ turn: turn(), what: 'pause' }); assert.equal(el.paused, true); assert.equal(el.currentTime, 5); });
await ok('자리 옮기기', () => { el.currentTime = 90; assert.deepEqual(log.at(-1), ['seek', 90_000]); });
await ok('알림창의 앞뒤 단추는 앞뒤 파일로', () => { const go = []; el.onstep = (d) => go.push(d); hear.sound({ turn: turn(), what: 'next' }); hear.sound({ turn: turn(), what: 'prev' }); assert.deepEqual(go, [1, -1]); });
await ok('앞의 파일에서 늦게 온 알림은 듣지 않는다', async () => { const old = turn(); el.src = 'https://x/duru-media/8'; await later(); seen.length = 0; hear.sound({ turn: old, what: 'error' }); assert.deepEqual(seen, []); hear.sound({ turn: turn(), what: 'error' }); assert.deepEqual(seen, ['error']); });

const { SlidesAdapter, sizeOf } = await import('../src/slides/slides-doc.js');
await ok('그림의 크기를 풀지 않고 읽는다', () => {
  assert.deepEqual(sizeOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0x17, 0x70, 0, 0, 0x0f, 0xa0])), { w: 6000, h: 4000 });
  assert.deepEqual(sizeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x0b, 0xd0, 0x0f, 0xc0, 3, 0, 0])), { w: 4032, h: 3024 }); assert.equal(sizeOf(new Uint8Array([1, 2, 3])), null);
});
await ok('사진이 많은 파워포인트: 큰 사진은 줄여 풀고, 오래 안 본 사진부터 버리고, 돌아오면 다시 푼다', async () => {
  const closed = [], opened = []; globalThis.createImageBitmap = async (blob, o) => { const w = o?.resizeWidth || 6000; opened.push(o); return { width: w, height: Math.round((w * 2) / 3), close() { closed.push(1); } }; };
  const g = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => ((t[k] = v), true) }), canvas = () => ({ getContext: () => g });
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0x17, 0x70, 0, 0, 0x0f, 0xa0]);
  const a = new SlidesAdapter(); a.loadFonts = async () => {}; a.limit = { bytes: 64 * 1048576, side: 2048 };
  a.session = { draw: async (i) => ({ width: 960, height: 540, primitives: [{ kind: 'image', assetId: `그림${i}`, x: 0, y: 0, w: 960, h: 540 }] }), media: async () => png };
  for (let i = 0; i < 83; i++) await a.drawTo(i, canvas(), 1);
  assert.equal(opened[0].resizeWidth, 2048); assert.ok(a.artCount * 2048 * 1365 * 4 <= a.limit.bytes, `${a.artCount}장`); assert.equal(closed.length, 83 - a.artCount);
  const n = opened.length; await a.drawTo(82, canvas(), 1); assert.equal(opened.length, n, '방금 본 것은 다시 풀지 않는다'); await a.drawTo(0, canvas(), 1); assert.equal(opened.length, n + 1);
  const pc = new SlidesAdapter(); pc.loadFonts = async () => {}; pc.session = a.session; for (let i = 0; i < 40; i++) await pc.drawTo(i, canvas(), 1); assert.equal(pc.artCount, 40, '컴퓨터에서는 그대로'); assert.equal(opened.at(-1), undefined);
});

const { ended, line } = await import('../src/mobile/trial.js');
await ok('앱이 꺼진 까닭을 나눠 적는다', () => {
  const live = { kind: 'PPTX', sizeMB: 45.1, pages: 83, step: '보는 중', at: 1000 }, say = (exit, gone = '') => line({ at: 0, ...ended(gone, live, exit).trial });
  assert.match(say({ why: 'memory', at: 2000, mb: 900 }), /메모리가 모자라 꺼짐\(보는 중\), 앱 메모리 900MB/); assert.match(say({ why: 'error', at: 2000 }), /오류로 꺼짐/); assert.match(say({ why: 'user', at: 2000 }), /직접 닫음/); assert.match(say({ why: 'update', at: 2000 }), /새 버전을 설치함/); assert.match(say({}, 'memory'), /메모리가 모자라/);
  assert.equal(ended('', live, { why: 'user', at: 2000 }).tell, '', '직접 닫은 것은 알리지 않는다'); assert.ok(ended('', live, { why: 'memory', at: 2000 }).tell);
  assert.equal(ended('', live, { why: 'user', at: 500 }).trial.gone, 'unknown', '그 전의 일은 까닭이 아니다'); assert.equal(ended('', null, { why: 'memory', at: 2000 }), null);
});
console.log(`안드로이드의 소리와 메모리 ${pass}가지 통과`);
process.exit(0);
