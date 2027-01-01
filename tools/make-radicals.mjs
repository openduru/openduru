// 부수·획수 자료를 만든다: 유니코드 한자 자료(Unihan)의 kRSUnicode·kTotalStrokes·kAlternateTotalStrokes → public/hanja/radicals.txt
// 쓰는 법: node tools/make-radicals.mjs Unihan을_푼_폴더 CJKRadicals.txt license.txt
// 받는 곳: https://www.unicode.org/Public/UCD/latest/ucd/ (Unihan.zip, CJKRadicals.txt), https://www.unicode.org/license.txt
// 줄 꼴: '@<탭>부수 214자', 그 아래 '부수 번호<탭>나머지 획<탭>모두 몇 획(여럿이면 쉼표)<탭>한자들'
import fs from 'node:fs';
import path from 'node:path';
const [dir, radicalFile, licenseFile] = process.argv.slice(2);
const inRange = (c) => (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x4e00 && c <= 0x9fff);
const rs = new Map(), total = new Map(), put = (m, c) => m.get(c) || m.set(c, new Set()).get(c);
for (const f of fs.readdirSync(dir).filter((n) => /^Unihan_.*\.txt$/.test(n))) {
  for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    const m = /^U\+([0-9A-F]+)\t(kRSUnicode|kTotalStrokes|kAlternateTotalStrokes)\t(.+)$/.exec(line.trimEnd());
    if (!m) continue;
    const c = parseInt(m[1], 16);
    if (!inRange(c)) continue;
    for (const v of m[3].split(' ')) {
      if (m[2] === 'kRSUnicode') { const [r, n] = v.split('.'); put(rs, c).add(`${parseInt(r, 10)}\t${Math.max(0, Number(n))}`); }
      // 나라마다 획수가 다르면 한국(K) 것도 함께 넣어 어느 쪽으로 세어도 찾게 한다
      else if (m[2] === 'kTotalStrokes') put(total, c).add(Number(v));
      else { const [n, who = ''] = v.split(':'); if (who.includes('K')) put(total, c).add(Number(n)); }
    }
  }
}
const heads = [];
for (const line of fs.readFileSync(radicalFile, 'utf8').split('\n')) { const m = /^(\d+); [0-9A-F]*; ([0-9A-F]+)/.exec(line); if (m) heads[m[1] - 1] = String.fromCodePoint(parseInt(m[2], 16)); }
if (heads.length !== 214 || heads.includes(undefined)) throw new Error('부수가 214자가 아님');
const lines = new Map();
for (const c of [...rs.keys()].sort((a, b) => (a < 0x4e00) - (b < 0x4e00) || a - b)) {
  const t = [...(total.get(c) || [])].sort((a, b) => a - b).join(',');
  for (const k of rs.get(c)) { const key = `${k}\t${t}`; lines.set(key, (lines.get(key) || '') + String.fromCodePoint(c)); }
}
const order = ([a], [b]) => { const x = a.split('\t'), y = b.split('\t'); return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2], 'en', { numeric: true }); };
const version = /CJKRadicals-([\d.]+)\.txt/.exec(fs.readFileSync(radicalFile, 'utf8'))?.[1];
const out = [`# Unicode Han Database ${version}의 kRSUnicode, kTotalStrokes, kAlternateTotalStrokes와 CJKRadicals.txt에서 부수와 획수만 뽑아 줄 꼴을 바꾼 것.`, '#',
  ...fs.readFileSync(licenseFile, 'utf8').trimEnd().split(/\r?\n/).map((l) => `# ${l}`.trimEnd()), '', `@\t${heads.join('')}`, ...[...lines].sort(order).map(([k, v]) => `${k}\t${v}`)];
fs.writeFileSync('public/hanja/radicals.txt', out.join('\n') + '\n');
console.log(`유니코드 ${version}, 한자 ${rs.size}자, 줄 ${lines.size}개`);
