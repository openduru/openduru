// 조합을 앱이 먼저 끝낸 뒤 입력기가 같은 글자를 한 번 더 보내면 버리고, 새로 친 글자는 버리지 않는다
import assert from 'node:assert/strict';
import { LateIme, touchHangul } from '../src/ime-late.js';
let t = 0;
const make = () => { t = 0; const l = new LateIme(() => t); l.finished('ㅇ'); return l; };
const key = (code, more = {}) => ({ code, ...more });

let l = make(); assert.ok(l.take('ㅇ')); assert.ok(!l.take('ㅇ'), '한 번만 버린다');
l = make(); assert.ok(l.take('ㅇ', false)); assert.ok(l.take('ㅇ')); assert.ok(!l.waiting, '조합이 끝나면 그만둔다');
l = make(); l.key(key('KeyA', { ctrlKey: true })); l.key(key('Delete')); assert.ok(l.take('ㅇ'), '명령 글쇠를 지나도 기다린다');
l = make(); l.key(key('Delete')); l.key(key('KeyD')); assert.ok(!l.take('ㅇ'), '새로 친 글자는 버리지 않는다');
l = make(); assert.ok(!l.take('아'), '다른 글자는 버리지 않는다');
l = make(); t = 2000; assert.ok(!l.take('ㅇ'), '오래 지나면 기다리지 않는다');
l = make(); l.finished(''); assert.ok(!l.waiting && !l.take(''), '조합한 글자가 없으면 기다리지 않는다');
l = make(); l.key(key('')); assert.ok(!l.waiting, '화면 자판은 새 글자로 본다');

// iOS 화면 자판: 칸의 글을 조합 글자와 그 뒤로 나눈다
for (const [v, comp, rest] of [['ㅎ', 'ㅎ', ''], ['하나', '하나', ''], ['한 ', '한', ' '], ['한\n', '한', '\n'], ['ab', '', 'ab'], ['', '', '']]) assert.deepEqual(touchHangul(v), { comp, rest }, v);
console.log('늦게 온 조합 글자 통과');
