// 엔진 0050: 쪽에 걸친 표 칸에서, 다른 쪽 문단의 각주 번호가 이 쪽 줄 위에 쌓이지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init, { HwpDocument } from '@rhwp/core';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });

const LINES = 100;
const make = () => {
  const d = HwpDocument.createEmpty(); d.createBlankDocument();
  const { paraIdx, controlIdx } = JSON.parse(d.createTable(0, 0, 0, 2, 1));
  for (let i = 0; i < LINES; i++) { d.insertTextInCell(0, paraIdx, controlIdx, 1, i, 0, `줄${i}`); if (i < LINES - 1) d.splitParagraphInCell(0, paraIdx, controlIdx, 1, i, `줄${i}`.length); }
  const at = (p) => JSON.stringify([{ controlIndex: controlIdx, cellIndex: 1, cellParaIndex: p }]);
  for (const p of [LINES - 3, LINES - 2]) d.insertFootnoteByPath(0, paraIdx, at(p), 3);
  return d;
};
const words = (d, page) => [...d.renderPageSvg(page).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('');

test('각주가 없는 쪽에는 각주 번호가 없다', () => {
  const d = make(), n = d.pageCount(); assert.ok(n >= 3, `${n}쪽`);
  for (let p = 0; p < n - 1; p++) assert.doesNotMatch(words(d, p), /\)/, `${p + 1}쪽`);
  assert.match(words(d, n - 1), /\)/);
});
