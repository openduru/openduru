// 웹에서 맨 먼저 도는 곳. 기기를 보고 화면을 고른다: 컴퓨터(index.html), 태블릿(index.html?touch), 휴대폰(mobile.html).
import { isTablet } from '../mobile/boot-rule.js';
/** 손가락이 으뜸인 기기만 태블릿과 휴대폰으로 본다. 화면을 만질 수 있는 노트북은 컴퓨터다 */
export const deviceOf = (coarse, size) => (!coarse ? 'pc' : isTablet(size) ? 'tablet' : 'phone');
export const PAGES = { pc: './', tablet: './?touch', phone: './mobile.html' };
if (typeof document !== 'undefined') {
  const phone = document.body.classList.contains('mobile'), touch = new URLSearchParams(location.search).has('touch'), now = phone ? 'phone' : touch ? 'tablet' : 'pc';
  const want = deviceOf(matchMedia('(pointer: coarse)').matches, screen);
  if (want !== now) location.replace(PAGES[want]);
  else if (phone) import('../mobile/main.js');
  else import('../main.js');
}
