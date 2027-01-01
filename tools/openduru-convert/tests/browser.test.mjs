// 브라우저 시험: 빌드한 변환 화면(dist)을 헤드리스 크로미움에 띄우고, Rust 대신 이 스크립트가 명령(invoke)을 받아 준다.
// 글자 PDF는 크로미움 page.pdf로(윈도우에서는 WebView2 PrintToPdf). 변환 순서·건너뛰기·배포용·가짜 문서·합치기를 확인한다.
//   PLAN_JOB=<plan-job 실행 파일> CHROMIUM_MODULES=<@sparticuz/chromium·puppeteer-core가 있는 node_modules> node tests/browser.test.mjs <시험 폴더>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const dir = process.argv[2];
const PLAN = process.env.PLAN_JOB;
const req = createRequire(path.join(process.env.CHROMIUM_MODULES || path.resolve('node_modules'), 'x.js'));
const chromium = (await import(req.resolve('@sparticuz/chromium'))).default;
const puppeteer = (await import(req.resolve('puppeteer-core'))).default;
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer((q, r) => {
  const f = path.join(dist, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const port = server.address().port;
const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });

async function run(cliArgs) {
  const planned = JSON.parse(execFileSync(PLAN, cliArgs).toString());
  const { job, readable, writable } = planned;
  const tmp = fs.mkdtempSync('/tmp/odc-');
  const events = [];
  let summary = null;
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e));
  let finished;
  const done = new Promise((r) => (finished = r));
  await page.exposeFunction('__odHost', async (cmd, a) => {
    switch (cmd) {
      case 'job': return job;
      case 'heartbeat': return null;
      case 'emit': events.push(a.event); return null;
      case 'read_file':
        if (!readable.includes(a.path) && !a.path.startsWith(tmp)) throw new Error('not allowed ' + a.path);
        return fs.readFileSync(a.path).toString('base64');
      case 'write_file':
        assert.ok(writable.includes(a.path), 'write allowed ' + a.path);
        fs.writeFileSync(a.path, Buffer.from(a.b64, 'base64')); return null;
      case 'temp_path': return path.join(tmp, a.name);
      case 'remove_temp': fs.rmSync(a.path, { force: true }); return null;
      case 'print_pdf':
        await page.pdf({ path: a.path, width: `${a.widthMm}mm`, height: `${a.heightMm}mm`, printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
        return null;
      case 'finish': summary = a.summary; finished(); return null;
      default: throw new Error('unknown ' + cmd);
    }
  });
  await page.evaluateOnNewDocument(() => {
    window.__OD_HIDDEN__ = true;
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
    window.__TAURI__ = { core: { invoke: async (cmd, args, opts) => {
      if (cmd === 'write_file') return window.__odHost(cmd, { path: decodeURIComponent(opts.headers['x-path']), b64: b64(args) });
      const r = await window.__odHost(cmd, args || {});
      if (cmd === 'read_file') return Uint8Array.from(atob(r), (c) => c.charCodeAt(0)).buffer;
      return r;
    } } };
  });
  await page.goto(`http://localhost:${port}/index.html`);
  await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 240_000))]);
  await page.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  return { events, summary, job };
}

const byName = (events, n) => events.find((e) => e.event === 'file' && e.src.endsWith(n));

// 1) 파일마다 글자 PDF
{
  const { events, summary } = await run(['--json', dir]);
  console.log(events.map((e) => JSON.stringify(e)).join('\n'));
  console.log('summary', summary);
  assert.equal(events[0].event, 'start');
  const hwpx = events.find((e) => e.event === 'file' && /\.hwpx$/.test(e.src) && e.status === 'ok');
  assert.ok(hwpx && hwpx.quality === 'text' && hwpx.pages > 1, 'hwpx 글자 PDF');
  assert.ok(fs.existsSync(hwpx.pdf));
  const withSubst = events.find((e) => e.event === 'file' && e.status === 'ok' && (e.substFonts || []).length);
  assert.ok(withSubst, '없는 한컴 글꼴을 무료 대체 글꼴로 그림(substFonts)');
  console.log('substFonts', withSubst.src, withSubst.substFonts.join(', '));
  const fake = events.find((e) => e.reason === 'not_hwp');
  assert.ok(fake && fake.status === 'fail', '가짜 문서 거름');
  const dist = events.find((e) => e.reason === 'distribution');
  assert.ok(dist && dist.status === 'skip', '배포용 건너뜀');
  assert.equal(summary.exitCode, 2);
}
// 2) 이미 있으면 건너뛰기 + 이미지 PDF
{
  const { events, summary } = await run(['--json', '--skip-existing', '--quality', 'image', '--dpi', '150', '--distribution', 'allow', dir]);
  console.log(events.map((e) => `${e.status || e.event} ${e.reason || e.quality || ''} ${e.src || ''}`).join('\n'));
  assert.ok(events.filter((e) => e.reason === 'exists').length >= 2, '있는 PDF 건너뜀');
  const d = events.find((e) => e.src && e.src.endsWith('_160.hwp'));
  assert.ok(d.status === 'ok' && d.quality === 'image' && d.warnings.some((w) => w.includes('배포용')), '배포용 allow → 이미지 PDF + 경고');
  assert.equal(summary.exitCode, 2); // 가짜 문서 1개 실패
}
// 3) 합치기
{
  const out = path.join(dir, '합친 결과.pdf');
  fs.rmSync(out, { force: true });
  const { events, summary } = await run(['--json', '--merge', out, dir]);
  const m = events.find((e) => e.event === 'merged');
  console.log(m, summary);
  assert.ok(m && m.output === out && m.parts >= 2 && fs.existsSync(out));
}
await browser.close();
server.close();
console.log('브라우저 시험 통과');
