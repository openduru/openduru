// 선 고르기: 파일에 적히는 번호와 그림이 맞는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { LINE_TYPES, PLAIN_LINES, LINE_WIDTHS, lineArt, lineType, underType } from '../src/ui/line-pick.js';

const strokes = (type, w = 4) => (lineArt(type, w, [0, 0, 100, 0]).match(/<path/g) || []).length;

test('종류 13가지와 없음, 굵기 16가지', () => {
  assert.deepEqual(LINE_TYPES.map(([v]) => v), [...Array(14).keys()]);
  assert.equal(PLAIN_LINES.some(([v]) => v > 11), false);
  assert.equal(LINE_WIDTHS.length, 16);
});
test('겹선은 줄 수만큼 그린다', () => {
  assert.deepEqual([0, 1, 7, 8, 9, 10, 11, 12, 13].map((t) => strokes(t)), [0, 1, 1, 2, 2, 2, 3, 1, 2]);
});
test('밑줄 번호는 테두리 번호보다 하나 작다', () => {
  const values = (html) => [...html.matchAll(/<option value="(\d+)" (selected)?/g)].map((m) => [Number(m[1]), !!m[2]]);
  const under = values(underType('u', '모양', LINE_TYPES, 11));
  assert.equal(under.length, 13);
  assert.deepEqual(under[11], [11, true]);
  assert.match(underType('u', '모양', LINE_TYPES, 11), /selected>물결선</);
  assert.match(lineType('t', '종류', LINE_TYPES, 12), /selected>물결선</);
});
