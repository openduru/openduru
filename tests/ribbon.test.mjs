// 도구 모음: 탭 차례, 단추의 그림과 할 일이 빠지지 않았는지
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { VIEW, drawKind, kindOf } from '../src/ui/ribbon-kinds.js';

const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const src = (function walk(d) { return fs.readdirSync(d, { withFileTypes: true }).map((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? fs.readFileSync(`${d}/${e.name}`, 'utf8') : '')).join('\n'); }('src'));
const panels = [...html.matchAll(/<div class="rb-panel" id="([^"]+)"[\s\S]*?\n {2}<\/div>\n/g)];

test('탭은 한글과 같은 차례이고, 도구·도움말은 끝에 있다', () => {
  const tabs = [...html.matchAll(/role="tab" id="rbt-[^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['홈', '편집', '편집', '편집', '보기', '입력', '서식', '쪽', '주석', '쪽', '보안', '검토', '한글 도구', '압축 도구', '사진 도구', '표', '슬라이드', '도구', '도움말']);
});
test('왼쪽 위 앱 표지는 어디서나 같은 모양이다', () => {
  const css = fs.readFileSync('src/style.css', 'utf8') + fs.readFileSync('src/mobile/touch.css', 'utf8');
  assert.ok(!/\.brand\.on\b/.test(css), '홈에서 달라지는 모양'); assert.ok(!/setProperty\('--brand'/.test(src), '형식마다 달라지는 색');
});
test('보기 탭은 문서 종류마다 쓸 수 있는 단추만 보인다', () => {
  const views = [...html.matchAll(/data-view="([^"]+)"/g)].map((m) => m[1]); // 표에 적은 단추가 모두 있고, 어디에도 안 나오는 단추가 없다
  for (const [k, list] of Object.entries(VIEW)) for (const v of list) assert.ok(v === 'columns' || views.includes(v), `${k} ${v}`);
  for (const v of views) assert.ok(Object.values(VIEW).some((l) => l.includes(v)), v);
  assert.ok(!VIEW.sheet.includes('outline') && !VIEW.text.includes('read') && VIEW.md.includes('read') && VIEW.hwp.includes('ruler') && !VIEW.pdf.includes('ruler'));
  assert.equal(kindOf(null), 'home'); assert.equal(kindOf({ kind: 'text', name: 'a.md' }), 'md'); assert.equal(kindOf({ kind: 'text', name: 'a.txt' }), 'text'); assert.equal(kindOf({ kind: 'media', name: 'a.jpg', arc: { kind: 'picture' } }), 'photo'); assert.equal(kindOf({ kind: 'media', name: 'a.mp4', arc: { kind: 'video' } }), 'media');
  const made = {}, $ = (id) => (made[id] ||= { hidden: false, options: [], textContent: '', querySelectorAll: () => [], querySelector: () => ({}) });
  drawKind($, 'sheet'); assert.ok($('rb-pages').hidden && !$('rb-zoom').hidden && !$('rbt-view').hidden && $('rbt-textedit').hidden);
  drawKind($, 'md'); assert.ok($('rb-pages').hidden && !$('rbt-textedit').hidden); assert.equal($('rb-size-name').textContent, '글자 크기');
  drawKind($, 'archive'); assert.ok(!$('rbt-view').hidden && $('rb-zoom').hidden); drawKind($, 'home'); assert.ok($('rbt-view').hidden && $('rb-zoom').hidden); drawKind($, 'pdf'); assert.ok(!$('rb-pages').hidden && $('rbt-textedit').hidden);
});
test('탭마다 판이 있다', () => {
  for (const [, id] of html.matchAll(/aria-controls="([^"]+)"/g)) assert.ok(panels.some((p) => p[1] === id), id);
});
test('그림이 모두 있다', () => {
  for (const [, n] of [...html.matchAll(/data-icon="([^"]+)"/g), ...fs.readFileSync('src/slides/edit-ui.js', 'utf8').matchAll(/\b(?:big|small|line)\('\w+', '(\w+)'/g)]) assert.ok(fs.existsSync(`src/ui/icons/${n}.svg`), n);
});
test('할 일이 없는 단추가 없다', () => {
  const lost = [...new Set([...html.matchAll(/data-ed="([^"]+)"/g)].map((m) => m[1]))].filter((c) => !src.includes(`'${c}'`) && !new RegExp(`[{,\\s]${c}\\s*[:(]`).test(src) && !/^(align|spell|cell|row|col|table|select)-/.test(c));
  assert.deepEqual(lost, []);
});
test('한 판에 같은 단추가 두 번 나오지 않는다', () => {
  for (const [body, id] of panels) { const c = [...body.matchAll(/data-ed="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(c).size, c.length, id); }
});
