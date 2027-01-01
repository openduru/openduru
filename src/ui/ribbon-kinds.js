// 문서 종류마다 보일 것. 그 종류에서 쓸 수 없는 단추와 묶음은 흐리게 두지 않고 감춘다.
import { isMd } from '../text/names.js';

const SIZE = ['zoomout', 'zoomin', '100'], PAGED = ['color-menu', 'thumbs', 'toc', 'split-menu', 'fullscreen', 'present', ...SIZE, 'page', 'fit', 'columns'];
/** 보기 탭의 단추(data-view). 여기에 없는 종류(홈, 설정, 영상·소리)에는 보기 탭이 없다 */
export const VIEW = {
  hwp: ['outline', 'marks', 'ctrls', 'lines', 'pics', 'memo-menu', 'sound-menu', 'ruler', 'grid', 'guides-menu', 'task-menu', ...PAGED],
  word: PAGED, pdf: PAGED, slides: PAGED,
  sheet: ['fullscreen', ...SIZE],
  text: ['wrap', 'fullscreen', ...SIZE],
  md: ['read', 'write', 'wrap', 'fullscreen', ...SIZE],
  archive: [], photo: [], // 저마다의 묶음(data-only)만 보인다
};
/** 종류마다 달리 부르는 이름 */
const NAMES = { thumbs: { slides: '슬라이드 목록' }, zoomout: { text: '작게', md: '작게' }, zoomin: { text: '크게', md: '크게' } };
const PAGES = ['hwp', 'word', 'pdf', 'slides'];

/** 지금 탭의 종류 */
export const kindOf = (tab) => (!tab ? 'home' : tab.kind === 'text' && isMd(tab.name) ? 'md' : tab.kind === 'media' && tab.arc?.kind === 'picture' ? 'photo' : tab.kind);
export const hasPageNumbers = (kind) => PAGES.includes(kind);
export const nameOf = (view, kind) => NAMES[view]?.[kind] || null;

/** 보기 탭과 홈 탭을 종류에 맞춘다. $: id로 찾기 */
export function drawKind($, kind, tablet = false) {
  const show = tablet ? VIEW[kind]?.filter((v) => v !== 'fullscreen') : VIEW[kind]; // 태블릿은 늘 화면을 다 쓴다
  $('rbt-view').hidden = !show;
  $('rbt-textedit').hidden = kind !== 'text' && kind !== 'md';
  $('rb-pages').hidden = !hasPageNumbers(kind); $('rb-zoom').hidden = !show?.length;
  for (const o of $('sel-zoom').options) if (['fit', 'page'].includes(o.value)) o.hidden = o.disabled = !hasPageNumbers(kind);
  if (!show) return;
  const panel = $('rb-view');
  for (const b of panel.querySelectorAll('[data-view]')) {
    const v = b.dataset.view, name = b.querySelector('span'); b.hidden = !show.includes(v);
    if (name && NAMES[v]) { b.dataset.name ||= name.textContent; name.textContent = nameOf(v, kind) || b.dataset.name; }
  }
  panel.querySelector('.rb-pages').hidden = !show.includes('columns');
  for (const c of panel.querySelectorAll('.rb-col')) c.hidden = [...c.children].every((b) => b.hidden);
  for (const g of panel.querySelectorAll('.rb-group')) g.hidden = g.dataset.only ? g.dataset.only !== kind : [...g.querySelector('.rb-items').children].every((b) => b.hidden);
  $('rb-task-name').textContent = kind === 'hwp' ? '작업 창' : '찾아가기';
  $('rb-size-name').textContent = kind === 'text' || kind === 'md' ? '글자 크기' : '배율';
}
