// 화면에 보이는 앱 이름은 여기 한 곳에서 정한다(docs/BRAND.md 1절). 다른 파일에 이름을 글자로 박지 않는다.
// 기기의 표시 언어가 한국어면 두루두루, 아니면 모두 OpenDuru. 설치 프로그램이 바로 가기 이름을 고르는 기준과 같다.
import { LANG } from './i18n/index.js';

const KO = '두루두루', EN = 'OpenDuru';

export const appName = (lang) => (/^ko(-|$)/i.test(lang || '') ? KO : EN);
export const APP_NAME = appName(LANG);
/** 이름 옆에 붙이는 짧은 소개 */
export const TAGLINE = '오픈소스 파일 오프너';

/** index.html처럼 '두루두루'라고 적어 둔 곳(data-app-name)의 글과 title을 지금 언어의 이름으로 바꾼다 */
export function applyAppName(root = document, name = APP_NAME) {
  if (name === KO) return;
  for (const el of root.querySelectorAll('[data-app-name]')) {
    if (el.title) el.title = el.title.replaceAll(KO, name);
    if (!el.children.length) el.textContent = el.textContent.replaceAll(KO, name);
  }
}
