// 상징(로고)의 모양. 여기 한곳에만 적는다. 앱 아이콘, 파일 그림, 설치 화면의 그림을 모두 이것으로 만든다(tools/brand/make.mjs).
// 비율이 흐트러지지 않게 좌표를 고치지 않는다. 크기는 겉에서 통째로 늘리고 줄인다(docs/BRAND.md 7절).
export const BRAND = { pine: '#17483B', cream: '#F7F1E3', tangerine: '#FF9F43' };
/** 창 종류마다의 타일 색(docs/BRAND.md 4-6). 문서 창은 솔숲 */
export const WINDOW = { archive: '#8A5A14', media: '#57407F' };
/** 1024 네모 안의 상징. line: 선과 글줄, dot: 끝 점 */
export const mark = (line = BRAND.cream, dot = BRAND.tangerine) => '<g transform="translate(-6 -18)">'
  + `<path fill="none" stroke="${line}" stroke-width="124" stroke-linecap="round" stroke-linejoin="round" d="M664 262H364a118 118 0 0 0-118 118V644a118 118 0 0 0 118 118H604C724 762 802 706 818 604"/>`
  + `<path fill="none" stroke="${line}" stroke-width="84" stroke-linecap="round" d="M416 432H602M416 592H602"/>`
  + `<circle cx="822" cy="574" r="88" fill="${dot}"/></g>`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${body}</svg>`;
/** 앱 아이콘. round가 0이면 꽉 찬 네모(운영체제가 모서리를 깎는 곳) */
export const logoSvg = (round = 230, tile = BRAND.pine) => svg(`<rect width="1024" height="1024"${round ? ` rx="${round}"` : ''} fill="${tile}"/>${mark()}`);
export const markSvg = (line, dot) => svg(mark(line, dot));
