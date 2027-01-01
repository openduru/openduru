// 새 메뉴를 한 PC에서만 시험하는 꾸러미: 시험용 인증서로 서명하고, 켜기·끄기 명령을 함께 둔다.
//   node tools/shellmenu/test-kit.mjs <둘 폴더>
// 인증서는 파일로만 만들고 이 PC에 믿게 하지 않는다. 서명한 뒤 열쇠를 버리므로 다른 것을 더 서명할 수 없다.
// 이 꾸러미는 설치 파일에 넣지 않는다. 모두에게 낼 때는 정식 인증서로 서명한다.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sdk } from './build.mjs';
import { familyOf } from './family.mjs';

const root = path.resolve(import.meta.dirname, '../..'), to = path.resolve(process.argv[2]), xml = fs.readFileSync(path.join(root, 'src-tauri/crates/shellmenu/pack/AppxManifest.xml'), 'utf8');
const run = (cmd, args, more = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', ...more }); if (r.status) { console.error(`멈춤: ${path.basename(cmd)}\n${r.stdout}${r.stderr}`); process.exit(1); } return r.stdout; };
fs.mkdirSync(to, { recursive: true }); run(process.execPath, [path.join(import.meta.dirname, 'build.mjs'), to], { stdio: 'inherit' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openduru-sign-')), at = (f) => path.join(tmp, f), pass = randomBytes(18).toString('hex'), cn = /Publisher="CN=([^"]+)"/.exec(xml)[1];
try {
  fs.writeFileSync(at('c.cnf'), `[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=${cn}\n[e]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=codeSigning\n`);
  const openssl = process.env.OPENSSL || 'openssl';
  run(openssl, ['req', '-x509', '-newkey', 'rsa:3072', '-sha256', '-nodes', '-days', '90', '-config', at('c.cnf'), '-keyout', at('k.pem'), '-out', at('c.pem')]);
  run(openssl, ['pkcs12', '-export', '-inkey', at('k.pem'), '-in', at('c.pem'), '-out', at('c.pfx'), '-passout', `pass:${pass}`, '-keypbe', 'AES-256-CBC', '-certpbe', 'AES-256-CBC']);
  run(openssl, ['x509', '-in', at('c.pem'), '-outform', 'der', '-out', path.join(to, 'openduru-test.cer')]);
  run(sdk('signtool.exe'), ['sign', '/fd', 'SHA256', '/f', at('c.pfx'), '/p', pass, path.join(to, 'openduru-menu.msix')]);
  const print = run(openssl, ['x509', '-in', at('c.pem'), '-noout', '-fingerprint', '-sha1']).split('=')[1].trim().replaceAll(':', ''), name = familyOf(xml).split('_')[0];
  const ps = (f, lines) => fs.writeFileSync(path.join(to, f), `﻿${lines.join('\r\n')}\r\n`), cmd = (f, script) => fs.writeFileSync(path.join(to, f), `@powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0${script}"\r\n`);
  const head = ["$ErrorActionPreference = 'Stop'", `$print = '${print}'`, `$app = Join-Path $env:LOCALAPPDATA 'OpenDuru\\openduru.exe'`];
  const admin = (body) => `$p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',${body}`;
  const end = (ok) => [`  Write-Host ''`, `  Write-Host '${ok}'`, '} catch {', `  Write-Host ''`, '  Write-Host "하지 못했습니다: $($_.Exception.Message)"', '}', "Read-Host '닫으려면 Enter를 누르십시오'"];
  ps('on.ps1', [...head, `$cer = Join-Path $PSScriptRoot 'openduru-test.cer'`, 'try {',
    `  if (-not (Test-Path $app)) { throw '두루두루 0.7.0-rc3을 먼저 설치하십시오.' }`,
    `  if ((Get-PfxCertificate $cer).Thumbprint -ne $print) { throw '인증서 파일이 바뀌었습니다.' }`,
    `  Write-Host '이 PC가 두루두루 시험용 인증서를 믿게 합니다. 윈도우가 허락을 물으면 [예]를 누르십시오.'`,
    `  ${admin('"Import-Certificate -FilePath `"$cer`" -CertStoreLocation Cert:\\LocalMachine\\TrustedPeople"'.replaceAll('`"$cer`"', "'$cer'"))}`,
    `  if (-not (Test-Path "Cert:\\LocalMachine\\TrustedPeople\\$print")) { throw '인증서를 등록하지 못했습니다.' }`,
    `  Add-AppxPackage -Path (Join-Path $PSScriptRoot 'openduru-menu.msix') -ForceApplicationShutdown`,
    `  Start-Process $app '--shell-register' -Wait`, ...end('새 메뉴를 켰습니다. 탐색기에서 파일을 오른쪽 단추로 눌러 보십시오. 바로 보이지 않으면 로그아웃했다가 다시 들어오십시오.')]);
  ps('off.ps1', [...head, 'try {', `  Get-AppxPackage -Name '${name}' | Remove-AppxPackage`,
    `  if (Test-Path $app) { Start-Process $app '--shell-register' -Wait }`,
    `  if (Test-Path "Cert:\\LocalMachine\\TrustedPeople\\$print") {`, `    Write-Host '시험용 인증서를 지웁니다. 윈도우가 허락을 물으면 [예]를 누르십시오.'`,
    `    ${admin('"Remove-Item Cert:\\LocalMachine\\TrustedPeople\\$print"')}`, `    if (Test-Path "Cert:\\LocalMachine\\TrustedPeople\\$print") { throw '인증서를 지우지 못했습니다.' }`, '  }',
    ...end('새 메뉴를 끄고 시험용 인증서를 지웠습니다. 옛 메뉴가 다시 나옵니다.')]);
  cmd('켜기.cmd', 'on.ps1'); cmd('끄기.cmd', 'off.ps1');
  fs.writeFileSync(path.join(to, '읽어 보세요.txt'), `﻿두루두루 새 메뉴 시험

윈도우 11에서 파일을 오른쪽 단추로 누르면 바로 나오는 메뉴에 두루두루를 넣어 보는 시험입니다.

켜기
1. 두루두루 0.7.0-rc3을 설치합니다.
2. 켜기.cmd를 두 번 누릅니다. 윈도우가 허락을 물으면 [예]를 누릅니다.

끄기
끄기.cmd를 두 번 누릅니다. 메뉴와 시험용 인증서를 함께 지웁니다.

알아 둘 것
- 이 PC가 시험용 인증서 하나를 믿게 됩니다. 90일 뒤에는 끝납니다. 이 인증서로 다른 것을 더 서명할 수 없게 열쇠는 버렸습니다.
- 이 PC에서만 쓰십시오. 다른 분께 주지 마십시오.
- 두루두루를 지우기 전에 끄기.cmd를 먼저 누르십시오.
`.replaceAll('\n', '\r\n'));
  console.log('시험 꾸러미:', to);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
