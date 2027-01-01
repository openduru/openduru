// PDF에 적힌 글꼴 이름(ABCDEF+MalgunGothicBold)을 한글 문서에 적을 이름(맑은 고딕, 굵게)으로 바꾼다.
import { KOREAN_NAME } from '../../font-list.js';

const plain = (s) => s.toLowerCase().replace(/[\s_-]+/g, '');
const NAMES = new Map(Object.entries({
  Batang: '바탕', BatangChe: '바탕체', Dotum: '돋움', DotumChe: '돋움체', Gulim: '굴림', GulimChe: '굴림체', Gungsuh: '궁서', GungsuhChe: '궁서체',
  MalgunGothic: '맑은 고딕', MalgunGothicSemilight: '맑은 고딕 Semilight', HCRBatang: '함초롬바탕', HCRDotum: '함초롬돋움', HCRBatangLVT: '함초롬바탕', HCRDotumLVT: '함초롬돋움',
  HaansoftBatang: '한컴바탕', HaansoftDotum: '한컴돋움', NanumGothic: '나눔고딕', NanumMyeongjo: '나눔명조', NanumBarunGothic: '나눔바른고딕', NanumSquare: '나눔스퀘어',
  HYSMyeongJoMedium: 'HY신명조', HYSinMyeongJoMedium: 'HY신명조', HYGoThicMedium: 'HY중고딕', HYGothicExtra: 'HY견고딕', HYHeadLineM: 'HY헤드라인M', H2hdrM: 'HY헤드라인M', H2gtrE: 'HY견고딕', H2gtrM: 'HY중고딕', H2mjsM: 'HY신명조', H2mjrE: 'HY견명조', H2porM: 'HY그래픽M', H2gprM: 'HY그래픽M', H2pmaM: 'HY목각파임B', H2gsrB: 'HY궁서B', H2sa1M: 'HY얕은샘물M', H2tatM: 'HY타자M',
  KoPubBatangMedium: 'KoPub바탕체 Medium', KoPubDotumMedium: 'KoPub돋움체 Medium', ArialMT: 'Arial', TimesNewRomanPSMT: 'Times New Roman', TimesNewRomanPS: 'Times New Roman', CourierNewPSMT: 'Courier New', CourierNewPS: 'Courier New', Helvetica: 'Arial', TimesRoman: 'Times New Roman', Times: 'Times New Roman', Courier: 'Courier New',
  HMKMM: '휴먼명조', HMKMG: '휴먼고딕', HMFMMUEX: '휴먼매직체', HMFMPYUN: '휴먼편지체', HMKMRHD: '휴먼둥근헤드라인', MSungHKLight: '바탕', SymbolMT: 'Symbol', WingdingsRegular: 'Wingdings',
  CambriaMath: 'Cambria Math', SegoeUI: 'Segoe UI', MSMincho: 'MS Mincho', MSGothic: 'MS Gothic', YuMincho: 'Yu Mincho', YuGothic: 'Yu Gothic', SimSun: 'SimSun', NotoSansCJKkr: 'Noto Sans CJK KR', NotoSansKR: 'Noto Sans KR',
}).map(([k, v]) => [plain(k), v]));
for (const [en, ko] of KOREAN_NAME) if (!NAMES.has(plain(en))) NAMES.set(plain(en), ko);

const STYLE = /[-,\s]*(bold|heavy|black|extrabold|semibold|demibold|italic|oblique|bolditalic|boldoblique|regular|normal|roman|book)$/i;

/** 'ABCDEF+MalgunGothicBold' → { name: '맑은 고딕', bold: true, italic: false } */
export function familyOf(raw = '') {
  let s = raw.replace(/^[A-Z]{6}\+/, '').replace(/^\*/, '');
  let bold = false, italic = false;
  const known = () => NAMES.get(plain(s.replace(/,/g, '')));
  for (let k = 0; k < 4 && !known(); k++) {
    const m = STYLE.exec(s) || /(?<=[a-z가-힣])(Bold|BoldItalic|Italic|BoldMT|ItalicMT|BoldItalicMT)$/.exec(s);
    if (!m || m.index === 0) break;
    if (/bold|heavy|black/i.test(m[0])) bold = true;
    if (/italic|oblique/i.test(m[0])) italic = true;
    s = s.slice(0, m.index);
  }
  s = s.replace(/[-,]+$/, '');
  let name = known();
  if (!name) name = /[가-힣]/.test(s) ? s : s.replace(/(PSMT|PS|MT)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ').trim();
  return { name: name || '바탕', bold, italic };
}

/** pdf.js 글꼴 → 글자 자리를 셈하는 데 쓸 값 */
export function fontOf(f) {
  if (!f) return { name: '바탕', bold: false, italic: false, unit: 0.001, vertical: false, type3: false };
  const type3 = !!f.isType3Font, n = type3 ? { name: '', bold: false, italic: false } : familyOf(f.name || f.loadedName || '');
  return { name: n.name, bold: n.bold || !!f.bold || !!f.black, italic: n.italic || !!f.italic, unit: (f.fontMatrix || [0.001])[0] || 0.001, vertical: !!f.vertical, type3, mono: !!f.isMonospace, serif: !!f.isSerifFont };
}
