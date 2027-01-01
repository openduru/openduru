// 영상 재생: 자막 읽기(SMI, SRT, VTT, ASS)와 이어 보기
import test from 'node:test';
import assert from 'node:assert/strict';
import { clockText, cuesAt, isSub, parseSubs, styled, subText } from '../src/media/subs.js';
import { infoRows } from '../src/media/info.js';
import { forgetWatched, watch, watched } from '../src/media/resume.js';

const b = (s) => new TextEncoder().encode(s), said = (c) => c.lines.map((l) => l.map((x) => x.t).join('')).join('|');

test('SMI: 말마다 나누고, 빈 자막에서 지운다', () => {
  const [ko, en] = parseSubs(b(`<SAMI><HEAD><STYLE><!--
.KRCC {Name:한국어; lang:ko-KR;} .ENCC {Name:English; lang:en-US;}
--></STYLE></HEAD><BODY><SYNC Start=1000><P Class=KRCC>안녕<br><font color=#ff0000>자람</font> &amp; 도담
<P Class=ENCC>Hello
<SYNC Start=2500><P Class=KRCC>&nbsp;
<SYNC Start=4000><P Class=ENCC>&nbsp;<P Class=KRCC>끝</BODY></SAMI>`), 'a.smi');
  assert.deepEqual([ko.label, en.label], ['한국어', '영어']);
  assert.deepEqual(ko.cues.map((c) => [c.a, c.b, said(c)]), [[1, 2.5, '안녕|자람 & 도담'], [4, 9, '끝']]);
  assert.deepEqual(en.cues.map((c) => [c.a, c.b, said(c)]), [[1, 4, 'Hello']]);
  assert.equal(ko.cues[0].lines[1][0].color, '#ff0000');
});
test('옛 한글 자막(CP949)과 UTF-16을 읽는다', () => {
  assert.equal(subText(new Uint8Array([0xc0, 0xda, 0xb6, 0xf7])), '자람');
  assert.equal(subText(new Uint8Array([0xff, 0xfe, 0x90, 0xc7])), '자');
});
test('SRT와 VTT', () => {
  const [s] = parseSubs(b('\ufeff1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>하나</i>\r\n둘\r\n\r\n2\r\n01:00:00,000 --> 01:00:02,000\r\n{\\an8}셋\r\n'), 'a.srt');
  assert.deepEqual(s.cues.map((c) => [c.a, c.b, said(c)]), [[1.5, 3, '하나|둘'], [3600, 3602, '셋']]); assert.equal(s.cues[0].lines[0][0].i, true);
  const [v] = parseSubs(b('WEBVTT\n\n00:01.000 --> 00:02.500 line:0\n가\n'), 'a.vtt'); assert.deepEqual(v.cues.map((c) => [c.a, c.b, said(c)]), [[1, 2.5, '가']]);
});
test('ASS: 꾸밈은 빼고 글만, 그림은 빼고', () => {
  const [s] = parseSubs(b('[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.50,D,,0,0,0,,{\\pos(1,2)}하나, 둘\\N{\\b1}셋\nDialogue: 0,0:00:01.00,0:00:02.00,D,,0,0,0,,{\\p1}m 0 0 l 1 1\n'), 'a.ass');
  assert.deepEqual(s.cues.map((c) => [c.a, c.b, said(c)]), [[1, 2.5, '하나, 둘|셋']]);
});
test('자막 속 태그는 글로도 코드로도 남지 않는다', () => {
  assert.deepEqual(styled('<img src=x onerror=alert(1)>가<script>나</script>'), [[{ t: '가' }, { t: '나' }]]);
  assert.deepEqual(styled('<font color="red;background:url(x)">가</font>'), [[{ t: '가' }]]);
  assert.deepEqual(parseSubs(b('자막이 아닌 글'), 'a.srt'), []); assert.ok(isSub('영화.KO.SMI') && !isSub('영화.mp4'));
});
test('지금 보일 자막', () => {
  const c = [{ a: 1, b: 5 }, { a: 2, b: 3 }, { a: 6, b: 7 }]; assert.deepEqual([cuesAt(c, 0.5).length, cuesAt(c, 2.5).length, cuesAt(c, 3).length, cuesAt(c, 5).length, cuesAt(c, 6).length], [0, 2, 1, 0, 1]);
});
test('이어 보기: 긴 영상만, 다 본 것은 지우고, 100개까지', () => {
  const m = new Map(), st = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }, p = 'C:\\영상\\자람.MP4';
  watch(p, 100, 150, st); assert.equal(watched(p, st), 0, '짧은 영상');
  watch(p, 100.4, 600, st); assert.equal(watched(p.toLowerCase(), st), 100); watch(p, 595, 600, st); assert.equal(watched(p, st), 0, '다 봤다');
  for (let i = 0; i < 130; i++) watch(`${i}.mp4`, 50, 600, st); assert.equal(Object.keys(JSON.parse(m.get('openduru.watched'))).length, 100);
  watch(p, 60, 600, st); forgetWatched(p, st); assert.equal(watched(p, st), 0); forgetWatched(null, st); assert.equal(m.size, 0);
  m.set('openduru.watched', '[1'); assert.equal(watched(p, st), 0);
});
test('때를 적는 법', () => assert.deepEqual([0, 61, 3661, NaN].map(clockText), ['0:00', '1:01', '1:01:01', '0:00']));
test('재생 정보: 아는 것만 줄로, 놓친 프레임과 어긋난 소리는 눈에 띄게', () => {
  const now = { name: '가.mp4', at: 30, length: 60, w: 1920, h: 1080, lost: 0 }, row = (rows, k) => rows.find((r) => r[0] === k);
  assert.deepEqual(infoRows(null, now).map((r) => r[0]), ['파일', '재생', '영상', '놓친 프레임']); assert.match(row(infoRows(null, now), '재생')[1], /0:30 \/ 1:00 \(50%\)/);
  const r = infoRows({ 'video-format': 'hevc', 'video-params/w': '3840', 'video-params/h': '2160', 'container-fps': '59.940060', 'video-params/gamma': 'hlg', 'video-target-params/gamma': 'srgb', 'video-params/hw-pixelformat': 'p010', 'hwdec-current': 'd3d11va', 'frame-drop-count': '3', 'decoder-frame-drop-count': '1', avsync: '0.250', 'audio-codec-name': 'aac', 'audio-params/channel-count': '2' }, now);
  assert.equal(row(r, '영상')[1], 'HEVC(H.265) · 3840×2160 · 59.94fps'); assert.equal(row(r, '색')[1], '10비트 · HDR(HLG)를 SDR로 바꿈'); assert.match(row(r, '영상 풀기')[1], /D3D11VA/);
  assert.deepEqual(row(r, '놓친 프레임').slice(1), ['4 (풀기 1 · 표시 3)', true]); assert.deepEqual(row(r, '소리와 영상 차이').slice(1), ['250ms', true]);
  assert.equal(infoRows({}, { name: '나', at: 0, length: 0 }).some((x) => /NaN|undefined|null/.test(x[1])), false);
});
