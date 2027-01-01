// 한글 엔진 0034·0035: 줄 격자, 저작권 표시(CCL·공공누리), 문서 속성이 저장하고 다시 열어도 남는지
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

// 줄 격자: 줄마다 다음 격자 자리로(정품과 같은 규칙)
const steps = (doc) => { const y = [...new Set([...doc.renderPageSvg(0).matchAll(/<text[^>]* y="([\d.]+)"/g)].map((m) => +m[1]))]; return [...new Set(y.slice(1).map((v, i) => Math.round((v - y[i]) * 75)))]; };
for (const kind of ['hwp', 'hwpx']) {
  const d = new HwpDocument(blankBytes(HwpDocument, kind)); d.insertText(0, 0, 0, '가나다라마바사 '.repeat(30));
  assert.deepEqual(steps(d), [1600]);
  for (const [grid, want] of [[1000, 2000], [1800, 1800], [2600, 2600]]) {
    d.setSectionDef(0, JSON.stringify({ lineGrid: grid })); assert.deepEqual(steps(d), [want]);
    for (const b of [d.exportHwp(), d.exportHwpx()]) assert.deepEqual(steps(new HwpDocument(b)), [want], `${kind} ${grid}`);
  }
  d.setSectionDef(0, '{"lineGrid":0}'); assert.deepEqual(steps(d), [1600]);

  // 저작권 표시: 두 형식을 오가도 남는다
  for (const [type, flag] of [['CCL', 5], ['KOGL', 3]]) {
    d.setLicenseMark(type, flag, 6);
    for (const b of [d.exportHwp(), d.exportHwpx()]) { const m = JSON.parse(new HwpDocument(b).getLicenseMark()); assert.equal(m.type, type); assert.equal(m.flag, flag); }
  }
}
console.log('엔진 0034·0035 통과');
