// HWP 엔진 시험: 예제 문서 만들기 → HWP·HWPX 저장 → 다시 열기 → 찾기·바꾸기 → 다시 저장.
// 실행: npm test
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { buildSample } = await import('../src/sample-content.js');

// Node에는 화면 글꼴이 없으니 대략적인 폭을 준다(줄 계산만 하면 됨).
globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ✓', name); };

const doc = buildSample(HwpDocument, '두루두루');
ok('예제 문서는 2쪽', () => assert.equal(doc.pageCount(), 2));
const hwp = doc.exportHwp();
const hwpx = doc.exportHwpx();
ok('HWP 파일 머리(OLE)', () => assert.deepEqual([...hwp.slice(0, 4)], [0xd0, 0xcf, 0x11, 0xe0]));
ok('HWPX 파일 머리(ZIP)', () => assert.equal(String.fromCharCode(...hwpx.slice(0, 2)), 'PK'));

for (const [name, bytes] of [['hwp', hwp], ['hwpx', hwpx]]) {
  const d = new HwpDocument(bytes);
  ok(`${name} 다시 열기`, () => assert.equal(d.getSourceFormat(), name));
  ok(`${name} 쪽 수 유지`, () => assert.equal(d.pageCount(), 2));
  ok(`${name} SVG 그리기`, () => assert.match(d.renderPageSvg(0), /^<svg/));
  const hits = JSON.parse(d.searchAllText('두루두루', false, true));
  ok(`${name} 찾기 3곳`, () => assert.equal(hits.length, 3));
  const r = JSON.parse(d.replaceAll('두루두루', 'Duru', false));
  ok(`${name} 바꾸기 3곳`, () => assert.equal(r.count, 3));
  const again = new HwpDocument(name === 'hwp' ? d.exportHwp() : d.exportHwpx());
  ok(`${name} 바꾼 내용이 저장됨`, () => assert.match(again.getPageText(0), /Duru 예제 문서/));
}
console.log(`HWP 엔진 시험 ${pass}개 통과`);
