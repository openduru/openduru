// 파일 종류 그림: 색 종이 + 상징 + 확장자. 앱 화면과 윈도우 탐색기의 그림(ICO)이 모두 이 코드에서 나온다.
// 글자 모양은 Pretendard Black(SIL OFL)의 윤곽선이다(tools/brand/make.mjs가 kind-glyphs.json을 만든다).
import { mark } from './brand-mark.js';
import GLYPHS from './kind-glyphs.json' with { type: 'json' };
import LIST from '../formats.json' with { type: 'json' };

const COLORS = { hangul: '#2B6CB0', pdf: '#C8323C', word: '#3F51B5', slides: '#D9622B', sheet: '#2E7D4F', archive: '#B7791F', text: '#75685A', photo: '#7A5C99', video: '#4A5568', sound: '#0E7C86' };
const ART = new Map(LIST.groups.flatMap((g) => g.exts.map((e) => [e.ext, { label: (e.art || e.ext).toUpperCase(), color: e.ext === 'hwpx' ? '#1A8FC4' : COLORS[g.id], id: g.id, group: g.title }])));
/** 확장자 → { label 그림에 적는 글, color, group } */
export const kindArt = (ext) => ART.get(String(ext).toLowerCase());
/** 그림이 있는 확장자. 같은 그림을 쓰는 것(jpeg → JPG)은 한 번만 */
export const artExts = () => [...new Map([...ART].map(([ext, a]) => [a.label, a.label.toLowerCase()])).values()];

/** 글을 가운데(512) 놓고 폭 w, 대문자 높이 h에 맞춘다. 짧은 글은 너무 늘이지 않는다 */
function text(t, w, base, h) {
  const all = [...t].reduce((n, c) => n + GLYPHS[c].w, 0), sy = h / GLYPHS.cap, sx = Math.min(w / all, sy * 1.2);
  let x = 512 - all * sx / 2, out = '';
  for (const c of t) { out += `<path transform="translate(${x.toFixed(1)} ${base}) scale(${sx.toFixed(4)} ${(-sy).toFixed(4)})" d="${GLYPHS[c].d}"/>`; x += GLYPHS[c].w * sx; }
  return `<g fill="#fff">${out}</g>`;
}
/** small: 24px보다 작은 자리. 상징을 빼고 확장자를 크게 */
export function kindSvg(ext, small = false) {
  const a = kindArt(ext); if (!a) return '';
  const short = a.label.length < 4;
  const body = small
    ? `<path d="M120 32H700L904 236V320H120Z" fill="${a.color}" opacity=".55"/><rect y="256" width="1024" height="640" rx="110" fill="${a.color}"/>${text(a.label, short ? 880 : 960, 780, 410)}`
    : `<path d="M200 32H640L904 296V904a88 88 0 0 1-88 88H208a88 88 0 0 1-88-88V120a88 88 0 0 1 80-88Z" fill="${a.color}"/><path d="M640 32V208a88 88 0 0 0 88 88H904Z" fill="#fff" opacity=".45"/>`
      + `<g transform="translate(130 70) scale(.56)">${mark('#fff', '#FFD08A')}</g>${text(a.label, short ? 560 : 660, short ? 882 : 850, short ? 232 : 200)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${body}</svg>`;
}
