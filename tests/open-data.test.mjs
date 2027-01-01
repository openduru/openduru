// 텍스트·CSV·DBF 열기
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { decode, guessCode, splitText, guessComma, parseCsv, parseDbf, textDoc, tableDoc } = await import('../src/convert/data/read-data.js');
const { writeHwpx } = await import('../src/convert/doc/write-hwpx.js');
const { blankBytes } = await import('../src/sample-content.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const enc = (s) => new TextEncoder().encode(s), hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

// 문자 코드. 완성형·조합형 바이트는 파이썬의 cp949·johab으로 만들었다
const J = hex('886188628863d3bda6ca99b1a4772041424320d061936193b1b7a12031'), K = hex('b0a1b0a2b0a320c0dab6f7b0fa20b5b5b4e3');
assert.equal(decode(J, 'johab'), '가각갂힣뷁똠방 ABC 하느님이 1'); assert.equal(guessCode(J), 'johab');
assert.equal(guessCode(K), 'euc-kr'); assert.match(decode(K, 'euc-kr'), /자람과 도담$/);
assert.equal(guessCode(enc('자람과 도담')), 'utf-8'); assert.equal(guessCode(new Uint8Array(Buffer.from('자람 abc def', 'utf16le'))), 'utf-16le');
assert.equal(decode(enc('\ufeff가'), 'utf-8'), '가');
// 줄과 문단
assert.deepEqual(splitText('가\r\n나\r\n\r\n다\n'), ['가', '나', '', '다']); assert.deepEqual(splitText('가\n나\n\n\n다', 'para'), ['가 나', '다']); assert.deepEqual(splitText('', 'para'), ['']);
// CSV
assert.deepEqual(parseCsv('이름,값\r\n"자람, ""도담""","두\n줄"\r\n\r\n'), [['이름', '값'], ['자람, "도담"', '두\n줄']]);
assert.equal(guessComma('가;나;다\n1,5;2;3\n'), ';'); assert.equal(guessComma('가\t나\n1\t2'), '\t'); assert.equal(guessComma('한 칸뿐\n둘'), ',');
// DBF
const dbf = (rows) => {
  const cols = [['NAME', 'C', 10], ['AGE', 'N', 4], ['DAY', 'D', 8], ['OK', 'L', 1]], size = 24, head = 32 + 32 * 4 + 1, b = new Uint8Array(head + size * rows.length + 1).fill(0x20), v = new DataView(b.buffer);
  b.fill(0, 0, head); b[0] = 3; v.setUint32(4, rows.length, true); v.setUint16(8, head, true); v.setUint16(10, size, true); b[head - 1] = 0x0d;
  cols.forEach(([n, t, l], i) => { b.set(enc(n), 32 + i * 32); b[43 + i * 32] = t.charCodeAt(0); b[48 + i * 32] = l; });
  rows.forEach(([del, ...r], i) => { const at = head + i * size; b[at] = del ? 0x2a : 0x20; let o = at + 1; r.forEach((x, k) => { b.set(x, o); o += cols[k][2]; }); });
  return b;
};
const D = parseDbf(dbf([[0, K.subarray(7, 11), enc('  12'), enc('20270302'), enc('T')], [1, enc('gone'), enc('   1'), enc('20270302'), enc('F')], [0, enc('Dodam'), enc('   3'), enc('        '), enc('F')]]));
assert.equal(D.count, 2); assert.deepEqual(D.names('euc-kr'), ['NAME', 'AGE', 'DAY', 'OK']);
assert.deepEqual(D.rows('euc-kr'), [['자람', '12', '2027-03-02', '예'], ['Dodam', '3', '', '아니요']]); assert.equal(D.rows('euc-kr', false)[1][0], 'Dodam     '); assert.equal(D.rows('euc-kr', true, 2, 2).length, 1);
assert.throws(() => parseDbf(enc('x'.repeat(100))), /DBF/);

// 한글 문서로 만들어 두 형식으로 저장하고 다시 연다
const J2 = JSON.parse, twice = async (m) => { const d = new HwpDocument(await writeHwpx(m, blankBytes(HwpDocument, 'hwpx'))); return [new HwpDocument(d.exportHwp()), new HwpDocument(d.exportHwpx())]; };
for (const d of await twice(textDoc(['첫 줄', '', '\t탭 뒤'], '함초롬바탕'))) { assert.equal(d.getParagraphCount(0), 3); assert.equal(d.getTextRange(0, 0, 0, 3), '첫 줄'); }
for (const d of await twice(tableDoc([['이름', '나이'], ...Array.from({ length: 120 }, (_, i) => [`자람${i}`, String(i)])], '함초롬바탕'))) {
  const c = J2(d.getPageControlLayout(0)).controls.find((v) => v.type === 'table'), t = J2(d.getTableDimensions(0, c.paraIdx, c.controlIdx));
  assert.deepEqual([t.rowCount, t.colCount], [121, 2]); assert.ok(d.pageCount() >= 3, '쪽을 넘겨 나뉜다'); assert.equal(d.getTextInCell(0, c.paraIdx, c.controlIdx, 2, 0, 0, 3), '자람0');
}

console.log('텍스트·CSV·DBF 열기 통과');
