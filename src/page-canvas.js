import { isMobileApp } from './platform.js';
// 쪽을 그리는 캔버스의 한도. 500%로 키운 A4 한 쪽은 휴대폰에서 1억 7천만 화소(700MB)라, 캔버스가 만들어지지 않아 쪽이 하얗게 비었다. PC도 A3를 배율 300% 모니터에서 키우면 4억 화소라 같았다.
// 한도를 넘는 쪽은 줄여 그려 두고, 뷰어가 화면에 보이는 곳만 또렷하게 덧그린다(viewer.js의 #sharpen).
export const CANVAS = isMobileApp() ? { pixels: 12e6, side: 8000 } : { pixels: 100e6, side: 16000 };
/** w×h(100% px)인 쪽을 k배로 그릴 때 실제로 그릴 배율 */
export const capped = (w, h, k) => Math.min(k, Math.sqrt(CANVAS.pixels / (w * h)), CANVAS.side / Math.max(w, h));
/** 길이를 화면 화소의 수로. 쪽 상자(viewer.js)와 그 안의 캔버스가 같은 셈을 써야 그림이 늘거나 줄지 않아 글자가 또렷하다 */
export const dots = (n) => Math.max(1, Math.ceil(n - 0.01));
/** 화면에 보일 쪽의 캔버스. 비치지 않는 캔버스라야 윈도우가 글자를 화면에 맞춰 또렷하게(ClearType) 그린다. 인쇄와 그림 저장에는 쓰지 않는다: 글자 둘레에 색이 남는다 */
export const onGlass = (canvas) => { canvas.getContext?.('2d', { alpha: false }); return canvas; };
/** 다 쓴 캔버스의 메모리를 바로 돌려준다 */
export const release = (list) => { for (const c of list) if (c) c.width = c.height = 0; };
export const canvasesOf = (el) => [...el.querySelectorAll('canvas')];
