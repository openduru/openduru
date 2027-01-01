// 맞춤법 엔진: 우리가 지은 문장으로 찾기·고치기·잘못 짚기를 잰다. 수치가 이보다 나빠지면 실패한다.
import assert from 'node:assert/strict';
import { load, measure } from '../tools/spell/measure.mjs';

const c = load();
const one = (t, o) => c.check(t, o).map((h) => `${h.word}→${h.alts[0]}`);
// 확실한 것과 의심스러운 것
assert.deepEqual(c.check('몇일 동안 비가 왔다.').map((h) => [h.from, h.to, h.alts[0], h.kind, h.sure]), [[0, 2, '며칠', 'spell', true]]);
assert.deepEqual(one('컨퍼런스를 연다.', { unsure: false }), [], '외래어 표기는 의심이라 빨간 줄이 없다');
assert.deepEqual(one('컨퍼런스를 연다.', { kinds: { loan: false } }), [], '갈래를 끌 수 있다');
// 받침이 달라지면 조사도 함께
assert.deepEqual(one('구렛나루를 길렀다.'), ['구렛나루를→구레나룻을']);
assert.deepEqual(one('학교을 간다. 책를 읽는다.'), ['을→를', '를→을']);
// 다듬은 말은 켤 때만
assert.deepEqual(one('금일 행사는 없습니다.'), []);
assert.deepEqual(one('금일 행사는 없습니다.', { kinds: { refine: true } }), ['금일→오늘']);
// 주소·메일·영문·숫자는 건드리지 않는다
for (const t of ['www.할께.kr', 'gomgom@할께.net', 'https://example.com/몇일', '#할께', 'A4용지', 'ㅋㅋㅋ', '', '123']) assert.deepEqual(one(t), [], t);
// 사람 이름
for (const t of ['김철수, 이영희, 박지훈', '자람이가 도담이와 놀았다.', '엄정희 교수']) assert.deepEqual(c.check(t).filter((h) => h.sure), [], t);
// 내 낱말
c.setUser(['떡볶기']); assert.deepEqual(one('떡볶기를 먹자.'), []); c.setUser([]); assert.equal(one('떡볶기를 먹자.').length, 1);
// 붙은 어절, 자리·때의 말, 겹받침, 이어 적은 말, 받침 ㅆ
for (const [a, b] of [['이사를왔다.', '이사를 왔다'], ['편지를부쳤다.', '편지를 부쳤다'], ['제출시에 확인한다.', '제출 시에'], ['책상위에 있다.', '책상 위에'], ['쓸 적이 업다.', '없'], ['어렵지 안다.', '않'], ['누리집애서 받는다.', '에서'], ['밥이 가튼 맛이다.', '같은'], ['아침에 왓다.', '왔'], ['놓여 잇던 것', '있'], ['집에은 없다.', '는'], ['최소공배수을 구한다.', '를']]) assert.ok(c.check(a).some((h) => h.alts[0] === b), a);
for (const t of ['고양시 공고', '필요시 연락', '방과후 수업', '끈을 잇고 매듭을 잇는다.', '편지 안은 비었다.', '학교까지 안고 갔다.', '아이를 업고 간다.', '햇다래를 땄다.', '재출석을 요구했다.', '연애서를 읽는다.', '한밤중에 깼다.']) assert.deepEqual(one(t), [], t);
// 자리는 언제나 글 안에 있고 겹치지 않는다
for (const t of ['그렇게 하면 안되요. 할수있다! 몇일,몇일', '﻿가\u000b나\uFFFC다 할께']) { let at = 0; for (const h of c.check(t)) { assert.ok(h.from >= at && h.to > h.from && h.to <= t.length); assert.equal(t.slice(h.from, h.to), h.word); at = h.to; } }

const r = measure((t) => c.check(t), () => true), all = Object.values(r.kinds), sum = (k) => all.reduce((n, x) => n + x[k], 0);
console.log(`맞춤법: 지은 문장 ${r.kinds['지은 문장'].hit}/${r.kinds['지은 문장'].n}, 틀리게 만든 문장 ${sum('hit')}/${sum('n')} 찾음, 확실 ${sum('sure')} 가운데 바로 맞음 ${sum('sureRight')}, 맞는 문장 ${r.right}에서 확실로 잘못 짚음 ${r.falseSure}`);
assert.equal(r.falseSure, 0);
assert.ok(r.falseSoft <= 4, `의심으로 잘못 짚음 ${r.falseSoft}`);
assert.ok(sum('sureRight') / sum('sure') >= 0.98);
assert.ok(r.kinds['지은 문장'].hit / r.kinds['지은 문장'].n >= 0.95);
const t0 = performance.now(); for (let i = 0; i < 2000; i++) c.check(`이 문장은 ${i}번째로 빠르기를 재려고 쓴 문장이며 띄어쓰기도 맞게 했습니다.`); assert.ok(performance.now() - t0 < 4000);
console.log('맞춤법 엔진 시험 통과');

// 큰 모드의 모델 묶음(tar) 풀기와, 같은 글을 다시 묻지 않는 창구
{
  const { untar } = await import('../src/spell/worker.js'), { SpellClient } = await import('../src/spell/client.js');
  const b = new Uint8Array(2048), put = (s, at) => { for (let i = 0; i < s.length; i++) b[at + i] = s.charCodeAt(i); };
  put('models/a.bin', 0); put('00000000003\0', 124); put('0', 156); put('abc', 512);
  assert.equal(new TextDecoder().decode(untar(b)['a.bin']), 'abc');
  const asked = [], fake = { postMessage(q) { if (q.op === 'check') asked.push(...q.texts); setTimeout(() => fake.onmessage({ data: { id: q.id, ok: q.op === 'check' ? q.texts.map((t) => [t]) : null } })); }, terminate() {} };
  const c = new SpellClient({ dic: async () => new ArrayBuffer(1), spawn: () => fake });
  assert.deepEqual(await c.check(['가나', '가나', 'abc']), [['가나'], ['가나'], []]);
  await c.check(['가나']); assert.deepEqual(asked, ['가나']);
  await c.setUser(['가나']); await c.check(['가나']); assert.equal(asked.length, 2);
}
