// 매크로의 걸음을 적고 읽기. 여기 적힌 말 말고는 할 수 있는 일이 없어야 한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { add, flow, keyName, keyOf, read, write } from '../src/edit/macro.js';

test('적은 것을 그대로 읽는다', () => {
  const s = [{ t: 'text', v: ' 안녕\n하세요\\n ' }, { t: 'loop', v: 3 }, { t: 'key', v: 'Ctrl+Shift+L' }, { t: 'cmd', v: 'bold' }, { t: 'end' }, { t: 'form', v: { a: 1, b: '가;나' } }, { t: 'form', v: null }, { t: 'color', v: '#ff0000' }, { t: 'box', id: 'fb-size', v: '12' }, { t: 'pick', v: '표 나누기' }];
  const r = read(write(s));
  assert.equal(r.bad, null); assert.deepEqual(r.steps, s);
  assert.equal([...flow(r.steps)].length, 12);
});
test('모르는 말과 짝이 안 맞는 되풀이는 돌리지 않는다', () => {
  for (const [t, n] of [['파일 a.txt', 1], ['글 가\nfetch("x")', 2], ['되풀이 2\n글 가', 1], ['끝', 1], ['되풀이 5000\n끝', 1], ['글쇠 없는글쇠', 1], ['도구 ../x', 1], ['창 [1]', 1], ['constructor x', 1]]) { const r = read(t); assert.equal(r.bad?.[0], n, t); assert.equal(r.steps.length, 0); }
});
test('걸음이 끝없이 늘지 않는다', () => {
  const r = read('되풀이 1000\n되풀이 1000\n글 가\n끝\n끝');
  assert.throws(() => [...flow(r.steps)]);
});
test('글쇠 이름을 오간다', () => {
  for (const e of [{ code: 'KeyB', ctrlKey: true }, { code: 'ArrowLeft', shiftKey: true }, { code: 'F8' }, { code: 'Digit3', altKey: true, shiftKey: true }, { code: 'BracketRight', ctrlKey: true }]) { const k = keyOf(keyName(e)); assert.equal(k.code, e.code); assert.equal(k.ctrlKey, !!e.ctrlKey); assert.equal(k.shiftKey, !!e.shiftKey); assert.equal(k.altKey, !!e.altKey); }
  assert.equal(keyName({ code: 'ShiftLeft', shiftKey: true }), '');
});
test('이어 친 글은 한 걸음으로 모은다', () => {
  const s = []; for (const c of '가나') add(s, { t: 'text', v: c }); add(s, { t: 'key', v: 'Enter' }); add(s, { t: 'text', v: '다' });
  assert.deepEqual(s.map((x) => x.v), ['가나', 'Enter', '다']);
});
