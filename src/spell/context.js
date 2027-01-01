// 큰 모드: 가벼운 검사 결과에 문장 분석기(Kiwi)의 판단을 더한다. 붙여 쓴 말을 문맥으로 띄우고, 소리가 비슷한 말을 문장에 넣어 견준다.
// kiwi는 analyze(글) → { tokens: [{str, tag, position, length}], score }만 있으면 된다.
import { finalOf, isSyl } from './hangul.js';

const ONE = /^(?![안못더잘다꼭또한두세네이그저수것등참꽤늘왜뭐내제네너나온새헌옛갈올할될볼쓸살알둘셋넷]$)[가-힣]$/; // 홀로 설 수 없는 한 글자 토막
const OPEN = /^(NNG|NNP|NNB|NP|NR|VV|VA|VX|MM|MAG|MAJ|IC|XR)/;
// 서로 헷갈리는 말. 한쪽이 나오면 다른 쪽을 문장에 넣어 보고, 훨씬 자연스러울 때만 알린다. [앞말 조건, 이쪽, 저쪽, 까닭]
const pair = (a, b, why, both = true) => (both ? [[a, b, why], [b, a, why]] : [[a, b, why]]);
const PAIRS = [
  ...pair('낳', '낫', '아기나 결과는 ‘낳다’, 병이 없어지거나 더 좋은 것은 ‘낫다’입니다.'), ...pair('낳았', '나았', '아기나 결과는 ‘낳다’, 병이 없어지거나 더 좋은 것은 ‘낫다’입니다.'), ...pair('낳아', '나아', '아기나 결과는 ‘낳다’, 병이 없어지거나 더 좋은 것은 ‘낫다’입니다.'), ...pair('낳은', '나은', '아기나 결과는 ‘낳다’, 병이 없어지거나 더 좋은 것은 ‘낫다’입니다.'),
  ...pair('으로써', '으로서', '자격이나 신분은 ‘-로서’, 수단이나 도구는 ‘-로써’입니다.'), ...pair('로써', '로서', '자격이나 신분은 ‘-로서’, 수단이나 도구는 ‘-로써’입니다.'),
  ...pair('가르쳐', '가리켜', '지식을 알려 주는 것은 ‘가르치다’, 방향을 보이는 것은 ‘가리키다’입니다.'), ...pair('가르치', '가리키', '지식을 알려 주는 것은 ‘가르치다’, 방향을 보이는 것은 ‘가리키다’입니다.'), ...pair('가르쳤', '가리켰', '지식을 알려 주는 것은 ‘가르치다’, 방향을 보이는 것은 ‘가리키다’입니다.'),
  ...pair('잊어버', '잃어버', '기억은 ‘잊다’, 물건이나 길은 ‘잃다’입니다.'), ...pair('잊었', '잃었', '기억은 ‘잊다’, 물건이나 길은 ‘잃다’입니다.'), ...pair('잊은', '잃은', '기억은 ‘잊다’, 물건이나 길은 ‘잃다’입니다.'),
  ...pair('부치', '붙이', '편지나 짐을 보내는 것은 ‘부치다’, 떨어지지 않게 하는 것은 ‘붙이다’입니다.'), ...pair('부쳤', '붙였', '편지나 짐을 보내는 것은 ‘부치다’, 떨어지지 않게 하는 것은 ‘붙이다’입니다.'), ...pair('부쳐', '붙여', '편지나 짐을 보내는 것은 ‘부치다’, 떨어지지 않게 하는 것은 ‘붙이다’입니다.'),
  ...pair('들렸다', '들렀다', '소리는 ‘들리다’, 잠깐 거치는 것은 ‘들르다’입니다.'), ...pair('들려서', '들러서', '소리는 ‘들리다’, 잠깐 거치는 것은 ‘들르다’입니다.'), ...pair('반드시', '반듯이', '꼭은 ‘반드시’, 바르게는 ‘반듯이’입니다.'),
  ...pair('맞춰', '맞혀', '답을 대는 것은 ‘맞히다’, 서로 견주거나 끼우는 것은 ‘맞추다’입니다.'), ...pair('맞췄', '맞혔', '답을 대는 것은 ‘맞히다’, 서로 견주거나 끼우는 것은 ‘맞추다’입니다.'),
  ...pair('시켜', '식혀', '일을 하게 하는 것은 ‘시키다’, 뜨거운 것을 차게 하는 것은 ‘식히다’입니다.'), ...pair('시켰', '식혔', '일을 하게 하는 것은 ‘시키다’, 뜨거운 것을 차게 하는 것은 ‘식히다’입니다.'), ...pair('늘여', '늘려', '길이는 ‘늘이다’, 수나 양은 ‘늘리다’입니다.', false), ...pair('느리게', '늦게', '빠르기는 ‘느리다’, 때는 ‘늦다’입니다.', false),
  ...pair('다르다', '틀리다', '같지 않은 것은 ‘다르다’, 맞지 않는 것은 ‘틀리다’입니다.', false), ...pair('바쳤', '받쳤', '드리는 것은 ‘바치다’, 밑에서 괴는 것은 ‘받치다’입니다.'), ...pair('매고', '메고', '묶는 것은 ‘매다’, 어깨에 걸치는 것은 ‘메다’입니다.'), ...pair('매었', '메었', '묶는 것은 ‘매다’, 어깨에 걸치는 것은 ‘메다’입니다.'), ...pair('세웠', '새웠', '밤을 지내는 것은 ‘새우다’, 서게 하는 것은 ‘세우다’입니다.'), ...pair('세워', '새워', '밤을 지내는 것은 ‘새우다’, 서게 하는 것은 ‘세우다’입니다.'),
  ...pair('있다가', '이따가', '‘조금 뒤에’는 ‘이따가’입니다.'), ...pair('결제', '결재', '돈을 치르는 것은 ‘결제’, 윗사람이 허락하는 것은 ‘결재’입니다.'), ...pair('띠', '띄', '빛깔이나 표정은 ‘띠다’, 사이를 벌리거나 눈에 보이는 것은 ‘띄다’입니다.'), ...pair('짓', '짖', '집이나 글은 ‘짓다’, 개는 ‘짖다’입니다.'), ...pair('빗', '빚', '머리는 ‘빗다’, 만두나 술은 ‘빚다’입니다.'), ...pair('엎', '업', '뒤집는 것은 ‘엎다’, 등에 지는 것은 ‘업다’입니다.'), ...pair('빗', '빛', '머리를 빗는 것은 ‘빗’, 환한 것은 ‘빛’입니다.'),
  ...pair('든지', '던지', '고르는 것은 ‘-든지’, 지난 일은 ‘-던지’입니다.'), ...pair('어떻게', '어떡해', '‘어떻게’는 뒤의 말을 꾸미고, ‘어떡해’는 ‘어떻게 해’가 준 말입니다.'), ...pair('채', '체', '그대로 있는 것은 ‘채’, 꾸미는 것은 ‘체’입니다.'), ...pair('개시', '게시', '시작은 ‘개시’, 내붙이는 것은 ‘게시’입니다.'), ...pair('재고', '제고', '남은 물건은 ‘재고’, 높이는 것은 ‘제고’입니다.'), ...pair('지양', '지향', '하지 않는 것은 ‘지양’, 바라고 나아가는 것은 ‘지향’입니다.'), ...pair('배다', '베다', '스며드는 것은 ‘배다’, 자르는 것은 ‘베다’입니다.'), ...pair('조리', '졸이', '음식을 바짝 끓이는 것은 ‘조리다’, 마음은 ‘졸이다’입니다.', false),
];
const BY = new Map();
for (const p of PAIRS) { const k = p[0].slice(0, 1); if (!BY.has(k)) BY.set(k, []); BY.get(k).push(p); }

export class ContextChecker {
  constructor(checker, kiwi) { this.light = checker; this.kiwi = kiwi; }
  setUser(list) { this.light.setUser(list); }

  check(text, opts = {}) {
    const hits = this.light.check(text, { ...opts, unsure: true });
    if (!/[가-힣]{2}/.test(text) || text.length > 4000) return opts.unsure === false ? hits.filter((h) => h.sure) : hits;
    const on = (k) => opts.kinds?.[k] !== false, extra = [];
    // 문장 단위로 끊어 견준다
    for (const m of text.matchAll(/[^.!?\n]+[.!?]*\s*/g)) {
      const s = m[0], at = m.index;
      if (!/[가-힣]{2}/.test(s)) continue;
      const base = this.kiwi.analyze(s);
      if (on('space')) for (const h of this.#space(s, base.tokens)) extra.push({ ...h, from: h.from + at, to: h.to + at });
      if (on('word')) for (const h of this.#pairs(s, base.score)) extra.push({ ...h, from: h.from + at, to: h.to + at });
      for (const h of hits) if (!h.sure && h.from >= at && h.to <= at + s.length && ['near', 'space.word', 'space.glue', 'std', 'saisiot'].includes(h.rule)) this.#rank(h, s, at, base.score);
    }
    for (const h of extra) { const i = hits.findIndex((x) => x.from < h.to && x.to > h.from); if (i < 0) hits.push(h); else if (h.sure && !hits[i].sure) hits.splice(i, 1, h); }
    return hits.filter((h) => !h.drop && (h.sure || opts.unsure !== false)).sort((a, b) => a.from - b.from);
  }

  /** 의심스러운 제안들을 문장에 넣어 가장 자연스러운 것을 앞에 둔다. 모두 원문보다 어색하면 거둔다 */
  #rank(h, s, at, base) {
    const put = (x) => s.slice(0, h.from - at) + x + s.slice(h.to - at), list = h.alts.map((x) => [x, this.kiwi.analyze(put(x)).score]).sort((a, b) => b[1] - a[1]);
    h.alts = list.map((x) => x[0]);
    const gain = list[0][1] - base;
    if (gain < 0) h.drop = true;
    else if (gain > 9 && h.word.length > 2 && (list.length < 2 || list[0][1] - list[1][1] > 3)) h.sure = true;
    if (h.rule === 'near') h.why = `사전에 없는 말입니다. ‘${h.alts[0]}’${finalOf(h.alts[0].at(-1)) ? '을' : '를'} 잘못 쓴 것 같습니다.`;
  }

  #space(s, tokens) {
    const out = [], an = this.light.an;
    for (const m of s.matchAll(/[가-힣]+/g)) {
      const from = m.index, to = from + m[0].length, e = m[0];
      if (e.length < 3 || /[A-Za-z0-9·ㆍ\-]/.test(s[from - 1] || '') || /[A-Za-z0-9]/.test(s[to] || '')) continue;
      const x = an.get(e);
      if (x && x.score >= 5) continue;
      const cut = [];
      let dep = false, solid = true;
      for (let i = 1; i < tokens.length; i++) {
        const a = tokens[i - 1], b = tokens[i], p = b.position;
        if (p <= from || p >= to || a.position + a.length > p) continue;
        const after = /^(J|E|MAG|MAJ|MM|IC)/.test(a.tag);
        if (!after || !OPEN.test(b.tag) || !isSyl(s[p])) continue;
        if (a.tag === 'EC' && /^(아|어|여|아서|어서)?$/.test(a.str) && /^V/.test(b.tag)) continue; // 도움 풀이씨는 붙여 써도 된다
        if (a.tag === 'EC' && a.str.length === 1 && 'ᄋ'.includes(a.str)) continue;
        if (a.tag === 'ETM' && b.tag === 'NNB') dep = true;
        cut.push(p);
      }
      if (!cut.length) continue;
      const parts = []; let q = from; for (const p of [...cut, to]) { parts.push(s.slice(q, p)); q = p; }
      if (parts.some((p) => ONE.test(p) || /^뿐더러|^야 ?|^(은|는|이|가|을|를)$/.test(p) && !/^(이|야말로)/.test(p))) continue;
      for (const p of parts) { const y = an.get(p); if (!y || y.score < 6 || y.rare) solid = false; }
      if (!solid && !dep) continue;
      out.push({ from, to, word: e, alts: [parts.join(' ')], kind: 'space', sure: solid && !x, why: dep ? '앞말이 꾸미는 말은 띄어 씁니다.' : '낱말과 낱말 사이는 띄어 씁니다.', rule: 'big.space' });
    }
    return out;
  }

  #pairs(s, base) {
    const out = [];
    for (let i = 0; i < s.length; i++) for (const [a, b, why] of BY.get(s[i]) || []) {
      if (!s.startsWith(a, i)) continue;
      let from = i, to = i + a.length;
      while (from > 0 && isSyl(s[from - 1])) from--;
      while (to < s.length && isSyl(s[to])) to++;
      const e = s.slice(from, to), w = s.slice(from, i) + b + s.slice(i + a.length, to), x = this.light.an.get(w);
      if (!x || x.score < 6 || x.rare) continue;
      const gain = this.kiwi.analyze(s.slice(0, from) + w + s.slice(to)).score - base;
      if (gain > 3.5) out.push({ from, to, word: e, alts: [w], kind: 'word', sure: gain > 9, why, rule: 'big.pair', gain });
    }
    return out;
  }
}
