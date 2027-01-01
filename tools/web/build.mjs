// 웹 묶음 만들기: node tools/web/build.mjs → dist-web/ (Cloudflare Pages에 이 폴더만 올린다. 설명은 docs/WEB.md)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../..', import.meta.url)), out = join(root, 'dist-web'), MOST = 25 * 1024 * 1024, FILES = 20_000;
const stop = (text) => { console.error(`웹 묶음: ${text}`); process.exit(1); };
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

const r = spawnSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: root, stdio: 'inherit', env: { ...process.env, OPENDURU_PAGE: 'web' } });
if (r.status) stop('vite build가 실패했습니다.');

// 한글 엔진은 누르고, 화면이 찾는 이름은 그대로 둔다(.wasm → .wasm.bin). 푸는 곳은 src/web/engine-file.js
const engine = walk(out).filter((f) => /rhwp_bg-[^/\\]+\.wasm$/.test(f));
if (engine.length !== 1) stop(`한글 엔진이 ${engine.length}개입니다.`);
writeFileSync(`${engine[0]}.bin`, gzipSync(readFileSync(engine[0]), { level: 9 })); rmSync(engine[0]);

// 보안 규칙은 머리글이 맡는다. 화면에 적힌 것(앱용 주소가 들어 있다)은 뺀다
const page = readFileSync(join(root, 'index.html'), 'utf8'), app = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)[1];
const csp = `${app.replace(/ (?:asset:|https?:\/\/(?:asset|ipc)\.localhost|ipc:|ws:\/\/localhost:\d+|https:\/\/openduru\.com\/latest\.json)/g, '')}; frame-ancestors 'none'`;
if (/localhost|ipc|asset:/.test(csp)) stop('보안 규칙에 앱용 주소가 남았습니다.');
// 웹앱으로 설치: 인터넷 없이 쓰기(서비스 워커)는 옛 화면이 남을 수 있어 두지 않는다
copyFileSync(join(root, 'assets/icon.png'), join(out, 'app-icon.png'));
writeFileSync(join(out, 'app.webmanifest'), JSON.stringify({ id: '/', name: '두루두루 (OpenDuru)', short_name: '두루두루', start_url: './', scope: './', display: 'standalone', background_color: '#17483B', theme_color: '#17483B', icons: [{ src: 'logo.png', sizes: '192x192', type: 'image/png' }, { src: 'app-icon.png', sizes: '1024x1024', type: 'image/png' }] }));
for (const f of ['index.html', 'mobile.html']) {
  const at = join(out, f), was = readFileSync(at, 'utf8'), now = was.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '').replace(/<meta name="claude:search"[^>]*>\s*/, '').replace('</title>', '</title>\n<link rel="manifest" href="./app.webmanifest">\n<meta name="theme-color" content="#17483B">');
  if (/<script(?![^>]*\bsrc=)/.test(now)) stop(`${f}에 바로 적힌 스크립트가 있습니다.`);
  writeFileSync(at, now);
}
writeFileSync(join(out, '_headers'), `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: microphone=(), geolocation=(), payment=()
  Cross-Origin-Opener-Policy: same-origin
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/fonts/*
  Cache-Control: public, max-age=604800
`);

const all = walk(out), big = all.filter((f) => statSync(f).size > MOST), size = all.reduce((n, f) => n + statSync(f).size, 0);
if (big.length) stop(`25MB가 넘어 올릴 수 없는 파일: ${big.map((f) => relative(out, f)).join(', ')}`);
if (all.length > FILES) stop(`파일이 ${all.length}개로 너무 많습니다.`);
const maps = all.filter((f) => f.endsWith('.map')); if (maps.length) stop('소스 지도(.map)가 들어 있습니다.');
// 이 컴퓨터의 폴더 이름이 남지 않았는지
for (const f of all.filter((x) => /\.(js|html|css|json|wasm)$/.test(x))) if (/[A-Z]:[\\/]Users[\\/]/i.test(readFileSync(f, 'latin1'))) stop(`컴퓨터의 폴더 이름이 남아 있습니다: ${relative(out, f)}`);
const mark = createHash('sha256'); for (const f of all.sort()) mark.update(relative(out, f)).update(readFileSync(f));
console.log(`웹 묶음: 파일 ${all.length}개, ${(size / 1048576).toFixed(1)}MB, 지문 ${mark.digest('hex').slice(0, 12)}`);
