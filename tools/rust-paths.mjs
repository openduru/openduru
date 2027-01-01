// 러스트로 만든 파일에는 오류 자리를 알리려고 소스 경로가 들어간다. 그대로 두면 만든 사람의 컴퓨터 사용자 이름과 폴더가 퍼진다.
// 경로 앞부분을 짧은 이름으로 바꾸게 하는 환경 변수를 만든다. 엔진(build.sh)과 앱(tauri.mjs)이 함께 쓴다.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const REPO = path.resolve(import.meta.dirname, '..');
export function rustFlags(root, env = process.env) {
  const home = os.homedir(), cargo = env.CARGO_HOME || path.join(home, '.cargo'), rustup = env.RUSTUP_HOME || path.join(home, '.rustup');
  // 뒤에 적은 것이 먼저 쓰인다: 넓은 자리부터 적는다
  const maps = [[home, '~'], [rustup, 'rustup'], [cargo, 'cargo'], [REPO, 'openduru'], [path.resolve(root), 'src']]; // REPO: 엔진은 옆 폴더(engines/vendor)의 꾸러미도 쓴다
  return [...(env.CARGO_ENCODED_RUSTFLAGS ? env.CARGO_ENCODED_RUSTFLAGS.split('\x1f') : (env.RUSTFLAGS || '').split(' ').filter(Boolean)), ...maps.map(([from, to]) => `--remap-path-prefix=${from}=${to}`)].join('\x1f');
}
/** 러스트가 만든 것을 두는 자리. CARGO_TARGET_DIR로 다른 드라이브에 둘 수 있다 */
export const targetDir = (root, env = process.env) => (env.CARGO_TARGET_DIR ? path.resolve(root, 'src-tauri', env.CARGO_TARGET_DIR) : path.join(root, 'src-tauri/target'));
/** 만든 파일에 사용자 폴더나 이 저장소 폴더의 경로가 남았으면 그 자리들. 집 폴더가 /root면 PDF의 '/Root' 같은 낱말까지 걸리므로 뒤의 빗금까지 본다 */
export function leaks(file) {
  const text = fs.readFileSync(file).toString('latin1').toLowerCase(), low = (s) => Buffer.from(s).toString('latin1').toLowerCase(), out = [];
  for (const h of new Set([os.homedir(), REPO].map(low).flatMap((h) => [h + (h.includes('\\') ? '\\' : '/'), h.replace(/\\/g, '/') + '/']))) for (let i = text.indexOf(h); i >= 0 && out.length < 5; i = text.indexOf(h, i + 1)) out.push(text.slice(i, i + 80).replace(/[^\x20-\x7e]/g, '·'));
  return out;
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [what, at] = process.argv.slice(2);
  if (what === 'flags') process.stdout.write(rustFlags(at));
  else { const l = leaks(at); if (l.length) { console.error(`사용자 폴더 경로가 남았어요: ${at}\n${l.join('\n')}`); process.exit(1); } console.log('경로 확인: 남은 것 없음'); }
}
