// 인쇄 배치: 범위, 모아 찍기, 소책자 차례, 나눠 찍기, 맞추어 찍기, 머리말 부호
import assert from 'node:assert/strict';
import { DEFAULTS, pickPages, pagesOf, bookletOrder, makeSheets, bestGrid, fillCodes, tiles, holesOf } from '../src/print/sheets.js';
const A4 = { w: 210, h: 297 }, of = (n, s = A4) => Array.from({ length: n }, () => s), o = (x) => ({ ...DEFAULTS, ...x }), near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m || ''} ${a} ≠ ${b}`);
const inside = (sheets) => { for (const s of sheets) for (const c of s.cells) assert.ok(c.x > -0.01 && c.y > -0.01 && c.x + c.w < s.w + 0.01 && c.y + c.h < s.h + 0.01, '종이 밖으로 나감'); };

assert.deepEqual(pickPages('1,3,5-7', 6), [0, 2, 4, 5]); assert.deepEqual(pickPages('2, 1 9 가 4-3', 5), [1, 0, 3, 2]); assert.deepEqual(pickPages('4-', 6), [3, 4, 5]); assert.deepEqual(pickPages('', 6), []);
const at = { page: 2, section: [1, 3], picked: [0, 1] };
assert.deepEqual(['all', 'now', 'upto', 'from', 'section', 'picked'].map((range) => pagesOf(o({ range }), 5, at).join('')), ['01234', '2', '012', '234', '123', '01']);
assert.deepEqual(pagesOf(o({ side: 'even' }), 5), [1, 3]); assert.deepEqual(pagesOf(o({ side: 'odd', reverse: true }), 5), [4, 2, 0]);

assert.deepEqual(bookletOrder([0, 1, 2, 3, 4, 5, 6, 7]), [[7, 0], [1, 6], [5, 2], [3, 4]]); assert.deepEqual(bookletOrder([0, 1, 2, 3, 4]), [[null, 0], [1, null], [null, 2], [3, 4]]);
{ const s = makeSheets([0, 1, 2, 3, 4], of(5), o({ method: 'booklet' })); assert.equal(s.length, 4); assert.deepEqual([s[0].w, s[0].h], [297, 210]); assert.equal(s[0].cells.length, 1); near(s[0].cells[0].x, 148.5); assert.ok(Math.abs(s[3].cells[1].w - 148.5) < 0.05, '두 쪽이 종이 반씩'); inside(s); }
for (const [n, cols, rows, wide] of [[2, 2, 1, true], [3, 3, 1, true], [4, 2, 2, false], [6, 3, 2, true], [8, 4, 2, true], [9, 3, 3, false], [16, 4, 4, false]]) {
  const g = bestGrid(n, A4, A4, 3); assert.deepEqual([g.cols, g.rows, g.sheet.w > g.sheet.h], [cols, rows, wide], `${n}쪽씩`);
  const s = makeSheets([...Array(n + 1).keys()], of(n + 1), o({ method: `n${n}` })); assert.equal(s.length, 2); assert.equal(s[0].cells.length, n); assert.equal(s[1].cells.length, 1); inside(s);
  const [a, b] = s[0].cells; assert.ok(b.x > a.x + a.w || b.y > a.y + a.h, '겹치지 않는다');
}
{ const s = makeSheets([0], of(1, { w: 297, h: 420 }), o({ method: 'split', paper: 'a4', overlap: 0 })); assert.equal(s.length, 2); assert.deepEqual([s[0].w, s[0].h], [297, 210]); near(s[1].cells[0].y, -210); assert.deepEqual(s[1].part, [2, 2]); }
{ const s = makeSheets([0], of(1), o({ method: 'split', paper: 'a4', overlap: 10, scale: 200 })), last = s[s.length - 1].cells[0]; near(s[1].cells[0].x, -(s[0].w - 10)); assert.ok(last.x + last.w <= last.w && last.x + last.w <= s[0].w + 0.01 && last.y + last.h <= s[0].h + 0.01, '끝까지 덮는다'); }
{ const [s] = makeSheets([0], of(1), o({ method: 'fit', paper: 'b5' })); assert.deepEqual([s.w, s.h], [182, 257]); inside([s]); near(Math.max(s.cells[0].w / 182, s.cells[0].h / 257), 1); }
{ const [s] = makeSheets([0], of(1, { w: 297, h: 210 }), o({ method: 'fit', paper: 'a5' })); assert.deepEqual([s.w, s.h], [210, 148]); }
{ const s = makeSheets([1], [A4, { w: 100, h: 150 }], o({ scale: 80 })); assert.deepEqual([s[0].w, s[0].cells[0].w], [100, 80]); }
assert.deepEqual(makeSheets([], [], o({ method: 'booklet' })), []); assert.deepEqual(makeSheets([], [], o({ method: 'n4' })), []);
const date = new Date(2027, 2, 2);
assert.equal(fillCodes('^f · ^P쪽 중 ^p쪽 · ^t', { name: '자람.hwp', pages: [2], count: 9, date }), '자람.hwp · 9쪽 중 3쪽 · 2027년 3월 2일'); assert.equal(fillCodes('^p', { pages: [0, 1, 2] }), '1-3'); assert.equal(fillCodes('^p', { pages: [3, 0] }), '4, 1');
console.log('인쇄 배치 통과');
{ // 바둑판 워터마크: 돌려도 네 귀퉁이까지 덮는다. 바인더 구멍: 종이 가운데를 기준으로 위아래가 같다
  const t = tiles(A4, 60, 30), far = (x, y) => Math.min(...t.map(([a, b]) => Math.hypot(a - x, b - y)));
  for (const deg of [0, 30, 45, 90]) for (const [x, y] of [[0, 0], [210, 0], [0, 297], [210, 297], [105, 148]]) { const r = (deg * Math.PI) / 180, dx = x - 105, dy = y - 148.5; assert.ok(far(105 + dx * Math.cos(r) - dy * Math.sin(r), 148.5 + dx * Math.sin(r) + dy * Math.cos(r)) < 40); }
  assert.deepEqual(holesOf(A4, 'none'), []); assert.deepEqual(holesOf(A4, '2').map((p) => p.y), [108.5, 188.5]); assert.equal(holesOf(A4, '4').length, 4); assert.equal(holesOf({ w: 210, h: 148 }, '4').length, 2);
}
