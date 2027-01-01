// 글꼴 이름 칸: 문서에 적힌 원래 이름을 그대로 보여 주고, 이 PC에 없어 다른 글꼴로 그린 이름이면 뒤에 작은 *를 붙인다.
// *에 마우스를 올리면(목록에서는 글쇠로 골라도) 까닭이 나온다(tip.js). 문서 안의 글꼴 이름은 바꾸지 않는다.
// subs: 문서 이름 → 대체 글꼴 이름(font-subst.js의 substituted), missing: 이 PC에 없는 이름들

export const SUBST_TIP = '무료 대체 글꼴로 표시됩니다.';
export const SIMILAR_TIP = '비슷한 글꼴로 표시됩니다.';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 이 이름을 무엇으로 대신 그리는지: { kind: 'subst', with: 'OpenDuru Gothic 02' } | { kind: 'similar' } | null */
export function fontStand(name, { subs = new Map(), missing = [] } = {}) {
  if (subs.has(name)) return { kind: 'subst', with: subs.get(name) };
  if (missing.includes(name)) return { kind: 'similar' };
  return null;
}

/** *의 설명 */
export function fontTip(name, ctx) {
  const s = fontStand(name, ctx);
  return !s ? '' : s.kind === 'subst' ? SUBST_TIP : SIMILAR_TIP;
}

/** 글꼴 이름 칸 HTML: 원래 이름 + (대신 그리면) 위 첨자 *. focusable: 글쇠로 *까지 갈 수 있게(표처럼 줄을 고르지 못하는 곳) */
export function fontLabel(name, ctx, { focusable = false } = {}) {
  const s = fontStand(name, ctx), tip = esc(fontTip(name, ctx));
  // 빈 title은 바깥 단추의 title이 함께 뜨지 않게 한다
  const mark = s ? `<sup class="font-mark ${s.kind}" role="note" data-tip="${tip}" title="" aria-label="${tip}"${focusable ? ' tabindex="0"' : ''}>*</sup>` : '';
  return `<span class="font-label"><span class="font-name">${esc(name)}</span>${mark}</span>`;
}
