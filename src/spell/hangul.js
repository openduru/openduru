// 한글 음절을 초성·가운뎃소리·받침으로 나누고 다시 묶는다. 받침은 'ㄴ'처럼 자모 글자로 적는다('' = 없음).
export const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
export const JUNG = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];
export const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
const BASE = 0xac00, LAST = 0xd7a3;
export const isSyl = (c) => c >= '가' && c <= '힣';
export const isHangul = (s) => /^[가-힣]+$/.test(s);
export function split(c) {
  const n = c.charCodeAt(0) - BASE;
  return n < 0 || n > LAST - BASE ? null : [CHO[(n / 588) | 0], JUNG[((n % 588) / 28) | 0], JONG[n % 28]];
}
export const join = (cho, jung, jong = '') => String.fromCharCode(BASE + CHO.indexOf(cho) * 588 + JUNG.indexOf(jung) * 28 + JONG.indexOf(jong));
export const finalOf = (c) => { const n = c.charCodeAt(0) - BASE; return n < 0 || n > LAST - BASE ? '' : JONG[n % 28]; };
export const vowelOf = (c) => split(c)?.[1] ?? '';
/** 받침을 바꾼 음절 */
export function withFinal(c, jong) { const n = c.charCodeAt(0) - BASE; return n < 0 || n > LAST - BASE ? c : String.fromCharCode(BASE + n - (n % 28) + JONG.indexOf(jong)); }
export const setLast = (s, c) => s.slice(0, -1) + c;
/** 받침이 ㄹ이거나 없는가('로'가 붙는 자리) */
export const openOrL = (c) => { const f = finalOf(c); return !f || f === 'ㄹ'; };
