// 저작권 표시(CCL·공공누리)와 문서의 태그·사용자 지정 속성. 화면(DOM)을 모른다. 값은 정품 한글이 저장한 파일과 같다.
const parse = (s) => { try { return JSON.parse(s || 'null'); } catch { return null; } };

const CC = { by: ['by', '저작자표시'], 'by-sa': ['by-sa', '저작자표시-동일조건변경허락'], 'by-nd': ['by-nd', '저작자표시-변경금지'], 'by-nc': ['by-nc', '저작자표시-비영리'], 'by-nc-sa': ['by-nc-sa', '저작자표시-비영리-동일조건변경허락'], 'by-nc-nd': ['by-nc-nd', '저작자표시-비영리-변경금지'] };
const KO = [['by', '출처표시', 'Attribution'], ['nc', '출처표시-상업적이용금지', 'Attribution-NonCommercial'], ['nd', '출처표시-변경금지', 'Attribution-NoDerivatives'], ['all', '출처표시-상업적이용금지-변경금지', 'Attribution-NonCommercial-NoDerivatives']];

/** 고른 조건 → { type, flag, lang, badge(표지 글), name, text, url }. sell: 영리 허용, change: 'yes'|'same'|'no', lang: 'ko'|'en'(공공누리) */
export function license(type, { sell, change, lang = 'ko' }) {
  const flag = (sell ? 0 : 1) | (change === 'no' ? 2 : change === 'same' && type === 'CCL' ? 4 : 0);
  if (type === 'CCL') {
    const [code, name] = CC[`by${sell ? '' : '-nc'}${change === 'no' ? '-nd' : change === 'same' ? '-sa' : ''}`];
    return { type, flag, lang: 6, badge: ['CC', `${code.toUpperCase()} 4.0`], name, url: `http://creativecommons.org/licenses/${code}/4.0/deed.ko`, text: `이 저작물은 크리에이티브 커먼즈 ${name} 4.0 국제 라이선스에 따라 이용하실 수 있습니다.` };
  }
  const [code, name, en] = KO[flag];
  return { type, flag, lang: -1, badge: lang === 'en' ? ['KOGL', `Type ${flag + 1}`] : ['공공누리', `제${flag + 1}유형`], name, url: `http://www.kogl.or.kr/open/info/license_info/${code}.do`,
    text: lang === 'en' ? `This contents is licensed under the Korea Open Government License : ${en}` : `이 저작물은 "공공누리" ${name} 조건에 따라 이용할 수 있습니다.` };
}
/** 문서에 적힌 표시 → license()의 값과 { sell, change }. 없으면 null */
export function licenseOf(doc) {
  const m = parse(doc.getLicenseMark());
  if (!m || (m.type !== 'CCL' && m.type !== 'KOGL')) return null;
  const how = { sell: !(m.flag & 1), change: m.flag & 2 ? 'no' : m.flag & 4 ? 'same' : 'yes' };
  return { ...how, ...license(m.type, how) };
}
export const setLicense = (doc, l) => (l ? doc.setLicenseMark(l.type, l.flag, l.lang) : doc.setLicenseMark('', 0, -1));

// ---------------- 태그·사용자 지정 속성 ----------------
export const FORMATS = ['텍스트+숫자', '날짜', '숫자', '예 또는 아니오'];
/** '#가 나, 다' → ['가', '나', '다'] */
export const tagList = (s) => [...new Set(String(s || '').split(/[\s,#]+/).filter(Boolean))];
/** → { tags: '#가 #나', props: [{ name, format, value }], raw } */
export function docMeta(doc) {
  const raw = parse(doc.getDocumentMeta()) || {};
  return { raw, tags: String(raw.name || ''), props: (Array.isArray(raw.custom) ? raw.custom : []).map((x) => ({ name: String(x.NAME ?? ''), format: String(x.FORMAT || FORMATS[0]), value: String(x.VALUE ?? '') })) };
}
export function setDocMeta(doc, { raw, tags, props }) {
  const { custom, ...rest } = raw, out = { ...rest, name: tagList(tags).map((t) => `#${t}`).join(' ') };
  if (props.length) out.custom = props.map((x) => ({ NAME: x.name, FORMAT: x.format, VALUE: x.value }));
  doc.setDocumentMeta(JSON.stringify(out));
}
/** 형식에 맞는 값이면 그 값, 아니면 null */
export function propValue(format, v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (format === '숫자') return /^[-+]?\d[\d,]*(\.\d+)?$/.test(s) ? s : null;
  if (format === '날짜') return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
  if (format === '예 또는 아니오') return ['예', '아니오'].includes(s) ? s : null;
  return s;
}
