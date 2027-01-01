// 끌어다 놓은 파일을 어디로 보낼지, 그리고 큰 파일을 읽기 전에 막는지
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cannotOpen, dropPlan } from '../src/drop.js';

const go = (names, kind) => { const p = dropPlan(names.map((name) => ({ name, dir: name.endsWith('/') })), kind); return [p.act, p.open.length, p.insert.length, !!p.say]; };
assert.deepEqual(go(['수업.mp4'], 'hwp'), ['insert', 0, 1, false], '고치던 문서에는 넣는다');
assert.deepEqual(go(['녹음.M4A', '사진.jpg'], 'hwp'), ['insert', 0, 2, false]);
assert.deepEqual(go(['안내.hwpx', '안내.pdf'], 'home'), ['open', 2, 0, false], '홈에서는 연다');
assert.deepEqual(go(['안내.hwpx'], 'hwp'), ['open', 1, 0, false]);
const seen = (names, kind) => dropPlan(names.map((name) => ({ name })), kind).media.map((f) => f.name);
assert.deepEqual(go(['수업.mp4'], 'home'), ['open', 0, 0, false], '넣을 문서가 없으면 보기로 연다');
assert.deepEqual(seen(['수업.mp4'], 'pdf'), ['수업.mp4']); assert.deepEqual(seen(['수업.mp4', '사진.heic'], 'hwp'), [], '고치던 문서 위에서는 보기로 열지 않는다');
assert.deepEqual(seen(['안내.hwp', '사진.png'], 'home'), ['사진.png'], '홈에서는 문서도 사진도 연다');
assert.deepEqual(go(['수업.mp4', '사진.png'], 'word'), ['insert', 0, 1, true], '워드에는 그림만');
assert.deepEqual(seen(['녹음.m4a', '교가.mp3'], 'home'), ['녹음.m4a', '교가.mp3'], '문서 위가 아니면 들려준다');
assert.deepEqual(go(['안내.hwp', '사진.png'], 'hwp'), ['open', 1, 0, false]);
assert.deepEqual(go(['2학기.자료/'], 'hwp'), ['convert', 0, 0, false], '폴더는 PDF로 변환');
assert.deepEqual(go(['모름.xyz'], 'hwp'), ['no', 0, 0, true]);
// 열 수 없는 파일
assert.match(cannotOpen('사진.PSD'), /JPG나 PNG/);
assert.equal(cannotOpen('모름.xyz'), '열 수 없는 파일 형식입니다.');

// 큰 파일: 읽지 않고 오류
let read = 0, size = 6e9;
globalThis.window = { __TAURI__: { fs: { stat: async () => ({ size }), readFile: async () => { read++; return new Uint8Array(3); } } } };
const { readPath } = await import('../src/platform.js');
await assert.rejects(readPath('큰.mp4'), (e) => e.tooBig && /5\.6GB/.test(e.message)); assert.equal(read, 0);
size = 3; assert.equal((await readPath('작은.mp4')).length, 3);
size = 60e6; await assert.rejects(readPath('중간.mp4', 50 * 1048576), (e) => e.tooBig); assert.equal(read, 1);

// 앱에서 파일을 읽는 곳은 모두 readPath를 거친다(크기를 보지 않고 읽으면 4GB가 넘는 파일에서 앱이 꺼진다)
const src = fileURLToPath(new URL('../src', import.meta.url)), bad = [];
for (const f of fs.readdirSync(src, { recursive: true })) if (/\.js$/.test(f) && f !== 'platform.js' && /fs\.readFile\(/.test(fs.readFileSync(path.join(src, f), 'utf8'))) bad.push(f);
assert.deepEqual(bad, []);
console.log('끌어다 놓기와 큰 파일 시험 통과');
