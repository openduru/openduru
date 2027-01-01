// 엔진 0053: 문서를 조금씩 열어도 한꺼번에 연 것과 같다. 쪽 그림, 저장한 파일, 고친 뒤까지 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init, { HwpDocument } from '@rhwp/core';
import { listZip } from '../src/tools/zip.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(process.env.OD_WASM || createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });

const TEXT = '새별이는 아침마다 텃밭에 물을 주고 잎의 길이를 자로 재어 적는다. '.repeat(4), COUNT = 90;
const made = (() => {
  const d = HwpDocument.createEmpty(); d.createBlankDocument();
  for (let i = 0; i < COUNT; i++) { d.insertText(0, i, 0, TEXT); if (i < COUNT - 1) d.splitParagraph(0, i, TEXT.length); }
  for (const at of [70, 40, 10]) { const t = JSON.parse(d.createTable(0, at, 5, 4, 3)); for (let c = 0; c < 12; c++) d.insertTextInCell(0, t.paraIdx, t.controlIdx, c, 0, 0, `칸 ${c}`); }
  const r = { hwpx: d.exportHwpx(), hwp: d.exportHwp() }; d.free(); return r;
})();
const pages = (d) => Array.from({ length: d.pageCount() }, (_, i) => d.renderPageSvg(i));
const grow = (d, budget = 16) => { const seen = []; for (;;) { const p = JSON.parse(d.advanceViewportLayout(0xffffffff, budget)); seen.push(p.readyPages); if (p.complete) return seen; } };
const same = (a, b, what) => { assert.equal(b.pageCount(), a.pageCount(), `${what}: 쪽 수`); const x = pages(a), y = pages(b); x.forEach((s, i) => assert.ok(s === y[i], `${what}: ${i + 1}쪽`)); };

for (const [kind, bytes] of Object.entries(made)) test(`${kind}: 조금씩 연 문서가 한꺼번에 연 문서와 같다`, () => {
  const a = HwpDocument.openKeepingTracks(bytes, undefined, 540), b = HwpDocument.openInSteps(bytes, 540);
  assert.equal(b.pageCount() <= 1, true, '읽기만 하고 쪽은 아직'); const seen = grow(b);
  assert.ok(seen.length > 3 && seen[1] < seen.at(-1), `조금씩 는다: ${seen}`); b.finishOpening(); same(a, b, '연 뒤');
  const out = (d) => (kind === 'hwp' ? Buffer.from(d.exportHwp()).toString('base64') : listZip(d.exportHwpx()).map((f) => `${f.name} ${f.crc}`).join());
  assert.ok(out(a) === out(b), '저장한 파일');
  for (const d of [a, b]) { d.insertText(0, 30, 3, '가운데에 넣은 글. '.repeat(20)); d.splitParagraph(0, 50, 10); d.applyParaFormat(0, 60, '{"lineSpacing":250,"lineSpacingType":"Percent"}'); d.deleteRange(0, 5, 2, 7, 4); }
  same(a, b, '고친 뒤'); assert.ok(out(a) === out(b), '고쳐 저장한 파일');
});
test('쪽을 나누는 중에 마무리하면 남은 쪽을 모두 나눈다', () => {
  const a = new HwpDocument(made.hwpx), b = HwpDocument.openInSteps(made.hwpx, 540); b.advanceViewportLayout(0, 8); assert.ok(b.pageCount() < a.pageCount());
  b.finishOpening(); same(a, b, '마무리'); b.finishOpening(); same(a, b, '두 번 불러도');
});
test('나눠 열 수 없는 문서는 까닭을 알린다', () => {
  const d = new HwpDocument(made.hwpx), locked = d.exportHwpxWithPassword('duru-1234');
  assert.throws(() => HwpDocument.openInSteps(locked, 540), /VIEWPORT_STANDARD_EDITOR_REQUIRED/); assert.throws(() => HwpDocument.openInSteps(new Uint8Array([1, 2, 3, 4]), 540));
});
