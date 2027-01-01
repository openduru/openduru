// 커서가 있는 쪽부터 그리기: 쉬지 않고 쳐도 나란히 보이는 쪽이 옛 내용으로 오래 남지 않고, 한 번 친 것은 한 번만 더 그린다.
import assert from 'node:assert/strict';
let now = 0, seq = 0; const jobs = new Map(); // 손으로 돌리는 시계
globalThis.setTimeout = (fn, ms = 0) => { jobs.set(++seq, { fn, at: now + ms }); return seq; };
globalThis.clearTimeout = (id) => { jobs.delete(id); };
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 16);
const run = (ms) => { const end = now + ms; for (;;) { const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; jobs.delete(next[0]); now = next[1].at; next[1].fn(); } now = end; };
let seen; globalThis.IntersectionObserver = class { constructor(fn) { seen = fn; } observe() {} unobserve() {} disconnect() {} };
globalThis.ResizeObserver = class { observe() {} };
const element = (rect) => ({ style: { setProperty() {} }, dataset: {}, classList: { toggle() {} }, addEventListener() {}, appendChild() {}, remove() {}, getBoundingClientRect: () => rect, scrollTop: 0, clientHeight: 800, clientWidth: 1200, offsetTop: rect.top });
const rects = [{ top: 0, bottom: 700 }, { top: 0, bottom: 700 }, { top: 1000, bottom: 1700 }]; let made = 0; // 셋째 쪽은 화면 밖(미리 그려 두는 쪽)
globalThis.document = { createElement: () => element(rects[made++]) }; globalThis.window = { addEventListener() {}, devicePixelRatio: 1 };
const { PageViewer } = await import('../src/viewer.js');

const drawn = [], v = new PageViewer(element({ top: 0, bottom: 800 }), element({ top: 0, bottom: 800 }));
v.open({ vector: true, pageCount: () => 3, pageSize: () => ({ width: 500, height: 700 }), renderPage: async (i) => { drawn.push([i, now]); } });
seen(rects.map((_, i) => ({ isIntersecting: true, target: { dataset: { index: i } } }))); run(1000);
const times = (i) => drawn.filter(([k]) => k === i).map(([, t]) => t);
let pass = 0; const ok = (x, note) => { assert.ok(x, note); pass++; };

drawn.length = 0; let from = now;
v.invalidate(null, [0]); ok(times(0)[0] === from && !times(1).length, '커서가 있는 쪽만 바로');
run(1000); for (const i of [0, 1, 2]) ok(times(i).length === 1, `${i + 1}쪽은 한 번만`);
ok(times(1)[0] - from <= 250, '손을 멈추면 곧');

drawn.length = 0; from = now;
for (let n = 0; n < 30; n++) { v.invalidate(null, [0]); run(100); } // 3초 동안 0.1초마다 친다
ok(times(0).length === 30);
const gaps = [from, ...times(1)].map((t, k, all) => (all[k + 1] ?? now) - t);
ok(Math.max(...gaps) <= 520, `나란히 보이는 쪽이 옛 내용으로 남은 시간 ${Math.max(...gaps)}ms`);
ok(times(1).length <= 8, '칠 때마다 그리지는 않는다'); ok(!times(2).length, '화면 밖 쪽은 손을 멈춘 뒤에');
run(1000); ok(times(2).length === 1); ok(times(1).at(-1) >= from + 2900, '마지막에 친 것까지 보인다');
drawn.length = 0; v.invalidate(null, [0]); v.close(); run(1000); ok(times(1).length === 0, '닫은 문서는 그리지 않는다');
console.log(`viewer-late: ${pass} 통과`); process.exit(0);
