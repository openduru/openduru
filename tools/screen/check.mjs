// 형식마다 새로 만들고, 치고, 저장하고, 다시 열어 또 고치는 것을 PC·태블릿·휴대폰 크기의 화면에서 실제로 눌러 본다.
//   npm run web
//   OPENDURU_PAGE=mobile npx vite build --outDir dist-android/page
//   node tools/screen/check.mjs <크롬이나 엣지 경로> [pc|tablet|phone …]
// 그림은 dist-android/shots에 남는다. 진짜 자판과 저장 창은 흉내 낼 수 없으니 기기에서 본다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip, writeZip } from '../../src/tools/zip.js';
import { loadEngine } from '../perf/make-doc.mjs';
import { launch, serve, wait } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), [exe, ...want] = process.argv.slice(2);
if (!exe) { console.error('크롬이나 엣지의 경로를 적어 주세요.'); process.exit(1); }
const shots = path.join(root, 'dist-android/shots'); fs.mkdirSync(shots, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openduru-files-')), web = await serve(path.join(root, 'dist-web')), app = await serve(path.join(root, 'dist-android/page')), b = await launch(exe);
let bad = 0, good = 0, where = '';
const check = (name, ok, more = '') => { if (ok) good++; else bad++; console.log(`  ${ok ? '✓' : '✗'} ${name}${more && !ok ? ` (${more})` : ''}`); };
const shot = (name) => b.shot(path.join(shots, `화면-${where}-${name}.png`));

/** 파일 안의 글(태그는 뺀다). 글이 글자마다 나뉘어 적혀도 이어 읽는다 */
async function words(bytes, ext) {
  if (ext === 'txt' || ext === 'md') return bytes.toString('utf8');
  let out = ''; for (const { name, data } of await readZip(new Uint8Array(bytes))) if (/\.xml$/i.test(name)) out += Buffer.from(data).toString('utf8').replace(/<[^>]*>/g, '');
  return out;
}
/** 커서 바로 왼쪽에 방금 친 글자가 정말 보이는가. 화면 그림의 점을 읽는다(셈이 아니라 보이는 것을 본다) */
async function caretByInk(sel) {
  const at = await b.js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.getBoundingClientRect().height); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top, h: r.height }; })()`);
  if (!at) return { ok: false, why: '커서가 안 보임' };
  const hide = (on) => b.js(`(() => { let s = document.getElementById('no-caret'); if (!s) { s = document.createElement('style'); s.id = 'no-caret'; document.head.append(s); } s.textContent = ${on} ? '${sel.split(',').map((x) => x.trim()).join(',')} { visibility: hidden !important }' : ''; })()`);
  await hide(true); await wait(60);
  const k = 2, w = at.h * 1.3, clip = { x: Math.max(0, at.x - w), y: at.y + at.h * 0.12, width: w + at.h * 0.4, height: at.h * 0.76, scale: k }, { data } = await b.send('Page.captureScreenshot', { format: 'png', clip }); await hide(false);
  const ink = await b.js(`(async () => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,${data}')).blob()), c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data; let r = -1, t = 1e9, m = -1; for (let y = 0; y < i.height; y++) for (let x = 0; x < i.width; x++) { const p = (y * i.width + x) * 4; if (d[p] + d[p + 1] + d[p + 2] < 330) { r = Math.max(r, x); t = Math.min(t, y); m = Math.max(m, y); } } return { r, t, m, s: i.width / ${clip.width} }; })()`).catch((e) => ({ r: -1, e: e.message }));
  if (ink.r < 0) return { ok: false, why: `커서 왼쪽에 글자가 없음 ${ink.e || ''}` };
  const gap = at.x - (clip.x + ink.r / ink.s), tall = (ink.m - ink.t) / ink.s / at.h; // 커서 높이의 가운데 띠에서 본다(위아래의 표 선과 상자 테두리는 빼고)
  return { ok: gap > -0.2 * at.h && gap < 0.45 * at.h && tall > 0.35, why: `가로 ${gap.toFixed(1)}, 글자가 보이는 높이 ${(tall * 100).toFixed(0)}%, 커서 높이 ${at.h.toFixed(1)}` };
}
/** 겹친 단추, 화면 밖으로 나간 단추, 잘린 글 */
async function layout(name) {
  const r = await b.js(`(() => {
    const say = (e) => (e.getAttribute('aria-label') || e.textContent || e.title || e.id || e.className).trim().replace(/\\s+/g, ' ').slice(0, 16), out = [], cut = [], over = [], list = [];
    for (const e of document.querySelectorAll('button, select, input:not([type=hidden]):not([type=file])')) {
      const r = e.getBoundingClientRect(), st = getComputedStyle(e); if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.opacity === '0' || e.closest('.page, .thumb')) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, t = document.elementFromPoint(cx, cy); if (cx >= 0 && cx < innerWidth && (!t || !(e.contains(t) || t.contains(e)))) { const o = t?.closest('button, select, input'); if (o && !o.contains(e) && !e.contains(o) && o.parentElement === e.parentElement) over.push(say(e) + '↔' + say(o)); continue; }
      let box = e.parentElement; while (box && !/auto|scroll|hidden/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
      if ((r.left < -1 || r.right > innerWidth + 1) && !(box && box.scrollWidth > box.clientWidth)) out.push(say(e));
      if (e.matches('button') && e.scrollWidth > e.clientWidth + 2 && st.overflowX !== 'visible' && st.textOverflow !== 'ellipsis') cut.push(say(e)); list.push([e, r]);
    }
    for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) { const [p, a] = list[i], [q, c] = list[k]; if (p.contains(q) || q.contains(p) || p.closest('label') !== null && p.closest('label') === q.closest('label')) continue; const w = Math.min(a.right, c.right) - Math.max(a.left, c.left), h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top); if (w > 4 && h > 4 && p.parentElement === q.parentElement) over.push(say(p) + '↔' + say(q)); }
    return { out, cut, over, wide: document.documentElement.scrollWidth - innerWidth };
  })()`);
  const all = [...r.out.map((x) => `밖: ${x}`), ...r.cut.map((x) => `잘림: ${x}`), ...r.over.map((x) => `겹침: ${x}`), ...(r.wide > 1 ? [`옆으로 ${r.wide}px 넘침`] : [])]; check(`${name}: 단추가 겹치거나 밖으로 나가지 않는다`, !all.length, all.slice(0, 8).join(', ')); if (all.length) await shot(`단추-${name}`);
}

/** 여는 데 오래 걸리는 한글 문서. 스무 문단을 되풀이한다 */
let bigFile = '';
async function big() {
  if (bigFile) return bigFile;
  const { HwpDocument, blankBytes } = await loadEngine(root), d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')), T = '새별이는 아침마다 텃밭에 물을 주고 잎의 길이를 자로 재어 적는다. '.repeat(5);
  for (let i = 0; i < 21; i++) { d.insertText(0, i, 0, T); if (i < 20) d.splitParagraph(0, i, T.length); }
  const files = await readZip(d.exportHwpx()), f = files.find((x) => /section0\.xml$/.test(x.name)), x = new TextDecoder().decode(f.data), at = x.indexOf('</hp:p>') + 7, end = x.lastIndexOf('</hp:p>') + 7;
  f.data = new TextEncoder().encode(x.slice(0, at) + x.slice(at, end).repeat(240) + x.slice(end)); bigFile = path.join(tmp, '큰 문서.hwpx'); fs.writeFileSync(bigFile, await writeZip(files)); return bigFile;
}
/** 큰 문서: 첫 쪽이 먼저 보이고, 그만둘 수 있고, 다시 열면 끝까지 열린다 */
async function slowOpen(o) {
  const file = await big(), slow = (rate) => b.send('Emulation.setCPUThrottlingRate', { rate });
  await slow(4); await b.give(o.input, file); await b.until('첫 쪽이 먼저 보임', `document.querySelector('${o.page} svg') && !document.querySelector('${o.page}').hidden && !document.querySelector('${o.stop}').hidden`, 60_000); await shot('큰 문서-여는 중');
  check('큰 문서: 다 열리기 전에 첫 쪽이 보인다', !(await b.js(o.opened))); await b.click(o.stop); await b.until('그만둠', `document.querySelector('${o.busy}').hidden`, 20_000); await wait(1500); check('큰 문서: 여는 중에 그만둘 수 있다', !(await b.js(o.opened)));
  await slow(1); await b.give(o.input, file); await b.until('다 열림', `(${o.opened}) && document.querySelector('${o.busy}').hidden`, 60_000); const n = await b.js("document.querySelectorAll('#pages .page').length");
  await b.js("document.querySelector('#pages .page:last-child').scrollIntoView(), 0"); await b.until('마지막 쪽', "document.querySelector('#pages .page:last-child svg')").catch(() => {}); check('큰 문서: 마지막 쪽까지 보인다', n > 200 && await b.js("!!document.querySelector('#pages .page:last-child svg text')"), `${n}쪽`); await shot('큰 문서');
}

/** 영상: 한 번 눌러도 멈추지 않고, 메뉴는 한 번 더 누르면 닫히고, Tab으로 재생 정보를 본다 */
async function movie() {
  const M = path.join(root, 'tests/fixtures/media'), v = "document.querySelector('video.omv-play')", menus = "document.querySelectorAll('.od-menu').length", told = "!!document.querySelector('.omd-info:not([hidden])')";
  await b.give('#file-input', path.join(M, 'h264.mp4')); await b.until('영상', `${v}?.readyState > 1`); await b.js(`${v}.loop = true, ${v}.muted = true, ${v}.play().then(() => 0)`); await b.until('재생', `!${v}.paused`);
  await b.click('video.omv-play'); await wait(500); check('영상: 한 번 눌러도 멈추지 않는다', await b.js(`!${v}.paused`)); await b.key(' '); check('영상: Space는 멈춘다', await b.js(`${v}.paused`)); await b.key(' ');
  for (const a of ['subs', 'ab', 'more']) { const n = []; for (let i = 0; i < 3; i++) { await b.click(`.omd [data-d=${a}]`); await wait(400); n.push(await b.js(menus)); } check(`영상: ${a} 단추를 다시 누르면 메뉴가 닫힌다`, n.join() === '1,0,1', n.join()); await b.key('Escape'); await wait(100); }
  await b.key('Tab'); await wait(300); check('영상: Tab으로 재생 정보가 나온다', await b.js(told) && /160×90/.test(await b.js("document.querySelector('.omd-info').textContent")), await b.js("document.querySelector('.omd-info').textContent")); await shot('영상-정보'); await b.key('Tab'); await wait(200); check('영상: Tab을 다시 누르면 사라진다', !(await b.js(told)));
  await b.key('Tab', { shift: true }); check('영상: Shift+Tab은 초점을 옮긴다', await b.js("!document.activeElement.classList.contains('omv')")); await b.click('video.omv-play');
  await b.click('.omd [data-d=list]'); await wait(200); check('영상: 재생 목록이 열린다', await b.js("document.querySelectorAll('.omd-list:not([hidden]) [data-n]').length === 1")); await layout('영상'); await b.click('.omd-list [data-d=hide]'); await wait(100); check('영상: 재생 목록이 닫힌다', await b.js("document.querySelector('.omd-list').hidden"));
}

/** 사진: 열리고, 돌리면 돌아간 채로 보인다 */
async function photo() {
  const pic = "document.querySelector('.omv-img')"; await b.give('#file-input', path.join(root, 'tests/fixtures/media/jpg.jpg')); await b.until('사진', `${pic}?.naturalWidth > 0`);
  check('사진: 열린다', await b.js(`${pic}.getBoundingClientRect().width > 50`)); await b.key('r'); await wait(500); check('사진: R로 돌아간다', /rotate\(90deg\)/.test(await b.js(`${pic}.style.transform`)), await b.js(`${pic}.style.transform`)); await shot('사진');
}

/** 음악: 작은 창에서도 단추가 모두 보이고, 목록은 아래에 펴진다 */
async function music(w, h) {
  await b.give('#file-input', path.join(root, 'tests/fixtures/media/mp3.mp3')); await b.until('음악', "document.querySelector('audio.omv-play')?.readyState > 1");
  const out = "[...document.querySelectorAll('.omd button, .omd input')].filter((x) => { const r = x.getBoundingClientRect(); return r.width && (r.right > innerWidth || r.bottom > innerHeight); }).map((x) => x.title).join()";
  for (const [x, y] of [[380, 236], [460, 264]]) { await b.size(x, y); await wait(400); const bad = await b.js(out); check(`음악: ${x}×${y}에서 단추가 모두 보인다`, !bad, bad); } await shot('음악-작은-창');
  await b.size(460, 600); await b.click('.omd [data-d=list]'); await wait(300); check('음악: 목록이 아래에 펴진다', await b.js("document.querySelector('.omd-list').getBoundingClientRect().top >= document.querySelector('.omd').getBoundingClientRect().bottom - 1")); await shot('음악-목록');
  const on = (d) => b.js(`document.querySelector('.omd [data-d=${d}]').getAttribute('aria-pressed')`), was = await on('mix'); await b.click('.omd [data-d=mix]'); check('음악: 섞기를 켜고 끈다', was !== await on('mix')); await b.click('.omd [data-d=mix]');
  if (await b.js("document.querySelector('audio.omv-play').paused")) await b.click('.omd [data-d=play]'); await b.until('재생', "!document.querySelector('audio.omv-play').paused"); await b.click('.omd [data-d=stop]'); await wait(100); check('음악: 정지하면 처음으로 간다', await b.js("document.querySelector('audio.omv-play').paused && document.querySelector('audio.omv-play').currentTime < 0.05"));
  await b.click('.omd [data-d=list]'); await b.size(w, h);
}

// ---------------- PC와 태블릿 (index.html) ----------------
const TAB = "document.querySelector('#tablist .tab')", ASK = "document.querySelector('.odc-ask')", FORMATS = ['hwpx', 'docx', 'xlsx', 'pptx', 'txt', 'md'];
const HANGUL = ['hwpx', 'hwp', 'odt'], made = {};
const CARET = { hwpx: '.page .od-caret', docx: '.page .od-caret', pptx: '.osl-caret' };
const answer = (text) => b.js(`(() => { const x = [...document.querySelectorAll('.odc-ask button')].find((e) => e.textContent.includes(${JSON.stringify(text)})); x?.click(); return !!x; })()`);
const idle = () => b.until('일이 끝남', "document.getElementById('busy').hidden");
/** 글을 칠 자리를 누른다 */
async function putCaret(ext, first) {
  if (ext === 'pptx') {
    for (const [fx, fy] of [[0.5, 0.42], [0.5, 0.2], [0.3, 0.15], [0.3, 0.3], [0.5, 0.6], [0.2, 0.5]]) { // 글이 든 상자를 찾아 누른다
      const p = await b.js(`(() => { const r = document.querySelector('#pages .page').getBoundingClientRect(); return { x: r.left + r.width * ${fx}, y: r.top + r.height * ${fy} }; })()`), on = () => b.js("!!document.querySelector('.osl-caret')");
      await b.press(p); await wait(300); if (await on()) return; await wait(350); await b.press(p, 2); await wait(400); if (await on()) return; await b.key('Escape');
    }
    throw new Error('슬라이드에서 글을 찾지 못함');
  }
  if (ext === 'xlsx') { const p = await b.js("(() => { const r = document.querySelector('#sheet-page canvas').getBoundingClientRect(); return { x: r.left + 90, y: r.top + 32 }; })()"); await b.press(p); await wait(200); if (where === 'tablet') { await wait(400); await b.press(p, 2); await wait(300); } return; }
  if (ext === 'txt' || ext === 'md') { if (await b.js("!document.querySelector('textarea.otx-ta')?.getClientRects().length")) await b.js("document.querySelector('[data-t=write]').click()"); await wait(200); await b.click('textarea.otx-ta'); return; }
  if (first || ext === 'docx') { const p = await b.js("(() => { const r = document.querySelector('#pages .page').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.125 }; })()"); await b.press(p); await wait(350); return; }
  const p = await b.js("(() => { const e = __openduru.editing.editor, r = e.ops.rect({ sec: 0, para: 0, off: 0, cell: null }), q = e.viewer.pageEls[0].getBoundingClientRect(), k = q.width / e.adapter.pageSize(0).width; return { x: q.left + (r.x + 1) * k, y: q.top + (r.y + r.height / 2) * k }; })()"); await b.press(p); await wait(350);
}
/** 저장 단추를 누르고, 묻는 것이 있으면 대답한다 → 저장한 파일 */
async function saveNow(ext) {
  if (where === 'tablet') await b.js("document.getElementById('rbt-home').click(), document.getElementById('btn-save').click()"); else await b.key('s', { ctrl: true });
  await b.until('저장', `window.__saved.length || ${ASK}`); if (await b.js(`!!${ASK}`)) { const asked = await b.js(`${ASK}.innerText.replace(/\\s+/g, ' ')`); if (!(await answer(ext === 'md' ? '마크다운' : ext === 'txt' ? '텍스트' : ext === 'hwp' ? 'HWP로' : '저장'))) throw new Error(`모르는 물음: ${asked}`); }
  const f = await b.saved(); await idle(); await wait(150); return f;
}
/** HWP는 압축된 덩어리라 앱의 엔진으로 읽는다 */
const inHwp = async (bytes) => { const { default: init, HwpDocument } = await import('@rhwp/core'); globalThis.measureTextWidth ||= (font, t) => t.length * 8; await init({ module_or_path: fs.readFileSync(path.join(root, 'vendor/rhwp-core/rhwp_bg.wasm')) }); const d = new HwpDocument(new Uint8Array(bytes)); let out = ''; for (let i = 0; i < d.getParagraphCount(0); i++) out += `${d.getTextRange(0, i, 0, d.getParagraphLength(0, i))}\n`; return out; };
const closeTab = async () => { const n = await b.js("document.querySelectorAll('#tablist .tab').length"); await b.js("(document.querySelector('#tablist .tab.active .tab-x, #tablist .tab[aria-selected=true] .tab-x') || document.querySelector('#tablist .tab .tab-x')).click()"); await wait(400); return (await b.js(`!!${ASK}`)) ? '물음' : (await b.js("document.querySelectorAll('#tablist .tab').length")) < n ? '닫힘' : '그대로'; };

async function round(ext) {
  await b.js("document.getElementById('btn-new')?.click()"); await b.until('새 문서 고르기', `${ASK}?.querySelector('[data-a=${ext}]')`); await b.click(`.odc-ask [data-a=${ext}]`); await b.until('새 문서', `!${ASK} && ${TAB}`); await idle(); await wait(900);
  await putCaret(ext, true); await b.type('자람'); await wait(600);
  if (CARET[ext]) {
    let c = await caretByInk(CARET[ext]); check(`${ext}: 친 글자 바로 뒤에 커서가 있다`, c.ok, c.why); if (!c.ok) await shot(`${ext}-커서`);
    const [w, h, k] = SIZE[where]; if (where === 'tablet') await b.size(h, w, k); else await b.size(1000, 700); await wait(900);
    c = await caretByInk(CARET[ext]); check(`${ext}: 창 크기를 바꿔도 커서가 글자 뒤에 있다`, c.ok, c.why); if (!c.ok) await shot(`${ext}-커서-크기`); await b.size(w, h, k); await wait(700);
  }
  if (ext === 'xlsx') { await b.key('Enter'); await wait(700); }
  let f = await saveNow(ext); check(`${ext}: 저장한 파일에 친 글이 있다`, f.name.endsWith(`.${ext}`) && (await words(f.bytes, ext)).includes('자람'), f.name);
  if (ext === 'hwpx') for (const e of ['hwp', 'odt']) { // 같은 글의 HWP와 ODT도 만들어 두고 뒤에 열어 고친다
    await b.js(`window.__saved.length = 0, __openduru.adapter.export('${e}').then((x) => { let s = ''; for (let i = 0; i < x.length; i += 32768) s += String.fromCharCode(...x.subarray(i, i + 32768)); window.__saved.push({ name: 'x.${e}', b64: btoa(s) }); })`); made[e] = path.join(tmp, `시험.${e}`); fs.writeFileSync(made[e], (await b.saved()).bytes);
  }
  const end = await closeTab(); check(`${ext}: 저장한 뒤에는 묻지 않고 닫힌다`, end === '닫힘', end); if (end === '물음') { await answer('안 함'); await wait(400); }
  const to = path.join(tmp, `시험.${ext}`); fs.writeFileSync(to, f.bytes); await again(ext, to);
}
/** 있는 파일을 열어 고치고, 되돌렸다 다시 하고, 저장한다. keep: 그대로 남아야 하는 글 */
async function again(ext, to, keep = ext === 'xlsx' ? '' : '자람', name = ext) {
  await b.give('#file-input', to); await b.until('다시 열기', TAB); await idle(); await wait(1000); await shot(`${name}-다시`);
  await putCaret(ext, false); await b.type('도담'); await wait(600); if (ext === 'xlsx') { await b.key('Enter'); await wait(700); }
  await b.key('z', { ctrl: true }); await wait(700); if (HANGUL.includes(ext)) await b.key('z', { ctrl: true, shift: true }); else await b.key('y', { ctrl: true }); await wait(700); // 되돌렸다가 다시 한다(한글 문서의 Ctrl+Y는 줄 지우기)
  const shut = await closeTab(); check(`${name}: 고친 것이 있으면 닫기 전에 묻는다`, shut === '물음', shut); if (shut === '물음') { await answer('취소'); await wait(300); }
  if (shut !== '닫힘') { const f = await saveNow(ext), all = ext === 'hwp' ? await inHwp(f.bytes) : await words(f.bytes, ext); check(`${name}: 다시 열어 고친 글이 저장된다`, f.name.endsWith(`.${ext}`) && all.includes('도담') && all.replace('도담', '').includes(keep), `${f.name} ${all.slice(0, 80)}`); await closeTab(); if (await b.js(`!!${ASK}`)) { await answer('안 함'); await wait(300); } }
}
/** 표: Tab으로 칸을 끝까지 다니고, 화살표로 내려가고, 표 밖으로 나온다 */
async function table() {
  await b.js("document.getElementById('btn-new')?.click()"); await b.until('새 문서 고르기', `${ASK}?.querySelector('[data-a=hwpx]')`); await b.click('.odc-ask [data-a=hwpx]'); await b.until('새 문서', `!${ASK} && ${TAB}`); await idle(); await wait(900); await putCaret('hwpx', true);
  const E = '__openduru.editing.editor'; await b.js(`${E}.insertTable(3, 3), 0`); await wait(500); const cell = () => b.js(`${E}.caret?.cell ? JSON.stringify(${E}.caret.cell) : ''`), seen = new Set();
  if (!(await cell())) { await b.key('ArrowUp'); await wait(200); }
  check('표를 넣으면 첫 칸에서 친다', !!(await cell()), await b.js(`JSON.stringify(${E}.caret)`));
  for (let i = 0; i < 9; i++) { seen.add(await cell()); await b.type('가'); if (i < 8) { await b.key('Tab'); await wait(120); } } check('Tab으로 아홉 칸을 모두 다닌다', seen.size === 9, String(seen.size));
  const c = await caretByInk(CARET.hwpx); check('표 안에서도 커서가 글자 뒤에 있다', c.ok, c.why); await b.key('Enter'); await b.type('나'); await wait(300); const d = await caretByInk(CARET.hwpx); check('칸 안에서 줄을 바꿔 친다', d.ok && !!(await cell()), d.why); await shot('표');
  for (let i = 0; i < 4 && (await cell()); i++) { await b.key('ArrowDown'); await wait(150); } check('화살표로 표 아래로 나온다', !(await cell())); await closeTab(); await answer('안 함'); await wait(300);
}
async function desk() {
  const [w, h, k] = SIZE[where], pc = where === 'pc'; await b.open(`${(pc ? web : app).at}/index.html`, { width: w, height: h, scale: k, mobile: !pc }); await b.until('처음 화면', "!!document.getElementById('btn-new') && !!window.__openduru && document.readyState === 'complete'"); await wait(1500); await layout('처음 화면');
  for (const ext of FORMATS) try { await round(ext); } catch (e) { check(`${ext}: 끝까지 해 본다`, false, String(e.message).split('\n')[0]); await shot(`${ext}-멈춤`); await answer('취소'); await answer('안 함'); await b.js(`document.querySelectorAll('#tablist .tab .tab-x').forEach((x) => x.click())`); await wait(400); await answer('안 함'); await wait(400); }
  const F = path.join(root, 'tests/fixtures/office');
  for (const [ext, to, keep, name] of [['hwp', made.hwp, '자람'], ['odt', made.odt, '자람'], ['xlsx', `${F}/xlsx/03-keep.xlsx`, '', '있던 엑셀'], ['pptx', `${F}/pptx/09-master.pptx`, '', '있던 파워포인트']]) try { if (to) await again(ext, to, keep, name || ext); } catch (e) { check(`${name || ext}: 끝까지 해 본다`, false, String(e.message).split('\n')[0]); await shot(`${name || ext}-멈춤`); await answer('취소'); await closeTab(); await answer('안 함'); await wait(400); }
  await table().catch(async (e) => { check('표를 끝까지 해 본다', false, String(e.message).split('\n')[0]); await shot('표-멈춤'); });
  await slowOpen({ input: '#file-input', page: '#busy-page', stop: '#busy-stop', busy: '#busy', opened: `!!${TAB}` }).catch(async (e) => { check('큰 문서를 끝까지 해 본다', false, String(e.message).split('\n')[0]); await shot('큰 문서-멈춤'); await b.send('Emulation.setCPUThrottlingRate', { rate: 1 }); }); await closeTab(); await wait(300);
  await photo().catch((e) => check('사진을 끝까지 해 본다', false, String(e.message).split('\n')[0])); await closeTab();
  if (pc) { await movie().catch(async (e) => { check('영상을 끝까지 해 본다', false, String(e.message).split('\n')[0]); await shot('영상-멈춤'); }); await closeTab(); await music(w, h).catch(async (e) => { check('음악을 끝까지 해 본다', false, String(e.message).split('\n')[0]); await shot('음악-멈춤'); await b.size(w, h); }); await closeTab(); await wait(300); }
  if (pc) for (const width of [1920, 1280, 1024, 800]) { // 창 너비마다 도구 모음의 탭을 모두 본다
    await b.size(width, 800); await wait(500); if (!(await b.js(`!!${TAB}`))) { await b.js("document.getElementById('btn-new').click()"); await wait(500); await b.click('.odc-ask [data-a=hwpx]'); await b.until('새 문서', `!${ASK} && ${TAB}`); await wait(900); }
    for (const t of await b.js("[...document.querySelectorAll('[id^=rbt-]')].filter((e) => e.getClientRects().length).map((e) => e.id)")) { await b.js(`document.getElementById('${t}').click()`); await wait(180); await layout(`${width} ${await b.js(`document.getElementById('${t}').textContent.trim()`)}`); }
  }
}

// ---------------- 휴대폰 (mobile.html) ----------------
const row = (t) => b.js(`(() => { const x = [...document.querySelectorAll('#m-sheet button')].find((e) => e.textContent.includes(${JSON.stringify(t)})); x?.click(); return !!x; })()`), sheetOpen = "document.getElementById('m-sheet').open", calm = () => b.until('일이 끝남', "document.getElementById('m-busy').hidden");
async function savePhone(ext) { await b.click('#m-save'); await b.until('저장', `window.__saved.length || ${sheetOpen}`); if (await b.js(sheetOpen)) await row(ext === 'md' ? '마크다운' : ext === 'txt' ? '텍스트' : '저장'); const f = await b.saved(); await calm(); await wait(200); return f; }
async function roundPhone(ext, name) {
  const home = async () => { for (let i = 0; i < 4 && (await b.js('!!__openduru.kind')); i++) { await b.js('history.back()'); await wait(600); if (await b.js(sheetOpen)) return '물음'; } return '닫힘'; }, typeIn = async (first) => {
    if (ext === 'hwpx') { if (!(await b.js('!!__openduru.editor?.enabled'))) { await b.click('#m-edit'); await b.until('고치기', '__openduru.editor?.enabled'); await wait(500); } if (!first) { const p = await b.js("(() => { const e = __openduru.editor, r = e.ops.rect({ sec: 0, para: 0, off: 0, cell: null }), q = e.viewer.pageEls[0].getBoundingClientRect(), k = q.width / e.adapter.pageSize(0).width; return { x: q.left + (r.x + 1) * k, y: q.top + (r.y + r.height / 2) * k }; })()"); await b.press(p); await wait(450); } }
    else if (ext === 'xlsx') { const p = await b.js("(() => { const r = document.querySelector('#sheet-page canvas').getBoundingClientRect(); return { x: r.left + 90, y: r.top + 32 }; })()"); await b.press(p); await wait(500); await b.press(p, 2); await wait(400); }
    else { if (await b.js("!document.querySelector('textarea.otx-ta')?.getClientRects().length")) await b.click('[data-t=write]'); await wait(250); await b.click('textarea.otx-ta'); await wait(200); }
    await b.type(first ? '자람' : '도담'); await wait(500);
  };
  await b.js("document.querySelector('[data-tab=home]').click()"); await wait(200); await b.click('#m-new'); await b.until('새 문서 고르기', sheetOpen); await wait(300); if (!(await row(name))) { check(`${ext}: 새 문서`, false, '고를 것이 없음'); await b.js('history.back()'); return; }
  await b.until('새 문서', '!!__openduru.kind'); await calm(); await wait(700); await typeIn(true);
  if (ext === 'hwpx') { const c = await caretByInk(CARET.hwpx); check(`${ext}: 친 글자 바로 뒤에 커서가 있다`, c.ok, c.why); if (!c.ok) await shot(`${ext}-커서`); await b.size(891, 412, 3.5); await wait(900); const d = await caretByInk(CARET.hwpx); check(`${ext}: 가로로 돌려도 커서가 글자 뒤에 있다`, d.ok, d.why); if (!d.ok) await shot(`${ext}-커서-가로`); await b.size(...SIZE.phone); await wait(800); await b.click('#m-done'); await wait(300); }
  if (ext === 'xlsx') { await b.key('Enter'); await wait(700); } await layout(`${ext} 고치는 화면`);
  let f = await savePhone(ext); check(`${ext}: 저장한 파일에 친 글이 있다`, f.name.endsWith(`.${ext}`) && (await words(f.bytes, ext)).includes('자람'), f.name);
  const end = await home(); check(`${ext}: 저장한 뒤에는 묻지 않고 닫힌다`, end === '닫힘', end); if (end === '물음') { await row('저장 안 함'); await wait(500); }
  const to = path.join(tmp, `휴대폰.${ext}`); fs.writeFileSync(to, f.bytes); await b.give('#m-file', to); await b.until('다시 열기', '!!__openduru.kind'); await calm(); await wait(900); await shot(`${ext}-다시`); await typeIn(false); if (ext === 'hwpx') { await b.click('#m-done'); await wait(300); } if (ext === 'xlsx') { await b.key('Enter'); await wait(700); }
  const again = await home(); check(`${ext}: 고친 것이 있으면 닫기 전에 묻는다`, again === '물음', again); if (again !== '물음') return; if (!(await row('취소'))) await b.js('history.back()'); await wait(500);
  f = await savePhone(ext); const all = await words(f.bytes, ext); check(`${ext}: 다시 열어 고친 글이 저장된다`, all.includes('도담') && (ext === 'xlsx' || all.includes('자람')), all.slice(0, 80)); await home(); if (await b.js(sheetOpen)) { await row('저장 안 함'); await wait(500); }
}
async function phone() {
  const [w, h, k] = SIZE.phone; await b.open(`${app.at}/mobile.html`, { width: w, height: h, scale: k, mobile: true }); await b.until('처음 화면', 'document.body?.dataset.ready'); await wait(500); await b.js("localStorage.setItem('openduru.mobile.back', 'close')"); await layout('처음 화면');
  for (const [ext, name] of [['hwpx', '한글 문서'], ['xlsx', '엑셀'], ['txt', '텍스트'], ['md', '마크다운']]) try { await roundPhone(ext, name); } catch (e) { check(`${ext}: 끝까지 해 본다`, false, String(e.message).split('\n')[0]); await shot(`${ext}-멈춤`); await b.send('Page.reload'); await b.until('처음 화면', 'document.body?.dataset.ready'); await wait(500); }
  await slowOpen({ input: '#m-file', page: '#m-busy-page', stop: '#m-busy-stop', busy: '#m-busy', opened: '!!__openduru.kind' }).catch(async (e) => { check('큰 문서를 끝까지 해 본다', false, String(e.message).split('\n')[0]); await shot('큰 문서-멈춤'); await b.send('Emulation.setCPUThrottlingRate', { rate: 1 }); });
}

const SIZE = { pc: [1440, 900, 1], tablet: [1480, 924, 2], phone: [412, 891, 3.5] }, NAME = { pc: 'PC', tablet: '태블릿', phone: '휴대폰' };
for (where of want.length ? want : ['pc', 'tablet', 'phone']) {
  console.log(`\n${NAME[where]}`); const e0 = b.errors.length, a0 = b.away.length;
  try { await (where === 'phone' ? phone : desk)(); } catch (e) { check('끝까지 해 본다', false, String(e.message).split('\n')[0]); await shot('멈춤').catch(() => {}); }
  const errs = [...new Set(b.errors.slice(e0))], away = [...new Set(b.away.slice(a0))]; check('화면에 오류가 없다', !errs.length, errs.slice(0, 4).join(' / ').slice(0, 600)); check('바깥으로 나가는 요청이 없다', !away.length, away.slice(0, 4).join(', '));
}
await b.close(); web.close(); app.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `\n${good}가지 맞고 ${bad}가지가 맞지 않아요.` : `\n${good}가지 모두 맞아요.`); process.exit(bad ? 1 : 0);
