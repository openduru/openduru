// 편집 화면 시험(화면 없는 크롬으로 실제 앱을 눌러 본다). npm test에는 넣지 않는다(크롬이 필요).
// 준비: npx vite build
// 실행: CHROME=/경로/chrome-headless-shell node tests/edit-e2e.mjs [화면그림.png]
// 크롬 개발자 도구 규약(CDP)을 웹소켓으로 직접 쓴다(추가 패키지 없음).
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const CHROME = process.env.CHROME;
if (!CHROME) { console.log('CHROME 환경 변수가 없어 건너뜀'); process.exit(0); }
const PORT = 4300 + Math.floor(Math.random() * 500);
const DBG = PORT + 1000;
const shot = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const preview = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const chrome = spawn(CHROME, [`--remote-debugging-port=${DBG}`, '--no-sandbox', '--no-proxy-server', '--user-data-dir=/tmp/od-edit-e2e', '--window-size=1500,1000', '--lang=ko-KR', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch { /* */ } try { preview.kill(); } catch { /* */ } };
process.on('exit', cleanup);

let pass = 0;
const ok = async (name, fn) => { await fn(); pass++; console.log('  ✓', name); };

async function waitFor(fn, ms = 15000) {
  const t = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch { /* 아직 */ } if (Date.now() - t > ms) throw new Error('시간 초과'); await sleep(150); }
}

const target = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json()).find((t) => t.type === 'page'));
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); if (d.error) rej(new Error(d.error.message)); else res(d.result); }
  if (d.method === 'Runtime.exceptionThrown') logs.push('예외: ' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') logs.push('console.error: ' + d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
});
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const click = async (x, y, count = 1, mods = 0) => {
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: count, modifiers: mods });
};
const clickSel = async (sel) => { const r = await js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`); await click(r[0], r[1]); };
const KEYS = { Enter: 13, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40, Home: 36, End: 35, Escape: 27, Tab: 9 };
const key = async (k, mods = 0) => {
  const code = KEYS[k] || k.toUpperCase().charCodeAt(0);
  const base = { key: k, code: KEYS[k] ? k : `Key${k.toUpperCase()}`, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: mods };
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
};
const CTRL = 2, SHIFT = 8;

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
await waitFor(async () => (await fetch(`http://127.0.0.1:${PORT}/`)).ok, 30000); // 미리보기 서버가 뜰 때까지
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
await waitFor(() => js(`!!window.__openduru && !!document.getElementById('btn-sample').onclick`), 30000);
await js(`document.getElementById('btn-sample').click()`);
try { await waitFor(() => js(`!!document.querySelector('#pages .page svg')`), 30000); } catch (e) { console.log('상태:', await js(`document.getElementById('status').textContent + ' / ' + (document.getElementById('toast')?.textContent || '')`), logs); throw e; }

const text = (p, n = 60) => js(`(() => { const d = __openduru.adapter.doc; const len = d.getParagraphLength(0, ${p}); const t = d.getTextRange(0, ${p}, 0, Math.min(len, ${n})); try { const j = JSON.parse(t); return typeof j === 'string' ? j : j.text; } catch { return t; } })()`);
const charAt = (p, off) => js(`JSON.parse(__openduru.adapter.doc.getCharPropertiesAt(0, ${p}, ${off}))`);
/** 문서 자리 → 화면 좌표 */
const screenOf = (p, off) => js(`(() => { const d = __openduru.adapter.doc; const r = JSON.parse(d.getCursorRect(0, ${p}, ${off})); const el = document.querySelectorAll('#pages .page')[r.pageIndex]; const b = el.getBoundingClientRect(); const k = b.width / __openduru.adapter.pageSize(r.pageIndex).width; return [b.left + (r.x + 0.5) * k, b.top + (r.y + r.height / 2) * k]; })()`);

await ok('한글 문서를 열면 편집 탭이 보임', async () => assert.equal(await js(`document.getElementById('rbt-edit').hidden`), false));
await clickSel('#rbt-edit');
await ok('편집 탭을 누르면 서식 도구 줄', async () => assert.equal(await js(`document.getElementById('fmt-bar').hidden`), false));
await ok('흐린 단추(다음 버전)', async () => assert.equal(await js(`document.querySelectorAll('#rb-edit .rb-next').length`), 5));
await ok('아이콘이 모두 그려짐', async () => assert.equal(await js(`[...document.querySelectorAll('#rb-edit [data-icon], #fmt-bar [data-icon]')].filter((b) => !b.querySelector('svg.ic')).length`), 0));

const first = await text(0);
// 첫 문단 맨 앞을 누른다
let [x, y] = await screenOf(0, 0);
await click(x, y);
await sleep(200);
await ok('쪽을 누르면 커서가 생김', async () => assert.equal(await js(`document.querySelectorAll('#pages .od-caret').length`), 1));
await ok('입력칸에 초점', async () => assert.equal(await js(`document.activeElement.className`), 'od-input'));
await send('Input.insertText', { text: '새 ' });
await sleep(150);
await ok('글자 치기', async () => assert.equal(await text(0), '새 ' + first));

// 한글 입력기 조합: 조합 중에는 커서 자리에 조합 글자를 보여 주고, 끝나면 넣는다
await send('Input.imeSetComposition', { text: 'ㅎ', selectionStart: 1, selectionEnd: 1 });
await send('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 });
await send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
await sleep(100);
await ok('조합 중 글자가 보임', async () => assert.equal(await js(`document.querySelector('#pages .od-comp')?.textContent`), '한'));
await ok('조합 중에는 문서에 아직 안 넣음', async () => assert.equal(await text(0), '새 ' + first));
await send('Input.insertText', { text: '한' });
await sleep(150);
await ok('조합이 끝나면 넣음', async () => assert.equal(await text(0), '새 한' + first));
await ok('조합 글자 지움', async () => assert.equal(await js(`document.querySelectorAll('#pages .od-comp').length`), 0));

// Backspace, Enter
await key('Backspace');
await sleep(100);
await ok('Backspace', async () => assert.equal(await text(0), '새 ' + first));
const paras = await js(`__openduru.adapter.doc.getParagraphCount(0)`);
await key('Enter');
await sleep(100);
await ok('Enter로 문단 나누기', async () => { assert.equal(await js(`__openduru.adapter.doc.getParagraphCount(0)`), paras + 1); assert.equal(await text(0), '새 '); });
await key('Backspace');
await sleep(100);
await ok('맨 앞 Backspace로 합치기', async () => assert.equal(await text(0), '새 ' + first));

// Shift+→ 로 고르고 Ctrl+B
await key('Home');
for (let i = 0; i < 4; i++) await key('ArrowRight', SHIFT);
await sleep(100);
await ok('Shift+화살표로 고르기', async () => assert.ok(await js(`document.querySelectorAll('#pages .od-sel').length`) >= 1));
const wasBold = (await charAt(0, 3)).bold; // 예제의 제목은 처음부터 굵다
await key('b', CTRL);
await sleep(150);
await ok('Ctrl+B 굵게 켜고 끄기', async () => assert.equal((await charAt(0, 3)).bold, !wasBold));
await ok('굵게 단추 상태가 따라감', async () => assert.equal(await js(`document.querySelector('#fmt-bar [data-ed="bold"]').getAttribute('aria-pressed')`), String(!wasBold)));
await clickSel('#fmt-bar [data-ed="bold"]');
await sleep(150);
await ok('굵게 단추', async () => assert.equal((await charAt(0, 3)).bold, wasBold));
if (!wasBold) { await key('b', CTRL); await sleep(150); }

// 서식 줄: 기울임 단추, 크기, 가운데 정렬
await clickSel('#fmt-bar [data-ed="italic"]');
await sleep(150);
await ok('기울임 단추', async () => assert.equal((await charAt(0, 3)).italic, true));
await js(`(() => { const s = document.getElementById('fb-size'); s.value = '18'; s.dispatchEvent(new Event('change')); })()`);
await sleep(150);
await ok('크기 칸 18pt', async () => assert.equal((await charAt(0, 3)).fontSize, 1800));
await clickSel('#fmt-bar [data-ed="align-center"]');
await sleep(150);
await ok('가운데 정렬 단추', async () => assert.equal(JSON.parse(await js(`__openduru.adapter.doc.getParaPropertiesAt(0, 0)`)).alignment, 'center'));
await js(`(() => { const s = document.getElementById('fb-linespacing'); s.value = '200'; s.dispatchEvent(new Event('change')); })()`);
await sleep(150);
await ok('줄 간격 200%', async () => assert.equal(JSON.parse(await js(`__openduru.adapter.doc.getParaPropertiesAt(0, 0)`)).lineSpacing, 200));

// 글꼴 칸: 원래 이름 + 없으면 '대체'/'비슷'
await ok('글꼴 칸에 원래 이름', async () => assert.match(await js(`document.querySelector('#fb-font .font-name').textContent`), /\S/));
const fontInfo = await js(`(() => { const n = document.querySelector('#fb-font .font-name').textContent; const m = document.querySelector('#fb-font .font-mark'); return { n, mark: m ? m.textContent : null, miss: __openduru.adapter.missingFonts() }; })()`);
await ok(`글꼴 칸 표시(${fontInfo.n}${fontInfo.mark ? ' · ' + fontInfo.mark : ''})`, async () => assert.equal(!!fontInfo.mark, fontInfo.miss.includes(fontInfo.n)));
// 글꼴 고르기
await clickSel('#fb-font');
await sleep(100);
await js(`(() => { const i = document.getElementById('fb-font-input'); i.value = '맑은 고딕'; i.dispatchEvent(new Event('input')); })()`);
await clickSel('#fb-font-list li[data-font="맑은 고딕"]');
await sleep(150);
await ok('글꼴 바꾸기', async () => assert.equal((await charAt(0, 3)).fontFamily, '맑은 고딕'));

// 되돌리기·다시 실행
await key('z', CTRL);
await sleep(150);
await ok('Ctrl+Z 되돌리기(글꼴)', async () => assert.notEqual((await charAt(0, 3)).fontFamily, '맑은 고딕'));
await key('z', CTRL | SHIFT);
await sleep(150);
await ok('Ctrl+Shift+Z 다시 실행', async () => assert.equal((await charAt(0, 3)).fontFamily, '맑은 고딕'));

// 표 칸 안에서 치기
const cellXY = await js(`(() => { const d = __openduru.adapter.doc; const m = JSON.parse(d.getCursorModel()); const l = m.lists.find((q) => q.isCell && q.cellIndex === 4); const r = JSON.parse(d.getCursorRectByPath(0, l.hostPara, JSON.stringify([{ controlIndex: l.controlIndex, cellIndex: 4, cellParaIndex: 0 }]), 0)); const el = document.querySelectorAll('#pages .page')[r.pageIndex]; const b = el.getBoundingClientRect(); const k = b.width / __openduru.adapter.pageSize(r.pageIndex).width; return [b.left + (r.x + 1) * k, b.top + (r.y + r.height / 2) * k, l.hostPara, l.controlIndex]; })()`);
await click(cellXY[0], cellXY[1]);
await sleep(150);
await send('Input.insertText', { text: '칸' });
await sleep(150);
await ok('표 칸 안에 치기', async () => assert.equal(await js(`JSON.parse(__openduru.adapter.doc.searchAllText('칸', false, true)).filter((h) => h.cellContext).length >= 1`), true));

// 쪽 나누기(Ctrl+Enter)
const pages0 = await js(`__openduru.adapter.pageCount()`);
[x, y] = await screenOf(1, 2);
await click(x, y);
await key('Enter', CTRL);
await sleep(300);
await ok('Ctrl+Enter 쪽 나누기 → 쪽 하나 늘고 쪽 상자도 늘어남', async () => { assert.equal(await js(`__openduru.adapter.pageCount()`), pages0 + 1); assert.equal(await js(`document.querySelectorAll('#pages .page').length`), pages0 + 1); });
await key('z', CTRL);
await sleep(300);
await ok('되돌리면 쪽 수도 돌아옴', async () => assert.equal(await js(`document.querySelectorAll('#pages .page').length`), pages0));

await ok('제목에 고친 표시', async () => assert.match(await js(`document.title`), /^\* /));

// 저장 결과(HWP·HWPX)를 Node 엔진으로 다시 열어 확인
const require = createRequire(import.meta.url);
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
globalThis.measureTextWidth = (f, t) => 10 * t.length;
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
for (const ext of ['hwp', 'hwpx']) {
  const b64 = await js(`(async () => { const b = await __openduru.adapter.export('${ext}'); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); })()`);
  const d = new HwpDocument(new Uint8Array(Buffer.from(b64, 'base64')));
  const t0 = JSON.parse(JSON.stringify(d.getTextRange(0, 0, 0, d.getParagraphLength(0, 0))));
  const c = JSON.parse(d.getCharPropertiesAt(0, 0, 3));
  await ok(`${ext}로 저장해 다시 열면 고친 글·서식 그대로`, async () => { assert.equal(t0, '새 ' + first); assert.equal(c.bold, true); assert.equal(c.italic, true); assert.equal(c.fontSize, 1800); assert.equal(c.fontFamily, '맑은 고딕'); });
  d.free();
}

// 편집 탭을 떠나면 커서·서식 줄이 사라짐
await clickSel('#rbt-home');
await sleep(150);
await ok('다른 탭이면 편집 끔', async () => { assert.equal(await js(`document.getElementById('fmt-bar').hidden`), true); assert.equal(await js(`document.querySelectorAll('#pages .od-caret').length`), 0); });
await clickSel('#rbt-edit');
await sleep(200);

if (shot) {
  [x, y] = await screenOf(0, 5);
  await click(x, y);
  for (let i = 0; i < 3; i++) await key('ArrowRight', SHIFT);
  await sleep(300);
  const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1500, height: 560, scale: 1 } });
  fs.writeFileSync(shot, Buffer.from(s.data, 'base64'));
  console.log('  화면 그림:', shot);
}

await ok('화면 오류 없음', async () => assert.deepEqual(logs, []));
console.log(`편집 화면 시험 ${pass}개 통과`);
ws.close();
cleanup();
process.exit(0);
