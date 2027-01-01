// PDF 쪽 편집 시험: 회전·삭제·순서 바꾸기·합치기 결과를 pdf-lib로 다시 읽어 확인한다.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { buildPdf } from '../src/pdf-build.js';

const a = new Uint8Array(fs.readFileSync(new URL('./fixtures/test-a.pdf', import.meta.url))); // 4쪽, 2쪽만 가로
const b = new Uint8Array(fs.readFileSync(new URL('./fixtures/test-b.pdf', import.meta.url))); // 2쪽, 2쪽만 가로

// A2를 90도 돌리고, A3을 지우고, B를 뒤에 붙인 뒤 B2를 맨 앞으로
const entries = [
  { src: 1, page: 1, rot: 0 },
  { src: 0, page: 0, rot: 0 },
  { src: 0, page: 1, rot: 90 },
  { src: 0, page: 3, rot: 0 },
  { src: 1, page: 0, rot: 0 },
];
const out = await PDFDocument.load(await buildPdf([a, b], entries));
const pages = out.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight()), p.getRotation().angle]);
assert.deepEqual(pages, [[842, 595, 0], [595, 842, 0], [842, 595, 90], [595, 842, 0], [595, 842, 0]]);
console.log('  ✓ 회전·삭제·순서·합치기 결과 5쪽');

const one = await PDFDocument.load(await buildPdf([a], [{ src: 0, page: 2, rot: 270 }]));
assert.equal(one.getPageCount(), 1);
assert.equal(one.getPage(0).getRotation().angle, 270);
console.log('  ✓ 고른 쪽만 따로 저장');
console.log('PDF 시험 2개 통과');

// ---------------- 페이지 목록: 되돌리기, 붙일 자리, 고친 내용이 있는지 ----------------
const { PageList } = await import('../src/page-list.js');
const L = new PageList(), show = () => L.entries.map((e) => `${e.src}${e.page}${e.rot ? `r${e.rot}` : ''}`).join(' ');
L.entries = [0, 1, 2, 3].map((page) => ({ src: 0, page, rot: 0 })); L.dirty = false;
assert.equal(L.dirty, false); assert.equal(L.undo(), false);
L.remove([1, 3]); assert.equal(show(), '00 02'); assert.equal(L.dirty, true);
L.insert([{ src: 1, page: 0, rot: 0 }], 0); L.insert([{ src: 2, page: 0, rot: 0 }], 2); L.insert([{ src: 3, page: 0, rot: 0 }]);
assert.equal(show(), '10 00 20 02 30');
console.log('  ✓ 맨 앞·가운데·맨 뒤에 붙이기');
L.rotate([1], -90); L.move(0, 4); assert.equal(show(), '00r270 20 02 30 10');
for (let i = 0; i < 6; i++) assert.equal(L.undo(), true);
assert.equal(show(), '00 01 02 03'); assert.equal(L.dirty, false); assert.equal(L.undo(), false);
console.log('  ✓ 여섯 번 고친 것을 모두 되돌리면 저장한 모습(고친 것 없음)');
while (L.redo()); assert.equal(show(), '00r270 20 02 30 10'); assert.equal(L.dirty, true);
L.dirty = false; L.undo(); assert.equal(L.dirty, true); L.redo(); assert.equal(L.dirty, false);
L.undo(); L.rotate([0], 90); assert.equal(L.canRedo, false);
console.log('  ✓ 다시 실행, 저장 뒤 되돌리기, 새로 고치면 다시 실행은 비움');
console.log('PDF 페이지 목록 시험 3개 통과');
