// 브라우저 엔진이 사진·영상·소리 형식을 어디까지 여는지 잰다(윈도우 앱의 WebView2는 엣지와 같은 엔진이다).
//   node tools/media/check-codecs.mjs "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" [파일이 든 폴더]
// 브라우저 자리 대신 --serve를 적으면 주소만 띄운다. 그 주소를 다른 브라우저에서 열면 여기에 표가 나온다.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mediaOf } from '../../src/media/formats.js';

const [exe, folder] = process.argv.slice(2), dir = folder || fileURLToPath(new URL('../../tests/fixtures/media', import.meta.url));
if (!exe) { console.error('브라우저 실행 파일의 자리를 적어 주세요.'); process.exit(1); }
const files = fs.readdirSync(dir).filter((n) => mediaOf(n)).map((name) => ({ ...mediaOf(name), name }));
const page = async (files) => {
  const one = ({ name, kind, mime }) => fetch(`/f/${encodeURIComponent(name)}`).then((r) => r.arrayBuffer()).then((b) => new Promise((done) => {
    const url = URL.createObjectURL(new Blob([b], { type: mime }));
    if (kind === 'picture') { const i = new Image(); i.onload = () => done('열림'); i.onerror = () => done('안 열림'); i.src = url; return; }
    const v = document.createElement(kind === 'video' ? 'video' : 'audio'); v.muted = true; document.body.append(v);
    const t = setTimeout(() => done(`멈춤(${v.readyState})`), 8000), end = (s) => { clearTimeout(t); v.remove(); done(s); };
    v.onerror = () => end('안 열림');
    v.ontimeupdate = () => { if (v.currentTime > 0.5) end(kind === 'video' && !v.videoWidth ? '소리만' : v.webkitAudioDecodedByteCount === 0 ? '그림만' : '열림'); };
    v.src = url; v.play().catch(() => {});
  }));
  const out = {}; for (const f of files) out[f.name] = await one(f);
  await fetch('/done', { method: 'POST', body: JSON.stringify({ ua: navigator.userAgent, out }) }); document.body.textContent = '끝났어요. 창을 닫아도 돼요.';
};
let browser = null, home = null;
const server = http.createServer((q, r) => {
  if (q.url === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<!doctype html><title>형식 재기</title><body>재는 중…<script>(${page})(${JSON.stringify(files)})</script>`); return; }
  if (q.url === '/done') {
    let s = ''; q.on('data', (d) => { s += d; }); q.on('end', () => {
      r.end(); const { ua, out } = JSON.parse(s); console.log(ua); for (const f of files) console.log(`${f.name.padEnd(16)}${out[f.name]}${f.how === 'browser' ? '' : `  (앱에서는 ${{ photo: '운영체제 풀개', tiff: 'TIFF 풀개', sound: '소리 엔진', no: '안내' }[f.how]})`}`);
      if (exe === '--serve') return; browser?.kill(); server.close(); server.closeAllConnections(); setTimeout(() => { try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* 브라우저가 아직 쥐고 있다 */ } process.exit(0); }, 500);
    }); return;
  }
  const f = files.find((x) => q.url === `/f/${encodeURIComponent(x.name)}`); if (!f) { r.statusCode = 404; r.end(); return; }
  fs.createReadStream(path.join(dir, f.name)).pipe(r);
}).listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/`; if (exe === '--serve') { console.log(url); return; }
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'openduru-codec-'));
  browser = spawn(exe, ['--headless=new', '--no-first-run', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${home}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), url], { stdio: 'ignore' });
  setTimeout(() => { console.error('90초 안에 끝나지 않았어요.'); browser.kill(); process.exit(1); }, 90_000).unref();
});
