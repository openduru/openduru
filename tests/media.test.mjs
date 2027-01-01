// 사진·영상·소리 보기: 형식 목록, 못 여는 까닭, 넓히고 옮기는 셈, TIFF
import assert from 'node:assert/strict';
import fs from 'node:fs';
import UTIF from 'utif';
import { codecs, explain, isMedia, MEDIA, mediaExts, mediaKind, mediaOf, neighbours } from '../src/media/formats.js';
import { fitScale, fitted, loose, pinch, settle, toggle, zoomTo } from '../src/media/zoom.js';
import { marks, soundText } from '../src/media/info.js';
import { mixed } from '../src/media/mix.js';
import { openTiff } from '../src/media/tiff.js';
import { PHOTO_EXTS } from '../src/photo/files.js';
import { SOUND_EXTS } from '../src/sound/model.js';
import { isArchive } from '../src/archive/names.js';
import { DOC_RE } from '../src/drop.js';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

// ---- 형식 목록
assert.deepEqual([mediaKind('여행.HEIC'), mediaKind('수업.mp4'), mediaKind('교가.mp3'), mediaKind('안내.hwp'), mediaKind('mp4')], ['picture', 'video', 'audio', null, null]);
const all = mediaExts(); assert.equal(new Set(all).size, all.length, '같은 확장자가 두 번 없다');
for (const e of all) assert.ok(!DOC_RE.test(`a.${e}`) && !isArchive(`a.${e}`), `${e}는 문서나 압축 파일이 아니다`);
for (const e of [...PHOTO_EXTS, ...SOUND_EXTS]) assert.ok(isMedia(`a.${e}`), `도구가 다루는 ${e}는 볼 수도 있다`);
for (const f of MEDIA.flatMap((g) => g.formats)) assert.ok(f.how !== 'browser' || f.mime, f.ext);
assert.ok(!mediaExts('video', false).includes('wmv') && mediaExts('video').includes('wmv'));
// 앱(Rust)이 허락하는 형식과 같다. 한쪽에만 있으면 앱에서만 열리지 않는다
const rs = read('src-tauri/src/media.rs'), list = (n) => [...new RegExp(`const ${n}: &\\[&str\\] = &\\[([^\\]]+)`).exec(rs)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]).sort();
for (const [n, k] of [['PICTURE', 'picture'], ['VIDEO', 'video'], ['AUDIO', 'audio']]) assert.deepEqual(list(n), mediaExts(k).sort(), n);
// 바로 읽는 주소는 앱이 허락한 파일만. 처음부터 열어 둔 자리가 없다
const conf = JSON.parse(read('src-tauri/tauri.conf.json')).app.security;
assert.deepEqual(conf.assetProtocol, { enable: true, scope: [] });
for (const k of ['script-src', 'connect-src', 'default-src', 'style-src']) assert.ok(!new RegExp(`${k}[^;]*asset`).test(conf.csp), `${k}에서는 파일을 읽지 못한다`);

// ---- 함께 넘겨 볼 것
const dir = ['사진10.jpg', '교가.mp3', '사진2.jpg', '안내.hwp', '영상1.mp4', '녹음.m4a'].map((name) => ({ name }));
assert.deepEqual(neighbours(dir, '사진2.jpg').map((x) => x.name), ['사진2.jpg', '사진10.jpg', '영상1.mp4'], '수의 차례로, 소리와 문서는 빼고');
assert.deepEqual(neighbours(dir, '교가.mp3').map((x) => x.name), ['교가.mp3', '녹음.m4a']);

// ---- 못 여는 까닭
const b = (s) => new TextEncoder().encode(`....${s}....`);
assert.deepEqual(codecs(b('moov'), b('hvc1')), { video: 'HEVC(H.265)', sound: '' });
assert.deepEqual(codecs(b('V_MPEG4/ISO/AVC A_AC3')), { video: '', sound: '돌비(AC-3)' });
{ // MP4·M4A: 줄기에 적힌 형식(stsd)만 믿는다
  const b = (s) => new TextEncoder().encode(s), stsd = (t) => new Uint8Array([...b('....'), 0, 0, 0, 40, ...b('stsd'), 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 24, ...b(t), 0, 0, 0, 0, ...b('ac-3')]);
  assert.deepEqual(codecs(stsd('mp4a')), { video: '', sound: '' }); assert.equal(codecs(stsd('ec-3')).sound, '돌비(E-AC-3)'); assert.equal(codecs(stsd('ac-3')).sound, '돌비(AC-3)'); assert.equal(codecs(stsd('ac-4')).sound, '돌비(AC-4)');
}
assert.deepEqual(codecs(b('avc1 mp4a'), new Uint8Array()), { video: '', sound: '' });
const say = (o) => { const x = explain(o); return `${x.title}\n${x.text}`; };
assert.match(say({ name: 'a.wmv', on: 'windows' }), /WMV 파일을 재생할 수 없습니다\nMP4로 바꾼 뒤 여십시오\.$/);
assert.doesNotMatch(say({ name: 'a.wmv' }), /다른 앱에서 열기/);
assert.match(say({ name: 'a.mp4', what: 'picture', video: 'HEVC(H.265)', on: 'windows' }), /그림을 표시하지 못했습니다[^]*HEVC 비디오 확장/);
assert.doesNotMatch(say({ name: 'a.mp4', what: 'picture', video: 'HEVC(H.265)', on: 'mac' }), /마이크로소프트/);
assert.match(say({ name: 'a.mkv', on: 'mac' }), /MKV 파일을 재생할 수 없습니다\nMP4로 바꾼 뒤 여십시오\.$/);
assert.match(say({ name: 'a.mkv', on: 'windows' }), /깨졌거나 덜 받은 파일/);
assert.doesNotMatch(say({ name: 'a.mp4', what: 'picture', video: 'HEVC(H.265)', on: 'android' }), /스토어/);
assert.match(say({ name: 'a.mkv', what: 'sound', sound: 'DTS' }), /소리를 재생하지 못했습니다[^]*DTS/);
assert.match(say({ name: 'a.mp4' }), /깨졌거나/); assert.match(say({ name: 'a.jpg' }), /사진을 열지 못했습니다/); assert.match(say({ name: 'a.wma' }), /MP3나 M4A로/);
for (const name of all.map((e) => `a.${e}`)) assert.doesNotMatch(say({ name }), /소리은|소리을|영상는|undefined/, name);
assert.equal(mediaOf('a.tif').how, 'tiff');

// ---- 윈도우의 영상 재생기(mpv)
assert.match(say({ name: 'a.avi', on: 'windows', mpv: true }), /깨졌거나 덜 받은/);
{
  const rs = read('src-tauri/src/mpv.rs'), must = rs.slice(rs.indexOf('const MUST'), rs.indexOf('const MAY'));
  for (const [k, v] of [['config', 'no'], ['load-scripts', 'no'], ['access-references', 'no'], ['load-unsafe-playlists', 'no'], ['demuxer-lavf-o', 'protocol_whitelist=file'], ['stream-lavf-o', 'protocol_whitelist=file'], ['ordered-chapters', 'no']]) assert.ok(must.includes(`("${k}", "${v}")`), `${k}는 반드시 꺼야 한다`);
  assert.match(rs, /crate::media::playable\(&path\)/, '허락한 영상만 연다'); assert.match(rs, /_ => false,\s*\}\s*\}\s*\/\/\/ 지금 그림/, '적지 않은 명령은 듣지 않는다');
  // 화면이 부르는 이름은 모두 mpv.rs에 있다
  const js = read('src/media/mpv-player.js'), names = [...js.matchAll(/\bset\('([a-z-]+)'/g)].map((m) => m[1]), arms = rs.slice(rs.indexOf('match what.as_str()'), rs.indexOf('/// 지금 그림을 PNG로')); assert.ok(names.length > 10);
  assert.deepEqual([...new Set(names)].filter((n) => !arms.includes(`"${n}"`)), []);
  const files = Object.keys(JSON.parse(read('src-tauri/tauri.windows.conf.json')).bundle.resources); for (const f of ['libmpv-2.dll', 'NOTICE.txt', 'LGPL-2.1.txt', 'LGPL-3.0.txt', 'GPL-3.0.txt']) assert.ok(files.includes(`mpv/${f}`), f);
  for (const f of ['README.md', 'README.en.md', 'docs/BUILD-windows.md', '.github/workflows/windows.yml']) if (!read(f).includes('node tools/mpv/get.mjs')) throw new Error(`${f}: 영상 재생기를 받는 명령이 없다`);
  assert.ok(read('tools/mpv/get.mjs').includes(/SHA-256 +([0-9a-f]{64})/.exec(read('src-tauri/mpv/NOTICE.txt'))[1]), '고지와 받는 도구의 지문이 같다');
  const { trackNames } = await import('../src/media/mpv-player.js');
  assert.deepEqual(trackNames([{ id: 1, type: 'video' }, { id: 1, type: 'audio', lang: 'eng', selected: true }, { id: 2, type: 'audio', lang: 'ko-KR', title: '해설' }, { id: 3, type: 'audio' }], 'audio').map((t) => [t.id, t.label, t.ko, t.on]), [[1, '영어', false, true], [2, '한국어 · 해설', true, false], [3, '소리 3', false, false]]);
}

// ---- 넓히고 옮기기
const p = { w: 4000, h: 3000 }, room = { w: 1000, h: 600 };
near(fitScale(p, room), 0.2); near(fitScale(p, room, 90), 0.15); near(fitScale({ w: 100, h: 50 }, room), 1); near(fitScale({ w: 100, h: 50 }, room, 0, 3), 3);
const v = fitted(p, room); assert.ok(!loose(v, p, room));
const z = zoomTo(v, 1, 100, 50, p, room); near(z.k, 1); near((100 - z.x) / z.k, 100 / 0.2); near((50 - z.y) / z.k, 50 / 0.2); assert.ok(loose(z, p, room)); // 손가락 아래의 점이 그대로다
const edge = settle({ ...z, x: 9e9, y: -9e9 }, p, room); near(edge.x, 1500); near(edge.y, -1200); // 가장자리에서 멈춘다
near(zoomTo(v, 1000, 0, 0, p, room).k, 32); near(zoomTo(v, 0, 0, 0, p, room).k, 1 / 8);
const two = pinch(v, [[-50, 0], [50, 0]], [[-100, 20], [100, 20]], p, room); near(two.k, 0.4); assert.equal(two.fit, false);
const big = toggle(v, 0, 0, p, room); near(big.k, 1); assert.deepEqual(toggle(big, 0, 0, p, room), v); near(toggle(fitted({ w: 100, h: 50 }, room), 0, 0, { w: 100, h: 50 }, room).k, 2.5);

// ---- TIFF
const px = new Uint8Array(3 * 2 * 4).map((_, i) => (i % 4 === 3 ? 255 : i * 9)), t = openTiff(new Uint8Array(UTIF.encodeImage(px, 3, 2)));
assert.equal(t.pages, 1); const g = t.page(0); assert.deepEqual([g.width, g.height, ...g.data], [3, 2, ...px]);
const fixture = (n) => new Uint8Array(fs.readFileSync(new URL(`fixtures/media/${n}`, import.meta.url))), fax = openTiff(fixture('fax.tif'));
assert.equal(fax.pages, 3); const last = fax.page(2); assert.deepEqual([last.width, last.height], [400, 560]); assert.ok(last.data.includes(0) && last.data.includes(255));
assert.equal(codecs(fixture('hevc.mp4')).video, 'HEVC(H.265)'); assert.equal(codecs(fixture('h264-ac3.mkv')).sound, '돌비(AC-3)');
for (const n of ['h264.mp4', 'h264.mov', 'h264.mkv', 'vp9.webm', 'av1.mp4']) assert.deepEqual(codecs(fixture(n)), { video: '', sound: '' }, n);
assert.throws(() => openTiff(new Uint8Array([1, 2, 3, 4])), /TIFF|그림/);
// ---- 음악: 섞어 듣는 차례와 형식 표시
assert.deepEqual(mixed(null, ['a', 'b', 'c'], 'b', () => 0), ['b', 'c', 'a'], '지금 것부터 섞는다');
assert.deepEqual(mixed(['b', 'c', 'a'], ['a', 'b', 'c'], 'c'), ['b', 'c', 'a'], '이미 섞은 차례는 그대로다');
assert.deepEqual(mixed(['b', 'c', 'a'], ['a', 'b', 'd'], 'b', () => 0), ['b', 'd', 'a'], '빠진 것은 빼고 새것은 뒤에 끼운다');
assert.equal(soundText({ 'audio-codec-name': 'aac', 'audio-bitrate': '256000', 'audio-params/samplerate': '48000', 'audio-params/channel-count': '2' }), 'AAC · 256kbps · 48kHz · 스테레오'); assert.equal(soundText(null), '');
assert.deepEqual(marks({ 'hwdec-current': 'd3d11va', 'video-format': 'hevc', 'video-params/gamma': 'pq', 'audio-codec-name': 'aac' }), ['GPU', 'HEVC', 'HDR', 'AAC']); assert.deepEqual(marks({ 'hwdec-current': 'no' }), []);
console.log('사진·영상·소리 보기 시험 통과');
