// 압축 파일의 이름: 들어 있던 폴더, 함께 든 가까운 폴더, 그것도 없으면 첫 파일
import test from 'node:test';
import assert from 'node:assert/strict';
const { guessName } = await import('../src/archive/names.js');
const at = (...list) => guessName(list.map((path) => ({ path, name: path.split(/[\\/]/).pop() }))), phone = (...list) => guessName(list.map(([folder, name]) => ({ folder, name })));
test('하나면 그 이름', () => { assert.equal(at('D:\\학교\\계획서.hwp'), '계획서'); assert.equal(guessName([{ name: '국어', path: 'D:\\학교\\국어', dir: true }, { name: '국어/a.hwp', path: 'D:\\학교\\국어\\a.hwp' }]), '국어'); });
test('같은 폴더면 폴더 이름. 다운로드는 탐색기가 보여 주는 이름으로', () => {
  assert.equal(at('D:\\학교\\국어\\a.hwp', 'D:\\학교\\국어\\b.hwp'), '국어'); assert.equal(at('C:\\Users\\자람\\Downloads\\a.hwp', 'C:\\Users\\자람\\Downloads\\b.hwp'), '다운로드');
  assert.equal(at('/Users/자람/Desktop/a.hwp', '/Users/자람/Desktop/b.hwp'), '바탕 화면'); assert.equal(at('D:\\Music\\a.mp3', 'D:\\Music\\b.mp3'), 'Music'); assert.equal(phone(['primary:Download', 'a.hwp'], ['primary:Download', 'b.hwp']), '다운로드'); assert.equal(phone(['primary:Download/국어', 'a'], ['primary:Download/국어', 'b']), '국어');
});
test('여러 폴더면 함께 들어 있는 가까운 폴더', () => assert.equal(at('D:\\학교\\1학기\\국어\\a.hwp', 'D:\\학교\\1학기\\수학\\b.hwp'), '1학기'));
test('드라이브나 사용자 폴더뿐이거나 모르면 첫 파일 외 몇 개', () => {
  assert.equal(at('D:\\가\\계획서.hwp', 'D:\\나\\b.hwp', 'D:\\나\\c.hwp'), '계획서 외 2개'); assert.equal(at('C:\\Users\\자람\\Downloads\\계획서.hwp', 'C:\\Users\\자람\\Desktop\\b.hwp'), '계획서 외 1개');
  assert.equal(at('C:\\계획서.hwp', 'E:\\b.hwp'), '계획서 외 1개'); assert.equal(phone(['', '계획서.hwp'], ['', 'b.hwp']), '계획서 외 1개');
});
