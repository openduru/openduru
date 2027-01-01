// 읽던 쪽(src/ui/read-place.js)과 창보다 큰 메뉴를 가려내는 셈(src/ui/menu-fit.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { forgetRead, keepRead, readAt } from '../src/ui/read-place.js';
import { fits } from '../src/ui/menu-fit.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

test('최근 문서에서 열면 읽던 쪽으로 간다. 첫 쪽이나 없어진 쪽이면 처음부터', () => {
  const st = store(); keepRead('D:\\가.hwp', 7, st);
  assert.equal(readAt('d:\\가.hwp', 20, st), 7); assert.equal(readAt('D:\\가.hwp', 7, st), 0, '쪽이 줄었다'); assert.equal(readAt('', 20, st), 0);
  keepRead('D:\\가.hwp', 0, st); assert.equal(readAt('D:\\가.hwp', 20, st), 0);
});
test('최근 문서에서 지우면 읽던 쪽도 지운다. 100개까지만 남긴다', () => {
  const st = store(); for (let i = 0; i < 130; i++) keepRead(`${i}.pdf`, 3, st);
  assert.equal(Object.keys(JSON.parse(st.getItem('openduru.read'))).length, 100);
  const one = Object.keys(JSON.parse(st.getItem('openduru.read')))[0]; forgetRead(one, st); assert.equal(readAt(one, 9, st), 0);
  forgetRead(null, st); assert.equal(st.getItem('openduru.read'), null);
});
test('기록이 깨져 있어도 처음부터 연다', () => { const st = store(); st.setItem('openduru.read', '{깨짐'); assert.equal(readAt('a', 9, st), 0); keepRead('a', 2, st); assert.equal(readAt('a', 9, st), 2); });
test('메뉴가 창보다 크거나 아랫메뉴가 안 들어가면 창 밖에 연다', () => {
  const items = Array.from({ length: 10 }, (_, i) => [`${i}`, `${i}`]), r = { width: 200, height: 300 };
  assert.equal(fits(items, r, 800, 600), true); assert.equal(fits(items, r, 800, 250), false);
  const deep = [...items.slice(1), ['x', 'x', '', '', false, Array.from({ length: 30 }, () => ['a', 'a'])]]; assert.equal(fits(deep, r, 800, 600), false, '아랫메뉴가 길다'); assert.equal(fits(deep, r, 800, 1000), true);
});
