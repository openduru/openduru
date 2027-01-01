// 엔진 0040: 쪽을 넘는 문단에 글자처럼 놓인 그림은 한 쪽에만 그린다. 저장한 뒤 다시 열어서도 본다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js'), { readZip, writeZip } = await import('../src/tools/zip.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const pictures = (d) => Array.from({ length: d.pageCount() }, (_, i) => (d.renderPageSvg(i).match(/<image /g) || []).length);
const { DocOps } = await import('../src/edit/doc-ops.js');
const lineless = async (bytes) => writeZip((await readZip(bytes)).map(({ name, data }) => ({ name, data: name === 'Contents/section0.xml' ? new TextEncoder().encode(new TextDecoder().decode(data).replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, '')) : data })));
let pass = 0;
for (const count of [3, 5, 9]) {
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')), ops = new DocOps(d);
  let p = ops.insert({ sec: 0, para: 0, off: 0, cell: null }, '앞글');
  for (let i = 0; i < count; i++) p = ops.picture(p, png, 40000, 24000, 533, 320, 'png') || p;
  const x = d.exportHwpx(), h = d.exportHwp(); d.free();
  for (const [name, bytes] of [['hwpx', x], ['줄 정보 없는 hwpx', await lineless(x)], ['hwp', h]]) {
    const o = new HwpDocument(bytes), got = pictures(o); o.free();
    assert.equal(got.reduce((a, b) => a + b, 0), count, `${name} 그림 ${count}개: 쪽마다 ${got}`); pass++;
    if (process.env.SHOW) console.log(name, count, got);
  }
}
console.log(`engine-0040: ${pass}개 통과`);
