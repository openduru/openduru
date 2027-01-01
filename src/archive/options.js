import { APP_NAME } from '../app-name.js';
// 압축 설정의 처음 값과 읽기. 앱 화면과 탐색기 메뉴의 작은 창이 같은 값을 쓴다(localStorage의 openduru.settings).
export const ARCHIVE_BASE = {
  where: 'smart',       // '모두 풀기'가 풀 자리: smart(알아서) · folder(파일 이름 폴더) · here(압축 파일 옆) · ask(물어보기)
  oneFolder: true,      // 안에 폴더가 하나뿐이면 새 폴더를 또 만들지 않는다
  same: 'ask',          // 같은 이름: ask · number · over · skip
  openAfter: true,      // 다 풀면 폴더 열기
  zone: true,           // 인터넷에서 받은 파일이라는 표시를 푼 파일에도 남기기
  programs: true,       // 프로그램 파일도 풀기
  kind: 'zip', level: 'normal', // 새로 압축할 때의 형식과 정도
  skipJunk: true,       // 맥과 윈도우가 저절로 만든 파일 빼기
  skip: [],             // 압축할 때 뺄 이름(별표 가능)
  test: false,          // 압축한 뒤 다시 읽어 보기
  tree: true,           // 왼쪽 폴더 목록 보이기
  menu: true, group: false, unpack: false, // 탐색기 메뉴
  items: null, items07: false, // 메뉴에 보일 것(null = 처음 값), 0.7.0의 항목까지 보고 고른 것인지
};
/** 탐색기 메뉴의 항목(차례는 src-tauri/src/shell/plan.rs의 ITEMS와 같다) → [이름, 보일 글, 처음부터 보이는가, 어디에] */
export const MENU_ITEMS = [
  ['here', '여기에 풀기', true, '압축 파일'], ['folder', '파일 이름 폴더에 풀기', true, '압축 파일'], ['smart', '필요할 때만 새 폴더에 풀기', false, '압축 파일'],
  ['unpack', `${APP_NAME}로 풀기…`, true, '압축 파일'], ['test', '압축 파일 검사', false, '압축 파일'],
  ['zip', 'ZIP으로 압축하기', true, '파일과 폴더'], ['each', '하나씩 따로 압축하기', false, '파일과 폴더'], ['pack', `${APP_NAME}로 압축하기…`, true, '파일과 폴더'],
  ['open', `${APP_NAME}로 열기`, false, '압축 파일'], ['hash', '체크섬 보기', true, '파일'],
  ['play', `${APP_NAME}로 재생`, true, '영상과 음악'], ['add', '재생 목록에 추가', true, '영상과 음악'], ['view', `${APP_NAME}로 열기`, true, '문서'], ['pdf', 'PDF로 변환', true, '문서'],
];
const NEW = ['play', 'add', 'view', 'pdf']; // 0.7.0에 더한 것. 그 전에 고른 목록에는 없으므로 처음 한 번 보탠다
const ONE_OF = { where: ['smart', 'folder', 'here', 'ask'], same: ['ask', 'number', 'over', 'skip'], kind: ['zip', '7z', 'tgz', 'tar'], level: ['store', 'fast', 'normal', 'best'] };

/** 저장된 값에 모르는 것이 있으면 처음 값으로 */
export function archiveOptions(saved) {
  const o = { ...ARCHIVE_BASE };
  for (const [k, base] of Object.entries(ARCHIVE_BASE)) {
    const v = saved?.[k];
    if (ONE_OF[k]) { if (ONE_OF[k].includes(v)) o[k] = v; } else if (k === 'skip' || k === 'items') { if (Array.isArray(v)) o[k] = v.filter((x) => typeof x === 'string'); } else if (typeof v === typeof base) o[k] = v;
  }
  if (o.items && !saved.items07) o.items = [...o.items, ...NEW.filter((x) => !o.items.includes(x))];
  o.items ||= MENU_ITEMS.filter((i) => i[2]).map((i) => i[0]);
  return o;
}
export function readOptions() { try { return archiveOptions(JSON.parse(localStorage.getItem('openduru.settings') || '{}').archive); } catch { return archiveOptions(); } }

/** 뺄 이름인가. '*.tmp', 'node_modules'처럼 적은 것을 자리의 마디마다 맞춰 본다 */
export function skipTest(patterns) {
  const all = patterns.map((p) => p.trim()).filter(Boolean).map((p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i'));
  return (name) => all.length > 0 && name.split('/').some((part) => part && all.some((r) => r.test(part)));
}
