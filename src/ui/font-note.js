// 없는 글꼴 안내: 문서를 열 때는 띄우지 않고, 쪽이 달라질 수 있는 인쇄·PDF 변환 창에서만 한 줄로 알린다.
import { icon } from './icons.js';
import { isTouch } from '../platform.js';
import './font-note.css';

const HAMCHOROM = /^(함초롬(바탕|돋움)|HCR (Batang|Dotum))/i;
// 함초롬은 한컴이 누구나 무료로 쓰게 공개한 글꼴이지만 앱에 넣어 나눠 줄 수는 없다(상업적 배포 금지 조건). 공식 다운로드 센터로 안내만 한다.
// 다운로드 → 글꼴 → 함초롬체. 2026-12-20 한컴 사이트에서 확인.
export const HAMCHOROM_URL = 'https://www.hancom.com/support/downloadCenter/download';
export const needsHamchorom = (names) => names.some((n) => HAMCHOROM.test(n));
/** names: 없는 글꼴. show: '글꼴 확인'을 누르면 할 일. 없으면 null */
export function fontNote(names, show) {
  if (!names.length) return null;
  const p = document.createElement('p'); p.className = 'font-note'; p.setAttribute('role', 'status');
  p.innerHTML = `${icon('info', 16)}<span>${isTouch() ? `이 기기에 없는 글꼴 ${names.length}개` : `이 PC에 없는 글꼴 ${names.length}개`}</span><button type="button" class="link" data-show>글꼴 확인</button>${needsHamchorom(names) ? `<a class="link" href="${HAMCHOROM_URL}" target="_blank" rel="noopener">함초롬 글꼴 받기</a>` : ''}`;
  p.querySelector('[data-show]').onclick = show;
  return p;
}
