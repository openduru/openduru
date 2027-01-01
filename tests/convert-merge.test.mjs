// 합치기 시험: 쪽 수·순서·크기, 책갈피, 양면 인쇄용 빈 쪽
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { mergePdfs, bookmarkTitle } from '../src/convert/merge.js';

const read = (f) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const a = read('test-a.pdf'); // 4쪽(2쪽만 가로)
const b = read('test-b.pdf'); // 2쪽(2쪽만 가로)

// 홀수 쪽 파일을 만들어 둔다(3쪽)
const odd = await (async () => {
  const d = await PDFDocument.create();
  for (let i = 0; i < 3; i++) d.addPage([595, 842]);
  return d.save();
})();

{
  const r = await mergePdfs([{ name: 'C:/문서/가정통신문.hwp', bytes: a }, { name: '학습지.hwpx', bytes: b }], { title: '모음' });
  assert.equal(r.pages, 6);
  assert.deepEqual(r.starts, [0, 4]);
  const doc = await PDFDocument.load(r.bytes);
  const sizes = doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
  assert.deepEqual(sizes, [[595, 842], [842, 595], [595, 842], [595, 842], [595, 842], [842, 595]]);
  assert.equal(doc.getTitle(), '모음');
  assert.ok(doc.catalog.get(PDFName.of('Outlines')));
  // pdf.js로 책갈피를 읽어 제목과 가리키는 쪽을 확인
  const pdf = await pdfjs.getDocument({ data: r.bytes.slice() }).promise;
  const outline = await pdf.getOutline();
  assert.deepEqual(outline.map((o) => o.title), ['가정통신문', '학습지']);
  const pages = [];
  for (const o of outline) pages.push(await pdf.getPageIndex(o.dest[0]));
  assert.deepEqual(pages, [0, 4]);
  console.log('  ✓ 두 파일 합치기: 6쪽, 크기 유지, 책갈피 2개(1쪽·5쪽)');
}

{
  const r = await mergePdfs([{ name: 'x.hwp', bytes: odd }, { name: 'y.hwp', bytes: b }, { name: 'z.hwp', bytes: odd }], { duplex: true, bookmarks: false });
  // 3쪽 + 빈쪽 + 2쪽 + 3쪽(마지막은 빈 쪽 없음)
  assert.equal(r.pages, 9);
  assert.deepEqual(r.starts, [0, 4, 6]);
  const doc = await PDFDocument.load(r.bytes);
  assert.equal(doc.catalog.get(PDFName.of('Outlines')), undefined);
  console.log('  ✓ 양면 인쇄용 빈 쪽: 홀수 쪽 파일 뒤에만, 마지막 파일 뒤에는 넣지 않음');
}

await assert.rejects(() => mergePdfs([]), /합칠 파일이 없습니다/);
await assert.rejects(() => mergePdfs([{ name: '깨진.hwp', bytes: new Uint8Array([1, 2, 3]) }]), /깨진: PDF를 읽지 못했습니다/);
assert.equal(bookmarkTitle('D:\\a\\보고서.HWPX'), '보고서');
console.log('  ✓ 빈 목록·깨진 PDF는 이유를 알려 줌');
console.log('합치기 시험 3개 통과');
