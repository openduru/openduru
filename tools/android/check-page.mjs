// 안드로이드 화면을 컴퓨터의 크롬·엣지로 휴대폰과 태블릿 크기에서 돌려 본다(설치하지 않고).
//   OPENDURU_PAGE=mobile npx vite build --outDir dist-android/page
//   node tools/android/check-page.mjs <크롬이나 엣지 경로> [시험할 문서…]
// 기기에 깐 디버그 APK를 볼 때는 adb forward tcp:9333 localabstract:webview_devtools_remote_<pid> 한 뒤 --port 9333.
// 그림은 dist-android/shots에 남는다. 화면 자판은 흉내만 낸 것이라 진짜 자판은 기기에서 봐야 한다.
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), page = path.join(root, 'dist-android/page'), shots = path.join(root, 'dist-android/shots');
const argv = process.argv.slice(2), given = argv.includes('--port') ? Number(argv.splice(argv.indexOf('--port'), 2)[1]) : 0;
const [chrome, ...docs] = given ? [null, ...argv] : argv;
if (!given && !chrome) { console.error('크롬이나 엣지의 경로를 적어 주세요.'); process.exit(1); }
fs.mkdirSync(shots, { recursive: true });
if (!given) docs.push(...['media/jpg.jpg', 'media/fax.tif', 'media/h264.mp4', 'media/mp3.mp3', 'archive/mac.zip'].map((f) => path.join(root, 'tests/fixtures', f)).filter((f) => fs.existsSync(f))); // 사진, 영상, 소리, 압축은 저장소의 시험 파일로 본다
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png' };
const server = http.createServer((q, r) => {
  const f = path.join(page, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(page) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openduru-page-')), port = given || 9300 + (process.pid % 600);
const proc = given ? null : spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${home}`, '--no-first-run', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let tab; for (let i = 0; i < 80 && !tab; i++) { try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* 아직 */ } if (!tab) await wait(250); }
if (!tab) { console.error('브라우저에 붙지 못했어요.'); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let seq = 0; const calls = new Map(), errors = [];
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) { const c = calls.get(m.id); calls.delete(m.id); if (m.error) c?.no(new Error(m.error.message)); else c?.ok(m.result); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.description || a.value).join(' '));
};
const send = (method, params = {}) => new Promise((ok, no) => { calls.set(++seq, { ok, no }); ws.send(JSON.stringify({ id: seq, method, params })); });
const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const until = async (what, expr, ms = 60_000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await js(expr)) return; await wait(100); } throw new Error(`기다리다 그만둠: ${what}`); };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.data, 'base64')); };
const middle = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
const touch = (type, ...points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
const tapAt = async (p) => { await touch('touchStart', p); await wait(30); await touch('touchEnd'); };
const tap = async (sel) => tapAt(await middle(sel));
let bad = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${more ? ` (${more})` : ''}`); if (!ok) bad++; };

await send('Runtime.enable'); await send('Page.enable'); await send('DOM.enable');
const seenSizes = (width, height, scale) => ({ width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: scale, mobile: true });
const go = async (size) => { await send('Emulation.setDeviceMetricsOverride', size); await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/mobile.html` }); };
const swipe = async (a, b, n = 8) => { await touch('touchStart', a); for (let i = 1; i <= n; i++) { await touch('touchMove', { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }); await wait(16); } await touch('touchEnd'); };
const pinch = async (c, from, to) => {
  await touch('touchStart', { x: c.x - from, y: c.y }, { x: c.x + from, y: c.y });
  for (let i = 1; i <= 8; i++) { const d = from + ((to - from) * i) / 8; await touch('touchMove', { x: c.x - d, y: c.y }, { x: c.x + d, y: c.y }); await wait(16); }
  await touch('touchEnd'); await wait(500);
};
const back = async (ms = 500) => { await js("window.DuruAndroid?.holdBack ? window.duruNative('back') : history.back()"); await wait(ms); }; // 앱에서는 앱이 직접 받는다
/** 화면에 보이는 누를 것 가운데 작은 것, 화면 밖으로 나간 것, 글이 잘린 것 */
const audit = async (name, least = 40) => {
  const r = await js(`(() => {
    const small = [], out = [], cut = [], say = (e) => (e.getAttribute('aria-label') || e.textContent || e.title || e.id || e.className).trim().replace(/\\s+/g, ' ').slice(0, 16);
    for (const e of document.querySelectorAll('button, select, input:not([type=hidden]), [role=tab]')) {
      const b = e.getBoundingClientRect(), st = getComputedStyle(e); if (!b.width || !b.height || st.visibility === 'hidden' || st.opacity === '0' || e.closest('.page')) continue;
      const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (!t || !(e.contains(t) || t.contains(e))) continue;
      if (e.matches('.ruler-tab')) continue; // 누르는 자리는 ::after로 넓혀 두었다
      const near = e.matches('input') && e.closest('label, .c'), hit = near ? near.getBoundingClientRect() : b;
      if (Math.min(hit.width, hit.height) < ${least} - 0.5) small.push(say(e) + ' ' + Math.round(hit.width) + '×' + Math.round(hit.height));
      if ((b.left < -1 || b.right > innerWidth + 1) && !e.closest('.m-edge')) out.push(say(e)); // 옆으로 넘기는 줄은 끝이 걸쳐 있다
      if (e.matches('button') && e.scrollWidth > e.clientWidth + 2 && st.overflow !== 'visible' && st.textOverflow !== 'ellipsis') cut.push(say(e));
    }
    return { small: [...new Set(small)], out, cut, wide: document.documentElement.scrollWidth - innerWidth };
  })()`);
  check(`${name}: 누르기 좋은 크기`, !r.small.length, r.small.slice(0, 14).join(', ')); check(`${name}: 화면 밖으로 나가지 않음`, r.wide <= 1 && !r.out.length, r.out.slice(0, 8).join(', ')); if (r.cut.length) check(`${name}: 글이 잘리지 않음`, false, r.cut.slice(0, 8).join(', '));
};
const compose = async (list) => { for (const word of list) { for (const s of word) { await send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length }); await wait(20); } await send('Input.insertText', { text: word.at(-1) }); await wait(60); } };
const 한글 = [['ㅎ', '하', '한'], ['ㄱ', '그', '글']];
/** 문서의 앞쪽 문단에서 글이 있는 자리(화면 좌표) */
const textSpot = (ed) => js(`(() => { const e = ${ed}, d = e.adapter.doc; for (let p = 0; p < d.getParagraphCount(0); p++) { if (d.getParagraphLength(0, p) < 4) continue; const r = e.ops.rect({ sec: 0, para: p, off: 2, cell: null }); if (!r) continue; const el = e.viewer.pageEls[r.pageIndex], b = el.getBoundingClientRect(), k = b.width / e.adapter.pageSize(r.pageIndex).width; return { para: p, x: b.left + (r.x + 1) * k, y: b.top + (r.y + r.height / 2) * k }; } return null; })()`);
const lineOf = (ed, p) => js(`(() => { const d = ${ed}.adapter.doc, n = d.getParagraphLength(0, ${p}); return d.getTextRange(0, ${p}, 0, n); })()`);
/** 고치는 화면에서 글을 손가락으로 두드리고 쳐 본다. 베타 1은 두드린 뒤 초점이 빠져 글이 안 쳐졌다 */
async function tapAndType(ed) {
  const at = await textSpot(ed); if (!at) { check('글을 두드린다', false, '글을 못 찾음'); return; }
  await tapAt(at); await wait(450);
  check('두드린 뒤에도 글 칠 칸이 잡혀 있다', await js(`document.activeElement === ${ed}.ta`), await js('document.activeElement.id || document.activeElement.className || document.activeElement.tagName'));
  check('두드린 자리에 커서', await js(`${ed}.caret?.para === ${at.para}`), JSON.stringify(await js(`${ed}.caret`)));
  const was = await lineOf(ed, at.para); await compose(한글); const now = await lineOf(ed, at.para);
  check('두드린 자리에 한글을 친다', now.length === was.length + 2 && now.includes('한글'), `${was.slice(0, 14)} → ${now.slice(0, 16)}`);
}
/** 이름이 든 문서를 연다 */
const give = async (sel, f) => { const { root: r } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: r.nodeId, selector: sel }); await send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(f)] }); };

async function phone() {
  console.log('\n휴대폰 (세로)');
  if (!given) await go(seenSizes(412, 891, 3.5));
  await until('처음 화면', 'document.body?.dataset.ready'); await wait(400); await shot('휴대폰-1-처음'); await audit('처음 화면');
  await js("document.getElementById('viewer').scrollTop = 1e6"); await wait(200); await shot('휴대폰-1-처음-아래'); await js("document.getElementById('viewer').scrollTop = 0");
  for (const t of ['tools', 'app']) { await tap(`[data-tab=${t}]`); await wait(200); await shot(`휴대폰-1-${t}`); await audit(`처음 화면 ${t}`); } await back(); check('뒤로 가기로 홈에 온다', await js("!document.getElementById('m-tab-home').hidden")); await tap('[data-tab=app]'); await wait(100); await tap('[data-go=sample]');
  await until('예제 문서', "!!__openduru.adapter && !!document.querySelector('#pages .page svg') && document.getElementById('m-busy').hidden");
  await wait(600); await shot('휴대폰-2-예제'); await audit('문서 화면');
  const width = () => js("document.querySelector('#pages .page').getBoundingClientRect().width"), room = await js("document.getElementById('viewer').clientWidth");
  check('옆으로 넘치지 않는다', await js("document.getElementById('viewer').scrollWidth <= document.getElementById('viewer').clientWidth + 1"));
  const c = await middle('#viewer');
  check('열면 쪽이 폭에 거의 꽉 찬다', Math.abs((await width()) / room - 0.964) < 0.01, `${Math.round(await width())}/${room}`); await pinch(c, 120, 30); check('한껏 오므리면 폭의 86%에서 멈춘다', Math.abs((await width()) / room - 0.86) < 0.01, `${Math.round(await width())}/${room}`); await pinch(c, 60, 68);
  const w0 = await width(); await pinch(c, 40, 88); const w1 = await width(); check('벌리면 커진다', w1 > w0 * 1.6, `${Math.round(w0)} → ${Math.round(w1)}`); await shot('휴대폰-3-확대');
  await wait(300); await tapAt(c); await wait(90); await tapAt(c); await wait(500); check('두 번 두드리면 폭 맞춤으로 돌아온다', Math.abs((await width()) - w0) < 3);
  await tapAt(c); await wait(450); check('한 번 두드리면 막대를 숨긴다', await js("document.body.classList.contains('m-wide')"));
  await tapAt(c); await wait(450); check('다시 두드리면 보인다', !(await js("document.body.classList.contains('m-wide')")));
  if (!given) { // 가로로 돌리기
    await send('Emulation.setDeviceMetricsOverride', seenSizes(891, 412, 3.5)); await wait(700);
    const g = await js("(() => { const p = document.querySelector('#pages .page').getBoundingClientRect(); return [p.left / innerWidth, 1 - p.right / innerWidth]; })()");
    check('가로로 들면 양옆에 5%쯤', g.every((x) => x > 0.035 && x < 0.065), g.map((x) => `${(x * 100).toFixed(1)}%`).join(' ')); await shot('휴대폰-가로'); await audit('가로 화면');
    await send('Emulation.setDeviceMetricsOverride', seenSizes(412, 891, 3.5)); await wait(700); check('다시 세로면 꽉 찬다', Math.abs((await width()) / room - 0.964) < 0.01);
  }
  await tap('#m-list'); await wait(900); await shot('휴대폰-4-쪽목록'); await back(); check('뒤로 가기로 창만 닫힌다', await js("!document.getElementById('m-sheet').open && !!__openduru.adapter"));
  await tap('#m-find'); await js("document.getElementById('m-q').value = '문서'"); await js("document.getElementById('m-findbar').requestSubmit()"); await wait(700);
  check('찾기', /^\d+\/\d+$/.test(await js("document.getElementById('m-hits').textContent")), await js("document.getElementById('m-hits').textContent")); await back(); check('뒤로 가기로 찾기만 닫힌다', await js("document.getElementById('m-findbar').hidden && !!__openduru.adapter"));

  await tap('#m-edit'); await until('고치기', '__openduru.editor?.enabled'); await wait(400); await tapAndType('__openduru.editor'); await shot('휴대폰-5-고치기'); await audit('고치기 화면');
  await tap('[data-do=bold]'); await wait(200); check('단추를 눌러도 글 칠 칸이 잡혀 있다', await js('document.activeElement === __openduru.editor.ta'));
  const saved = await js("(async () => { const a = __openduru.adapter, b = await a.export(a.defaultExt()), v = a.verifyExport ? await a.verifyExport(b, a.defaultExt()) : { ok: true }; return { size: b.length, ok: v.ok, why: v.reason || '' }; })()");
  check('고친 문서를 파일로 만든다', saved.size > 1000 && saved.ok, `${saved.size}바이트 ${saved.why}`);
  await tap('#m-done'); await wait(300); await tap('#m-back'); await wait(500); check('저장하지 않았으면 묻는다', await js("document.getElementById('m-sheet').open")); await shot('휴대폰-6-묻기'); await audit('묻는 창');
  await js("[...document.querySelectorAll('#m-sheet button')].find((b) => b.textContent === '닫기').click()"); await until('저장할지 묻기', "[...document.querySelectorAll('#m-sheet button')].some((b) => b.textContent === '저장 안 함')");
  await js("[...document.querySelectorAll('#m-sheet button')].find((b) => b.textContent === '저장 안 함').click()"); await until('처음 화면으로', '!__openduru.adapter'); await wait(300);

  await tap('[data-tab=home]'); await wait(150); await js("localStorage.setItem('openduru.mobile.back', 'close')"); await tap('#m-new'); await wait(400); await js("[...document.querySelectorAll('#m-sheet button')].find((b) => b.textContent.includes('한글 문서')).click()"); await until('새 문서', '__openduru.editor?.enabled && document.activeElement === __openduru.editor.ta'); await wait(300); const E = '__openduru.editor';
  await compose(한글); check('새 문서에 한글을 친다', (await lineOf(E, 0)).includes('한글'), await lineOf(E, 0));
  await js("document.execCommand('delete')"); await wait(80); check('화면 자판의 지우기', !(await lineOf(E, 0)).includes('글'), await lineOf(E, 0));
  await compose([['ㄱ', '구', '국']]); check('지운 뒤 이어 친다', (await lineOf(E, 0)).includes('한국'), await lineOf(E, 0));
  await tap('#m-done'); await wait(200); await back(); await js("[...document.querySelectorAll('#m-sheet button')].find((b) => b.textContent === '저장 안 함')?.click()"); await until('처음 화면으로', '!__openduru.adapter'); await wait(300);

  for (const id of ['merge', 'shrink', 'pdf2hwp', 'pack', 'photos', 'photo-hide', 'album', 'sound']) { // PC의 도구 창이 휴대폰 폭에 들어가나
    await js(`document.querySelector('[data-go="tool:${id}"]').click()`); await until(id, "!!document.querySelector('.odc-backdrop')", 15_000); await wait(350); await shot(`휴대폰-도구-${id}`); await audit(`도구 ${id}`); await back(400);
    check(`도구 ${id}: 뒤로 가기로 닫힌다`, await js("!document.querySelector('.odc-backdrop')"));
  }
  await js("document.getElementById('m-topdf').click()"); await until('PDF로 변환', "!!document.querySelector('.odc-backdrop')"); await wait(500); await shot('휴대폰-도구-PDF로'); await audit('PDF로 변환'); await back(400);
  await pickPages();
  await openDocs('휴대폰', '#m-file', "(!!__openduru.kind && document.getElementById('m-busy').hidden) || document.getElementById('m-sheet').open", '!__openduru.kind');
}

/** 쪽 고르기(src/ui/page-pick.js): 넘기는 칸, 펼치기, 크게 보기, 페이지 편집 */
async function pickPages() {
  const { PDFDocument } = await import('pdf-lib'), d = await PDFDocument.create(); for (let i = 0; i < 30; i++) d.addPage([595, 842]).drawText(`${i + 1}`, { x: 250, y: 400, size: 90 });
  const f = path.join(os.tmpdir(), 'duru-pages.pdf'); fs.writeFileSync(f, await d.save()); await give('#m-file', f); await until('쪽 고를 PDF', "__openduru.kind === 'pdf' && document.getElementById('m-busy').hidden", 30_000);
  const row = (t) => js(`[...document.querySelectorAll('#m-sheet button')].find((b) => b.textContent.includes('${t}')).click()`), count = (q) => js(`document.querySelectorAll('${q}').length`);
  await tap('#m-do'); await wait(400); await shot('휴대폰-6-도구'); await row('PDF → 이미지'); await until('쪽 그림', "document.querySelectorAll('.pp-strip canvas[data-on]').length > 2", 20_000); await wait(600); await shot('휴대폰-7-쪽 고르기'); await audit('쪽 고르기');
  const c = await middle('.pp-strip'); await swipe(c, { x: c.x - 220, y: c.y }); await wait(500); check('쪽 그림이 옆으로 넘어간다', (await js("document.querySelector('.pp-strip').scrollLeft")) > 100);
  await js("document.querySelectorAll('.pp-strip .pp-check')[1].click()"); check('체크를 끈다', await js("document.querySelector('.odt-range').value === '1, 3-30'"));
  await tap('.pp-big'); await wait(900); await shot('휴대폰-8-펼치기'); await audit('펼치기'); check('펼친 곳에서도 꺼져 있다', (await count('.pp-grid .pp-item.on')) === 29); check('보이는 쪽만 그린다', (await count('.pp-grid canvas[data-on]')) < 30, String(await count('.pp-grid canvas[data-on]')));
  await tap('.pp-grid .pp-pic'); await wait(900); await shot('휴대폰-9-크게'); await audit('한 쪽 크게'); const z = await js("document.querySelector('.pp-slide canvas').getBoundingClientRect().width"); await js("document.querySelector('.pp-slide canvas').click()"); await wait(400); check('누르면 더 커진다', (await js("document.querySelector('.pp-slide canvas').getBoundingClientRect().width")) > z * 2);
  await back(); await back(); check('뒤로 가면 고른 것이 남는다', await js("document.querySelector('.odt-range').value === '1, 3-30'")); await back();
  await tap('#m-do'); await wait(300); await row('페이지 편집'); await wait(900); await tap('.pp-grid .pp-item:nth-child(2) .pp-check'); await shot('휴대폰-10-페이지 편집'); await audit('페이지 편집');
  await js("[...document.querySelectorAll('.pp-acts button')].at(-1).click()"); await wait(500); await back(700); check('지운 쪽이 빠졌다', (await js('__openduru.adapter.pageCount()')) === 29 && (await count('#pages .page')) === 29); check('저장 단추가 보인다', await js("!document.getElementById('m-save').hidden"));
  await js('__openduru.adapter.dirty = false'); await back(700); fs.rmSync(f, { force: true });
}

async function tablet() {
  console.log('\n태블릿 (가로)');
  await go(seenSizes(1480, 924, 2)); await until('처음 화면', "document.body?.dataset.ready && document.body.classList.contains('tablet')"); await wait(700);
  check('PC와 같은 화면으로 간다', await js("location.pathname.endsWith('/index.html') && !!document.getElementById('rb-home')")); await shot('태블릿-1-처음'); await audit('처음 화면');
  await js("document.getElementById('btn-new').click()"); await wait(500); await js("document.querySelector('.odc-ask .odc-cards button').click()"); await until('새 문서', '!!__openduru.adapter && __openduru.editing.editor.enabled'); await wait(600);
  const E = '__openduru.editing.editor';
  check('여는 것만으로 자판을 부르지 않는다', await js(`${E}.ta.inputMode === 'none'`)); const c = await middle('#pages .page'); await tapAt({ x: c.x, y: 420 }); await wait(400);
  check('두드리면 글 칠 칸이 잡힌다', await js(`document.activeElement === ${E}.ta && ${E}.ta.inputMode === 'text'`)); await compose(한글); check('한글을 친다', (await lineOf(E, 0)).includes('한글'), await lineOf(E, 0));
  await wait(400); check('치는 동안 자판이 내려가지 않는다', await js(`${E}.ta.inputMode === 'text' && document.activeElement === ${E}.ta`));
  await shot('태블릿-2-새문서'); await audit('편집 화면');
  for (const tab of ['edit', 'view', 'insert', 'format', 'pagetab', 'security', 'review', 'tools', 'files', 'help']) { await js(`document.getElementById('rbt-${tab}').click()`); await wait(250); await shot(`태블릿-탭-${tab}`); await audit(`${tab} 탭`); }
  await js("document.querySelector('[data-ed=charshape]').click()"); await until('글자 모양', "!!document.querySelector('.od-dlg')"); await wait(500); await shot('태블릿-글자모양'); await audit('글자 모양 창', 28); check('창을 열 때 자판을 부르지 않는다', !(await js("document.activeElement.matches('input:not([type=checkbox], [type=radio]), textarea')"))); await back(); check('뒤로 가기로 창만 닫힌다', await js("!document.querySelector('.od-dlg') && !!__openduru.adapter"));
  await js("document.getElementById('btn-settings').click()"); await wait(500); await shot('태블릿-설정'); await audit('설정', 32); await back();
  await js("document.getElementById('rbt-home').click()"); const w0 = await js("document.querySelector('#pages .page').getBoundingClientRect().width"), v = await middle('#viewer'); await pinch(v, 160, 50); const w1 = await js("document.querySelector('#pages .page').getBoundingClientRect().width"); check('가로에서는 오므려 작게 볼 수 있다', w1 < w0 * 0.6, `${Math.round(w0)} → ${Math.round(w1)}`);
  console.log('\n태블릿 (세로)'); await send('Emulation.setDeviceMetricsOverride', seenSizes(924, 1480, 2)); await wait(900); await js("document.querySelector('[data-view=fit]').click()"); await wait(400); await shot('태블릿-3-세로'); await audit('세로 화면');
  await pinch(await middle('#viewer'), 160, 50); const p = await js("[document.querySelector('#pages .page').getBoundingClientRect().width, document.getElementById('viewer').clientWidth]"); check('세로에서는 폭의 86%까지만 줄어든다', Math.abs(p[0] / p[1] - 0.86) < 0.01, p.map(Math.round).join('/'));
  await js("document.querySelector('.tab-x').click()"); await wait(500); await js("[...document.querySelectorAll('.odc-ask button')].find((b) => /안 함/.test(b.textContent))?.click()"); await wait(600);
  await openDocs('태블릿', '#file-input', "document.getElementById('busy').hidden && !!document.querySelector('#tablist .tab')", "!document.querySelector('#tablist .tab')");
}
/** 사진·영상·소리면: 보이고, 화면 가득과 뒤로 가기가 되나 */
async function seeMedia(label) {
  const at = "document.querySelector('.omv:not([hidden])')", kind = await js(`${at}?.dataset.kind || ''`); if (!kind) return;
  if (kind === 'picture') check('사진이 보인다', await js(`(${at}.querySelector('.omv-img')?.getBoundingClientRect().width || 0) > 100`));
  else { await until('재생할 준비', `(${at}.querySelector('.omv-play')?.readyState || 0) >= 1 || ${at}.querySelector('.omv-stage.bad')`, 15_000).catch(() => {}); check(`${kind === 'video' ? '영상' : '소리'}를 풀 수 있다`, await js(`(${at}.querySelector('.omv-play')?.duration || 0) > 0`)); }
  if (kind === 'audio') return;
  await js(`${at}.querySelector('[data-a=full]').click()`); await wait(500); check('화면 가득', await js(`${at}.classList.contains('wide')`)); await shot(`${label}-가득-${kind}`);
  await back(); check('뒤로 가기로 화면 가득만 풀린다', await js(`!!${at} && !${at}.classList.contains('wide')`));
}
async function openDocs(label, input, ready, gone) { // 준 문서를 열고 끝까지 넘겨 본다
  for (const f of docs) try {
    const t0 = Date.now(); await give(input, f); await until(path.basename(f), ready, 180_000); const ms = Date.now() - t0;
    if (label === '휴대폰' && await js("document.getElementById('m-sheet').open")) { check(path.basename(f), false, await js("document.getElementById('m-sheet').innerText")); await back(700); continue; }
    if (!(await js("typeof __openduru.adapter?.pageCount === 'function'"))) { check(path.basename(f), true, `${ms}ms`); await wait(700); await shot(`${label}-문서-${docs.indexOf(f) + 1}`); await audit(path.basename(f)); await seeMedia(label); await back(); await until('닫기', gone); continue; }
    const n = await js('__openduru.adapter.pageCount()'), steps = Math.min(n, 40); let most = 0;
    for (let i = 0; i < steps; i++) { await js(`document.querySelectorAll('#pages .page')[${Math.floor((i * n) / steps)}].scrollIntoView()`); await wait(120); most = Math.max(most, await js("document.querySelectorAll('#pages .page > svg, #pages .page > canvas').length")); }
    await wait(800); check(path.basename(f), true, `${n}쪽, 여는 데 ${ms}ms, 들고 있는 쪽 최대 ${most} 끝 ${await js("document.querySelectorAll('#pages .page > svg, #pages .page > canvas').length")}`);
    await shot(`${label}-문서-${docs.indexOf(f) + 1}`); await back(); await until('닫기', gone);
  } catch (e) { // 하나가 안 열려도 다음 문서로 간다
    check(path.basename(f), false, String(e?.message || e).split('\n')[0]); await shot(`${label}-문서-${docs.indexOf(f) + 1}-멈춤`).catch(() => {});
    for (let i = 0; i < 4 && !(await js(gone).catch(() => false)); i++) { await back(700).catch(() => {}); await js("[...document.querySelectorAll('#m-sheet button, .odc-ask button')].find((b) => /안 함/.test(b.textContent))?.click()").catch(() => {}); }
  }
}
for (const run of given ? [phone] : [phone, tablet]) try { await run(); } catch (e) { console.error(e); bad++; await shot(`멈춘 곳-${run.name}`).catch(() => {}); }
const seen = [...new Set(errors)]; if (seen.length) console.log(`\n화면의 오류 ${seen.length}가지\n${seen.slice(0, 20).join('\n')}`);
ws.close(); proc?.kill(); server.close();
console.log(bad ? `\n${bad}가지가 맞지 않아요.` : '\n모두 맞아요.'); process.exitCode = bad ? 1 : 0;
setTimeout(() => { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); process.exit(); }, 500);
