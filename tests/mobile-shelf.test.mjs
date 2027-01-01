// 휴대폰에서 여러 파일을 열어 두는 규칙
import assert from 'node:assert/strict';
import { HEAVY, MANY, Shelf } from '../src/mobile/shelf.js';

let pass = 0; const ok = (n, f) => { f(); pass++; console.log('  통과', n); };
const put = (dirty = false, fresh = false) => ({ kind: 'hwp', adapter: { dirty }, fresh });
const fill = (n, how = () => put()) => { const s = new Shelf(); for (let i = 1; i <= n; i++) { s.add({ name: `${i}.hwp`, uri: `u${i}`, size: 10 }); s.park(how(i)); } return s; };

ok('넣었다 꺼내면 그대로이고, 보던 것이 가장 최근이다', () => {
  const s = fill(3), a = s.get(1).put; assert.equal(s.now, 0); assert.equal(s.recent().id, 3); assert.equal(s.take(1), a); assert.equal(s.now, 1); s.park(a); assert.equal(s.recent().id, 1); s.drop(1); assert.equal(s.recent().id, 3);
});
ok('같은 파일은 다시 열지 않는다. 주소를 모르면 이름과 크기가 같고 고치지 않은 것만', () => {
  const s = fill(2); assert.equal(s.same({ name: 'x', uri: 'u2', size: 1 }).id, 2); assert.equal(s.same({ name: '1.hwp', uri: '', size: 10 }).id, 1); assert.equal(s.same({ name: '1.hwp', uri: '', size: 11 }), null);
  s.get(1).put.adapter.dirty = true; assert.equal(s.same({ name: '1.hwp', uri: '', size: 10 }), null);
});
ok('너무 많으면 오래된 것부터 닫고, 고친 것과 새 문서는 닫지 않는다', () => {
  assert.deepEqual(fill(MANY - 1).room(1), { drop: [], full: false });
  const s = fill(MANY, (i) => put(i === 1, i === 2)); assert.deepEqual(s.room(1).drop.map((e) => e.id), [3]);
  const all = fill(MANY, () => put(true)); assert.deepEqual(all.room(1), { drop: [], full: true }); assert.equal(all.unsaved().length, MANY);
});
ok('크기가 넘쳐도 고친 것만 남으면 연다', () => { const s = fill(3, (i) => put(i === 2)); const r = s.room(HEAVY); assert.deepEqual(r.drop.map((e) => e.id), [1, 3]); assert.equal(r.full, false); });
ok('보고 있는 파일은 닫지 않는다', () => { const s = fill(MANY); s.take(1); assert.deepEqual(s.room(0).drop.map((e) => e.id), [2]); });
console.log(`열어 둔 파일 ${pass}가지 통과`);
