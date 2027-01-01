// pdf.js를 올릴 때 조용히 깨지기 쉬운 쓰임새. 여기서 걸리면 src/pdf-doc.js와 polyfills.js도 함께 고친다.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const { noTicks } = await import('../src/pdf/forms.js');
const open = (data) => pdfjs.getDocument({ data, verbosity: 0 }).promise;
const make = async (fill) => { const d = await PDFDocument.create(), p = d.addPage([200, 200]); await fill?.(d, p); return new Uint8Array(await d.save()); };

test('양식이 있는지는 getFieldObjects의 size로 안다(pdf.js 6부터 Map)', async () => {
  const form = await open(await make((d, p) => d.getForm().createTextField('이름').addToPage(p, { x: 9, y: 9, width: 90, height: 20 }))), none = await open(await make());
  assert.equal((await form.getFieldObjects()).size, 1); assert.equal(!!(await none.getFieldObjects())?.size, false);
  await form.loadingTask.destroy(); await none.loadingTask.destroy();
});
test('화면에 그릴 때 체크와 라디오의 두 모습은 빼고 나머지 칸은 그린다', async () => {
  const pdf = await open(await make((d, p) => { const f = d.getForm(), at = (x) => ({ x, y: 9, width: 15, height: 15 }); f.createCheckBox('동의').addToPage(p, at(9)); f.createRadioGroup('학년').addOptionToPage('1', p, at(40)); const b = f.createButton('단추'); b.addToPage('go', p, at(80)); }));
  const list = await (await pdf.getPage(1)).getOperatorList({ annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS }), { OPS } = pdfjs, see = noTicks(OPS), left = list.fnArray.map((_, i) => see(i, list));
  const kinds = (on) => list.fnArray.flatMap((f, i) => (f === OPS.beginAnnotation && left[i] === on ? [list.argsArray[i][5] || 'other'] : []));
  assert.deepEqual(kinds(false), ['checked', 'unchecked', 'checked', 'unchecked']); assert.deepEqual(kinds(true), ['other']);
  assert.equal(list.fnArray.filter((f, i) => f === OPS.endAnnotation && left[i]).length, 1);
  await pdf.loadingTask.destroy();
});
test('PDF를 한글로 바꿀 때 글꼴 이름을 받는다(pdf.js 6부터 fontExtraProperties를 켜야 온다)', async () => {
  const bytes = await make(async (d, p) => { p.drawText('Hello', { x: 9, y: 9 }); }), seen = [];
  for (const fontExtraProperties of [false, true]) {
    const pdf = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, fontExtraProperties }).promise, page = await pdf.getPage(1), l = await page.getOperatorList(), id = l.argsArray[l.fnArray.indexOf(pdfjs.OPS.setFont)][0];
    seen.push((await new Promise((done) => page.commonObjs.get(id, done))).name); await pdf.loadingTask.destroy();
  }
  assert.deepEqual(seen, [undefined, 'Helvetica']);
  assert.match(fs.readFileSync(new URL('../src/convert/pdf-to-hwp/app.js', import.meta.url), 'utf8'), /getDocument\(\{[^}]*fontExtraProperties: true/);
});
test('문서를 닫는 길은 loadingTask.destroy 하나다(pdf.js 6부터 문서에는 destroy가 없다)', async () => {
  const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  for (const f of ['pdf-doc.js', 'word/word-doc.js', 'convert/raster-pdf.js', 'convert/pdf-to-hwp/app.js', 'tools/pdf-tools.js', 'tools/shrink-codec.js', 'tools/tools-panel.js']) assert.doesNotMatch(src(f), /\b(pdf|src|own|again|doc|check|probe)\??\.destroy\(/, f);
  const pdf = await open(await make()); await pdf.loadingTask.destroy(); assert.equal(pdf.loadingTask.destroyed, true);
});
test('PDF 안의 스크립트를 돌리는 부품은 앱에 싣지 않는다', async () => {
  const { pdfjsAssets } = await import('../tools/vite/pdfjs-assets.js'), { fileURLToPath } = await import('node:url'), put = [];
  pdfjsAssets(fileURLToPath(new URL('..', import.meta.url))).generateBundle.call({ emitFile: (f) => put.push(f.fileName) });
  for (const f of ['pdfjs/wasm/jbig2.wasm', 'pdfjs/wasm/openjpeg.wasm', 'pdfjs/wasm/qcms_bg.wasm', 'pdfjs/cmaps/KSC-EUC-H.bcmap']) assert.ok(put.includes(f), f);
  assert.deepEqual(put.filter((f) => /quickjs|sandbox/i.test(f)), []);
});
test('오래된 웹뷰에 없는 내장 함수를 채운다', () => {
  const code = fs.readFileSync(new URL('../src/polyfills.js', import.meta.url), 'utf8'), box = vm.createContext({ URL: class extends URL {}, Response: class extends Response {} });
  vm.runInContext('delete Iterator.prototype.some; delete Iterator.prototype.find; delete globalThis.Iterator; delete Set.prototype.intersection; delete Map.prototype.getOrInsert; delete Map.prototype.getOrInsertComputed; delete Math.sumPrecise; delete Uint8Array.prototype.toHex; delete Promise.try;', box);
  Object.defineProperty(box.URL, 'parse', { value: undefined, writable: true }); Object.defineProperty(box.Response.prototype, 'bytes', { value: undefined, writable: true });
  vm.runInContext(code, box);
  const run = (js) => vm.runInContext(js, box);
  assert.equal(run('Iterator.prototype === Object.getPrototypeOf(Object.getPrototypeOf(new Map().values()))'), true);
  assert.equal(run('new Map([[1, 2], [3, 4]]).values().some((v) => v > 3) && ![].values().some(() => true)'), true);
  assert.equal(run('new Map([[1, 2], [3, 4]]).values().find((v) => v > 3)'), 4);
  assert.equal(run('[...new Set([1, 2, 3]).intersection(new Set([2, 3, 4]))].join()'), '2,3');
  assert.equal(run('URL.parse("b", "https://a.kr/").href'), 'https://a.kr/b'); assert.equal(run('URL.parse("b")'), null);
  assert.equal(run('Math.sumPrecise([0.1, 0.2, 0.3])'), 0.6); assert.equal(run('new Uint8Array([1, 255]).toHex()'), '01ff');
});
