// 윈도우의 영상 재생기(libmpv-2.dll, LGPL)를 받아 src-tauri/mpv에 둔다. 판을 고정하고 지문이 다르면 쓰지 않는다.
// node tools/mpv/get.mjs [이미 받은 7z]   푸는 데는 윈도우의 tar를 쓴다. 판을 바꾸면 src-tauri/mpv/NOTICE.txt와 docs/MEDIA.md도 고친다
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_ = 'https://github.com/zhongfly/mpv-winbuild/releases/download/2026-12-30-26d96d4092/mpv-dev-lgpl-x86_64-20261230-git-26d96d4092.7z';
const PACK = '4b219e4d25a2fb6b2e343147d5a96d715740b2a394b25297de8ff212dc10153f', DLL = '73e2bed56a220a20f7e15648f147641154df8e3984e80becdad04eb7da2349cd';
const to = path.resolve(import.meta.dirname, '../../src-tauri/mpv/libmpv-2.dll'), sum = (b) => createHash('sha256').update(b).digest('hex');
if (fs.existsSync(to) && sum(fs.readFileSync(to)) === DLL) { console.log('이미 있습니다'); process.exit(); }
const bytes = process.argv[2] ? fs.readFileSync(process.argv[2]) : Buffer.from(await (await fetch(URL_)).arrayBuffer());
if (sum(bytes) !== PACK) throw new Error('받은 파일의 지문이 다릅니다');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openduru-mpv-')), pack = path.join(dir, 'mpv.7z');
fs.writeFileSync(pack, bytes);
execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', pack, '-C', dir, 'libmpv-2.dll']);
const dll = fs.readFileSync(path.join(dir, 'libmpv-2.dll'));
if (sum(dll) !== DLL) throw new Error('푼 파일의 지문이 다릅니다');
fs.writeFileSync(to, dll); fs.rmSync(dir, { recursive: true }); console.log(to);
