// 웹에서 화면 고르기와 원래 파일에 저장하기(src/web)
import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { deviceOf } from '../src/web/start.js';
import { canSaveInPlace, dropHandles, mayWrite, pickFiles, pickSave, writeTo } from '../src/web/files.js';
import { safeLink } from '../src/web/link.js';
import { fetchPacked } from '../src/web/engine-file.js';

test('기기에 맞는 화면', () => {
  assert.equal(deviceOf(false, { width: 1366, height: 768 }), 'pc');
  assert.equal(deviceOf(false, { width: 1024, height: 500 }), 'pc'); // 낮은 화면이어도 마우스가 있으면 컴퓨터
  assert.equal(deviceOf(true, { width: 820, height: 1180 }), 'tablet');
  assert.equal(deviceOf(true, { width: 1180, height: 820 }), 'tablet'); // 돌려도 같다
  assert.equal(deviceOf(true, { width: 390, height: 844 }), 'phone');
});
test('원래 파일에 저장할 수 없는 브라우저는 내려받기로', async () => {
  assert.equal(canSaveInPlace(), false); assert.equal(await pickFiles(), null); assert.deepEqual(await dropHandles([]), []);
});
test('그만두면 null, 다른 오류는 알린다', async () => {
  globalThis.window = { showSaveFilePicker: async () => { throw new DOMException('', 'AbortError'); } };
  assert.equal(await pickSave('a.hwpx'), null);
  window.showSaveFilePicker = async () => { throw new DOMException('', 'SecurityError'); };
  await assert.rejects(pickSave('a.hwpx'), { name: 'SecurityError' }); delete globalThis.window;
});
test('허락을 받은 파일에만 쓴다', async () => {
  const h = (now, then) => ({ queryPermission: async () => now, requestPermission: async () => then });
  assert.equal(await mayWrite(h('granted')), true); assert.equal(await mayWrite(h('prompt', 'granted')), true); assert.equal(await mayWrite(h('prompt', 'denied')), false);
});
test('쓰다 멈추면 그만두어 있던 파일을 지킨다', async () => {
  let aborted = false, closed = false; const w = { write: async () => { throw new Error('자리 없음'); }, close: async () => { closed = true; }, abort: async () => { aborted = true; } };
  await assert.rejects(writeTo({ createWritable: async () => w }, new Uint8Array(1)), /자리 없음/); assert.ok(aborted && !closed);
});
test('눌러 둔 한글 엔진을 푼다', async () => {
  const was = globalThis.fetch, wasm = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0);
  globalThis.fetch = async () => new Response(gzipSync(wasm)); const r = await fetchPacked('x');
  assert.equal(r.headers.get('content-type'), 'application/wasm'); assert.deepEqual(new Uint8Array(await r.arrayBuffer()), wasm);
  globalThis.fetch = async () => new Response('', { status: 404 }); await assert.rejects(fetchPacked('x'), /내려받지 못했습니다/); globalThis.fetch = was;
});
test('문서 속 주소는 웹 주소와 전자 우편만 연다', () => {
  for (const ok of ['https://a.kr/x?q=1&b=2#z', 'http://한글.kr/', 'mailto:a@b.kr']) assert.ok(safeLink(ok), ok);
  for (const no of ['file:///c:/a.exe', 'javascript:alert(1)', 'data:text/html,x', 'blob:https://a.kr/1', 'https:///x', 'https://a.kr/" /c', 'https://a.kr b', '\\\\srv\\x', 'https://', 'java\nscript:x']) assert.ok(!safeLink(no), no);
});
