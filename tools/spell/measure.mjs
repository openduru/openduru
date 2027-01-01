// 맞춤법 엔진의 정확도를 잰다: node tools/spell/measure.mjs [보기]
// 1) 우리가 지은 틀린 문장·맞는 문장  2) 맞는 문장을 규칙대로 틀리게 만든 것. 넷 중 하나는 떼어 두고 수치만 본다.
import fs from 'node:fs'; import zlib from 'node:zlib';
import { Checker } from '../../src/spell/checker.js';
import { finalOf, join, split, withFinal } from '../../src/spell/hangul.js';

const root = new URL('../../', import.meta.url), read = (p) => fs.readFileSync(new URL(p, root), 'utf8').trim().split(/\r?\n/);
export const wrong = () => read('tests/fixtures/spell/wrong.tsv').map((l) => l.split('\t')), right = () => read('tests/fixtures/spell/right.txt');
export const apply = (t, hs) => { for (const h of [...hs].reverse()) t = t.slice(0, h.from) + h.alts[0] + t.slice(h.to); return t; };
const span = (a, b) => { let i = 0, j = 0; while (a[i] === b[i] && i < a.length) i++; while (a.at(-1 - j) === b.at(-1 - j) && j < Math.min(a.length, b.length) - i) j++; return [i, Math.max(i + 1, a.length - j)]; };

/** 맞는 문장 하나를 한 군데씩 틀리게 만든 것들: [갈래, 틀린 문장, 맞는 문장] */
export function* spoil(s) {
  for (const m of s.matchAll(/ /g)) { const a = s.slice(0, m.index).split(' ').at(-1), b = s.slice(m.index + 1).split(' ')[0]; if (/^[가-힣]{2,}$/.test(a) && /^[가-힣]{2,}[.,?!]?$/.test(b)) yield ['붙여 쓰기', s.slice(0, m.index) + s.slice(m.index + 1), s]; }
  for (const m of s.matchAll(/([가-힣]{2,})([을를은는과와])(?= )/g)) { const w = { 을: '를', 를: '을', 은: '는', 는: '은', 과: '와', 와: '과' }[m[2]], i = m.index + m[1].length; if (!!finalOf(m[1].at(-1)) === '을은과'.includes(m[2])) yield ['조사', s.slice(0, i) + w + s.slice(i + 1), s]; }
  for (let i = 0; i < s.length; i++) {
    const p = split(s[i]); if (!p) continue;
    const [c, v, f] = p, put = (x) => s.slice(0, i) + x + s.slice(i + 1), sw = { ㅐ: 'ㅔ', ㅔ: 'ㅐ', ㅚ: 'ㅙ', ㅙ: 'ㅚ' }[v];
    if (sw && /[가-힣]/.test(s[i - 1] || '') && /[가-힣]/.test(s[i + 1] || '')) yield ['비슷한 소리', put(join(c, sw, f)), s];
    if (f === 'ㅆ') yield ['받침 ㅆ', put(withFinal(s[i], 'ㅅ')), s];
    if ('ㅄㄶㅀㄺㄼ'.includes(f || 'x')) yield ['겹받침', put(withFinal(s[i], { ㅄ: 'ㅂ', ㄶ: 'ㄴ', ㅀ: 'ㄹ', ㄺ: 'ㄱ', ㄼ: 'ㄹ' }[f])), s];
    const n = s[i + 1] && split(s[i + 1]);
    if (f && n && n[0] === 'ㅇ' && 'ㄱㄴㄷㄹㅁㅂㅅㅈㅊㅌㅍ'.includes(f)) yield ['소리 나는 대로', s.slice(0, i) + withFinal(s[i], '') + join(f, n[1], n[2]) + s.slice(i + 2), s];
  }
}

/** pick(i)가 참인 것만 잰다. check: 글 → 결과 */
export function measure(check, pick) {
  const out = { kinds: {}, wrong: 0, right: 0, falseSure: 0, falseSoft: 0, miss: [], bad: [], badSure: [], falses: [] };
  const one = (kind, a, b) => {
    const k = (out.kinds[kind] ||= { n: 0, hit: 0, sure: 0, sureRight: 0, fix: 0, first: 0 }), hs = check(a), [s, e] = span(a, b), h = hs.filter((x) => x.from <= e && x.to >= s);
    k.n++; if (h.length) k.hit++; else out.miss.push(`${kind}: ${a}`);
    const ok = apply(a, hs) === b; if (ok) k.fix++; else if (h.length) out.bad.push(`${kind}: ${a} ⇒ ${apply(a, hs)} (${hs.map((x) => x.rule + (x.sure ? '!' : ''))})`);
    const sure = hs.filter((x) => x.sure); if (sure.length) { k.sure++; if (apply(a, sure) === b) k.sureRight++; else out.badSure.push(`${kind}: ${a} ⇒ ${apply(a, sure)} (${sure.map((x) => x.rule)})`); }
  };
  const W = wrong(), G = right();
  W.forEach(([a, b], i) => { if (pick(i)) { out.wrong++; one('지은 문장', a, b); } });
  G.forEach((s, i) => { if (!pick(i)) return; out.right++; const hs = check(s); if (hs.some((x) => x.sure)) out.falseSure++; else if (hs.length) out.falseSoft++; if (hs.length) out.falses.push(`${s} ⇒ ${hs.map((x) => `${x.word}→${x.alts[0]}(${x.rule}${x.sure ? '!' : ''})`)}`); for (const [k, a, b] of spoil(s)) one(k, a, b); });
  return out;
}
export const load = () => new Checker(zlib.gunzipSync(fs.readFileSync(new URL('public/spell/ko.dic', root))).toString());

if (process.argv[1]?.endsWith('measure.mjs')) {
  const c = load(), show = process.argv[2];
  for (const [name, pick] of [['고치며 본 것', (i) => i % 4 !== 3], ['떼어 둔 것', (i) => i % 4 === 3]]) {
    const r = measure((t) => c.check(t), pick);
    console.log(`[${name}] 맞는 문장 ${r.right}개 가운데 확실로 잘못 짚음 ${r.falseSure}, 의심으로 잘못 짚음 ${r.falseSoft}`);
    for (const [k, v] of Object.entries(r.kinds)) console.log(`  ${k}: ${v.n}개, 찾음 ${(v.hit / v.n * 100).toFixed(1)}%, 바르게 고침 ${(v.fix / v.n * 100).toFixed(1)}%, 확실 ${v.sure} (바로 고치면 맞음 ${(v.sureRight / (v.sure || 1) * 100).toFixed(1)}%)`);
    if (show && name[0] === '고') { const some = (l) => l.filter((_, i) => i % Math.ceil(l.length / 60) === 0).join('\n  '); console.log('못 찾음\n  ' + some(r.miss) + '\n다르게 고침\n  ' + some(r.bad) + '\n잘못 짚음\n  ' + r.falses.join('\n  ')); }
  }
}
