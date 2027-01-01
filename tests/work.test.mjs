// 함께 쓰는 '일하는 중' 틀: 멈추면 파일을 쓰지 않고, 도는 표시와 닫기는 어느 창에서나 같다. 맨 위로 단추도 여기서 본다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { PDFDocument } from 'pdf-lib';
registerHooks({ load: (url, ctx, next) => (/\/ui\/icons\.js$/.test(url) ? { format: 'module', source: 'export const icon = () => ""; export const applyIcons = () => {};', shortCircuit: true } : next(url, ctx)) });
const { FREE, newJob, spin, startWork, Stopped } = await import('../src/ui/work.js');
const { runConversion } = await import('../src/convert/convert-engine.js');
const { imagesToPdf, mergePdfFiles } = await import('../src/tools/pdf-tools.js');
const { glide, showTop } = await import('../src/ui/to-top.js');

let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

console.log('일 멈추기');
await ok('멈춘 일은 다음 걸음에서 풀리고, 기다리던 것이 끝나도 이어 가지 않는다', async () => {
  const seen = [], job = newJob((f, t) => seen.push([f, t])); job.progress(0.5, '반'); assert.deepEqual(seen, [[0.5, '반']]);
  const late = job.wait(new Promise((r) => { setTimeout(r, 5, 1); })); job.stop();
  await assert.rejects(late, Stopped); assert.throws(() => job.check(), (e) => e.code === 'stopped'); assert.throws(() => job.progress(1), Stopped); assert.equal(seen.length, 1); assert.equal(job.signal.aborted, true);
});
await ok('일하는 동안 누른 단추만 돌고, 닫기와 빼기는 살아 있고, 끝나면 모두 되돌린다', () => {
  const node = (free, disabled = false) => ({ free, disabled, set: new Set(), attrs: {}, matches(s) { assert.equal(s, FREE); return this.free; }, classList: { toggle(c, on) { this.on = on ? c : ''; } }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } });
  const go = node(false), pick = node(false), close = node(true), rm = node(true), was = node(false, true), all = [go, pick, close, rm, was];
  globalThis.document = { activeElement: null, body: {} };
  const w = startWork({ querySelectorAll: () => all, isConnected: false }, go, () => {});
  assert.deepEqual(all.map((b) => b.disabled), [false, true, false, false, true]); assert.equal(go.classList.on, 'spin'); assert.equal(go.attrs['aria-busy'], 'true');
  w.end(); w.end(); assert.deepEqual(all.map((b) => b.disabled), [false, false, false, false, true]); assert.equal(go.classList.on, ''); assert.equal(go.attrs['aria-busy'], undefined); spin(null, true);
});
await ok('PDF 합치기와 이미지 묶기는 파일 하나마다 멈출 수 있다', async () => {
  const d = await PDFDocument.create(); d.addPage([100, 100]); const bytes = await d.save(), png = new Uint8Array(fs.readFileSync(new URL('../src-tauri/icons/32x32.png', import.meta.url)));
  const stopAt = (k) => { const job = newJob(); let i = 0; return () => { if (i++ === k) job.stop(); job.check(); }; };
  await assert.rejects(mergePdfFiles([{ name: 'a', bytes }, { name: 'b', bytes }], { onProgress: stopAt(1) }), Stopped);
  await assert.rejects(imagesToPdf([{ name: 'a.png', bytes: png }, { name: 'b.png', bytes: png }], { onProgress: stopAt(1) }), Stopped);
  const steps = []; await imagesToPdf([{ name: 'a.png', bytes: png }, { name: 'b.png', bytes: png }], { onProgress: (k) => steps.push(k) }); assert.deepEqual(steps, [0, 1]);
});
await ok('PDF로 변환하다 멈추면 하던 파일은 쓰지 않고 남은 파일은 취소로 남는다', async () => {
  const ac = new AbortController(), wrote = [], state = {}, items = ['a', 'b', 'c'].map((id) => ({ id, name: `${id}.hwp`, path: `C:\\${id}.hwp` }));
  const io = { plan: async (p) => p.map((src) => ({ src, pdf: src.replace('.hwp', '.pdf') })), read: async () => new Uint8Array(1), writePath: async (p) => { wrote.push(p); }, renderSelf: async (b, name, { check }) => { check(); if (name === 'b.hwp') { ac.abort(); check(); } return b; } };
  const r = await runConversion({ items, options: { mode: 'openduru' }, status: null, io, onItem: (id, s) => { state[id] = s; }, signal: ac.signal });
  assert.deepEqual(wrote, ['C:\\a.pdf']); assert.deepEqual(state, { a: 'done', b: 'cancel', c: 'cancel' }); assert.deepEqual([r.ok, r.fail, r.cancelled], [1, 0, true]);
});
await ok('합쳐서 만들다 멈추면 합친 파일도 쓰지 않는다', async () => {
  const ac = new AbortController(), wrote = [], items = ['a', 'b'].map((id) => ({ id, name: `${id}.hwp`, path: `C:\\${id}.hwp` }));
  const io = { tempDir: async () => 'T', join: (d, x) => `${d}\\${x}`, cleanupTemp: async () => {}, read: async () => new Uint8Array(1), writePath: async (p) => { wrote.push(p); }, renderSelf: async (b, name) => { if (name === 'b.hwp') ac.abort(); return b; }, mergePdfs: async () => ({ bytes: new Uint8Array(1), pages: 1 }) };
  const r = await runConversion({ items, options: { mode: 'openduru', merge: { enabled: true, outPath: 'C:\\합침.pdf' } }, status: null, io, signal: ac.signal }); assert.deepEqual(wrote, []); assert.equal(r.output, null);
});

console.log('창마다 같은 방식');
const code = ['src/tools/tools-panel.js', 'src/photo/batch-ui.js', 'src/photo/album-ui.js', 'src/photo/edit-ui.js', 'src/sound/sound-ui.js', 'src/archive/pack-ui.js', 'src/pdf/ocr.js', 'src/pdf/redact-ui.js', 'src/pdf/page-jobs.js'];
await ok('도구 창은 모두 d.work로 일하고, 따로 잠그지 않는다', () => { for (const f of code) { const s = read(f); assert.match(s, /\bd\.work\(/, f); assert.ok(!/\bd\.busy = /.test(s), f); } });
await ok('닫기와 Esc는 일하는 중에도 듣는다', () => { const s = read('src/ui/dialog.js'); assert.ok(!/!api\.busy/.test(s)); assert.equal((s.match(/api\.leave\(\)/g) || []).length, 2); assert.ok(!/confirm\(/.test(read('src/convert/convert-panel.js'))); });
await ok('PDF를 한글로 바꾸면 HWPX로 저장한다(HWP는 고르지 않는다)', () => {
  const s = read('src/tools/tools-panel.js'), sel = /가져올 PDF 열기[\s\S]*?<select class="odt-fmt">(.*?)<\/select>/.exec(s)[1]; assert.deepEqual([...sel.matchAll(/value="(\w+)"/g)].map((m) => m[1]), ['hwpx', 'docx']);
  assert.match(read('src/convert/pdf-to-hwp/app.js'), /format = 'hwpx'/); assert.match(read('src/main.js'), /: \['pdf', 'docx', 'hwpx', 'odt', 'html', 'epub', 'txt', 'png', 'jpg'\]/);
});
await ok('실행 단추와 목록 단추에 그림이 있고, 그 그림 파일이 있다', () => {
  for (const f of [...code, 'src/photo/files.js', 'src/convert/convert-panel.js', 'src/pdf/sign.js']) for (const [, name] of read(f).matchAll(/data-icon="(\w+)"/g)) assert.ok(fs.existsSync(new URL(`../src/ui/icons/${name}.svg`, import.meta.url)), `${f}: ${name}`);
  for (const f of code) for (const [b] of read(f).matchAll(/<button class="primary" data-act="go"[^>]*>/g)) assert.match(b, /data-icon=/, f);
  assert.ok(!/FOOT\('[^']*'\)/.test(read('src/tools/tools-panel.js')));
});
await ok('엑셀, 사진으로 옮겨 가면 슬라이드 메뉴를 감춘다', () => { const s = read('src/main.js'), i = s.indexOf('function showWelcome()'), body = s.slice(i, s.indexOf('\n}', i)); assert.match(body, /showSlideTab\(false\)/); assert.match(body, /attachSlides\(null\)/); assert.match(body, /slides-doc/); });

console.log('맨 위로');
await ok('한 화면 넘게 내렸을 때만 보이고, 먼 길은 바로 간다', () => {
  const at = (scrollTop) => ({ scrollTop, clientHeight: 800, scrollHeight: 9000 }); assert.equal(showTop(at(0)), false); assert.equal(showTop(at(500)), false); assert.equal(showTop(at(900)), true);
  assert.equal(glide(at(900)), 'smooth'); assert.equal(glide(at(8000)), 'auto'); assert.equal(glide(at(900), true), 'auto');
});
console.log(`일 멈추기와 맨 위로 시험 ${n}개 통과`);
