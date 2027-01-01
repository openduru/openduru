// 변경 내용 추적의 화면 쪽 셈: 커서에 닿은 변경, 앞뒤 변경, 때와 종류.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const { when, isText, touching, beside } = await import('../src/edit/track-ui.js');
import { cmp, sameBox } from '../src/edit/doc-ops.js';

const p = (para, off, cell = null) => ({ sec: 0, para, off, cell }), one = (a, b) => ({ a, b }), cell = (n) => ({ ppi: 2, path: [{ controlIndex: 0, cellIndex: n, cellParaIndex: 0 }] });
const list = [one(p(0, 2), p(0, 4)), one(p(1, 0), p(1, 3)), { a: null }, one(p(0, 0, cell(1)), p(0, 1, cell(1))), one(p(3, 5), p(3, 6))];
test('커서에 닿은 변경과 앞뒤 변경', () => {
  assert.deepEqual(touching(list, p(0, 4), p(0, 4), sameBox, cmp), [list[0]]); assert.deepEqual(touching(list, p(0, 5), p(0, 5), sameBox, cmp), []);
  assert.equal(touching(list, p(0, 0), p(1, 1), sameBox, cmp).length, 2);
  const next = (q, d) => beside(list, q, d, sameBox, cmp);
  assert.equal(next(p(0, 2), 1), list[1]); assert.equal(next(p(1, 0), 1), list[3]); assert.equal(next(p(0, 0, cell(1)), 1), list[4]); assert.equal(next(p(3, 5), 1), list[0]);
  assert.equal(next(p(3, 0), -1), list[3]); assert.equal(next(p(0, 0), -1), list[4]); assert.equal(beside([], p(0, 0), 1, sameBox, cmp), null);
});
test('때를 읽고, 없는 때는 비운다', () => {
  assert.equal(when('2026-12-26T01:02', false), '2026. 12. 26. 01:02'); assert.equal(when('', true), ''); assert.equal(when('0000-00-00T00:00', false), '');
});
test('글을 넣고 지운 기록과 모양 기록', () => { assert.deepEqual(['insert', 'delete', 'charShape'].map((kind) => isText({ kind })), [true, true, false]); });

test('개체와 놓인 곳의 이름, 머리말·각주까지 이어지는 차례', async () => {
  const { things, whereOf } = await import('../src/edit/track-ui.js'), { sameBox, cmp } = await import('../src/edit/doc-ops.js');
  assert.equal(things({ objects: ['table', 'picture', 'picture'] }), '표, 그림 2'); assert.equal(things({ objects: [] }), '');
  const p = (para, off, box = null) => ({ sec: 0, para, off, cell: null, ...(box && { box }) }), head = { kind: 'header', apply: 0 }, note = { kind: 'footnote', host: 1, ctrl: 2 };
  assert.deepEqual([p(0, 0), p(0, 0, head), p(0, 0, { kind: 'header', apply: 17 }), p(0, 0, note), { ...p(0, 0), cell: { ppi: 0, path: [] } }].map(whereOf), ['', '머리말', '바탕쪽', '각주', '표·글상자 안']);
  const at = (q, n) => ({ n, a: q, b: { ...q, off: q.off + 1 } }), list = [at(p(0, 3, head), '머리말'), at(p(1, 0), '본문'), at(p(0, 2, note), '각주'), at(p(2, 0), '뒤')], go = (q, d) => beside(list, q, d, sameBox, cmp).n;
  assert.deepEqual([go(p(0, 0), 1), go(p(1, 0), 1), go(p(0, 2, note), 1), go(p(2, 0), 1), go(p(1, 0), -1), go(p(0, 3, head), -1)], ['본문', '각주', '뒤', '머리말', '머리말', '뒤']);
});
