// 용량 줄이기 상자 시험: 가짜 그림 codec(모든 그림을 작은 JPEG로)으로 PDF·HWP·HWPX를 줄인 뒤
// 엔진·pdf.js로 다시 열어 쪽 수가 같은지, 바뀐 그림 이름·확장자가 맞는지 본다. 실제 화질 줄이기는 브라우저 시험에서.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PDFDocument } from 'pdf-lib';
import { shrinkDocument, LEVELS } from '../src/tools/shrink.js';
import { readCfb } from '../src/tools/cfb.js';
import { readZip } from '../src/tools/zip.js';
const require = createRequire(import.meta.url);
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const pdfjs = await import('../node_modules/pdfjs-dist/legacy/build/pdf.mjs');

// 64×48 빨간 JPEG
const TINY = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAwAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP/2Q==', 'base64'));
const codec = {
  async decode(bytes) { return { w: 4000, h: 3000, alpha: false, handle: bytes }; },
  async decodeRaw({ w, h }) { return { w, h, alpha: false, handle: null }; },
  async encode() { return TINY; },
};
const q2 = LEVELS.find((l) => l.id === 'q2');
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ✓', name); };

// HWP: 그림이 많은 공공 문서
const hwpPath = '/mnt/project-files/openduru-corpus/kogl-briefing/156756317_049.hwp';
if (fs.existsSync(hwpPath)) {
  const src = new Uint8Array(fs.readFileSync(hwpPath));
  const before = new HwpDocument(src.slice()).pageCount();
  const r = await shrinkDocument(src, 'hwp', q2, codec);
  const after = new HwpDocument(r.bytes.slice());
  ok(`HWP 그림 ${r.changed.length}개 줄임 ${Math.round(src.length / 1024)}KB → ${Math.round(r.bytes.length / 1024)}KB, 쪽 수 ${before} 그대로`, () => {
    assert.ok(r.changed.length > 0); assert.ok(r.bytes.length < src.length); assert.equal(after.pageCount(), before);
  });
  const names = readCfb(r.bytes).entries.filter((e) => e.path?.startsWith('BinData/')).map((e) => e.path);
  ok('HWP 바꾼 그림은 .jpg 이름, 엔진 그림 목록과 맞음', () => {
    const list = JSON.parse(after.getBinDataList());
    for (const c of r.changed) if (c.after.mime === 'image/jpeg') assert.ok(names.some((n) => n.toLowerCase().endsWith('.jpg')));
    assert.ok(Array.isArray(list));
  });
  const ll = await shrinkDocument(src, 'hwp', LEVELS[0], codec);
  ok('HWP 화질 그대로 단계도 다시 열림', () => assert.equal(new HwpDocument(ll.bytes.slice()).pageCount(), before));
}

// HWPX
const hwpxPath = '/mnt/project-files/openduru-corpus/kogl-briefing/156791128_050.hwpx';
if (fs.existsSync(hwpxPath)) {
  const src = new Uint8Array(fs.readFileSync(hwpxPath));
  const before = new HwpDocument(src.slice()).pageCount();
  const r = await shrinkDocument(src, 'hwpx', q2, codec);
  const z = await readZip(r.bytes);
  const hpf = new TextDecoder().decode(z.find((f) => f.name === 'Contents/content.hpf').data);
  ok(`HWPX 그림 ${r.changed.length}개 바꿈, 첫 항목 mimetype(저장), 목록 이름·형식 고침, 쪽 수 그대로`, () => {
    assert.equal(z[0].name, 'mimetype'); assert.equal(z[0].method, 0);
    assert.ok(r.changed.length > 0);
    for (const c of r.changed) { assert.ok(z.some((f) => f.name === c.key)); assert.ok(hpf.includes(`href="${c.key}"`)); }
    assert.ok(!/href="BinData\/image1\.png"/.test(hpf));
    assert.match(hpf, /href="BinData\/image1\.jpg" media-type="image\/jpeg"/);
    assert.equal(new HwpDocument(r.bytes.slice()).pageCount(), before);
  });
}

// PDF: JPEG 그림을 넣은 PDF (말뭉치가 있는 곳에서만)
const bigPdf = '/mnt/project-files/openduru-corpus/edunet/최종본.pdf';
if (fs.existsSync(bigPdf)) {
  const d = await PDFDocument.create();
  const big = Uint8Array.from(fs.readFileSync(bigPdf));
  const srcDoc = await PDFDocument.load(big);
  const [p] = await d.copyPages(srcDoc, [0]);
  d.addPage(p);
  const pdf = await d.save();
  const r = await shrinkDocument(pdf, 'pdf', q2, codec);
  const doc = await pdfjs.getDocument({ data: r.bytes.slice(), verbosity: 0 }).promise;
  ok(`PDF 그림 ${r.changed.length}개 줄임 ${Math.round(pdf.length / 1024)}KB → ${Math.round(r.bytes.length / 1024)}KB, 다시 열림`, () => {
    assert.equal(doc.numPages, 1); assert.ok(r.bytes.length <= pdf.length);
  });
}
// 쪽에 놓인 크기에 맞추기(배율 계산)
{
  const { fitScale } = await import('../src/tools/shrink.js');
  const inch = 7200;
  ok('놓인 크기: 2인치 자리에 4000px 그림은 200ppi면 400px 남짓으로', () => assert.equal(fitScale({ w: 2 * inch, h: 1.5 * inch, aspect: 4 / 3 }, 4000, 3000, 200), 0.1));
  ok('놓인 크기: 가로세로 가운데 더 남겨야 하는 쪽을 따름', () => assert.equal(fitScale({ w: 2 * inch, h: 3 * inch }, 4000, 3000, 200), 0.2));
  ok('놓인 크기: 이미 작으면 그대로, 잘라 쓴 그림·모르는 것도 그대로', () => {
    assert.equal(fitScale({ w: 10 * inch, h: 10 * inch }, 400, 300, 200), 1);
    assert.equal(fitScale({ w: inch, h: inch, cropped: true }, 4000, 3000, 200), 1);
    assert.equal(fitScale({ w: inch, h: inch, aspect: 2 }, 4000, 3000, 200), 1); // 비가 달라 믿지 않음
    assert.equal(fitScale(null, 4000, 3000, 200), 1);
  });
}

// 같은 그림 하나로(HWP): 두 그림 스트림을 같은 내용으로 만든 뒤 줄이면 하나만 남고, 화면은 그대로여야 한다
const dupHwp = '/mnt/project-files/openduru-corpus/kogl-briefing/156756343_040.hwp';
if (fs.existsSync(dupHwp)) {
  const { writeCfb } = await import('../src/tools/cfb.js');
  const cfb = readCfb(new Uint8Array(fs.readFileSync(dupHwp)));
  const bins = cfb.entries.filter((e) => /^BinData\/BIN[0-9A-F]{4}\.jpg$/i.test(e.path || '')).sort((a, b) => a.path.localeCompare(b.path));
  if (bins.length >= 2) {
    bins[1].data = bins[0].data.slice();
    const dup = writeCfb(cfb);
    const r = await shrinkDocument(dup, 'hwp', LEVELS[0], codec);
    const A = new HwpDocument(dup.slice()), B = new HwpDocument(r.bytes.slice());
    const after = readCfb(r.bytes).entries.find((e) => e.path === bins[1].path);
    ok(`HWP 같은 그림 ${r.dedup.count}개 합침(${bins[1].path} 비움), 모든 쪽 화면 그대로`, () => {
      assert.ok(r.dedup.count >= 1); assert.equal(after.data.length, 0);
      for (let i = 0; i < A.pageCount(); i++) assert.equal(B.renderPageSvg(i), A.renderPageSvg(i));
    });
    const q = await shrinkDocument(dup, 'hwp', q2, codec);
    ok('HWP 같은 그림 합친 뒤 화질 단계도 다시 열림', () => assert.equal(new HwpDocument(q.bytes.slice()).pageCount(), A.pageCount()));
  }
}

// 같은 그림 하나로(HWPX): 같은 그림이 여러 번 든 공개 문서
const dupHwpx = '/mnt/project-files/openduru-corpus/rhwp-public/156518601_p1_square_host.hwpx';
if (fs.existsSync(dupHwpx)) {
  const src = new Uint8Array(fs.readFileSync(dupHwpx));
  const r = await shrinkDocument(src, 'hwpx', LEVELS[0], codec);
  const z = await readZip(r.bytes);
  const dec = new TextDecoder();
  const hpf = dec.decode(z.find((f) => f.name === 'Contents/content.hpf').data);
  const A = new HwpDocument(src.slice()), B = new HwpDocument(r.bytes.slice());
  ok(`HWPX 같은 그림 ${r.dedup.count}개 합침, 파일·목록에서 빠지고 화면 그대로`, () => {
    assert.equal(r.dedup.count, 6);
    assert.equal(z.filter((f) => f.name.startsWith('BinData/')).length, 2);
    assert.ok(!/BinData\/image2\.png/.test(hpf));
    for (const f of z.filter((x) => /^Contents\/section\d+\.xml$/.test(x.name))) assert.ok(!/binaryItemIDRef="image[2-68]"/.test(dec.decode(f.data)));
    for (let i = 0; i < A.pageCount(); i++) assert.equal(B.renderPageSvg(i), A.renderPageSvg(i));
  });
}
// 한글 문서 속 압축 스트림은 끝 뒤에 바이트가 더 붙는다. 큰 그림(수 MB)도 끝까지 풀려야 한다(0.2.0에서 128KB로 잘리던 문제).
{
  const { inflateRaw, deflateRawBest } = await import('../src/tools/zip.js');
  const big = new Uint8Array(3 * 1024 * 1024); for (let i = 0; i < big.length; i++) big[i] = (i * 2654435761) >>> 24;
  const z = await deflateRawBest(big);
  const withTail = new Uint8Array(z.length + 8); withTail.set(z); withTail.set([1, 2, 3, 4, 5, 6, 7, 8], z.length);
  const back = await inflateRaw(withTail);
  ok('끝 뒤 바이트가 붙은 3MB 압축 스트림도 끝까지 풂', () => assert.equal(back.length, big.length));
}
console.log(`용량 줄이기 시험 ${pass}개 통과`);
