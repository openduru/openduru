// 한자 바꾸기 자료를 만든다: libhangul의 hanja.txt(BSD 3조항) → public/hanja/hanja.txt
// 쓰는 법: node tools/make-hanja.mjs 받은_hanja.txt
// 줄 꼴: 한 글자는 '가<탭>可옳을 가|家집 가', 낱말은 '국가<탭>國家,國歌'. 뜻이 다른 같은 한자는 한 번만 적는다.
import fs from 'node:fs';
const src = fs.readFileSync(process.argv[2], 'utf8').split('\n'), head = [], ones = new Map(), words = new Map();
for (const line of src) {
  if (line.startsWith('#')) { head.push(line.trimEnd()); continue; }
  const [ko, han, mean = ''] = line.trimEnd().split(':');
  if (!han || !/^[가-힣]+$/.test(ko)) continue;
  const n = [...han].length;
  if ([...ko].length === 1 && n === 1) { const m = ones.get(ko) || ones.set(ko, new Map()).get(ko); if (!m.has(han)) m.set(han, mean.replace(/[|\t]/g, ' ').trim()); }
  else if ([...ko].length > 1 && n === [...ko].length && !/[,|\t]/.test(han)) (words.get(ko) || words.set(ko, new Set()).get(ko)).add(han);
}
const out = [...head, '# 오픈두루가 줄 꼴을 바꾸고 한글이 섞이지 않은 줄만 남겼다.', '',
  ...[...ones].map(([k, m]) => `${k}\t${[...m].map(([h, t]) => h + t).join('|')}`),
  ...[...words].map(([k, s]) => `${k}\t${[...s].join(',')}`)];
fs.mkdirSync('public/hanja', { recursive: true });
fs.writeFileSync('public/hanja/hanja.txt', out.join('\n') + '\n');
console.log(`한 글자 ${ones.size}음 ${[...ones.values()].reduce((a, m) => a + m.size, 0)}자, 낱말 ${words.size}개`);
