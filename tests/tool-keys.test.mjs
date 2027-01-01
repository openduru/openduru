// 도구 모음의 화살표 이동과, 쪽의 글을 줄로 묶어 읽어 주기
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepFrom, runOf } from '../src/ui/tool-keys.js';
import { linesOf } from '../src/page-say.js';

const b = (id, g = 1) => ({ id, g, tagName: 'BUTTON' }), s = (id, g = 1) => ({ id, g, tagName: 'SELECT' });
test('화살표는 옆 단추로 가고 끝에서 돈다', () => {
  const [x, y, z] = [b('x'), b('y'), b('z')], all = [x, s('고르기'), y, z];
  assert.equal(stepFrom(all, x, 'ArrowRight'), y); assert.equal(stepFrom(all, x, 'ArrowLeft'), z); assert.equal(stepFrom(all, z, 'ArrowRight'), x);
  assert.equal(stepFrom(all, y, 'Home'), x); assert.equal(stepFrom(all, y, 'End'), z); assert.equal(stepFrom(all, all[1], 'ArrowRight'), null);
});
test('Tab이 건너뛰는 것은 같은 묶음에서 이어진 단추뿐이다', () => {
  const all = [b('a'), b('b'), s('c'), b('d'), b('e', 2)], run = (n) => runOf(all, all[n], (x) => x.g).map((x) => x.id).join('');
  assert.equal(run(1), 'ab'); assert.equal(run(3), 'd'); assert.equal(run(4), 'e');
});
test('낱글자를 줄로 묶고 벌어진 곳은 띄운다', () => {
  const c = (t, x, y = 100) => ({ t, x, y, size: 10 });
  assert.deepEqual(linesOf([c('두', 0), c('루', 10), c('문', 25), c('서', 35), c('다', 0, 116), c('음', 10, 116)]), ['두루 문서', '다음']);
  assert.deepEqual(linesOf([c('왼', 0), c('단', 10), c('오', 0, 300), c('위', 200, 100)]), ['왼단', '오', '위']);
  assert.deepEqual(linesOf([]), []);
});
