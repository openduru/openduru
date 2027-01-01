// 탭 차례와 최근 문서 고정
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { movedTo, onBar, recentOrder, takeBlank } from '../src/ui/tab-order.js';

test('탭을 놓은 자리로 옮긴다', () => {
  assert.deepEqual(movedTo(['가', '나', '다'], '가', 2), ['나', '다', '가']); assert.deepEqual(movedTo(['가', '나', '다'], '다', 0), ['다', '가', '나']);
  assert.deepEqual(movedTo(['가', '나'], '나', 9), ['가', '나']); assert.deepEqual(movedTo(['가', '나', '다'], '나', 1), ['가', '나', '다']);
});
test('고정한 최근 문서는 위에 있고 밀려나지 않는다', () => {
  const list = Array.from({ length: 20 }, (_, i) => ({ path: `${i}`, ...(i === 19 ? { pin: true } : {}) })), out = recentOrder(list);
  assert.equal(out[0].path, '19'); assert.equal(out.length, 13); assert.deepEqual(out.slice(1, 4).map((r) => r.path), ['0', '1', '2']);
});
test('새 탭에서 연 파일은 그 자리에 들어가고, 이미 열린 탭으로 옮겨 가면 새 탭이 남는다', () => {
  const home = { kind: 'home' }, a = { kind: 'hwp', seen: true }, blank = { kind: 'home', blank: true, seen: true }, b = { kind: 'pdf', seen: true }, fresh = { kind: 'text' }, list = [home, a, blank, b, fresh];
  assert.deepEqual([home, blank, a].map(onBar), [false, true, true]);
  const after = takeBlank(list, blank, fresh); assert.deepEqual(after.map((t) => list.indexOf(t)), [0, 1, 4, 3]);
  assert.equal(takeBlank(list, blank, b), list); assert.equal(takeBlank(list, blank, home), list); assert.equal(takeBlank(list, a, fresh), list); assert.equal(takeBlank(list, null, fresh), list); assert.equal(takeBlank(list, blank, blank), list);
});
test('끝내기(Alt+X)가 부르는 창 닫기는 권한에 들어 있다', () => {
  assert.match(readFileSync('src/main.js', 'utf8'), /getCurrentWindow\(\)\.close\(\)/); assert.ok(JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8')).permissions.includes('core:window:allow-close'));
});
