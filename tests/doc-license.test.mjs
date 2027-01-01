// 저작권 표시(CCL·공공누리), 문서 태그와 사용자 지정 속성, 줄 격자
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { license, licenseOf, setLicense, docMeta, setDocMeta, tagList, propValue } = await import('../src/edit/license-ops.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

// 정품 한글이 저장한 파일에서 읽은 조건 값
assert.deepEqual([[true, 'yes'], [true, 'same'], [true, 'no'], [false, 'yes'], [false, 'same'], [false, 'no']].map(([sell, change]) => license('CCL', { sell, change }).flag), [0, 4, 2, 1, 5, 3]);
assert.deepEqual([[true, 'yes'], [true, 'no'], [false, 'yes'], [false, 'no']].map(([sell, change]) => license('KOGL', { sell, change }).flag), [0, 2, 1, 3]);
assert.match(license('CCL', { sell: false, change: 'same' }).url, /by-nc-sa\/4\.0/); assert.deepEqual(license('KOGL', { sell: false, change: 'no' }).badge, ['공공누리', '제4유형']);

for (const kind of ['hwp', 'hwpx']) {
  const d = new HwpDocument(blankBytes(HwpDocument, kind));
  assert.equal(licenseOf(d), null);
  for (const l of [license('CCL', { sell: false, change: 'same' }), license('KOGL', { sell: true, change: 'no' })]) {
    setLicense(d, l);
    for (const b of [d.exportHwp(), d.exportHwpx()]) { const m = licenseOf(new HwpDocument(b)); assert.deepEqual([m.type, m.flag, m.sell, m.change, m.name], [l.type, l.flag, l.type === 'KOGL', l.type === 'KOGL' ? 'no' : 'same', l.name], kind); }
  }
  setDocMeta(d, { raw: {}, tags: '#시험, 도담  #시험', props: [{ name: '담당 <가>', format: '텍스트+숫자', value: '자람 & "12"' }, { name: '날', format: '날짜', value: '2027-03-02' }] });
  const x = new HwpDocument(d.exportHwpx()), m = docMeta(x);
  assert.equal(m.tags, '#시험 #도담'); assert.equal(m.props.length, 2); assert.equal(m.props[0].name, '담당 <가>'); assert.equal(m.props[0].value, '자람 & "12"');
  assert.equal(licenseOf(x).type, 'KOGL', '표시와 함께 남는다');
  setLicense(x, null); setDocMeta(x, { raw: m.raw, tags: '', props: [] });
  const y = new HwpDocument(x.exportHwpx()); assert.equal(licenseOf(y), null); assert.deepEqual(docMeta(y).props, []);
  assert.equal(licenseOf(new HwpDocument(x.exportHwp())), null);
}
assert.deepEqual(tagList('#가 나,#다'), ['가', '나', '다']);
assert.equal(propValue('숫자', '1,200.5'), '1,200.5'); assert.equal(propValue('숫자', '열둘'), null); assert.equal(propValue('날짜', '2027-13-01'), null); assert.equal(propValue('텍스트+숫자', ' 가 1 '), '가 1');

// 줄 격자: 줄마다 다음 격자 자리로(정품과 같은 규칙)
{
  const d = new HwpDocument(blankBytes(HwpDocument, 'hwp')); d.insertText(0, 0, 0, '가나다라마바사 '.repeat(30));
  const steps = (doc) => { const y = [...new Set([...doc.renderPageSvg(0).matchAll(/<text[^>]* y="([\d.]+)"/g)].map((m) => +m[1]))]; return new Set(y.slice(1).map((v, i) => Math.round((v - y[i]) * 75))); };
  assert.deepEqual([...steps(d)], [1600]);
  for (const [grid, want] of [[1000, 2000], [1800, 1800], [2600, 2600]]) { d.setSectionDef(0, JSON.stringify({ lineGrid: grid })); assert.deepEqual([...steps(d)], [want]); assert.deepEqual([...steps(new HwpDocument(d.exportHwp()))], [want]); }
  d.setSectionDef(0, '{"lineGrid":0}'); assert.deepEqual([...steps(d)], [1600]);
}
console.log('저작권 표시·문서 속성·줄 격자 통과');
