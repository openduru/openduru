// 낱말 사전(public/spell/ko.dic)을 읽어 둔다. 낱말 22만 개를 글자 배열 하나에 늘어놓고 둘로 갈라 찾으므로 메모리를 적게 쓴다.
import { finalOf, join, setLast, split, vowelOf, withFinal } from './hangul.js';

export const F = { noun: 1, bound: 2, pron: 4, num: 8, det: 16, adv: 32, excl: 64, ha: 128, haa: 256, doe: 512, geori: 1024, seu: 2048, rop: 4096, common: 8192, rare: 16384, loan: 32768, name: 65536, user: 131072 };
F.nominal = F.noun | F.bound | F.pron | F.num;

/** 용언 어간의 세 꼴: 그대로(고·지), 으 꼴(면·ㄴ), 아 꼴(서·ㅆ다). c: 활용 갈래(build-dict.py) */
export function stemForms(stem, c = '') {
  const last = stem.at(-1), [cho, v, f] = split(last), prev = stem.at(-2), bright = (x) => 'ㅏㅗㅑ'.includes(x);
  const put = (s) => setLast(stem, s), u = [], a = [];
  if (!f) {
    u.push(stem);
    if (last === '하') a.push(put('해'), `${stem}여`);
    else if (c === 'r') { const h = bright(vowelOf(prev)) ? '라' : '러'; a.push(stem.slice(0, -2) + withFinal(prev, 'ㄹ') + h); }
    else if (c === 'l') a.push(`${stem}러`);
    else if (c === 'u') a.push(put('퍼'));
    else if (v === 'ㅏ' || v === 'ㅓ' || v === 'ㅕ') a.push(stem);
    else if (v === 'ㅐ' || v === 'ㅔ') a.push(stem, `${stem}어`);
    else if (v === 'ㅗ') { a.push(put(join(cho, 'ㅘ'))); if (last !== '오') a.push(`${stem}아`); }
    else if (v === 'ㅜ') { a.push(put(join(cho, 'ㅝ')), `${stem}어`); }
    else if (v === 'ㅣ') { a.push(put(join(cho, 'ㅕ')), `${stem}어`); }
    else if (v === 'ㅚ') { a.push(put(join(cho, 'ㅙ')), `${stem}어`); }
    else if (v === 'ㅡ') a.push(put(join(cho, prev && bright(vowelOf(prev)) ? 'ㅏ' : 'ㅓ')));
    else a.push(`${stem}어`);
    return [stem, u, a];
  }
  const cut = withFinal(last, '');
  if (c === 'p') { u.push(`${put(cut)}우`); a.push(`${put(cut)}${/^(돕|곱)$/.test(stem) || /(거들|서로|굽어)돕$/.test(stem) ? '와' : '워'}`); }
  else if (c === 's') { u.push(`${put(cut)}으`); a.push(put(cut) + (bright(v) ? '아' : '어')); }
  else if (c === 'd') { const l = put(withFinal(last, 'ㄹ')); u.push(`${l}으`); a.push(l + (bright(v) ? '아' : '어')); }
  else if (c === 'h') { u.push(put(cut)); a.push(put(join(cho, v === 'ㅑ' ? 'ㅒ' : v === 'ㅕ' ? 'ㅖ' : v === 'ㅓ' && cho === 'ㅁ' ? 'ㅔ' : 'ㅐ'))); }
  else {
    if (f === 'ㄹ') u.push(stem); else u.push(`${stem}으`);
    a.push(stem + (bright(v) ? '아' : '어'));
    if (last === '놓') a.push(put('놔'));
    if (stem === '말') a.push('마');
  }
  return [stem, u, a];
}

export class Dict {
  constructor(text) {
    const [words, verbs, wrong] = text.split('\n\n');
    const lines = words.split('\n'), n = lines.length;
    this.n = n; this.flags = new Uint32Array(n); this.off = new Uint32Array(n + 1);
    let chars = new Uint16Array(1 << 20), at = 0, prev = 0;
    for (let i = 0; i < n; i++) {
      const l = lines[i], t = l.indexOf('\t'), same = parseInt(l[0], 36), need = at + same + t;
      if (need > chars.length) { const b = new Uint16Array(chars.length * 2); b.set(chars); chars = b; }
      this.off[i] = at;
      for (let k = 0; k < same; k++) chars[at++] = chars[prev + k];
      for (let k = 1; k < t; k++) chars[at++] = l.charCodeAt(k);
      prev = this.off[i];
      this.flags[i] = parseInt(l.slice(t + 1), 16);
    }
    this.off[n] = at; this.chars = chars.slice(0, at);
    this.user = new Map();
    /** 꼴 → [어간 번호 × 4 + 꼴(0 그대로, 1 으, 2 아)] */
    this.forms = new Map(); this.stems = [];
    for (const l of verbs.split('\n')) { const [stem, k] = l.split('\t'); this.#stem(stem, k[0], k.slice(1).replace('c', '').replace('-', ''), k.includes('c'), k.includes('-')); }
    // 홀로 쓰지 않고 뿌리에 붙는 말
    for (const [s, c] of [['거리', ''], ['스럽', 'p'], ['롭', 'p'], ['답', 'p'], ['뜨리', ''], ['트리', ''], ['시키', ''], ['당하', '']]) if (!this.forms.get(s)) this.#stem(s, /[럽롭답]/.test(s) ? 'a' : 'v', c, false, false, true);
    // 표준어가 아닌 말. 이름씨는 그대로, 용언은 어간으로 적어 둔다
    this.wrong = new Map(); this.wrongForms = new Map();
    const find = (stem) => this.stems.find((s) => s.stem === stem);
    const byStem = new Map(this.stems.map((s) => [s.stem, s]));
    for (const l of wrong ? wrong.split('\n') : []) {
      const [w, to, pos] = l.split('\t');
      if (pos !== 'v') { this.wrong.set(w, to); continue; }
      if (!w.endsWith('다') || !to.endsWith('다')) continue;
      const a = w.slice(0, -1), b = to.slice(0, -1), good = byStem.get(b) ?? find(b), suffix = /(하|되|거리|대)$/.exec(b);
      if (!good && !suffix) continue;
      const g = stemForms(b, good?.cls ?? ''), f = stemForms(a, good?.cls && finalOf(a.at(-1)) === finalOf(b.at(-1)) ? good.cls : '');
      f.forEach((x, t) => [x].flat().forEach((s, i) => { if (!this.forms.has(s)) this.wrongForms.set(s, { type: t, stem: w, to, right: t ? g[t][Math.min(i, g[t].length - 1)] : g[0] }); }));
    }
  }
  #stem(stem, kind, cls, common, both, tail = false) {
    const add = (c) => {
      const id = this.stems.push({ stem, kind, cls: c, common, tail }) - 1;
      stemForms(stem, c).forEach((x, t) => { for (const s of [x].flat()) { const v = this.forms.get(s); if (v) v.push(id * 4 + t); else this.forms.set(s, [id * 4 + t]); } });
    };
    if (both || !cls) add('');
    for (const c of cls) add(c);
  }
  /** 낱말의 표시(없으면 0) */
  get(w) {
    let lo = 0, hi = this.n - 1;
    const { off, chars } = this, len = w.length, u = this.user.get(w) || 0;
    while (lo <= hi) {
      const m = (lo + hi) >> 1, s = off[m], l = off[m + 1] - s;
      let d = 0;
      for (let k = 0; k < len && k < l; k++) if ((d = w.charCodeAt(k) - chars[s + k])) break;
      if (!d) d = len - l;
      if (!d) return this.flags[m] | u;
      if (d < 0) hi = m - 1; else lo = m + 1;
    }
    return u;
  }
  setUser(list) { this.user = new Map(list.map((w) => [w, F.noun | F.user | F.common])); }
}
