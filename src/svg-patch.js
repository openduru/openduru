// 쪽 그림을 통째로 갈아 끼우지 않고 달라진 조각만 바꾼다. 같은 사진의 <image>는 그대로 두어, 다시 읽느라 깜빡이지 않는다.
const photos = (n) => (n.nodeName === 'image' ? [n] : n.nodeType === 1 ? [...n.querySelectorAll('image')] : []);
const nameOf = (n) => photos(n).map((p) => p.getAttribute('href')).join(' ');

function sameLook(a, b) {
  for (const k of a.getAttributeNames()) if (!b.hasAttribute(k)) a.removeAttribute(k);
  for (const { name, value, namespaceURI: ns } of b.attributes) if (a.getAttribute(name) !== value) { if (ns) a.setAttributeNS(ns, name, value); else a.setAttribute(name, value); } // xlink:href·xml:space는 이름 공간까지 같아야 듣는다
}

/** 요소 a를 b와 같게. b의 조각은 a로 옮겨 온다 */
export function patch(a, b) {
  sameLook(a, b);
  const old = [...a.childNodes], now = [...b.childNodes], most = Math.min(old.length, now.length);
  let head = 0, tail = 0;
  while (head < most && old[head].isEqualNode(now[head])) head++;
  while (tail < most - head && old[old.length - 1 - tail].isEqualNode(now[now.length - 1 - tail])) tail++;
  segment(a, old.slice(head, old.length - tail), now.slice(head, now.length - tail), old[old.length - tail] || null);
}

/** old 자리를 now로. 사진이 든 조각은 같은 사진끼리 짝지어 그 자리에서 고치고, 사이의 조각은 바꿔 넣는다 */
function segment(parent, old, now, end) {
  const pairs = new Map(); let from = 0;
  if (old.length === now.length && old.every((n, i) => n.nodeName === now[i].nodeName)) now.forEach((n, i) => { if (n.nodeType === 1 && n.childNodes.length > 1) pairs.set(n, old[i]); });
  const names = old.map(nameOf);
  for (const n of now) {
    if (pairs.has(n)) continue;
    const name = nameOf(n); if (!name) continue;
    for (let i = from; i < old.length; i++) if (names[i] === name && old[i].nodeName === n.nodeName && ![...pairs.values()].includes(old[i])) { pairs.set(n, old[i]); from = i + 1; break; }
  }
  const kept = new Set(pairs.values());
  for (const n of old) if (!kept.has(n)) n.remove();
  let spot = old.find((n) => kept.has(n)) || end;
  for (const n of now) {
    const mine = pairs.get(n);
    if (!mine) { parent.insertBefore(n, spot); continue; }
    if (mine !== spot) parent.insertBefore(mine, spot); else { spot = mine.nextSibling; }
    if (!mine.isEqualNode(n)) patch(mine, n);
  }
}
