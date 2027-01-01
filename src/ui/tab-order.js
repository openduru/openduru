// 파일 탭의 차례 바꾸기와 최근 문서의 차례
/** 탭 하나를 옮긴 새 목록. to: 그 탭을 뺀 목록에서 놓을 자리 */
export function movedTo(list, item, to) { const rest = list.filter((x) => x !== item); rest.splice(Math.max(0, Math.min(rest.length, to)), 0, item); return rest; }
/** 탭 줄에 보이는 탭. 홈은 왼쪽 위 앱 단추가 맡으므로 그리지 않고, Ctrl+T로 만든 '새 탭'(blank)은 그린다 */
export const onBar = (t) => t.kind !== 'home' || !!t.blank;
/** '새 탭'에서 파일을 열면 그 자리에 들어간다(브라우저처럼). 이미 열려 있던 탭으로 옮겨 갈 때는 새 탭을 그대로 둔다 */
export function takeBlank(list, from, tab) { return from?.blank && tab !== from && !tab.seen && onBar(tab) ? movedTo(list.filter((x) => x !== from), tab, list.indexOf(from)) : list; }
/** 최근 문서: 고정한 것이 먼저이고, 고정하지 않은 것은 most개까지 */
export function recentOrder(list, most = 12) { return [...list.filter((r) => r.pin), ...list.filter((r) => !r.pin).slice(0, most)]; }

/**
 * 탭을 옆으로 끌어 차례를 바꾼다. 파일 끌어다 놓기와 섞이지 않게 포인터로만 한다. 손가락은 탭 줄을 넘기는 데 쓰므로 뺀다.
 * drop(끈 탭의 처음 자리, 놓은 자리): 보이는 탭끼리의 차례
 */
export function setupTabDrag(list, drop) {
  list.addEventListener('pointerdown', (e) => {
    const tab = e.target.closest('.tab'); if (!tab || e.button || e.pointerType === 'touch' || e.target.closest('.tab-x')) return;
    const from = [...list.children].indexOf(tab), x0 = e.clientX; let on = false;
    const move = (m) => {
      if (!on) { if (Math.abs(m.clientX - x0) < 6) return; on = true; tab.classList.add('dragging'); }
      const others = [...list.children].filter((t) => t !== tab), next = others.find((t) => { const r = t.getBoundingClientRect(); return m.clientX < r.left + r.width / 2; }) || null;
      if (tab.nextElementSibling !== next) list.insertBefore(tab, next);
      const r = list.getBoundingClientRect(); if (m.clientX > r.right - 20) list.scrollLeft += 12; else if (m.clientX < r.left + 20) list.scrollLeft -= 12;
    };
    const end = (u) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); if (!on) return;
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, true); setTimeout(() => removeEventListener('click', eat, true)); // 놓을 때 나는 누름은 탭 고르기가 아니다
      tab.classList.remove('dragging'); drop(from, u.type === 'pointercancel' ? from : [...list.children].indexOf(tab));
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });
}
