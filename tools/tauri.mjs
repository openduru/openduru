// npm run tauri … : 만든 파일에 이 컴퓨터의 폴더 이름이 남지 않게 하고 tauri를 부른다
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rustFlags, leaks, targetDir } from './rust-paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2), build = args[0] === 'build';
// 윈도우 앱이면 ODT 도우미(32비트)부터. 안드로이드와 아이폰은 쓰지 않는다
if ((build || args[0] === 'dev') && (process.platform === 'win32' || args.some((a) => a.includes('windows')))) { const h = spawnSync(process.execPath, [path.join(root, 'tools/odt/build.mjs')], { cwd: root, stdio: 'inherit' }); if (h.status) process.exit(1); }
const env = build ? { ...process.env, CARGO_ENCODED_RUSTFLAGS: rustFlags(root) } : process.env;
const r = spawnSync(process.execPath, [path.join(root, 'node_modules/@tauri-apps/cli/tauri.js'), ...args], { cwd: root, env, stdio: 'inherit' });
const exe = path.join(targetDir(root), 'release/openduru.exe');
if (build && !r.status && fs.existsSync(exe)) { const l = leaks(exe); if (l.length) { console.error(`\n만든 파일에 사용자 폴더 경로가 남았어요. 이대로 내보내지 마세요.\n${l.join('\n')}`); process.exit(1); } console.log('경로 확인: 남은 것 없음'); }
process.exit(r.status ?? 1);
