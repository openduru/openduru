// 도구 그림. 그림 하나가 src/ui/icons/<이름>.svg 파일 하나다(규격: docs/ICONS.md).
// 파일만 바꾸면 그림이 바뀐다. 색은 currentColor로 단추 글자색을 따른다.
import { fromApp } from '../i18n/index.js';
import { mediaOf } from '../media/formats.js';
import { kindArt, kindSvg } from './kind-art.js';
const files = import.meta.glob('./icons/*.svg', { query: '?raw', import: 'default', eager: true });
const ICONS = {};
for (const [path, svg] of Object.entries(files)) {
  const name = path.replace(/^.*\//, '').replace(/\.svg$/, '');
  // 겉 <svg ...>의 크기 속성은 버리고 viewBox만 살린다
  const vb = /viewBox="([^"]+)"/.exec(svg)?.[1] || '0 0 24 24';
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const attrs = (/<svg([^>]*)>/.exec(svg)?.[1] || '').replace(/\s(width|height|class|xmlns)="[^"]*"/g, '').replace(/\sviewBox="[^"]*"/, '');
  ICONS[name] = { vb, inner, attrs };
}

export function icon(name, size = 20) {
  const i = ICONS[name];
  if (!i) return '';
  return `<svg class="ic" width="${size}" height="${size}" viewBox="${i.vb}"${i.attrs} aria-hidden="true" focusable="false">${i.inner}</svg>`;
}
/** 파일 종류 그림(kind-art.js). kind: 확장자. small: 탭처럼 24px보다 작은 자리에는 상징을 뺀 그림을 쓴다 */
export function kindIcon(kind, small = false) {
  const k = kind.toLowerCase().replace(/^tar\.(gz|bz2|xz|zst)$/, (_, z) => ({ gz: 'tgz', bz2: 'tbz', xz: 'txz', zst: 'tzst' })[z]), art = kindArt(k), m = mediaOf(`.${k}`);
  const label = fromApp(m ? m.label : art && art.group !== '압축 파일' ? '문서' : '압축 파일');
  return `<span class="tab-kind ${k}" role="img" aria-label="${kind} ${label}" title="${kind}">${(kindSvg(k, small) || icon('archive', small ? 16 : 24)).replace('<svg ', '<svg aria-hidden="true" focusable="false" ')}</span>`;
}

export const iconNames = () => Object.keys(ICONS).sort();

/** data-icon="이름"이 붙은 단추 앞에 그림을 넣는다 */
export function applyIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.querySelector('svg.ic')) continue;
    const big = el.classList.contains('rb-big') || el.classList.contains('home-tool') || el.classList.contains('home-act');
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, big ? 24 : 18));
  }
}
