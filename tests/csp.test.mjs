// 보안 규칙은 앱(tauri.conf.json)과 화면(index.html) 두 곳에 있고 둘 다 지켜야 통한다. 한쪽만 고치면 앱에서만 막힌다.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const rules = (s) => Object.fromEntries(s.split(';').map((r) => r.trim().split(/\s+/)).filter((r) => r[0]).map(([k, ...v]) => [k, v.filter((x) => !x.startsWith('ws://localhost')).sort()]));
test('두 곳의 보안 규칙이 같다', () => {
  const page = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(read('index.html'))[1];
  assert.deepEqual(rules(page), rules(JSON.parse(read('src-tauri/tauri.conf.json')).app.security.csp));
});
