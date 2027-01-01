// 어절 하나를 낱말과 조사·어미로 나눈다. 사전에 있는 말로 이어지면 그 짜임을, 아니면 null을 돌려준다.
import { F } from './dict.js';
import { copula, ending, josa } from './grammar.js';
import { finalOf, isSyl, withFinal } from './hangul.js';

const set = (s) => new Set(s.trim().split(/\s+/));
// 이름씨 뒤에 붙어 새 낱말을 만드는 말
const TAIL = set(`들 님 씨 적 화 성 별 용 측 당 권 간 상 하 내 외 중 초 말 경 쯤 씩 째 짜리 꼴 어치 투성이 질 쟁이 네 끼리 발 행 산 제 식 형 급 율 률 량 력 론 자 인 원 비 료 금 세 실 소 장 관 부 과 팀 점 집 본 판 지 군 구 시 읍 면 동 리 길 역 교 사 국 청 처 원장 학 과장 부장 팀장
  뿐 등 때 전 후 년 월 일 회 차 기 호 명 개 건 권 쪽 줄 칸 번 위 반 층 대 살 분 초간 시간 년간 년도 학년 학기 주년 주차 만 층 석 표 서 안 문 장치 기준 대상 관련 여부 가량 남짓 이상 이하 미만 초과 이내 이외 선 법 령 품 물 체 계 층 탕 댁 감 거리 기관 담당 풍 류 단 회원 회장 조 색 병 액 창 함 통 망 탑 터 밭 숲 섬 강 산맥 호수 꾼 광 파 곡 극 가지 덩이 조각 그룹 센터`);
const HEAD = set('비 불 무 미 반 재 신 초 총 대 소 제 친 탈 범 준 부 최 고 저 전 각 매 본 당 양 현 구 주 다 단 장 중 유 생 맨 헛 덧 외 내 남 여 동 서 북 역 몰 피 급 명 폐 원 선 후 가 노 청 백 흑 황 적 첫 온 왕 군 군것 시 친환경 한 큰 작은');
// 아/어 꼴에 붙여 쓸 수 있는 도움 풀이씨(맞춤법 제47항)와 한 낱말이 된 것
const AUX = set('보 주 버리 두 놓 가 오 내 나 대 드리 지 하 먹 치우 가지 다니 들 나가 나오 들어가 달');
// 이름씨에 붙어 풀이씨를 만드는 말
const VERBAL = { 하: F.ha | F.haa, 되: F.doe | F.ha, 시키: F.ha, 당하: F.ha, 받: F.ha, 드리: F.ha, 거리: F.geori, 대: F.geori, 이: F.geori, 스럽: F.seu | F.noun, 롭: F.rop, 답: F.noun, 같: F.noun, 없: F.noun, 있: F.noun, 짓: F.ha, 지: F.noun, 나: F.noun, 해지: F.haa, 만하: F.noun, 치: F.noun };
const AFTER_MOD = ['만하', '듯하', '척하', '체하', '뻔하', '법하', '성싶', '듯싶', '양하'];

export class Analyzer {
  constructor(dict) { this.dict = dict; this.memo = new Map(); this.nmemo = new Map(); }
  reset() { this.memo.clear(); this.nmemo.clear(); }

  /** 어절의 짜임 { how: 'word'|'noun'|'verb'|'adverb'|'compound'|'josa', root, rest, common } 또는 null */
  get(e) {
    let r = this.memo.get(e);
    if (r === undefined) { r = this.#run(e); if (this.memo.size > 60000) this.memo.clear(); this.memo.set(e, r); }
    return r;
  }

  #run(e) {
    const { dict } = this, n = e.length;
    let best = null;
    const take = (how, root, rest, flags, w) => { const score = w + (flags & F.common ? 2 : 0) - (flags & F.rare ? 3 : 0) - (flags & F.name ? 1 : 0); if (!best || score > best.score) best = { how, root, rest, common: !!(flags & F.common), rare: !!(flags & (F.rare | F.name)), score }; };
    const whole = dict.get(e);
    if (whole & (F.nominal | F.det | F.adv | F.excl)) take('word', e, '', whole, 10);
    for (let i = n - 1; i > 0; i--) {
      const w = e.slice(0, i), r = e.slice(i), f = dict.get(w);
      if (f & F.nominal && !(i === 1 && /^(요|서|들|나|야)/.test(r) && !(f & F.pron)) && josa(r, e[i - 1])) take('noun', w, r, f, 7 + i / n);
      if (f & F.adv && /^(는|은|도|만|요|까지|야|이야|이나|의|들|나|이라도|라도|서)$/.test(r)) take('adverb', w, r, f, 6);
      if (f) { const v = this.#verbal(w, r, f); if (v) take('verb', w + v, r, f, 6.5); }
    }
    for (const v of this.verbs(e)) if (!v.stem.tail) take('verb', v.stem.stem, v.rest, v.stem.common ? F.common : 0, 7.5 + v.len / n);
    if (best && best.score >= 7) return best;
    const c = this.#compound(e);
    if (c) take(c.how, c.root, c.rest, c.common ? F.common : 0, 3);
    if (!best && josa(e, 'A') && n > 1) take('josa', '', e, 0, 1);
    return best;
  }

  /** 어절을 어간 + 어미로 나눈 모든 짜임. forms: 살펴볼 꼴 표(잘못 쓴 어간을 찾을 때 바꾼다) */
  * verbs(e) {
    const { forms, stems } = this.dict;
    for (let i = Math.min(e.length, 9); i > 0; i--) {
      const p = e.slice(0, i), r = e.slice(i), f = finalOf(e[i - 1]), hit = forms.get(p);
      if (hit) for (const h of hit) { const s = stems[h >> 2]; if (this.follows(s, p, h & 3, r)) yield { stem: s, type: h & 3, rest: r, len: i }; }
      // 받침이 어미에 딸린 때: 간다 = 가 + ㄴ다, 갔다 = 가 + ㅆ다, 만든 = 만들 + ㄴ
      if (f && 'ㄴㄹㅁㅂㅆ'.includes(f)) {
        const q = p.slice(0, -1) + withFinal(p.at(-1), ''), rr = f + r;
        for (const h of forms.get(q) || []) { const s = stems[h >> 2], t = h & 3; if ((f === 'ㅆ') === (t === 2) && t && this.follows(s, q, t, rr)) yield { stem: s, type: t, rest: rr, len: i }; }
        if (f !== 'ㅆ' && f !== 'ㄹ') { const l = p.slice(0, -1) + withFinal(p.at(-1), 'ㄹ'); for (const h of forms.get(l) || []) if ((h & 3) === 1 && ending(rr, 1, stems[h >> 2].kind, true, 'ㄹ')) yield { stem: stems[h >> 2], type: 1, rest: rr, len: i }; }
      }
      // ㄹ 받침이 줄어든 자리: 만드는, 만드니, 만드세요
      if (!f) { const l = p.slice(0, -1) + withFinal(p.at(-1), 'ㄹ'); for (const h of forms.get(l) || []) { const s = stems[h >> 2]; if (/^[느는니네나냐노]/.test(r) && !(h & 3) && ending(r, 0, s.kind, false, 'ㄹ') && !/^는다/.test(r)) yield { stem: s, type: 0, rest: r, len: i }; else if ((h & 3) === 1 && /^[시세셔셨십신실심오니]/.test(r) && ending(r, 1, s.kind, true, 'ㄹ')) yield { stem: s, type: 1, rest: r, len: i }; } }
    }
  }

  /** 꼴 p(갈래 type) 뒤에 r이 이어지는가 */
  follows(s, p, type, r) {
    const last = p.at(-1), f = finalOf(last), l = f === 'ㄹ' && type < 2;
    let kind = s.kind;
    if (/[있없계]$/.test(s.stem) || s.stem.endsWith('계시')) kind = 'x';
    if (s.stem === '아니') { if (/^(라|에요|야|었|ㄴ|ㄹ)/.test(r) && copula(`이${r}`, '것')) return true; if (type === 0 && copula(r, '이')) return true; }
    if (type === 0) {
      if (l && /^[느는니네나냐노시세오]/.test(r) && r !== '나마') return false;
      if (!f && s.kind === 'v' && r.startsWith('는다')) return false;
      return ending(r, 0, kind, !f, last);
    }
    if (type === 1) {
      if (l) return /^(면|며|려|러|므로|지|수|망|뿐|까|게|걸|래|는지|락|라)/.test(r) && (/^(면|며|려|러|므로)/.test(r) ? ending(r, 1, kind, true, last) : ending('ㄹ' + r, 1, kind, true, last)) || r === '' || (r === '음' ? false : /^라(고|는|면)?$/.test(r) && kind === 'v') || r === 'ㅁ';
      const open = !/[으]$/.test(p) || s.stem.endsWith('으') ? true : finalOf(s.stem.at(-1)) === '';
      if (!open && NDA_START.test(r)) return false;
      return ending(r, 1, kind, open, last);
    }
    if (ending(r, 2, kind, true, last)) return true;
    // 도움 풀이씨를 붙여 쓴 것: 먹어보다, 해주다, 예뻐지다
    if (this.deep) return false;
    this.deep = true;
    try { for (const v of this.verbs(r)) if (AUX.has(v.stem.stem)) return true; } finally { this.deep = false; }
    return false;
  }

  /** 이름씨·뿌리(표시 f) 뒤의 '-하다·-되다·-거리다'. 이어지면 그 접미사를 돌려준다 */
  #verbal(w, r, f) {
    if (!r) return '';
    for (const v of this.verbs(r)) {
      const k = VERBAL[v.stem.stem];
      if (!k) continue;
      if (f & k & ~F.noun) return v.stem.stem;
      if (f & F.noun && w.length > 1 && (k & F.noun ? f & F.common && /^(답|같|있|없|스럽)$/.test(v.stem.stem) || f & F.seu : f & F.common || f & F.loan || !(f & F.rare)) && /^(하|되|시키|당하|받|드리|답|같|스럽|없|있)$/.test(v.stem.stem)) return v.stem.stem;
    }
    return '';
  }

  /** 이름씨 덩어리: 낱말 여럿을 붙여 쓴 것(학교생활, 교육과정별). parts가 많을수록, 짧을수록 덜 믿는다 */
  noun(w) {
    let r = this.nmemo.get(w);
    if (r !== undefined) return r;
    r = null;
    const { dict } = this, n = w.length;
    if (n <= 14) {
      // 앞에서부터 이어 붙이기. best[i]: i글자까지를 가장 적은 조각으로 나눈 것
      const best = Array(n + 1).fill(null); best[0] = { k: 0, single: 0, weak: 0 };
      for (let i = 0; i < n; i++) {
        if (!best[i]) continue;
        for (let j = i + 1; j <= n; j++) {
          const p = w.slice(i, j), f = dict.get(p), b = best[i];
          let cost = null;
          if (p.length > 1 && f & F.nominal) cost = { k: 1, single: 0, weak: f & (F.rare | F.name) && !(f & F.common) ? 1 : 0 };
          else if (i > 0 && TAIL.has(p)) cost = { k: 0.5, single: p.length === 1 ? (/[들별적용성권상내님급식쯤씩]/.test(p) ? 0.4 : 1) : 0, weak: 0 };
          else if (i === 0 && j < n && HEAD.has(p)) cost = { k: 0.5, single: 1, weak: 0 };
          if (!cost) continue;
          const c = { k: b.k + cost.k, single: b.single + cost.single, weak: b.weak + cost.weak };
          if (!best[j] || c.k + c.weak * 2 + c.single * 0.4 < best[j].k + best[j].weak * 2 + best[j].single * 0.4) best[j] = c;
        }
      }
      r = best[n];
      if (r && (r.weak > 1 || r.single > 1.5 || r.k > 5)) r = null;
    }
    if (this.nmemo.size > 60000) this.nmemo.clear();
    this.nmemo.set(w, r);
    return r;
  }

  #compound(e) {
    for (let i = e.length; i > 1; i--) {
      const w = e.slice(0, i), r = e.slice(i), c = this.noun(w);
      if (!c) continue;
      if (!r || josa(r, e[i - 1])) return { how: 'compound', root: w, rest: r, common: !c.weak };
      for (const v of this.verbs(r)) if (/^(하|되|시키|당하|받|드리|스럽|답|같|있|없)$/.test(v.stem.stem)) return { how: 'compound', root: w, rest: r, common: !c.weak };
    }
    // '-ㄹ 만하다'류를 붙여 쓴 것
    for (const x of AFTER_MOD) { const i = e.indexOf(x[0], 1); if (i > 0) { const head = this.get(e.slice(0, i)); if (head?.how === 'verb' && 'ㄴㄹ'.includes(finalOf(e[i - 1])) && finalOf(e[i - 1])) for (const v of this.verbs(e.slice(i))) if (v.stem.stem === x) return { how: 'verb', root: head.root, rest: e.slice(i), common: true }; } }
    return null;
  }
}
const NDA_START = /^ㄴ(다|단|담|답|달|대|댔)/;
export { isSyl };
