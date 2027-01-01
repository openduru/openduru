// 글 속의 숫자 셈. 화면(DOM)을 모른다.

/** 글에서 숫자를 찾는다. 쉼표가 든 수, 소수, 앞에 -나 △가 붙은 음수 */
export function numbersIn(text) {
  const out = [];
  for (const m of String(text).matchAll(/(?<![\d.,])([-−△▲])?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d])/g)) {
    const prev = text[m.index - 1];
    const minus = m[1] && (prev === undefined || /[\s(]/.test(prev)); // 3-5의 -는 빼기 기호로 보지 않는다
    out.push((minus ? -1 : 1) * Number(m[2].replace(/,/g, '') + (m[3] || '')));
  }
  return out;
}

/** 글이 통째로 셈식이면 답, 아니면 null. + - * / × ÷ ^ % 와 괄호 */
export function evaluate(text) {
  const s = String(text).replace(/[=＝]\s*$/, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  if (!/^[\d.+\-*/^%()]+$/.test(s) || !/\d[+\-*/^%)]|\(/.test(s)) return null;
  let i = 0, deep = 0;
  const atom = () => {
    if (s[i] === '(') { if (++deep > 50) throw 0; i++; const v = sum(); if (s[i++] !== ')') throw 0; deep--; return after(v); }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length; return after(Number(m[0]));
  };
  const after = (v) => { while (s[i] === '%') { i++; v /= 100; } return v; };
  const power = () => { const v = atom(); if (s[i] !== '^') return v; i++; return v ** sign(); };
  const sign = () => { let k = 1; while (s[i] === '-' || s[i] === '+') if (s[i++] === '-') k = -k; return k * power(); };
  const mul = () => { let v = sign(); while (s[i] === '*' || s[i] === '/') { const op = s[i++], w = sign(); v = op === '*' ? v * w : v / w; } return v; };
  const sum = () => { let v = mul(); while (s[i] === '+' || s[i] === '-') { const op = s[i++], w = mul(); v = op === '+' ? v + w : v - w; } return v; };
  try { const v = sum(); return i === s.length && Number.isFinite(v) ? tidy(v) : null; } catch { return null; }
}
/** 0.1 + 0.2 같은 끝자리 티끌을 턴다 */
export const tidy = (v) => Number(v.toPrecision(12));

/** 고른 글 → [[이름, 값]] */
export function results(text) {
  const n = numbersIn(text), v = evaluate(text), out = [];
  if (v !== null) out.push(['셈한 답', v]);
  if (n.length > 1) out.push(['합계', n.reduce((a, b) => a + b, 0)], ['평균', n.reduce((a, b) => a + b, 0) / n.length], ['곱', n.reduce((a, b) => a * b, 1)], ['가장 큰 수', Math.max(...n)], ['가장 작은 수', Math.min(...n)], ['개수', n.length]);
  return out.map(([k, x]) => [k, tidy(x)]).filter(([, x]) => Number.isFinite(x));
}
/** 자릿점과 소수 자리를 맞춘 글 */
export function show(v, { comma = true, places = 'auto' } = {}) {
  const d = places === 'auto' ? undefined : Number(places);
  return v.toLocaleString('en-US', { useGrouping: comma, minimumFractionDigits: d, maximumFractionDigits: d ?? 6 });
}
