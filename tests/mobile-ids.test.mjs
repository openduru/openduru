// 휴대폰과 태블릿의 준비 코드가 찾는 자리가 화면에 정말 있는지. 하나라도 없으면 거기서 멈춰 뒤로 가기와 파일 열기까지 안 된다.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');
for (const [code, page] of [['src/mobile/tablet.js', 'index.html'], ['src/mobile/main.js', 'mobile.html']]) {
  const js = read(code), html = read(page);
  const want = new Set([...js.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1])), has = (id) => html.includes(`id="${id}"`) || new RegExp(`(\\.id = |id: |card\\()'${id}'|id="${id}"`).test(js);
  assert.ok(want.size > 5, code); assert.deepEqual([...want].filter((id) => !has(id)), [], `${code}가 찾는 자리가 ${page}에 없다`);
  console.log(`  통과 ${code}: 자리 ${want.size}곳`);
}
