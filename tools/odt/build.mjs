// ODT를 한컴 방식으로 바꾸는 32비트 도우미(C#)를 만들어 src-tauri/odt에 둔다. npm run tauri가 저절로 부른다.
// 윈도우에는 컴파일러(.NET Framework의 csc)가 들어 있다. 리눅스에서는 mono의 mcs를 쓴다
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { leaks } from '../rust-paths.mjs';

const root = path.resolve(import.meta.dirname, '../..'), src = path.join(root, 'src-tauri/crates/pdfconvert/odt/openduru-odt.cs'), to = path.join(root, 'src-tauri/odt/openduru-odt.exe');
if (fs.existsSync(to) && fs.statSync(to).mtimeMs > fs.statSync(src).mtimeMs) process.exit();
fs.mkdirSync(path.dirname(to), { recursive: true });
const win = process.platform === 'win32', csc = win ? path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET/Framework/v4.0.30319/csc.exe') : 'mcs';
const r = spawnSync(csc, ['-nologo', '-target:winexe', '-platform:x86', '-optimize+', '-codepage:65001', '-r:System.Windows.Forms.dll', `-out:${to}`, src], { stdio: 'inherit' });
if (r.status !== 0) { console.error(`ODT 도우미를 만들지 못했습니다: ${csc}`); process.exit(1); }
if (leaks(to).length) { console.error('ODT 도우미에 사용자 폴더 경로가 남았습니다'); process.exit(1); }
console.log('ODT 도우미:', to);
