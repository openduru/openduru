#!/usr/bin/env node
// 로고와 파일 그림 만들기. 모양은 src/ui/brand-mark.js와 src/ui/kind-art.js에 있고, 여기서는 크기마다 뽑기만 한다.
// 쓰는 법: node tools/brand/make.mjs   (그다음 python src-tauri/nsis/make-art.py로 설치 화면 그림)
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
const ROOT = path.resolve(import.meta.dirname, '../..'), at = (...p) => path.join(ROOT, ...p);
const put = (p, data) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), data); };

// 1. 확장자에 쓰는 글자의 윤곽선
{
  const fontkit = (await import('@pdf-lib/fontkit')).default;
  const f = fontkit.create(fs.readFileSync(at('node_modules/pretendard/dist/public/static/alternative/Pretendard-Black.ttf')));
  const out = { cap: Math.round(f.capHeight) };
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') { const g = f.glyphForCodePoint(c.codePointAt(0)); out[c] = { w: Math.round(g.advanceWidth), d: g.path.toSVG().replace(/-?\d+\.\d+/g, (n) => String(Math.round(n))) }; }
  put('src/ui/kind-glyphs.json', JSON.stringify(out).replace(/("(?:[A-Z0-9]|cap)":)/g, '\n$1') + '\n');
}
const { BRAND, WINDOW, mark, logoSvg, markSvg } = await import('../../src/ui/brand-mark.js');
const { artExts, kindSvg } = await import('../../src/ui/kind-art.js');

/** SVG를 n×n으로 그린다. 큰 그림을 줄이지 않고 그 크기로 바로 그려 선이 또렷하다 */
async function draw(svg, n) {
  const img = await loadImage(Buffer.from(svg.replace('<svg ', `<svg width="${n}" height="${n}" `)));
  const c = createCanvas(n, n); c.getContext('2d').drawImage(img, 0, 0, n, n); return c;
}
const png = async (svg, n) => (await draw(svg, n)).toBuffer('image/png');
/** ICO의 64px까지는 옛 프로그램도 읽는 BMP, 그 위는 PNG */
async function ico(of, sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
  const parts = [];
  for (const n of sizes) {
    const c = await draw(of(n), n);
    if (n > 64) { parts.push(c.toBuffer('image/png')); continue; }
    const px = c.getContext('2d').getImageData(0, 0, n, n).data, row = Math.ceil(n / 32) * 4, b = Buffer.alloc(40 + n * n * 4 + row * n);
    b.writeUInt32LE(40, 0); b.writeInt32LE(n, 4); b.writeInt32LE(n * 2, 8); b.writeUInt16LE(1, 12); b.writeUInt16LE(32, 14); b.writeUInt32LE(n * n * 4, 20);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = ((n - 1 - y) * n + x) * 4, o = 40 + (y * n + x) * 4;
      b[o] = px[i + 2]; b[o + 1] = px[i + 1]; b[o + 2] = px[i]; b[o + 3] = px[i + 3];
      if (px[i + 3] < 128) b[40 + n * n * 4 + y * row + (x >> 3)] |= 128 >> (x & 7);
    }
    parts.push(b);
  }
  const head = Buffer.alloc(6 + 16 * parts.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(parts.length, 4);
  let off = head.length;
  parts.forEach((p, i) => { const o = 6 + i * 16; head[o] = head[o + 1] = sizes[i] % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(p.length, o + 8); head.writeUInt32LE(off, o + 12); off += p.length; });
  return Buffer.concat([head, ...parts]);
}

// 2. 벡터 정본
const logo = logoSvg(), nl = '\n';
put('assets/logo.svg', logo + nl); put('assets/logo-full.svg', logoSvg(0) + nl); put('assets/logo-mark.svg', markSvg() + nl); put('assets/logo-mono.svg', markSvg(BRAND.pine, BRAND.pine) + nl);
// 3. 앱 아이콘
put('assets/icon.png', await png(logo, 1024)); put('public/logo.png', await png(logo, 192)); put('public/favicon.png', await png(logo, 32));
const I = 'src-tauri/icons/';
for (const [f, n] of [['icon.png', 512], ['32x32.png', 32], ['64x64.png', 64], ['128x128.png', 128], ['128x128@2x.png', 256], ['StoreLogo.png', 50], ...[30, 44, 71, 89, 107, 142, 150, 284, 310].map((n) => [`Square${n}x${n}Logo.png`, n])]) put(I + f, await png(logo, n));
put(`${I}icon.ico`, await ico(() => logo));
for (const [k, tile] of Object.entries(WINDOW)) put(`${I}window-${k}.ico`, await ico(() => logoSvg(230, tile))); // 압축 창과 사진·영상 창
{ // icns: PNG를 담은 꾸러미
  const parts = [];
  for (const [t, n] of [['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]]) { const p = await png(logo, n), h = Buffer.alloc(8); h.write(t, 0, 'latin1'); h.writeUInt32BE(p.length + 8, 4); parts.push(h, p); }
  const b = Buffer.concat(parts), h = Buffer.alloc(8); h.write('icns', 0, 'latin1'); h.writeUInt32BE(b.length + 8, 4); put(`${I}icon.icns`, Buffer.concat([h, b]));
}
// 4. 안드로이드: 상징은 108dp 판의 가운데 40dp 안(기기가 가장자리를 깎는다). 상징의 폭은 1024 가운데 726
{
  const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${body}</svg>`, k = (40 / 108) * 1024 / 726;
  const fore = wrap(`<g transform="translate(${(512 * (1 - k)).toFixed(2)} ${(512 * (1 - k)).toFixed(2)}) scale(${k.toFixed(5)})">${mark()}</g>`);
  const pad = (r) => wrap(`<g transform="translate(26 26) scale(.94922)"><rect width="1024" height="1024" rx="${r}" fill="${BRAND.pine}"/>${r > 500 ? `<g transform="translate(77 77) scale(.85)">${mark()}</g>` : mark()}</g>`);
  for (const [d, n] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    const p = `${I}android/mipmap-${d}/ic_launcher`;
    put(`${p}.png`, await png(pad(230), n)); put(`${p}_round.png`, await png(pad(512), n)); put(`${p}_foreground.png`, await png(fore, n * 2.25));
  }
  const x = `${I}android/values/ic_launcher_background.xml`; put(x, fs.readFileSync(at(x), 'utf8').replace(/#[0-9A-Fa-f]{6}/, BRAND.pine));
}
// 5. 윈도우 탐색기의 파일 그림
for (const f of fs.readdirSync(at(I))) if (/^file-.*\.ico$/.test(f)) fs.unlinkSync(at(I, f));
for (const e of artExts()) put(`${I}files/${e}.ico`, await ico((n) => kindSvg(e, n < 24)));
put('src-tauri/nsis/file-icons.nsh', ['; 탐색기의 파일 그림. tools/brand/make.mjs가 만든다. 손으로 고치지 않는다', '!macro OdFileIcons', ...artExts().map((e) => `  File "/oname=$INSTDIR\\openduru-${e}-\${VERSION}.ico" "\${OD_ART_DIR}\\..\\icons\\files\\${e}.ico"`), '!macroend', ''].join('\n'));
console.log('로고와 파일 그림', artExts().length, '가지를 만들었습니다.');
