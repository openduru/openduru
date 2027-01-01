// 사진 도구: 숨은 정보, 돌리기 셈, 이름 짓기, 이름 찾기, 사진첩 문서, 얼굴 찾기 엔진
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { photoInfo, photoSize, stripJpeg, withDate } from '../src/photo/exif.js';
import { alike, bare, blocks, covered, findNames, frame, freeName, fresh, gapFinder, hides, newNames, rectOf, rotate, savedNames, unsaved } from '../src/photo/model.js';
import { buildAlbum, fitIn } from '../src/photo/album.js';

// 1×1 JPG 꼴의 조각들(그림 데이터는 시험용 가짜)
const seg = (kind, body) => [0xff, kind, (body.length + 2) >> 8, (body.length + 2) & 255, ...body], str = (s) => [...s].map((c) => c.charCodeAt(0));
const scan = [...seg(0xda, [1, 2, 3]), 10, 0xff, 0, 20, 0xff, 0xd0, 30, 0xff, 0xd9];
const jpg = (...parts) => new Uint8Array([0xff, 0xd8, ...parts.flat(), ...scan]);
/** 찍은 곳과 날짜가 든 정보. le: 작은 자리 먼저 */
function exif(le, place = true) {
  const v = new DataView(new ArrayBuffer(120)), u16 = (o, x) => v.setUint16(o, x, le), u32 = (o, x) => v.setUint32(o, x, le);
  v.setUint16(0, le ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8); u16(8, 2);
  u16(10, 0x8769); u16(12, 4); u32(14, 1); u32(18, 40); u16(22, place ? 0x8825 : 0x9999); u16(24, 4); u32(26, 1); u32(30, 60);
  u16(40, 1); u16(42, 0x9003); u16(44, 2); u32(46, 20); u32(50, 90);
  u16(60, 1); u16(62, 2); u16(64, 5); u32(66, 3); u32(70, 100);
  str('2026:05:02 10:20:30').forEach((c, i) => v.setUint8(90 + i, c));
  return seg(0xe1, [...str('Exif\0\0'), ...new Uint8Array(v.buffer)]);
}

test('찍은 날짜와 찍은 곳을 알아본다', () => {
  for (const le of [true, false]) assert.deepEqual(photoInfo(jpg(seg(0xe0, str('JFIF\0')), exif(le))), { when: '2026:05:02 10:20:30', place: true });
  assert.equal(photoInfo(jpg(exif(true, false))).place, false);
  assert.deepEqual(photoInfo(jpg()), { when: '', place: false });
  const cut = jpg(exif(true)); for (let n = 0; n < cut.length; n++) photoInfo(cut.slice(0, n)); // 잘려도 멈추지 않는다
});
test('숨은 정보를 빼도 그림과 색 정보는 그대로', () => {
  const icc = seg(0xe2, str('ICC_PROFILE\0x')), a = jpg(seg(0xe0, str('JFIF\0')), exif(true), icc, seg(0xe1, str('http://ns.adobe.com/xap/')), seg(0xed, str('IPTC')), seg(0xfe, str('메모')));
  const with_tail = new Uint8Array([...a, ...str('덧붙은 동영상')]), out = stripJpeg(with_tail);
  assert.deepEqual([...out], [...jpg(seg(0xe0, str('JFIF\0')), icc)]);
  assert.equal(photoInfo(out).place, false); assert.equal(stripJpeg(new Uint8Array([1, 2, 3])), null); assert.equal(stripJpeg(a.slice(0, 40)), null);
});
test('나눠 그리는 JPG의 조각 사이와 머리글의 작은 그림에서도 숨은 정보를 뺀다', () => {
  const part = (n) => [...seg(0xda, [n]), n, 0xff, 0, 0xff, 0xd3, n], dht = seg(0xc4, [7]), end = [0xff, 0xd9], start = [0xff, 0xd8];
  const jfif = (tw, th, thumb) => seg(0xe0, [...str('JFIF\0'), 1, 2, 0, 0, 1, 0, 1, tw, th, ...thumb]), hid = [seg(0xfe, str('김가람')), exif(true), seg(0xed, str('IPTC')), seg(0xe0, str('JFXX\0작은 그림'))].flat();
  const out = stripJpeg(new Uint8Array([...start, ...jfif(1, 2, [1, 2, 3, 4, 5, 6]), ...hid, ...part(1), ...hid, ...dht, ...part(2), ...hid, 0xff, ...part(3), ...hid, ...end, ...str('뒤')]));
  assert.deepEqual([...out], [...start, ...jfif(0, 0, []), ...part(1), ...dht, ...part(2), ...part(3), ...end]);
  assert.equal(stripJpeg(new Uint8Array([...start, ...part(1), ...hid])), null, '끝 표시가 없으면 믿지 않는다');
});
test('풀기 전에 사진 크기를 안다', () => {
  const read = (n) => photoSize(new Uint8Array(fs.readFileSync(`tests/fixtures/media/${n}`)));
  const want = read('png.png'); assert.ok(want[0] > 10 && want[1] > 10); for (const n of ['jpg.jpg', 'gif.gif', 'bmp.bmp', 'webp.webp']) assert.deepEqual(read(n), want, n);
  assert.equal(read('avif.avif'), null); const j = new Uint8Array(fs.readFileSync('tests/fixtures/media/jpg.jpg')); for (let n = 0; n < 700; n++) photoSize(j.subarray(0, n));
});
test('앱: 결과 파일은 다 쓴 뒤에 제 이름이 붙고, 실패하면 남지 않는다', async () => {
  const disk = new Map([['d:\\나\\사진.jpg', new Uint8Array([9])]]), low = (p) => p.toLowerCase(); let full = false;
  globalThis.window = { __TAURI__: { fs: { exists: async (p) => disk.has(low(p)), remove: async (p) => { disk.delete(low(p)); }, rename: async (a, b) => { disk.set(low(b), disk.get(low(a))); disk.delete(low(a)); },
    writeFile: async (p, b, o = {}) => { const had = disk.get(low(p)); if (full && (o.append || b.length < 100)) { if (!had) disk.set(low(p), b.slice(0, 1)); throw new Error('가득'); } disk.set(low(p), o.append ? Object.assign(had, { more: (had.more || had.length) + b.length }) : b.slice()); } } } };
  try {
    const { writeNew } = await import('../src/platform.js'), a = new Uint8Array([1, 2, 3]);
    assert.equal(await writeNew('D:\\나\\사진.jpg', a), 'D:\\나\\사진 (2).jpg'); assert.equal(await writeNew('D:\\나.다\\이름만', a), 'D:\\나.다\\이름만'); assert.equal(await writeNew('D:\\나.다\\이름만', a), 'D:\\나.다\\이름만 (2)');
    assert.deepEqual([...disk.get('d:\\나\\사진.jpg')], [9]); const names = () => [...disk.keys()].sort(), was = names();
    full = true; await assert.rejects(writeNew('D:\\나\\새것.jpg', a)); assert.deepEqual(names(), was); await assert.rejects(writeNew('D:\\나\\큰것.wav', new Uint8Array(70 * 1048576))); assert.deepEqual(names(), was, '나누어 쓰다 멈춰도 남지 않는다');
    full = false; assert.equal(disk.get(low(await writeNew('D:\\나\\큰것.wav', new Uint8Array(70 * 1048576)))).more, 70 * 1048576);
  } finally { delete globalThis.window; }
});
test('날짜만 다시 적는다', () => {
  const out = withDate(jpg(), '2026:05:02 10:20:30');
  assert.deepEqual(photoInfo(out), { when: '2026:05:02 10:20:30', place: false });
  assert.deepEqual([...stripJpeg(out)], [...jpg()]); assert.equal(withDate(jpg(), '').length, jpg().length);
});
test('네 번 돌리면 제자리', () => {
  const st = { ...fresh(), crop: { x: 10, y: 20, w: 100, h: 50 }, marks: [{ kind: 'hide', x: 5, y: 6, w: 30, h: 40 }, { kind: 'arrow', x: 1, y: 2, x2: 30, y2: 40 }] };
  for (const way of [1, -1]) { let s = st; for (let i = 0; i < 4; i++) { s = rotate(s, way, 400, 300); const [w, h] = frame(s, 400, 300), m = s.marks[0]; assert.ok(m.x >= 0 && m.y >= 0 && m.x + m.w <= w && m.y + m.h <= h); } assert.deepEqual(s, st); }
  assert.deepEqual(rotate(st, 1, 400, 300).marks[0], { kind: 'hide', x: 254, y: 5, w: 40, h: 30 });
  assert.deepEqual(rectOf(50, 50, -20, 500, 400, 300), { x: 0, y: 50, w: 50, h: 250 });
});
test('모자이크는 알아볼 수 없을 만큼 굵다', () => {
  for (const [w, h] of [[10, 12], [200, 260], [900, 120], [3, 3]]) { const [x, y] = blocks(w, h); assert.ok(Math.min(x, y) <= 6 && x >= 1 && y >= 1, `${x} ${y}`); }
  assert.ok(covered([{ kind: 'hide', x: 0, y: 0, w: 100, h: 100 }], { x: 10, y: 10, w: 50, h: 50 })); assert.ok(!covered([{ kind: 'box', x: 0, y: 0, w: 100, h: 100 }], { x: 10, y: 10, w: 50, h: 50 }));
});
test('일부만 가린 얼굴과 이름은 가린 것으로 보지 않는다', () => {
  const r = { x: 100, y: 100, w: 90, h: 60 }, hide = (x, y, w, h, more = {}) => ({ kind: 'hide', how: 'color', x, y, w, h, ...more });
  assert.ok(!covered([hide(130, 115, 30, 30)], r), '가운데만'); assert.ok(!covered([hide(100, 100, 60, 60)], r), '세 글자 가운데 두 글자');
  assert.ok(covered([hide(100, 100, 90, 60)], r)); assert.ok(covered([hide(100, 100, 50, 60), hide(145, 100, 45, 60)], r), '둘이 나누어 덮음');
  assert.ok(!covered([hide(100, 100, 90, 60, { oval: true })], r), '둥근 표시는 네모의 귀퉁이를 덮지 못한다'); assert.ok(covered([hide(100, 100, 90, 60, { oval: true })], r, { oval: true }));
  assert.ok(covered([hide(100, 100, 90, 60, { how: 'mosaic' })], r)); assert.ok(!covered([hide(100, 100, 60, 60, { how: 'mosaic' })], r), '모자이크도 모두 덮어야 한다');
  assert.ok(!covered([hide(100, 100, 90, 90, { how: 'smile' })], { x: 100, y: 100, w: 90, h: 90 }), '웃는 얼굴은 동그라미'); assert.ok(covered([hide(100, 100, 90, 90, { how: 'smile' })], { x: 100, y: 100, w: 90, h: 90 }, { oval: true }));
});
test('가리지 못한 사진을 저장 전에 골라낸다', () => {
  const mark = { kind: 'hide', x: 0, y: 0, w: 9, h: 9 }, f = (name, marks, more = {}) => ({ name, st: { ...fresh(), marks }, ...more }), a = f('a.jpg', [mark], { faces: 1 }), b = f('b.jpg', [], { faces: 0 }), c = f('c.jpg', [{ kind: 'arrow' }]), d = f('d.jpg', [mark], { faces: 'fail' });
  assert.deepEqual(bare([a, b, c, d]).map((x) => [x.f.name, x.why]), [['b.jpg', '찾은 얼굴 없음'], ['c.jpg', '가린 곳 없음'], ['d.jpg', '얼굴 찾기 실패']]);
  assert.deepEqual(bare([c, f('e.jpg', [])]), [], '가리기를 쓰지 않은 묶음'); assert.deepEqual(bare([a]), []);
});
test('한 장이어도 가리지 못한 사진을 알린다', () => {
  const f = (more, marks = []) => ({ name: 'a.jpg', st: { ...fresh(), marks }, ...more }), why = (x) => bare([x])[0]?.why, mark = { kind: 'hide', x: 0, y: 0, w: 9, h: 9 };
  assert.deepEqual([why(f({ faces: 0 })), why(f({ faces: 2 })), why(f({ names: 0 })), why(f({ faces: 'fail' }, [mark])), why(f({ faces: 0 }, [mark])), why(f({}))], ['찾은 얼굴 없음', '가린 곳 없음', '찾은 이름 없음', '얼굴 찾기 실패', undefined, undefined]);
});
test('잘려 나간 자리의 가리기는 가린 것으로 치지 않는다', () => {
  const f = (m, crop, more = {}) => ({ name: '김가람.jpg', st: { ...fresh(), crop, marks: [{ kind: 'hide', how: 'mosaic', ...m }] }, px: [400, 300], size: 5114, ...more }), crop = { x: 200, y: 100, w: 100, h: 100 }, box = (x, y, w = 50, h = 50) => ({ x, y, w, h });
  const gone = f(box(20, 20), crop); assert.ok(!hides(gone)); assert.equal(bare([gone])[0].why, '가린 곳이 잘려 나감'); assert.deepEqual(savedNames([gone], ['jpg']), ['김가람_고침.jpg'], "'_가림'이 붙지 않는다");
  assert.ok(hides(f(box(20, 20), null))); assert.ok(hides(f(box(180, 90), crop)), '걸쳐 있으면 남는다'); assert.ok(!hides(f(box(150, 100), crop)), '맞닿기만 함');
  assert.ok(!hides(f({ ...box(155, 55), oval: true }, crop)), '둥근 가리기의 빈 귀퉁이만 남음'); assert.ok(hides(f({ ...box(155, 55) }, crop)));
  assert.ok(hides(f({ ...box(170, 100, 20, 80), how: 'smile' }, crop)), '웃는 얼굴은 네모 밖까지 그린다'); assert.ok(!hides(f({ ...box(170, 100, 20, 80) }, crop)));
  assert.ok(!hides(f(box(-80, 20), null)), '사진 밖으로 끌어낸 것'); const turned = f(box(20, 330), null); assert.ok(!hides(turned)); turned.st.turn = 90; assert.ok(hides(turned), '돌린 뒤의 크기로 본다');
});
test('가린 사진의 파일 이름에는 원래 이름이 남지 않는다', () => {
  const f = (name, kind) => ({ name, st: { ...fresh(), marks: kind ? [{ kind, x: 0, y: 0, w: 9, h: 9 }] : [] } }), list = [f('3학년1반_김가람.jpg', 'hide'), f('12번_이하늘.png', 'arrow')];
  assert.deepEqual(savedNames(list, ['jpg', 'png']), ['사진_가림_01.jpg', '사진_02.png']);
  assert.deepEqual(savedNames(list, ['jpg', 'png'], true), ['3학년1반_김가람_가림.jpg', '12번_이하늘_고침.png']);
  assert.deepEqual(savedNames([list[1]], ['png']), ['12번_이하늘_고침.png'], '가린 것이 없으면 그대로');
});
test('저장한 뒤 되돌리면 저장하지 않은 것으로 본다', () => {
  const st0 = fresh(), one = { ...st0, marks: [{ kind: 'box' }] }, two = { ...st0, marks: [{ kind: 'box' }, { kind: 'arrow' }] };
  assert.ok(!unsaved({ st: st0, kept: st0 })); assert.ok(unsaved({ st: two, kept: st0 })); assert.ok(!unsaved({ st: two, kept: two })); assert.ok(unsaved({ st: one, kept: two }));
  assert.ok(!unsaved({ st: st0, kept: two }), '모두 되돌리면 저장할 것이 없다');
});
test('같은 이름에는 번호를 붙인다', () => {
  const used = new Set(); assert.deepEqual(['사진.jpg', '사진.JPG', '사진.jpg', '이름만', '이름만'].map((n) => freeName(n, used)), ['사진.jpg', '사진 (2).JPG', '사진 (3).jpg', '이름만', '이름만 (2)']);
});
test('띄어 읽힌 이름도 찾는다', () => {
  const lines = [[['5학년', 0, 0, 50, 20], ['김', 60, 0, 20, 20], ['하늘', 85, 0, 40, 20]], [['이바다의', 0, 40, 80, 20]], [['김하', 0, 80, 40, 20]]];
  const got = findNames(lines, ['김하늘', ' 이 바다 ', '']);
  assert.equal(got.length, 2); assert.deepEqual(got[0], [56, -4, 73, 28]); assert.equal(findNames(lines, ['박구름']).length, 0);
  // 엔진이 두 낱말을 하나로 읽어도 찾은 글자만 덮는다. 앞뒤 글자와 맞닿는 곳까지는 넓게
  const each = [...'안에서김하늘'].map((_, i) => [i * 20, 0, 20, 20]);
  assert.deepEqual(findNames([[['안에서김하늘', 0, 0, 120, 20, each]]], ['김하늘']), [[56, -4, 68, 28]]);
  assert.deepEqual(findNames([[['안에서김하늘', 0, 0, 120, 20]]], ['김하늘']), [[-4, -4, 128, 28]], '글자의 자리를 모르면 통째로');
  assert.ok(alike('류지늘', '류지놀') && alike('Kim', 'kim') && !alike('김하늘', '김바다') && !alike('자람', '사람') && !alike('박1반', '박2반'), '비슷하게 잘못 읽은 이름까지');
});
test('새 이름이 겹치지 않는다', () => {
  const list = [{ name: 'a.HEIC', when: '2026:05:02 10:20:30' }, { name: 'a.jpg', when: '2026:05:02 10:20:30' }, { name: 'b.png', when: '' }];
  assert.deepEqual(newNames(list, 'keep', '', ['jpg', 'jpg', 'png']), ['a.jpg', 'a (2).jpg', 'b.png']);
  assert.deepEqual(newNames(list, 'number', '현장학습', ['jpg', 'jpg', 'jpg']), ['현장학습_01.jpg', '현장학습_02.jpg', '현장학습_03.jpg']);
  assert.deepEqual(newNames(list, 'date', '', ['jpg', 'jpg', 'jpg']), ['20260502_102030.jpg', '20260502_102030 (2).jpg', 'b.jpg']);
});
test('사진첩: 사진이 모두 들고, 쪽 수가 맞고, 다시 열린다', async () => {
  const dir = createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, ''), { default: init, HwpDocument } = await import(pathToFileURL(`${dir}rhwp.js`).href);
  globalThis.measureTextWidth = (font, t) => t.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  await init({ module_or_path: fs.readFileSync(`${dir}rhwp_bg.wasm`) });
  const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const photos = Array.from({ length: 7 }, (_, i) => ({ bytes: png, ext: 'png', w: i % 2 ? 300 : 400, h: i % 2 ? 400 : 300, caption: i === 3 ? '' : `${i + 1}번 사진. 과학 실험을 하는 우리 반 친구들의 모습이에요` }));
  for (const [perPage, wide, pages] of [[1, false, 7], [2, false, 4], [4, false, 2], [6, true, 2], [9, false, 1]]) {
    const doc = buildAlbum(HwpDocument, photos, { title: '현장 체험 학습', perPage, wide }); assert.equal(doc.pageCount(), pages, `${perPage}장`);
    const again = new HwpDocument(doc.exportHwpx()); doc.free(); assert.equal(again.pageCount(), pages);
    const all = Array.from({ length: pages }, (_, i) => again.renderPageSvg(i)).join(''); assert.equal(all.match(/<image/g)?.length, 7, `${perPage}장: 그림 수`); again.free();
  }
  const plain = buildAlbum(HwpDocument, photos.slice(0, 1), { captions: false }); assert.equal(plain.pageCount(), 1); plain.free();
  assert.deepEqual(fitIn(400, 300, 100, 100), [100, 75]);
});
test('얼굴 찾기 엔진이 켜지고, 빈 그림에서는 찾지 않는다', async () => {
  const x = (await WebAssembly.instantiate(fs.readFileSync('vendor/openduru-faces/faces.wasm'), {})).instance.exports, px = new Uint8Array(64 * 64 * 4).fill(180);
  const p = x.room(px.length), out = x.room(400); new Uint8Array(x.memory.buffer).set(px, p);
  assert.equal(x.faces(p, 64, 64, 0.6, out, 20), 0);
});
// 화소까지 도는 작은 그림판: 네모와 둥근 꼴로 자르기, 옮기기·돌리기·배율, 가장 가까운 점으로 그리기
class Soft {
  constructor(w = 0, h = 0) { this.W = w; this.H = h; this.fit(); } fit() { this.px = new Uint8ClampedArray(this.W * this.H * 4); this.g = null; }
  get width() { return this.W; } set width(v) { this.W = v; this.fit(); } get height() { return this.H; } set height(v) { this.H = v; this.fit(); }
  getContext() {
    if (this.g) return this.g; const c = this; let m = [1, 0, 0, 1, 0, 0], clip = null, path = null; const old = [];
    const inv = (x, y) => { const [a, b, p, q, e, f] = m, d = a * q - b * p; return [(q * (x - e) - p * (y - f)) / d, (a * (y - f) - b * (x - e)) / d]; };
    const paint = (dx, dy, dw, dh, of) => { for (let y = 0; y < c.H; y++) for (let x = 0; x < c.W; x++) { const [u, v] = inv(x + 0.5, y + 0.5); if (u < dx || v < dy || u >= dx + dw || v >= dy + dh || (clip && !clip(x + 0.5, y + 0.5))) continue; c.px.set(of((u - dx) / dw, (v - dy) / dh), (y * c.W + x) * 4); } };
    const g = this.g = { save: () => old.push([[...m], clip]), restore: () => { [m, clip] = old.pop(); }, translate: (x, y) => { m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; }, scale: (x, y) => { m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]]; }, rotate: (a) => { const [p, q, r, s] = m, k = Math.round(Math.cos(a)), n = Math.round(Math.sin(a)); m = [p * k + r * n, q * k + s * n, r * k - p * n, s * k - q * n, m[4], m[5]]; },
      beginPath() {}, rect: (x, y, w, h) => { path = (u, v) => u >= x && v >= y && u < x + w && v < y + h; }, ellipse: (x, y, a, b) => { path = (u, v) => ((u - x) / a) ** 2 + ((v - y) / b) ** 2 <= 1; }, clip() { const p = path, now = [...m]; clip = (x, y) => { const keep = m; m = now; const [u, v] = inv(x, y); m = keep; return p(u, v); }; }, clearRect() { c.px.fill(0); },
      fillRect: (x, y, w, h) => { const t = /rgb\((\d+),(\d+),(\d+)\)/.exec(g.fillStyle).slice(1).map(Number); paint(x, y, w, h, () => [...t, 255]); },
      drawImage: (s, ...a) => { const [sx, sy, sw, sh, dx, dy, dw, dh] = a.length > 4 ? a : [0, 0, s.width, s.height, a[0], a[1], a[2] ?? s.width, a[3] ?? s.height]; paint(dx, dy, dw, dh, (u, v) => { const i = (Math.floor(sy + v * sh) * s.width + Math.floor(sx + u * sw)) * 4; return s.px.subarray(i, i + 4); }); }, getImageData: () => ({ data: c.px }) };
    return g;
  }
}
test('모자이크에는 가린 자리의 화소가 들어가지 않는다', async () => {
  const { around, dice, fakeCells } = await import('../src/photo/model.js'), W = 160, H = 120, face = { kind: 'hide', how: 'mosaic', oval: true, seed: 7, x: 40.3, y: 30.6, w: 36.5, h: 44.2 }, beside = { kind: 'hide', how: 'mosaic', seed: 9, x: 80, y: 30, w: 34, h: 40 };
  const inside = (m, x, y) => (m.oval ? [0, 1].some((i) => [0, 1].some((j) => ((x + i - m.x - m.w / 2) / (m.w / 2)) ** 2 + ((y + j - m.y - m.h / 2) / (m.h / 2)) ** 2 < 1)) : x + 1 > m.x && x < m.x + m.w && y + 1 > m.y && y < m.y + m.h); // 조금이라도 걸친 화소까지
  const photo = (salt, marks) => { const c = new Soft(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = marks.some((m) => inside(m, x, y)) ? salt : 0; c.px.set([(x * 3 + s * 89) % 256, (y * 5 + s * 131) % 256, (x + y + s * 57) % 256, 255], (y * W + x) * 4); } return c; };
  globalThis.document = { createElement: () => new Soft() };
  try {
    const { base, drawMarks, finish } = await import('../src/photo/draw.js');
    for (const marks of [[face], [{ ...face, oval: false }], [face, beside], [{ ...face, x: 0, y: 0, w: W, h: H, oval: false }]]) {
      const st = { ...fresh(), marks }, [a, b] = [1, 2].map((salt) => finish(photo(salt, marks), st)); assert.deepEqual(a.px, b.px, '가린 안쪽만 다른 두 사진'); assert.equal(a.photo, null);
      const raw = photo(1, marks); let same = 0, all = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (marks.some((m) => inside(m, x, y))) { all++; const i = (y * W + x) * 4; if ([0, 1, 2].every((j) => a.px[i + j] === raw.px[i + j])) same++; } assert.ok(same / all < 0.02, `${same}/${all}`);
      const other = finish(photo(1, marks), { ...st, marks: marks.map((m) => ({ ...m, seed: m.seed + 1 })) }); assert.notDeepEqual(a.px, other.px, '수가 다르면 무늬도 다르다');
    }
    // 화면은 줄인 바탕에 그린다: 배율이 달라도, 돌려도 저장한 것과 같은 칸
    for (const turn of [0, 90, 180, 270]) {
      let st = { ...fresh(), marks: [face, beside] }; for (let i = 0; i < turn / 90; i++) st = rotate(st, 1, W, H); const raw = photo(1, [face, beside]), out = finish(raw, st), small = base(raw, st, 0.5), g = small.getContext('2d'); g.scale(0.5, 0.5); drawMarks(g, st.marks, small);
      const m = st.marks[0], twin = finish(photo(2, [face, beside]), st); assert.deepEqual(out.px, twin.px, `${turn}도`); for (const [u, v] of [[0.5, 0.42], [0.42, 0.58], [0.6, 0.6]]) { const x = Math.floor((m.x + m.w * u) / 2) * 2, y = Math.floor((m.y + m.h * v) / 2) * 2, i = (y * out.W + x) * 4, j = (y / 2 * small.W + x / 2) * 4; assert.ok([0, 4, out.W * 4, out.W * 4 + 4].some((k) => [0, 1, 2].every((c) => out.px[i + k + c] === small.px[j + c])), `${turn} ${u} ${v}`); }
    }
  } finally { delete globalThis.document; }
  for (const r of around(face, [face, beside], W, H)) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) assert.ok(!inside(face, x, y) && !inside(beside, x, y), `${x},${y}`);
  assert.ok(around(face, [face, beside], W, H).length > 8); assert.deepEqual(around({ ...face, x: 0, y: 0, w: W, h: H }, [], W, H), []);
  assert.equal(fakeCells(6, 7, [[200, 150, 120]], 3).length, 42); assert.deepEqual(fakeCells(6, 7, [], 3), fakeCells(6, 7, [], 3)); assert.notEqual(dice(), dice());
});
test('가린 사진을 저장하면 작은 미리 보기와 찍은 정보가 남지 않는다', () => {
  const src = fs.readFileSync('src/photo/edit-ui.js', 'utf8'), draw = fs.readFileSync('src/photo/draw.js', 'utf8'); // 저장은 다시 그린 그림판에서만 만든다. 원본 바이트나 머리글을 붙이지 않는다
  assert.match(src, /const c = finish\(b, f\.st\);[^\n]*const bytes = await toBytes\(c, mimes\[i\], 0\.92\);[^\n]*await out\.put\(names\[i\], bytes\)/); assert.ok(!/withDate|stripJpeg/.test(src)); assert.ok(!/shrinkTo\(cut|getImageData\(m\./.test(draw));
  assert.match(src, /opt = \{ how: 'mosaic'/, '기본은 모자이크'); assert.match(src, /hideMark = \(r, oval, seed = dice\(\)\) => \(\{ kind: 'hide', oval, seed, how: opt\.how/, '무늬를 정하는 수를 표시에 담아 저장한 결과가 화면과 같다'); assert.match(src, /hideMark\(r, false, drag\.seed\)/, '끄는 동안 무늬가 바뀌지 않는다');
});
test('저장할 때 가리는 자리가 화면에서 본 자리와 같다', async () => {
  const drawn = [];
  const make = () => { let m = [1, 0, 0, 1, 0, 0]; const old = [], g = new Proxy({}, { set: () => true, get: (_, k) => ({
    save: () => old.push([...m]), restore: () => { m = old.pop(); }, translate: (x, y) => { m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; }, scale: (x, y) => { m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]]; },
    rotate: (a) => { const [p, q, r, s] = m, c = Math.cos(a), n = Math.sin(a); m = [p * c + r * n, q * c + s * n, r * c - p * n, s * c - q * n, m[4], m[5]]; }, fillRect: (x, y, w, h) => drawn.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], m[0] * w, m[3] * h].map(Math.round)),
  })[k] || (() => {}) }); return { width: 0, height: 0, getContext: () => g }; };
  globalThis.document = { createElement: make };
  try {
    const { finish } = await import('../src/photo/draw.js');
    for (const turn of [0, 90, 180, 270]) finish({ width: 400, height: 300 }, { turn, crop: { x: 5, y: 5, w: 200, h: 200 }, marks: [{ kind: 'hide', how: 'color', color: '#000', x: 20, y: 30, w: 40, h: 50 }] });
    assert.deepEqual(drawn, Array(4).fill([20, 30, 40, 50]));
  } finally { delete globalThis.document; }
});
test('글자 가리기는 옆 글자가 시작하는 데까지만 덮고, 가릴 글자는 남기지 않는다', () => {
  // 흰 바탕에 폭 20인 글자 다섯(사이 4). 가운데 글자의 왼쪽 반에는 얇은 틈이 있다
  const W = 200, H = 40, data = new Uint8ClampedArray(W * H * 4).fill(255), box = (x, w) => { for (let y = 8; y < 32; y += y % 4 === 1 ? 3 : 1) for (let i = x; i < x + w; i++) data.set([0, 0, 0, 255], (y * W + i) * 4); };
  for (const x of [10, 34, 82, 106]) box(x, 20); box(58, 7); box(67, 11);
  const gap = gapFinder({ data, width: W, height: H }), at = [20, 44, 68, 92, 116], each = at.map((x, i) => { const from = i ? at[i - 1] + 1 : x, to = i < 4 ? at[i + 1] : x + 1; return [from, 6, to - from, 28]; });
  const [[x, , w]] = findNames([[['가나다라마', 20, 6, 97, 28, each]]], ['다'], gap); assert.ok(x >= 53 && x <= 57, `왼쪽 ${x}`); assert.ok(x + w >= 78 && x + w <= 83, `오른쪽 ${x + w}`);
  const [[x2, , w2]] = findNames([[['가나다라마', 20, 6, 97, 28, each]]], ['가나다라마'], gap); assert.ok(x2 <= 10 && x2 + w2 >= 126, '낱말 끝의 글자도 다 덮는다');
  const noisy = data.map((v, i) => (i % 4 === 3 ? 255 : (i >> 2) % 3 ? 0 : 255)); assert.equal(gapFinder({ data: noisy, width: W, height: H })(68, 45, 6, 34), null, '바탕이 고르지 않으면 넉넉히 가리는 쪽으로');
});
