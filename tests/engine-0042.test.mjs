// 엔진 0042: 본문 세로쓰기를 그리고, 고치고, 두 형식으로 저장한다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { readCfb } = await import('../src/tools/cfb.js');
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const J = JSON.parse;
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; }, same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };
const drawn = (d, page = 0) => [...d.renderPageSvg(page).matchAll(/<text ([^>]*)>([^<]+)<\/text>/g)].map((m) => ({ c: m[2], a: m[1], x: +(/(?:^| )x="([-\d.]+)/.exec(m[1])?.[1] ?? /translate\(([-\d.]+)/.exec(m[1])?.[1]), y: +(/ y="([-\d.]+)/.exec(m[1])?.[1] ?? /translate\([-\d.]+[ ,]+([-\d.]+)/.exec(m[1])?.[1]) }));
const round = (svg) => svg.replace(/\d+\.\d+/g, (n) => (+n).toFixed(3));
const direction = (d, v) => d.setSectionDef(0, JSON.stringify({ textDirection: v }));

const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx'));
d.insertText(0, 0, 0, '자람과 도담은 세로로 글을 읽습니다. '.repeat(14));
d.splitParagraph(0, 0, 60);
const flat = d.renderPageSvg(0), paper = J(d.getPageInfo(0));
direction(d, 1);
same(J(d.getSectionDef(0)).textDirection, 1);
const g = drawn(d), first = g.slice(0, 3);
ok(first[0].x > paper.width * 0.6, '첫 줄은 오른쪽에서 시작한다');
ok(first[1].y > first[0].y && Math.abs(first[1].x - first[0].x) < 2, '글은 아래로 간다');
ok(g.at(-1).x < first[0].x - 30, '다음 줄은 왼쪽이다');
ok(g.every((t) => t.x > 0 && t.x < paper.width && t.y > 0 && t.y < paper.height), '용지를 벗어나지 않는다');
same([paper.width, paper.height], [J(d.getPageInfo(0)).width, J(d.getPageInfo(0)).height], '용지는 돌지 않는다');

// 커서 자리를 눌러 같은 글자로 돌아온다. 아래로 갈수록 뒤 글자다
for (const [para, n] of [[0, d.getParagraphLength(0, 0)], [1, d.getParagraphLength(0, 1)]]) for (let i = 0; i < n; i += 7) {
  const c = J(d.getCursorRect(0, para, i)), h = J(d.hitTest(c.pageIndex, c.x + c.width / 2, c.y + 1));
  ok(c.lying, '커서는 누워 있다');
  same([h.paragraphIndex, h.charOffset], [para, i], `${para}-${i}`);
}
const rects = J(d.getSelectionRects(0, 0, 0, 1, 90));
ok(rects.length > 1 && rects[1].x < rects[0].x, '고른 자리도 오른쪽 줄부터다');

// 두 형식으로 저장했다가 열어도 그대로다
for (const [name, bytes] of [['hwp', d.exportHwp()], ['hwpx', d.exportHwpx()]]) {
  const again = new HwpDocument(bytes);
  same(J(again.getSectionDef(0)).textDirection, 1, name);
  same(drawn(again).map((t) => [t.c, Math.round(t.x), Math.round(t.y)]), g.map((t) => [t.c, Math.round(t.x), Math.round(t.y)]), name);
  if (name === 'hwp') { direction(again, 2); const b = new HwpDocument(again.exportHwp()); same(J(b.getSectionDef(0)).textDirection, 2, '영문 세움'); b.free(); }
  again.free();
}

// 영문은 눕히거나 세운다
d.insertText(0, 0, 0, 'AB');
ok(/rotate|matrix/.test(drawn(d)[0].a), '눕힌 영문');
direction(d, 2);
ok(!/rotate|matrix/.test(drawn(d)[0].a), '세운 영문');
d.deleteText(0, 0, 0, 2);
direction(d, 0);
same(round(d.renderPageSvg(0)), round(flat), '가로쓰기로 돌리면 처음과 같다');
d.free();

// 글이 쪽을 넘고, 글자를 넣고 지워도 줄이 이어진다
const long = new HwpDocument(blankBytes(HwpDocument, 'hwpx'));
direction(long, 1);
for (let i = 0; i < 60; i++) { long.insertText(0, i, 0, '도담이 긴 글을 세로로 적습니다. '.repeat(6)); long.splitParagraph(0, i, long.getParagraphLength(0, i)); }
ok(long.pageCount() > 1, '쪽을 넘는다');
const before = long.renderPageSvg(0);
long.insertText(0, 0, 3, '가나다'); long.deleteText(0, 0, 3, 3);
same(long.renderPageSvg(0), before, '넣었다 지우면 그대로다');
long.free();
// HWP에 적는 줄의 기준선(0044): 세로쓰기는 글자 높이의 절반, 가로쓰기와 표 안은 85%. 화면은 저장하기 전과 같다
const lines = (bytes) => { // 69번 기록의 [글자 높이, 기준선]과 그 기록의 깊이
  const b = zlib.inflateRawSync(readCfb(bytes).entries.find((e) => e.path?.endsWith('Section0') || e.name === 'Section0').data), v = new DataView(b.buffer, b.byteOffset, b.length), out = [];
  for (let at = 0; at + 4 <= b.length;) {
    const h = v.getUint32(at, true); let size = h >>> 20; at += 4;
    if (size === 0xfff) { size = v.getUint32(at, true); at += 4; }
    if ((h & 0x3ff) === 69) for (let i = at; i + 36 <= at + size; i += 36) out.push([(h >>> 10) & 0x3ff, v.getInt32(i + 12, true), v.getInt32(i + 16, true)]);
    at += size;
  }
  return out;
};
for (const [direct, share] of [[0, 0.85], [1, 0.5], [2, 0.5]]) for (const from of ['hwp', 'hwpx']) {
  const doc = new HwpDocument(blankBytes(HwpDocument, from)), note = `${from} ${direct}`;
  if (direct) direction(doc, direct);
  doc.insertText(0, 0, 0, '새별이 ABC 글을 씁니다. '.repeat(12)); doc.applyCharFormat(0, 0, 4, 9, JSON.stringify({ fontSize: 2100 }));
  doc.splitParagraph(0, 0, 80); doc.createTable(0, 1, 0, 2, 2); doc.insertTextInCell(0, 1, 0, 0, 0, 0, '칸 안의 글');
  const seen = doc.renderPageSvg(0), out = doc.exportHwp(), all = lines(out), body = all.filter((l) => l[0] === 1), cell = all.filter((l) => l[0] > 1);
  same(doc.renderPageSvg(0), seen, `${note}: 저장해도 화면은 그대로다`);
  ok(body.length > 3 && cell.length >= 4 && body.some((l) => l[1] > 2000), note);
  ok(body.every(([, high, base]) => Math.abs(base - high * share) <= 1), `${note}: ${JSON.stringify(body)}`);
  ok(cell.every(([, high, base]) => Math.abs(base - high * 0.85) <= 1), `${note}: 표 안 ${JSON.stringify(cell)}`);
  // 다시 열어 고쳐도 줄이 어긋나지 않는다
  const again = new HwpDocument(out), spots = (d) => drawn(d).map((t) => [t.c, Math.round(t.x), Math.round(t.y)]);
  same(spots(again), spots(doc), `${note}: 다시 열기`);
  for (const d of [doc, again]) d.insertText(0, 0, 2, '나');
  same(spots(again), spots(doc), `${note}: 다시 열어 고치기`);
  ok(lines(again.exportHwp()).filter((l) => l[0] === 1).every(([, high, base]) => Math.abs(base - high * share) <= 1), `${note}: 고친 뒤 저장`);
  again.free(); doc.free();
}
console.log(`engine-0042: ${pass} 통과`);
