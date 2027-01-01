// 켤 때: 밝기를 먼저 정하고, 시작 화면이 있고, 반드시 걷힌다. 사진은 닫기 전에 저장한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

const look = (path, saved, dark) => { const root = { dataset: {} }; vm.runInNewContext(read('public/early.js'), { location: { pathname: path }, localStorage: { getItem: (k) => saved[k] ?? null }, matchMedia: () => ({ matches: dark }), document: { documentElement: root } }); return root.dataset.theme; };
test('고른 밝기를 첫 그림부터 쓴다', () => {
  assert.equal(look('/mobile.html', {}, true), 'dark'); assert.equal(look('/mobile', { 'openduru.mobile.look': 'light' }, true), 'light');
  assert.equal(look('/index.html', { 'openduru.settings': '{"theme":"dark"}' }, false), 'dark'); assert.equal(look('/', { 'openduru.settings': '{"theme":"system"}' }, false), 'light'); assert.equal(look('/', { 'openduru.settings': '깨진 글' }, true), 'dark');
});
test('두 화면 모두 시작 화면을 두고 걷는다', () => {
  for (const [html, js] of [['index.html', 'src/main.js'], ['mobile.html', 'src/mobile/main.js']]) {
    const h = read(html); assert.ok(h.indexOf('src="./early.js"') < h.indexOf('</head>') && h.includes('href="/early.css"'), html); assert.ok(!/<style|<script(?![^>]*src=)/.test(h), `${html}: 안에 적은 꾸밈이 있으면 앱에서 style="…"이 모두 막힌다`); assert.match(read(js), /classList\.add\('on'\)/);
  }
});
test('시작 화면은 반드시 걷힌다', () => { const c = read('public/early.css'); assert.ok(c.includes('html:not(.on)::before') && c.includes('od-off 0s 15s forwards')); });
test('돌린 사진은 닫기 전에 저장한다', () => { assert.match(read('src/media/view.js'), /settle = turnNow/); assert.ok(read('src/main.js').split('settle?.()').length > 2); });
test('홈에 다른 이름으로 저장이 있다', () => { assert.match(read('index.html'), /id="btn-saveas"/); assert.match(read('src/main.js'), /\$\('btn-saveas'\)\.onclick = \(\) => exportAs\(true\)/); });
