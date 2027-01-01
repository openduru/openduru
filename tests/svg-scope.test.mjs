// 쪽마다 넣는 SVG의 id가 서로 겹치지 않고, 각 쪽의 참조(url(#..), href="#..")가 자기 쪽 정의를 가리키는지 본다.
// 0.1.0에서 그라데이션 제목 띠가 사라지고 상자 안 글이 잘린 원인.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { scopeSvgIds } from '../src/svg-scope.js';
import { legacySymbols, hncLegacySymbol } from '../src/legacy-symbols.js';
const require = createRequire(import.meta.url);
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { buildSample } = await import('../src/sample-content.js');
globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

// 단위 시험: 손으로 만든 SVG
const a = scopeSvgIds('<svg><defs><linearGradient id="grad1"/><clipPath id="c1"/></defs><rect fill="url(#grad1)" clip-path="url(#c1)"/><use href="#c1"/><use xlink:href="#c1"/><rect fill="url(#other)"/></svg>', 'p0-');
assert.equal(a, '<svg><defs><linearGradient id="p0-grad1"/><clipPath id="p0-c1"/></defs><rect fill="url(#p0-grad1)" clip-path="url(#p0-c1)"/><use href="#p0-c1"/><use xlink:href="#p0-c1"/><rect fill="url(#other)"/></svg>');
console.log('  ✓ id와 참조에 쪽 앞말 붙이기');
assert.equal(hncLegacySymbol(0xa2ee), '\u25c6');
assert.equal(hncLegacySymbol(0xa1df), '\u25c6');
assert.equal(hncLegacySymbol(0xa000), null);
assert.equal(legacySymbols('<svg><text x="1">\ua2ee 하나</text><text>\ua1e1</text></svg>'), '<svg><text x="1">\u25c6 하나</text><text>\u25a0</text></svg>');
console.log('  ✓ 옛 완성형 코드로 든 기호(U+A2EE → ◆)');

const docs = [['예제 문서', buildSample(HwpDocument)]];
const realDir = new URL('./fixtures/real/', import.meta.url);
if (fs.existsSync(realDir)) {
  for (const f of fs.readdirSync(realDir).filter((x) => /\.hwpx?$/i.test(x))) {
    docs.push([f, new HwpDocument(new Uint8Array(fs.readFileSync(path.join(realDir.pathname, f))))]);
  }
}
for (const [name, doc] of docs) {
  const seen = new Set();
  let refs = 0;
  for (let i = 0; i < doc.pageCount(); i++) {
    const svg = scopeSvgIds(doc.renderPageSvg(i), `t${i}-`);
    const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    for (const id of ids) { assert.ok(!seen.has(id), `${name} ${i + 1}쪽: id ${id}가 다른 쪽과 겹침`); seen.add(id); }
    const own = new Set(ids);
    for (const m of svg.matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)) {
      const id = m[1] || m[2];
      assert.ok(own.has(id), `${name} ${i + 1}쪽: #${id}가 자기 쪽에 없음`);
      refs++;
    }
  }
  console.log(`  ✓ ${name}: ${doc.pageCount()}쪽, 참조 ${refs}개가 모두 자기 쪽을 가리킴`);
}
console.log('SVG id 시험 통과');

// 확장자는 hwpx인데 속은 웹 페이지(내려받기 실패 오류 화면)인 파일
{
  const { notADocument } = await import('../src/file-sniff.js');
  const html = new TextEncoder().encode('<!DOCTYPE html>\n<html lang="ko"><head><title>정책브리핑 - Error</title></head></html>');
  const msg = notADocument(html);
  if (!msg || !msg.includes('웹 페이지') || !msg.includes('정책브리핑 - Error')) throw new Error('웹 페이지를 알아보지 못함: ' + msg);
  if (notADocument(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) !== null) throw new Error('HWP 머리를 웹 페이지로 봄');
  if (notADocument(new TextEncoder().encode('PK\x03\x04mimetype')) !== null) throw new Error('HWPX 머리를 웹 페이지로 봄');
  console.log('  ✓ 확장자만 hwpx인 웹 페이지(오류 화면)를 알아보고 알림');
}
