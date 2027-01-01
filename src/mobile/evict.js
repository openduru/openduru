// 멀리 지나온 쪽의 그림을 비운다. 뷰어는 한 번 그린 쪽을 계속 들고 있어서, 사진 많은 문서를 끝까지 넘기면
// 휴대폰에서는 화면 프로세스가 메모리 부족으로 꺼진다. 다시 가까이 오면 뷰어가 새로 그린다.
import { canvasesOf, release } from '../page-canvas.js';

export const keepAround = (tablet) => (tablet ? 4 : 2);

/** 지금 쪽에서 around보다 먼 쪽을 비운다. 비운 쪽 수를 돌려준다 */
export function evict(viewer, around) {
  const a = viewer.adapter; if (!a) return 0;
  let n = 0;
  const far = (i) => Math.abs(i - viewer.current) > around && !viewer.visible.has(i);
  for (const i of [...viewer.rendered.keys()]) {
    if (!far(i)) continue;
    const el = viewer.pageEls[i]; if (!el) continue;
    if (el.querySelectorAll) release(canvasesOf(el));
    el.innerHTML = `<div class="ph">${i + 1}쪽</div>`; el.odSvg = null; el.__pdf = null;
    viewer.rendered.delete(i); n++;
  }
  // 엔진이 만든 쪽 그림(글로 된 SVG)도 함께 버린다
  for (const m of [a.svgCache, a.viewCache, a.plainCache, a.printCache]) if (m) for (const i of [...m.keys()]) if (far(i)) m.delete(i);
  return n;
}
