// 사진이 든 문서를 앱이 그리는 길: 화면만 사진을 blob 주소로 쓰고, 인쇄·그림 저장은 사진을 품은 그림 그대로다.
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadAdapter, fakePage } from '../tools/perf/node-cost.mjs';
import { loadEngine, makeDocs } from '../tools/perf/make-doc.mjs';
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; }, same = (a, b, note) => { assert.equal(a, b, note); pass++; };
const blobs = new Map(), make = URL.createObjectURL, drop = URL.revokeObjectURL;
URL.createObjectURL = (b) => { const u = make.call(URL, b); blobs.set(u, b); return u; };
URL.revokeObjectURL = (u) => { blobs.delete(u); return drop.call(URL, u); };
const root = path.resolve(import.meta.dirname, '..'), { HwpDocument, blankBytes } = await loadEngine(root), docs = makeDocs(HwpDocument, blankBytes, 1);
const { mod, load, close } = await loadAdapter(root), { marks } = await load('/src/ui/marks.js');
const a = new mod.HwpAdapter(docs['looks.hwpx'], 'looks.hwpx'), pages = a.pageCount(), el = fakePage();
const heavy = () => { let n = 0; const f = a.doc.renderPageSvg; a.doc.renderPageSvg = function (i) { n++; return f.call(this, i); }; return () => { a.doc.renderPageSvg = f; return n; }; };

const stop = heavy();
await a.ready(0);
for (let i = 0; i < pages; i++) { await a.renderPage(i, el, 1); ok(!/odpic:|;base64,/.test(el.innerHTML), '화면에는 사진을 품지 않는다'); }
same(stop(), 0, '화면을 그리는 동안 사진을 품은 그림을 만들지 않는다');
ok(blobs.size > 0);

for (let i = 0; i < pages; i++) {
  same(a.screenSvg(i), mod.noSyntheticBold(a.doc.renderPageSvg(i)), '그림 저장은 품은 그림');
  same(a.svg(i), mod.fauxBoldToDoubleDraw(a.screenSvg(i)), '인쇄도 품은 그림');
  ok(!/blob:|odpic:/.test(await a.printSvg(i)));
  same(await a.thumbSvg(i), a.screenSvg(i), '캔버스가 없으면 쪽 목록은 사진을 줄이지 않고 품는다');
}
// 부호를 켜도 쪽 목록에는 부호가 없다
const plain = await a.thumbSvg(0), was = marks.value;
Object.defineProperty(marks, 'value', { value: 'pc', configurable: true, writable: true });
await a.renderPage(0, el, 1); const marked = el.innerHTML;
same(await a.thumbSvg(0), plain); same(a.marked, 'pc', '화면의 부호는 그대로 켜져 있다');
a.contentChanged(); await a.renderPage(0, el, 1); same(el.innerHTML, marked);
Object.defineProperty(marks, 'value', { value: was, configurable: true, writable: true });

// 고치고 되돌려도 주소는 늘지 않고, 닫으면 하나도 남지 않는다
const count = blobs.size, snap = a.doc.saveSnapshot();
for (let n = 0; n < 3; n++) { a.doc.insertText(0, 0, 1, '가'); a.contentChanged(); for (let i = 0; i < pages; i++) await a.renderPage(i, el, 1); }
a.doc.restoreSnapshot(snap); a.contentChanged(); for (let i = 0; i < pages; i++) await a.renderPage(i, el, 1);
same(blobs.size, count);
// 사진이 많아 자리가 모자라도, 쪽에 얹혀 있는 사진의 주소는 풀지 않는다. 치운 쪽의 사진은 푼다
const urls = (e) => [...e.innerHTML.matchAll(/href="(blob:[^"]+)"/g)].map((m) => m[1]), els = Array.from({ length: pages }, fakePage);
a.pictures.most = 1; a.contentChanged();
for (let i = 0; i < pages; i++) await a.renderPage(i, els[i], 1);
el.isConnected = false;
for (const e of els) for (const u of urls(e)) ok(blobs.has(u), '보이는 쪽의 사진 주소가 살아 있다');
const gone = els.map(urls).findIndex((l, i, all) => l.some((u) => !all.some((o, k) => k !== i && o.includes(u)))), left = blobs.size; ok(gone >= 0);
els[gone].isConnected = false; const other = els.findIndex((_, i) => i !== gone); a.contentChanged(); await a.renderPage(other, els[other], 1);
ok(blobs.size < left, '치운 쪽의 사진은 푼다');
els[gone].isConnected = true; await a.renderPage(gone, els[gone], 1); ok(urls(els[gone]).every((u) => blobs.has(u)), '다시 그리면 새 주소');
a.dispose(); same(blobs.size, 0);
await close();
console.log(`picture-pages: ${pass} 통과`); process.exit(0);
