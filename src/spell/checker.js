// 맞춤법 검사. 문단 하나의 글을 받아 고칠 곳을 돌려준다. 화면도 인터넷도 모른다.
// 결과: { from, to, word, alts: [바꿀 말…], kind, sure, why, rule }  kind: space spell word loan punct repeat refine
import { Analyzer } from './analyze.js';
import { Dict, F } from './dict.js';
import { finalOf, isSyl, join, split, withFinal } from './hangul.js';
import { ADVERB, CONTEXT, DOE, LOAN, NOUN } from './rules/tables.js';
import { ENDINGS, SPACING } from './rules/patterns.js';
import { SOUND, SOUNDS } from './rules/sound.js';
import { APART, EXTRA, GRAMMAR, JOIN, MORE, REFINE, SURNAME } from './rules/more.js';

export const KINDS = { space: '띄어쓰기', spell: '틀린 표기', word: '헷갈리는 말', punct: '문장 부호', loan: '외래어 표기', repeat: '겹친 낱말', refine: '다듬은 말' };
const SKIP = /https?:\/\/[^\s<>\"']+|www\.[^\s<>\"']+|[\w.+-]+@[\w가-힣-]+(?:\.[\w가-힣-]+)+|(?<!\w)[#@][\w가-힣]+/g;
const right = (w) => `‘${w}’${finalOf(w.trimEnd().at(-1)) ? '이' : '가'} 맞는 표기입니다.`;
const quote = (s) => s.replace(/'([^']*)'/g, '‘$1’');

// 표를 한데 모은다: 첫 두 글자 → 규칙들
const WORDS = new Map();
const put = (id, kind, sure, list) => list.forEach(([a, b, o = {}], i) => { const k = a.slice(0, 2), r = { id: `${id}.${i + 1}`, a, b, kind, sure: o.sure ?? sure, head: !!o.head, keep: o.keep || [], unless: o.unless || [], why: o.why ? quote(o.why) : right(b) }; if (!WORDS.has(k)) WORDS.set(k, []); WORDS.get(k).push(r); });
put('more', 'spell', true, MORE);
put('snd', 'spell', true, SOUND.filter(([a]) => !MORE.some((m) => m[0] === a)));
for (const [id, kind, sure, t] of [['doe', 'spell', true, DOE], ['adv', 'spell', true, ADVERB], ['noun', 'spell', true, NOUN], ['loan', 'loan', false, LOAN], ['ctx', 'word', false, CONTEXT]]) put(id, kind, sure, t.filter(([a]) => !MORE.some((m) => m[0] === a)));
put('join', 'space', true, JOIN.map(([a, b, s]) => [a, b, { head: 1, sure: !!s, why: `한 낱말이라 붙여 씁니다. (${b})` }]));
put('apart', 'space', true, APART.map(([a, b, s = 1]) => [a, b, { head: 1, sure: !!s, why: `낱말이 다르니 띄어 씁니다. (${b})` }]));
const REFINES = new Map(REFINE.map((l) => { const i = l.indexOf(' '); return [l.slice(0, i), l.slice(i + 1)]; }).filter(([a]) => a.length > 1));
const PATTERNS = [...GRAMMAR, ...SOUNDS, ...ENDINGS, ...SPACING].map((r) => ({ ...r, why: quote(r.why), kind: r.cat, sure: r.sure !== false }));

const covered = (t, s, e, w) => { for (let i = Math.max(0, e - w.length); i <= s; i++) if (t.startsWith(w, i) && !(i && isSyl(t[i - 1]))) return true; return false; };
const touches = (t, s, e, w) => { const i = t.indexOf(w, Math.max(0, s - w.length + 1)); return i >= 0 && i < e; };

// 비슷한 소리·글쇠: [바꾸기 전, 바꾼 뒤, 멀기]
const VOWEL = { ㅐ: 'ㅔㅒ', ㅔ: 'ㅐㅖ', ㅒ: 'ㅖㅐ', ㅖ: 'ㅔㅒ', ㅚ: 'ㅙㅞ', ㅙ: 'ㅚㅞ', ㅞ: 'ㅙㅚ', ㅢ: 'ㅣㅔㅡ', ㅣ: 'ㅢㅟ', ㅓ: 'ㅕㅗ', ㅕ: 'ㅓㅑ', ㅏ: 'ㅑㅓ', ㅑ: 'ㅏ', ㅗ: 'ㅛㅜ', ㅛ: 'ㅗ', ㅜ: 'ㅠㅡㅗ', ㅠ: 'ㅜ', ㅡ: 'ㅜ', ㅟ: 'ㅣ', ㅝ: 'ㅓ', ㅘ: 'ㅏ' };
const FINAL = { ㅅ: ['ㅆ', 'ㄷ', 'ㅈ', 'ㅊ', 'ㅌ', ''], ㅆ: ['ㅅ', ''], ㄷ: ['ㅅ', 'ㅌ', 'ㅈ'], ㅌ: ['ㄷ', 'ㅅ', 'ㅊ'], ㅈ: ['ㅊ', 'ㅅ', 'ㄷ'], ㅊ: ['ㅈ', 'ㅅ', 'ㅌ'], ㄱ: ['ㄲ', 'ㅋ', 'ㄳ', ''], ㄲ: ['ㄱ'], ㅋ: ['ㄱ'], ㄴ: ['ㄶ', 'ㄵ', 'ㅇ', ''], ㄶ: ['ㄴ'], ㅀ: ['ㄹ'], ㄹ: ['ㅀ', 'ㄺ', 'ㄼ', ''], ㅂ: ['ㅍ', 'ㅄ', ''], ㅍ: ['ㅂ'], ㅄ: ['ㅂ'], ㅁ: ['ㄻ', 'ㅂ', ''], ㄻ: ['ㅁ'], ㄺ: ['ㄱ', 'ㄹ'], ㄼ: ['ㄹ', 'ㅂ'], ㅇ: ['ㄴ', ''], ㅎ: ['', 'ㅅ', 'ㅊ'], '': ['ㅅ', 'ㄴ', 'ㅎ', 'ㅆ', 'ㄹ'] };
const ONSET = { ㄱ: 'ㄲㅋ', ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㄷ: 'ㄸㅌ', ㄸ: 'ㄷ', ㅌ: 'ㄷ', ㅂ: 'ㅃㅍ', ㅃ: 'ㅂ', ㅍ: 'ㅂ', ㅅ: 'ㅆ', ㅆ: 'ㅅ', ㅈ: 'ㅉㅊ', ㅉ: 'ㅈ', ㅊ: 'ㅈ' };
const NEAR = new Set(['ㅐㅔ', 'ㅔㅐ', 'ㅒㅖ', 'ㅖㅒ', 'ㅖㅔ', 'ㅔㅖ', 'ㅚㅙ', 'ㅙㅚ', 'ㅞㅙ', 'ㅙㅞ', 'ㅚㅞ', 'ㅞㅚ', 'ㅢㅣ']);

// 띄어 써야 할 매인이름씨. 앞말이 -ㄴ/-ㄹ/-는/-던 꼴일 때
const DEP = /^(수|것|거|게|건|걸|줄|때|뿐|만큼|대로|채|데|바|지|리|적|듯|척|체|중|동안|전|후|때문|경우|이유|정도|점|곳|분|자|사람|김|둥|터|탓|통|만)$/;
// '시'가 붙는 고장 이름과, 조사 없이 '중'으로 끝나도 학교 이름이 아닌 말
const CITIES = new Set('서울 부산 대구 인천 광주 대전 울산 세종 수원 성남 의정부 안양 부천 광명 평택 동두천 안산 고양 과천 구리 남양주 오산 시흥 군포 의왕 하남 용인 파주 이천 안성 김포 화성 양주 포천 여주 춘천 원주 강릉 동해 태백 속초 삼척 청주 충주 제천 천안 공주 보령 아산 서산 논산 계룡 당진 전주 군산 익산 정읍 남원 김제 목포 여수 순천 나주 광양 포항 경주 김천 안동 구미 영주 영천 상주 문경 경산 창원 진주 통영 사천 김해 밀양 거제 양산 제주 서귀포 마산 진해 특별 광역'.split(' '));
const BUSY = new Set('회의 수업 근무 공사 진행 출장 통화 작업 운영 작성 검토 준비 조사 운행 이용 사용 시행 재직 재학 휴직 휴학 판매 모집 접수 상담 촬영 외출 부재 식사 방송 운전 임신 치료 입원 휴가 여행 개발 건설 처리 심사 추진 협의 연구 훈련 시험 검사 수리 점검 충전 인쇄 저장'.split(' '));
const PAIRS = [['을', '를'], ['은', '는'], ['이', '가'], ['과', '와']];

export class Checker {
  constructor(text) {
    this.dict = new Dict(text); this.an = new Analyzer(this.dict);
    this.fixMemo = new Map();
    this.setUser([]);
  }
  setUser(list) { this.user = new Set(list); this.dict.setUser([...EXTRA, ...list]); this.an.reset(); this.fixMemo.clear(); }

  /** opts: { kinds: {space: false…}, unsure: true면 의심스러운 것까지 } */
  check(text, opts = {}) {
    if (!/[가-힣]/.test(text)) return [];
    const on = (k) => (k === 'refine' ? opts.kinds?.refine === true : opts.kinds?.[k] !== false), unsure = opts.unsure !== false;
    let hits = [];
    const add = (from, to, alts, kind, sure, why, rule) => { if (on(kind) && (sure || unsure)) hits.push({ from, to, word: text.slice(from, to), alts, kind, sure, why, rule }); };
    this.#tables(text, add);
    this.#patterns(text, add);
    this.#punct(text, add);
    this.#words(text, add, hits);
    const skip = [...text.matchAll(SKIP)].map((m) => [m.index, m.index + m[0].length]);
    hits = hits.filter((h) => !skip.some(([a, b]) => h.from < b && h.to > a) && !this.#ignored(text, h) && h.alts[0] !== h.word);
    // 겹치면 확실한 것, 그다음 넓은 것, 먼저 찾은 것을 남긴다
    const done = [];
    for (const h of hits.map((x, i) => [x, i]).sort(([a, i], [b, j]) => b.sure - a.sure || (b.to - b.from) - (a.to - a.from) || i - j).map(([x]) => x)) if (!done.some((d) => h.from < d.to && h.to > d.from)) done.push(h);
    return done.sort((a, b) => a.from - b.from);
  }

  #ignored(text, h) {
    let a = h.from, b = h.to;
    while (a > 0 && isSyl(text[a - 1])) a--;
    while (b < text.length && isSyl(text[b])) b++;
    const w = text.slice(a, b);
    return this.user.has(h.word) || this.user.has(w) || [...this.user].some((u) => u.length > 1 && w.startsWith(u) && this.an.get(w)?.root === u);
  }

  /** 맞은 자리의 앞뒤 끝을 다른 낱말이 가로지르는가(방역|활동의 '역활') */
  #crosses(t, s, e) {
    const common = (w) => { const f = this.dict.get(w); return f & F.nominal && f & F.common; };
    if (s > 0 && isSyl(t[s - 1])) for (let a = Math.max(0, s - 3); a < s; a++) for (let b = s + 1; b < e; b++) if (b - a > 1 && b - a < 5 && common(t.slice(a, b))) return true;
    if (e < t.length && isSyl(t[e])) for (let a = s + 1; a < e; a++) for (let b = e + 1; b <= Math.min(t.length, e + 3); b++) if (b - a > 1 && b - a < 5 && common(t.slice(a, b))) return true;
    return false;
  }

  #tables(t, add) {
    for (let i = 0; i < t.length; i++) {
      const one = WORDS.get(t[i]), two = WORDS.get(t.slice(i, i + 2)), list = one && two ? [...one, ...two] : one || two;
      if (list) for (const r of list) {
        const e = i + r.a.length;
        if (!t.startsWith(r.a, i) || (r.head && i && /[가-힣0-9]/.test(t[i - 1]))) continue;
        if (r.keep.some((w) => covered(t, i, e, w)) || r.unless.some((w) => touches(t, i, e, w)) || (!r.head && this.#crosses(t, i, e))) continue;
        if (this.#proper(t, i, e, r)) continue;
        // 받침이 달라지면 뒤의 조사도 함께 바꾼다: 앵콜을 → 앙코르를
        const j = !!finalOf(r.a.at(-1)) !== !!finalOf(r.b.at(-1)) && /^(을|를|은|는|이|가|과|와|으로)(?![가-힣])/.exec(t.slice(e)), alt = j && this.#swapJosa(r.b, j[0]);
        if (alt) add(i, e + j[0].length, [r.b + alt], r.kind, r.sure, r.why, r.id);
        else add(i, e, [r.b], r.kind, r.sure, r.why, r.id);
      }
    }
    if (t.length > 1) for (const m of t.matchAll(/[가-힣]+/g)) for (let n = Math.min(6, m[0].length); n > 1; n--) { const to = REFINES.get(m[0].slice(0, n)); if (to && (n === m[0].length || this.an.get(m[0])?.root.length === n)) { add(m.index, m.index + n, [to], 'refine', false, `‘${to}’처럼 쉬운 말로 바꿔 쓸 수 있습니다.`, 'refine'); break; } }
  }
  /** 맞은 어절이 사전의 다른 낱말로 또렷이 풀리면(고유 이름 따위) 건너뛴다 */
  #proper(t, s, e, r) {
    if (r.id.startsWith('more') || r.a.includes(' ')) return false;
    let a = s, b = e;
    while (a > 0 && isSyl(t[a - 1])) a--;
    while (b < t.length && isSyl(t[b])) b++;
    if (a === s) return false;
    const w = t.slice(a, b), x = this.an.get(w);
    return !!x && x.score >= 9 && !x.rare && x.root.length > s - a;
  }

  #patterns(t, add) {
    for (const r of PATTERNS) {
      if (r.hint && !r.hint.some((h) => t.includes(h))) continue;
      r.re.lastIndex = 0;
      for (const m of t.matchAll(r.re)) {
        const s = m.index, e = s + m[0].length;
        if (r.keep?.some((w) => covered(t, s, e, w)) || r.unless?.some((w) => touches(t, s, e, w))) continue;
        if (r.verb && this.an.get(r.verb(m))?.how !== 'verb') continue; // 편지 안은, 까지 안고
        const to = typeof r.to === 'string' ? r.to : r.to(m);
        if (to == null || to === m[0] || (r.kind === 'space' && this.#whole(t, s, e))) continue;
        add(s, e, [to], r.kind, r.sure, r.why, r.id);
      }
    }
  }
  /** 띄어쓰기 규칙에 걸린 어절이 사전에 한 낱말로 있으면(마지못해, 별것) 그대로 둔다 */
  #whole(t, s, e) {
    if (/\s/.test(t.slice(s, e))) return false;
    let a = s, b = e;
    while (a > 0 && isSyl(t[a - 1])) a--;
    while (b < t.length && isSyl(t[b])) b++;
    const x = this.an.get(t.slice(a, b));
    return !!x && x.score >= 8 && x.root.length > s - a + 1 && !x.rare && x.how !== 'verb';
  }

  #punct(t, add) {
    for (const m of t.matchAll(/[가-힣)\]’”] +([,.?!])(?=\s|$)/g)) if (!/ {2}/.test(m[0])) add(m.index + 1, m.index + m[0].length, [m[1]], 'punct', false, '쉼표와 마침표는 앞말에 붙여 씁니다.', 'punct.before');
    for (const m of t.matchAll(/(?<=[가-힣]{2})(다|요|까|죠|오)\.(?=[가-힣]{2})/g)) add(m.index + m[0].length - 1, m.index + m[0].length, ['. '], 'punct', true, '문장이 끝나면 마침표 뒤를 띕니다.', 'punct.after');
    for (const m of t.matchAll(/(?<=[가-힣]),(?=[가-힣])/g)) add(m.index, m.index + 1, [', '], 'punct', false, '쉼표 뒤는 띄어 씁니다.', 'punct.comma');
    for (const m of t.matchAll(/,,+|(?<![.])\.\.(?![.])/g)) add(m.index, m.index + m[0].length, [m[0][0], ...(m[0][0] === '.' ? ['…'] : [])], 'punct', false, '문장 부호가 겹쳤습니다.', 'punct.double');
    for (const m of t.matchAll(/(?<![가-힣])([가-힣]{2,}) \1(?![가-힣])/g)) { const x = this.an.get(m[1]), sure = !!x && x.how === 'noun' && !!x.rest && !/^(은|는)$/.test(x.rest) && m[1].length > 2; if (x?.how !== 'word' || x.common && this.dict.get(m[1]) & F.noun) add(m.index, m.index + m[0].length, [m[1]], 'repeat', sure, '같은 말이 잇따라 두 번 나옵니다.', 'repeat'); }
  }

  #words(t, add, hits) {
    let prev = null;
    for (const m of t.matchAll(/[가-힣]+/g)) {
      const e = m[0], from = m.index, to = from + e.length, before = t[from - 1] || '', after = t[to] || '';
      const last = prev; prev = m;
      if (/[A-Za-z0-9·ㆍ∙\-_~/]/.test(before) || /[A-Za-z0-9_]/.test(after) || e.length > 24) continue;
      if (hits.some((h) => h.sure && h.from < to && h.to > from)) continue;
      // 조사만 따로 떨어진 것
      if (last && last[0].length > 1 && t.slice(last.index + last[0].length, from) === ' ' && /^(을|를|은|는|와|과|의|에서|에게|으로|로|까지|부터|처럼|보다|만|도|에)$/.test(e)) {
        const p = this.an.get(last[0]);
        if (p && ['word', 'compound'].includes(p.how) && !p.rest && p.common && this.an.get(last[0] + e)?.score >= 5 && !(e === '은' || e === '만' || e === '도' || e === '의' || e === '로' ? this.dict.get(e) & F.common && !/[은도의]/.test(e) : false)) { add(from - 1, to, [e], 'space', false, `조사 ‘${e}’는 앞말에 붙여 씁니다.`, 'josa.space'); continue; }
      }
      if (before && !/[\s(\[]/.test(before) && this.an.get(e)?.how === 'josa') continue; // 괄호나 따옴표 뒤의 조사
      const f = this.fix(e);
      if (f && !(f.josa === '과' && /[-(·]/.test(after))) add(from + (f.a || 0), from + (f.b ?? e.length), f.alts, f.kind, f.sure, f.why, f.rule);
    }
  }

  /** 어절 하나를 보고 고칠 말을 찾는다. 고칠 것이 없으면 null */
  fix(e) {
    let r = this.fixMemo.get(e);
    if (r === undefined) { r = this.#fix(e); if (this.fixMemo.size > 30000) this.fixMemo.clear(); this.fixMemo.set(e, r); }
    return r;
  }
  #strong(e) { const x = this.an.get(e); return x && x.common && !x.rare && x.score >= 7 ? x : null; }

  #fix(e) {
    const x = this.an.get(e);
    if (x?.how === 'noun' && x.rest === '이' && !finalOf(x.root.at(-1)) && x.common && x.root.length > 1) return { a: x.root.length, alts: ['가'], kind: 'spell', sure: false, why: `받침이 없는 말 뒤에는 ‘가’를 씁니다. (${x.root}가)`, rule: 'josa.form' };
    if (x && x.score >= 6 && !x.rare) return null;
    const f = this.#standard(e) || this.#josa(e, x) || this.#saisiot(e, x);
    if (f) return f;
    if (x && x.score >= 4) { return x.how === 'compound' ? this.#after(e) || this.#glued(e, true) : null; }
    const n = this.#near(e);
    return n?.sure ? n : this.#space(e) || (x ? this.#glued(e, true) : this.#glued(e)) || n;
  }

  /** 표준국어대사전이 '→'로 다른 말을 가리키는 낱말 */
  #standard(e) {
    const { wrong, wrongForms } = this.dict;
    for (let i = e.length; i > 1; i--) {
      const w = e.slice(0, i), to = wrong.get(w);
      if (to && i > 1) {
        const f = this.#swapJosa(to, e.slice(i));
        if (f != null && this.#strong(to)) return { alts: [to + f], kind: 'spell', sure: alike(w, to) && w.length > 2, why: `표준어는 ‘${to}’입니다.`, rule: 'std' };
      }
    }
    for (let i = e.length; i > 1; i--) {
      const p = e.slice(0, i);
      for (const [q, r] of finalOf(p.at(-1)) ? [[p, e.slice(i)], [p.slice(0, -1) + withFinal(p.at(-1), ''), finalOf(p.at(-1)) + e.slice(i)]] : [[p, e.slice(i)]]) {
        const h = wrongForms.get(q);
        if (!h || (r.length && 'ㄴㄹㅁㅂㅆ'.includes(r[0]) !== q.length < p.length && q !== p)) continue;
        const alt = r[0] && 'ㄴㄹㅁㅂㅆ'.includes(r[0]) ? (finalOf(h.right.at(-1)) ? null : h.right.slice(0, -1) + withFinal(h.right.at(-1), r[0]) + r.slice(1)) : h.right + r;
        if (alt && this.#strong(alt)) return { alts: [alt], kind: 'spell', sure: alike(h.stem, h.to) && h.stem.length > 3, why: `표준어는 ‘${h.to}’입니다.`, rule: 'std' };
      }
    }
    return null;
  }
  /** 받침이 달라진 낱말에 맞게 조사를 바꾼다. 조사가 아니면 null */
  #swapJosa(w, r) {
    if (!r) return '';
    const x = this.an.get(w + r);
    if (x && (x.how === 'noun' || x.how === 'verb')) return r;
    const f = finalOf(w.at(-1));
    for (const [c, o] of [...PAIRS, ['으로', '로'], ['이나', '나'], ['이라', '라'], ['이랑', '랑']]) for (const [a, b] of [[c, o], [o, c]]) if (r.startsWith(a)) { const n = b + r.slice(a.length); if (this.an.get(w + n)?.how === 'noun' && !!f === (b === c)) return n; }
    return null;
  }

  /** 받침에 맞지 않는 조사: 학교을, 책를 */
  #josa(e, x) {
    if (x && x.score >= 6) return null;
    for (const [c, o] of PAIRS) for (const j of [c, o]) if (e.endsWith(j) && e.length > 2) {
      const w = e.slice(0, -1), f = this.dict.get(w), closed = !!finalOf(w.at(-1)), want = closed ? c : o;
      if (want !== j && f & F.noun && f & F.common && !(f & F.rare)) return { a: w.length, alts: [want], kind: 'spell', sure: true, josa: j, why: `${closed ? '받침이 있는' : '받침이 없는'} 말 뒤에는 ‘${want}’${/[을은]/.test(want) ? '을' : '를'} 씁니다. (${w}${want})`, rule: 'josa.form' };
    }
    // 낱말 여럿을 이은 말과 '-기'로 끝난 말: 최소공배수을, 바라시기을
    if (!x && e.length > 3) for (const [c, o] of PAIRS) for (const j of [c, o]) if (e.endsWith(j)) {
      const w = e.slice(0, -1), closed = !!finalOf(w.at(-1)), want = closed ? c : o, y = want !== j && this.an.get(w);
      if (y?.common && (y.how === 'compound' || y.how === 'word' || (y.how === 'verb' && /기$/.test(y.rest))) && this.an.get(w + want)) return { a: w.length, alts: [want], kind: 'spell', sure: w.length > 3 && /[을를]/.test(j), josa: j, why: `${closed ? '받침이 있는' : '받침이 없는'} 말 뒤에는 ‘${want}’${/[을은]/.test(want) ? '을' : '를'} 씁니다. (${w}${want})`, rule: 'josa.form' };
      if (j === '은' && !closed && this.#strong(`${w}는`)?.how === 'verb') return { a: w.length, alts: ['는'], kind: 'spell', sure: false, why: `지금 하는 일을 나타낼 때는 ‘-는’을 씁니다. (${w}는)`, rule: 'josa.form' };
    }
    if (e.length > 3 && e.endsWith('으로')) { const w = e.slice(0, -2), l = finalOf(w.at(-1)); if ((!l || l === 'ㄹ') && this.dict.get(w) & F.common && this.dict.get(w) & F.noun) return { a: w.length, alts: ['로'], kind: 'spell', sure: true, why: `받침이 없거나 ㄹ 받침인 말 뒤에는 ‘로’를 씁니다. (${w}로)`, rule: 'josa.form' }; }
    return null;
  }

  /** 사이시옷이 빠지거나 더 들어간 말: 등교길 → 등굣길, 촛점 → 초점 */
  #saisiot(e, x) {
    const n = Math.min(e.length, 7);
    for (let i = n; i > 2; i--) {
      const w = e.slice(0, i), r = e.slice(i);
      if (this.dict.get(w) & F.nominal) return null;
      for (let k = 0; k < i - 1; k++) {
        const f = finalOf(w[k]);
        if (f && f !== 'ㅅ') continue;
        const c = w.slice(0, k) + withFinal(w[k], f ? '' : 'ㅅ') + w.slice(k + 1), g = this.dict.get(c);
        if (g & F.noun && g & F.common && w.length > 2 && (f ? this.#strong(c + r) : this.an.get(c + r)) && this.dict.get(w.slice(0, k + 1)) & F.nominal | f) return { a: 0, b: i, alts: [c], kind: 'spell', sure: !!(g & F.common), why: f ? `사이시옷을 넣지 않습니다. (${c})` : `사이시옷을 넣어 적습니다. (${c})`, rule: 'saisiot' };
      }
    }
    return null;
  }

  /** 붙여 쓴 말을 띄운다 */
  #space(e) {
    if (e.length < 3 || (e.length < 5 && SURNAME.includes(e[0]) && this.an.get(e.slice(0, 1))?.how !== 'adverb' && !/^(안|못|할|갈|올|될|볼|한|온|간|된)/.test(e) && e.length === 3)) return null;
    let best = null;
    const mod = (s, x) => (x?.how === 'verb' && /[는던]$|[ㄴㄹ]$/.test(s.at(-1) === '는' || s.at(-1) === '던' ? s : finalOf(s.at(-1)) || 'x'));
    for (let i = 1; i < e.length; i++) {
      const a = e.slice(0, i), b = e.slice(i), y = this.#strong(b) || (DEP.test(b) && { how: 'word', root: b, rest: '' }), xa = this.#strong(a);
      if (!xa) continue;
      if (!y) { // 세 조각: 할수있다
        const s = this.an.get(a) && mod(a, xa) && /^(수|줄|리|것|거|데)(.+)$/.exec(b);
        if (s) for (let k = 1; k < b.length; k++) { const c = b.slice(0, k), d = b.slice(k); if (this.#strong(d)?.how === 'verb' && (c === s[1] || (this.an.get(c)?.root === s[1]))) return { alts: [`${a} ${c} ${d}`], kind: 'space', sure: true, why: `‘${s[1]}’${finalOf(s[1]) ? '은' : '는'} 앞말과 띄어 씁니다.`, rule: 'space.dep' }; }
        continue;
      }
      const dep = mod(a, xa) && (DEP.test(y.root) || DEP.test(b));
      const aux = /[고지게]$/.test(a) && xa.how === 'verb' && /^(있|싶|않|못하|말|되|하)$/.test(y.root), neg = /^(안|못)$/.test(a) && y.how === 'verb';
      const plain = a.length > 1 && b.length > 1 && y.root.length > 1 && xa.root.length > 1 && (this.dict.get(a) & F.adv || (xa.how === 'verb' && !/^[ㄴㄹ]?$/.test(xa.rest) && !b.startsWith('나')) || (xa.how === 'noun' && xa.rest && (y.how === 'verb' || xa.rest.length > 1)) || (y.how === 'verb' && y.root.length > 1 && !/^(되|시키|당하|받)/.test(y.root)));
      const loose = b.length > 1 && ((xa.how === 'verb' && a.length > 1 && /[는은운던한된]$/.test(a) && y.how !== 'verb' && y.root.length > 1) || (xa.how === 'noun' && y.how === 'verb' && (/^(을|를|에서|으로|까지|보다|께|에게|처럼|부터|의|에|로|께서|는커녕|마다)$/.test(xa.rest) || (/^[이가은는도]$/.test(xa.rest) && b.length > 2 && a.length > 1)) && !/^(하|되|이|있는|서|써|지|자)/.test(b.length < 3 ? b : '')) || (xa.how === 'verb' && a.length > 1 && /(고|며|면|서|어|아|여|해)$/.test(a) && xa.rest && y.how === 'verb' && y.root.length > 1) || (y.how === 'verb' && a.length > 1 && this.dict.get(a) & F.adv && !(this.dict.get(a) & F.noun)));
      const v = dep ? 3 : aux || neg ? 2.5 : plain || loose ? 1 + Math.min(a.length, b.length) / 10 : 0;
      if (v && (!best || v > best.v)) best = { v, a, b, dep: dep && y.root };
    }
    if (!best) return null;
    return { alts: [`${best.a} ${best.b}`], kind: 'space', sure: best.v > 2, why: best.dep ? `‘${best.dep}’${finalOf(best.dep) ? '은' : '는'} 앞말과 띄어 씁니다.` : '낱말과 낱말 사이는 띄어 씁니다.', rule: best.dep ? 'space.dep' : 'space.word' };
  }

  /**
   * 어절 둘이 붙은 것: 이사를왔다, 물이얕아서. 앞이 조사나 어미로 끝나 더 이어질 수 없는 꼴일 때만 의심으로 짚는다.
   * tight: 낱말 여럿을 붙인 말로도 풀리는 것(수도는서울). 앞의 조사가 뚜렷할 때만
   */
  #glued(e, tight = false) {
    if (e.length < 4) return null;
    const ok = (s) => { const x = this.an.get(s); return x && x.common && x.score >= 7 && x.how !== 'josa' ? x : null; };
    let best = null;
    for (let i = 2; i < e.length - 1; i++) {
      const a = e.slice(0, i), b = e.slice(i), x = this.#withJosa(a) || ok(a), y = x && ok(b);
      if (!y || !this.#ends(x, a, b, y, tight)) continue;
      const v = x.score + y.score + (x.how === 'noun' && /^[을를]$/.test(x.rest) && y.how === 'verb' ? 3 : 0) + (x.root.length > 1 ? 1 : 0) + (y.root.length > 1 ? 1 : 0);
      if (!best || v > best.v) best = { v, a, b };
    }
    return best && { alts: [`${best.a} ${best.b}`], kind: 'space', sure: false, why: '낱말과 낱말 사이는 띄어 씁니다.', rule: 'space.glue' };
  }
  /** 이름씨의 표시. '-들'·'-님'을 떼고도 본다(사람들) */
  #baseNoun(w) { const f = this.dict.get(w); return f || !/..[들님]$/.test(w) ? f : this.dict.get(w.slice(0, -1)); }
  /** 앞말에 붙여 쓴 자리·때의 이름씨: 책상위에, 회의중, 제출시 */
  #after(e) {
    const m = /^(.{2,}?)(주위|때문|위|밑|옆|앞|뒤|속|중|후|시|때)(에|에서|에는|에도|에서는|에만|의|인|이다|이며|이고|이라|으로|로|까지|부터|마다)?$/.exec(e);
    if (!m || (/^(옆|앞|뒤|위|밑|속)$/.test(m[2]) && !m[3])) return null;
    for (let i = e.length; i > m[1].length; i--) if (this.dict.get(e.slice(0, i)) & (F.nominal | F.adv)) return null; // 한밤중, 평상시, 손위
    if ((m[2] === '시' && CITIES.has(m[1])) || (m[2] === '중' && !m[3] && !BUSY.has(m[1])) || m[1] === '방과') return null;
    const f = this.dict.get(m[1]), ha = f & F.ha; // 중·후·시는 움직임을 나타내는 말 뒤에서만
    if (!(f & F.noun && f & F.common) || f & F.rare || (/^[중후시]$/.test(m[2]) && !ha)) return null;
    return { alts: [`${m[1]} ${m[2]}${m[3] || ''}`], kind: 'space', sure: false, why: `‘${m[2]}’${finalOf(m[2].at(-1)) ? '은' : '는'} 앞말과 띄어 씁니다.`, rule: 'space.after' };
  }
  /** 흔한 이름씨 + 조사로 풀리는가. 풀이씨로도 풀리는 말(편지를 = 편짓-)은 이쪽을 먼저 본다 */
  #withJosa(a) {
    const m = /(에서는|에서도|께서는|에는|에도|에게|에서|께서|으로|까지|부터|처럼|보다|이나|을|를|은|는|이|가|에|의|과|와|도|로)$/.exec(a);
    if (!m || !m.index) return null;
    const w = a.slice(0, m.index), f = this.#baseNoun(w), closed = !!finalOf(w.at(-1)), need = { 을: 1, 를: 0, 은: 1, 는: 0, 이: 1, 가: 0, 과: 1, 와: 0 }[m[0]];
    return f & F.noun && f & F.common && !(f & F.rare) && (need === undefined || !!need === closed) ? { how: 'noun', root: w, rest: m[0], score: 8 } : null;
  }
  #ends(x, a, b, y, tight) {
    if (/^(이|되|하)$/.test(y.root) && b.length < 3) return false; // 학생이다, 공부를하(다)
    const real = y.how === 'verb' || y.root.length > 1 || !!y.rest;
    if (!real) return false;
    if (x.how === 'noun') {
      if (/^(을|를)$/.test(x.rest)) return true;
      if (/^(에서|에서는|에는|에게|께서|께서는|으로|까지|부터|처럼|보다|이나|에도|에서도)$/.test(x.rest)) return x.root.length > 1 || !tight;
      if (/^(은|는|이|가|도)$/.test(x.rest) && y.how === 'verb' && y.rest && (!tight || x.rest !== '도') && (x.root.length > 1 || !tight) && /^(있|없|많|좋|크|작|높|낮|깊|같)$/.test(y.root)) return true;
      if (/^(은|는|이|가|에|의|과|와|도|로)$/.test(x.rest)) return !tight && x.root.length === 1 && x.rest !== '의' && y.root.length > 1 && y.how === 'verb' || x.root.length > 1 && y.root.length > 1 && (!tight || (/^[은는에]$/.test(x.rest) && !!y.rest));
      return false;
    }
    if (x.how === 'verb' && !tight && y.how !== 'verb' && y.root.length > 1 && x.rest && (/(는|은|던)$/.test(a) || (x.root.length > 1 && 'ㄴㄹ'.includes(finalOf(a.at(-1)) || 'x')))) return true;
    if (x.how === 'verb') return x.root.length > 1 && x.rest.length > 0 && y.root.length > 1 && /(는|던|며|면|도록|거나|려고|면서|아서|어서|여서)$/.test(a) && (!tight || !!y.rest);
    return false;
  }

  /** 사전에 없는 말이면 소리나 글쇠가 비슷한 말을 찾는다 */
  #near(e) {
    if (/^(데|때|수|것|거|줄|바|지|채|게|건|걸)[이가은는을를도]/.test(e)) return null; // 매인이름씨에 뒤의 말이 붙은 것: 데가없다
    if (e.length < 2 || e.length > 12) return null;
    if (/^.{2,3}이(가|는|를|와|도|의|랑|네|야|에게|한테|처럼|만)?$/.test(e)) return null; // 받침 있는 이름을 부르는 '이': 자람이가
    const name = SURNAME.includes(e[0]) && e.length < 6; // 사람 이름일 수 있다
    if (e.length <= 4 && SURNAME.includes(e[0]) && (e.length === 3 ? !/[다요]$/.test(e) : /[은는이가을를의과와도씨]$/.test(e)) && !this.an.get(e.slice(1))) return null;
    const out = new Map(), safe = new Set(); // safe: 소리가 같거나 거의 같아 틀림이 뚜렷한 바꿈
    const tryOne = (s, cost, clear, joined) => { if (s !== e && !out.has(s)) { const x = this.#strong(s); if (!x && joined) { const y = this.an.get(s); if (y?.common && y.root.length === joined && y.score >= (e.length > 3 ? 4.5 : 7) && y.how !== 'josa' && !this.an.get(e)) out.set(s, cost + 0.6 - y.score / 20); return; } if (x && (x.how === 'verb' && x.rest ? e.length > 2 : cost <= 1.2 && (e.length > 2 || cost <= 1 || (clear && x.how === 'noun')) && !this.an.get(e))) { out.set(s, cost - x.score / 20); if (clear) safe.add(s); } } };
    for (let i = 0; i < e.length; i++) {
      const [c, v, f] = split(e[i]), put1 = (x) => e.slice(0, i) + x + e.slice(i + 1), next = e[i + 1] && split(e[i + 1]);
      for (const q of VOWEL[v] || '') tryOne(put1(join(c, q, f)), NEAR.has(v + q) ? 1 : 2, NEAR.has(v + q));
      for (const q of FINAL[f] || []) tryOne(put1(join(c, v, q)), q === '' || f === '' ? 2.2 : 1.2, 'ㅅㅆㄷㅌㅈㅊ'.includes(f) && f && 'ㅅㅆㄷㅌㅈㅊ'.includes(q) && q);
      for (const q of ONSET[c] || '') tryOne(put1(join(q, v, f)), 1.6);
      // 이어 적은 것과 끊어 적은 것: 만드러 ↔ 만들어
      if (next && !f && next[0] !== 'ㅇ' && 'ㄱㄴㄷㄹㅁㅂㅅㅈㅊㅌㅍ'.includes(next[0])) tryOne(e.slice(0, i) + join(c, v, next[0]) + join('ㅇ', next[1], next[2]) + e.slice(i + 2), 1.2, true, i + 1);
      if (next && f && next[0] === 'ㅇ' && 'ㄱㄴㄷㄹㅁㅂㅅㅈㅊㅌㅍㅆㄲ'.includes(f)) tryOne(e.slice(0, i) + join(c, v) + join(f, next[1], next[2]) + e.slice(i + 2), 1.4);
      if (e.length > 3 && i && e[i] === e[i - 1]) tryOne(e.slice(0, i) + e.slice(i + 1), 1.8);
      if (e.length > 3 && next) tryOne(e.slice(0, i) + e[i + 1] + e[i] + e.slice(i + 2), 2);
    }
    const list = [...out].sort((a, b) => a[1] - b[1]);
    if (!list.length) return null;
    const top = list[0], best = this.an.get(top[0]), sure = e.length > 2 && !name && safe.has(top[0]) && top[1] < 0.9 && (best.how === 'verb' || (!!best.rest && e.length > 3)) && (list.length === 1 || list[1][1] - top[1] > 0.4);
    return { alts: list.slice(0, 5).map((x) => x[0]), kind: 'spell', sure, why: `사전에 없는 말입니다. ‘${top[0]}’${finalOf(top[0].at(-1)) ? '을' : '를'} 잘못 쓴 것 같습니다.`, rule: 'near' };
  }
}

/** 소리가 비슷한 두 말인가: 자모 두 개까지만 다름 */
function alike(a, b) {
  const j = (s) => [...s.replace(/다$/, '')].flatMap((c) => split(c)).filter(Boolean), x = j(a), y = j(b);
  let p = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) { const q = [i]; for (let k = 1; k <= y.length; k++) q[k] = Math.min(p[k] + 1, q[k - 1] + 1, p[k - 1] + (x[i - 1] !== y[k - 1])); p = q; }
  return p[y.length] <= 2;
}
