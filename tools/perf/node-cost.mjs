// 브라우저 없이, 글자 하나를 친 뒤 앱이 쪽 그림을 새로 만드는 데 드는 시간을 잰다(그리기와 글 다루기만. 화면에 얹는 시간은 빠진다):
//   node tools/perf/node-cost.mjs <저장소 폴더> <문서.hwpx> [번 수, 처음 값 10]
// 브라우저에서 잰 값(measure.mjs)을 대신하지 않는다. 고치는 동안 어디가 느린지 보는 데 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { middle } from './measure.mjs';

export async function loadAdapter(root) {
  root = path.resolve(root);
  const { createServer } = await import(pathToFileURL(createRequire(path.join(root, 'package.json')).resolve('vite')).href.replace('index.cjs', 'dist/node/index.js'));
  const vite = await createServer({ root, configFile: path.join(root, 'vite.config.js'), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  const { default: init } = await vite.ssrLoadModule('/vendor/rhwp-core/rhwp.js'); // 앱이 쓰는 그 묶음이어야 한다
  await init({ module_or_path: fs.readFileSync(path.join(root, 'vendor/rhwp-core/rhwp_bg.wasm')) });
  return { mod: await vite.ssrLoadModule('/src/hwp-doc.js'), load: (p) => vite.ssrLoadModule(p), close: () => vite.close() };
}
/** 화면 흉내: 넣은 글을 들고만 있는 쪽 자리 */
export const fakePage = () => { const svg = { setAttribute() {}, classList: { add() {} } }; let html = ''; return { set innerHTML(v) { html = v; }, get innerHTML() { return html; }, querySelector: (q) => (q === 'svg' && html ? svg : null), querySelectorAll: () => [], appendChild() {} }; };

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [root, doc, times = '10'] = process.argv.slice(2);
  if (!root || !doc) { console.log('node tools/perf/node-cost.mjs <저장소 폴더> <문서.hwpx> [번 수]'); process.exit(1); }
  const { mod, close } = await loadAdapter(root), a = new mod.HwpAdapter(new Uint8Array(fs.readFileSync(doc)), path.basename(doc)), pages = a.pageCount(), els = Array.from({ length: pages }, fakePage), want = Math.min(2, pages - 1), rows = [];
  const pageOf = (p) => { try { return JSON.parse(a.doc.getCursorRect(0, p, 5)).pageIndex; } catch { return -1; } };
  let para = 0; while (a.doc.getParagraphLength(0, para) < 30 || pageOf(para) !== want) para++;
  const spent = async (fn) => { const t = performance.now(); await fn(); return performance.now() - t; };
  for (let n = 0; n <= Number(times); n++) {
    const edit = await spent(() => { a.doc.insertText(0, para, 5, '가'); a.contentChanged(); });
    const own = await spent(() => a.renderPage(want, els[want], 1));
    const rest = await spent(async () => { for (let i = 0; i < pages; i++) if (i !== want) await a.renderPage(i, els[i], 1); });
    const thumbs = await spent(async () => { for (let i = 0; i < pages; i++) { if (a.thumbSvg) await a.thumbSvg(i); else URL.revokeObjectURL(a.thumbUrl(i)); } });
    if (n) rows.push({ edit, own, rest, thumbs });
  }
  const mid = (k) => Math.round(middle(rows.map((r) => r[k])));
  console.log(`${pages}쪽. 고치기 ${mid('edit')}ms, 커서가 있는 쪽 ${mid('own')}ms, 나머지 쪽 모두 ${mid('rest')}ms, 쪽 목록 ${mid('thumbs')}ms, 쪽 그림 글 ${(els.reduce((s, e) => s + e.innerHTML.length, 0) / 1048576).toFixed(1)}MB`);
  a.dispose(); await close(); process.exit(0);
}
