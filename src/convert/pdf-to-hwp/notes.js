// 쪽 아래의 짧은 줄 밑에 번호로 시작하는 글을 각주로 되살린다. 본문에 같은 번호의 위첨자가 있을 때만 각주로 본다.
import { isSpace } from './flow.js';

const small = (c, big) => c.size < big * 0.8;
/** 줄 맨 앞의 각주 번호. 작게 올려 쓴 숫자이거나 '1)' 꼴이다 → { no, used(쓴 글자 수) } | null */
function markOf(l) {
  let k = 0; while (k < l.chars.length && isSpace(l.chars[k].c)) k++;
  const from = k; let t = ''; while (k < l.chars.length && /\d/.test(l.chars[k].c) && t.length < 3) t += l.chars[k++].c;
  if (!t) return null; const paren = l.chars[k]?.c === ')', tiny = l.chars.slice(from, k).every((c) => small(c, l.max));
  if (!paren && !tiny) return null; if (paren) k++;
  while (k < l.chars.length && isSpace(l.chars[k].c)) k++;
  return k < l.chars.length ? { no: Number(t), used: k } : null;
}
/** 본문의 위첨자 번호 → 그 글자들. 앞뒤가 숫자면 다른 수다 */
function refOf(lines, no) {
  const t = String(no);
  for (const l of lines) for (let k = 0; k + t.length <= l.chars.length; k++) {
    const cs = l.chars.slice(k, k + t.length); if (cs.some((c, i) => c.c !== t[i] || !small(c, l.max) || c.y > l.y - l.max * 0.15 || c.note || c.drop)) continue;
    const up = (c) => c && /\d/.test(c.c) && small(c, l.max); if (up(l.chars[k - 1]) || up(l.chars[k + t.length])) continue;
    const next = l.chars[k + t.length]; if (next?.c === ')' && small(next, l.max)) cs.push(next);
    return cs;
  }
  return null;
}

/** pages: [{ h, lines, rules, all(본문과 칸의 줄) }] → 찾은 각주 수. 번호가 1부터 빠짐없이 이어질 때만 바꾼다(아니면 번호가 달라진다) */
export function footnotes(pages) {
  const found = [];
  for (const p of pages) {
    for (const r of [...p.rules].filter((q) => q.x1 - q.x0 > 50 && q.x1 - q.x0 < 240).sort((a, b) => b.y0 - a.y0)) {
      const under = []; for (const l of p.lines.filter((q) => !q.turn && q.y - q.size * 0.5 > r.y0).sort((a, b) => a.y - b.y || a.x0 - b.x0)) if (l.ink0 > r.x0 - 4 && l.ink0 < r.x0 + 45 || under.some((q) => Math.abs(q.y - l.y) < 2 && l.x0 - q.x1 > -1 && l.x0 - q.x1 < l.size * 2)) under.push(l); // 옆 단의 줄은 뺀다
      if (!under.length || !markOf(under[0]) || under[0].ink0 > r.x0 + 40 || under[0].y - r.y0 > under[0].size * 4) continue;
      const list = []; let last = null;
      for (const l of under) { const m = markOf(l), fresh = m && (!list.length || m.no === list[list.length - 1].no + 1); if (last && l.y - last.y > last.max * (fresh ? 6 : 2.2)) break; if (fresh) list.push({ no: m.no, used: m.used, lines: [l] }); else list[list.length - 1].lines.push(l); last = l; }
      const mine = new Set(list.flatMap((n) => n.lines)), text = p.all.filter((l) => !mine.has(l) && l.y < r.y0 + 1);
      for (const n of list) n.ref = refOf(text, n.no);
      const end = last.y; if (p.lines.some((l) => !mine.has(l) && l.y > r.y0 + 2 && l.y < end + 1)) break; // 각주 옆에 본문이 나란하다(단의 한쪽)
      if (list.every((n) => n.ref)) found.push({ p, r, list }); break;
    }
  }
  const all = found.flatMap((f) => f.list); if (!all.length || all.some((n, k) => n.no !== k + 1)) return 0;
  for (const { p, r, list } of found) {
    const mine = new Set(list.flatMap((n) => n.lines)); p.lines = p.lines.filter((l) => !mine.has(l)); p.rules = p.rules.filter((q) => q !== r);
    p.notes = { x0: Math.min(...[...mine].map((l) => l.x0)), x1: Math.max(...[...mine].map((l) => l.x1)), y0: r.y0, y1: Math.max(...[...mine].map((l) => l.y + l.size * 0.14)) };
    for (const n of list) { n.lines[0].chars.splice(0, n.used); const f = n.lines[0].chars[0]; n.lines[0].x0 = n.lines[0].ink0 = f.x; n.ref.forEach((c, k) => { if (k) c.drop = true; else c.note = n; }); }
  }
  return all.length;
}
