// 글자 읽기의 셈: 글줄 자리, 읽은 번호, 차례, 묶어 둔 자료
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cropOf, decode, findBoxes, inOrder, packs, smallest, toWords, unpack } from '../src/ocr/boxes.js';

test('기울어진 글줄의 네모', () => {
  const W = 200, H = 120, p = new Float32Array(W * H), a = 0.3, [c, s] = [Math.cos(a), Math.sin(a)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = (x - 100) * c + (y - 60) * s, v = (y - 60) * c - (x - 100) * s; if (Math.abs(u) <= 60 && Math.abs(v) <= 8) p[y * W + x] = 0.9; }
  const [q, ...rest] = findBoxes(p, W, H, { grow: 0 }); assert.equal(rest.length, 0); assert.ok(q[0][0] < q[1][0] && q[0][1] < q[3][1], '왼쪽 위부터'); assert.ok(Math.abs(Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]) - a) < 0.05);
  assert.ok(Math.abs(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) - 120) < 4); assert.equal(findBoxes(p.map((v) => v / 3), W, H).length, 0);
  const r = smallest([[0, 0], [10, 0], [10, 4], [0, 4], [5, 2]]); assert.deepEqual([r.x, r.y, r.w * r.h], [5, 2, 40]);
});
test('번호 → 글자 → 낱말', () => {
  const keys = ['가', '나', ' '], T = 8, C = 4, y = new Float32Array(T * C), ids = [1, 1, 0, 1, 3, 2, 2, 0]; ids.forEach((id, t) => { y[t * C + id] = 1; });
  const got = decode(y, T, C, keys); assert.equal(got.map((g) => g[0]).join(''), '가가 나'); assert.deepEqual(got[0].slice(1, 3), [0, 0.25]);
  assert.deepEqual(toWords(got, [[0, 0], [80, 0], [80, 10], [0, 10]]), [['가가', 0, 0, 40, 10, [[0, 0, 30, 10], [20, 0, 20, 10]]], ['나', 50, 0, 20, 10, [[50, 0, 20, 10]]]], '글자의 자리는 옆 글자와 맞닿을 때까지');
});
test('글줄을 펴고 같은 폭끼리 묶는다', () => {
  const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c = cropOf(box(10, 20, 200, 24)); assert.equal(c.wide, 400); assert.deepEqual(c.turn.map((v) => v + 0), [2, 0, 0, 2, -20, -40]);
  assert.equal(cropOf(box(0, 0, 3, 3)), null); assert.equal(cropOf(box(0, 0, 10, 40)), null);
  const list = [900, 100, 500, 110, 120].map((w) => cropOf(box(0, 0, w, 48))); assert.deepEqual(packs(list, { step: 160, most: 2 }).map((s) => [s[0].room, s.length]), [[320, 2], [320, 1], [640, 1], [960, 1]]); assert.deepEqual(packs(list).map((s) => s.length), [1, 1, 1, 1, 1]);
  assert.equal(JSON.parse(fs.readFileSync('public/ocr/check.json', 'utf8')).length, 32);
});
test('읽는 차례', () => {
  const at = (x, y, n) => ({ n, quad: [[x, y], [x + 50, y], [x + 50, y + 20], [x, y + 20]] }); assert.deepEqual(inOrder([at(100, 3, 2), at(0, 40, 3), at(0, 0, 1)]).map((l) => l.n), [1, 2, 3]);
});
test('묶어 둔 자료가 ONNX로 돌아온다', () => {
  const buf = (f) => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  assert.equal(unpack(buf('public/ocr/det.bin')).length, 4826518); assert.equal(unpack(buf('public/ocr/rec.bin')).length, 13418787);
  assert.equal(fs.readFileSync('public/ocr/keys.txt', 'utf8').split('\n').length, 11945); assert.throws(() => unpack(new ArrayBuffer(16)));
  const h = [0x3c00, 0xc000, 0x0001, 0x7bff], b = new ArrayBuffer(16 + 8), d = new DataView(b); d.setUint32(0, 0x3148444f, true); d.setUint32(4, 1, true); d.setUint32(8, 1, true); d.setUint32(12, 8, true); h.forEach((v, i) => d.setUint16(16 + i * 2, v, true)); assert.deepEqual([...new Float32Array(unpack(b).buffer)], [1, -2, 2 ** -24, 65504]);
});
