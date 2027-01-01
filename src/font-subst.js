// 무료 대체 글꼴: 한컴 글꼴이 이 PC에 없을 때, 글자 폭을 정품 한글의 배치에 맞춘 오픈두루 글꼴(SIL OFL 1.1)로 대신 그린다.
// 그래서 줄바꿈·쪽 나눔이 정품과 같아지도록 한다. 글자 모양은 바탕 글꼴(나눔명조·Pretendard·Gothic A1·Noto, FONTLOG.txt)의 것이다.
// - 문서에 적힌 이름(예: 한컴바탕)으로 이 창 안에서만 등록한다(그 이름이 PC에 정말 있으면 등록하지 않는다).
// - 글꼴 파일: public/fonts/subst/*.woff2, 이름 대응표: font-subst-map.json, 라이선스·만든 과정: public/fonts/subst/OFL.txt·FONTLOG.txt
// - 0.2부터 모든 글꼴에 한자가 있다(Noto에서 채움). 함초롬바탕·함초롬돋움 대체(Myeongjo 08·Gothic 09)는 굵게 파일도 있다.
// - 함초롬은 PC에 있으면 그것을 쓰고(이름이 정말 있으면 등록하지 않음), 없을 때만 대체한다. 정품 함초롬은 넣지 않는다.
// - 불러오기: 문서를 열 때 그 문서에 없는 글꼴의 보통 굵기만 받아 등록한다(줄 계산에 폭이 필요해서).
//   굵게 파일이 있는 글꼴은 굵게도 함께 받는다(늦게 받으면 굵은 글자 폭이 처음과 나중에 달라진다). 쓰지 않는 글꼴은 받지 않는다.
import MAP from './font-subst-map.json';
import { substitutedNames, fontInstalled } from './fonts.js';

export const SUBST_MAP = MAP;
/** 문서 글꼴 이름 → 대신 쓴 오픈두루 글꼴 이름 */
export const substituted = new Map();
const files = new Map(); // 오픈두루 글꼴 이름 → Promise<ArrayBuffer>

const fileOf = (name, style = 'Regular') => `fonts/subst/${name.replace(/\s+/g, '')}-${style}.woff2`;
/** 굵게 파일이 따로 있는 대체 글꼴 */
const BOLD = new Set(['OpenDuru Myeongjo 08', 'OpenDuru Gothic 09']);
const boldDone = new Set();
function fetchFont(name, style = 'Regular') {
  const key = `${name}|${style}`;
  if (!files.has(key)) {
    const url = new URL(fileOf(name, style), document.baseURI).href;
    files.set(key, fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
      .catch((e) => { files.delete(key); throw e; }));
  }
  return files.get(key);
}

/** 함께 넣은 글꼴 파일의 내용. 굵은 파일이 없는 글꼴은 보통 굵기를 준다 */
export const fontBytes = (name, bold = false) => fetchFont(name, bold && BOLD.has(name) ? 'Bold' : 'Regular');

/** 대체 글꼴이 있는 이름인지 */
export const hasSubstitute = (family) => Object.prototype.hasOwnProperty.call(MAP, family);

/**
 * 없는 글꼴 이름들 가운데 대체 글꼴이 있는 것을 불러와 문서 이름으로 등록한다. 새로 등록한 이름을 돌려준다.
 * 한 이름이 실패해도 나머지는 계속한다.
 */
/**
 * 엔진이 글꼴 이름 뒤에 붙이는 공통 대체 글꼴 가운데 오픈두루 대체 글꼴이 있는 이름.
 * 대체 글꼴이 없는 글꼴(예: (한)난체C)은 이 목록을 따라 내려가 처음 있는 글꼴로 잰다. 앞서 연 문서가 이 가운데 하나를
 * 등록해 두었는지에 따라 같은 문서의 줄·쪽 나눔이 달라지지 않도록, 그런 글꼴이 있는 문서는 이것들을 늘 함께 불러온다.
 */
const CHAIN_FALLBACKS = ['Haansoft Batang', 'Haansoft Dotum', '한컴바탕', '한컴돋움', 'HCR Batang', '함초롬바탕', 'HCR Dotum', '함초롬돋움'];

export async function loadSubstitutes(missing) {
  const names = [...new Set(missing)];
  if (names.some((n) => !hasSubstitute(n))) {
    for (const f of CHAIN_FALLBACKS) if (!names.includes(f) && hasSubstitute(f) && !fontInstalled(f)) names.push(f);
  }
  const want = names.filter((n) => hasSubstitute(n) && !substituted.has(n));
  const done = [];
  await Promise.all(want.map(async (docName) => {
    const sub = MAP[docName];
    try {
      const buf = await fetchFont(sub);
      const face = new FontFace(docName, buf.slice(0));
      await face.load();
      document.fonts.add(face);
      if (BOLD.has(sub) && !boldDone.has(docName)) {
        // 굵게도 미리 받아 둔다: 주소만 등록하면 엔진이 굵은 글자 폭을 처음 잴 때는 아직 없는 글꼴이라 다른 글꼴 폭으로 재고,
        // 그 사이에 받아진 뒤에는 진짜 폭으로 재서 같은 문서도 열 때마다 줄·쪽 나눔이 달라졌다.
        const bold = new FontFace(docName, (await fetchFont(sub, 'Bold')).slice(0), { weight: 'bold' });
        await bold.load();
        document.fonts.add(bold);
        boldDone.add(docName);
      }
      substituted.set(docName, sub);
      substitutedNames.add(docName);
      done.push(docName);
    } catch (e) { console.warn('대체 글꼴', docName, sub, e); }
  }));
  return done;
}
