// 앱에 든 러스트 라이브러리가 고지(src-tauri/NOTICES.txt)에 빠지지 않았는지. Cargo.lock을 바꾸고 tools/app-notices.mjs를 돌리지 않으면 여기서 멈춘다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { licenses } from '../tools/licenses.mjs';
const root = path.resolve(import.meta.dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
test('고지에 적힌 판이 잠금 파일과 같다', () => {
  const lock = new Set([...read('src-tauri/Cargo.lock').matchAll(/name = "([^"]+)"\r?\nversion = "([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`)), told = [...read('src-tauri/NOTICES.txt').split('='.repeat(20))[0].matchAll(/^- (\S+) (\S+) \(/gm)].map((m) => `${m[1]} ${m[2]}`);
  assert.ok(told.length > 200); assert.deepEqual(told.filter((x) => !lock.has(x)), []);
  for (const p of ['tauri', 'webview2-com', 'mimalloc', 'libloading', 'rdocx']) assert.ok(told.some((x) => x.startsWith(`${p} `)), p);
});
test('앱의 오픈소스 고지에 모두 들어간다', () => { const all = licenses(root); for (const w of ['webview2-com', 'standard-fonts/LICENSE', 'upng/LICENSE', 'mimalloc']) assert.ok(all.includes(w), w); });
