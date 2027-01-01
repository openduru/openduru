// 공문서 살피기: 날짜·시각·금액, 항목 차례, 붙임과 끝
import assert from 'node:assert/strict';
import { hangulMoney, marker, official } from '../src/spell/official.js';

const fix = (...texts) => official(texts).flatMap((l, i) => l.map((h) => { assert.equal(texts[i].slice(h.from, h.to), h.word); assert.ok(!h.sure && h.kind === 'official' && h.why); return `${h.word}→${h.alts[0]}`; }));
// 날짜
assert.deepEqual(fix('2026년 3월 5일에 연다.'), ['2026년 3월 5일→2026. 3. 5.']);
assert.deepEqual(fix('3월 5일부터 10일간'), ['3월 5일→3. 5.']);
assert.deepEqual(fix('일시: 2026.3.5 / 2026. 3. 5'), ['2026.3.5→2026. 3. 5.', '2026. 3. 5→2026. 3. 5.']);
for (const t of ['2026. 3. 5.(목)', '1.2.3.4 주소', '2026년 계획', '버전 2026.3']) assert.deepEqual(fix(t), [], t);
// 시각
assert.deepEqual(fix('오후 3시 30분에 모여 오전 9시에 떠난다.'), ['오후 3시 30분→15:30', '오전 9시→09:00']);
assert.deepEqual(fix('14시 30분, 낮 12시, 밤 12시'), ['14시 30분→14:30', '낮 12시→12:00', '밤 12시→00:00']);
for (const t of ['3시간 30분 동안', '15:30에 시작', '3시에 만나자', '동시에', '23시군', '서울 25시']) assert.deepEqual(fix(t), [], t);
assert.deepEqual(fix('15시부터 오후 5시까지'), ['15시→15:00', '오후 5시→17:00']);
// 금액: 규칙의 보기와 같은가
assert.equal(hangulMoney(113560), '일십일만삼천오백육십'); assert.equal(hangulMoney(100000000), '일억'); assert.equal(hangulMoney(20010), '이만일십');
assert.deepEqual(fix('금113,560원(금일십일만삼천오백육십원)'), []); assert.deepEqual(fix('금113,560원(금십일만삼천오백육십원)'), []);
assert.deepEqual(fix('소요 예산: 금 113560원'), ['금 113560원→금113,560원(금일십일만삼천오백육십원)']);
assert.deepEqual(fix('금113,560원(금일십이만삼천오백육십원)'), ['금113,560원(금일십이만삼천오백육십원)→금113,560원(금일십일만삼천오백육십원)']);
assert.deepEqual(fix('예산은 1500000원이다. 예산은 1500000 원'), ['1500000→1,500,000']);
for (const t of ['현금 5,000원', '지금 3000원', '1,500,000원']) assert.deepEqual(fix(t), [], t);
// 항목
assert.deepEqual(marker('  나. 장소'), { level: 1, n: 2, from: 2, to: 4 }); assert.equal(marker('① 처음').level, 6); assert.equal(marker('3.5배'), null);
assert.deepEqual(fix('1. 목적', '2. 방법', '가. 하나', '나. 둘', '1) 셋', '3. 기타'), []);
assert.deepEqual(fix('1. 목적', '3. 방법', '4. 기타'), ['3.→2.']);
assert.deepEqual(fix('1. 목적', '1) 하나', '2) 둘'), ['1)→가.']);
assert.deepEqual(fix('1. 목적', '글', '1. 다른 목록'), [], '새로 시작한 목록');
assert.deepEqual(official(['1. 가', '3. 나'], () => false).flat(), [], '다른 칸의 번호는 잇지 않는다');
assert.deepEqual(fix('제1조(목적) 이', '제2조(뜻) 이', '제3조(일) 이', '1. 가', '3. 나'), [], '법령은 항목을 보지 않는다');
// 끝
assert.deepEqual(fix('알려 드립니다.  끝.'), []); assert.deepEqual(fix('알려 드립니다. 끝.'), [' 끝.→  끝.']); assert.deepEqual(fix('알려 드립니다.끝'), ['끝→  끝.']);
assert.deepEqual(fix('붙임  참가 신청서 1부.'), ['1부.→1부.  끝.']);
assert.deepEqual(fix('붙임  1. 신청서 1부.', '2. 계획서 1부.  끝.'), []); assert.deepEqual(fix('붙임  1. 신청서 1부.', '2. 계획서 1부'), ['1부→1부.  끝.']);
for (const t of ['영화가 끝', '일이 끝.', '줄의 끝']) assert.deepEqual(fix(t), [], t);
console.log('공문서 살피기 통과');
