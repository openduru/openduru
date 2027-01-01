// 새로 그리는 도형의 처음 모양. 고른 도형의 선과 채우기를 이 PC에 적어 두고, 새 도형을 넣을 때 입힌다.
const KEY = 'openduru.shapeFirst';
const LINE = ['lineType', 'borderColor', 'borderWidth', 'lineAlpha', 'lineEndShape'];
const FILL = ['fillType', 'fillBgColor', 'fillPatColor', 'fillPatType', 'fillAlpha', 'gradientType', 'gradientAngle', 'gradientCenterX', 'gradientCenterY', 'gradientBlur', 'gradientColor1', 'gradientColor2', 'shadowType', 'shadowColor', 'shadowOffsetX', 'shadowOffsetY', 'shadowAlpha'];

export function rememberLook(P, store = localStorage) {
  const v = {};
  for (const k of [...LINE, ...(P.fillType === 'image' ? [] : FILL)]) if (P[k] !== undefined) v[k] = P[k]; // 채운 그림은 그 문서에만 있다
  try { store.setItem(KEY, JSON.stringify(v)); } catch { /* 적지 못하면 그대로 */ }
}
/** 새 도형 type에 입힐 모양. 적어 둔 것이 없으면 null */
export function firstLook(type, store = globalThis.localStorage) {
  let v = null;
  try { v = JSON.parse(store?.getItem(KEY) || 'null'); } catch { return null; }
  if (!v || typeof v !== 'object') return null;
  const open = ['line', 'free', 'curve', 'arc'].includes(type) || type.startsWith('connector');
  const keys = Object.keys(v).filter((k) => LINE.includes(k) || (FILL.includes(k) && !open));
  return keys.length ? Object.fromEntries(keys.map((k) => [k, v[k]])) : null;
}
export function forgetLook(store = localStorage) { try { store.removeItem(KEY); } catch { /* 무시 */ } }
