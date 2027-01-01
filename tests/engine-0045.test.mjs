// 엔진 0045: 사진 자리에 열쇠만 적은 그림. 사진은 한 번만 넘기고, 풀어 보면 사진을 품은 그림과 한 글자도 다르지 않다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { PictureUrls } = await import('../src/picture-urls.js');
const { makeDocs, pattern } = await import('../tools/perf/make-doc.mjs');
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; }, same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };

const blobs = new Map(), make = URL.createObjectURL, drop = URL.revokeObjectURL;
URL.createObjectURL = (b) => { const u = make.call(URL, b); blobs.set(u, b); return u; };
URL.revokeObjectURL = (u) => { blobs.delete(u); return drop.call(URL, u); };
/** blob 주소를 도로 base64로 */
const open = async (svg) => { for (const u of new Set(svg.match(/blob:[^"]+/g) || [])) { const b = blobs.get(u); svg = svg.replaceAll(u, `data:${b.type};base64,${Buffer.from(await b.arrayBuffer()).toString('base64')}`); } return svg; };

const { 'looks.hwpx': looks } = makeDocs(HwpDocument, blankBytes, 1);
const d = new HwpDocument(looks), pics = new PictureUrls(), pages = d.pageCount();
const all = async (note) => { for (let i = 0; i < pages; i++) { const light = pics.fill(d.renderPageSvgKeyed(i), d); ok(!/odpic:|base64|data:,/.test(light), `${note} ${i + 1}쪽: 사진이 남지 않는다`); ok(await open(light) === d.renderPageSvg(i), `${note} ${i + 1}쪽: 풀면 같다`); } };
await all('연 뒤');
const count = blobs.size;
ok(count > 0 && count < 8, '같은 사진은 주소도 하나다');
const key = /odpic:([0-9a-f-]+)/.exec(d.renderPageSvgKeyed(0))[1];
same(d.takePicture(key), undefined, '한 번 준 사진은 다시 주지 않는다');
same(d.pictureMime(key), 'image/png');
same(d.takePicture('없는 열쇠'), undefined);

// 글을 고치고 되돌려도 사진은 그대로다
const snap = d.saveSnapshot();
d.insertText(0, 0, 3, '가나다'); await all('고친 뒤');
d.restoreSnapshot(snap); await all('되돌린 뒤');
same(blobs.size, count, '주소가 늘지 않는다');

// 효과를 바꾸면 다른 사진이다
const para = [...Array(d.getParagraphCount(0)).keys()].find((p) => { try { return JSON.parse(d.getPictureProperties(0, p, 0)).width; } catch { return false; } });
d.setPictureProperties(0, para, 0, JSON.stringify({ brightness: -40 })); await all('밝기를 바꾼 뒤');
ok(blobs.size > count, '새 사진은 새 주소를 받는다');

// 자리가 모자라면 오래 안 쓴 것부터 풀고, 다시 그리면 엔진이 또 준다
let gone = [];
pics.most = 1; const first = pics.fill(d.renderPageSvgKeyed(0), d, (urls) => { gone = urls; });
ok(gone.length > 0 && gone.every((u) => !blobs.has(u) && !first.includes(u)), '지금 쓰는 사진은 풀지 않는다');
pics.most = 1e9; await all('푼 뒤');

// 문서를 새로 열면 엔진이 또 들고 있으니 가져와 비운다. 주소는 그대로 쓴다
const again = new HwpDocument(looks), before = blobs.size; pics.renew();
const re = pics.fill(again.renderPageSvgKeyed(pages - 1), again);
same(blobs.size, before, '다시 열어도 같은 사진은 그대로');
for (const m of again.renderPageSvgKeyed(pages - 1).matchAll(/odpic:([0-9a-f-]+)/g)) same(again.takePicture(m[1]), undefined, '엔진에 남기지 않는다');
ok(await open(re) === again.renderPageSvg(pages - 1));
pics.dispose(); same(blobs.size, 0, '닫으면 모두 푼다');

// 글에 적힌 비슷한 글은 건드리지 않는다
const t = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); t.insertText(0, 0, 0, `href="odpic:${key}"`);
same(new PictureUrls().fill(t.renderPageSvgKeyed(0), t), t.renderPageSvg(0));
ok(pattern(20, 10, 1).equals(pattern(20, 10, 1)), '무늬 사진은 늘 같다');
for (const x of [d, again, t]) x.free();
console.log(`engine-0045: ${pass} 통과`);
