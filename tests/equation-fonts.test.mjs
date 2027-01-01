// 한컴 수식 글꼴이 없는 PC: 수식의 사설 글자 번호를 원래 글자로 푼다.
import assert from 'node:assert/strict';
import { decodeEquationGlyphs, equationFallback } from '../src/equation-fonts.js';

assert.deepEqual(decodeEquationGlyphs('\ue034\ue03d\ue03d'), { text: '100', italic: false });
assert.deepEqual(decodeEquationGlyphs('\ue0f7'), { text: 's', italic: true });
assert.equal(decodeEquationGlyphs('×'), null, '보통 글자는 그대로');
const svg = '<svg><text x="0" y="0" font-size="10" font-family="HyhwpEQ">\ue034\ue03d\ue03d</text>'
  + '<text x="1" font-family="HyhwpEQ">\ue0e5</text><text font-family="&apos;바탕&apos;">가</text></svg>';
const out = equationFallback(svg, () => false);
assert.match(out, />100<\/text>/);
assert.match(out, /font-style="italic">a<\/text>/);
assert.match(out, /Cambria Math/);
assert.match(out, />가<\/text>/, '수식 아닌 글은 그대로');
assert.equal(equationFallback(svg, () => true), svg, '글꼴이 있으면 그대로');
console.log('수식 글꼴 대체 시험 통과');
