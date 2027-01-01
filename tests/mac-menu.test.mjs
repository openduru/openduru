// 맥 메뉴: 메뉴를 누르면 같은 글쇠를 누르고, 아무도 받지 않으면 입력칸의 기본 동작을 한다. ⌘Q·⌘H는 화면이 받지 않는다
import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.KeyboardEvent = class extends Event { constructor(type, { bubbles, cancelable, composed, ...o }) { super(type, { bubbles, cancelable, composed }); Object.assign(this, o); } };
const ran = [];
globalThis.document = { execCommand: (c) => ran.push(c), body: null };
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'MacIntel' }, configurable: true });
const { menuKey } = await import('../src/mac-menu.js');
const { macMenuKey, isBrowserKey } = await import('../src/ui/keys.js');

test('받은 글쇠는 기본 동작을 하지 않고, 받지 않은 글쇠는 입력칸의 기본 동작을 한다', () => {
  const at = new EventTarget(); let got = null;
  at.addEventListener('keydown', (e) => { got = e; if (e.key === 'z') e.preventDefault(); });
  assert.ok(menuKey('redo', at)); assert.equal(got.key, 'z'); assert.ok(got.metaKey && got.shiftKey); assert.deepEqual(ran, []);
  menuKey('selectAll', at); assert.deepEqual(ran, ['selectAll']);
  menuKey('settings', at); assert.equal(got.key, ','); assert.deepEqual(ran, ['selectAll']);
  assert.equal(menuKey('없는 것', at), false);
});

test('맥에서 ⌘Q·⌘H는 메뉴로 가고 ⌃H·⌘S는 화면이 받는다', () => {
  const k = (code, o = {}) => ({ code, key: code.slice(3).toLowerCase(), metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o });
  assert.ok(macMenuKey(k('KeyQ', { metaKey: true })) && macMenuKey(k('KeyH', { metaKey: true, altKey: true })));
  assert.ok(!macMenuKey(k('KeyH', { ctrlKey: true })) && !macMenuKey(k('KeyS', { metaKey: true })) && !macMenuKey(k('KeyM', { metaKey: true })));
  assert.equal(isBrowserKey(k('KeyQ', { metaKey: true })), false);
  assert.equal(isBrowserKey(k('KeyQ', { ctrlKey: true })), true);
});
