// 폴더에서 글로 문서 찾기: 글 꺼내기와 견주기
import assert from 'node:assert/strict';
const { xmlParas, hwpParas, docParas, makeQuery, search } = await import('../src/search/doc-text.js');
const { writeZip } = await import('../src/tools/zip.js');
const enc = new TextEncoder();
assert.deepEqual(xmlParas('<hp:p id="0"><hp:run><hp:t>앞 &amp; 글</hp:t><hp:tbl><hp:p><hp:t>칸 안</hp:t></hp:p></hp:tbl><hp:t> 뒤</hp:t></hp:run></hp:p>'), ['앞 & 글 뒤', '칸 안'], '표 안의 글은 따로');
assert.deepEqual(xmlParas('<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">가 </w:t></w:r><w:r><w:tab/><w:t>나</w:t><w:t/></w:r><w:r><w:delText>지움</w:delText></w:r></w:p><w:p/>'), ['가 \t나'], '탭 설정과 지운 글은 글이 아니다');
const rec = (tag, u16) => { const b = new Uint8Array(4 + u16.length * 2), dv = new DataView(b.buffer); dv.setUint32(0, tag | (u16.length * 2) << 20, true); u16.forEach((c, i) => dv.setUint16(4 + i * 2, c, true)); return b; };
const chars = (s) => [...s].map((c) => c.charCodeAt(0)), all = [rec(66, [1, 2]), rec(67, [...chars('가'), 11, 0x6c62, 0x7462, 0, 0, 0, 0, 11, ...chars('나'), 13])], body = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
all.reduce((o, a) => (body.set(a, o), o + a.length), 0);
assert.deepEqual(hwpParas(body), ['가나'], '개체 자리는 건너뛴다');
const zip = (files) => writeZip(files.map(([name, s]) => ({ name, data: enc.encode(s), method: 0 })));
assert.deepEqual(await docParas(await zip([['Contents/section10.xml', '<p><t>열</t></p>'], ['Contents/section2.xml', '<p><t>둘</t></p>']])), ['둘', '열'], '구역 차례');
await assert.rejects(docParas(await zip([['META-INF/manifest.xml', '<encryption-data/>'], ['Contents/section0.xml', '?']])), /암호/);
const q = (t, o) => makeQuery(t, o), P = ['오픈두루는 무료 문서 프로그램이에요.', 'Open Duru, open source'];
assert.equal(search(P, q('open')).count, 2); assert.equal(search(P, q('open', { matchCase: true })).count, 1);
assert.equal(search(P, q('무료문서')), null); assert.deepEqual(search(P, q('무료문서', { space: true })).lines[0].slice(0, 2), ['오픈두루는 ', '무료 문서']);
assert.equal(search(P, q('무료 source')), null); assert.equal(search(P, q('무료 source', { all: true })).count, 2); assert.equal(search(P, q('무료 없음', { all: true })), null);
console.log('문서 찾기 통과');
