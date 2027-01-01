// 편집 용지: 줄 격자, 내 용지, 새 문서의 용지
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (/\.css$/.test(url) ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const { blankBytes } = await import('../src/sample-content.js');
const { pageDef, setPage, lineGrid, setLineGrid, bodyHeight } = await import('../src/edit/page-ops.js');
const { myPapers, addPaper, dropPaper } = await import('../src/ui/papers.js');
const { paperOf } = await import('../src/edit/page-dialogs.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

addPaper({ name: '자람', w: 56693, h: 56693 }); addPaper({ name: '도담', w: 30000, h: 40000 });
assert.equal(paperOf({ width: 56700, height: 56690 }), '자람'); assert.equal(paperOf({ width: 59528, height: 84189 }), 'A4');
dropPaper('자람'); assert.deepEqual(myPapers().map((p) => p.name), ['도담']); assert.equal(paperOf({ width: 56700, height: 56690 }), 'custom');
store.set('openduru.papers', '깨진 값'); assert.deepEqual(myPapers(), []);

for (const kind of ['hwp', 'hwpx']) {
  const plain = pageDef({ doc: new HwpDocument(blankBytes(HwpDocument, kind)) }, 0);
  const d = new HwpDocument(blankBytes(HwpDocument, kind, { width: 51591, height: 72850, marginLeft: 4252, landscape: true })), p = pageDef({ doc: d }, 0);
  assert.deepEqual([p.width, p.height, p.marginLeft, p.landscape, p.marginTop], [51591, 72850, 4252, true, plain.marginTop], kind); assert.equal(d.pageCount(), 1);
  const ops = { doc: d }; assert.equal(lineGrid(ops, 0), 0); setLineGrid(ops, 0, 1910, true); setPage(ops, 0, { marginRight: 5000 });
  for (const b of [d.exportHwp(), d.exportHwpx()]) { const q = { doc: new HwpDocument(b) }; assert.equal(lineGrid(q, 0), 1910); assert.equal(pageDef(q, 0).marginRight, 5000); }
  assert.equal(bodyHeight(p), 51591 - p.marginTop - p.marginBottom - p.marginHeader - p.marginFooter);
}
console.log('편집 용지 통과');
