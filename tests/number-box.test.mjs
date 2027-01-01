// 숫자 칸: 한 칸 움직인 값과 칸을 만드는 HTML
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepped, numberInner, allSpin } from '../src/ui/number-box.js';

test('한 칸씩 움직이고 범위를 넘지 않는다', () => {
  assert.equal(stepped(10, 1), 11);
  assert.equal(stepped(10.5, 1), 11.5);
  assert.equal(stepped(0.1, 1, { by: 0.2 }), 0.3);
  assert.equal(stepped(500, 1, { by: 10, max: 500 }), 500);
  assert.equal(stepped(55, -1, { by: 10, min: 50 }), 50);
});
test('빈 칸에서 시작하면 0이나 가장 작은 값부터', () => {
  assert.equal(stepped(NaN, 1), 1);
  assert.equal(stepped(NaN, 1, { min: 5 }), 6);
});
test('목록이 있는 칸에는 값이 모두 들어간다', () => {
  const h = numberInner({ id: 'x', min: 1 }, { unit: 'pt', list: [8, 10, 12] });
  assert.match(h, /data-list="8,10,12"/); assert.match(h, /<em>pt<\/em>/); assert.match(h, /nb-open/);
  assert.doesNotMatch(numberInner({ id: 'x' }), /nb-open/);
});
test("'모두' 단추는 칸 이름을 안다", () => assert.match(allSpin(['a', 'b']), /data-names="a,b"/));
