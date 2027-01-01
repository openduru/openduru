// 엔진 0039로 하는 일: 변경 기록 정리, 동영상·소리 개체, 표 안의 줄 격자. 저장한 뒤 다시 열어서도 본다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js'), { DocOps } = await import('../src/edit/doc-ops.js');
const { readZip, writeZip } = await import('../src/tools/zip.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0; const J = JSON.parse, ok = (name, got, want = true) => { assert.deepEqual(got, want, name); pass++; };
const lines = (d) => Array.from({ length: d.getParagraphCount(0) }, (_, i) => d.getTextRange(0, i, 0, d.getParagraphLength(0, i)));
const blank = blankBytes(HwpDocument, 'hwpx'), start = { sec: 0, para: 0, off: 0, cell: null };
const patch = async (bytes, edit) => writeZip((await readZip(bytes)).map(({ name, data }) => ({ name, data: edit[name] ? new TextEncoder().encode(edit[name](new TextDecoder().decode(data))) : data })));

// ---------------- 변경 기록 ----------------
{
  const d = new HwpDocument(blank), ops = new DocOps(d); let p = start;
  for (const t of ['첫 줄 AAA 끝', '둘째 BBB', '셋째 줄']) { p = ops.insert(p, t); if (t !== '셋째 줄') p = ops.split(p); }
  const plain = d.exportHwpx(); d.free();
  ok('기록 없는 문서', J(HwpDocument.trackedChanges(plain)), []);
  const mark = (k, id, n, end = 0) => [`<hp:${k}Begin Id="${n}" TcId="${id}"/>`, `<hp:${k}End Id="${n}" TcId="${id}" paraend="${end}"/>`];
  const [i1, i2] = mark('insert', 1, 1), [d1, d2] = mark('delete', 2, 2, 1);
  const tracked = await patch(plain, {
    'Contents/header.xml': (s) => s.replace('</hh:refList>', '<hh:trackChanges itemCnt="3"><hh:trackChange type="Insert" date="2026-12-26T01:02:00Z" authorID="1" hide="0" id="1"/><hh:trackChange type="Delete" date="2026-12-26T01:03:00Z" authorID="2" hide="0" id="2"/><hh:trackChange type="CharShape" date="2026-12-26T01:04:00Z" authorID="1" hide="0" id="3" charshapeID="0"/></hh:trackChanges><hh:trackChangeAuthors itemCnt="2"><hh:trackChangeAuthor name="자람" mark="1" id="1"/><hh:trackChangeAuthor name="도담" mark="1" id="2"/></hh:trackChangeAuthors></hh:refList>'),
    'Contents/section0.xml': (s) => s.replace('AAA', `${i1}A&amp;A${i2}`).replace('BBB', `${d1}BBB${d2}`),
  });
  const list = J(HwpDocument.trackedChanges(tracked));
  ok('목록', list.map((c) => [c.id, c.kind, c.author, c.text, c.places]), [[1, 'insert', '자람', 'A&A', 1], [2, 'delete', '도담', 'BBB¶', 1], [3, 'charShape', '자람', '', 0]]);
  ok('목록을 읽어도 보통 열기는 그대로', lines(new HwpDocument(tracked)), ['첫 줄 A&A 끝', '둘째 BBB', '셋째 줄']);
  for (const [accept, want] of [[[1, 2], ['첫 줄 A&A 끝', '둘째 셋째 줄']], [[], ['첫 줄  끝', '둘째 BBB', '셋째 줄']], [[1], ['첫 줄 A&A 끝', '둘째 BBB', '셋째 줄']], [[2], ['첫 줄  끝', '둘째 셋째 줄']]]) {
    const r = HwpDocument.openTrackedChoice(tracked, undefined, JSON.stringify(accept)); ok(`정리 ${accept}`, lines(r), want);
    for (const out of [r.exportHwpx(), r.exportHwp()]) { ok('다시 열어도', lines(new HwpDocument(out)), want); ok('기록이 남지 않음', J(HwpDocument.trackedChanges(out)), []); }
    r.free();
  }
}

// ---------------- 동영상·소리 ----------------
{
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)), sound = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 251);
  const d = new HwpDocument(blank), ops = new DocOps(d); let p = ops.insert(start, '앞');
  p = ops.picture(p, png, 20000, 5000, 640, 160, 'png'); d.setPictureVideo(0, 0, '', ops.lastPicture, sound, 'wav');
  p = ops.picture(p, png, 9000, 9000, 100, 100, 'png'); // 뒤에 넣은 그림과 번호가 섞이지 않아야 한다
  const find = (doc) => { for (let c = 0; c < 8; c++) try { return [J(doc.pictureVideoInfo(0, 0, '', c)), c]; } catch { /* 다른 개체 */ } return null; };
  let bytes = [d.exportHwpx(), d.exportHwp()];
  for (let round = 0; round < 2; round++) {
    const next = [];
    for (const b of bytes) {
      const r = new HwpDocument(b), [info, c] = find(r);
      ok('담은 파일', [info.web, info.extension.toLowerCase(), Buffer.compare(Buffer.from(r.pictureVideoData(0, 0, '', c)), Buffer.from(sound))], [false, 'wav', 0]);
      ok('대표 화면과 크기', [r.getControlImageData(0, 0, '', c).length, J(r.getPictureProperties(0, 0, c)).width, J(r.getPictureProperties(0, 0, c)).video], [png.length, 20000, 'file']);
      next.push(r.exportHwpx(), r.exportHwp()); r.free();
    }
    bytes = next;
  }
  d.free();
}

// ---------------- 표 안의 줄 격자 ----------------
{
  const heights = (grid) => {
    const d = new HwpDocument(blank), ops = new DocOps(d);
    d.setSectionDef(0, JSON.stringify({ lineGrid: grid }));
    const at = ops.table(start, 1, 1); ops.insert(at, '가나다라마바사아자차카타파하 '.repeat(12)); ops.layoutChanged();
    const ys = [...new Set([...d.renderPageSvg(0).matchAll(/<text[^>]* y="([\d.]+)"/g)].map((m) => +m[1]))].sort((a, b) => a - b); d.free();
    return ys.slice(1).map((y, i) => Math.round((y - ys[i]) * 75));
  };
  const free = heights(0), snapped = heights(2400);
  ok('격자가 없으면 줄 간격대로', free.length > 1 && free.every((h) => Math.abs(h - 1600) < 20)); ok('격자에 맞춤', snapped.length > 1 && snapped.every((h) => Math.abs(h - 2400) < 20));
}
console.log(`engine-0039: ${pass}개 통과`);
