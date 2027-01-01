// 사진 보정의 셈
import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAIN, adjust, blur, isPlain, levels } from '../src/edit/photo-ops.js';

const img = (w, h, f) => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([...f(x, y), 255], (y * w + x) * 4); return px; };
test('아무것도 바꾸지 않으면 그대로', () => {
  const a = img(8, 8, (x, y) => [x * 30, y * 30, 90]), b = a.slice();
  assert.ok(isPlain(PLAIN)); assert.deepEqual(adjust(b, 8, 8, PLAIN), a);
});
test('밝기·대비·따뜻하게는 바라는 쪽으로 바뀐다', () => {
  const one = (o, c = [100, 100, 100]) => [...adjust(img(1, 1, () => c), 1, 1, { ...PLAIN, ...o })];
  assert.ok(one({ bright: 50 })[0] > 100); assert.ok(one({ contrast: 50 })[0] < 100); assert.ok(one({ gamma: 50 })[0] > 100);
  const w = one({ warm: 50 }); assert.ok(w[0] > 100 && w[2] < 100);
  assert.deepEqual(one({ tone: 'gray' }, [200, 0, 0]).slice(0, 3), [60, 60, 60]);
  assert.deepEqual(one({ tone: 'negative' }).slice(0, 3), [155, 155, 155]);
  assert.equal(one({ vivid: -100 }, [200, 0, 0])[0], 60);
});
test('밝기 저절로 맞추기는 흐린 그림의 폭을 넓힌다', () => {
  const a = img(20, 20, (x) => { const v = 100 + x * 3; return [v, v, v]; });
  assert.deepEqual(levels(a), [100, 157]);
  adjust(a, 20, 20, { ...PLAIN, auto: true }); assert.equal(a[0], 0); assert.equal(a[19 * 4], 255);
  assert.deepEqual(levels(img(4, 4, () => [9, 9, 9])), [0, 255]);
});
test('흐리게는 경계를 누그러뜨리고 또렷하게는 벌린다. 가장자리에서도 값이 튀지 않는다', () => {
  const edge = () => img(12, 6, (x) => (x < 6 ? [80, 80, 80] : [160, 160, 160])), at = (p, x) => p[(2 * 12 + x) * 4];
  const soft = blur(edge(), 12, 6, 1); assert.ok(at(soft, 5) > 80 && at(soft, 6) < 160); assert.equal(at(soft, 0), 80); assert.equal(at(soft, 11), 160);
  const s = adjust(edge(), 12, 6, { ...PLAIN, sharp: 60 }); assert.ok(at(s, 5) < 80 && at(s, 6) > 160); assert.equal(at(s, 0), 80);
});
