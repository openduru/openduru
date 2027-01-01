// 쪽마다 SVG를 같은 HTML 문서에 넣으므로, 쪽끼리 id(그라데이션·잘라내기 영역)가 겹치면
// 다른 쪽의 정의를 가져다 써서 채우기가 사라지거나 글이 잘린다. 쪽마다 고유한 앞말을 붙인다.
export function scopeSvgIds(svg, prefix) {
  const ids = new Set();
  for (const m of svg.matchAll(/\sid="([^"]+)"/g)) ids.add(m[1]);
  if (!ids.size) return svg;
  const fix = (id) => (ids.has(id) ? prefix + id : id);
  return svg
    .replace(/(\sid=")([^"]+)"/g, (_, a, id) => `${a}${fix(id)}"`)
    .replace(/url\(\s*(['"]?|&apos;|&quot;)#([^)'"&\s]+)\1\s*\)/g, (_, q, id) => `url(${q}#${fix(id)}${q})`)
    .replace(/(href=")#([^"]+)"/g, (_, a, id) => `${a}#${fix(id)}"`);
}
