// 화면을 돌리거나 창을 나눠도 바뀌지 않게 창이 아니라 기기의 크기로 정한다(안드로이드의 태블릿 기준 600dp).
export const isTablet = (s = screen) => Math.min(s.width, s.height) >= 600;
