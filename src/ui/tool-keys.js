// 도구 모음을 글쇠로 다니기: 화살표는 옆 단추로, Tab은 다음 묶음으로 간다. 고르는 칸과 적는 칸은 화살표를 스스로 쓰므로 Tab으로 들른다.
const CAN = 'button, select, input, [tabindex="0"]';
const seen = (el) => !el.disabled && el.offsetParent !== null;
const isButton = (el) => el.tagName === 'BUTTON';

/** 이어진 단추들에서 now의 옆 자리. 끝에서는 처음으로 돈다. 단추가 아닌 것은 건너뛴다 */
export function stepFrom(all, now, key) {
  const list = all.filter(isButton), at = list.indexOf(now); if (at < 0) return null;
  if (key === 'Home') return list[0];
  if (key === 'End') return list[list.length - 1];
  return list[(at + (key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
}
/** now와 한 묶음인 단추들: 같은 그룹 안에서, 고르는 칸이나 적는 칸을 만날 때까지 이어진 것 */
export function runOf(all, now, groupOf) {
  const at = all.indexOf(now), same = (el) => isButton(el) && groupOf(el) === groupOf(now); let a = at, b = at;
  while (a > 0 && same(all[a - 1])) a--;
  while (b < all.length - 1 && same(all[b + 1])) b++;
  return all.slice(a, b + 1);
}

export function setupToolKeys(root = document, bars = '.rb-panel, .fmt-bar') {
  root.addEventListener('keydown', (e) => {
    const now = e.target, bar = now.closest?.(bars); if (!bar || !isButton(now) || e.ctrlKey || e.altKey || e.metaKey) return;
    const all = [...bar.querySelectorAll(CAN)].filter(seen);
    if (e.key === 'Tab') { // 묶음의 나머지를 잠깐 Tab에서 빼면 브라우저가 다음 묶음으로 옮긴다
      const rest = runOf(all, now, (el) => el.closest('.rb-group')).filter((el) => el !== now).map((el) => [el, el.getAttribute('tabindex')]);
      for (const [el] of rest) el.tabIndex = -1;
      setTimeout(() => { for (const [el, was] of rest) if (was == null) el.removeAttribute('tabindex'); else el.setAttribute('tabindex', was); });
    } else if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key) && !e.shiftKey) {
      const to = stepFrom(all, now, e.key); if (!to) return;
      e.preventDefault(); e.stopPropagation(); to.focus(); to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, true);
}
