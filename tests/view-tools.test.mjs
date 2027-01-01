// 보기 탭의 셈: 격자에 맞추기, 개체 줄 맞추기, 명도 대비, 저장된 설정 읽기
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const { toGrid, lineUp, contrast, viewOf } = await import('../src/ui/view-tools.js');

assert.equal(toGrid(23, 0, 10, 'snap', 0), 20); assert.equal(toGrid(23, 5, 10, 'snap', 0), 25); assert.equal(toGrid(3, 5, 10, 'snap', 0), 5);
assert.equal(toGrid(23, 0, 10, 'magnet', 2), 23); assert.equal(toGrid(21.5, 0, 10, 'magnet', 2), 20); assert.equal(toGrid(21, 0, 10, 'free', 5), 21);

const box = { x: 100, y: 48, w: 40, h: 20 }, other = { x: 200, y: 50, w: 60, h: 20 };
let r = lineUp(box, [other], {}, 5, true);
assert.equal(r.y, 50); assert.equal(r.x, 100); assert.deepEqual(r.on.y, [50, 60, 70]); assert.deepEqual(r.on.x, []);
r = lineUp(box, [other], {}, 5, false); assert.equal(r.y, 48); assert.deepEqual(r.on.y, []); // 자석을 끄면 자리는 그대로
r = lineUp({ ...box, x: 297 }, [], { x: [320] }, 5, true); assert.equal(r.x, 300); assert.deepEqual(r.on.x, [320]); // 가운데가 줄에 맞는다
r = lineUp(box, [{ x: 0, y: 51, w: 5, h: 100 }, { x: 0, y: 47, w: 5, h: 100 }], {}, 5, true); assert.equal(r.y, 47, '가까운 쪽으로');

assert.equal(Math.round(contrast('#000000', '#ffffff')), 21); assert.equal(contrast('#123456', '#123456'), 1);
const v = viewOf({ grid: { w: 10 }, color: 'gray' }); assert.equal(v.grid.w, 10); assert.equal(v.grid.h, 5); assert.equal(v.color, 'gray'); assert.equal(v.memo.on, true); assert.equal(viewOf().color, 'color');
console.log('보기 도구 통과');
