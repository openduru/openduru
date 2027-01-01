/** 아랫메뉴까지 이 창 안에 다 보이는가. 줄 높이는 그려 본 메뉴에서 얻는다 */
export function fits(items, r, w, h) {
  const line = r.height / Math.max(1, items.length), tall = (l) => Math.max(l.length, ...l.map((i) => (i?.[5] ? tall(i[5]) : 0)));
  return tall(items) * line <= h - 8 && r.height <= h - 8 && r.width * (items.some((i) => i?.[5]) ? 1.9 : 1) <= w - 8;
}
