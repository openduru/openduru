// 치는 대로 바꾸기, 본문 숫자 셈, 참고 문헌, 내 로마자 표기의 셈
import assert from 'node:assert/strict';
import { pairs, typed } from '../src/type-fix.js';
import { numbersIn, evaluate, results, show } from '../src/edit/calc-text.js';
import { romanizeWith } from '../src/edit/romanize.js';
import { keyOut, coverScale } from '../src/edit/photo-ops.js';
import * as C from '../src/edit/cite-ops.js';
import { fromSheet } from '../src/edit/records.js';

const mine = pairs(['ㄱㅅ = 감사합니다', '짝 없음', 'ㄱㅅ = 둘째는 버림', '자람초→자람초등학교']);
assert.deepEqual(mine, [['ㄱㅅ', '감사합니다'], ['자람초', '자람초등학교']]);
assert.deepEqual(typed('네 ㄱㅅ. ', { mine }), { from: 2, to: 4, text: '감사합니다' });
assert.equal(typed('우리자람초 ', { mine }), null, '낱말 한가운데는 그대로');
assert.equal(typed('네 ㄱㅅ', { mine }), null, '띄우기 전에는 바꾸지 않는다');
assert.equal(typed('- ', { mine }), null, '자동 서식은 켰을 때만');
assert.deepEqual(typed('1. ', { auto: true }), { head: 'Number', to: 3 });
assert.deepEqual(typed('가 -> ', { auto: true }), { from: 2, to: 4, text: '→' });
assert.equal(typed('점.... ', { auto: true }), null);

assert.deepEqual(numbersIn('사과 1,200원, 배 -30 (△5) 3-4 1.5kg'), [1200, -30, -5, 3, 4, 1.5]);
assert.equal(evaluate('3 × (4 + 5) ='), 27); assert.equal(evaluate('2^3^2'), 512); assert.equal(evaluate('-2^2'), -4); assert.equal(evaluate('0.1+0.2'), 0.3); assert.equal(evaluate('200*15%'), 30);
for (const bad of ['1/0', '3+', '(', '글 3+4', '12', `${'('.repeat(99)}1${')'.repeat(99)}`]) assert.equal(evaluate(bad), null, bad);
assert.equal(results('300 500')[0][1], 800); assert.deepEqual(results('글'), []);
assert.equal(show(1234.5, { places: 2 }), '1,234.50'); assert.equal(show(1234.5, { comma: false }), '1234.5');

assert.equal(romanizeWith([['자람초', 'Jaram ES'], ['자람초등학교', 'Jaram Elementary School']], '자람초등학교 도담', 'word', {}), 'Jaram Elementary School dodam');

const px = new Uint8ClampedArray([255, 255, 255, 255, 250, 250, 250, 255, 200, 0, 0, 255]); keyOut(px, [255, 255, 255], 15);
assert.deepEqual([px[3], px[7], px[11]], [0, 0, 255]); assert.equal(coverScale(100, 50, 0), 1); assert.ok(coverScale(100, 50, 10) > 1.3);

const L = C.readSources('@article{a, author={Kim, Jaram and Doe, Jane A.}, title="On {X}", journal={J. of Y}, year=2024, volume=12, number={3}, pages={1--20}, doi={10.1234/ab}}\n@book{b,title={책 이름},author={김자람 and 이도담},year={2023},publisher={도담출판}}')
  .concat(C.readSources('TY  - JOUR\nAU  - 김자람\nAU  - 이도담\nTI  - 논문\nJO  - 학회지\nVL  - 3\nIS  - 2\nSP  - 5\nEP  - 9\nPY  - 2023/01\nER  - \n'));
const order = C.sorted(L), t = C.tails(L);
assert.deepEqual(order.map((s) => s.title), ['논문', '책 이름', 'On X'], '한글 자료 먼저, 같은 해는 제목 차례');
assert.equal(C.cite(order[0], 'date', { page: '3', tail: t.get(order[0].id) }), '(김자람, 이도담, 2023a, 3쪽)');
assert.equal(C.plain(C.entry(order[2])), 'Kim, J., & Doe, J. A. (2024). On X. J. of Y, 12(3), 1–20. https://doi.org/10.1234/ab');
assert.equal(C.plain(C.entry(order[1], 'korean')), '김자람·이도담(2023), 『책 이름』, 도담출판.');
assert.equal(C.cleanSource({ title: ' ' }), null); assert.equal(C.cleanSource({ title: 'a', kind: '__proto__' }).kind, 'book');
assert.ok(C.readSources('@book{broken, title={닫지 않음').length <= 1, '깨진 자료에도 멈추지 않는다');

assert.deepEqual(fromSheet({ names: ['메일', '성명', '우편 번호'], list: [['a@b.kr', '김자람', '01234'], ['', '', '']] }).map((r) => [r[0], r[3], r[7]]), [['김자람', '01234', 'a@b.kr']]);
console.log('write-more: 통과');
// 전자책: XML이 바르고 차례가 단계대로 접힌다
{
  const { tocList, writeEpub } = await import('../src/convert/doc/write-epub.js'), { readZip } = await import('../src/tools/zip.js'), { Lost } = await import('../src/convert/doc/model.js');
  assert.equal(tocList([[1, 'h1', '가'], [2, 'h2', '나'], [3, 'h3', '다'], [1, 'h4', '라']]), '<ol><li><a href="book.xhtml#h1">가</a><ol><li><a href="book.xhtml#h2">나</a><ol><li><a href="book.xhtml#h3">다</a></li></ol></li></ol></li><li><a href="book.xhtml#h4">라</a></li></ol>');
  const p = (text, level = -1) => ({ t: 'p', shape: { align: 'left', level, line: { pct: 160 } }, runs: [{ text, char: { font: '바탕', size: 10 } }] });
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)), pic = { t: 'p', shape: { align: 'left', level: -1, line: { pct: 160 } }, runs: [{ image: { bytes: png, ext: 'png', w: 10, h: 10, alt: 'A & "B"' } }] };
  const doc = { lost: new Lost(), sections: [{ page: { w: 595, h: 842, left: 80, right: 80, top: 80, bottom: 80 }, cols: { n: 1, gap: 0 }, heads: [], blocks: [p('첫째 <장>', 0), p('줄\n바꿈'), p('둘째', 1), pic, pic] }] };
  const z = await readZip(await writeEpub(doc, '자람 & 도담')), at = (n) => new TextDecoder().decode(z.find((f) => f.name === n).data);
  assert.equal(z[0].name, 'mimetype'); assert.equal(z[0].method, 0); assert.equal(at('mimetype'), 'application/epub+zip');
  const book = at('EPUB/book.xhtml'); assert.match(book, /<h1 id="h1"/); assert.match(book, /<br\/>/); assert.doesNotMatch(book, /<(br|img|col)(?: [^>]*[^/])?>/); assert.match(book, /alt="A &amp; &quot;B&quot;"/);
  assert.equal(z.filter((f) => f.name.startsWith('EPUB/images/')).length, 1, '같은 그림은 한 번'); assert.match(at('EPUB/nav.xhtml'), /첫째 &lt;장&gt;/); assert.match(at('EPUB/package.opf'), /자람 &amp; 도담/);
}
console.log('전자책: 통과');
// 대표 글꼴과 창의 값 묶음
{
  const { fontSets } = await import('../src/font-list.js'), { cleanPresets } = await import('../src/edit/presets.js');
  assert.deepEqual(fontSets(['가정통신문 = 함초롬바탕, Times New Roman', '틀림', '가정통신문 = 굴림'])[0].fonts, ['함초롬바탕', 'Times New Roman', '함초롬바탕', '함초롬바탕', 'Times New Roman', '함초롬바탕', '함초롬바탕']);
  assert.equal(fontSets(['a = 굴림', 'a = 돋움']).length, 1); assert.deepEqual(fontSets(null), []);
  assert.deepEqual(cleanPresets({ charshape: { 제목: { size: '14', bold: true, bad: 3, '<x>': 'a' }, ' ': {} }, 'X!': { a: {} }, page: [] }), { charshape: { 제목: { size: '14', bold: true } } });
}
console.log('대표 글꼴·값 묶음: 통과');
{ const { shadeStep } = await import('../src/edit/table-ops.js'); assert.deepEqual([shadeStep('#ffffff', true), shadeStep('#000000', true), shadeStep('#0d9488', false), shadeStep(null, true)], ['#e6e6e6', '#000000', '#27aea2', '#e6e6e6']); }
