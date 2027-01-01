// 문서를 여는 동안에는 state.kind를 바꾸지 않는다. 먼저 바꾸면 아직 보고 있는 앞 문서를 새 문서의 종류로 알고 다루다가
// 오류가 나고, 그 뒤로 탭도 옮기지 못한다(한글 문서를 보다가 PDF를 열 때 생긴 일).
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const from = src.indexOf('async function openBytes('), body = src.slice(from, src.indexOf('async function openFile(', from));
assert.ok(from > 0 && body.length > 1000, 'openBytes를 찾음');
assert.doesNotMatch(body, /state\.(kind|adapter)\s*=[^=]/);
assert.doesNotMatch(body, /Object\.assign\(state/);
console.log('문서 여는 동안 종류를 바꾸지 않음: 통과');
