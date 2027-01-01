// 그림(SVG)으로 그린 쪽의 글을 화면 읽기 프로그램이 줄마다 읽게 한다. 그림에는 글자가 하나씩 떨어져 있어 그대로는 한 글자씩 읽힌다.
/** 글자들 [{ x, y, size, t }] → 줄글. 높이가 비슷하면 한 줄로 보고, 칸이 크게 벌어지면 띄운다 */
export function linesOf(chars) {
  const lines = [];
  for (const c of chars) {
    const l = lines.at(-1), near = l && Math.abs(l.y - c.y) < Math.max(l.size, c.size) * 0.45 && c.x >= l.end - c.size;
    if (!near) { lines.push({ y: c.y, size: c.size, end: c.x + wide(c), t: c.t }); continue; }
    l.t += (c.x - l.end > c.size * 0.22 && !/\s$/.test(l.t) ? ' ' : '') + c.t; l.end = c.x + wide(c);
  }
  return lines.map((l) => l.t.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
const wide = (c) => [...c.t].reduce((n, x) => n + (x.codePointAt(0) > 0x2e7f ? 0.95 : /[WMwm@%]/.test(x) ? 0.88 : /[A-Z]/.test(x) ? 0.74 : 0.55), 0) * c.size;

function charsOf(svg) {
  return [...svg.querySelectorAll('text:not([aria-hidden])')].map((el) => {
    const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)/.exec(el.getAttribute('transform') || ''), n = (k) => parseFloat(el.getAttribute(k)) || 0;
    return { x: n('x') + (m ? +m[1] : 0), y: n('y') + (m ? +m[2] : 0), size: n('font-size') || 13, t: el.textContent };
  }).filter((c) => c.t);
}
/** 쪽에 읽을 글을 넣는다. 그림은 읽기에서 뺀다 */
export function sayPage(el, i) {
  const svg = el.querySelector(':scope > svg'); if (!svg?.querySelector('text')) return;
  const lines = linesOf(charsOf(svg)); svg.setAttribute('aria-hidden', 'true');
  let box = el.querySelector(':scope > .page-say'); if (!box) { box = document.createElement('div'); box.className = 'page-say'; el.append(box); }
  box.replaceChildren(...[`${i + 1}쪽`, ...lines].map((t) => { const p = document.createElement('p'); p.textContent = t; return p; }));
}
