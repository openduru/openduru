// 단축키·브라우저 글쇠 차단 시험 (src/ui/keys.js)
// 실행: node tests/keys.test.mjs
import assert from 'node:assert/strict';
import { createKeyHandler, isBrowserKey } from '../src/ui/keys.js';

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ✓', name); };

const ev = (key, { ctrlKey = false, altKey = false, shiftKey = false, metaKey = false, code = '', isComposing = false } = {}) => {
  const e = { key, ctrlKey, altKey, shiftKey, metaKey, code, isComposing, prevented: false, preventDefault() { this.prevented = true; } };
  return e;
};

ok('브라우저 기본 글쇠(F5·Ctrl+R·F3·F7·F11·F12·Alt+←→·Ctrl+J/D/N/T/U 등) 차단', () => {
  const blocked = [
    ev('F5'), ev('r', { ctrlKey: true, code: 'KeyR' }), ev('R', { ctrlKey: true, shiftKey: true, code: 'KeyR' }),
    ev('F5', { ctrlKey: true }), ev('F3'), ev('F7'), ev('F11'), ev('F12'),
    ev('I', { ctrlKey: true, shiftKey: true, code: 'KeyI' }), ev('J', { ctrlKey: true, shiftKey: true, code: 'KeyJ' }),
    ev('ArrowLeft', { altKey: true }), ev('ArrowRight', { altKey: true }), ev('Home', { altKey: true }),
    ev('j', { ctrlKey: true, code: 'KeyJ' }), ev('d', { ctrlKey: true, code: 'KeyD' }),
    ev('n', { ctrlKey: true, code: 'KeyN' }), ev('t', { ctrlKey: true, code: 'KeyT' }),
    ev('u', { ctrlKey: true, code: 'KeyU' }),
  ];
  for (const e of blocked) assert.equal(isBrowserKey(e), true, `차단 대상이어야 함: ${e.key}`);
});

ok('입력칸 기본 글쇠(Ctrl+A·C·V·X·Z·Y)는 막지 않음', () => {
  for (const ch of ['a', 'c', 'v', 'x', 'z', 'y']) {
    const e = ev(ch, { ctrlKey: true, code: `Key${ch.toUpperCase()}` });
    assert.equal(isBrowserKey(e), false, `막으면 안 됨: Ctrl+${ch}`);
  }
});

ok('이어 누르는 글쇠(Ctrl+Q F, Ctrl+G W)는 한글 입력기 Process 글쇠에서도 동작', () => {
  const calls = [];
  const onKey = createKeyHandler({
    act: { find: () => calls.push('find'), zoomWidth: () => calls.push('zoomWidth'), next: (n) => calls.push(`next:${n}`) },
  });
  const e1 = ev('q', { ctrlKey: true, code: 'KeyQ' });
  assert.equal(onKey(e1), true);
  assert.equal(e1.prevented, true);
  const e2 = ev('Process', { code: 'KeyF' });
  assert.equal(onKey(e2), true);
  assert.equal(e2.prevented, true);

  const e3 = ev('g', { ctrlKey: true, code: 'KeyG' });
  assert.equal(onKey(e3), true);
  const e4 = ev('Process', { code: 'KeyW' });
  assert.equal(onKey(e4), true);
  assert.deepEqual(calls, ['find', 'zoomWidth']);
});

ok('이어 누르는 중이 아닐 때 Process 글쇠는 건드리지 않음', () => {
  const calls = [];
  const onKey = createKeyHandler({ act: { find: () => calls.push('find') } });
  const e = ev('Process', { code: 'KeyF' });
  assert.equal(onKey(e), false);
  assert.equal(e.prevented, false);
  assert.deepEqual(calls, []);
});

ok('문서를 고치는 중에도 Ctrl+G·Ctrl+Q는 이어 누르고, Ctrl+K는 편집기에 맡김', () => {
  const calls = [];
  const onKey = createKeyHandler({ act: { outline: () => calls.push('outline') }, isTyping: () => true, isEditing: () => true });
  assert.equal(onKey(ev('k', { ctrlKey: true, code: 'KeyK' })), false);
  assert.equal(onKey(ev('g', { ctrlKey: true, code: 'KeyG' })), true); assert.equal(onKey.waiting(), true);
  assert.equal(onKey(ev('l', { code: 'KeyL' })), true); assert.equal(onKey.waiting(), false);
  assert.deepEqual(calls, ['outline']);
});

ok('PDF 페이지 편집: Ctrl+A·Ctrl+Z·Ctrl+Shift+Z, 입력칸에서는 그대로 둠', () => {
  const did = []; let typing = false;
  const h = createKeyHandler({ isTyping: () => typing, act: { selectAll: () => { did.push('all'); }, undoPages: () => { did.push('undo'); }, redoPages: () => { did.push('redo'); } } });
  const press = () => { h(ev('a', { ctrlKey: true, code: 'KeyA' })); h(ev('ㅋ', { ctrlKey: true, code: 'KeyZ' })); h(ev('Z', { ctrlKey: true, shiftKey: true, code: 'KeyZ' })); };
  press(); assert.deepEqual(did, ['all', 'undo', 'redo']);
  typing = true; press(); assert.equal(did.length, 3);
});

console.log(`단축키 시험 ${pass}개 통과`);
