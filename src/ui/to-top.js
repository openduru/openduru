// 문서를 내려 보고 있을 때 오른쪽 아래에 뜨는 '맨 위로' 단추. 굴리는 칸(scroll) 하나에 하나씩 붙인다.
import { icon } from './icons.js';

/** 한 화면 넘게 내렸을 때만 보인다 */
export const showTop = ({ scrollTop, clientHeight, scrollHeight }) => scrollTop > Math.max(200, clientHeight * 0.8) && scrollHeight > clientHeight;
/** 가까우면 미끄러지고, 멀면 바로 간다. 긴 문서를 미끄러져 가면 지나는 쪽을 모두 그리느라 늦다 */
export const glide = ({ scrollTop, clientHeight }, calm = false) => (calm || scrollTop > clientHeight * 4 ? 'auto' : 'smooth');

/** scroll: 굴리는 칸, box: 단추를 놓을 칸(position: relative), open(): 문서를 보고 있는지, still(): 움직임을 끈 설정인지 */
export function setupToTop({ scroll, box, open = () => true, still = () => false }) {
  const b = Object.assign(document.createElement('button'), { type: 'button', id: 'to-top', className: 'to-top', hidden: true, title: '맨 위로 (Ctrl+Home)', innerHTML: icon('top', 22) });
  b.setAttribute('aria-label', '맨 위로'); box.append(b);
  const look = () => { b.hidden = !open() || !showTop(scroll); };
  let soon = 0; scroll.addEventListener('scroll', () => { if (!soon) soon = requestAnimationFrame(() => { soon = 0; look(); }); }, { passive: true });
  b.addEventListener('mousedown', (e) => e.preventDefault()); // 글을 치던 자리는 그대로 둔다
  b.addEventListener('click', () => { scroll.scrollTo({ top: 0, behavior: glide(scroll, still() || matchMedia('(prefers-reduced-motion: reduce)').matches) }); });
  return { look };
}
