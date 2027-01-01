// 문제 알리기에 담는 글: 오류가 난 자리만 적고, 파일 이름과 내용은 담지 않는다. 맥의 단축키 표시도 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addTrouble, placesOf, troubleText, troubles } from '../src/ui/trouble.js';
import { isMac, keyText, macKeys } from '../src/ui/key-text.js';

test('자리는 함수와 파일, 줄만 남긴다', () => {
  const s = 'TypeError: 자람초 가정통신문.hwpx를 읽지 못함\n    at open (https://tauri.localhost/assets/main-a1.js?x=1:10:20)\n    at async Object.run (http://127.0.0.1:5321/src/main.js:7:3)\n    at C:\\Users\\jaram\\비밀.js:1:1\n    at https://x.y/assets/b.js:3:4';
  assert.deepEqual(placesOf(s), ['open main-a1.js:10:20', 'Object.run main.js:7:3', 'b.js:3:4']);
  assert.deepEqual(placesOf('go@https://h/assets/c.js:5:6'), ['go c.js:5:6']); assert.deepEqual(placesOf(undefined), []);
});
test('오류의 글은 담지 않고, 같은 오류는 센다', () => {
  const e = new Error('도담이의 성적표.xlsx'); e.stack = 'Error: 도담이의 성적표.xlsx\n    at f (https://h/a.js:1:2)'; addTrouble(e, 'sheet'); addTrouble(e, 'sheet');
  const odd = new Error('x'); odd.name = '도담 파일'; addTrouble(odd); const t = troubleText(['버전 0.6.8', ''], '0.6.8 1798700000 C:\\Users\\jaram\\src\\lib.rs:12:5\n');
  assert.equal(troubles().length, 2); assert.match(t, /sheet · Error \(2번\) · f a\.js:1:2/); assert.match(t, /0\.6\.8 · lib\.rs:12/); assert.doesNotMatch(t, /도담|성적표|jaram/);
  for (let i = 0; i < 30; i++) addTrouble({ name: 'Error', stack: `at https://h/z.js:${i}:1` }); assert.equal(troubles().length, 12, '많아도 열둘까지만');
});
test('맥의 단축키 표시', () => {
  assert.equal(macKeys('되돌리기 (Ctrl+Z) · Ctrl+Shift+Z · Alt+Shift+N'), '되돌리기 (⌘Z) · ⇧⌘Z · ⌥⇧N'); assert.equal(macKeys('A + B'), 'A + B'); assert.equal(keyText('Ctrl+S'), isMac ? '⌘S' : 'Ctrl+S', '맥에서는 ⌘, 아니면 그대로'); // 시험을 도는 컴퓨터가 맥이어도 맞게
});
