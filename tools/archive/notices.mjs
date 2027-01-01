// 따로 짓는 wasm 엔진에 들어간 러스트 라이브러리의 이용 조건을 한 파일로 모은다. MIT·BSD·Apache는 이 글을 함께 실어야 한다.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// 엔진 폴더에서 부른다: node notices.mjs 낼 곳 꾸러미이름 엔진이름
const [, , to, own = 'openduru-archive', title = '압축 엔진'] = process.argv;

const run = (...a) => execFileSync('cargo', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const used = new Set(run('tree', '--locked', '--target', 'wasm32-unknown-unknown', '-e', 'normal,no-proc-macro', '--prefix', 'none', '--format', '{p}').split('\n').map((l) => l.split(' ').slice(0, 2).join(' ')).filter(Boolean));
const all = JSON.parse(run('metadata', '--locked', '--format-version', '1')).packages.filter((p) => used.has(`${p.name} v${p.version}`) && p.name !== own);
all.sort((a, b) => a.name.localeCompare(b.name));

// 우리가 쓸 수 없는 조건이 섞여 들어오면 멈춘다. MPL-2.0은 고치지 않고 쓰고, 소스를 받을 곳을 알려야 한다
const OK = /^(MIT|Apache-2\.0( WITH LLVM-exception)?|BSD-[23]-Clause|MPL-2\.0|0BSD|Zlib|Unlicense|CC0-1\.0|Unicode-3\.0|ISC|bzip2-1\.0\.6|MIT-0)$/;
const fits = (expr) => expr.replace(/[()]/g, '').split(/ AND /).every((part) => part.split(/ OR |\//).some((x) => OK.test(x.trim())));
const wrong = all.filter((p) => !p.license || !fits(p.license));
if (wrong.length) { console.error('이용 조건을 확인하세요:', wrong.map((p) => `${p.name} ${p.license}`).join(', ')); process.exit(1); }

const texts = new Map(); // 같은 글은 한 번만
for (const p of all) {
  const dir = path.dirname(p.manifest_path);
  const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice|unlicense)/i.test(f) && fs.statSync(path.join(dir, f)).isFile());
  // 고를 수 있으면 짧은 MIT 쪽을 싣는다. NOTICE는 늘 싣는다
  const mit = files.filter((f) => /mit/i.test(f)), keep = [...(mit.length ? mit : files.filter((f) => !/notice/i.test(f))), ...files.filter((f) => /notice/i.test(f))];
  const text = keep.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim()).join('\n\n') || `이용 조건: ${p.license}\n만든 이: ${p.authors.join(', ') || p.repository || ''}`;
  if (!texts.has(text)) texts.set(text, []);
  texts.get(text).push(p);
}
const line = '='.repeat(72);
let out = `두루두루 ${title}에 들어간 라이브러리와 이용 조건\n\n${all.map((p) => `- ${p.name} ${p.version} (${p.license}) ${p.repository || ''}`).join('\n')}\n`;
const mpl = all.filter((p) => /MPL/.test(p.license));
if (mpl.length) out += `\nMPL-2.0인 것은 고치지 않고 그대로 썼어요. 소스는 아래에서 받을 수 있어요.\n${mpl.map((p) => `- https://static.crates.io/crates/${p.name}/${p.name}-${p.version}.crate`).join('\n')}\n`;
for (const [text, list] of texts) out += `\n${line}\n${list.map((p) => `${p.name} ${p.version}`).join(', ')}\n${line}\n${text}\n`;
fs.mkdirSync(path.dirname(to), { recursive: true });
fs.writeFileSync(to, out.replace(/\r/g, ''));
console.log(`${all.length}개 라이브러리의 이용 조건을 적었어요`);
