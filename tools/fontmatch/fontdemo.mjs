// 대체 글꼴 효과 비교: 같은 쪽을 (가) 지금 대체 글꼴, (나) 폭 맞춘 글꼴로 그려 PNG로 저장
// 사용: node fontdemo.mjs <engine node_modules> <browser node_modules> <문서> <쪽(1부터, 쉼표)> <출력 폴더> [<글꼴이름>=<ttf> ...]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [engineDir, browserMods, file, pagesArg, outDir, ...maps] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const core = engineDir + '/@rhwp/core/';
const { default: init, HwpDocument } = await import(pathToFileURL(core + 'rhwp.js').href);
const breq = createRequire(path.join(browserMods, 'x.js'));
const chromium = (await import(pathToFileURL(breq.resolve('@sparticuz/chromium')).href)).default;
const puppeteer = (await import(pathToFileURL(breq.resolve('puppeteer-core')).href)).default;
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(core + 'rhwp_bg.wasm') });
const doc = new HwpDocument(new Uint8Array(fs.readFileSync(file)));
const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--font-render-hinting=none', '--allow-file-access-from-files'], headless: true });
const page = await browser.newPage();
const DPI = 150, scale = DPI / 96;
const css = maps.map((m) => { const [fam, f] = m.split('='); return `@font-face{font-family:'${fam}';src:url('data:font/ttf;base64,${fs.readFileSync(f).toString('base64')}')}`; }).join('\n');
for (const p of pagesArg.split(',').map(Number)) {
  const svg = doc.renderPageSvg(p - 1);
  const m = /width="([\d.]+)"\s+height="([\d.]+)"/.exec(svg);
  const w = Number(m[1]), h = Number(m[2]);
  for (const [tag, style] of [['a', ''], ['b', css]]) {
    if (tag === 'b' && !maps.length) continue;
    await page.setViewport({ width: Math.ceil(w), height: Math.ceil(h), deviceScaleFactor: scale });
    await page.setContent(`<!doctype html><html><head><style>${style}</style></head><body style="margin:0;background:#fff">${svg}</body></html>`, { waitUntil: 'load' });
    await page.evaluate(async () => { await document.fonts.ready; });
    // @font-face는 쓰일 때 불러오므로 한 번 더 기다린다
    await new Promise((r) => setTimeout(r, 300));
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.screenshot({ path: path.join(outDir, `${tag}-${p}.png`), clip: { x: 0, y: 0, width: w, height: h } });
  }
}
await browser.close();
