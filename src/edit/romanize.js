// 한글을 로마자로(국어의 로마자 표기법). 화면(DOM)을 모른다.
// 소리 나는 대로 적되 된소리되기는 적지 않고, 이름과 행정 구역 단위는 붙임표 앞뒤의 소리 변화를 적지 않는다.
const CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const C = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', J = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const PAIR = { ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ' };
/** 받침 소리 일곱 가지 */
const STOP = { ㄱ: 'ㄱ', ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㄳ: 'ㄱ', ㄺ: 'ㄱ', ㄴ: 'ㄴ', ㄵ: 'ㄴ', ㄶ: 'ㄴ', ㄷ: 'ㄷ', ㅅ: 'ㄷ', ㅆ: 'ㄷ', ㅈ: 'ㄷ', ㅊ: 'ㄷ', ㅌ: 'ㄷ', ㅎ: 'ㄷ', ㄹ: 'ㄹ', ㄼ: 'ㄹ', ㄽ: 'ㄹ', ㄾ: 'ㄹ', ㅀ: 'ㄹ', ㅁ: 'ㅁ', ㄻ: 'ㅁ', ㅂ: 'ㅂ', ㅍ: 'ㅂ', ㅄ: 'ㅂ', ㄿ: 'ㅂ', ㅇ: 'ㅇ', '': '' };
const END = { ㄱ: 'k', ㄴ: 'n', ㄷ: 't', ㄹ: 'l', ㅁ: 'm', ㅂ: 'p', ㅇ: 'ng', '': '' };
const HARD = { ㄱ: 'ㅋ', ㄷ: 'ㅌ', ㅂ: 'ㅍ', ㅈ: 'ㅊ' };
const split = (ch) => { const n = ch.charCodeAt(0) - 0xac00; return { c: C[Math.floor(n / 588)], v: Math.floor((n % 588) / 28), j: J[n % 28] }; };

/** ㄴ과 ㄹ이 만나 ㄴㄴ으로 읽는 낱말(표준 발음법 20항) */
const NN = /(신문로|의견란|임진란|생산량|결단력|공권력|동원령|상견례|횡단로|이원론|입원료|구근류)/g;
/** 이어진 한글 한 도막 → 로마자(소문자) */
function word(text) {
  const s = [...text].map(split), nn = new Set([...text.matchAll(NN)].flatMap((m) => [...m[0]].map((_, i) => m.index + i)));
  for (let i = 0; i < s.length; i++) {
    const a = s[i], b = s[i + 1];
    if (!b) { a.j = STOP[a.j]; break; }
    if (a.j === '') continue;
    const [p, q] = PAIR[a.j] ? [...PAIR[a.j]] : ['', a.j];
    if (b.c === 'ㅇ') { // 이어 읽기, 구개음화
      if (a.j === 'ㅇ') continue;
      if (b.v === 20 && (q === 'ㄷ' || q === 'ㅌ')) { b.c = q === 'ㄷ' ? 'ㅈ' : 'ㅊ'; a.j = p; continue; }
      if (q === 'ㅎ') { if (p) { b.c = p; a.j = ''; } else a.j = ''; continue; }
      b.c = q; a.j = p; continue;
    }
    if (q === 'ㅎ') { // 좋고 → jo-ko, 놓는 → non-neun
      if (HARD[b.c]) { b.c = HARD[b.c]; a.j = p; } else if (b.c === 'ㅅ') a.j = p; else if (b.c === 'ㄴ') a.j = p || 'ㄴ'; else a.j = p || 'ㄷ';
      if (a.j === '' ) continue;
    }
    if (b.c === 'ㅎ' && b.v === 20 && STOP[a.j] === 'ㄷ' && (q === 'ㄷ' || q === 'ㅌ')) { b.c = 'ㅊ'; a.j = p; continue; } // 굳히다
    if (b.c === 'ㅎ' && q === 'ㅈ') { b.c = 'ㅊ'; a.j = p; continue; } // 맞히다
    if (b.c === 'ㅎ' && ((b.v === 20 && !'ㅇㄱㅂ'.includes(b.j || '-')) || (b.v === 6 && (b.j === '' || b.j === 'ㅆ'))) && HARD[STOP[a.j]]) { b.c = HARD[STOP[a.j]]; a.j = p ? STOP[p] : ''; continue; } // 잡혀(풀이말의 '히')
    let e = STOP[a.j];
    if ((a.j === 'ㄺ') && b.c === 'ㄱ') e = 'ㄹ';
    if (b.c === 'ㄹ') { if (e === 'ㄴ' && nn.has(i) && nn.has(i + 1)) b.c = 'ㄴ'; else if (e === 'ㄴ') e = 'ㄹ'; else if (e !== 'ㄹ' && e !== '') b.c = 'ㄴ'; } // 신라, 종로·왕십리
    if (b.c === 'ㄴ' || b.c === 'ㅁ') { if (e === 'ㄹ' && b.c === 'ㄴ') b.c = 'ㄹ'; else e = { ㄱ: 'ㅇ', ㄷ: 'ㄴ', ㅂ: 'ㅁ' }[e] || e; } // 별내, 백마
    a.j = e;
  }
  let out = '';
  s.forEach((x, i) => {
    let c = CHO[C.indexOf(x.c)];
    if (x.c === 'ㄹ' && s[i - 1]?.j === 'ㄹ') c = 'l'; // ㄹㄹ은 ll
    out += c + JUNG[x.v] + END[x.j];
  });
  return out;
}
const up = (t) => t.replace(/^./, (c) => c.toUpperCase());
const TWO = ['남궁', '황보', '제갈', '사공', '선우', '서문', '독고', '동방'], UNIT = /(특별자치도|특별자치시|특별시|광역시|도|시|군|구|읍|면|리|동|가)$/;
/** 많이 쓰는 성의 적기(널리 굳은 것) */
export const SURNAMES = { 김: 'Kim', 이: 'Lee', 박: 'Park', 최: 'Choi', 정: 'Jung', 조: 'Cho', 강: 'Kang', 윤: 'Yoon', 임: 'Lim', 오: 'Oh', 신: 'Shin', 유: 'Yoo', 우: 'Woo', 문: 'Moon', 노: 'Noh', 구: 'Koo', 권: 'Kwon' };
/** kind: 'word' 보통 글, 'name' 사람 이름, 'place' 주소·행정 구역. opts: { caps: 첫 글자 크게, hyphen: 이름 음절 사이 붙임표, usual: 굳은 성 적기 } */
export function romanize(text, kind = 'word', { caps = false, hyphen = false, usual = false } = {}) {
  const parts = (t, fn) => String(t).replace(/[가-힣]+/g, fn);
  if (kind === 'name') return parts(text, (t) => {
    const n = t.length > 2 && TWO.includes(t.slice(0, 2)) ? 2 : 1, sur = t.slice(0, n), given = [...t.slice(n)].map(word); // 이름 안의 소리 변화는 적지 않는다
    return [usual && SURNAMES[sur] ? SURNAMES[sur] : up(word(sur)), up(given.join(hyphen ? '-' : ''))].filter(Boolean).join(' ');
  });
  if (kind === 'place') return parts(String(text).replace(/([가-힣])(\d+)(동|가|리)(?![가-힣])/g, (_, a, n, u) => `${a} ${n}-${word(u)}`), (t) => {
    const m = t.length > 1 && UNIT.exec(t);
    if (!m || m.index === 0) return up(word(t));
    return `${up(word(t.slice(0, m.index)))}-${word(m[1])}`;
  });
  const out = parts(text, word);
  return caps ? out.replace(/(^|[\s"'(])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : out;
}
/** 내가 정한 적기를 먼저 쓴다. mine: [[한글, 적기]]. 긴 말부터 맞춘다 */
export function romanizeWith(mine, text, kind, opts) {
  const list = [...mine].sort((a, b) => b[0].length - a[0].length);
  let out = '', rest = String(text);
  while (rest) {
    let hit = null, at = rest.length;
    for (const m of list) { const i = rest.indexOf(m[0]); if (i >= 0 && i < at) { at = i; hit = m; } }
    if (at) out += romanize(rest.slice(0, at), kind, opts);
    if (!hit) break;
    out += hit[1]; rest = rest.slice(at + hit[0].length);
  }
  return out;
}
/** 외래어를 틀리게 적은 것 → 바른 적기. table: [[틀린 것, 바른 것]] → [{ from, to }] */
export function loanwords(text, table) {
  const out = [];
  for (const [a, b] of table) if (text.includes(a) && !(b.includes(a) && text.includes(b))) out.push({ from: a, to: b });
  return out;
}
