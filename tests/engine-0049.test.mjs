// 엔진 0049: 끝나지 않는 셈은 정한 시간에 멈추고, 고친 내용은 새 엔진에 남는다. odSpin은 일부러 끝없이 도는 시험용 함수.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init, { HwpDocument, odEngine, odSpin } from '@rhwp/core';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });
const { guard, ready } = await import('../src/engine-guard.js');
await ready(); console.error = () => {};

const blank = (() => { const d = HwpDocument.createEmpty(); d.createBlankDocument(); const b = d.exportHwpx(); d.free(); return b; })();
const openIt = (H, b) => H.openKeepingTracks(b, undefined, 540);
const make = () => { const d = openIt(HwpDocument, blank); guard(d, blank, openIt, {}); return d; };
const limited = (open, rest, f) => { odEngine.limits(open, rest); try { return f(); } finally { odEngine.limits(120_000, 60_000); } };

test('끝나지 않는 셈은 한도에서 멈추고, 고친 글은 남는다', () => {
  const d = make(); d.insertText(0, 0, 0, '남을 글'); const svg = d.renderPageSvg(0), epoch = odEngine.epoch, t = performance.now();
  limited(5000, 300, () => assert.throws(() => odSpin()));
  const took = performance.now() - t;
  assert.ok(took >= 290 && took < 5000, `${took}ms`); assert.equal(odEngine.epoch, epoch + 1);
  assert.equal(d.renderPageSvg(0), svg);
  d.insertText(0, 0, 0, '더 '); assert.match(d.getTextRange(0, 0, 0, 6), /더 남을 글/);
});

test('한도는 부름마다 새로 잰다', () => {
  const d = make(), epoch = odEngine.epoch, until = performance.now() + 900;
  limited(5000, 300, () => { while (performance.now() < until) { d.insertText(0, 0, 0, '가'); d.renderPageSvg(0); } });
  assert.equal(odEngine.epoch, epoch);
});
