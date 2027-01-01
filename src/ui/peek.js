// 큰 문서를 여는 동안 첫 쪽을 먼저 보인다. 누를 수는 없고, 다 열리면 진짜 화면으로 바뀐다.
/** box: 기다림 화면 안의 빈 칸, over: 문서가 놓일 자리, edge: 쪽의 양옆 여백, a: 여는 중인 문서 */
export function peek(box, over, a, edge = 24) {
  const r = over.getBoundingClientRect(), size = a.pageSize(0); if (!r.width || !size) return;
  const k = Math.min(1.5, (r.width - edge * 2) / size.width), page = document.createElement('div'); page.className = 'page';
  Object.assign(page.style, { width: `${size.width * k}px`, height: `${size.height * k}px` });
  Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  box.replaceChildren(page); box.hidden = false;
  Promise.resolve(a.renderPage(0, page, k * devicePixelRatio)).catch(() => { box.hidden = true; });
}
