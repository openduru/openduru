// 새 버전 알림: 하루에 한 번만 읽고, 시행일 전에는 읽지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { check, FROM, newer } from '../src/ui/new-version.js';

test('번호 견주기', () => {
  for (const [a, b] of [['0.7.1', '0.7.0'], ['0.7.0', '0.7.0-rc1'], ['0.10.0', '0.9.9'], ['1.0.0', '0.7.0']]) { assert.equal(newer(a, b), true); assert.equal(newer(b, a), false); }
  assert.equal(newer('0.7.0', '0.7.0'), false); assert.equal(newer(undefined, '0.7.0'), false); assert.equal(newer('<b>', '0.7.0'), false);
});
test('읽는 때', async () => {
  let n = 0; const get = async () => { n++; return { version: '0.7.1' }; }, memo = {}, ask = (now) => check({ mine: '0.7.0', now, memo, get });
  assert.equal(await ask(FROM - 1), null); assert.equal(n, 0);
  assert.equal(await ask(FROM), '0.7.1'); assert.equal(await ask(FROM + 3600e3), '0.7.1'); assert.equal(n, 1);
  memo.hidden = '0.7.1'; assert.equal(await ask(FROM + 25 * 3600e3), null); assert.equal(n, 2);
  assert.equal(await check({ mine: '0.7.0', now: FROM, memo: {}, get: async () => { throw new Error('끊김'); } }), null);
});
