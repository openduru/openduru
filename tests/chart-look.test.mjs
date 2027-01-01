// 차트 모양 고치기: 바꾼 것만 바뀌고, 태그의 차례가 규격(CT_Chart)과 맞아야 정품이 연다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chartXml } from '../src/edit/chart-ops.js';
import { lookOf, setLook } from '../src/edit/chart-look.js';

const make = (type, more = {}) => chartXml({ type, title: '제목', labels: ['가', '나', '다'], series: [{ name: '하나', values: ['3', '7', '5'] }, { name: '둘', values: ['2', '4', '9'] }], ...more });
const order = (s, ...tags) => { const at = tags.map((t) => s.indexOf(`<${t}`)); assert.ok(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])), `${tags} ${at}`); };

test('적은 모양을 그대로 읽는다', () => {
  const x = setLook(make('column'), { min: '-5', max: '20', step: '2.5', font: '12', ink: '#112233', series: [{ color: '#c00000', trend: 'poly', n: 3 }, { color: '#00c000', trend: 'movingAvg', n: 2 }] });
  const o = lookOf(x);
  assert.deepEqual([o.min, o.max, o.step, o.font, o.ink], ['-5', '20', '2.5', '12', '#112233']);
  assert.deepEqual(o.series, [{ color: '#c00000', trend: 'poly', n: 3 }, { color: '#00c000', trend: 'movingAvg', n: 2 }]);
  const ax = x.slice(x.indexOf('<c:valAx>')); order(ax, 'c:scaling', 'c:orientation', 'c:max', 'c:min', 'c:delete', 'c:crossAx', 'c:crosses', 'c:majorUnit');
  const ser = x.slice(x.indexOf('<c:ser>'), x.indexOf('</c:ser>')); order(ser, 'c:tx', 'c:spPr', 'c:trendline', 'c:cat', 'c:val');
  order(x.slice(x.indexOf('</c:chart>')), '/c:chart', 'c:txPr', '/c:chartSpace');
});
test('되돌리면 처음과 같다', () => {
  for (const t of ['column', 'line-mark', 'bar-stack', 'pie', 'column-3d']) {
    const x = make(t), o = lookOf(x), y = setLook(x, { min: '1', max: '9', step: '2', font: '9', ink: '#ff0000', series: o.series.map(() => ({ color: '#123456', trend: 'linear', n: 2 })) });
    assert.notEqual(y, x, t);
    assert.deepEqual(lookOf(setLook(y, { ...o, series: o.series })), o, t);
  }
});
test('같은 모양을 적으면 글자 하나 바뀌지 않는다', () => { const x = make('line', { palette: 2 }), o = lookOf(x); assert.equal(o.series[0].color, '#1d4ed8'); assert.equal(setLook(x, { series: o.series }), x); });
test('원 차트는 조각마다, 입체는 각도', () => {
  const x = setLook(make('pie'), { series: [{}, { color: '#abcdef' }, {}] });
  assert.deepEqual(lookOf(x).series.map((s) => s.color), ['', '#abcdef', '']); order(x, 'c:order', 'c:dPt', 'c:cat');
  const y = setLook(setLook(make('pie'), { series: [{}, {}, { color: '#000001' }] }), { series: [{ color: '#000002' }, {}, { color: '#000001' }] }); assert.ok(y.indexOf('000002') < y.indexOf('000001'));
  const z = lookOf(setLook(make('column-3d'), { rotX: '40', rotY: '70' })); assert.deepEqual([z.rotX, z.rotY, z.trendable], ['40', '70', false]);
});
test('쌓은 차트와 원 차트에는 추세선을 넣지 않는다', () => { for (const t of ['column-stack', 'pie', 'area', 'radar']) { const x = make(t), o = lookOf(x); assert.equal(o.trendable, false, t); assert.ok(!setLook(x, { series: o.series.map(() => ({ trend: 'linear', n: 2 })) }).includes('trendline'), t); } });
