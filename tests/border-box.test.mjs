// 테두리 창: 변마다 다른 선, 배경 이어받기, 기본 탭
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// 화면 코드가 부르는 .css는 node가 읽지 못하므로 빈 모듈로 바꾼다
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const { borderBox, edgesOf, firstLine } = await import('../src/edit/border-box.js');
const { borderPane } = await import('../src/edit/shape-dialogs.js');

const L = (type, width = 3, color = '#112233') => ({ type, width, color });
const C = { borderFillId: 7, borderLeft: L(0), borderRight: L(0), borderTop: L(9), borderBottom: L(0), fillType: 'gradient' };
const values = (now, changed = []) => ({ has: (k) => k in now, get: (k) => now[k], changed: (k) => changed.includes(k) });

test('이미 있는 선에서 시작한다', () => {
  assert.deepEqual(firstLine(C), L(9));
  assert.equal(firstLine({}).type, 1);
  assert.deepEqual(edgesOf(C).top, L(9));
});
test('바꾼 변만 marks에 남고, 적고 나면 그것이 지금 모습이다', () => {
  const b = borderBox({ line: L(1), now: edgesOf(C) });
  b.marks.set('left', L(12)); assert.equal(b.at('left').type, 12); assert.equal(b.at('top').type, 9);
  b.settle(); assert.equal(b.marks.size, 0); assert.equal(b.at('left').type, 12);
});
test('손대지 않으면 아무것도 적지 않고, 바꾸면 지금 정의를 이어받는다', () => {
  const p = borderPane(C);
  assert.deepEqual(p.of(values({}), new Set()), {});
  const v = p.of(values({ paint: 'on', bFill: '#ffffff', bInk: '#ff0000', bPattern: '4' }), new Set(['paint']));
  assert.equal(v.borderFillId, 7); assert.deepEqual(v.borderTop, L(9)); assert.equal(v.patternType, 4);
  assert.equal('fillType' in p.of(values({ paint: 'on' }), new Set()), false);
});
