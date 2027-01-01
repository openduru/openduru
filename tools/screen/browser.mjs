// 화면 시험의 바탕: 만든 묶음을 이 컴퓨터에서만 열리는 주소로 내주고, 창 없는 크롬·엣지를 직접 부린다(더한 라이브러리 없음).
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', ttf: 'font/ttf' };
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** 묶음 폴더를 127.0.0.1에 내준다 */
export async function serve(dir) {
  const server = http.createServer((q, r) => {
    let f = path.join(dir, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (f.startsWith(dir) && fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!f.startsWith(dir) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r)); return { at: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** 저장(내려받기)을 화면 안에서 받아 둔다. 파일에 바로 쓰는 창은 시험에서 누를 수 없어 내려받는 길로 보낸다 */
const CATCH = `(() => {
  delete window.showSaveFilePicker; delete window.showOpenFilePicker; delete Window.prototype.showSaveFilePicker; delete Window.prototype.showOpenFilePicker;
  window.__saved = []; const was = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (!this.download || !this.href.startsWith('blob:')) return was.call(this); const name = this.download, o = { name, b64: null }; window.__saved.push(o);
    fetch(this.href).then((r) => r.arrayBuffer()).then((b) => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); o.b64 = btoa(s); }); };
})()`;

/** 창 없는 브라우저를 띄운다 */
export async function launch(exe) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openduru-screen-')), port = 9300 + (process.pid % 600);
  const proc = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${home}`, '--no-first-run', '--disable-extensions', '--lang=ko-KR', 'about:blank'], { stdio: 'ignore' });
  let tab; for (let i = 0; i < 80 && !tab; i++) { try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* 아직 */ } if (!tab) await wait(250); }
  if (!tab) { proc.kill(); throw new Error('브라우저에 붙지 못했습니다.'); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let seq = 0; const calls = new Map(), errors = [], away = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data), p = m.params;
    if (m.id) { const c = calls.get(m.id); calls.delete(m.id); if (m.error) c?.no(new Error(m.error.message)); else c?.ok(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map((a) => a.description || a.value).join(' '));
    else if (m.method === 'Network.requestWillBeSent' && !/^(http:\/\/127\.0\.0\.1:|blob:|data:|about:)/.test(p.request.url)) away.push(p.request.url);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { calls.set(++seq, { ok, no }); ws.send(JSON.stringify({ id: seq, method, params })); });
  for (const d of ['Runtime', 'Page', 'DOM', 'Network']) await send(`${d}.enable`);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: CATCH });
  const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const until = async (what, expr, ms = 30_000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { const v = await js(expr).catch(() => null); if (v) return v; await wait(80); } throw new Error(`기다리다 그만둠: ${what}`); };
  let finger = false;
  const touch = (type, ...points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  /** 누른다. 손가락 기기면 손가락으로, PC면 마우스로 */
  const press = async (p, times = 1) => {
    for (let n = 1; n <= times; n++) {
      if (finger) { await touch('touchStart', p); await wait(30); await touch('touchEnd'); if (n < times) await wait(60); } else for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: n });
    }
  };
  const middle = (sel) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const KEYS = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35 };
  return {
    send, js, until, middle, press, errors, away, touch,
    async open(url, { width, height, scale = 1, mobile = false }) {
      finger = mobile; await send('Emulation.setDeviceMetricsOverride', { width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: scale, mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, ...(mobile ? { maxTouchPoints: 5 } : {}) }); await send('Page.navigate', { url });
    },
    size: (width, height, scale = 1) => send('Emulation.setDeviceMetricsOverride', { width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: scale, mobile: finger }),
    async click(sel, times) { const p = await middle(sel); if (!p) throw new Error(`단추가 없음: ${sel}`); await press(p, times); },
    async key(key, { ctrl = false, shift = false, alt = false } = {}) {
      const c = KEYS[key] || key.toUpperCase().charCodeAt(0), code = KEYS[key] ? key : `Key${key.toUpperCase()}`, o = { key, code, windowsVirtualKeyCode: c, nativeVirtualKeyCode: c, modifiers: (alt ? 1 : 0) + (ctrl ? 2 : 0) + (shift ? 8 : 0) };
      await send('Input.dispatchKeyEvent', { type: key === 'Enter' ? 'keyDown' : 'rawKeyDown', ...o, ...(key === 'Enter' ? { text: '\r' } : {}) }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...o }); await wait(40);
    },
    /** 입력기로 치듯 한 글자씩 만든다 */
    async type(word) { for (const c of word) { for (const s of steps(c)) { await send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length }); await wait(12); } await send('Input.insertText', { text: c }); await wait(40); } },
    async give(sel, ...files) { const { root } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel }); await send('DOM.setFileInputFiles', { nodeId, files: files.map((f) => path.resolve(f)) }); },
    async saved(ms = 30_000) { await until('저장한 파일', 'window.__saved.length && window.__saved.at(-1).b64 !== null', ms); const r = await js('window.__saved.pop()'); await js('window.__saved.length = 0'); return { name: r.name, bytes: Buffer.from(r.b64, 'base64') }; },
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); },
    async close() { ws.close(); proc.kill(); await wait(500); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); },
  };
}
const FIRST = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
/** 한글 한 글자가 만들어지는 차례: 한 → ㅎ 하 한 */
function steps(c) { const n = c.charCodeAt(0) - 0xac00; if (n < 0 || n > 11171) return [c]; const jong = n % 28; return [FIRST[Math.floor(n / 588)], String.fromCharCode(0xac00 + n - jong), ...(jong ? [c] : [])]; }
