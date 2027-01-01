// 텍스트와 마크다운: 문자 코드와 줄 끝이 그대로 돌아오는지, 마크다운이 안전한 HTML이 되는지
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { readText, writeText, toKs, TextDoc } from '../src/text/text-doc.js';
import { mdToHtml, inline } from '../src/text/md.js';
import { History } from '../src/text/history.js';
import { enter, lineMark, link, wrap } from '../src/text/md-edit.js';
import { isMd, isText } from '../src/text/names.js';
import { withExt } from '../src/mobile/name.js';

const same = (a, b) => assert.deepEqual([...a], [...b]);
test('읽고 그대로 쓰면 바이트가 같다', () => {
  const t = '가나다 abc\r\n하늘 ※ 땅\r\n\r\n끝'; // 노드의 완성형에는 확장 글자(똠, 뷁)가 없다. 앱의 웹 화면에는 있다
  const u8 = new TextEncoder().encode(t), u16 = new Uint8Array(new Uint16Array([...t].map((c) => c.charCodeAt(0))).buffer);
  for (const b of [u8, new Uint8Array([0xef, 0xbb, 0xbf, ...u8]), new Uint8Array([0xff, 0xfe, ...u16]), toKs(t), new TextEncoder().encode('가\n나\n'), new TextEncoder().encode('가\r나\r'), new Uint8Array(0)]) {
    const r = readText(b); assert.ok(!r.text.includes('\r')); same(writeText(r).bytes, b);
  }
  assert.equal(readText(toKs(t)).code, 'euc-kr'); assert.equal(readText(toKs(t)).text, t.replace(/\r/g, ''));
  assert.equal(toKs('😀'), null);
});
test('문자 코드에 없는 글자를 쓰면 UTF-8로 저장하고 알린다', () => {
  const d = new TextDoc(toKs('가나다'), '메모.txt'); let now;
  d.export(); assert.equal(d.saved(), ''); assert.equal(d.code, 'euc-kr');
  now = '가나다 😀'; assert.ok(!d.dirty); d.change(now, [3, 3], [6, 6]); const b = d.export(); assert.equal(d.code, 'euc-kr', '복구 사본을 만드는 것으로는 바뀌지 않는다');
  assert.deepEqual(d.verifyExport(b), { ok: true }); assert.equal(new TextDecoder().decode(b), now); assert.match(d.saved(), /UTF-8/); assert.equal(d.code, 'utf-8'); assert.ok(d.dirty);
  assert.equal(d.defaultExt(), 'txt'); d.name = '메모.md'; assert.equal(d.defaultExt(), 'md');
});
test('이름', () => {
  assert.ok(isText('a.TXT') && isText('b.md') && isText('c.markdown') && !isText('d.csv')); assert.ok(isMd('b.MD') && !isMd('a.txt'));
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]); assert.equal(withExt('가.xls', ole), '가.xls', '아는 형식에는 다른 이름을 붙이지 않는다'); assert.equal(withExt('가', ole), '가.hwp'); assert.equal(withExt('가.md', ole), '가.md');
});
test('마크다운: 글자 모양과 링크', () => {
  assert.equal(inline('**굵게**는 *기울임* ~~지움~~ `a<b`'), '<b>굵게</b>는 <i>기울임</i> <s>지움</s> <code>a&lt;b</code>');
  assert.equal(inline('snake_case_name 2*3*4 \\*별\\*'), 'snake_case_name 2<i>3</i>4 *별*');
  assert.match(inline('[누리집](https://a.kr/x_(1)) https://b.kr.'), /<a data-url="https:\/\/a\.kr\/x_\(1\)"[^>]*>누리집<\/a> <a data-url="https:\/\/b\.kr"[^>]*>https:\/\/b\.kr<\/a>\.$/);
  assert.match(inline('![표지](https://a.kr/a.png)'), /그림: 표지/); assert.ok(!inline('![표지](https://a.kr/a.png)').includes('<img'));
});
test('마크다운: 문서 속 HTML과 스크립트 주소는 살지 않는다', () => {
  for (const s of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '[누름](javascript:alert(1))', '[x](https://a.kr/"onclick="y)', '![a"b](data:text/html,x)', '```\n<b>\n```', '| <i> |\n|---|\n| <u> |', '# <a href=x>'])
    assert.doesNotMatch(mdToHtml(s), /<script|<img|<a href|javascript:.*data-url|data-url="(?!https?:|mailto:|#)|" ?onclick="|<u>|<b>\n/i, s);
});
test('마크다운: 문단과 목록과 표', () => {
  assert.equal(mdToHtml('# 제목\n첫 줄\n둘째 줄\n\n작은 제목\n---'), '<h1 data-h="제목">제목</h1><p>첫 줄<br>둘째 줄</p><h2 data-h="작은-제목">작은 제목</h2>');
  assert.equal(mdToHtml('- 가\n  - 나\n    이어서\n- 다'), '<ul><li>가<ul><li>나<br>이어서</li></ul></li><li>다</li></ul>');
  assert.equal(mdToHtml('3. 가\n4. 나\n\n글'), '<ol start="3"><li>가</li><li>나</li></ol><p>글</p>');
  assert.equal(mdToHtml('- 가\n\n- 나'), '<ul><li><p>가</p></li><li><p>나</p></li></ul>');
  assert.equal(mdToHtml('- [x] 했음\n- [ ] 할 일'), '<ul><li class="otx-todo"><input type="checkbox" disabled checked>했음</li><li class="otx-todo"><input type="checkbox" disabled>할 일</li></ul>');
  assert.equal(mdToHtml('|가|나|\n|:-:|--:|\n|1|`a\\|b`|'), '<div class="otx-table"><table><thead><tr><th style="text-align:center">가</th><th style="text-align:right">나</th></tr></thead><tbody><tr><td style="text-align:center">1</td><td style="text-align:right"><code>a|b</code></td></tr></tbody></table></div>');
  assert.equal(mdToHtml('> 가\n> - 나'), '<blockquote><p>가</p><ul><li>나</li></ul></blockquote>');
  assert.equal(mdToHtml('```js\na  b\n\n# c\n```\n끝'), '<pre><code>a  b\n\n# c</code></pre><p>끝</p>');
  assert.equal(mdToHtml('***\n<!-- 숨김\n둘 -->\n[글][1]\n\n[1]: https://a.kr'), '<hr><p><a data-url="https://a.kr" role="link" tabindex="0" title="https://a.kr">글</a></p>');
});
test('마크다운: 이상한 글에도 멈추지 않는다', () => {
  for (const s of ['*'.repeat(3000), '['.repeat(3000), '> '.repeat(2000), '- '.repeat(2000), '`'.repeat(3001), `|${'a|'.repeat(3000)}\n|${'-|'.repeat(3000)}`, '_a'.repeat(3000), '- a\n'.repeat(3000), '  '.repeat(500) + '- x']) { const t = performance.now(); mdToHtml(s); assert.ok(performance.now() - t < 1500, `${s.slice(0, 12)} ${performance.now() - t}`); }
  for (const f of ['NOTICE.md', 'docs/BRAND.md', 'docs/EDITING.md', 'docs/ENGINE-PATCHES.md']) { const t = performance.now(), h = mdToHtml(fs.readFileSync(f, 'utf8')); assert.ok(h.length > 1000 && performance.now() - t < 1500 && !h.includes('\u0000'), f); }
});
test('되돌리기: 이어서 친 글은 한 번에, 저장한 때로 돌아오면 고치지 않은 것이다', () => {
  const h = new History('가 나'); let t = h.text, time = 0; const type = (at, s) => { for (const c of s) { t = t.slice(0, at) + c + t.slice(at); h.push(t, [at, at], [at + 1, at + 1], time += 100); at++; } };
  type(1, 'abc'); assert.equal(h.text, '가abc 나'); assert.equal(h.done.length, 1); h.saved(); assert.ok(!h.changed);
  type(4, 'd'); assert.ok(h.changed && h.done.length === 2, '저장한 자리에서는 끊는다');
  assert.deepEqual(h.undo(), { at: 4, n: 1, ins: '', sel: [4, 4] }); assert.ok(!h.changed); h.undo(); assert.equal(h.text, '가 나'); assert.ok(h.changed); assert.equal(h.undo(), null);
  h.redo(); h.redo(); assert.equal(h.text, '가abcd 나'); assert.equal(h.redo(), null); h.undo(); h.undo(); t = h.text; type(0, 'z'); assert.equal(h.redo(), null); assert.ok(h.changed);
  h.undo(); assert.ok(h.changed, '저장한 갈래가 사라졌으면 처음으로 돌아와도 고친 것이다');
  const w = new History(''); t = ''; let at = 0; for (const c of 'ab cd') { t += c; w.push(t, [at, at], [++at, at], at * 10); } assert.equal(w.done.length, 2, '낱말마다 끊는다');
});
test('마크다운 쓰기 단추', () => {
  const run = (s, f) => { const a = s.indexOf('['), b = s.indexOf(']') - 1, t = s.replace('[', '').replace(']', ''), r = f(t, a, b), o = t.slice(0, r.from) + r.ins + t.slice(r.to); return `${o.slice(0, r.sel[0])}[${o.slice(...r.sel)}]${o.slice(r.sel[1])}`; };
  const bold = (t, a, b) => wrap(t, a, b, '**'), it = (t, a, b) => wrap(t, a, b, '*');
  assert.equal(run('가 [나 ]다', bold), '가 **[나]** 다'); assert.equal(run('가 **[나]** 다', bold), '가 [나] 다'); assert.equal(run('[**나**]', bold), '[나]'); assert.equal(run('[]', bold), '**[]**');
  assert.equal(run('**[나]**', it), '***[나]***'); assert.equal(run('***[나]***', it), '**[나]**'); assert.equal(run('*[나]*', it), '[나]');
  const line = (k) => (t, a, b) => lineMark(t, a, b, k);
  assert.equal(run('위\n가[]나', line('h')), '위\n# 가나[]'); assert.equal(run('### 가[]', line('h')), '가[]'); assert.equal(run('[가\n\n- 나]', line('ol')), '[1. 가\n\n2. 나]'); assert.equal(run('[- 가\n- 나]', line('ul')), '[가\n나]'); assert.equal(run('- 가[]', line('todo')), '- [ ] 가[]'.replace('- [ ]', '- \u0001').replace('\u0001', '[ ]'));
  const go = (t) => { const r = enter(t, t.length); return r && t.slice(0, r.from) + r.ins; };
  assert.equal(go('  - 가'), '  - 가\n  - '); assert.equal(go('9. 가'), '9. 가\n10. '); assert.equal(go('- [x] 가'), '- [x] 가\n- [ ] '); assert.equal(go('가\n- '), '가\n'); assert.equal(go('가'), null);
  assert.equal(link('가', 0, 1).ins, '[가](https://)'); assert.equal(link('https://a.kr', 0, 12).ins, '[](https://a.kr)');
});
