// 옛 한글 기호 코드: 한글 옛 판이 유니코드에 없는 기호를 2바이트 완성형(KS X 1001) 코드값 그대로
// 글자 번호로 넣은 것(예: U+A2EE). 이 범위(U+A1A1~U+A2FE, 이 문서들에선 이(彝) 문자가 아님)를
// 완성형 코드로 읽어 같은 기호로 바꾼다. 표준 완성형에 없는 한글 확장 코드는 정품 PDF로 확인한 것만 표에 넣는다.
const HNC_EXTRA = { 0xa2ee: '\u25c6' }; // 에듀넷 등해와 글머리(정품 PDF에서 ◆)
let ksDecoder = null;
export function hncLegacySymbol(code) {
  if (code < 0xa1a1 || code > 0xa2fe || (code & 0xff) < 0xa1 || (code & 0xff) > 0xfe) return null;
  if (HNC_EXTRA[code]) return HNC_EXTRA[code];
  try {
    ksDecoder ??= new TextDecoder('euc-kr', { fatal: true });
    const ch = ksDecoder.decode(new Uint8Array([code >> 8, code & 0xff]));
    return ch && ch.length === 1 ? ch : null;
  } catch { return null; }
}
export function legacySymbols(svg) {
  if (!/[\ua1a1-\ua2fe]/.test(svg)) return svg;
  return svg.replace(/(<text\b[^>]*>)([^<]*)(<\/text>)/g, (all, open, txt, close) => {
    if (!/[\ua1a1-\ua2fe]/.test(txt)) return all;
    return open + txt.replace(/[\ua1a1-\ua2fe]/g, (c) => hncLegacySymbol(c.charCodeAt(0)) ?? c) + close;
  });
}
