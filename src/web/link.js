// 웹에서 문서 속 주소를 연다. 여는 주소의 규칙은 앱의 safe_link(src-tauri/src/lib.rs)와 같다: 웹 주소와 전자 우편만.
export function safeLink(url) {
  const rest = /^(?:https?:\/\/|mailto:)(.*)$/is.exec(url)?.[1];
  // eslint-disable-next-line no-control-regex
  return !!rest && !/^[/\\.]/.test(rest) && [...url].length <= 2000 && !/[\s\u0000-\u001f\u007f-\u009f"'<>`^|\\{}]/.test(url);
}
/** 새 탭에서 연다. 열 수 없는 주소면 false */
export function openLink(url) { if (!safeLink(url)) return false; window.open(url, '_blank', 'noopener,noreferrer'); return true; }
