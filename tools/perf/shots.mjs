// 앱 둘의 화면 그림과 인쇄용 그림이 같은지 견준다:
//   node tools/perf/shots.mjs <앞 앱 폴더> <뒤 앱 폴더> <그림을 둘 폴더> <문서.hwpx>...
// 화면: 쪽마다 연 직후 · 글자를 친 뒤 · 되돌린 뒤를 찍어 픽셀로 견준다. 인쇄·PDF·그림 저장: 앱이 내놓는 그림 글이 한 글자도 다르지 않은지 본다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { openApp, sleep } from './browser.mjs';
import { putCaret } from './measure.mjs';

/** 8비트 RGB·RGBA PNG → { w, h, px(RGBA) } */
export function readPng(buf) {
  let at = 8, w = 0, h = 0, n = 0; const parts = [];
  while (at < buf.length) {
    const size = buf.readUInt32BE(at), type = buf.toString('latin1', at + 4, at + 8), data = buf.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); n = { 2: 3, 6: 4 }[data[9]]; if (data[8] !== 8 || !n || data[12]) throw new Error('이 PNG는 읽지 못해요.'); }
    if (type === 'IDAT') parts.push(data);
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts)), step = w * n, px = Buffer.alloc(w * h * 4, 255); let up = Buffer.alloc(step);
  for (let y = 0, o = 0; y < h; y++) {
    const how = raw[o++], row = raw.subarray(o, o + step); o += step;
    for (let i = 0; i < step; i++) {
      const a = i >= n ? row[i - n] : 0, b = up[i], c = i >= n ? up[i - n] : 0;
      let p = 0;
      if (how === 1) p = a; else if (how === 2) p = b; else if (how === 3) p = (a + b) >> 1;
      else if (how === 4) { const q = a + b - c, da = Math.abs(q - a), db = Math.abs(q - b), dc = Math.abs(q - c); p = da <= db && da <= dc ? a : db <= dc ? b : c; }
      row[i] = (row[i] + p) & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < n; k++) px[(y * w + x) * 4 + k] = row[x * n + k];
    up = row;
  }
  return { w, h, px };
}
/** 다른 픽셀 수와 가장 큰 차이(0~255) */
export function differ(a, b) {
  if (a.w !== b.w || a.h !== b.h) return { count: Math.max(a.w * a.h, b.w * b.h), most: 255 };
  let count = 0, most = 0;
  for (let i = 0; i < a.px.length; i += 4) { const d = Math.max(Math.abs(a.px[i] - b.px[i]), Math.abs(a.px[i + 1] - b.px[i + 1]), Math.abs(a.px[i + 2] - b.px[i + 2])); if (d) { count++; if (d > most) most = d; } }
  return { count, most };
}

const HIDE = `(() => { const s = document.createElement('style'); s.textContent = '.od-caret{display:none!important}'; document.head.append(s); })()`;
async function photograph(app, selector, i) {
  const box = await app.js(`(() => { const e = document.querySelectorAll('${selector}')[${i}]; e.scrollIntoView({ block: 'start' }); return true; })()`) && (await sleep(900), await app.js(`(() => { const b = document.querySelectorAll('${selector}')[${i}].getBoundingClientRect(), v = document.getElementById('${selector.startsWith('#pages') ? 'viewer' : 'sidebar'}').getBoundingClientRect(); const x = Math.max(b.left, v.left), y = Math.max(b.top, v.top); return { x: Math.round(x), y: Math.round(y), width: Math.round(Math.min(b.right, v.right) - x), height: Math.round(Math.min(b.bottom, v.bottom) - y) }; })()`));
  const { data } = await app.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } });
  return Buffer.from(data, 'base64');
}

async function collect(dist, doc, dir) {
  const app = await openApp(dist), shots = {}, texts = {};
  fs.mkdirSync(dir, { recursive: true });
  const all = async (when, thumbs) => {
    const n = await app.js(`document.querySelectorAll('#pages .page').length`);
    for (let i = 0; i < n; i++) { const name = `${when}-${i + 1}쪽`; shots[name] = await photograph(app, '#pages .page', i); fs.writeFileSync(path.join(dir, `${name}.png`), shots[name]); }
    if (thumbs) for (let i = 0; i < n; i++) { const name = `${when}-목록${i + 1}`; shots[name] = await photograph(app, '#sidebar .thumb', i); fs.writeFileSync(path.join(dir, `${name}.png`), shots[name]); }
  };
  try {
    await app.open(doc); await app.js(HIDE); await all('연 직후', true);
    const hash = `const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('')`;
    const outputs = async (when) => { for (const [k, v] of Object.entries(await app.js(`(async () => { ${hash}; const a = __openduru.adapter, out = {}; for (let i = 0; i < a.pageCount(); i++) { await a.ready(i); out['그림 저장 ' + (i + 1)] = await hash(a.screenSvg(i)); out['인쇄 ' + (i + 1)] = await hash(a.svg(i)); out['PDF ' + (i + 1)] = await hash(await a.printSvg(i)); } return out; })()`))) texts[`${when} ${k}쪽`] = v; };
    await outputs('연 직후');
    await putCaret(app); await app.send('Input.insertText', { text: '가나다' }); await sleep(4000);
    await all('친 뒤', true); await outputs('친 뒤');
    await app.js(`document.querySelector('.od-input').focus()`); await app.key('z', 'KeyZ', 90, 2); await sleep(4000);
    await all('되돌린 뒤', true); await outputs('되돌린 뒤');
    return { shots, texts, errors: app.errors };
  } finally { await app.close(); }
}

export async function compareShots(before, after, out, docs) {
  const lines = []; let same = true;
  for (const doc of docs) {
    const name = path.basename(doc, path.extname(doc)), a = await collect(before, doc, path.join(out, name, '앞')), b = await collect(after, doc, path.join(out, name, '뒤'));
    const rows = Object.keys({ ...a.shots, ...b.shots }).map((k) => [k, a.shots[k] && b.shots[k] ? differ(readPng(a.shots[k]), readPng(b.shots[k])) : { count: -1, most: 255 }]);
    const pages = rows.filter(([k]) => !k.includes('목록')), thumbs = rows.filter(([k]) => k.includes('목록')), off = pages.filter(([, d]) => d.count), small = thumbs.filter(([, d]) => d.count);
    const texts = Object.keys({ ...a.texts, ...b.texts }).filter((k) => a.texts[k] !== b.texts[k]);
    lines.push(`- ${name}: 화면 ${pages.length}장 가운데 다른 것 ${off.length}장${off.map(([k, d]) => ` [${k}: 픽셀 ${d.count}개, 가장 큰 차이 ${d.most}]`).join('')}, 쪽 목록 ${thumbs.length}장 가운데 다른 것 ${small.length}장${small.length ? `(가장 큰 차이 ${Math.max(...small.map(([, d]) => d.most))})` : ''}, 인쇄·PDF·그림 저장의 그림 글 ${Object.keys(a.texts).length}개 가운데 다른 것 ${texts.length}개${texts.length ? ` [${texts.slice(0, 6).join(', ')}]` : ''}`);
    for (const [who, r] of [['앞', a], ['뒤', b]]) if (r.errors.length) lines.push(`  - ${who} 앱의 오류 ${r.errors.length}개: ${r.errors[0].split('\n')[0]}`);
    if (off.length || texts.length) same = false;
  }
  return { lines, same };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [before, after, out, ...docs] = process.argv.slice(2);
  if (!docs.length) { console.log('node tools/perf/shots.mjs <앞 앱 폴더> <뒤 앱 폴더> <그림을 둘 폴더> <문서.hwpx>...'); process.exit(1); }
  const r = await compareShots(before, after, out, docs);
  console.log(r.lines.join('\n')); process.exit(r.same ? 0 : 1);
}
