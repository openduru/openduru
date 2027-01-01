// 문서마다 쓰는 글꼴과 글자 수(화면 SVG text 기준)를 센다. 사용: node survey.mjs <engine node_modules> <문서>...
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [engineDir, ...files] = process.argv.slice(2);
const core = engineDir + '/@rhwp/core/';
const { default: init, HwpDocument } = await import(pathToFileURL(core + 'rhwp.js').href);
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(core + 'rhwp_bg.wasm') });
for (const f of files) {
  const out = { file: f.split('/').slice(-2).join('/'), fonts: {} };
  try {
    const doc = new HwpDocument(new Uint8Array(fs.readFileSync(f)));
    const n = Math.min(doc.pageCount(), 60);
    for (let i = 0; i < n; i++) {
      const svg = doc.renderPageSvg(i);
      for (const m of svg.matchAll(/<text[^>]*font-family="([^"]*)"[^>]*>([^<]*)<\/text>/g)) {
        const fam = m[1].replace(/&apos;|&quot;/g, "'").split(',')[0].trim().replace(/^'|'$/g, '');
        const t = m[2].replace(/&[a-z]+;|&#\d+;/g, 'x').replace(/\s/g, '');
        out.fonts[fam] = (out.fonts[fam] || 0) + [...t].length;
      }
    }
    try { out.declared = JSON.parse(doc.getDocumentInfo()).fontsUsed; } catch {}
  } catch (e) { out.error = String(e).slice(0, 200); }
  console.log(JSON.stringify(out));
}
