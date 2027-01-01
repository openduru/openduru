// 부수·획수로 한자 찾기: 자료, 부수 이름, 찾기
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Radicals } from '../src/edit/radicals.js';
import { Hanja, isKs } from '../src/edit/hanja-ops.js';

const read = (f) => fs.readFileSync(new URL(`../public/hanja/${f}`, import.meta.url), 'utf8');
const text = read('radicals.txt'), r = new Radicals(text), d = new Hanja(read('hanja.txt'));
const no = (h) => r.list.find((x) => x.h === h).no, all = (q) => r.search(q).flatMap((g) => g.chars);

test('허락 문구가 자료와 함께 있다', () => {
  assert.match(text, /UNICODE LICENSE V3/); assert.match(text, /Copyright © 1991-\d{4} Unicode, Inc\./); assert.match(text, /this copyright and permission notice appear/);
  assert.match(fs.readFileSync(new URL('../NOTICE.md', import.meta.url), 'utf8'), /Unicode License V3/);
});
test('부수 214자에 이름과 획수가 하나씩 붙는다', () => {
  assert.equal(r.list.length, 214); assert.ok(r.list.every((x) => x.name && x.strokes));
  // 이름이 한 칸이라도 밀리면 자료의 획수와 어긋난다. 부수 자신은 나머지 획이 0이다
  const off = r.list.filter((x) => !r.lines.some((l) => l.no === x.no && l.rest === 0 && l.chars.includes(x.h) && l.total.some((t) => Math.abs(t - x.strokes) <= 1)));
  assert.deepEqual(off.map((x) => x.h), []);
  // 이름의 소리가 사전의 소리와 맞는가('갓머리'처럼 소리가 없는 이름은 뺀다). 鬥은 사전 소리가 '두'지만 부수 이름은 '싸울 투'로 굳었다
  const soft = (k) => k.replace('녀', '여').replace('력', '역').replace('로', '노').replace('뢰', '뇌').replace('률', '율').replace('리', '이').replace('립', '입').replace('록', '녹').replace('룡', '용');
  const odd = r.list.filter((x) => { const k = /\s(\S)(?:\(|$)/.exec(x.name)?.[1], s = d.sounds(x.h); return x.h !== '鬥' && k && s.length && !s.map(soft).includes(soft(k)); });
  assert.deepEqual(odd.map((x) => `${x.h} ${x.name} ${d.sounds(x.h)}`), []);
});
test('부수를 이름, 바뀐 꼴, 획수, 한자로 고른다', () => {
  const f = (q) => r.find(q).map((x) => x.h);
  assert.deepEqual(f('물 수'), ['水']); assert.deepEqual(f('氵'), ['水']); assert.deepEqual(f('책받침'), ['廴', '辵']); assert.deepEqual(f('阝'), ['邑', '阜']);
  assert.deepEqual(f('17획'), ['龠']); assert.deepEqual(f('江'), ['水']); assert.deepEqual(f('없는것'), []); assert.equal(f('').length, 214);
});
test('이름이 꼭 맞는 부수를 먼저 고른다', () => {
  assert.deepEqual(['갓머리', '입 구', '물수', '山', '4획', '없는것'].map((q) => r.best(q)?.h), ['宀', '口', '水', '山', '心', undefined]);
});
test('부수와 획수로 찾는다', () => {
  assert.ok(all({ no: no('水'), strokes: 3 }).includes('江')); assert.ok(all({ no: no('宀'), strokes: 10, by: 'total' }).includes('家'));
  assert.ok(all({ strokes: 16, by: 'total' }).includes('學')); assert.deepEqual(r.search({}), []);
  assert.deepEqual(r.search({ no: no('水') }).map((g) => g.n), [...r.search({ no: no('水') }).map((g) => g.n)].sort((a, b) => a - b));
  assert.ok(!all({ no: no('水'), strokes: 3 }).includes('河'));
});
test('자주 쓰는 한자는 모두 부수와 획수가 있다', () => {
  const miss = [...d.mean.keys()].filter((h) => isKs(h) && !r.of.has(h.normalize('NFC')));
  assert.deepEqual(miss, []); assert.ok(r.lines.every((l) => l.total.every((n) => n > 0)));
});
test('자료의 줄 끝이 CRLF여도 똑같이 읽는다', () => {
  const turn = (t, end) => t.replace(/\r?\n/g, end), pair = (make, t) => [make(turn(t, '\n')), make(turn(t, '\r\n'))];
  const [a, b] = pair((t) => new Radicals(t), text); assert.deepEqual(b.lines, a.lines); assert.deepEqual(b.list, a.list);
  const [c, e] = pair((t) => new Hanja(t), read('hanja.txt'));
  assert.deepEqual(e.lookup('국가'), c.lookup('국가')); assert.deepEqual([...e.words], [...c.words]); assert.deepEqual([...e.mean], [...c.mean]);
});
