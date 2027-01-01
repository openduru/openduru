// 명령 찾기: 이름·첫소리·설명으로 찾고, 이름이 앞에서 맞는 것부터 보인다
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const { rank, initials } = await import('../src/ui/command-find.js');
const list = [{ name: '새 번호로 시작', more: '쪽 번호를 새로 매기기', tab: '쪽' }, { name: '쪽 번호 매기기', more: '', tab: '쪽' }, { name: '표', more: '표 만들기 (Ctrl+N, T)', tab: '입력' }, { name: '원고지', more: '원고지 새 문서', tab: '쪽' }];
const names = (q) => rank(list, q).map((c) => c.name);
assert.equal(initials('쪽 번호'), 'ㅉ ㅂㅎ');
assert.deepEqual(names('쪽번호'), ['쪽 번호 매기기', '새 번호로 시작']);
assert.deepEqual(names('ㅂㅎ'), ['새 번호로 시작', '쪽 번호 매기기']);
assert.deepEqual(names('ㅇㄱㅈ'), ['원고지']);
assert.deepEqual(names('ctrl+n'), ['표']);
assert.deepEqual(names('쪽'), ['쪽 번호 매기기', '새 번호로 시작', '원고지']);
assert.equal(names('없는말').length, 0);
assert.equal(names('').length, 4);
console.log('명령 찾기 통과');
