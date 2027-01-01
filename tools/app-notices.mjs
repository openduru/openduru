// 앱 껍데기(src-tauri)에 들어가는 러스트 라이브러리의 이용 조건을 src-tauri/NOTICES.txt로 모은다: node tools/app-notices.mjs
// 윈도우와 안드로이드에 실제로 들어가는 것만 적는다(만들 때만 쓰는 것은 뺀다). Cargo.lock을 바꾸면 다시 돌린다. tests/notices.test.mjs가 빠진 것을 찾는다
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..'), at = path.join(root, 'src-tauri'), TARGETS = ['x86_64-pc-windows-msvc', 'aarch64-linux-android'];
const run = (...a) => execFileSync('cargo', a, { cwd: at, encoding: 'utf8', maxBuffer: 1 << 28 });
/** 꾸러미에 원문 파일이 없는 MIT는 표준 원문에 만든 이를 적는다 */
const MIT = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').replace(/\r/g, '').replace(/^[\s\S]*?(?=Permission is hereby granted)/, '').trim(), who = (p) => p.authors.join(', ').replace(/ ?<[^>]*>/g, '') || p.repository || p.name;
/** 우리가 쓸 수 있는 조건. MPL-2.0은 고치지 않고 쓰고 소스를 받을 곳을 알린다 */
const OK = /^(MIT|Apache-2\.0( WITH LLVM-exception)?|BSD-[23]-Clause|MPL-2\.0|0BSD|Zlib|Unlicense|CC0-1\.0|Unicode-3\.0|ISC|bzip2-1\.0\.6|MIT-0|BSL-1\.0)$/;
const fits = (x) => x.replace(/[()]/g, '').split(/ AND /).every((part) => part.split(/ OR |\//).some((y) => OK.test(y.trim())));
export function used() {
  const names = new Set(TARGETS.flatMap((t) => run('tree', '--locked', '--target', t, '-e', 'normal,no-proc-macro', '--prefix', 'none', '--format', '{p}').split('\n').map((l) => l.split(' ').slice(0, 2).join(' ')).filter(Boolean)));
  return JSON.parse(run('metadata', '--locked', '--format-version', '1')).packages.filter((p) => names.has(`${p.name} v${p.version}`) && p.source).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const all = used(), wrong = all.filter((p) => !p.license || !fits(p.license)); if (wrong.length) { console.error('이용 조건을 확인하세요:', wrong.map((p) => `${p.name} ${p.license}`).join(', ')); process.exit(1); }
  const texts = new Map(), bare = [];
  for (const p of all) {
    const dir = path.dirname(p.manifest_path), files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(f) && fs.statSync(path.join(dir, f)).isFile());
    const mit = files.filter((f) => /mit/i.test(f)), keep = [...(mit.length ? mit : files.filter((f) => !/notice/i.test(f))), ...files.filter((f) => /notice/i.test(f))];
    if (!keep.length) bare.push(p.name);
    const text = keep.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, '').trim()).join('\n\n') || (/MIT/.test(p.license) ? `MIT License\n\nCopyright (c) ${who(p)}\n\n${MIT}` : `이용 조건: ${p.license}\n만든 이: ${who(p)}`);
    texts.set(text, [...(texts.get(text) || []), p]);
  }
  const line = '='.repeat(72), mpl = all.filter((p) => /MPL/.test(p.license));
  let out = `두루두루 앱(윈도우, 안드로이드)에 들어간 러스트 라이브러리와 이용 조건\n\n${all.map((p) => `- ${p.name} ${p.version} (${p.license}) ${p.repository || ''}`).join('\n')}\n`;
  if (mpl.length) out += `\nMPL-2.0인 것은 고치지 않고 그대로 씁니다. 소스는 아래에서 받을 수 있습니다.\n${mpl.map((p) => `- https://static.crates.io/crates/${p.name}/${p.name}-${p.version}.crate`).join('\n')}\n`;
  for (const [text, list] of texts) out += `\n${line}\n${list.map((p) => `${p.name} ${p.version}`).join(', ')}\n${line}\n${text}\n`;
  fs.writeFileSync(path.join(at, 'NOTICES.txt'), out); console.log(`${all.length}개, 원문 파일이 없는 것 ${bare.length}개: ${bare.join(', ')}`);
}
