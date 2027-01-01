// 섞어 듣기의 차례. 화면을 모른다.
/** 앞서 섞은 차례(order)를 지금 목록(ids)에 맞춘다: 빠진 것은 빼고, 새것은 아직 듣지 않은 자리에 끼운다. 처음이면 지금 것(now)부터 섞는다 */
export function mixed(order, ids, now, random = Math.random) {
  const left = (order || []).filter((x) => ids.includes(x)), out = left.includes(now) ? left : [now, ...left], from = out.indexOf(now) + 1;
  for (const x of ids) if (!out.includes(x)) out.splice(from + Math.floor(random() * (out.length - from + 1)), 0, x);
  return out;
}
