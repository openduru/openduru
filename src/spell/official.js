// 공문서 살피기. 문단들의 글을 받아 「행정업무의 운영 및 혁신에 관한 규정」 제7조와 같은 규칙 시행규칙 제2조·제4조에 견준다.
// 틀렸다고 하지 않고 권하기만 한다(kind: 'official', sure: false). 켰을 때 F8 창에서만 보인다.

const NUM = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
/** 금액을 한글로: 113560 → 일십일만삼천오백육십. 시행규칙의 보기처럼 '일'도 적는다 */
export function hangulMoney(n) {
  if (!n) return '영';
  let s = '';
  for (const [unit, name] of [[1e16, '경'], [1e12, '조'], [1e8, '억'], [1e4, '만'], [1, '']]) {
    const k = Math.floor(n / unit) % 10000; if (!k) continue;
    [[1000, '천'], [100, '백'], [10, '십'], [1, '']].forEach(([u, m]) => { const d = Math.floor(k / u) % 10; if (d) s += NUM[d] + m; });
    s += name;
  }
  return s;
}
const loose = (s) => s.replace(/\s/g, '').replace(/일(?=[십백천])/g, '').replace(/^일(?=만)/, ''); // 일십·십, 일만·만을 같게 본다
const digits = (s) => Number(s.replace(/,/g, '')), comma = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

// 항목 기호의 차례: 1. 가. 1) 가) (1) (가) ① ㉮
const GA = '가나다라마바사아자차카타파하', CIRCLE = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳', ROUND = '㉮㉯㉰㉱㉲㉳㉴㉵㉶㉷㉸㉹㉺㉻';
const LEVELS = [
  [/^(\d{1,2})\.(?=\s)/, (n) => `${n}.`], [/^([가-하])\.(?=\s)/, (n) => `${GA[n - 1]}.`], [/^(\d{1,2})\)(?=\s)/, (n) => `${n})`], [/^([가-하])\)(?=\s)/, (n) => `${GA[n - 1]})`],
  [/^\((\d{1,2})\)(?=\s)/, (n) => `(${n})`], [/^\(([가-하])\)(?=\s)/, (n) => `(${GA[n - 1]})`], [/^([①-⑳])/, (n) => CIRCLE[n - 1]], [/^([㉮-㉻])/, (n) => ROUND[n - 1]],
];
/** 문단 앞의 항목 기호 { level, n, from, to } */
export function marker(t) {
  const from = /^\s*/.exec(t)[0].length, s = t.slice(from);
  for (const [level, [re]] of LEVELS.entries()) {
    const m = re.exec(s); if (!m) continue;
    const n = /\d/.test(m[1]) ? Number(m[1]) : Math.max(GA.indexOf(m[1]), CIRCLE.indexOf(m[1]), ROUND.indexOf(m[1])) + 1;
    return n > 0 ? { level, n, from, to: from + m[0].length } : null;
  }
  return null;
}

/** 문단 하나 안에서 볼 수 있는 것 */
function inLine(t, add) {
  for (const m of t.matchAll(/(?<!\d)(\d{4})년 ?(\d{1,2})월(?: ?(\d{1,2})일)?(?!\s?[가-힣]*(?:호|차))/g)) if (m[3]) add(m.index, m[0].length, `${m[1]}. ${m[2]}. ${m[3]}.`, '공문서의 날짜는 연·월·일 글자 대신 온점을 찍어 적습니다. (규정 제7조)', 'date');
  for (const m of t.matchAll(/(?<!\d년 ?|\d)(\d{1,2})월 ?(\d{1,2})일(?!간|째)/g)) add(m.index, m[0].length, `${m[1]}. ${m[2]}.`, '공문서의 날짜는 월·일 글자 대신 온점을 찍어 적습니다. (규정 제7조)', 'date');
  for (const m of t.matchAll(/(?<![\d.])((?:19|20)\d{2})\. ?(\d{1,2})\. ?(\d{1,2})(\.?)(?![\d.])/g)) { const to = `${m[1]}. ${m[2]}. ${m[3]}.`; if (m[0] !== to && Number(m[2]) <= 12 && Number(m[3]) <= 31) add(m.index, m[0].length, to, '연·월·일마다 온점을 찍고 한 칸씩 띕니다. 마지막 ‘일’ 뒤에도 찍습니다.', 'date'); }
  for (const m of t.matchAll(/(?:(오전|오후|낮|밤|저녁|새벽|아침) ?)?(?<!\d)(\d{1,2})시(?!간|군|도|민|험|작|장|스|행|범|설|리|기)(?: ?(\d{1,2})분)?(?!\d)/g)) {
    let h = Number(m[2]); const min = Number(m[3] || 0);
    if (h > 24 || min > 59 || (!m[1] && !m[3] && h < 13)) continue; // '3시'만으로는 오전인지 알 수 없다
    if (h < 12 && /오후|저녁/.test(m[1])) h += 12; else if (h < 12 && m[1] === '밤' && h > 5) h += 12; else if (h < 5 && m[1] === '낮') h += 12; else if (h === 12 && /오전|새벽|밤/.test(m[1] || '')) h = 0;
    if (!m[1] && h < 8) continue; // '3시 30분'은 오후일 수 있다
    add(m.index, m[0].length, `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, '공문서의 시각은 24시각제로 적고 시와 분 사이에 쌍점을 찍습니다. (규정 제7조)', 'time');
  }
  for (const m of t.matchAll(/(?<![가-힣])금 ?(\d[\d,]*) ?원정?(?: ?\(금? ?([일이삼사오육칠팔구십백천만억조영 ]+)원정?\))?/g)) {
    const n = digits(m[1]), to = `금${comma(n)}원(금${hangulMoney(n)}원)`;
    if (!n || n > 1e16) continue;
    if (!m[2]) add(m.index, m[0].length, to, '공문서의 금액은 숫자 뒤 괄호에 한글로도 적습니다. (시행규칙 제2조)', 'money');
    else if (loose(m[2]) !== loose(hangulMoney(n))) add(m.index, m[0].length, to, '숫자와 한글로 적은 금액이 서로 다릅니다.', 'money');
  }
  for (const m of t.matchAll(/(?<![\d,.])(\d{5,})(?= ?원(?![가-힣]))/g)) add(m.index, m[0].length, comma(Number(m[1])), '큰 수는 세 자리마다 쉼표를 찍으면 읽기 쉽습니다.', 'comma');
}

/**
 * 글들을 살펴 글마다의 결과를 돌려준다. texts: 문서 차례의 문단 글, same(i, j): 두 문단이 같은 상자(본문·칸)에 있는가
 * 결과: checker.js와 같은 꼴
 */
export function official(texts, same = () => true) {
  const out = texts.map(() => []);
  const put = (i) => (from, len, to, why, rule) => { const word = texts[i].slice(from, from + len); if (word !== to) out[i].push({ from, to: from + len, word, alts: [to], kind: 'official', sure: false, why, rule: `official.${rule}` }); };
  const law = texts.filter((t) => /^\s*제\d+조(의\d+)?\(/.test(t)).length > 2; // 법령·규정·약관은 항목 쓰는 법이 다르다
  let stack = [], last = -1, end = -1, attach = -1;
  texts.forEach((t, i) => {
    const add = put(i); inLine(t, add);
    if (/^\s*붙\s*임\s/.test(t)) attach = i;
    else if (attach >= 0 && attach === i - 1 && /^\s*\d{1,2}\. .*부\.?\s*(끝\.?)?\s*$/.test(t) && same(attach, i)) attach = i;
    const e = /(\s*)끝(\.?)\s*$/.exec(t);
    if (e && (e.index === 0 || /[.\])]$/.test(t.slice(0, e.index)))) {
      end = i;
      if (e.index > 0 && (e[1].replace(/[\u3000\u2003]/g, '  ').length !== 2 || !e[2])) add(e.index, e[0].trimEnd().length, '  끝.', '마지막 글자에서 한 글자(빈칸 두 번)를 띄우고 ‘끝.’을 적습니다. (시행규칙 제4조)', 'end');
    }
    const m = !law && marker(t); if (!m) return;
    if (last >= 0 && !same(last, i)) stack = [];
    last = i;
    const top = stack.at(-1);
    if (top && m.level > top.level + 1 && top.n && m.n === 1) { add(m.from, m.to - m.from, LEVELS[top.level + 1][1](1), '항목은 1. 가. 1) 가) (1) (가) ① ㉮ 차례로 내려갑니다. (시행규칙 제2조)', 'level'); }
    while (stack.length && stack.at(-1).level > m.level) stack.pop();
    const now = stack.at(-1);
    if (now?.level === m.level) {
      if (m.n !== now.n + 1 && m.n !== 1 && m.n - now.n < 4 && LEVELS[m.level][1](now.n + 1)) add(m.from, m.to - m.from, LEVELS[m.level][1](now.n + 1), m.n === now.n ? '같은 항목 번호가 두 번 나옵니다.' : '항목 번호의 차례가 맞지 않습니다.', 'order');
      now.n = m.n;
    } else stack.push({ level: m.level, n: m.n });
  });
  if (attach >= 0 && end < 0 && /\d\s?부\.?\s*$/.test(texts[attach])) { const t = texts[attach].trimEnd(), tail = /\S+$/.exec(t); if (tail) put(attach)(tail.index, tail[0].length, `${tail[0]}${tail[0].endsWith('.') ? '' : '.'}  끝.`, '붙임이 있으면 붙임의 마지막 글자 뒤에 ‘끝.’을 적습니다. (시행규칙 제4조)', 'end'); }
  return out.map((l) => { const done = []; for (const h of l) if (!done.some((d) => h.from < d.to && h.to > d.from)) done.push(h); return done.sort((a, b) => a.from - b.from); });
}
