// 확대·축소와 스크롤의 규칙(휴대폰과 태블릿이 함께 쓴다). 한컴오피스 앱의 움직임에 맞췄다(docs/ANDROID.md).
// - 열면 쪽이 화면 폭에 거의 꽉 차고, 짧은 문서는 화면 가운데에 놓인다
// - 가장 작게 줄이면 쪽 둘레에 바탕이 조금 보인다. 그래도 길이가 화면을 넘는 쪽은 한눈에 다 들어올 때까지 줄어든다. 거기서 딱 멈추고, 튕기지 않는다

const FIT = 0.964, LEAST = 0.86; // 화면 폭에 견준 쪽의 폭: 처음 열 때, 가장 작을 때(한컴 앱의 화면 녹화에서 잰 값)
export const MOST = 5;

const wide = () => innerWidth > innerHeight;
/** 폭에 맞출 때 양옆에 비울 폭. 가로로 들면 쪽이 너무 커지지 않게 더 비운다 */
export const sidePad = (box) => Math.max(14, Math.round(box.clientWidth * (wide() ? 0.1 : 1 - FIT)));
/** 두 손가락으로 줄일 수 있는 가장 작은 배율 */
export const least = (viewer) => { const w = viewer.scrollEl.clientWidth, side = viewer.side, narrow = w > side ? viewer.widthScale * Math.min(1, (w * LEAST) / (w - side)) : viewer.widthScale; return Math.min(narrow, viewer.wholeScale || narrow); };
/** 폭 맞춤에 거의 닿았으면 폭 맞춤으로 본다 */
export const nearFit = (viewer, z) => Math.abs(z / viewer.widthScale - 1) < 0.02;

/**
 * 한 방향으로 옮길 만큼. from~to: 지금 쪽이 놓인 곳, lo~hi: 화면, m: 두 손가락 가운데(여기를 축으로 k배), d: 손가락이 옮겨 간 만큼, pad: 쪽 바깥 여백. snug: 쪽만 들어가면 여백은 셈하지 않고 가운데에 둔다.
 * 화면보다 작으면 가운데에 두고, 크면 여백보다 안쪽으로 끝이 들어오지 않게 한다. 손을 뗀 뒤 브라우저가 놓는 자리와 같아야 튀지 않는다
 */
export function shift({ from, to, lo, hi, m, k, d, pad = [0, 0], snug = false }) {
  if (snug && (to - from) * k <= hi - lo) return (lo + hi) / 2 - (m + ((from + to) / 2 - m) * k);
  const a = m - (m - from) * k - pad[0], b = m + (to - m) * k + pad[1];
  if (b - a <= hi - lo + 1) return (lo + hi - a - b) / 2;
  return Math.min(lo - a, Math.max(hi - b, d));
}

/** 배율을 잠깐 보여 주는 알약 */
export function zoomLabel(box) {
  const el = document.createElement('div'); el.id = 'm-zoom'; el.setAttribute('aria-hidden', 'true'); document.body.append(el);
  let timer = 0;
  return (scale, stay = false) => {
    const r = box.getBoundingClientRect();
    el.textContent = `${Math.round(scale * 100)}%`; el.style.left = `${(r.left + r.right) / 2}px`; el.style.top = `${r.bottom - 56}px`;
    el.classList.add('on'); clearTimeout(timer);
    if (!stay) timer = setTimeout(() => el.classList.remove('on'), 900);
  };
}
