// 화면의 줄 굵기와 쪽 배율: 한 표의 줄이 들쭉날쭉하지 않고, 폭이 바뀌어도 커서와 글이 어긋나지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const thickenThinLines = new Function(`${/^export (function thickenThinLines[\s\S]*?^})/m.exec(fs.readFileSync(new URL('../src/hwp-doc.js', import.meta.url), 'utf8').replace(/\r/g, ''))[1]}; return thickenThinLines;`)();

const width = (svg) => Number(/stroke-width="([\d.]+)"/.exec(svg)[1]);
test('줄의 굵기는 화면 화소로 떨어진다', () => {
  for (const k of [1, 1.25, 1.5, 2.02, 2.9, 3.4, 5]) for (const w of [0.12, 0.48, 0.96, 1.5]) {
    const got = width(thickenThinLines(`<line x1="0" x2="9" y1="1" y2="1" stroke="#000" stroke-width="${w}"/>`, k)) * k;
    if (w * k < 4) assert.ok(Math.abs(got - Math.max(1, Math.round(w * k))) < 1e-4, `${w} × ${k} → ${got}`);
  }
});
test('굵은 줄과 굽은 줄, 없는 줄은 그대로 둔다', () => {
  for (const s of ['<line stroke-width="6"/>', '<path d="M0 0" stroke-width="1.3"/>', '<rect stroke="none" stroke-width="0.4"/>']) assert.equal(thickenThinLines(s, 1), s);
});
test('쪽의 그림은 쪽 상자와 같은 배율로 그린다', () => {
  const v = fs.readFileSync(new URL('../src/viewer.js', import.meta.url), 'utf8');
  assert.match(v, /const s = this\.shown = this\.scale;/); assert.match(v, /rerenderOnZoom \? 1 : this\.shown;/); assert.match(v, /this\.fit && !this\.#swinging\(\)\) this\.#turned\(\)/);
});
