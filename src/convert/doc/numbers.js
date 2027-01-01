// 번호 문단의 번호를 글자로 적는다(텍스트·웹 문서용)
const HAN = '가나다라마바사아자차카타파하', CHO = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ', DIGIT = '일이삼사오육칠팔구', IDEO = '一二三四五六七八九';
const roman = (n) => [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((s, [v, t]) => { while (n >= v) { s += t; n -= v; } return s; }, '');
const letters = (n, set) => set[(n - 1) % set.length].repeat(Math.ceil(n / set.length));
const counted = (n, one, ten, hundred) => { if (n > 999) return `${n}`; let s = ''; for (const [v, t] of [[100, hundred], [10, ten]]) { const d = Math.floor(n / v); if (d) s += (d > 1 ? one[d - 1] : '') + t; n %= v; } return s + (n ? one[n - 1] : ''); };

export function numberText(n, fmt) {
  if (fmt === 'none') return ''; if (!(n >= 1 && n < 4000)) return `${n}`;
  switch (fmt) {
    case 'upperRoman': return roman(n); case 'lowerRoman': return roman(n).toLowerCase();
    case 'upperLetter': return letters(n, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'); case 'lowerLetter': return letters(n, 'abcdefghijklmnopqrstuvwxyz');
    case 'ganada': return letters(n, HAN); case 'chosung': return letters(n, CHO);
    case 'decimalEnclosedCircle': case 'decimalEnclosedCircleChinese': return n <= 20 ? String.fromCodePoint(0x245f + n) : n <= 35 ? String.fromCodePoint(0x3251 + n - 21) : n <= 50 ? String.fromCodePoint(0x32b1 + n - 36) : `(${n})`;
    case 'decimalZero': return `${n}`.padStart(2, '0');
    case 'koreanCounting': case 'koreanDigital': return counted(n, DIGIT, '십', '백');
    case 'ideographDigital': case 'japaneseCounting': case 'chineseCounting': case 'taiwaneseCounting': return counted(n, IDEO, '十', '百');
    default: return `${n}`;
  }
}

/** 문서를 차례로 읽으며 번호를 센다 */
export class Counter {
  constructor() { this.at = new Map(); }
  next(list) {
    if (!list) return ''; if (list.kind === 'bullet') return list.text || '•';
    if (!this.at.has(list.id)) this.at.set(list.id, []); const now = this.at.get(list.id), lv = list.level || 0, start = (i) => list.levels[i]?.start ?? 1;
    now[lv] = now[lv] === undefined ? start(lv) : now[lv] + 1; now.length = lv + 1; for (let i = 0; i < lv; i++) if (now[i] === undefined) now[i] = start(i);
    return (list.levels[lv]?.text || '').replace(/%(\d)/g, (m, d) => (d - 1 <= lv ? numberText(now[d - 1], list.levels[d - 1]?.fmt) : ''));
  }
}
