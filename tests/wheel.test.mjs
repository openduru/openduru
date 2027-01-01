// 휠을 붙잡는 때: 마우스로 그냥 굴리면 놓고, Ctrl이나 터치패드면 붙잡는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { holdCtrlWheel, isPlainMouse } from '../src/ui/wheel.js';

const ev = (type, o) => Object.assign(new Event(type, { cancelable: true }), o);
test('마우스 휠과 터치패드를 가른다', () => {
  assert.equal(isPlainMouse({ wheelDeltaY: -120, wheelDeltaX: 0 }), true); assert.equal(isPlainMouse({ wheelDeltaY: 360, wheelDeltaX: 0 }), true);
  assert.equal(isPlainMouse({ wheelDeltaY: -120, wheelDeltaX: 0, ctrlKey: true }), false); assert.equal(isPlainMouse({ wheelDeltaY: 7, wheelDeltaX: 0 }), false); assert.equal(isPlainMouse({}), false);
  assert.equal(isPlainMouse({ wheelDeltaY: -80, wheelDeltaX: 0 }, 1.5), true); assert.equal(isPlainMouse({ wheelDeltaY: -80, wheelDeltaX: 0 }, 1), false);
});
test('그냥 굴리면 놓고, Ctrl을 누르면 바로 붙잡는다', () => {
  const root = new EventTarget(), box = new EventTarget(); let got = 0; holdCtrlWheel([[box, (e) => { got++; e.preventDefault(); }]], root);
  const roll = (o) => { const a = ev('wheel', o), b = ev('wheel', o); root.dispatchEvent(a); box.dispatchEvent(b); return b.defaultPrevented; };
  assert.equal(roll({ wheelDeltaY: -120, wheelDeltaX: 0 }), false); assert.equal(got, 0);
  root.dispatchEvent(ev('keydown', { key: 'Control', ctrlKey: true })); const z = ev('wheel', { ctrlKey: true, wheelDeltaY: -120, wheelDeltaX: 0 }); box.dispatchEvent(z); assert.equal(z.defaultPrevented, true); assert.equal(got, 1);
  roll({ wheelDeltaY: -120, wheelDeltaX: 0 }); assert.equal(roll({ wheelDeltaY: 5, wheelDeltaX: 0 }), false); assert.equal(roll({ ctrlKey: true, wheelDeltaY: 9, wheelDeltaX: 0 }), true); assert.equal(got, 2);
});
