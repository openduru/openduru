// 플레이에 올릴 파일을 업로드 열쇠로 서명한다. 열쇠의 주인이 자기 컴퓨터에서 직접 돌린다.
//   node tools/android/sign-play.mjs key    업로드 열쇠 만들기(처음 한 번)
//   node tools/android/sign-play.mjs save   암호를 잠가 두기(한 번). 그 뒤로는 묻지 않고 서명하고, build.mjs --play도 끝에 저절로 서명한다
//   node tools/android/sign-play.mjs forget 잠가 둔 암호 지우기
//   node tools/android/sign-play.mjs        dist-android의 가장 새 AAB에 서명
// 열쇠와 암호는 저장소 밖(사용자 폴더의 openduru-keys)에 둔다. 암호는 윈도우가 이 계정의 것으로 잠그므로(DPAPI), 파일을 옮겨도 다른 계정이나 다른 PC에서는 풀리지 않는다.
// 잠가 두지 않았으면 자바 도구가 직접 묻는다. 암호는 명령줄이나 화면, 기록에 적지 않고 서명하는 프로그램에만 환경 변수로 건넨다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), dir = path.join(root, 'dist-android'), ALIAS = 'openduru-upload';
const keys = process.env.OPENDURU_KEYS || path.join(os.homedir(), 'openduru-keys'), store = path.join(keys, 'upload.jks'), locked = path.join(keys, 'upload.pass');
const VIA = 'OPENDURU_UPLOAD_PASS', given = ['-storepass:env', VIA];
const stop = (m) => { console.error(`\n${m}`); process.exit(1); };
const java = [process.env.JAVA_HOME, 'C:/Program Files/Android/Android Studio/jbr'].find((d) => d && fs.existsSync(path.join(d, 'bin'))), exe = (n) => (java ? path.join(java, 'bin', process.platform === 'win32' ? `${n}.exe` : n) : n);
const run = (name, args, { pass, quiet } = {}) => { const r = spawnSync(exe(name), args, { stdio: quiet ? 'ignore' : 'inherit', env: pass ? { ...process.env, [VIA]: pass } : process.env }); if (r.error) stop(`${name}을(를) 찾지 못했습니다. JAVA_HOME에 JDK 폴더를 적어 주십시오.`); return r.status === 0; };
const inside = path.relative(root, store); if (!inside.startsWith('..') && !path.isAbsolute(inside)) stop('열쇠를 저장소 안에 둘 수 없습니다. OPENDURU_KEYS를 저장소 밖의 폴더로 바꾸십시오.');

/** 윈도우의 잠금(DPAPI)을 쓰는 파워셸. 파일 경로는 환경 변수로 건넨다 */
const shell = (code, stdio, file = locked) => spawnSync('powershell.exe', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; ${code}`], { stdio, encoding: 'utf8', env: { ...process.env, PSModulePath: '', OPENDURU_LOCKED: file } });
const unlock = (file) => { const r = shell("$s = (Get-Content -LiteralPath $env:OPENDURU_LOCKED -Raw).Trim() | ConvertTo-SecureString; [Console]::OutputEncoding = [Text.Encoding]::UTF8; [Console]::Out.Write((New-Object Net.NetworkCredential('', $s)).Password)", ['ignore', 'pipe', 'ignore'], file); return r.status === 0 ? r.stdout : ''; };

if (process.argv[2] === 'forget') { fs.rmSync(locked, { force: true }); console.log('잠가 둔 암호를 지웠습니다.'); }
else if (process.argv[2] === 'save') {
  if (process.platform !== 'win32') stop('암호 잠가 두기는 윈도우에서만 됩니다.');
  if (!fs.existsSync(store)) stop(`열쇠가 없습니다: ${store}`);
  const made = `${locked}.tmp`; console.log('업로드 열쇠의 암호를 넣으십시오. 넣는 동안 글자는 *로 보입니다.\n');
  const r = shell("Read-Host '암호' -AsSecureString | ConvertFrom-SecureString | Set-Content -LiteralPath $env:OPENDURU_LOCKED -Encoding ascii", 'inherit', made), pass = r.status === 0 && fs.existsSync(made) ? unlock(made) : '';
  if (!pass || !run('keytool', ['-list', '-keystore', store, '-alias', ALIAS, ...given], { pass, quiet: true })) { fs.rmSync(made, { force: true }); stop('암호가 열쇠와 맞지 않습니다. 다시 해 주십시오.'); }
  fs.renameSync(made, locked); console.log('\n암호를 잠가 두었습니다. 이제 묻지 않고 서명합니다. 암호 자체는 다른 곳에도 보관하십시오.');
} else if (process.argv[2] === 'key') {
  if (fs.existsSync(store)) stop(`열쇠가 이미 있습니다: ${store}`);
  fs.mkdirSync(keys, { recursive: true }); console.log('열쇠의 암호를 정해 두 번 넣으십시오. 넣는 동안 글자가 보이지 않습니다.\n');
  if (!run('keytool', ['-genkeypair', '-keystore', store, '-alias', ALIAS, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000', '-dname', 'CN=OpenDuru'])) stop('열쇠를 만들지 못했습니다.');
  console.log(`\n열쇠: ${store}\n이 파일과 암호를 다른 곳에도 안전하게 보관하십시오.`);
} else {
  if (!fs.existsSync(store)) stop('열쇠가 없습니다. 먼저 node tools/android/sign-play.mjs key 를 돌리십시오.');
  const TAIL = '_play-unsigned.aab', name = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith(TAIL)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1); if (!name) stop('서명할 AAB가 없습니다. node tools/android/build.mjs --play 로 먼저 만드십시오.');
  const from = path.join(dir, name), to = path.join(dir, name.replace(TAIL, '_play.aab')), made = `${to}.tmp`, pass = fs.existsSync(locked) ? unlock(locked) : ''; console.log(`서명할 파일: ${name}`); if (!pass) console.log('열쇠의 암호를 넣으십시오.\n');
  if (!run('jarsigner', [...(pass ? given : []), '-keystore', store, '-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', '-signedjar', made, from, ALIAS], { pass, quiet: !!pass }) || !run('jarsigner', ['-verify', made], { quiet: true })) { fs.rmSync(made, { force: true }); stop('서명하지 못했습니다. 암호를 확인하십시오.'); }
  fs.renameSync(made, to); console.log(`\n플레이에 올릴 파일: ${to}`);
}
