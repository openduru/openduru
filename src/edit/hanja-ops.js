// 한자 바꾸기: 사전 읽기와 글 자리 셈. 화면(DOM)을 모른다. 자료는 public/hanja/hanja.txt(libhangul, BSD 3조항)
import { at, cmp } from './doc-ops.js';

const KO = /[가-힣]/, HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/, LONG = 10;
/** 두음법칙을 입힌 첫소리: 녀→여, 로→노, 량→양 */
export function initialSound(c) {
  const n = c.charCodeAt(0) - 0xac00, cho = Math.floor(n / 588), v = Math.floor((n % 588) / 28), y = [2, 3, 6, 7, 12, 17, 20].includes(v);
  if (cho === 5) return String.fromCharCode(0xac00 + (y ? 11 : 2) * 588 + (n % 588));
  if (cho === 2 && y) return String.fromCharCode(0xac00 + 11 * 588 + (n % 588));
  return c;
}
export class Hanja {
  constructor(text) {
    this.ones = new Map(); this.words = new Map(); this.sound = new Map(); this.mean = new Map(); this.read = new Map();
    for (const line of text.split(/\r?\n/)) { // 윈도우에서 받은 저장소는 자료의 줄 끝이 CRLF다
      const t = line.indexOf('\t');
      if (t < 1 || line[0] === '#') continue;
      const ko = line.slice(0, t), rest = line.slice(t + 1);
      if (t > 1) { this.words.set(ko, rest); continue; }
      const list = rest.split('|').map((s) => { const [h] = s; return { h, t: s.slice(h.length) }; });
      this.ones.set(ko, list);
      for (const { h, t: m } of list) { (this.sound.get(h) || this.sound.set(h, []).get(h)).push(ko); if (m && !this.mean.has(h)) this.mean.set(h, m); }
    }
  }
  /** 내가 등록한 낱말 [{ ko, han }]. 사전의 것보다 앞에 보인다 */
  setMine(list) { this.mine = new Map(); this.read.clear(); for (const { ko, han } of list) (this.mine.get(ko) || this.mine.set(ko, []).get(ko)).push(han); }
  /** 한글 낱말 → [{ h: 한자, t: 뜻 }] */
  lookup(ko) {
    const mine = this.mine?.get(ko);
    if (!mine) return this.#known(ko);
    return [...mine.map((h) => ({ h, t: '내 낱말' })), ...this.#known(ko).filter((x) => !mine.includes(x.h))];
  }
  #known(ko) {
    if (ko.length === 1) return this.ones.get(ko) || [];
    const w = this.words.get(ko);
    return w ? w.split(',').map((h) => ({ h, t: [...h].map((c) => (this.mean.get(c) || '').split(',')[0].trim()).filter(Boolean).join(' · ') })) : [];
  }
  /** 한 글자의 소리들(첫 자리면 두음법칙을 입혀서). 앞이 더 흔한 소리 */
  sounds(h, first = false) {
    const all = this.sound.get(h) || [], soft = new Set(all.map(initialSound).filter((c, i) => c !== all[i]));
    const base = all.filter((c) => !soft.has(c) || initialSound(c) !== c); // '여(女)'처럼 두음법칙으로 생긴 소리는 뺀다
    const m = this.mean.get(h) || '', named = base.filter((c) => new RegExp(`${c}(?:$|[,\\s])`).test(m));
    const list = [...new Set([...named, ...base])];
    return first ? [...new Set(list.map(initialSound))] : list;
  }
  /** 한자로 된 글 → 한글. 사전에 있는 낱말을 먼저 보고 나머지는 한 글자씩 */
  toHangul(text) {
    if (!this.read.size) for (const [ko, list] of this.words) for (const h of list.split(',')) { const old = this.read.get(h); if (!old || (initialSound(old[0]) !== old[0] && initialSound(ko[0]) === ko[0])) this.read.set(h, ko); } // '녀자'보다 '여자'
    for (const [ko, list] of this.mine || []) for (const h of list) if ([...h].length > 1) this.read.set(h, ko);
    const s = [...text];
    let out = '';
    for (let i = 0; i < s.length;) {
      let n = Math.min(LONG, s.length - i);
      while (n > 1 && !this.read.has(s.slice(i, i + n).join(''))) n--;
      if (n > 1) { out += this.read.get(s.slice(i, i + n).join('')); i += n; continue; }
      out += this.sounds(s[i], i === 0 || !HAN.test(s[i - 1]))[0] || s[i]; i++;
    }
    return out;
  }
  /** 새김이나 소리로 찾기: '집가', '집', '가' */
  byMeaning(q, limit = 300) {
    const want = q.replace(/\s/g, ''), out = [], rest = [];
    if (!want) return out;
    for (const [h, m] of this.mean) {
      const names = m.split(',').map((s) => s.replace(/\s/g, ''));
      if (names.includes(want) || (want.length === 1 && this.sound.get(h)?.includes(want))) out.push({ h, t: m });
      else if (names.some((s) => s.startsWith(want))) rest.push({ h, t: m });
    }
    return [...out, ...rest].slice(0, limit);
  }
}

/** 완성형(KS X 1001)에 든 한자인가 */
let ks = null;
export function isKs(h) {
  if (!ks) { ks = new Set(); const d = new TextDecoder('euc-kr'), b = new Uint8Array(2); for (let r = 0xca; r <= 0xfd; r++) for (let c = 0xa1; c <= 0xfe; c++) { b[0] = r; b[1] = c; ks.add(d.decode(b).normalize('NFC')); } }
  return ks.has(h.normalize('NFC'));
}

/** 커서에 걸린 한자나 한글 → { kind: 'han' | 'ko', words: [[시작, 끝]] }(앞의 것이 더 알맞다), 없으면 null */
export function wordsAt(dict, text, off) {
  const run = (re) => { let s = off, e = off; while (s > 0 && re.test(text[s - 1])) s--; while (e < text.length && re.test(text[e])) e++; return [s, e]; };
  if (HAN.test(text[off - 1] || '') || (!KO.test(text[off - 1] || '') && HAN.test(text[off] || ''))) return { kind: 'han', words: [run(HAN)] };
  const [s, e] = run(KO);
  if (s === e) return null;
  const words = [], add = (a, b) => { if (b > a && b - a <= LONG && dict.lookup(text.slice(a, b)).length && !words.some(([x, y]) => x === a && y === b)) words.push([a, b]); };
  for (let a = Math.max(s, off - LONG); a < off - 1; a++) add(a, off); // 커서 바로 앞에서 끝나는 낱말, 긴 것부터
  const more = [];
  for (let a = s; a <= Math.min(off, e - 1); a++) for (let b = Math.max(off, a + 1); b <= Math.min(e, a + LONG); b++) if (b > off && b - a > 1) more.push([a, b]);
  more.sort((x, y) => y[1] - y[0] - (x[1] - x[0]) || x[0] - y[0]).forEach(([a, b]) => add(a, b));
  if (off > s) add(off - 1, off); else add(off, off + 1);
  return words.length ? { kind: 'ko', words } : null;
}
/** 고른 글에서 차례로 바꿀 다음 한글 낱말 [시작, 끝]. 두 글자부터 긴 것을 먼저, 고른 것이 한 글자뿐이면 그 글자 */
export function nextWord(dict, text, from, end) {
  if (end - from === 1 && dict.lookup(text.slice(from, end)).length) return [from, end];
  for (let s = from; s < end; s++) for (let n = Math.min(LONG, end - s); n > 1; n--) if (dict.lookup(text.slice(s, s + n)).length) return [s, s + n];
  return null;
}

export const FORMS = [['han', '漢字'], ['han-ko', '漢字(한글)'], ['ko-han', '한글(漢字)']];
export const shaped = (form, han, ko) => (form === 'han-ko' ? `${han}(${ko})` : form === 'ko-han' ? `${ko}(${han})` : han);
/** p.para의 s~e 글자를 text로 바꾸고 모양은 그대로 둔다. 바꾼 뒤 자리 */
export function swapText(ops, p, s, e, text) {
  const a = at(p, p.para, s), shape = ops.charShape(a);
  ops.replaceShort(a, e - s, text);
  const end = at(p, p.para, s + text.length);
  ops.applyCharShape(a, end, shape);
  return end;
}
/** a~b의 한자를 모두 한글로. form: 'ko' | 'han-ko'. 바꾼 낱말 수 */
export function allToHangul(ops, dict, a, b, form = 'ko') {
  if (cmp(a, b) > 0) [a, b] = [b, a];
  let n = 0;
  for (let para = a.para; para <= b.para; para++) {
    const q = at(a, para, 0), text = ops.text(q), s = para === a.para ? a.off : 0, e = para === b.para ? b.off : text.length;
    for (const m of [...text.slice(s, e).matchAll(new RegExp(`${HAN.source}+`, 'g'))].reverse()) {
      const ko = dict.toHangul(m[0]);
      if (ko === m[0]) continue;
      swapText(ops, q, s + m.index, s + m.index + m[0].length, form === 'han-ko' ? `${m[0]}(${ko})` : ko);
      n++;
    }
  }
  return n;
}
