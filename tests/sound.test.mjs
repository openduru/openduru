// 소리 도구: 시각 읽기, 조용한 곳, 나누기, 만들 소리의 꼴, 엔진으로 자르고 잇기
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { Clip, Mix } from '../vendor/openduru-sound/sound.js';
import { canSound, clock, columns, floatWav, gainOf, job, lossOf, loudPart, outNames, seconds, shape, split, total, trim, wavSize } from '../src/sound/model.js';

await init({ module_or_path: fs.readFileSync('vendor/openduru-sound/sound_bg.wasm') });
const open = (bytes) => { const c = new Clip(bytes); while (c.read(100) < 1); return c; }, file = (n) => open(new Uint8Array(fs.readFileSync(`tests/fixtures/sound/${n}`)));
const src = (c, name = '가.mp3') => ({ key: name, name, rate: c.rate, channels: c.channels, seconds: c.seconds, loud: c.loud ?? null, peaks: c.peaks() });
const piece = (s, from, to, more = {}) => ({ src: s, from, to, gain: 0, fadeIn: 0, fadeOut: 0, ...more });
function run(j, clips) { const m = new Mix(j.rate, j.channels, j.kbps, j.gap); for (const p of j.pieces) m.add(clips[p.key], p.from, p.to, p.gain, p.fadeIn, p.fadeOut); const parts = []; for (let b; (b = m.step());) parts.push(Buffer.from(b)); const out = Buffer.concat(parts), h = Buffer.from(m.head()); h.copy(out); m.free(); return new Uint8Array(out); }

test('시각을 적고 읽는다', () => {
  assert.deepEqual([clock(83.44), clock(0), clock(3723), clock(59.96), clock(59.6, false)], ['1:23.4', '0:00.0', '1:02:03.0', '1:00.0', '1:00']);
  assert.deepEqual(['1:23.4', '83.4', '1분 23초', '1:02:03', ' 5초 ', '2분'].map(seconds), [83.4, 83.4, 83, 3723, 5, 120]);
  assert.deepEqual(['', '가나', '1:2:3:4', '-3', ':', '1:'].map(seconds), [null, null, null, null, null, null]);
});
test('조용한 곳을 빼되 조금 남긴다', () => {
  const p = new Uint8Array(1000); p.fill(200, 300, 700); p.fill(2, 0, 300);
  const [a, b] = loudPart(p, 0, 10); assert.ok(Math.abs(a - 2.9) < 0.011 && Math.abs(b - 7.2) < 0.011, `${a} ${b}`);
  assert.deepEqual(loudPart(p, 4, 6), [4, 6]); assert.equal(loudPart(p, 0, 2), null); assert.equal(Math.max(...columns(p, 77)), Math.fround(200 / 255));
});
test('나누기와 자르는 자리', () => {
  const s = { name: '교가.mp3', seconds: 10 }, c = piece(s, 1, 9, { fadeIn: 2, fadeOut: 3 }), [x, y] = split(c, 4);
  assert.deepEqual([x.from, x.to, x.fadeIn, x.fadeOut, y.from, y.to, y.fadeIn, y.fadeOut], [1, 4, 2, 0, 4, 9, 0, 3]); assert.equal(split(c, 1.01), null);
  assert.equal(trim({ ...c }, 'from', 20).from, 8.95); assert.equal(trim({ ...c }, 'to', 20).to, 10); assert.equal(trim({ ...c }, 'to', 0).to, 1.05);
  assert.deepEqual(outNames([x, y, piece({ name: '종.wav' }, 0, 1)], 'mp3'), ['교가 1.mp3', '교가 2.mp3', '종.mp3']); assert.ok(canSound('수업.MP4') && canSound('a.b.m4a') && !canSound('표.xlsx') && !canSound('mp3'));
});
test('만들 소리의 꼴', () => {
  const s = (rate, channels) => piece({ rate, channels, loud: -26 }, 0, 1);
  assert.deepEqual(shape([s(22050, 1), s(22050, 1)], true), { rate: 22050, channels: 1 }); assert.deepEqual(shape([s(22050, 1), s(44100, 2)], true), { rate: 44100, channels: 2 });
  assert.deepEqual(shape([s(96000, 2)], true), { rate: 48000, channels: 2 }); assert.deepEqual(shape([s(96000, 2)], false), { rate: 96000, channels: 2 });
  assert.equal(gainOf(s(44100, 1), true), 10); assert.equal(gainOf(s(44100, 1), false), 0); assert.equal(gainOf({ gain: 3, src: { loud: -90 } }, true), 23);
});
test('자르고 겹쳐 이은 MP3', () => {
  const clips = { 'ㄱ.mp3': file('오르는소리.mp3'), 'ㄴ.ogg': file('두줄.ogg') }, a = src(clips['ㄱ.mp3'], 'ㄱ.mp3'), b = src(clips['ㄴ.ogg'], 'ㄴ.ogg'), list = [piece(a, 2, 5, { fadeIn: 1 }), piece(b, 0, 2), piece(a, 6, 8, { fadeOut: 1 })];
  for (const gap of [0, -0.5, 1]) {
    const back = open(run(job(list, { even: true, kbps: 128, gap }), clips)); assert.equal(back.codec, 'mp3'); assert.equal(back.rate, 48000); assert.equal(back.channels, 2);
    assert.ok(Math.abs(back.seconds - total(list, gap)) < 0.01, `${gap}: ${back.seconds} ${total(list, gap)}`); assert.ok(Math.abs(back.loud + 16) < 1.5, `크기 ${back.loud}`); back.free();
  }
});
test('WAV의 크기를 만들기 전에 안다', () => {
  const clips = { 'ㄱ.mp3': file('오르는소리.mp3'), 'ㄴ.ogg': file('두줄.ogg') }, a = src(clips['ㄱ.mp3'], 'ㄱ.mp3'), b = src(clips['ㄴ.ogg'], 'ㄴ.ogg'), list = [piece(a, 2, 5.003, { gain: 6 }), piece(b, 0.1, 2), piece(a, 6, 8)];
  for (const gap of [0, -0.5, 1]) {
    const j = job(list, { even: true, kbps: 0, gap }), out = run(j, clips), m = new Mix(j.rate, j.channels, 0, gap); for (const p of j.pieces) m.add(clips[p.key], p.from, p.to, p.gain, 0, 0);
    assert.equal(44 + m.total() * j.channels * 2, out.length, '엔진'); m.free(); assert.ok(Math.abs(wavSize(list, gap) - out.length) < 64, `${gap}: ${wavSize(list, gap)} ${out.length}`);
  }
});
test('브라우저가 풀어 준 소리도 엔진이 읽는다', () => {
  const l = Float32Array.from({ length: 24000 }, (_, i) => Math.sin(i / 10) * 0.25), c = open(floatWav([l, l.map((v) => v / 2)], 24000));
  assert.deepEqual([c.rate, c.channels, c.seconds, c.peaks()[50]], [24000, 2, 1, 64]);
});
test('읽지 못한 소리를 저장 전에 알린다', () => {
  const d = new Uint8Array(fs.readFileSync('tests/fixtures/sound/두줄.wav')), cut = open(d.slice(0, d.length * 0.6)), ok = file('두줄.wav'), of = (c, name) => ({ ...src(c, name), missing: c.missing, broken: c.broken });
  assert.ok(Math.abs(cut.missing - 0.8) < 0.05, `${cut.missing}`); assert.ok(ok.missing < 0.05);
  const s = of(cut, '잘림.wav'), list = [piece(of(ok, '좋음.wav'), 0, 2), piece(s, 0, 1), piece(s, 0.5, 1), { src: { name: '못 엶.mp3' }, bad: '열 수 없는 소리 파일입니다.' }, piece({ name: '멈춤.mkv', broken: true, missing: 0 }, 0, 1)];
  assert.deepEqual(lossOf(list), ['잘림.wav: 읽지 못한 부분 0:00.8', '못 엶.mp3: 저장에서 제외', '멈춤.mkv: 중간까지만 읽음']); assert.deepEqual(lossOf(list.slice(0, 1)), []);
});
test('만든 소리로 원본을 덮어쓰지 않는다', async () => {
  const wrote = [], info = { 'c:\\소리\\녹음.mp3': [900, 5], 'z:\\녹음.mp3': [900, 5], 'c:\\소리\\다른.mp3': [900, 7] }; let to = '';
  globalThis.window = { __TAURI__: { dialog: { save: async () => to }, fs: { stat: async (p) => { const f = info[p.replace(/\//g, '\\').toLowerCase()]; if (!f) throw new Error('없음'); return { size: f[0], mtime: new Date(f[1]) }; }, exists: async () => false, writeFile: async (p) => { wrote.push(p); } } } };
  try {
    const { saveBytes } = await import('../src/platform.js'), opts = { keep: ['C:\\소리\\녹음.mp3'] };
    for (to of ['C:\\소리\\녹음.mp3', 'c:/소리/녹음.MP3', 'Z:\\녹음.mp3']) await assert.rejects(saveBytes(new Uint8Array(3), '소리.mp3', opts), (e) => e.isSource === true, to);
    assert.deepEqual(wrote, []);
    for (to of ['C:\\소리\\다른.mp3', 'C:\\소리\\새것.mp3']) assert.ok(await saveBytes(new Uint8Array(3), '소리.mp3', opts));
    assert.equal(wrote.length, 2); to = null; assert.equal(await saveBytes(new Uint8Array(3), '소리.mp3', opts), false);
  } finally { delete globalThis.window; }
});
