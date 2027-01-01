// PDF·문서 도구 시험: 암호(AES-256), zip, 한글 문서 속 구조(CFB), PDF 합치기·그림→PDF·쪽 범위,
// 목차 고르기, 단축키, PDF→HWP 가져오기. 모두 node에서 돈다(그림 그리기가 필요한 것은 브라우저 시험에서).
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { encryptPdf, permissionBits } from '../src/tools/pdf-encrypt.js';
import { readZip, writeZip, crc32 } from '../src/tools/zip.js';
import { readCfb, writeCfb } from '../src/tools/cfb.js';
import { mergePdfFiles, imagesToPdf, parsePageRange, isEncryptedPdf } from '../src/tools/pdf-tools.js';
import { headingsFromRuns } from '../src/toc.js';
import { createKeyHandler } from '../src/ui/keys.js';

const require = createRequire(import.meta.url);
const pdfjs = await import('../node_modules/pdfjs-dist/legacy/build/pdf.mjs');
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

let pass = 0;
const ok = async (name, fn) => { await fn(); pass++; console.log('  ✓', name); };
const fx = (n) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
// 실제 문서(tests/fixtures/real/, 저장소에 올리지 않음)가 있어야 하는 시험은 없으면 건너뛴다
const hasReal = fs.existsSync(new URL(`./fixtures/${'real/2026학년도 진로연계교육 발표대회 세부계획.hwpx'}`, import.meta.url));
const okReal = (name, fn) => hasReal ? ok(name, fn) : (console.log('  - 건너뜀(실제 문서 없음):', name), undefined);

async function textPdf(text) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([300, 200]);
  p.drawText(text, { x: 20, y: 100, size: 18, font: f });
  d.setTitle('Secret title');
  return d.save();
}
const textOf = async (doc, n = 1) => (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join('');

console.log('PDF 암호');
const plain = await textPdf('Hello secret');
const enc = await encryptPdf(plain, { userPw: '암호1234', perms: { print: false, copy: true, edit: true } });
await ok('암호 없이 열면 암호를 묻는다', async () => {
  await assert.rejects(pdfjs.getDocument({ data: enc.slice() }).promise, (e) => e.name === 'PasswordException');
  assert.equal(await isEncryptedPdf(enc), true);
  assert.equal(await isEncryptedPdf(plain), false);
});
await ok('한글 암호로 열면 글자·제목이 그대로', async () => {
  const d = await pdfjs.getDocument({ data: enc.slice(), password: '암호1234' }).promise;
  assert.equal(await textOf(d), 'Hello secret');
  assert.equal((await d.getMetadata()).info.Title, 'Secret title');
  const perms = await d.getPermissions();
  assert.ok(perms && !perms.has(4), `인쇄 금지 (${[...perms]})`); // 4 = PRINT
});
await ok('틀린 암호는 거부', async () => {
  await assert.rejects(pdfjs.getDocument({ data: enc.slice(), password: 'nope' }).promise, (e) => e.name === 'PasswordException');
});
await ok('허용 비트', () => {
  assert.equal(permissionBits() | 0, 0xfffffffc | 0);
  assert.equal(permissionBits({ print: false }) & 4, 0);
  assert.equal(permissionBits({ copy: false }) & 16, 0);
});

console.log('zip·CFB');
await ok('zip 쓰고 읽기(한글 파일 이름, 저장·압축 섞어)', async () => {
  const big = new TextEncoder().encode('가나다'.repeat(2000));
  const z = await writeZip([{ name: 'mimetype', data: new TextEncoder().encode('application/hwp+zip'), method: 0 }, { name: '그림/쪽_001.txt', data: big, method: 8 }]);
  const r = await readZip(z);
  assert.deepEqual(r.map((e) => e.name), ['mimetype', '그림/쪽_001.txt']);
  assert.equal(r[0].method, 0);
  assert.deepEqual(r[1].data, big);
  assert.equal(r[1].crc, crc32(big));
});
await okReal('HWPX 안 zip을 그대로 다시 쓰면 엔진이 연다', async () => {
  const src = fx('real/2026학년도 진로연계교육 발표대회 세부계획.hwpx');
  const back = await writeZip((await readZip(src)).map((e) => ({ name: e.name, data: e.data, method: e.method })));
  assert.equal(new HwpDocument(back).pageCount(), new HwpDocument(src).pageCount());
});
await okReal('HWP(CFB) 읽고 다시 쓰면 같은 내용', async () => {
  const d = new HwpDocument(fx('real/2026학년도 진로연계교육 발표대회 세부계획.hwpx'));
  const hwp = d.exportHwp();
  const c = readCfb(hwp);
  const out = writeCfb(c);
  const c2 = readCfb(out);
  const streams = (x) => x.entries.filter((e) => e.type === 2).map((e) => [e.path, Buffer.from(e.data).toString('base64')]).sort();
  assert.deepEqual(streams(c2), streams(c));
  assert.equal(new HwpDocument(out).pageCount(), d.pageCount());
});

console.log('PDF 합치기·그림→PDF·쪽 범위');
await ok('두 PDF 합치기', async () => {
  const r = await mergePdfFiles([{ name: 'a.pdf', bytes: fx('test-a.pdf') }, { name: 'b.pdf', bytes: fx('test-b.pdf') }]);
  const a = (await PDFDocument.load(fx('test-a.pdf'))).getPageCount();
  const b = (await PDFDocument.load(fx('test-b.pdf'))).getPageCount();
  assert.equal((await PDFDocument.load(r.bytes)).getPageCount(), a + b);
});
await ok('JPEG 그림 → A4 PDF', async () => {
  const jpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APn+iiigD//Z', 'base64');
  const pdf = await imagesToPdf([{ name: 'a.jpg', bytes: new Uint8Array(jpg) }, { name: 'b.jpg', bytes: new Uint8Array(jpg) }], { pageSize: 'a4' });
  const d = await PDFDocument.load(pdf);
  assert.equal(d.getPageCount(), 2);
  const { width, height } = d.getPage(0).getSize();
  assert.ok(Math.abs(width - 595.28) < 1 && Math.abs(height - 841.89) < 1);
});
await ok('쪽 범위 읽기', () => {
  assert.deepEqual(parsePageRange('1-3, 5', 10), [0, 1, 2, 4]);
  assert.deepEqual(parsePageRange('8-', 10), [7, 8, 9]);
  assert.deepEqual(parsePageRange('', 3), [0, 1, 2]);
  assert.throws(() => parsePageRange('가', 3));
});

console.log('목차·단축키');
await ok('제목 고르기: 번호 모양과 큰 글자', () => {
  const run = (page, para, text, size, bold = false, y = para * 30) => ({ text, x: 50, y, w: text.length * size, h: size, fontSize: size, bold, paraIdx: para, secIdx: 0 });
  const body = (p, k) => run(p, k, '이 문장은 제목이 아닌 본문으로 꽤 길게 이어지는 문장이며 마침표로 끝납니다.', 10);
  const pages = [
    [run(0, 0, 'Ⅰ. 추진 배경', 16, true), body(0, 1), run(0, 2, '1. 현황', 12, true), body(0, 3), body(0, 4)],
    [run(1, 5, '가. 세부 내용', 11, true), body(1, 6), run(1, 7, '- 3 -', 9), { ...body(1, 8), parentParaIdx: 1, cellIdx: 0, text: '1. 표 안 글' }],
    [run(2, 9, 'Ⅱ. 추진 계획', 16, true), body(2, 10)],
  ];
  const h = headingsFromRuns(pages);
  assert.deepEqual(h.map((x) => [x.title, x.level, x.page]), [['Ⅰ. 추진 배경', 1, 0], ['1. 현황', 2, 0], ['가. 세부 내용', 3, 1], ['Ⅱ. 추진 계획', 1, 2]]);
});
await ok('한컴식 단축키(이어 누르기, 한글 자판)', () => {
  const seen = [];
  const h = createKeyHandler({ act: { find: () => seen.push('find'), zoomPage: () => seen.push('zoomPage'), save: () => seen.push('save'), selectAll: () => false } });
  const ev = (o) => ({ key: '', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, preventDefault() { this.prevented = true; }, ...o });
  h(ev({ key: 'ㅂ', code: 'KeyQ', ctrlKey: true })); h(ev({ key: 'ㄹ', code: 'KeyF' }));
  h(ev({ key: 'g', code: 'KeyG', ctrlKey: true })); h(ev({ key: 'p', code: 'KeyP' }));
  h(ev({ key: 's', code: 'KeyS', altKey: true }));
  const a = ev({ key: 'a', code: 'KeyA', ctrlKey: true });
  assert.equal(h(a), false); // PDF가 아니면 Ctrl+A는 브라우저에 맡긴다
  assert.ok(!a.prevented);
  assert.deepEqual(seen, ['find', 'zoomPage', 'save']);
});

console.log('PDF → HWP (실험 기능)');
await ok('PDF를 한글 문서로 가져와 다시 연다', () => {
  const pdf = fx('test-a.pdf');
  const d = HwpDocument.importPdf(pdf, {});
  const hwp = d.exportHwp();
  const back = new HwpDocument(hwp);
  assert.ok(back.pageCount() >= 1);
  assert.equal(back.pageCount(), d.pageCount());
});

console.log(`\n도구 시험 ${pass}개 통과`);
