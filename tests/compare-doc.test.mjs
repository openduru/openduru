// 문서 비교와 문서 암호 시험
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
const C = await import('../src/edit/compare-ops.js'), W = await import('../src/doc-password.js');
globalThis.measureTextWidth = (font, text) => text.length * 10;
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const ok = (name, got, want = true) => { assert.deepEqual(got, want, name); pass++; };
const T = (list) => list.map((text) => ({ text })), kinds = (a, b) => C.compareParagraphs(T(a), T(b)).map((r) => r.kind[0] + (r.blank ? '_' : '')).join('');

ok('같음', kinds(['가', '나'], ['가', '나']), 'ss');
ok('더함', kinds(['가', '다'], ['가', '새 문단', '다']), 'sas');
ok('지움', kinds(['가', '긴 문장 하나', '다'], ['가', '다']), 'sds');
ok('고침', kinds(['가', '내일 학교에 갑니다', '다'], ['가', '모레 학교에 갑니다', '다']), 'ses');
ok('고침과 더함', kinds(['내일 학교에 갑니다'], ['전혀 관계없는 줄', '모레 학교에 갑니다']), 'ae');
ok('빈 줄', kinds(['가', '다'], ['가', '', '다']), 'sa_s');
ok('빈 문서', [kinds([], []), kinds([], ['가']), kinds(['가'], [])], ['', 'a', 'd']);
ok('조각', C.diffText('내일 학교에 갑니다.', '모레 학교에 갑니다!'), { a: [['내일', true], [' 학교에 갑니다', false], ['.', true]], b: [['모레', true], [' 학교에 갑니다', false], ['!', true]] });
// 어떤 두 목록이든 왼쪽·오른쪽을 이으면 원래대로여야 한다
let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
for (let t = 0; t < 300; t++) {
  const mk = () => Array.from({ length: rnd(12) }, () => ['가나다라', '가나다마', '바사아', '', '자차카타 파하', '자차카타 거너'][rnd(6)]), a = mk(), b = mk(), r = C.compareParagraphs(T(a), T(b));
  assert.deepEqual(r.filter((x) => x.a).map((x) => x.a.text), a); assert.deepEqual(r.filter((x) => x.b).map((x) => x.b.text), b);
  for (const x of r) { if (x.kind === 'same') assert.equal(x.a.text, x.b.text); if (x.kind === 'edit') { assert.equal(x.da.map((d) => d[0]).join(''), x.a.text); assert.equal(x.db.map((d) => d[0]).join(''), x.b.text); } }
}
pass++;
{ // 큰 문서
  const a = Array.from({ length: 5000 }, (_, i) => `${i}번째 줄이에요`), b = a.filter((_, i) => i % 50 !== 3).map((s, i) => (i % 70 === 5 ? `${s} 고침` : s)), t0 = performance.now(), r = C.countDiff(C.compareParagraphs(T(a), T(b)));
  ok('큰 문서', [r.del, r.edit > 60, performance.now() - t0 < 4000], [100, true, true]);
}
const P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
{ // 진짜 문서: 표 안의 글까지
  const mk = (cell) => { const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')), o = new DocOps(d), p = o.table(o.split(o.insert(P(0), '제목')), 2, 2); o.insert(p, cell); return o; };
  const a = mk('셀 하나'), b = mk('셀 둘'), r = C.compareParagraphs(C.paragraphs(a), C.paragraphs(b)).filter((x) => x.kind !== 'same');
  ok('표 안', r.map((x) => [x.kind, x.a.text, x.b.text, x.b.where]), [['edit', '셀 하나', '셀 둘', '표']]);
  // 암호
  const locked = W.lock(a.doc, 'abc 12!'), d = W.unlock(HwpDocument, locked, 'abc 12!');
  ok('암호로 열기', [d.pageCount(), d.getTextRange(0, 0, 0, 9)], [1, '제목']);
  ok('암호 없이', W.lockState(HwpDocument, locked), 'locked'); ok('안 잠긴 문서', W.lockState(HwpDocument, a.doc.exportHwpx()), 'open');
  assert.throws(() => W.unlock(HwpDocument, locked, 'abc 13!'), (e) => e.wrongPassword === true); pass++;
  ok('암호 글자', [W.badPassword(''), W.badPassword('abc'), !!W.badPassword('한글'), !!W.badPassword('a'.repeat(256))], ['암호를 넣으십시오.', '', true, true]);
  ok('글이 새지 않음', Buffer.from(locked).includes(Buffer.from('제목')), false);
}
// 글은 같고 모양만 다른 문단
{
  const mk = () => { const d = new HwpDocument(blankBytes(HwpDocument)), o = new DocOps(d), p = o.insert({ sec: 0, para: 0, off: 0, cell: null }, '자람 도담 이야기'); o.insert(o.split(p), '둘째 줄'); return [d, o]; };
  const [a, A] = mk(), [b, B] = mk(), P = (para, off) => ({ sec: 0, para, off, cell: null }), see = () => C.markLooks(C.compareParagraphs(C.paragraphs(A, true), C.paragraphs(B, true)));
  ok('모양까지 같음', C.countDiff(see()).all, 0);
  B.applyChar(P(0, 3), P(0, 5), { fontSize: 1400, bold: true }); B.applyPara(P(1, 0), P(1, 0), { alignment: 'center' });
  ok('달라진 모양', see().map((r) => [r.kind, r.what]), [['look', ['글자 크기 10pt → 14pt', '진하게 없음 → 있음']], ['look', ['정렬 양쪽 → 가운데']]]);
  a.free(); b.free();
}
console.log(`compare-doc: ${pass}개 통과`);
