// 한글 문서의 암호. HWPX로만 건다: 한글이 HWP에 거는 암호는 방식이 공개되지 않아, 우리가 건 HWP를 한글이 여는지 장담할 수 없다.
const text = (e) => String(e?.message || e);

/** 암호 때문에 못 연 오류면 { needPassword, wrongPassword }를 달아 돌려주고, 아니면 그대로 */
export function passwordError(e) {
  if (e?.odStopped) return new Error('문서를 읽지 못했습니다. 깨진 문서일 수 있습니다.');
  const t = text(e);
  if (/지원하지 않는 암호화 방식/.test(t)) return Object.assign(new Error(`지원하지 않는 암호 방식입니다. 한글에서 암호를 풀거나 HWPX로 저장한 뒤 여십시오.`), { badScheme: true });
  if (/비밀번호가 일치하지 않/.test(t)) return Object.assign(new Error('암호가 맞지 않습니다.'), { needPassword: true, wrongPassword: true });
  if (/비밀번호가 필요/.test(t)) return Object.assign(new Error('암호가 필요한 문서입니다.'), { needPassword: true });
  return e;
}
/** 암호가 있으면 그 암호로, 없으면 그냥 연다. keep이면 변경 기록(넣은 글·지운 글)을 거르지 않고 함께 연다 */
export function unlock(HwpDocument, bytes, password = null, keep = false) {
  try {
    if (keep) return HwpDocument.openKeepingTracks(bytes, password ?? undefined, -new Date().getTimezoneOffset());
    return password == null ? new HwpDocument(bytes) : HwpDocument.openWithPassword(bytes, password);
  } catch (e) { throw passwordError(e); }
}
export function lockState(HwpDocument, bytes) {
  try { new HwpDocument(bytes).free(); return 'open'; } catch (e) { if (passwordError(e).needPassword) return 'locked'; throw e; }
}
/** 암호를 건 HWPX 바이트 */
export const lock = (doc, password) => doc.exportHwpxWithPassword(password);
/** 쓸 수 없는 암호면 까닭, 쓸 수 있으면 ''. 한글은 글쇠를 기억하므로 어느 자판에서나 같은 글자만 받는다 */
export function badPassword(s) {
  if (!s) return '암호를 넣으십시오.';
  if (!/^[\x20-\x7e]+$/.test(s)) return '암호에는 영문자, 숫자, 기호만 쓸 수 있습니다.';
  return s.length > 255 ? '암호는 255글자까지입니다.' : '';
}
