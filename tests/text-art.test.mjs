// 글맵시 윤곽: 모양마다 상자 안에서 휘고, 글꼴이 없는 글자는 다음 글꼴에서 꺼낸다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SHAPES, bend, outlineOf, artPicture } from '../src/edit/text-art.js';

/** 폭 1000, 높이 700의 네모 글자만 든 글꼴 */
const box = (has = () => true, w = 1000) => ({ unitsPerEm: 1000, ascent: 800, descent: -200, hasGlyphForCodePoint: has, layout: (s) => {
  const list = [...s], cmds = [['moveTo', [0, 0]], ['lineTo', [w, 0]], ['lineTo', [w, 700]], ['lineTo', [0, 700]], ['closePath', []]].map(([command, args]) => ({ command, args }));
  return { glyphs: list.map(() => ({ path: { commands: cmds }, advanceWidth: w })), positions: list.map(() => ({ xAdvance: w, xOffset: 0, yOffset: 0 })) };
} });
const points = (d) => [...d.matchAll(/-?\d*\.?\d+(?:e-?\d+)?/g)].map((m) => +m[0]);

test('모양 이름은 겹치지 않는다', () => {
  assert.equal(SHAPES.length, 55); assert.equal(new Set(SHAPES.map((s) => s[0])).size, 55); assert.equal(new Set(SHAPES.map((s) => s[1])).size, 55);
});
test('네모는 그대로, 다른 모양은 저마다 다르게 휜다', () => {
  assert.deepEqual(bend('RECTANGLE', 0.25, 0.75), [0.25, 0.75]);
  for (const [k] of SHAPES) for (const [u, v] of [[0, 0], [0.5, 0], [1, 1], [0.3, 0.6]]) { const p = bend(k, u, v); assert.ok(p.every((n) => Number.isFinite(n) && n > -0.05 && n < 1.05), `${k} ${p}`); }
});
test('모든 모양이 윤곽을 만들고 상자를 크게 벗어나지 않는다', () => {
  for (const [shape] of SHAPES) for (const text of ['가나다', '가나\r\n다', '가\r나\r다']) {
    const d = outlineOf(box(), { text, shape, align: 'LEFT', lineSpacing: 120, charSpacing: 100 }), n = points(d);
    assert.match(d, /^M/, shape); assert.ok(n.length > 20 && n.every((v) => Number.isFinite(v) && v > -0.2 && v < 1.2), `${shape} ${Math.min(...n)} ${Math.max(...n)}`);
  }
});
test('첫 글꼴에 없는 글자는 다음 글꼴에서', () => {
  const a = outlineOf([box((c) => c === 65), box(() => true, 500)], { text: 'A가', shape: 'RECTANGLE', align: 'LEFT', lineSpacing: 120, charSpacing: 100 }), xs = points(a).filter((_, i) => i % 2 === 0);
  assert.ok(xs.some((x) => Math.abs(x - 2 / 3) < 0.01), 'A가 넓고 가가 좁다');
});
test('본보기 그림', () => { assert.match(artPicture('M0 0Z', 'fill="red"'), /<path d="M0 0Z" fill="red"\/>/); });
