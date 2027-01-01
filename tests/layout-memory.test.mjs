// 앞에 배치한 칸이나 앞서 연 문서가 다음 칸의 자리를 바꾸지 않는지(엔진 패치 0029).
// 고치기 전에는 칸을 그리려고 잠깐 만든 사본의 메모리 주소가 다시 쓰이면서, 안쪽 표가 큰 칸이 앞 칸의 높이로 놓였다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
const { readZip, writeZip } = await import('../src/tools/zip.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.5; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const dec = new TextDecoder(), enc = new TextEncoder(), isSec = (f) => /section0\.xml$/.test(f.name);

// 한 칸짜리 표 안에 글 '가'와 글자처럼 놓인 표. 이 행을 불려 여러 문서를 만든다.
const d = new HwpDocument(blankBytes(HwpDocument, 'hwp')), o = new DocOps(d);
o.table({ sec: 0, para: 0, off: 0, cell: null }, 1, 1);
const c = JSON.parse(d.getPageControlLayout(0)).controls.find((v) => v.type === 'table');
const cell = (off) => ({ sec: 0, para: c.paraIdx, off, cell: { ppi: c.paraIdx, path: [{ controlIndex: c.controlIdx, cellIndex: 0, cellParaIndex: 0 }] } });
o.insert(cell(0), '가'); o.table(cell(1), 1, 1);
const zip = await readZip(d.exportHwpx()); d.free();
const xml = dec.decode(zip.find(isSec).data), s = xml.indexOf('<hp:tr>'), e = xml.lastIndexOf('</hp:tr>') + 8, tr = xml.slice(s, e), k = tr.indexOf('<hp:tbl');
assert.ok(k > 0 && tr.includes('treatAsChar="1"'), '안쪽 표가 글자처럼 놓임');
const make = (rows) => writeZip(zip.map((f) => {
  if (!isSec(f)) return f;
  const body = rows.map((n, i) => { // n: 안쪽 표의 문단 수
    const inner = tr.slice(k).replace(/(<hp:subList[^>]*>)(<hp:p [\s\S]*?<\/hp:p>)/, (_, a, p) => a + p.replace('<hp:t></hp:t>', '<hp:t>나</hp:t>').repeat(n)), t = inner.lastIndexOf('<hp:cellAddr');
    return tr.slice(0, k) + inner.slice(0, t) + inner.slice(t).replace('rowAddr="0"', `rowAddr="${i}"`);
  }).join('');
  return { ...f, data: enc.encode(xml.slice(0, s).replace('rowCnt="1"', `rowCnt="${rows.length}"`) + body + xml.slice(e)) };
}));
const draw = (bytes) => { const v = new HwpDocument(bytes), r = Array.from({ length: v.pageCount() }, (_, i) => v.renderPageSvg(i)); v.free(); return r; };
// 바깥 칸마다: [칸 위에서 '가'까지, 칸 높이]
const cells = (svg) => {
  const text = [...svg.matchAll(/<text x="[\d.]+" y="([\d.]+)"[^>]*>가</g)].map((m) => +m[1]);
  const clip = [...svg.matchAll(/id="cell-clip-\d+"><rect x="[\d.]+" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number)), wide = Math.max(...clip.map((v) => v[1]));
  return clip.filter((v) => v[1] === wide).sort((a, b) => a[0] - b[0]).map((v, i) => [text[i] - v[0], v[2]]);
};
const alone = {};
for (const n of [1, 2, 4, 6]) { const r = cells(draw(await make([n]))[0]); assert.equal(r.length, 1); alone[n] = r[0]; }
assert.ok(alone[6][1] > alone[1][1] + 50, '안쪽 표가 크면 칸도 높다'); pass++;
for (const rows of [[1, 4], [4, 1], [2, 6], [1, 6, 1], [6, 2, 4], [1, 2, 4, 6]]) {
  const got = cells(draw(await make(rows))[0]);
  assert.equal(got.length, rows.length);
  rows.forEach((n, i) => got[i].forEach((v, j) => assert.ok(Math.abs(v - alone[n][j]) < 0.1, `행 ${rows} 가운데 ${i + 1}번째 ${j ? '칸 높이' : '글 자리'}: ${v} ≠ ${alone[n][j]}`)));
  pass++;
}
{ // 다른 문서를 여러 개 연 뒤에도 같은 그림
  const x = await make([1, 6, 2, 4, 1, 6, 4, 2, 6, 1, 4, 6]), first = draw(x);
  for (const rows of [[6, 1, 4], [2, 2, 6, 1, 1, 4, 6, 2], [4], [1, 1, 1, 6, 6, 6, 2, 4, 2, 4]]) { draw(await make(rows)); assert.deepEqual(draw(x), first, '앞서 연 문서와 상관없이 같음'); pass++; }
}
console.log(`배치 기억 시험 ${pass}가지 통과`);
