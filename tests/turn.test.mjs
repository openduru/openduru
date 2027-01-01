// 사진을 돌려 그 파일에 저장하기: 화질이 그대로인지, 방향 값이 맞는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import { canTurn, turned } from '../src/photo/turn.js';
import { mergeSpots, pieces } from '../src/photo/model.js';

const be = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], chunk = (t, d) => [...be(d.length), ...Buffer.from(t, 'latin1'), ...d, 0, 0, 0, 0];
const png = (w, h, depth, color, rows, extra = []) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...chunk('IHDR', [...be(w), ...be(h), depth, color, 0, 0, 0]), ...extra, ...chunk('IDAT', [...deflateSync(Buffer.from(rows.flatMap((r) => [0, ...r])))]), ...chunk('IEND', [])]);
function look(b) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {}; for (let i = 8; i < b.length;) { const n = v.getUint32(i), t = Buffer.from(b.subarray(i + 4, i + 8)).toString('latin1'); out[t] = b.subarray(i + 8, i + 8 + n); i += 12 + n; } return { size: [v.getUint32(16), v.getUint32(20)], raw: inflateSync(out.IDAT), ...out }; }

test('PNG를 돌려도 점이 그대로다', async () => {
  const b = png(3, 2, 8, 0, [[1, 2, 3], [4, 5, 6]], chunk('pHYs', [...be(100), ...be(200), 1]));
  const a = look(await turned('a.PNG', b, 90)), dots = (x) => [...x.raw].filter((_, i) => i % (x.size[0] + 1)); // 줄마다 첫 값은 누르는 방식
  assert.deepEqual(a.size, [2, 3]); assert.deepEqual([...a.pHYs], [...be(200), ...be(100), 1]);
  let back = b; for (let i = 0; i < 4; i++) back = await turned('a.png', back, 90); assert.deepEqual(look(back).size, [3, 2]);
  const twice = await turned('a.png', await turned('a.png', b, 90), 90), half = await turned('a.png', b, 180); assert.deepEqual(dots(look(twice)), dots(look(half)));
});
test('한 점이 1비트인 PNG', async () => {
  const a = look(await turned('a.png', png(3, 2, 1, 0, [[0b10100000], [0b01000000]]), 90)); assert.deepEqual([...a.raw], [0, 0b01000000, 0, 0b10000000, 0, 0b01000000]);
});
const tiff = (rows) => { const d = [0x49, 0x49, 42, 0, 8, 0, 0, 0, rows.length, 0]; for (const [t, v] of rows) d.push(t & 255, t >> 8, 3, 0, 1, 0, 0, 0, v, 0, 0, 0); return [...d, 0, 0, 0, 0]; };
const jpg = (rows) => { const t = rows ? [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff(rows)] : null; return new Uint8Array([0xff, 0xd8, ...(t ? [0xff, 0xe1, 0, t.length + 2, ...t] : []), 0xff, 0xda, 0, 2, 7, 7, 0xff, 0xd9]); };
function side(b) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), t = 12, le = b[t] === 0x49, d = t + v.getUint32(t + 4, le); for (let i = 0; i < v.getUint16(d, le); i++) if (v.getUint16(d + 2 + i * 12, le) === 0x112) return v.getUint16(d + 10 + i * 12, le); return 0; }
test('JPG는 방향 값만 바뀐다', async () => {
  for (const [from, to] of [[1, 6], [6, 3], [3, 8], [8, 1], [2, 7], [7, 4], [4, 5], [5, 2]]) { const b = jpg([[0x112, from]]), a = await turned('a.jpg', b, 90); assert.equal(side(a), to); assert.equal(a.length, b.length); }
  for (const b of [jpg(null), jpg([[0x10f, 1], [0x128, 2]])]) { const a = await turned('a.jpeg', b, 270); assert.equal(side(a), 8); assert.deepEqual([...a.slice(-8)], [...b.slice(-8)]); assert.equal(side(await turned('a.jpg', a, 90)), 1); }
});
test('저장할 수 없는 사진은 건드리지 않는다', async () => {
  assert.equal(await turned('a.webp', new Uint8Array(20), 90), null); assert.equal(await turned('a.png', png(1, 1, 8, 0, [[1]], chunk('acTL', [0, 0, 0, 1, 0, 0, 0, 0])), 90), null);
  assert.equal(canTurn('가.JPG'), true); assert.equal(canTurn('가.heic'), false);
});
test('큰 사진은 겹치게 나누고, 두 번 찾은 글자는 하나로 친다', () => {
  assert.deepEqual(pieces(1200, 900, 1280), []); const p = pieces(12000, 9000, 1280), xs = [...new Set(p.map((r) => r.x))];
  assert.ok(xs.every((x, i) => !i || xs[i - 1] + 1280 - x >= 320)); assert.equal(Math.max(...p.map((r) => r.x + r.w)), 12000); assert.equal(Math.max(...p.map((r) => r.y + r.h)), 9000);
  assert.deepEqual(mergeSpots([[0, 0, 10, 10], [2, 1, 10, 10], [50, 50, 5, 5]]), [[0, 0, 12, 11], [50, 50, 5, 5]]);
});
