// 글꼴 목록에 넣을 이름. 이 PC에 없어도 오픈두루의 대체 글꼴로 볼 수 있는 한글 글꼴은 늘 고를 수 있게 한다.
// 고르면 화면은 대체 글꼴로 그리지만, 문서에는 한글(한컴오피스)이 쓰는 원래 이름을 적는다. 그래서 그 글꼴이 있는 PC에서는 원래 글꼴로 보인다.
import MAP from './font-subst-map.json' with { type: 'json' };

// 한국 문서에서 흔한 글꼴(문서에 없는 이름도 고를 수 있게)
const COMMON = ['함초롬바탕', '함초롬돋움', '맑은 고딕', '바탕', '돋움', '굴림', '궁서', '한컴바탕', '한컴돋움', '나눔고딕', '나눔명조'];
const korean = (n) => /[가-힣]/.test(n);

/** 대체 글꼴이 있는 한글 이름들 */
export const SUBST_FONTS = Object.keys(MAP).filter(korean);

/** 영문 이름 → 같은 글꼴의 한글 이름(예: HYHeadLine-Medium → HY헤드라인M) */
export const KOREAN_NAME = new Map(Object.entries(MAP).filter(([n]) => !korean(n))
  .map(([n, sub]) => [n, SUBST_FONTS.find((k) => MAP[k] === sub)]).filter(([, k]) => k));

/** 목록에 보일 이름: 문서에 쓴 것, 흔한 것, 대체 글꼴이 있는 것 차례 */
export const listFonts = (docFonts = []) => [...new Set([...docFonts, ...COMMON, ...SUBST_FONTS])];

const plain = (s) => s.toLowerCase().replace(/[\s-]+/g, '');
/** 이름으로 찾기. 영문 이름으로 찾아도 한글 이름이 나온다 */
export function findFonts(names, text) {
  const q = plain(text);
  if (!q) return names;
  const also = new Set([...KOREAN_NAME].filter(([en]) => plain(en).includes(q)).map(([, k]) => k));
  return names.filter((n) => plain(n).includes(q) || also.has(n));
}

/** 설정의 '내 대표 글꼴' 줄들 → [{ name, fonts: 한글·영문·한자·일어·외국어·기호·사용자 }]. 적지 않은 칸은 한글(한글 다음은 영문)의 것 */
export function fontSets(lines) {
  const out = [];
  for (const line of Array.isArray(lines) ? lines : []) {
    const m = /^\s*([^=]{1,40}?)\s*=\s*(.+)$/.exec(line), f = m ? m[2].split(',').map((s) => s.trim().slice(0, 60)) : [];
    if (f[0] && !out.some((s) => s.name === m[1])) out.push({ name: m[1], fonts: [f[0], f[1] || f[0], f[2] || f[0], f[3] || f[0], f[4] || f[1] || f[0], f[5] || f[0], f[6] || f[0]] });
  }
  return out;
}

/** 이 이름을 대신 그릴 대체 글꼴(없으면 null) */
export const substituteOf = (name) => (Object.prototype.hasOwnProperty.call(MAP, name) ? MAP[name] : null);
