// 엔진 0056·0057: 돋움의 빈 원 글머리표 폭, 구역 중간의 새 쪽 번호가 나오기 전까지 앞 번호를 이어 매김.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init, { HwpDocument } from '@rhwp/core';
import { readZip, writeZip } from '../src/tools/zip.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(process.env.OD_WASM || createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });
const blank = () => { const d = HwpDocument.createEmpty(); d.createBlankDocument(); return d; };

test('0056: 돋움의 빈 원(◦)은 글자 크기의 3/8만큼 나아간다', () => {
  const d = blank(); d.insertText(0, 0, 0, '◦가'); const id = d.findOrCreateFontId('돋움');
  d.applyCharFormat(0, 0, 0, 2, JSON.stringify({ fontId: id, fontSize: 2000 }));
  const runs = JSON.parse(d.getPageTextLayout(0)).runs, at = runs.flatMap((r) => [...r.text].map((c, i) => [c, r.x + r.charX[i]]));
  const x = (c) => at.find(([k]) => k === c)[1], px = 2000 / 75;
  assert.ok(Math.abs(x('가') - x('◦') - px * 0.375) < 0.1, `${x('가') - x('◦')}`);
});

test('0057: 구역 안의 새 쪽 번호는 그 쪽부터 매기고, 앞쪽은 앞 구역에서 이어진다', async () => {
  const section = (n, fresh) => { const d = blank(); for (let i = 0; i < n; i++) { d.insertText(0, i, 0, `쪽 ${i + 1}`); if (i < n - 1) d.insertPageBreak(0, i, d.getParagraphLength(0, i)); } if (fresh) d.insertNewNumber(0, fresh, 0, 9); return d.exportHwpx(); };
  const a = await readZip(section(2)), b = await readZip(section(4, 2)), dec = new TextDecoder(), enc = new TextEncoder();
  const two = b.find((f) => /section0\.xml$/.test(f.name)), files = a.map((f) => {
    if (/content\.hpf$/.test(f.name)) { const s = dec.decode(f.data), item = /<opf:item [^>]*section0\.xml[^>]*\/>/.exec(s)[0], ref = /<opf:itemref [^>]*idref="section0"[^>]*\/>/.exec(s)[0]; return { ...f, data: enc.encode(s.replace(item, item + item.replaceAll('section0', 'section1')).replace(ref, ref + ref.replace('section0', 'section1'))) }; }
    if (/header\.xml$/.test(f.name)) return { ...f, data: enc.encode(dec.decode(f.data).replace('secCnt="1"', 'secCnt="2"')) };
    return f;
  });
  files.push({ ...two, name: two.name.replace('section0', 'section1') });
  const d = new HwpDocument(await writeZip(files)), shown = Array.from({ length: d.pageCount() }, (_, i) => JSON.parse(d.getPageInfo(i)).pageNumber);
  assert.deepEqual(shown, [1, 2, 3, 4, 9, 10]);
});
