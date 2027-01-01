// 화면 없는 크로미움을 열어 앱을 띄운다. 크롬 개발자 도구 규약(CDP)을 웹소켓으로 직접 쓴다(추가 패키지 없음).
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, what, ms = 60000) {
  const from = Date.now(); let last = null;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    if (Date.now() - from > ms) throw new Error(`시간이 지났어요: ${what}${last ? ` (${last.message})` : ''}`);
    await sleep(100);
  }
}

/** CHROME 환경 변수, 없으면 흔히 깔리는 자리에서 크롬이나 엣지를 찾는다 */
export function findBrowser(env = process.env) {
  if (env.CHROME) { if (!fs.existsSync(env.CHROME)) throw new Error(`CHROME에 적힌 파일이 없어요: ${env.CHROME}`); return env.CHROME; }
  const under = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'];
  const list = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => under.map((u) => path.join(d, u)));
  list.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  const at = list.find((f) => fs.existsSync(f));
  if (!at) throw new Error('크롬이나 엣지를 찾지 못했어요. CHROME 환경 변수에 실행 파일의 자리를 적어 주세요.');
  return at;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
/** 만든 앱 폴더(dist)를 이 컴퓨터에만 연다 */
function serve(dir) {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, name === '/' ? 'index.html' : name);
    if (path.relative(root, file).startsWith('..') || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}/`, close: () => { server.closeAllConnections?.(); server.close(); } })));
}

/** 앱을 띄운다 → { js, send, key, click, open, errors, close } */
export async function openApp(dist, { width = 1700, height = 1000, inject = '' } = {}) {
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`만든 앱이 없어요: ${dist}`);
  const site = await serve(dist), home = fs.mkdtempSync(path.join(os.tmpdir(), 'openduru-perf-'));
  const chrome = spawn(findBrowser(), ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--no-proxy-server', '--disable-extensions', '--disable-background-timer-throttling', '--force-device-scale-factor=1', '--lang=ko-KR', `--user-data-dir=${home}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let ws = null;
  const close = async () => {
    try { ws?.close(); } catch { /* 이미 닫힘 */ }
    const gone = new Promise((r) => { if (chrome.exitCode != null) r(); else chrome.once('exit', r); });
    chrome.kill(); await Promise.race([gone, sleep(5000)]);
    site.close();
    try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* 윈도우가 아직 쥐고 있으면 임시 폴더에 남는다 */ }
  };
  try {
    const port = await until(() => { if (chrome.exitCode != null) throw new Error('브라우저가 바로 꺼졌어요'); return Number(fs.readFileSync(path.join(home, 'DevToolsActivePort'), 'utf8').split('\n')[0]); }, '브라우저 켜기', 30000);
    const page = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'), '빈 탭', 30000);
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => no(new Error('브라우저에 잇지 못했어요')), { once: true }); });
    const waiting = new Map(), errors = []; let seq = 0;
    ws.addEventListener('message', (m) => {
      const d = JSON.parse(m.data), w = d.id && waiting.get(d.id);
      if (w) { waiting.delete(d.id); if (d.error) w[1](new Error(d.error.message)); else w[0](d.result); }
      if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    });
    ws.addEventListener('close', () => { for (const [, no] of waiting.values()) no(new Error('브라우저가 닫혔어요')); waiting.clear(); });
    const send = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; waiting.set(id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
    const js = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const key = async (name, code, vk, modifiers = 0) => {
      const base = { key: name, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    };
    const click = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
    await send('Runtime.enable'); await send('Page.enable'); await send('DOM.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const settings = JSON.stringify({ columns: 2, animate: false, theme: 'light', hwpxOffer: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('openduru.settings', ${JSON.stringify(settings)}); } catch {}\n${inject}` });
    await send('Page.navigate', { url: site.url });
    await until(() => js(`!!window.__openduru && !!document.getElementById('btn-sample')?.onclick`), '앱 켜기');
    /** 파일을 연다. 보이는 쪽과 쪽 목록이 다 그려질 때까지 기다린다 */
    const open = async (file) => {
      await js(`void (window.__before = __openduru.adapter)`);
      const { root } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
      await send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(file)] });
      await until(() => js(`__openduru.adapter && __openduru.adapter !== window.__before && !!document.querySelector('#pages .page svg') && !!document.querySelector('#sidebar .thumb img')`), `문서 열기 ${path.basename(file)}`, 120000);
      await sleep(2500);
    };
    return { js, send, key, click, open, errors, close };
  } catch (e) { await close(); throw e; }
}
