// 개요 목록에서 절을 통째로 옮기는 셈. 화면(DOM)을 모른다
import { at } from './doc-ops.js';
import { reorder } from './text-tools.js';

/** items: [{ sec, para, level }] 문서 차례, k번째 제목이 거느린 문단 [처음, 끝 다음]. 다음 같은(위) 수준 제목 앞까지 */
export function sectionOf(items, k, count) {
  const me = items[k], next = items.find((x, i) => i > k && (x.sec !== me.sec || x.level <= me.level));
  return [me.para, next && next.sec === me.sec ? next.para : count];
}
/** from번째 절을 to번째 제목 앞으로(to가 목록 길이면 그 구역의 맨 끝으로) 옮긴다 → 옮긴 제목의 새 문단 번호. 갈 수 없으면 null */
export function moveSection(ops, items, from, to) {
  const me = items[from], goal = items[to];
  if (!me || (goal && goal.sec !== me.sec)) return null; // 다른 구역으로는 옮기지 않는다
  const p = at({ sec: me.sec, para: 0, off: 0, cell: null }, 0, 0), count = ops.paraCount(p), [s, e] = sectionOf(items, from, count), t = goal ? goal.para : count, n = e - s;
  if (t >= s && t <= e) return null; // 제자리이거나 제 안이다
  const seq = (a, b) => Array.from({ length: b - a }, (_, i) => a + i), first = Math.min(s, t);
  const order = t < s ? [...seq(s, e), ...seq(t, s)] : [...seq(e, t), ...seq(s, e)];
  reorder(ops, at(p, first, 0), order.map((v) => v - first));
  return t < s ? t : t - n;
}
