// 파일 앞머리로 무엇이 들었는지 알아보기(엔진에 넘기기 전).

/**
 * 확장자는 HWP·HWPX인데 속은 웹 페이지(내려받기 실패로 저장된 오류 화면 등)인 파일을 알아본다.
 * 엔진의 "알 수 없는 파일 형식" 대신 무엇이 들었는지 알려 주려고. 문서이면 null.
 */
export function notADocument(bytes) {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 512)).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) {
    const title = new TextDecoder().decode(bytes.subarray(0, 4096)).match(/<title>\s*([^<]{1,80})/i)?.[1]?.trim();
    return `이 파일은 한글 문서가 아니라 웹 페이지예요${title ? `(제목: ${title})` : ''}. 내려받기가 잘못돼 오류 화면이 저장된 것 같아요. 문서를 다시 내려받아 주세요.`;
  }
  return null;
}
