// 마크다운 쓰기를 돕는 셈: 글과 고른 자리를 받아 { from, to, ins, sel }(from~to를 ins로 바꾸고 sel을 고른다)를 돌려준다. 화면(DOM)을 모른다.
/** 굵게(**), 기울임(*), 지움(~~). 이미 있으면 뺀다 */
export function wrap(text, a, b, mark) {
  const n = mark.length, sel = text.slice(a, b), more = (at, way) => mark === '*' && text[at + way] === '*'; // **굵게** 안에서 기울임만 볼 때
  if (sel.length >= n * 2 && sel.startsWith(mark) && sel.endsWith(mark) && !(mark === '*' && sel.startsWith('**') && !sel.startsWith('***'))) return { from: a, to: b, ins: sel.slice(n, -n), sel: [a, b - n * 2] };
  if (a >= n && text.slice(a - n, a) === mark && text.slice(b, b + n) === mark && !(more(a - 1, -1) && text[a - 3] !== '*')) return { from: a - n, to: b + n, ins: sel, sel: [a - n, b - n] };
  const lead = /^\s*/.exec(sel)[0].length, core = sel.trim(), from = a + (core ? lead : 0), to = from + core.length;
  return { from, to, ins: mark + core + mark, sel: [from + n, to + n] };
}
const MARK = /^(\s*)(?:(#{1,6}) +|(?:[-*+]|\d{1,9}[.)]) +(?:\[[ xX]\] +)?|(>) ?)?/;
/** 고른 줄들을 제목(h), 글머리표(ul), 번호(ol), 할 일(todo), 인용(quote)으로. 이미 그 모양이면 보통 글로. 제목은 누를 때마다 #, ##, ###, 없음 */
export function lineMark(text, a, b, kind) {
  const from = text.lastIndexOf('\n', a - 1) + 1, stop = b > a && text[b - 1] === '\n' ? b - 1 : b, end = text.indexOf('\n', stop), to = end < 0 ? text.length : end, lines = text.slice(from, to).split('\n');
  const is = { ul: /^\s*[-*+] +(?!\[[ xX]\])/, ol: /^\s*\d{1,9}[.)] +/, todo: /^\s*[-*+] +\[[ xX]\] +/, quote: /^\s*> ?/ }[kind], used = lines.filter((l) => l.trim()), all = !!is && used.length > 0 && used.every((l) => is.test(l));
  const level = kind === 'h' ? (/^\s*(#{1,6}) /.exec(lines[0])?.[1].length || 0) : 0, next = level >= 3 ? 0 : level + 1; let no = 0;
  const out = lines.map((l) => {
    if (!l.trim() && lines.length > 1) return l;
    const m = MARK.exec(l), rest = l.slice(m[0].length); if (all) return m[1] + rest;
    return kind === 'h' ? (next ? `${'#'.repeat(next)} ${rest}` : rest) : `${m[1]}${{ ul: '- ', ol: `${++no}. `, todo: '- [ ] ', quote: '> ' }[kind]}${rest}`;
  });
  const ins = out.join('\n'); return { from, to, ins, sel: lines.length > 1 ? [from, from + ins.length] : [from + ins.length, from + ins.length] };
}
/** 링크. 고른 글이 주소면 주소 자리에 넣는다 */
export function link(text, a, b) {
  const s = text.slice(a, b), url = /^(https?:\/\/|mailto:)\S+$/i.test(s), ins = url ? `[](${s})` : `[${s}](https://)`;
  return { from: a, to: b, ins, sel: url ? [a + 1, a + 1] : s ? [a + s.length + 3, a + ins.length - 1] : [a + 1, a + 1] };
}
/** 목록에서 Enter: 다음 줄에도 같은 표시를 단다. 빈 항목이면 표시를 지운다. 목록이 아니면 null */
export function enter(text, a) {
  const from = text.lastIndexOf('\n', a - 1) + 1, m = /^(\s*)(?:([-*+])|(\d{1,9})([.)]))( +)(\[[ xX]\] +)?/.exec(text.slice(from, a)); if (!m) return null;
  const end = text.indexOf('\n', a), rest = text.slice(from + m[0].length, end < 0 ? text.length : end);
  if (!rest.trim()) return { from, to: a, ins: '', sel: [from, from] };
  const ins = `\n${m[1]}${m[2] || `${Number(m[3]) + 1}${m[4]}`}${m[5]}${m[6] ? '[ ] ' : ''}`; return { from: a, to: a, ins, sel: [a + ins.length, a + ins.length] };
}
