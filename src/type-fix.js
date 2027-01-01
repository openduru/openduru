// 치는 대로 바꾸기의 규칙: 내가 정한 짝, 자동 서식. 화면(DOM)도 문서도 모른다.

/** '틀린 말 = 바른 말' 줄들 → [[틀린 말, 바른 말]]. 짝이 아닌 줄은 버린다 */
export function pairs(lines) {
  const out = [], seen = new Set();
  for (const l of Array.isArray(lines) ? lines : []) {
    const m = /^\s*(.+?)\s*(?:=|→)\s*(.+?)\s*$/.exec(String(l));
    if (!m || m[1] === m[2] || seen.has(m[1])) continue;
    seen.add(m[1]); out.push([m[1], m[2]]);
  }
  return out;
}

const SIGNS = [['<->', '↔'], ['->', '→'], ['<-', '←'], ['=>', '⇒'], ['...', '…'], ['(c)', '©'], ['(C)', '©'], ['(r)', '®'], ['(R)', '®'], ['(tm)', '™'], ['(TM)', '™']];

/**
 * 빈칸을 친 바로 뒤의 글(문단 처음부터 커서까지) → 할 일 | null
 * { from, to, text }: 그 자리를 바꾼다. { head: 'Bullet'|'Number', to }: 앞의 to글자를 지우고 글머리를 붙인다
 */
export function typed(before, { mine = [], auto = false } = {}) {
  if (!/\s$/.test(before)) return null;
  const end = before.length - 1, text = before.slice(0, end);
  if (auto && (text === '-' || text === '*')) return { head: 'Bullet', to: 2 };
  if (auto && (text === '1.' || text === '1)')) return { head: 'Number', to: 3 };
  for (const [a, b] of mine) {
    const m = /[.,!?]*$/.exec(text), stop = a.endsWith(m[0]) && m[0] ? text.length : m.index;
    if (!text.slice(0, stop).endsWith(a)) continue;
    const from = stop - a.length;
    if (from && !/[\s"'‘“([{]/.test(text[from - 1])) continue; // 낱말 한가운데는 건드리지 않는다
    return { from, to: stop, text: b };
  }
  if (auto) for (const [a, b] of SIGNS) if (text.endsWith(a) && !text.slice(0, -a.length).endsWith(a[0])) return { from: end - a.length, to: end, text: b };
  return null;
}
