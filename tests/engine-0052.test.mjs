// 엔진 0052: 한글이 줄 자리를 적어 둔 문서에서 서식을 바꾸거나 문단을 지우면, 뒤 쪽도 다시 나눈다.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init, { HwpDocument } from '@rhwp/core';
import { readZip, writeZip } from '../src/tools/zip.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(process.env.OD_WASM || createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });

const TEXT = '가나다라마바사 아자차카타파하 그 밖의 내용을 이곳에 적어 줄이 늘어나는지 살핀다. '.repeat(3);
const COUNT = 60;
const rows = (d, p) => new Set(JSON.parse(d.getPageTextLayout(p)).runs.filter((r) => r.text.trim()).map((r) => Math.round(r.y))).size;
// 한글이 저장한 것처럼 쪽 첫 줄의 세로 자리를 0으로 적은 문서를 만든다.
const stored = async (kind) => {
  const d = HwpDocument.createEmpty(); d.createBlankDocument();
  for (let i = 0; i < COUNT; i++) { d.insertText(0, i, 0, TEXT); if (i < COUNT - 1) d.splitParagraph(0, i, TEXT.length); }
  const per = rows(d, 0), files = await readZip(d.exportHwpx()), name = 'Contents/section0.xml';
  const part = files.find((f) => f.name === name); let k = 0;
  part.data = new TextEncoder().encode(new TextDecoder().decode(part.data).replace(/(<hp:lineseg [^>]*?vertpos=")\d+/g, (_, head) => head + (k++ % per) * 1600));
  const made = new HwpDocument(await writeZip(files));
  return kind === 'hwpx' ? made : new HwpDocument(made.exportHwp());
};
// 마지막 쪽만 덜 찬다. 넘친 줄만 담은 쪽이나 옛 자리에서 끊긴 쪽이 없다.
const full = (d, label) => {
  const n = d.pageCount(), lines = Array.from({ length: n }, (_, p) => rows(d, p)), most = Math.max(...lines);
  lines.slice(0, -1).forEach((k, p) => assert.ok(k >= most - 6, `${label} ${p + 1}쪽에 ${k}줄 (${lines})`));
};
const edits = {
  '줄 간격': (d) => d.applyParaFormat(0, 3, '{"lineSpacing":250,"lineSpacingType":"Percent"}'),
  '글자 크기': (d) => d.applyCharFormat(0, 3, 0, TEXT.length, '{"fontSize":2000}'),
  '문단 지우기': (d) => d.deleteRange(0, 3, 3, 6, 4),
};
for (const kind of ['hwpx', 'hwp']) for (const [name, edit] of Object.entries(edits)) test(`${kind}: ${name} 뒤에 쪽마다 줄이 찬다`, async () => {
  const d = await stored(kind); full(d, '고치기 전'); edit(d); full(d, name);
  const again = new HwpDocument(kind === 'hwpx' ? d.exportHwpx() : d.exportHwp());
  assert.equal(again.pageCount(), d.pageCount()); full(again, `${name}, 다시 연 것`);
});
