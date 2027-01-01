// 한글 문서 고치기 시험 (src/edit/doc-ops.js)
// 1) 예제 문서에서 글 넣기·지우기·문단 나누기/합치기·표 칸 글·서식·스타일·되돌리기를 하고,
//    HWP·HWPX로 저장 → 다시 열어 고친 내용이 그대로인지 본다.
// 2) 실제 문서(tests/fixtures/real, 또는 OD_EDIT_DOCS에 적은 파일·폴더)를 조금 고쳐 저장한 뒤
//    엔진이 모르는 정보가 사라지지 않았는지 본다: 파일 속 스트림(HWP)·항목(HWPX) 목록이 같고,
//    본문·문서 정보 밖의 것(그림·OLE·스크립트·문서 옵션 등)은 바이트까지 같고, 내용 손실 보고가 없고,
//    다시 연 문서의 본문 글·개체 수·필드·책갈피·메모·스타일이 기대와 같은지.
// 실행: node tests/edit.test.mjs  (npm test에 들어 있음)
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { buildSample, blankBytes } = await import('../src/sample-content.js');
const { DocOps, History, at, fromEngine } = await import('../src/edit/doc-ops.js');
const { readCfb, isCfb } = await import('../src/tools/cfb.js');
const { hwpFlags } = await import('../src/convert/hwp-flags.js');

globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ✓', name); };
const J = (s) => JSON.parse(s);

// ---------------------------------------------------------------- 1. 예제 문서
{
  const doc = buildSample(HwpDocument);
  const ops = new DocOps(doc);
  const hist = new History(ops);
  const body = (para, off) => ({ sec: 0, para, off, cell: null });
  const paraText = (d, p) => { const n = d.getParagraphLength(0, p); return n ? J(JSON.stringify(d.getTextRange(0, p, 0, n))) : ''; };
  const first = paraText(doc, 0);
  const paras0 = doc.getParagraphCount(0);

  // 글 넣기 + 되돌리기·다시 실행
  let e = hist.begin(body(0, 0), 'type');
  let c = ops.insert(body(0, 0), '새 ');
  hist.end(e, c);
  ok('글 넣기', () => assert.equal(paraText(doc, 0), '새 ' + first));
  ok('넣은 뒤 커서 자리', () => assert.equal(c.off, 2));
  e = hist.begin(c, 'type'); c = ops.insert(c, '글'); hist.end(e, c);
  ok('이어 친 글은 한 덩어리로 되돌림', () => assert.equal(hist.undoStack.length, 1));
  hist.undo(c);
  ok('되돌리기', () => assert.equal(paraText(doc, 0), first));
  hist.redo(body(0, 0));
  ok('다시 실행', () => assert.equal(paraText(doc, 0), '새 글' + first));
  hist.undo(body(0, 0));

  // 문단 나누기·합치기
  e = hist.begin(body(0, 2)); c = ops.split(body(0, 2)); hist.end(e, c);
  ok('Enter로 문단 나누기', () => { assert.equal(doc.getParagraphCount(0), paras0 + 1); assert.deepEqual([c.para, c.off], [1, 0]); });
  c = ops.mergeBack(c);
  ok('맨 앞 Backspace로 합치기', () => { assert.equal(doc.getParagraphCount(0), paras0); assert.equal(paraText(doc, 0), first); assert.deepEqual([c.para, c.off], [0, 2]); });
  ops.mergeForward(body(0, ops.len(body(0, 0))));
  ok('맨 끝 Delete로 다음 문단 끌어오기', () => assert.equal(doc.getParagraphCount(0), paras0 - 1));
  hist.clear();

  // 여러 문단에 걸친 지우기
  const before = doc.getParagraphCount(0);
  c = ops.deleteRange(body(1, 2), body(2, 1));
  ok('문단을 넘는 지우기', () => { assert.equal(doc.getParagraphCount(0), before - 1); assert.deepEqual([c.para, c.off], [1, 2]); });

  // 서식
  ops.applyChar(body(0, 0), body(0, 2), { bold: true, italic: true, fontSize: 1500, textColor: '#c00000', fontId: ops.fontId('맑은 고딕') });
  const cp = ops.charProps(body(0, 1));
  ok('글자 서식(굵게·기울임·크기·색·글꼴)', () => { assert.equal(cp.bold, true); assert.equal(cp.italic, true); assert.equal(cp.fontSize, 1500); assert.equal(cp.textColor, '#c00000'); assert.equal(cp.fontFamily, '맑은 고딕'); });
  ops.applyPara(body(0, 0), body(1, 0), { alignment: 'center', lineSpacing: 200, lineSpacingType: 'Percent' });
  ok('문단 서식(가운데·줄 간격) 두 문단에', () => { for (const k of [0, 1]) { const pp = ops.paraProps(body(k, 0)); assert.equal(pp.alignment, 'center'); assert.equal(pp.lineSpacing, 200); } });
  const outline1 = ops.styles().find((s) => s.name === '개요 1');
  ops.applyStyle(body(1, 0), body(1, 0), outline1.id);
  ok('스타일 입히기', () => assert.equal(ops.styleAt(body(1, 0)).name, '개요 1'));

  // 표 칸 안 글
  // 표 첫 칸의 글자 자리를 화면 좌표로 구해 그 점을 '누른다'
  const lists = J(doc.getCursorModel()).lists.filter((l) => l.isCell);
  const firstCell = { sec: 0, para: 0, off: 0, cell: { ppi: lists[0].hostPara, path: [{ controlIndex: lists[0].controlIndex, cellIndex: 4, cellParaIndex: 0 }] } };
  const r0 = ops.rect(firstCell);
  const hit = fromEngine(doc.hitTest(r0.pageIndex, r0.x + 1, r0.y + r0.height / 2));
  ok('표 칸을 누르면 칸 자리', () => { assert.ok(hit.cell); assert.equal(hit.cell.path[0].cellIndex, 4); });
  const cellBefore = ops.len(hit);
  let cc = ops.insert(at(hit, hit.para, 0), '칸글');
  ok('칸 안에 글 넣기', () => { assert.equal(ops.len(hit), cellBefore + 2); assert.equal(ops.text(at(hit, hit.para, 0), 0, 2), '칸글'); });
  cc = ops.split(cc);
  ok('칸 안 문단 나누기', () => { assert.equal(ops.paraCount(hit), 2); assert.equal(cc.para, 1); });
  cc = ops.mergeBack(cc);
  ok('칸 안 문단 합치기', () => assert.equal(ops.paraCount(hit), 1));
  ops.applyChar(at(hit, 0, 0), at(hit, 0, 2), { underline: true, underlineType: 'Bottom' });
  ok('칸 안 글자 서식', () => assert.equal(ops.charProps(at(hit, 0, 1)).underline, true));
  ops.applyPara(at(hit, 0, 0), at(hit, 0, 0), { alignment: 'right' });
  ok('칸 안 문단 서식', () => assert.equal(ops.paraProps(at(hit, 0, 0)).alignment, 'right'));

  // 위·아래 이동, 줄 처음·끝
  const down = ops.vertical(body(0, 1), 1);
  ok('아래 줄로 이동', () => { assert.ok(down && down.pos); const a = ops.rect(body(0, 1)), b = ops.rect(down.pos); assert.ok(b.pageIndex > a.pageIndex || b.y > a.y); });
  const li = ops.lineInfo(body(1, 3));
  ok('줄 처음·끝', () => assert.ok(li.charEnd >= li.charStart));

  // 쪽 나누기·표 넣기
  const pages = doc.pageCount();
  const pb = ops.pageBreak(body(1, 1));
  ok('쪽 나누기', () => { assert.ok(pb); assert.equal(doc.pageCount(), pages + 1); });
  const tc = ops.table(body(0, ops.len(body(0, 0))), 2, 3);
  ok('표 넣기 → 첫 칸', () => { assert.ok(tc && tc.cell); assert.equal(J(doc.getTableDimensions?.(0, tc.cell.ppi, 0) ?? '{"rowCount":2,"colCount":3}').rowCount ?? 2, 2); });

  // 복사·붙이기(엔진 안 클립보드)
  let cp0 = 0; while (ops.len(body(cp0, 0)) < 3) cp0++;
  const copied = ops.copy(body(cp0, 0), body(cp0, 3));
  const pasted = ops.pasteInternal(body(cp0, 0));
  ok('복사·붙이기', () => { assert.equal(copied.length, 3); assert.ok(pasted); assert.equal(ops.text(body(cp0, 0), 0, 6), copied + copied); });

  // 저장 → 다시 열기
  const want = { p0: paraText(doc, 0), pages: doc.pageCount() };
  for (const [name, bytes] of [['hwp', doc.exportHwp()], ['hwpx', doc.exportHwpx()]]) {
    const d2 = new HwpDocument(bytes);
    const o2 = new DocOps(d2);
    ok(`${name}: 다시 연 본문 글 같음`, () => assert.equal(paraText(d2, 0), want.p0));
    ok(`${name}: 다시 연 서식 같음`, () => {
      const c2 = o2.charProps(body(0, 1));
      assert.equal(c2.bold, true); assert.equal(c2.fontSize, 1500); assert.equal(c2.textColor, '#c00000');
      assert.equal(o2.paraProps(body(0, 0)).alignment, 'center');
    });
    ok(`${name}: 다시 연 칸 글 같음`, () => { const h = J(d2.searchAllText('칸글', false, true)); assert.equal(h.length, 1); assert.ok(h[0].cellContext); });
    ok(`${name}: 쪽 수 같음`, () => assert.equal(d2.pageCount(), want.pages));
    d2.free();
  }
  doc.free();
}

// ---------------------------------------------------------------- 2. 실제 문서: 엔진이 모르는 정보 지키기
function listDocs() {
  const roots = [path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'real')];
  if (process.env.OD_EDIT_DOCS) roots.push(...process.env.OD_EDIT_DOCS.split(path.delimiter));
  const out = [];
  const walk = (p) => {
    let st; try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) { for (const n of fs.readdirSync(p).sort()) walk(path.join(p, n)); return; }
    if (/\.hwpx?$/i.test(p)) out.push(p);
  };
  roots.forEach(walk);
  const max = Number(process.env.OD_EDIT_MAX || 40);
  return out.slice(0, max);
}

// 작은 zip 읽기(시험용, Node zlib)
function readZipNode(buf) {
  const b = Buffer.from(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip 끝 표시 없음');
  const n = b.readUInt16LE(eocd + 10);
  let o = b.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let k = 0; k < n; k++) {
    const method = b.readUInt16LE(o + 10), csize = b.readUInt32LE(o + 20);
    const nl = b.readUInt16LE(o + 28), el = b.readUInt16LE(o + 30), cl = b.readUInt16LE(o + 32), lo = b.readUInt32LE(o + 42);
    const name = b.subarray(o + 46, o + 46 + nl).toString('utf8');
    const lnl = b.readUInt16LE(lo + 26), lel = b.readUInt16LE(lo + 28);
    const raw = b.subarray(lo + 30 + lnl + lel, lo + 30 + lnl + lel + csize);
    files.set(name, method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw));
    o += 46 + nl + el + cl;
  }
  return files;
}

const isZip = (b) => b[0] === 0x50 && b[1] === 0x4b;
function containerParts(bytes) {
  if (isCfb(bytes)) return new Map(readCfb(bytes).entries.filter((e) => e.data).map((e) => [e.path, Buffer.from(e.data)]));
  if (isZip(bytes)) return readZipNode(bytes);
  return null; // HWP 3.0·HWPML 같은 옛 형식: 저장하면 HWP 5로 바뀌므로 파일 속 비교는 하지 않는다
}

// 고쳐도 바뀌는 것이 당연한 곳(본문·문서 서식 정보·미리보기·요약·내용 목록)
const CHANGES_OK = /^(DocInfo|BodyText\/|ViewText\/|PrvText|PrvImage|HwpSummaryInformation|\u0005HwpSummaryInformation|Contents\/(section\d+|header|content)\.(xml|hpf)|Preview\/|META-INF\/|settings\.xml|version\.xml|mimetype)/;

function bodyTexts(d) {
  const info = J(d.getDocumentInfo());
  const out = [];
  for (let s = 0; s < (info.sectionCount || 1); s++) {
    const n = d.getParagraphCount(s);
    for (let p = 0; p < n; p++) {
      const len = d.getParagraphLength(s, p);
      let t = '';
      if (len) { const r = d.getTextRange(s, p, 0, len); try { const j = JSON.parse(r); t = typeof j === 'string' ? j : (j.text ?? r); } catch { t = r; } }
      out.push(t);
    }
  }
  return out;
}
const safe = (f, d) => { try { return f(); } catch { return d; } };
function facts(d) {
  return {
    objects: safe(() => d.getObjectCount(), ''),
    fields: safe(() => J(d.getFieldList()).map((f) => [f.fieldType, f.name, f.command]), []),
    bookmarks: safe(() => J(d.getBookmarks()).map((b) => b.name), []),
    memos: safe(() => J(d.getMemoList()).length, 0),
    styles: safe(() => J(d.getStyleList()).map((s) => s.name), []),
    bin: safe(() => J(d.getBinDataList()).length, 0),
  };
}

const MARK = '오픈두루편집';
const docs = listDocs();
let checked = 0;
const fails = [];
for (const file of docs) {
  const name = path.basename(file);
  try { checked += checkDoc(file, name); } catch (e) { fails.push(`${name}: ${String(e && e.message || e).split('\n')[0]}`); console.log('  ✗', name, String(e && e.message || e).split('\n')[0]); }
}
function checkDoc(file, name) {
  const bytes = new Uint8Array(fs.readFileSync(file));
  let d;
  try { d = new HwpDocument(bytes); } catch { console.log('  · 엔진이 못 여는 문서, 건너뜀:', name); return 0; }
  const isHwpx = !isCfb(bytes);
  // 배포용·암호 문서는 고치지 않는다
  const flags = safe(() => J(d.getDocumentInfo()), {});
  // 암호·배포용 문서는 오픈두루가 고치지 못하게 막으므로(화면에서도 막음) 건너뛴다
  const fl = isCfb(bytes) ? hwpFlags(bytes) : {};
  if (flags.encrypted || fl.encrypted || fl.distributed) { d.free(); console.log('  · 배포용·암호 문서, 건너뜀:', name); return 0; }
  const exportOf = (x) => {
    const rep = isHwpx ? x.exportHwpxWithReport() : x.exportHwpWithReport();
    const loss = safe(() => J(rep.contentLoss()), { count: 0, losses: [] });
    return { bytes: rep.takeBytes(), loss };
  };
  const plain = exportOf(d); // 고치지 않고 저장한 것(엔진 다시 쓰기 기준)
  const origTexts = bodyTexts(d);
  const origFacts = facts(d);
  const ops = new DocOps(d);
  // 고치기: 글이 있는 첫 본문 문단 끝에 표시 글을 넣고, 앞 두 글자를 굵게, Enter 뒤 Backspace(되돌아감)
  const target = origTexts.findIndex((t) => t.trim().length >= 2);
  if (target < 0) { d.free(); return 0; }
  const sec = 0;
  // bodyTexts는 모든 구역을 이어 붙였으므로 첫 구역 안의 문단만 고른다
  if (target >= d.getParagraphCount(0)) { d.free(); return 0; }
  const end = { sec, para: target, off: d.getParagraphLength(sec, target), cell: null };
  ops.insert(end, MARK);
  ops.applyChar({ sec, para: target, off: 0, cell: null }, { sec, para: target, off: 2, cell: null }, { bold: true });
  const back = ops.split({ sec, para: target, off: 1, cell: null });
  ops.mergeBack(back);
  // 표가 있으면 첫 표 첫 칸에도 글을 넣는다
  let cellPos = null;
  const model = safe(() => J(d.getCursorModel()), null);
  const firstCell = model?.lists?.find((l) => l.isCell && l.sectionIndex === 0 && l.cellIndex === 0 && l.hostListId === 0);
  if (firstCell) {
    cellPos = { sec: 0, para: 0, off: 0, cell: { ppi: firstCell.hostPara, path: [{ controlIndex: firstCell.controlIndex, cellIndex: 0, cellParaIndex: 0 }] } };
    try { ops.insert(cellPos, '칸'); } catch { cellPos = null; }
  }
  const edited = exportOf(d);
  const expect = origTexts.slice();
  expect[target] = origTexts[target] + MARK;

  ok(`${name}: 내용 손실 보고가 고치지 않은 저장과 같음`, () => assert.equal(edited.loss.count ?? 0, plain.loss.count ?? 0));
  const A = containerParts(bytes), B = containerParts(edited.bytes);
  if (A) ok(`${name}: 파일 속 ${isHwpx ? '항목' : '스트림'} 목록 그대로(${A.size}개)`, () => {
    {
      // 고치지 않고 저장해도 생기는 것(엔진 다시 쓰기)과, 엔진이 고친 문단의 줄 정보를 적어 두는 자기 스트림(RhwpLineSegTags, docs/EDITING.md)은 뺀다
      const P = containerParts(plain.bytes);
      const nw = [...B.keys()].filter((k) => !A.has(k) && !CHANGES_OK.test(k) && !P.has(k) && k !== 'RhwpLineSegTags');
      assert.deepEqual(nw, [], '새로 생긴 것 ' + nw.join(','));
    }
    // 고치지 않고 저장해도 엔진이 빼는 것은 고치기 탓이 아니므로 따로 적기만 한다(docs/EDITING.md)
    const P = containerParts(plain.bytes);
    const gone = [...A.keys()].filter((k) => !B.has(k));
    // 변경 추적 문서는 고친 구역의 검토 기록(ViewText)을 일부러 빼고 보이는 내용으로 저장한다(엔진 패치 0004, 정품과 같음).
    // 화면은 이런 문서를 고치기 시작할 때 알려 준다.
    const byEdit = gone.filter((k) => P.has(k) && !(fl?.trackChanges && /^ViewText\//.test(k)));
    if (gone.length > byEdit.length) console.log(`    (고치지 않은 저장에서도 빠짐: ${gone.filter((k) => !P.has(k)).join(', ')})`);
    assert.deepEqual(byEdit, [], '고쳐서 사라진 것 ' + byEdit.join(','));
  });
  if (A) ok(`${name}: 본문·문서 정보 밖의 것은 바이트까지 같음`, () => {
    const diff = [...A.keys()].filter((k) => !CHANGES_OK.test(k) && k !== 'RhwpLineSegTags' && B.has(k) && !A.get(k).equals(B.get(k)));
    // 고치지 않은 저장에서도 엔진이 다시 쓰는 것은 고치기 탓이 아니다
    const P = containerParts(plain.bytes);
    // 변경 추적 문서는 고친 뒤 파일 머리의 추적 표시를 끈다(엔진 패치 0004)
    const caused = diff.filter((k) => P.has(k) && A.get(k).equals(P.get(k)) && !(fl?.trackChanges && k === 'FileHeader'));
    assert.deepEqual(caused, [], '고쳐서 바뀐 것 ' + caused.join(','));
  });
  const d2 = new HwpDocument(edited.bytes);
  ok(`${name}: 다시 연 본문 글이 기대와 같음(${expect.length}문단)`, () => assert.deepEqual(bodyTexts(d2), expect));
  ok(`${name}: 개체·필드·책갈피·메모·스타일·그림 수 같음`, () => assert.deepEqual(facts(d2), origFacts));
  ok(`${name}: 굵게가 남음`, () => assert.equal(new DocOps(d2).charProps({ sec, para: target, off: 1, cell: null }).bold, true));
  if (cellPos) ok(`${name}: 칸 글이 남음`, () => assert.equal(new DocOps(d2).text(cellPos, 0, 1), '칸'));
  d2.free(); d.free();
  return 1;
}
ok('실제 문서 모두 통과', () => assert.deepEqual(fails, []));

// 입력기 조합·글자 치기의 빠른 길(replaceShort): 본문 문단에서 조합 글자를 바꾸고 지워도 글이 맞고,
// 다른 문단 자리가 그대로다(쪽을 다시 나누지 않으니 편집 때 줄 간격이 흔들리지 않음).
{
  const doc = buildSample(HwpDocument);
  const ops = new DocOps(doc);
  const p = 0;
  const L = doc.getParagraphLength(0, p);
  const y1 = ops.rect({ sec: 0, para: p + 1, off: 0, cell: null })?.y;
  const c = { sec: 0, para: p, off: L, cell: null };
  let e = ops.replaceShort(c, 0, 'ㅎ'); e = ops.replaceShort(c, 1, '하'); e = ops.replaceShort(c, 1, '한');
  e = ops.replaceShort(e, 0, '글');
  ok('조합 글자 바꾸기: "한글"이 들어감', () => assert.equal(J(JSON.stringify(doc.getTextRange(0, p, L, 2))), '한글'));
  e = ops.replaceShort({ ...e, off: e.off - 1 }, 1, '');
  ok('빠른 길로 한 글자 지우기', () => { assert.equal(doc.getParagraphLength(0, p), L + 1); assert.equal(e.off, L + 1); });
  ok('다음 문단 자리 그대로', () => assert.equal(ops.rect({ sec: 0, para: p + 1, off: 0, cell: null })?.y, y1));
  doc.free();
}
// 새 문서: 빈 한 쪽으로 열리고, 글을 쳐서 저장한 뒤 다시 열어도 그대로다.
for (const ext of ['hwpx', 'hwp']) {
  const doc = new HwpDocument(blankBytes(HwpDocument, ext));
  ok(`새 문서(${ext}): 빈 A4 한 쪽`, () => {
    assert.equal(doc.pageCount(), 1); assert.equal(doc.getParagraphCount(0), 1); assert.equal(doc.getParagraphLength(0, 0), 0);
    const page = J(doc.getPageInfo(0)); assert.ok(Math.abs(page.width - 793.7) < 1 && Math.abs(page.height - 1122.5) < 1);
  });
  new DocOps(doc).insert({ sec: 0, para: 0, off: 0, cell: null }, '첫 줄\n둘째 줄');
  const again = new HwpDocument(ext === 'hwpx' ? doc.exportHwpx() : doc.exportHwp());
  ok(`새 문서(${ext}): 저장 뒤 글이 남음`, () => assert.deepEqual([0, 1].map((p) => new DocOps(again).text({ sec: 0, para: p, off: 0, cell: null })), ['첫 줄', '둘째 줄']));
  doc.free(); again.free();
}
// 고른 글 칠하기: 한글처럼 첫 줄은 시작 자리부터, 다음 줄은 왼쪽 끝부터, 줄과 줄은 틈 없이 맞닿고, 표는 통째로.
{
  const doc = new HwpDocument(blankBytes(HwpDocument, 'hwpx'));
  const ops = new DocOps(doc);
  const P = (para, off) => ({ sec: 0, para, off, cell: null });
  ops.insert(P(0, 0), '동해물과 백두산이\n하느님이 보우하사\n\n무궁화');
  ops.applyPara(P(0, 0), P(3, 0), { alignment: 'center' });
  ops.applyPara(P(1, 0), P(1, 0), { spacingBefore: 4000, spacingAfter: 2000 });
  const near = (x, y, what) => assert.ok(Math.abs(x - y) < 0.2, `${what}: ${x} ≠ ${y}`);
  const r = ops.blockRects(P(0, 5), P(3, 1));
  ok('고른 글: 가운데 정렬 첫 줄은 시작 자리부터', () => near(r[0].x, ops.rect(P(0, 5)).x, '왼쪽'));
  ok('고른 글: 다음 줄은 왼쪽 끝부터', () => { for (const k of [1, 2, 3]) near(r[k].x, 113.4, `${k}째 줄`); });
  ok('고른 글: 줄 사이에 틈·겹침이 없음(문단 간격 포함)', () => { assert.equal(r.length, 4); for (let k = 0; k < 3; k++) near(r[k].y + r[k].height, r[k + 1].y, `${k}째 줄 아래`); });
  ok('고른 글: 빈 줄에서 시작하면 줄 끝 표시만큼만', () => { const e = ops.blockRects(P(2, 0), P(3, 1)); near(e[0].x, ops.rect(P(2, 0)).x, '왼쪽'); assert.ok(e[0].width < 5); });
  ok('고른 글: 거꾸로 골라도 같음', () => assert.deepEqual(ops.blockRects(P(3, 1), P(0, 5)), r));
  const cell = ops.table(ops.split(P(3, 3)), 40, 2);
  for (let k = 0; k < 80; k++) ops.insert(ops.cellStart(cell, k), '가\n나');
  ops.layoutChanged();
  const n = ops.paraCount(P(0, 0)) - 1;
  const all = ops.blockRects(P(0, 0), P(n, ops.len(P(n, 0))));
  ok('고른 글: 두 쪽에 걸친 표를 쪽마다 통째로', () => { assert.ok(doc.pageCount() >= 2); for (let k = 0; k < doc.pageCount(); k++) assert.ok(all.some((x) => x.pageIndex === k && x.width > 560 && x.height > 100), `${k}쪽`); });
  const c = ops.cellStart(cell, 0);
  ok('고른 글: 칸 안은 칸 왼쪽부터', () => { const q = ops.blockRects(at(c, 0, 0), at(c, 1, 1)); assert.equal(q.length, 2); near(q[1].x, q[0].x, '왼쪽'); near(q[0].y + q[0].height, q[1].y, '아래'); });
  doc.free();
}
// 글자처럼 놓인 그림이 든 문단: 그림을 한 글자로 세고, 커서가 있는 바로 그 자리를 고친다.
{
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const P = (off, para = 0) => ({ sec: 0, para, off, cell: null });
  const O = '\uFFFC';
  const make = () => {
    const doc = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); const ops = new DocOps(doc);
    ops.insert(P(0), '가나다라');
    return { doc, ops, after: ops.picture(P(2), png, 7500, 7500, 1, 1, 'png') };
  };
  const after = (fn, para = 0) => { const m = make(); fn(m.ops); const t = m.ops.text(P(0, para)); m.doc.free(); return t; };
  ok('그림: 글자처럼 제자리에 들어가고 커서는 그 뒤', () => { const m = make(); assert.equal(m.after.off, 3); assert.equal(m.ops.text(P(0)), `가나${O}다라`); assert.ok(m.ops.rect(P(3)).x - m.ops.rect(P(2)).x > 99); m.doc.free(); });
  ok('그림 뒤에 글 넣기', () => assert.equal(after((o) => o.replaceShort(P(3), 0, 'X')), `가나${O}X다라`));
  ok('그림 앞에 글 넣기', () => assert.equal(after((o) => o.insert(P(1), 'X')), `가X나${O}다라`));
  ok('그림 다음 글자 지우기', () => assert.equal(after((o) => o.replaceShort(P(3), 1, '')), `가나${O}라`));
  ok('그림 지우기', () => assert.equal(after((o) => o.deleteRange(P(2), P(3))), '가나다라'));
  ok('그림 바로 뒤에서 문단 나누기', () => { assert.equal(after((o) => o.split(P(3))), `가나${O}`); assert.equal(after((o) => o.split(P(3)), 1), '다라'); });
  ok('그림 뒤에서 나눈 문단 다시 합치기', () => assert.equal(after((o) => assert.equal(o.mergeBack(o.split(P(3))).off, 3)), `가나${O}다라`));
  ok('그림 뒤 글자만 굵게', () => { const m = make(); m.ops.applyChar(P(3), P(4), { bold: true }); assert.deepEqual([1, 3, 4].map((k) => !!m.ops.charProps(P(k)).bold), [false, true, false]); m.doc.free(); });
  ok('그림째 복사해 붙이면 커서는 그 뒤', () => { const m = make(); m.ops.copy(P(1), P(4)); const e = m.ops.pasteInternal(P(5)); assert.equal(e.off, 8); assert.equal(m.ops.text(P(0)), `가나${O}다라나${O}다`); m.doc.free(); });
  ok('그림이 든 줄은 그림 높이로 칠함', () => { const m = make(); m.ops.layoutChanged(); const r = m.ops.blockRects(P(0), P(5)); assert.equal(r.length, 1); assert.ok(r[0].height >= 100 && r[0].width > 150, JSON.stringify(r)); m.doc.free(); });
}
// 표 고치기(table-ops.js): 본문 표와 겹친 표에서 같은 동작을 하고, 되돌리기 한 번으로 돌아오고, 저장 뒤에도 남는다.
{
  const { TableOps, sameTable, series } = await import('../src/edit/table-ops.js');
  const make = (nested, r = 3, c = 3) => {
    const doc = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); const ops = new DocOps(doc); const tb = new TableOps(ops);
    ops.insert({ sec: 0, para: 0, off: 0, cell: null }, '앞');
    let p = ops.table(ops.split({ sec: 0, para: 0, off: 1, cell: null }), nested ? 1 : r, nested ? 1 : c);
    if (nested) p = ops.table(p, r, c);
    for (let k = 0; k < r * c; k++) ops.insert(ops.cellStart(p, k), String.fromCharCode(65 + k));
    ops.layoutChanged();
    return { doc, ops, tb, p, g: (i, j) => tb.region(p, i, j), grid: () => { ops.layoutChanged(); const d = ops.tableDims(p); return Array.from({ length: d.rowCount }, (_, y) => Array.from({ length: d.colCount }, (_, x) => { const q = tb.cellAt(p, y, x); return q.row === y && q.col === x ? tb.text(p, q.cellIdx).replace(/\n/g, '') || '.' : '-'; }).join('')).join('/'); } };
  };
  for (const nested of [false, true]) {
    const nm = nested ? '겹친 표' : '표';
    const cases = {
      '아래에 줄 두 개': [(m) => m.tb.insertRows(m.p, m.g(0, 0), true, 2), 'ABC/.../.../DEF/GHI'],
      '고른 줄 위에 줄': [(m) => m.tb.insertRows(m.p, m.g(3, 6), false), 'ABC/.../DEF/GHI'],
      '오른쪽에 칸': [(m) => m.tb.insertCols(m.p, m.g(0, 1), true), 'AB.C/DE.F/GH.I'],
      '왼쪽에 칸': [(m) => m.tb.insertCols(m.p, m.g(4, 4), false), 'A.BC/D.EF/G.HI'],
      '고른 두 줄 지우기': [(m) => m.tb.deleteRows(m.p, m.g(0, 3)), 'GHI'],
      '고른 두 칸 지우기': [(m) => m.tb.deleteCols(m.p, m.g(1, 2)), 'A/D/G'],
      '합치기': [(m) => m.tb.merge(m.p, m.g(4, 0)), 'ABDE-C/--F/GHI'],
      '한 칸 나누기': [(m) => m.tb.split(m.p, m.g(4), 1, 2), 'AB-C/DE.F/GH-I'],
      '합친 뒤 나누기': [(m) => m.tb.split(m.p, m.g(0, 1), 2, 1, { mergeFirst: true }), 'AB-C/.--/DEF/GHI'],
      '칸 글 지우기': [(m) => { m.tb.clear(m.p, m.g(0, 4)); }, '..C/..F/GHI'],
      '칸마다 붙이기': [(m) => assert.equal(m.tb.fill(m.p, 1, 1, [['1', '2', '3'], ['4', '5', '6']]), 2), 'ABC/D12/G45'],
    };
    for (const [name, [fn, want]] of Object.entries(cases)) ok(`${nm}: ${name}`, () => {
      const m = make(nested), h = new History(m.ops), before = m.grid();
      const e = h.begin(m.p); fn(m); h.end(e, m.p);
      assert.equal(m.grid(), want);
      h.undo(m.p); assert.equal(m.grid(), before, '되돌리기'); m.doc.free();
    });
    ok(`${nm}: 합친 칸이 걸치면 통째로 고름`, () => { const m = make(nested); m.tb.merge(m.p, m.g(1, 5)); m.ops.layoutChanged(); const g = m.tb.region(m.p, m.tb.cellAt(m.p, 0, 0).cellIdx, m.tb.cellAt(m.p, 0, 1).cellIdx); assert.deepEqual([g.r0, g.c0, g.r1, g.c1], [0, 0, 1, 2]); m.doc.free(); });
    ok(`${nm}: 바깥쪽 테두리와 배경`, () => {
      const m = make(nested), g = m.g(0, 4), line = { type: 8, width: 7, color: '#ff0000' };
      m.tb.setBorders(m.p, g, { left: 1, right: 1, top: 1, bottom: 1 }, line); m.tb.setProps(m.p, g, { fillType: 'solid', fillColor: '#ffff00' });
      const a = m.tb.props(m.p, 0), d = m.tb.props(m.p, 4), out = m.tb.props(m.p, 8);
      assert.deepEqual([a.borderLeft, a.borderTop, d.borderRight, d.borderBottom], [line, line, line, line]);
      assert.equal(a.borderRight.type, 1); assert.equal(d.borderLeft.type, 1); assert.equal(a.fillColor, '#ffff00'); assert.equal(out.fillType, 'none'); m.doc.free();
    });
    ok(`${nm}: 크기(표와 함께·이웃과 주고받기)`, () => {
      const m = make(nested); const w = () => { m.ops.layoutChanged(); return m.tb.cells(m.p).filter((c) => c.row === 0).map((c) => Math.round(c.w * 10) / 10); }; const [x, y, z] = w();
      const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.3, `${a} ≠ ${b}`));
      m.tb.resize(m.p, m.g(0), -1500, 0, 'table'); near(w(), [x - 20, y, z]);
      m.tb.resize(m.p, m.g(0), 1500, 0, 'line'); near(w(), [x, y - 20, z]);
      const h0 = m.tb.cell(m.p, 0).h; m.tb.resize(m.p, m.g(0), 0, 1500, 'table'); m.ops.layoutChanged(); near([m.tb.cell(m.p, 0).h], [h0 + 20]);
      m.tb.resize(m.p, m.g(0), -9e6, 0, 'line'); assert.ok(Math.min(...w()) > 4); m.doc.free();
    });
    ok(`${nm}: 지우면 바깥으로`, () => { const m = make(nested); const q = m.tb.deleteTable(m.p); assert.equal(!!q.cell, nested); assert.equal(m.ops.len(q), 0); m.doc.free(); });
  }
  ok('표: 같은 너비·높이', () => { const m = make(false); m.tb.resize(m.p, m.g(0), 3000, 3000, 'table'); m.ops.layoutChanged(); m.tb.equalize(m.p, m.g(0, 8), 'width'); m.tb.equalize(m.p, m.g(0, 8), 'height'); m.ops.layoutChanged(); const c = m.tb.cells(m.p); assert.ok(Math.max(...c.map((x) => x.w)) - Math.min(...c.map((x) => x.w)) < 0.3 && Math.max(...c.map((x) => x.h)) - Math.min(...c.map((x) => x.h)) < 0.3); m.doc.free(); });
  ok('표: 여러 쪽에 걸친 표도 칸 번호가 맞음', () => {
    const m = make(false, 90, 2); const b = m.tb.boxes(m.p); const pages = [...new Set(b.map((x) => x.pageIndex))]; assert.ok(pages.length > 1);
    assert.equal(m.tb.cells(m.p).length, 180); assert.equal(new Set(b.map((x) => x.cellIdx)).size, 180);
    for (const x of b) assert.equal(m.ops.hit(x.pageIndex, x.x + x.w / 2, x.y + x.h / 2).cell.path[0].cellIndex, x.cellIdx);
    const last = m.tb.region(m.p, 178, 179); m.tb.merge(m.p, last); m.ops.layoutChanged(); assert.equal(m.tb.cellAt(m.p, 89, 1).colSpan, 2); m.doc.free();
  });
  ok('표: 겹친 칸과 바깥 칸은 바깥 표로 묶임', () => { const m = make(true); const outer = { ...m.p, para: 0, cell: { ppi: m.p.cell.ppi, path: [{ controlIndex: 0, cellIndex: 5, cellParaIndex: 0 }] } }; const r = sameTable(m.p, outer); assert.equal(r[0].cell.path.length, 1); assert.equal(sameTable(m.p, { ...outer, cell: null }), null); m.doc.free(); });
  for (const ext of ['hwpx', 'hwp']) ok(`표: 고친 뒤 ${ext} 저장·다시 열기`, () => {
    const m = make(false); m.tb.merge(m.p, m.g(0, 1)); m.ops.layoutChanged(); m.tb.setProps(m.p, m.g(0), { fillType: 'solid', fillColor: '#00ff00' }); m.tb.insertRows(m.p, m.g(0), true);
    const want = m.grid(); const d2 = new HwpDocument(ext === 'hwpx' ? m.doc.exportHwpx() : m.doc.exportHwp()); const o2 = new DocOps(d2), t2 = new TableOps(o2);
    assert.equal(t2.cells(m.p).length, m.tb.cells(m.p).length); assert.equal(t2.text(m.p, 0), 'A\nB'); assert.equal(t2.cell(m.p, 0).colSpan, 2); assert.equal(t2.props(m.p, 0).fillColor, '#00ff00'); assert.ok(want); d2.free(); m.doc.free();
  });
  // 한글처럼 칸 높이는 최소 높이: 글이 넘치면 그 줄과 표가 자라고, 표 위 간격과 아래 글이 따라온다
  for (const nested of [false, true]) {
    const nm = nested ? '겹친 표' : '표';
    const shape = (m) => { m.ops.layoutChanged(); const b = m.tb.boxes(m.p); return { top: Math.min(...b.map((x) => x.y)), h: m.tb.cells(m.p).filter((c) => c.col === 0 && c.rowSpan === 1).map((c) => c.h) }; };
    const change = (m, p, table, fn) => { const f = m.tb.beginFit(p); fn(); m.tb.endFit(f, table); };
    ok(`${nm}: 칸에 긴 글을 넣으면 그 줄만 자라고 지우면 돌아옴`, () => {
      const m = make(nested), a = shape(m), q = m.ops.cellStart(m.p, 3), H = m.tb.tableProps(m.p).tableHeight;
      change(m, q, false, () => m.ops.insert(q, '긴 글을 넣어 줄이 넘치게 한다 '.repeat(8)));
      const b = shape(m); assert.ok(b.h[1] > a.h[1] + 15, `${a.h} → ${b.h}`); assert.ok(Math.abs(b.h[0] - a.h[0]) < 0.6 && Math.abs(b.h[2] - a.h[2]) < 0.6, `다른 줄이 눌림 ${a.h} → ${b.h}`); assert.ok(Math.abs(b.top - a.top) < 0.6, '표 위 간격');
      const n = m.ops.len(q) - 1; change(m, q, false, () => m.ops.deleteRange(q, at(q, 0, n)));
      const c = shape(m); a.h.forEach((v, i) => assert.ok(Math.abs(v - c.h[i]) < 0.6, `${a.h} → ${c.h}`)); assert.ok(Math.abs(m.tb.tableProps(m.p).tableHeight - H) < 60); m.doc.free();
    });
    ok(`${nm}: 줄로 나눠도 다른 줄이 눌리지 않고 표 위 간격이 그대로`, () => {
      const m = make(nested); m.tb.setTableProps(m.p, { treatAsChar: true }); const a = shape(m);
      change(m, m.p, true, () => m.tb.split(m.p, m.g(4), 4, 1)); const b = shape(m);
      assert.ok(Math.abs(b.top - a.top) < 0.6, `${a.top} → ${b.top}`); const line = Math.min(...m.tb.cells(m.p).filter((c) => c.rowSpan === 1).map((c) => c.h)); assert.ok(line > Math.min(...a.h) * 0.9, `${a.h} → ${line}`); m.doc.free();
    });
    ok(`${nm}: 높이를 늘려도 표 위 간격이 그대로`, () => { const m = make(nested); m.tb.setTableProps(m.p, { treatAsChar: true }); const a = shape(m); change(m, m.p, true, () => m.tb.resize(m.p, m.g(3), 0, 3000, 'table')); const b = shape(m); assert.ok(Math.abs(b.top - a.top) < 0.6, `${a.top} → ${b.top}`); assert.ok(Math.abs(b.h[1] - a.h[1] - 40) < 1, `${a.h} → ${b.h}`); m.doc.free(); });
    ok(`${nm}: 표와 셀 크기를 값으로`, () => { const m = make(nested); m.tb.setTableSize(m.p, 30000, null); assert.ok(Math.abs(m.tb.tableProps(m.p).tableWidth - 30000) < 5); m.tb.setCellSize(m.p, m.g(0), 5000, 4000); const c = m.tb.props(m.p, 0); assert.deepEqual([c.width, c.height], [5000, 4000]); m.doc.free(); });
  }
  const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  for (const ext of ['hwpx', 'hwp']) ok(`표: 그러데이션·무늬·그림 배경, 대각선, 셀 속성, 캡션이 ${ext} 저장 뒤에도`, () => {
    const m = make(false), want = [
      { fillType: 'gradient', gradientType: 2, gradientAngle: 45, gradientCenterX: 30, gradientCenterY: 40, gradientBlur: 90, gradientStepCenter: 60, gradientColor1: '#ff0000', gradientColor2: '#0000ff' },
      { fillType: 'solid', fillColor: '#ffff00', patternColor: '#ff0000', patternType: 4 },
      { fillType: 'image', imageBinDataId: m.doc.registerFillImage(PNG, 'png'), imageFillMode: 'tileAll', imageEffect: 1, imageBrightness: 10, imageContrast: -5 },
      { diagonalLine: 1, diagonalSlash: 2, diagonalBackSlash: 2, diagonalWidth: 3, diagonalColor: '#00aa00', centerLine: 'NONE' },
      { diagonalLine: 3, diagonalSlash: 0, diagonalBackSlash: 0, diagonalWidth: 1, diagonalColor: '#000000', centerLine: 'CROSS' },
      { verticalAlign: 2, lineWrap: 1, isHeader: true, cellProtect: true, fieldName: '이름칸', applyInnerMargin: true, paddingLeft: 850 }];
    want.forEach((o, i) => m.tb.setProps(m.p, m.g(i), o));
    m.tb.setTableProps(m.p, { outerTop: 850, pageBreak: 1, repeatHeader: false, hasCaption: true, captionDirection: 2, captionSpacing: 567 });
    const d2 = new HwpDocument(ext === 'hwpx' ? m.doc.exportHwpx() : m.doc.exportHwp()), t2 = new TableOps(new DocOps(d2));
    want.forEach((o, i) => { const g = t2.props(m.p, i); for (const k of Object.keys(o)) assert.equal(g[k], o[k], `칸 ${i} ${k}`); });
    const T = t2.tableProps(m.p); assert.deepEqual([T.outerTop, T.pageBreak, T.repeatHeader, T.hasCaption, T.captionDirection, T.captionSpacing], [850, 1, false, true, 2, 567]); d2.free(); m.doc.free();
  });
  ok('표: 나누고 도로 붙이기, 줄/칸 뒤바꾸기', () => {
    const m = make(false), q = m.tb.splitTable(m.p, 2); assert.equal(m.grid(), 'ABC/DEF'); assert.equal(m.tb.text(q, 0), 'G');
    m.tb.joinNext(m.p); assert.equal(m.grid(), 'ABC/DEF/GHI'); m.tb.transpose(m.p); assert.equal(m.grid(), 'ADG/BEH/CFI'); m.doc.free();
  });
  ok('표: 계산식과 다시 계산', () => {
    const m = make(false), T = (i) => m.tb.text(m.p, i); m.tb.fill(m.p, 0, 0, [['1200', '3', ''], ['800', '4', ''], ['', '', '']]);
    m.tb.formula(m.p, 6, '=SUM(ABOVE)', { comma: true }); m.tb.formula(m.p, 2, 'SUM(LEFT)'); m.tb.formula(m.p, 8, '=AVERAGE(A1:B2)', { digits: 1 }); assert.deepEqual([T(6), T(2), T(8)], ['2,000', '1203', '501.8']);
    const q = m.ops.cellStart(m.p, 0), f = m.tb.beginFit(q); m.ops.replaceShort(q, 4, '200'); m.tb.endFit(f, false); assert.deepEqual([T(6), T(2)], ['1,000', '203']); assert.equal(m.tb.name(0, 0) + m.tb.name(2, 27), 'A1AB3'); m.doc.free();
  });
  ok('표: 자동 채우기와 쉼표', () => {
    assert.deepEqual([['1', '3'], ['1반'], ['월', '화'], ['08'], ['가'], ['예', '아니요'], ['1.5', '2.0']].map((h) => [2, 3].map(series(h)).join()), ['5,7', '3반,4반', '수,목', '10,11', '다,라', '예,아니요', '2.5,3.0']);
    const m = make(false); m.tb.fill(m.p, 0, 0, [['1', '일요일', '1234567'], ['', '', '-9876.5'], ['', '', '글']]); assert.equal(m.tb.autofill(m.p, m.g(0, 7)), 4); assert.equal(m.tb.commas(m.p, m.g(2, 8), true), 2);
    assert.deepEqual(Array.from({ length: 9 }, (_, i) => m.tb.text(m.p, i)), ['1', '일요일', '1,234,567', '2', '월요일', '-9,876.5', '3', '화요일', '글']); m.tb.commas(m.p, m.g(2, 8), false); assert.equal(m.tb.text(m.p, 2), '1234567'); m.doc.free();
  });
  ok('겹친 표: 같은 너비', () => { const m = make(true); m.tb.resize(m.p, m.g(0), 1500, 0, 'line'); m.tb.equalize(m.p, m.g(0, 8), 'width'); const w = m.tb.cells(m.p).map((c) => m.tb.props(m.p, c.cellIdx).width); assert.ok(Math.max(...w) - Math.min(...w) < 3, w.join()); m.doc.free(); });
}
// ---------------------------------------------------------------- 표·그림이 든 범위, 강제 줄 나누기, 칸 안 빠른 입력
{
  const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const body = (para, off) => ({ sec: 0, para, off, cell: null });
  const make = () => {
    const doc = HwpDocument.createEmpty(); doc.createBlankDocument();
    const ops = new DocOps(doc);
    ops.insert(body(0, 0), '첫 줄'); ops.split(body(0, 3)); ops.split(body(1, 0)); ops.insert(body(2, 0), '끝 줄');
    return { doc, ops };
  };
  const table = (doc, para) => J(doc.createTableEx(JSON.stringify({ sectionIdx: 0, paraIdx: para, charOffset: 0, rowCount: 2, colCount: 2, treatAsChar: true })));
  ok('글자처럼 놓인 표만 골라도 표 크기로 칠함', () => {
    const { doc, ops } = make(), t = table(doc, 1); ops.layoutChanged();
    const box = J(doc.getPageControlLayout(0)).controls.find((c) => c.type === 'table');
    const off = ops.objectOffset(0, t.paraIdx, t.controlIdx);
    const r = ops.blockRects(body(t.paraIdx, off), body(t.paraIdx, off + 1));
    assert.ok(r.some((x) => x.height >= box.h - 1 && x.width >= box.w - 1), JSON.stringify(r));
    assert.ok(!ops.blockRects(body(0, 0), body(0, 2)).some((x) => x.height >= box.h), '표가 없는 범위에는 표를 칠하지 않음');
    doc.free();
  });
  ok('글자처럼 놓인 그림도 범위에 듦', () => {
    const { doc, ops } = make();
    const r = { paraIdx: 1, controlIdx: 0 }; ops.picture(body(1, 0), PNG, 9000, 9000, 1, 1, 'png'); ops.layoutChanged();
    const box = J(doc.getPageControlLayout(0)).controls.find((c) => c.type === 'image'), off = ops.objectOffset(0, r.paraIdx, r.controlIdx);
    assert.ok(ops.blockRects(body(0, 1), body(r.paraIdx, off + 1)).some((x) => x.height >= box.h - 1)); doc.free();
  });
  for (const ext of ['hwpx', 'hwp']) ok(`강제 줄 나누기가 ${ext} 저장 뒤에도 (본문·칸)`, () => {
    const { doc, ops } = make(), t = table(doc, 1);
    const cell = { sec: 0, para: 0, off: 0, cell: { ppi: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: 0, cellParaIndex: 0 }] } };
    ops.insert(cell, '가나'); ops.lineBreak(at(cell, 0, 1)); const c = ops.lineBreak(body(0, 2)); assert.equal(c.off, 3);
    const n = doc.getParagraphCount(0), d2 = new HwpDocument(ext === 'hwpx' ? doc.exportHwpx() : doc.exportHwp()), o2 = new DocOps(d2);
    assert.equal(d2.getParagraphCount(0), n); assert.equal(o2.text(body(0, 0)), '첫 \n줄'); assert.equal(o2.text(cell), '가\n나');
    assert.ok(o2.rect(body(0, 3)).y > o2.rect(body(0, 0)).y + 5, '화면에서도 다음 줄'); d2.free(); doc.free();
  });
  ok('칸 안 빠른 입력: 미뤄 둔 쪽 나눔을 맞추면 한꺼번에 넣은 것과 같은 그림', () => {
    const run = (step) => {
      const { doc, ops } = make(), t = table(doc, 1);
      const cell = { sec: 0, para: 0, off: 0, cell: { ppi: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: 0, cellParaIndex: 0 }] } };
      step(ops, cell); ops.settle?.(); ops.layoutChanged(); const svg = doc.renderPageSvg(0); doc.free(); return svg;
    };
    const text = '가나다라마바사아자차카타파하'.repeat(6);
    assert.equal(run((o, c) => [...text].forEach((ch, i) => o.replaceShort(at(c, 0, i), 0, ch))), run((o, c) => o.insert(c, text)));
  });
}
// ---------------------------------------------------------------- 모양 복사, 자간·장평, 개체 옮기기
{
  const { TableOps } = await import('../src/edit/table-ops.js');
  const { ObjectMove } = await import('../src/edit/object-move.js');
  const { takeFormat, giveBody } = await import('../src/edit/format-copy.js');
  const P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
  const reopen = (doc, ext) => { const d = new HwpDocument(ext === 'hwpx' ? doc.exportHwpx() : doc.exportHwp()); return { doc: d, ops: new DocOps(d) }; };
  const text = (lines) => { const doc = new HwpDocument(blankBytes(HwpDocument, 'hwpx')), ops = new DocOps(doc); let c = P(0); lines.forEach((t, i) => { if (i) c = ops.split(c); c = ops.insert(c, t) || at(c, c.para, c.off + t.length); }); ops.layoutChanged(); return { doc, ops }; };
  const look = (ops, c) => { const h = ops.charProps(c), p = ops.paraProps(c); return [h.bold, h.fontSize, h.spacings[0], p.alignment, p.lineSpacing, p.indent].join(); };
  for (const ext of ['hwpx', 'hwp']) ok(`모양 복사: 글자와 문단 모양을 여러 번 입히고 ${ext} 저장 뒤에도`, () => {
    const { doc, ops } = text(['본보기', '하나', '둘']), h = new History(ops), plain = look(ops, P(1, 1));
    ops.applyChar(P(0, 0), P(0, 3), { bold: true, fontSize: 1700, spacings: Array(7).fill(5) }); ops.applyPara(P(0), P(0), { alignment: 'center', lineSpacing: 200, indent: 1000 });
    const f = takeFormat({ ops, caret: P(0, 1), char: ops.charProps(P(0, 1)) }, { body: 'both', cell: {} }), want = look(ops, P(0, 1));
    const e = h.begin(P(1)); giveBody(f, ops, P(1, 0), P(1, 2)); h.end(e, P(1)); assert.equal(look(ops, P(1, 1)), want); assert.equal(look(ops, P(2, 1)), plain);
    h.undo(P(1)); assert.equal(look(ops, P(1, 1)), plain); giveBody(f, ops, P(1, 0), P(2, 1));
    const r = reopen(doc, ext); assert.equal(look(r.ops, P(1, 1)), want); assert.equal(look(r.ops, P(2, 1)), want); r.doc.free(); doc.free();
  });
  ok('모양 복사: 다른 문서에 입히기, 문단 모양만', () => {
    const a = text(['본보기']), b = text(['받을 글']); a.ops.applyChar(P(0, 0), P(0, 3), { bold: true }); a.ops.applyPara(P(0), P(0), { alignment: 'right' });
    const f = takeFormat({ ops: a.ops, caret: P(0, 1), char: a.ops.charProps(P(0, 1)) }, { body: 'para', cell: {} });
    giveBody(f, b.ops, P(0, 0), P(0, 3)); assert.equal(b.ops.paraProps(P(0)).alignment, 'right'); assert.equal(!!b.ops.charProps(P(0, 1)).bold, false); a.doc.free(); b.doc.free();
  });
  ok('자간: 글자마다 저마다 1씩, 끝(50)에서 멈춤', () => {
    const { doc, ops } = text(['가나다라']); const v = () => [0, 1, 2, 3].map((o) => ops.charProps(P(0, o)).spacings[0]).join();
    [10, 20, 30, 40].forEach((n, i) => ops.applyChar(P(0, i), P(0, i + 1), { spacings: Array(7).fill(n) })); ops.stepChar(P(0, 0), P(0, 4), 'spacings', 1, -50, 50); assert.equal(v(), '11,21,31,41', '한 글자씩 다를 때'); ops.applyChar(P(0, 0), P(0, 4), { spacings: Array(7).fill(0) });
    ops.applyChar(P(0, 0), P(0, 2), { spacings: Array(7).fill(49) }); ops.stepChar(P(0, 0), P(0, 4), 'spacings', 1, -50, 50); assert.equal(v(), '50,50,1,1');
    ops.stepChar(P(0, 0), P(0, 4), 'spacings', 1, -50, 50); assert.equal(v(), '50,50,2,2'); ops.stepChar(P(0, 0), P(0, 4), 'spacings', -1, -50, 50); assert.equal(v(), '49,49,1,1'); doc.free();
  });
  const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const movable = () => {
    const m = text(Array.from({ length: 80 }, (_, i) => `문단 ${i} 동해물과 백두산이 마르고 닳도록`)), { doc, ops } = m, tb = new TableOps(ops);
    const inT = (o) => ({ sec: o.sec, para: 0, off: 0, cell: { ppi: o.para, path: [{ controlIndex: o.ctrl, cellIndex: 0, cellParaIndex: 0 }] } });
    const list = (i) => (J(doc.getPageControlLayout(i)).controls || []).filter((c) => c.type === 'image' || c.type === 'table').map((c) => ({ kind: c.type, sec: c.secIdx, para: c.paraIdx, ctrl: c.controlIdx, path: null, page: i, x: c.x, y: c.y, w: c.w, h: c.h }));
    const props = (o) => (o.kind === 'table' ? tb.tableProps(inT(o)) : J(doc.getPictureProperties(o.sec, o.para, o.ctrl)));
    const setProps = (o, v) => (o.kind === 'table' ? tb.setTableProps(inT(o), v) : doc.setPictureProperties(o.sec, o.para, o.ctrl, JSON.stringify(v)));
    const all = () => { ops.layoutChanged(); return Array.from({ length: doc.pageCount() }, (_, i) => list(i)).flat(); };
    return { ...m, tb, all, setProps, mv: new ObjectMove(ops, { props, setProps, list }) };
  };
  const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} ≠ ${b}`);
  for (const wrap of ['Square', 'TopAndBottom', 'InFrontOfText', 'BehindText']) ok(`그림 끌기(${wrap}): 같은 쪽과 다음 쪽, 되돌리기, 저장 뒤 같은 자리`, () => {
    const m = movable(), h = new History(m.ops); m.ops.picture(P(5), PNG, 9000, 6000, 1, 1, 'png');
    m.setProps(m.all()[0], { treatAsChar: false, textWrap: wrap, vertRelTo: 'Para', horzRelTo: 'Para', vertOffset: 0, horzOffset: 0 });
    const o = m.all()[0], e = h.begin(P(0)); const n = m.mv.moveFloat(o, 0, o.x + 90, o.y + 140); h.end(e, P(0)); near(n.x, o.x + 90, 1, '가로'); near(n.y, o.y + 140, 1, '세로');
    h.undo(P(0)); assert.deepEqual(m.all()[0], o);
    const q = m.mv.moveFloat(o, 1, 200, 400); assert.equal(q.page, 1); near(q.x, 200, 1, '다음 쪽 가로'); near(q.y, 400, 1, '다음 쪽 세로');
    for (const ext of ['hwpx', 'hwp']) { const r = reopen(m.doc, ext), c = J(r.doc.getPageControlLayout(1)).controls.find((x) => x.type === 'image'); near(c.x, q.x, 1, ext); near(c.y, q.y, 1, ext); r.doc.free(); }
    m.doc.free();
  });
  ok('글자처럼 놓인 그림 끌기: 놓은 글자 사이로', () => {
    const m = movable(); m.ops.picture(P(5), PNG, 3000, 3000, 1, 1, 'png'); const o = m.all()[0];
    m.mv.moveInline(o, P(9, 3)); const n = m.all()[0]; assert.equal(n.para, 9); assert.equal(m.ops.text(P(9)).indexOf('\uFFFC'), 3); assert.ok(!m.ops.text(P(5)).includes('\uFFFC')); m.doc.free();
  });
  ok('표 끌기: 글이 끼어들지 않고 놓은 곳으로', () => {
    const m = movable(); m.ops.table(P(5), 3, 3); let o = m.all()[0]; m.setProps(o, { treatAsChar: false, textWrap: 'TopAndBottom', vertRelTo: 'Para', horzRelTo: 'Para' }); o = m.all()[0];
    const words = () => Array.from({ length: m.doc.getParagraphCount(0) }, (_, i) => m.ops.text(P(i)).replace('\uFFFC', '')).filter(Boolean).join('|'), was = words();
    const n = m.mv.moveFloat(o, 0, o.x + 40, o.y + 260); near(n.x, o.x + 40, 2, '가로'); near(n.y, o.y + 260, 16, '세로'); assert.equal(words(), was, '글 차례'); m.doc.free();
  });
  ok('표 줄 높이: 묶어서 바꿔도 하나씩 바꾼 것과 같은 그림', () => {
    const run = (batch) => { const m = movable(); const p = m.ops.table(P(5), 4, 3); if (batch) m.doc.beginBatch(); for (let k = 0; k < 6; k++) m.tb.resize(p, m.tb.region(p, 4), 0, 283, 'table'); if (batch) m.doc.endBatch(); m.ops.layoutChanged(); const s = Array.from({ length: m.doc.pageCount() }, (_, i) => m.doc.renderPageSvg(i)).join(); m.doc.free(); return s; };
    assert.ok(run(true) === run(false));
  });
}
{ // 칸 안의 그림, 정렬, 글자 바꾸기, 편집 용지·단, 도형
  const [PO, TT, { ObjectMove }, { TableOps }] = await Promise.all(['page-ops', 'text-tools', 'object-move', 'table-ops'].map((f) => import(pathToFileURL(path.resolve(`src/edit/${f}.js`)).href)));
  const P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const blank = () => { const doc = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); return { doc, ops: new DocOps(doc) }; };
  const same = (m, name) => { for (const e of ['exportHwpx', 'exportHwp']) { const d = new HwpDocument(m.doc[e]()); assert.ok(d.renderPageSvg(0) === m.doc.renderPageSvg(0), `${name} ${e}`); d.free(); } };
  const lines = (m, n) => Array.from({ length: n }, (_, i) => m.ops.text(P(i)));
  const type = (m, words) => words.forEach((w, i) => { m.ops.insert(P(i), w); m.ops.split(P(i, w.length)); });

  // 본문·칸·겹친 칸에서 같은 일을 하면 같은 글이 되어야 한다(그림은 한 글자로 센다)
  const places = { 본문: () => ({ ...blank(), t: P(0) }), 칸: () => { const m = blank(); return { ...m, t: m.ops.table(P(0), 2, 2) }; }, '겹친 칸': () => { const m = blank(); return { ...m, t: m.ops.table(m.ops.table(P(0), 2, 2), 2, 2) }; } };
  const at = (t, para, off) => ({ ...t, para, off, ...(t.cell && { cell: { ppi: t.cell.ppi, path: t.cell.path.map((s, i, a) => (i === a.length - 1 ? { ...s, cellParaIndex: para } : s)) } }) });
  const jobs = {
    '그림 앞에 넣기': [(m) => m.ops.insert(at(m.t, 0, 1), 'XY'), '가XY￼나다라/마￼바사'], '그림 뒤에 넣기': [(m) => m.ops.insert(at(m.t, 0, 2), 'XY'), '가￼XY나다라/마￼바사'],
    '그림 뒤 글자 지우기': [(m) => m.ops.deleteRange(at(m.t, 0, 2), at(m.t, 0, 3)), '가￼다라/마￼바사'], '그림만 지우기': [(m) => m.ops.deleteRange(at(m.t, 0, 1), at(m.t, 0, 2)), '가나다라/마￼바사'],
    '문단을 넘어 지우기': [(m) => m.ops.deleteRange(at(m.t, 0, 4), at(m.t, 1, 2)), '가￼나다바사'], '짧게 바꾸기': [(m) => m.ops.replaceShort(at(m.t, 0, 3), 1, 'Z'), '가￼나Z라/마￼바사'],
    '줄 바꾸기': [(m) => m.ops.lineBreak(at(m.t, 0, 2)), '가￼\n나다라/마￼바사'], 엔터: [(m) => m.ops.split(at(m.t, 0, 2)), '가￼/나다라/마￼바사'], 합치기: [(m) => m.ops.mergeBack(at(m.t, 1, 0)), '가￼나다라마￼바사'],
    '복사해 붙이기': [(m) => { m.ops.copy(at(m.t, 0, 1), at(m.t, 0, 4)); m.ops.pasteInternal(at(m.t, 1, 2)); }, '가￼나다라/마￼￼나다바사'],
  };
  for (const [name, [job, want]] of Object.entries(jobs)) ok(`그림이 든 문단: ${name} (본문·칸·겹친 칸)`, () => {
    for (const [where, make] of Object.entries(places)) {
      const m = make(); m.ops.insert(m.t, '가나다라'); m.ops.split(at(m.t, 0, 4)); m.ops.insert(at(m.t, 1, 0), '마바사');
      for (const k of [0, 1]) m.ops.picture(at(m.t, k, 1), png, 1500, 1500, 1, 1, 'png');
      job(m);
      assert.equal(Array.from({ length: m.ops.paraCount(m.t) }, (_, i) => m.ops.text(at(m.t, i, 0))).join('/'), want, where); m.doc.free();
    }
  });
  ok('정렬: 글자·숫자·거꾸로, 빈 것은 뒤로', () => {
    assert.deepEqual(TT.sortOrder(['나', '', '가', '다']), [2, 0, 3, 1]); assert.deepEqual(TT.sortOrder(['나', '', '가', '다'], { desc: true }), [3, 0, 2, 1]);
    assert.deepEqual(TT.sortOrder(['12개', '3개', '1,200원', '없음'], { by: 'number' }), [1, 0, 2, 3]);
  });
  ok('문단 정렬: 글자 모양째 옮기고 저장해도 같음', () => {
    const m = blank(); type(m, ['나무', '가지', '다리', '바다', '라면']); m.ops.applyChar(P(2, 0), P(2, 2), { bold: true });
    assert.ok(TT.sortParagraphs(m.ops, P(0), P(4, 2), {})); assert.deepEqual(lines(m, 5), ['가지', '나무', '다리', '라면', '바다']); assert.ok(m.ops.charProps(P(2)).bold && !m.ops.charProps(P(1)).bold);
    assert.equal(TT.sortParagraphs(m.ops, P(0), P(4, 2), {}), false); same(m, '정렬'); m.doc.free();
  });
  ok('표 줄 정렬: 첫 줄은 두고 합친 칸은 거절', () => {
    const m = blank(), tb = new TableOps(m.ops), t = m.ops.table(P(0), 4, 2), put = (r, c, s) => m.ops.insert(m.ops.cellStart(t, r * 2 + c), s), col = (c) => [0, 1, 2, 3].map((r) => m.ops.text(m.ops.cellStart(t, r * 2 + c)));
    [['이름', '점수'], ['다', '10'], ['가', '9'], ['나', '100']].forEach((v, r) => v.forEach((s, c) => put(r, c, s)));
    assert.ok(TT.sortRows(tb, t, { r0: 0, r1: 3, c0: 0, c1: 1 }, 1, { header: true, by: 'number' })); assert.deepEqual(col(0), ['이름', '가', '다', '나']); assert.deepEqual(col(1), ['점수', '9', '10', '100']); same(m, '표 정렬');
    m.doc.mergeTableCells(0, 0, t.cell.path[0].controlIndex, 1, 0, 2, 0); m.ops.layoutChanged(); assert.throws(() => m.doc.reorderTableRows(0, t.cell.ppi, JSON.stringify(t.cell.path), 1, 0, 1, '[2,1,0]')); m.doc.free();
  });
  ok('글자 바꾸기: 대소문자·전각, 글자마다의 모양은 그대로', () => {
    const C = TT.CHANGES; assert.equal(C.sentence('HELLO world. GOOD bye'), 'Hello world. Good bye'); assert.equal(C.word("it's ok"), "It's Ok"); assert.equal(C.full('A1 가'), 'Ａ１　가'); assert.equal(C.half('Ａ１　가'), 'A1 가'); assert.equal(C.swap('aB가'), 'Ab가');
    const m = blank(); type(m, ['abc def']); m.ops.applyChar(P(0, 2), P(0, 5), { bold: true }); assert.equal(TT.changeText(m.ops, P(0, 1), P(0, 7), 'upper'), 1);
    assert.equal(m.ops.text(P(0)), 'aBC DEF'); assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((o) => +!!m.ops.charProps(P(0, o)).bold), [0, 0, 1, 1, 1, 0, 0]); m.doc.free();
  });
  ok('편집 용지·단: 바꾸고 저장해도 같음, 너무 큰 여백은 고치지 않음', () => {
    const m = blank(); type(m, ['가', '나', '다']); assert.ok(PO.setPage(m.ops, 0, { landscape: true, marginLeft: 5669 })); assert.equal(PO.setPage(m.ops, 0, { marginLeft: 90000 }), false); assert.equal(PO.pageDef(m.ops, 0).marginLeft, 5669);
    PO.setColumns(m.ops, 0, { count: 2 }); assert.equal(PO.columnDef(m.ops, 0).columnCount, 2); const x0 = m.ops.rect(P(1)).x; const p = PO.columnBreak(m.ops, P(1)); m.ops.layoutChanged(); assert.ok(m.ops.rect(p).x > x0 + 100); same(m, '용지·단'); m.doc.free();
  });
  ok('도형: 놓은 자리에 들어가고, 묶고 풀어도 제자리, 저장해도 같음', () => {
    const m = blank(); type(m, ['가', '나', '다']);
    const list = (i) => J(m.doc.getPageControlLayout(i)).controls.map((c) => ({ kind: c.type, sec: 0, para: c.paraIdx, ctrl: c.controlIdx, path: null, page: i, x: c.x, y: c.y, w: c.w, h: c.h }));
    const mv = new ObjectMove(m.ops, { props: (o) => J(m.doc.getShapeProperties(o.sec, o.para, o.ctrl)), setProps: (o, v) => m.doc.setShapeProperties(o.sec, o.para, o.ctrl, JSON.stringify(v)), list });
    for (const [k, t] of ['rectangle', 'ellipse', 'line', 'textbox'].entries()) { const o = PO.addShape(m.ops, { sec: 0, para: 1 }, t, 6000, 3000, true), n = mv.moveFloat(mv.find({ ...o, page: 0 }), 0, 150 + 90 * k, 300); assert.ok(Math.abs(n.x - 150 - 90 * k) < 1 && Math.abs(n.y - 300) < 1, t); }
    const was = JSON.stringify(list(0)), g = J(m.doc.groupShapes(JSON.stringify({ sectionIdx: 0, targets: list(0).slice(0, 3).map((o) => ({ paraIdx: o.para, controlIdx: o.ctrl })) }))); assert.equal(list(0).length, 2); same(m, '묶기'); m.doc.ungroupShape(0, g.paraIdx, g.controlIdx); assert.equal(JSON.stringify(list(0)), was); same(m, '도형'); m.doc.free();
  });
  ok('조판 부호 지우기: 고른 것만', () => {
    const m = blank(); type(m, ['가\t나', '다']); m.ops.pageBreak(P(1, 1)); assert.deepEqual(TT.codesIn(m.ops).map(([k]) => k), ['강제 쪽 나눔', '탭']); assert.equal(TT.eraseCodes(m.ops, ['탭']), 1); assert.equal(m.ops.text(P(0)), '가나'); assert.equal(m.doc.pageCount(), 2); m.doc.free();
  });
}
console.log(`고치기 시험 ${pass}개 통과 (실제 문서 ${checked}개${docs.length ? '' : ' — tests/fixtures/real 또는 OD_EDIT_DOCS에 문서를 두면 더 본다'})`);
