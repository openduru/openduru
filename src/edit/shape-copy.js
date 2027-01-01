// 개체 모양 복사/붙이기: 선·크기·그림자·채우기·그림 효과만 골라 담아 다른 개체에 입힌다
const PARTS = {
  line: /^(border(Color|Width|Attr|OutlineStyle)|line(Alpha|Type|EndShape)|arrow)/, size: /^(width|height)$/, shadow: /^shadow/, fill: /^(fill|gradient)/, effect: /^(effect|brightness|contrast|transparency)$/,
};
/** 개체에 입힐 수 있는 것만. 선에는 채우기가, 그림에는 도형의 채우기가 없다 */
const FITS = { image: ['line', 'size', 'shadow', 'effect'], line: ['line', 'size', 'shadow'], ole: ['size'], group: ['size'] };
const partOf = (k) => Object.keys(PARTS).find((p) => PARTS[p].test(k));
/** want: { line, size, shadow, fill, effect } */
export function takeShape(props, want, kind = '') {
  const can = FITS[kind] || ['line', 'size', 'shadow', 'fill'];
  return Object.fromEntries(Object.entries(props).filter(([k]) => { const p = partOf(k); return p && want[p] && can.includes(p); }));
}
export function giveShape(props, kind = '') {
  const can = FITS[kind] || ['line', 'size', 'shadow', 'fill'];
  return Object.fromEntries(Object.entries(props).filter(([k]) => can.includes(partOf(k)) && !(kind !== 'line' && /^arrow/.test(k))));
}
export async function copyShapeDialog(dialog, W, image) {
  const { group, check } = await import('./hwp-dialog.js');
  const fd = await dialog('개체 모양 복사', `
    ${group('공통 모양 복사', `<div class="hd-line">${check('line', '선 모양', W.line)}${check('size', '개체 크기', W.size)}</div>`)}
    ${group('그리기 모양 복사', `<div class="hd-line">${check('shadow', '그림자', W.shadow)}${check('fill', '채우기', W.fill && !image, image)}</div>`)}
    ${group('그림 모양 복사', check('effect', '그림 효과', W.effect && image, !image))}`, { okLabel: '복사', width: 380 });
  return fd && { line: fd.has('line'), size: fd.has('size'), shadow: fd.has('shadow'), fill: image ? W.fill : fd.has('fill'), effect: image ? fd.has('effect') : W.effect };
}
