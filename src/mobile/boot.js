// 앱을 켜면 맨 먼저 도는 곳. 태블릿은 PC와 같은 화면(index.html), 휴대폰은 휴대폰 화면(mobile.html)으로.
// 화면을 돌리거나 창을 나눠도 바뀌지 않게 창이 아니라 기기의 크기로 정한다(안드로이드의 태블릿 기준 600dp).
import { isTablet } from './boot-rule.js';
export { isTablet };
if (typeof document === 'undefined') { /* 시험에서 함수만 쓴다 */ } else if (isTablet() && !new URLSearchParams(location.search).has('phone')) location.replace(`./index.html${window.DuruAndroid ? '' : '?touch'}`);
else import('./main.js');
