// 인쇄할 때의 칸 너비와 줄 높이. 엑셀은 화면의 px이 아니라 프린터의 점(600dpi)으로 다시 잡는다.
// 기본 글꼴과 크기를 41가지로 바꿔 가며 정품 엑셀이 만든 PDF의 표 선에서 쟀다.
const DOT = 96 / 600;
/** 글꼴 → [숫자 폭(em), 글꼴 높이(em), 한 줄의 아래 끝에서 글자가 앉는 줄까지(em)] */
const FACE = {
  '맑은 고딕': [0.5517, 1.33, 0.334], 굴림: [0.574, 1.1484, 0.148], 돋움: [0.584, 1.1484, 0.148], 바탕: [0.595, 1.1484, 0.148], 궁서: [0.587, 1.1484, 0.148], 굴림체: [0.5, 1.1484, 0.148], 돋움체: [0.5, 1.1484, 0.148], 바탕체: [0.5, 1.1484, 0.148], 궁서체: [0.5, 1.1484, 0.148],
  calibri: [0.5068, 1.2207, 0.25], arial: [0.5561, 1.1499, 0.212], 'times new roman': [0.5, 1.187, 0.216], tahoma: [0.546, 1.207, 0.207], verdana: [0.6357, 1.2153, 0.21], cambria: [0.5542, 1.1724, 0.222], 나눔고딕: [0.6, 1.15], 함초롬바탕: [0.55, 1.373], 함초롬돋움: [0.55, 1.373],
};
const ALIAS = { 'malgun gothic': '맑은 고딕', gulim: '굴림', dotum: '돋움', batang: '바탕', gungsuh: '궁서', gulimche: '굴림체', dotumche: '돋움체', batangche: '바탕체', nanumgothic: '나눔고딕' };
/** 맑은 고딕의 기본 줄 높이(점). 다른 글꼴처럼 한 가지 셈으로 나오지 않는다 */
const MALGUN = { 8: 102, 9: 114, 10: 124, 11: 139, 12: 149, 14: 172 };

/** 화면에서 잡힌 기본 줄 높이(pt). 화면 배율 100%와 125%에서 다르고, 파일에는 만든 사람의 화면 값이 적힌다 */
const HIGH = {
  96: { '맑은 고딕': { 11: 16.5 }, 굴림: { 11: 13.5 }, 돋움: { 11: 13.5 }, 바탕: { 11: 13.5 }, calibri: { 11: 15 }, arial: { 10: 12.75 } },
  120: {
    '맑은 고딕': { 8: 10.8, 9: 13.2, 10: 15.6, 11: 17.4, 12: 19.2, 14: 21 }, 굴림: { 9: 10.8, 10: 13.2, 11: 14.4, 12: 15.6 }, 돋움: { 9: 10.8, 10: 13.2, 11: 14.4, 12: 15.6 }, 바탕: { 9: 10.8, 10: 13.2, 11: 14.4, 12: 15.6 },
    굴림체: { 10: 13.2, 11: 14.4 }, 돋움체: { 10: 13.2, 11: 14.4 }, 궁서: { 11: 14.4 }, calibri: { 10: 13.8, 11: 14.4, 12: 15.6 }, arial: { 9: 11.4, 10: 13.2, 11: 13.8, 12: 15 }, 'times new roman': { 10: 13.2, 11: 13.8, 12: 15.6 },
    tahoma: { 10: 13.2 }, verdana: { 10: 12.6 }, cambria: { 11: 13.8 }, 나눔고딕: { 10: 13.2, 11: 13.8 }, 함초롬바탕: { 10: 14.4 }, 함초롬돋움: { 10: 14.4 },
  },
};
const keyOf = (font) => { const name = (font || '맑은 고딕').toLowerCase(); return ALIAS[name] || name; };
/** 파일을 만든 화면의 dpi. 줄 높이(pt)가 화소로 떨어지는 배율이 그 배율이다 */
const madeAt = (high) => [96, 120, 144, 168, 192].find((d) => { const px = high * d / 72; return Math.abs(px - Math.round(px)) < 0.02; }) || 96;

/** 글꼴의 한 줄 높이(점). 모르는 글꼴은 0 */
const lineDots = (key, size) => { const face = FACE[key], dots = Math.round(size * 600 / 72); return key === '맑은 고딕' ? MALGUN[size] ?? Math.round(dots * 1.51) : key === 'calibri' && size === 11 ? 121 : face ? Math.floor(face[1] * dots) + 8 : 0; };
/** 한 칸 안에서 줄이 바뀌는 간격(px, 배율 1). 화면과 인쇄가 같다 */
export const lineHigh = (font, size) => lineDots(keyOf(font), size) * DOT || size * 96 / 72 * 1.42;

/** 한 줄의 위 끝에서 글자가 앉는 줄까지(px, 배율 1) */
export const lineSeat = (font, size) => { const high = lineHigh(font, size), low = FACE[keyOf(font)]?.[2]; return low ? high - low * size * 96 / 72 : high * 0.76; };

/** 기본 글꼴과 크기 → { digit: 숫자 하나의 폭(점), row(pt): 줄 높이 → px }. em: 표에 없는 글꼴의 숫자 폭을 재는 함수, high: 시트의 기본 줄 높이(pt) */
export function printSize(font, size, em, high) {
  const key = keyOf(font), face = FACE[key], dots = Math.round(size * 600 / 72);
  const line = lineDots(key, size), grow = line / (HIGH[madeAt(high)]?.[key]?.[size] ?? high), k = grow > 7 && grow < 9.8 ? grow : 600 / 72; // 모든 줄이 기본 글꼴의 한 줄과 같은 비율로 달라진다
  return { digit: Math.round((face?.[0] ?? em()) * dots), row: (pt) => Math.floor(pt * k + 0.11) * DOT };
}
/** 글자 수로 적힌 칸 너비 → px */
export const printWidth = (chars, digit) => Math.round(chars * digit) * DOT;
/** 너비를 적지 않은 칸의 글자 수. 엑셀은 만든 사람의 화면 배율에 따라 조금 다르게 잡는다 */
export function plainChars(font, size, em, base, high) {
  const digit = Math.round((FACE[keyOf(font)]?.[0] ?? em()) * Math.round(size * madeAt(high) / 72));
  return Math.ceil((base * digit + 5) / 8) * 8 / digit;
}
