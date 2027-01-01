// 로마자 표기, 문서 파일로 잇는 링크, 문자 코드, 한자 낱말 등록
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { loanwords, romanize } from '../src/edit/romanize.js';
import { BLOCKS, blockChars, charOfCode, linkFile } from '../src/edit/insert-ops.js';
import { Hanja } from '../src/edit/hanja-ops.js';
import { LOAN } from '../src/spell/rules/tables.js';

test('로마자는 소리대로 적는다', () => {
  const want = { 구미: 'gumi', 월곶: 'wolgot', 벚꽃: 'beotkkot', 백마: 'baengma', 신문로: 'sinmunno', 종로: 'jongno', 왕십리: 'wangsimni', 별내: 'byeollae', 신라: 'silla', 해돋이: 'haedoji', 같이: 'gachi', 좋고: 'joko', 놓다: 'nota', 잡혀: 'japyeo', 낳지: 'nachi', 묵호: 'mukho', 집현전: 'jiphyeonjeon', 압구정: 'apgujeong', 대관령: 'daegwallyeong', 울산: 'ulsan', 넓은: 'neolbeun', 않는: 'anneun', 값: 'gap' };
  for (const [ko, en] of Object.entries(want)) assert.equal(romanize(ko), en, ko);
  assert.equal(romanize('자람 school 3반', 'word', { caps: true }), 'Jaram School 3ban');
});
test('이름과 행정 구역은 소리 변화를 적지 않는다', () => {
  assert.equal(romanize('한복남', 'name'), 'Han Boknam'); assert.equal(romanize('민용하', 'name', { hyphen: true }), 'Min Yong-ha'); assert.equal(romanize('김도담', 'name', { usual: true }), 'Kim Dodam');
  assert.equal(romanize('충청북도 도봉구 삼죽면 종로2가', 'place'), 'Chungcheongbuk-do Dobong-gu Samjuk-myeon Jongno 2-ga');
});
test('틀리기 쉬운 외래어를 알려 준다', () => { assert.deepEqual(loanwords('좋은 컨텐츠', LOAN).map((x) => x.to), ['콘텐츠']); assert.deepEqual(loanwords('좋은 콘텐츠', LOAN), []); });
test('문서 파일만 링크로 연다', () => {
  assert.equal(linkFile('나.hwpx', 'D:\\글\\'), 'D:\\글\\나.hwpx'); assert.equal(linkFile('file:///D:/글/나.pdf'), 'D:\\글\\나.pdf'); assert.equal(linkFile('../나.docx', 'D:\\글'), 'D:\\글\\..\\나.docx');
  for (const no of ['D:\\a.exe', '\\\\srv\\share\\a.hwp', '//srv/a.hwp', 'https://a.kr/a.pdf', 'javascript:a.pdf', 'D:\\a.hwp:x.pdf', 'file://srv/a.pdf', '나.hwpx']) assert.equal(linkFile(no), null, no);
  assert.equal(linkFile('나.hwpx', '\\\\srv\\글\\'), null);
});
test('문자 코드로 찾고, 코드 차례로 본다', () => {
  assert.equal(charOfCode('U+2460'), '①'); assert.equal(charOfCode('ac00'), '가'); assert.equal(charOfCode('d800'), null); assert.equal(charOfCode('9'), null); assert.equal(charOfCode('zz'), null);
  assert.ok(BLOCKS.every((b) => blockChars(b).length > 10)); assert.equal(blockChars(['한자', 0x4e00, 0x9fff], 512)[0], String.fromCodePoint(0x5000));
});
test('등록한 한자 낱말이 맨 앞에 나오고 거꾸로도 읽는다', () => {
  const d = new Hanja(fs.readFileSync(new URL('../public/hanja/hanja.txt', import.meta.url), 'utf8')), n = d.lookup('나라').length;
  d.setMine([{ ko: '도담', han: '道談' }]); assert.equal(d.lookup('도담')[0].h, '道談'); assert.equal(d.toHangul('道談'), '도담'); assert.equal(d.lookup('나라').length, n);
  d.setMine([]); assert.ok(!d.lookup('도담').some((x) => x.h === '道談'));
});
