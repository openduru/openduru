// 윈도우 11의 새 오른쪽 단추 메뉴 꾸러미(MSIX)를 만든다. 서명은 하지 않는다.
//   node tools/shellmenu/build.mjs <둘 폴더>
// 윈도우 SDK의 makeappx가 있어야 한다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { leaks, rustFlags } from '../rust-paths.mjs';
import { fourPart } from './family.mjs';

const root = path.resolve(import.meta.dirname, '../..'), crate = path.join(root, 'src-tauri/crates/shellmenu'), to = path.resolve(process.argv[2] || path.join(root, 'dist-menu'));
const run = (cmd, args, env) => { const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } }); if (r.status) { console.error(`멈춤: ${cmd}`); process.exit(1); } };
/** SDK 도구의 가장 새 판 */
export function sdk(name) {
  const base = 'C:/Program Files (x86)/Windows Kits/10/bin', v = fs.readdirSync(base).filter((d) => fs.existsSync(path.join(base, d, 'x64', name))).sort().pop();
  if (!v) throw new Error(`윈도우 SDK의 ${name}이 없습니다`);
  return path.join(base, v, 'x64', name);
}
if (import.meta.filename === process.argv[1] || path.resolve(process.argv[1]) === import.meta.filename) {
  const target = path.join(process.env.CARGO_TARGET_DIR || path.join(crate, 'target'), 'menu');
  run('cargo', ['build', '--release', '--locked', '--manifest-path', path.join(crate, 'Cargo.toml')], { CARGO_TARGET_DIR: target, CARGO_ENCODED_RUSTFLAGS: rustFlags(root) });
  // 모으는 폴더는 한글이 없는 자리에 둔다. 노드의 폴더 지우기가 한글 경로에서 말없이 꺼진다
  const box = path.join(target, 'box'); fs.rmSync(box, { recursive: true, force: true }); fs.mkdirSync(box, { recursive: true }); fs.mkdirSync(to, { recursive: true });
  for (const f of ['openduru_menu.dll', 'openduru-go.exe']) {
    const from = path.join(target, 'release', f), l = leaks(from); if (l.length) { console.error(`${f}에 사용자 폴더 경로가 남았습니다\n${l.join('\n')}`); process.exit(1); }
    fs.copyFileSync(from, path.join(box, f));
  }
  for (const [a, b] of [['Square150x150Logo.png', 'logo150.png'], ['Square44x44Logo.png', 'logo44.png']]) fs.copyFileSync(path.join(root, 'src-tauri/icons', a), path.join(box, b));
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  fs.writeFileSync(path.join(box, 'AppxManifest.xml'), fs.readFileSync(path.join(crate, 'pack/AppxManifest.xml'), 'utf8').replace('{VERSION}', fourPart(version)));
  run(sdk('makeappx.exe'), ['pack', '/o', '/d', box, '/p', path.join(to, 'openduru-menu.msix')]);
  fs.rmSync(box, { recursive: true, force: true }); console.log('메뉴 꾸러미:', path.join(to, 'openduru-menu.msix'));
}
