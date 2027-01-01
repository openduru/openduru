// 새 rhwp가 나왔는지 본다: node tools/engine/check-update.mjs
// 시험판을 낼 때마다 돌린다. 저절로 올리지는 않는다(올리는 차례는 docs/ENGINE-UPDATE.md).
import fs from 'node:fs';
const here = JSON.parse(fs.readFileSync(new URL('../../vendor/rhwp-core/package.json', import.meta.url))).version;
const base = here.split('-')[0];
const num = (v) => v.split('.').map(Number);
const newer = (a, b) => { const [x, y] = [num(a), num(b)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const r = await fetch('https://crates.io/api/v1/crates/rhwp', { headers: { 'User-Agent': 'engine-update-check/1.0' } });
if (!r.ok) { console.error('crates.io에 물어보지 못했습니다:', r.status); process.exit(2); }
const { versions } = await r.json();
const list = versions.filter((v) => !v.yanked && /^\d+\.\d+\.\d+$/.test(v.num) && newer(v.num, base));
console.log('지금 엔진:', here);
if (!list.length) console.log('새 버전이 없습니다.');
for (const v of list) console.log('새 버전:', v.num, v.created_at.slice(0, 10), v.license);

// 이음오피스(Apache-2.0)가 같은 rhwp에 얹은 새 고침. 고르는 법은 docs/IEUM-PATCHES.md.
const SEEN = 123, API = 'https://api.github.com/repos/pblsketch/ieumoffice/contents/vendor/rhwp-core/patches';
const g = await fetch(API, { headers: { 'User-Agent': 'engine-update-check/1.0', Accept: 'application/vnd.github+json' } });
const fresh = g.ok ? (await g.json()).map((f) => f.name).filter((n) => /^\d{4}-.*\.patch$/.test(n) && +n.slice(0, 4) > SEEN) : null;
if (!fresh) console.log('이음오피스에 물어보지 못했습니다:', g.status);
else if (!fresh.length) console.log(`이음오피스의 새 고침이 없습니다(${SEEN}번까지 봄).`);
else for (const n of fresh) console.log('이음오피스의 새 고침:', n);
process.exitCode = list.length || fresh?.length ? 1 : 0;
