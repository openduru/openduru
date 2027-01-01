// 파일을 가져오는 동안: 고르자마자 화면을 막고, 다 올 때까지 막아 두고, 그만두면 늦게 온 것은 열지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';

const gone = [], calls = [];
const bridge = { read: async () => Buffer.from('a').toString('base64'), drop: (p) => gone.push(p), giveUp: () => calls.push('giveUp'), clip: () => '', copyText() {} };
globalThis.window = { DuruAndroid: bridge }; globalThis.document = { createElement: () => ({}), body: { append() {} } };
const { setupNative } = await import('../src/mobile/native.js');
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms)), file = (name) => ({ name, path: name, size: 1, uri: '' });
function app(open = async () => {}) {
  const log = [], stop = { hidden: true };
  setupNative({ stop, opening: () => log.push('막음'), stopped: () => log.push('풀림'), open: async (f) => { log.push(f.name); await open(f); log.push('끝'); }, media: () => log.push('사진'), failed: () => log.push('실패') });
  return { log, stop, send: globalThis.window.duruNative };
}
test('고르자마자 막고, 하나를 연 뒤에도 남은 파일이 있으면 다시 막는다', async () => {
  const a = app(); a.send('coming', { n: 2 }); assert.deepEqual(a.log, ['막음']);
  a.send('open', file('1')); await tick(); assert.deepEqual(a.log, ['막음', '1', '끝', '막음']);
  a.send('failed', { what: 'open' }); await tick(); assert.deepEqual(a.log.slice(4), ['실패']);
});
test('여는 중에 다음 파일이 와도 암호를 묻는 창을 덮지 않는다', async () => {
  let done; const a = app(() => new Promise((r) => { done = r; })); a.send('coming', { n: 2 }); a.send('open', file('1')); await tick();
  a.send('opening', {}); assert.deepEqual(a.log, ['막음', '1']); done(); await tick(); assert.equal(a.log.at(-1), '막음');
});
test('오래 걸리면 취소가 보이고, 누르면 늦게 온 것은 열지 않는다', async () => {
  const a = app(); a.send('coming', { n: 1 }); await tick(3100); assert.equal(a.stop.hidden, false);
  a.stop.onclick(); assert.ok(a.stop.hidden && calls.includes('giveUp')); assert.equal(a.log.at(-1), '풀림');
  a.send('coming', { n: 1 }); a.send('open', file('새것')); await tick(); assert.deepEqual(a.log.slice(2), ['막음', '새것', '끝']);
});
