// 고치기 시험 둘째 묶음: 옮기기, 넣기, 머리말·각주, 서식, 찾기. 엔진을 노드에서 바로 부른다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps, History, at } = await import('../src/edit/doc-ops.js');
const { TableOps } = await import('../src/edit/table-ops.js');
const { ObjectMove, within } = await import('../src/edit/object-move.js');
const F = await import('../src/edit/format-ops.js'), G = await import('../src/edit/find-ops.js'), T = await import('../src/edit/text-tools.js'), I = await import('../src/edit/insert-ops.js');
globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

let pass = 0;
const J = JSON.parse, P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
/** 값이 바라는 것과 같은지. 바라는 값을 안 주면 true */
const ok = (name, got, want = true) => { assert.deepEqual(got === undefined ? null : got, want, name); pass++; };
const text = (lines, ext = 'hwpx') => { const doc = new HwpDocument(blankBytes(HwpDocument, ext)), ops = new DocOps(doc); let c = P(0); lines.forEach((t, i) => { if (i) c = ops.split(c); c = ops.insert(c, t) || at(c, c.para, t.length); }); return { doc, ops }; };
const T1 = (o, n) => Array.from({ length: n }, (_, i) => o.text(P(i)));
const re = (d, ext) => new HwpDocument(new Uint8Array(ext === 'hwp' ? d.exportHwp() : d.exportHwpx()));

// ---------------------------------------------------------------- 옮긴 표가 본문과 겹치지 않는다
{
  const S = '사회 환경의 변화로 새로운 직업이 등장하고 있으며 인기 직업의 변화 등 직업세계의 불확실성이 커졌다';
  for (const own of ['', '제 문단 글']) for (const gap of [0, 1000]) for (const dy of [-200, -40, -5, 5, 20, 60, 200]) {
    const { doc, ops } = text(Array.from({ length: 24 }, (_, i) => (i === 8 ? own : i % 3 ? S : `※ 현재 ${i}`)));
    ops.applyPara(P(0), P(23), { spacingBefore: gap / 2, spacingAfter: gap / 4 });
    ops.table(P(8), 1, 1);
    const tb = new TableOps(ops), inT = (o) => ({ sec: o.sec, para: 0, off: 0, cell: { ppi: o.para, path: [{ controlIndex: o.ctrl, cellIndex: 0, cellParaIndex: 0 }] } });
    const list = (i) => J(doc.getPageControlLayout(i)).controls.filter((c) => c.type === 'table').map((c) => ({ kind: c.type, sec: c.secIdx, para: c.paraIdx, ctrl: c.controlIdx, path: null, page: i, x: c.x, y: c.y, w: c.w, h: c.h }));
    const setProps = (o, v) => tb.setTableProps(inT(o), v), mv = new ObjectMove(ops, { props: (o) => tb.tableProps(inT(o)), setProps, list });
    setProps(list(0)[0], { treatAsChar: false, textWrap: 'TopAndBottom', vertRelTo: 'Para', horzRelTo: 'Para', vertAlign: 'Top', horzAlign: 'Left', vertOffset: 0, horzOffset: 0 });
    ops.layoutChanged();
    const o = list(0)[0], q = mv.moveFloat(o, 0, o.x, o.y + dy);
    assert.ok(q, '표가 남아 있다');
    for (let i = 0; i < doc.getParagraphCount(0); i++) for (let k = 0; k <= doc.getParagraphLength(0, i); k += 4) {
      if (!ops.text(P(i)).replace(/\uFFFC/g, '')) break;
      const r = ops.rect(P(i, k));
      if (r?.pageIndex === q.page) assert.ok(Math.min(r.y + r.height, q.y + q.h) - Math.max(r.y, q.y) <= 2, `자리 차지 표가 ${i}째 문단과 겹침 (${JSON.stringify({ own, gap, dy })})`);
    }
    pass++; doc.free();
  }
}

// ---------------------------------------------------------------- 묶어서 고쳐도 하나씩 고친 것과 같다
{
  const run = (batch) => {
    const { doc, ops } = text(Array.from({ length: 80 }, (_, i) => '새로운 직업이 등장하고 있으며 직업세계가 바뀐다 '.repeat(2) + i));
    const b = (f) => { if (batch) doc.beginBatch(); try { f(); } finally { if (batch) doc.endBatch(); } };
    for (let k = 0; k < 3; k++) {
      b(() => ops.stepChar(P(2, 3), P(4, 30), 'spacings', 1, -50, 50));
      b(() => ops.applyPara(P(30), P(60), { lineSpacing: 170 + k * 10, lineSpacingType: 'Percent' }));
      b(() => ops.applyChar(P(40, 0), P(44, 20), { fontSize: 1200 + k * 100 }));
    }
    return Array.from({ length: doc.pageCount() }, (_, i) => doc.renderPageSvg(i)).join('\n');
  };
  ok('묶음 처리', run(true) === run(false));
}

// ---------------------------------------------------------------- 문단 길이는 읽은 값을 그대로 써도 바뀌지 않는다
for (const ext of ['hwp', 'hwpx']) {
  const { doc, ops } = text(['가나다라 '.repeat(30)], ext), want = { marginLeft: 2000, marginRight: 1000, indent: -1500, spacingBefore: 1500, spacingAfter: 500 };
  const read = (o) => { const p = o.paraProps(P(0)); return Object.fromEntries(Object.keys(want).map((k) => [k, p[k]])); };
  const x = ops.rect(P(0)).x;
  ops.applyPara(P(0), P(0), want);
  ok('여백 20pt에서 내어쓰기', Math.round((ops.rect(P(0)).x - x) * 75 / 100) * 100, 2000);
  ok('읽은 값', read(ops), want);
  ops.applyPara(P(0), P(0), read(ops)); ok('다시 써도', read(ops), want);
  ops.applyPara(P(0), P(0), { lineSpacingType: 'Fixed', lineSpacing: 2500 }); ok('고정 줄 간격', ops.paraProps(P(0)).lineSpacing, 2500);
  ok('저장해도', read(new DocOps(re(doc, ext))), want);
}

// ---------------------------------------------------------------- 넣기
for (const ext of ['hwp', 'hwpx']) {
  const { doc: d, ops: o } = text(['가나다라마바사', '둘째 문단입니다', '셋째 문단', '넷째 문단'], ext); let p;
  I.setPageNumber(o, 0, { position: 5, format: 2, dash: false, start: 4 }); ok('쪽 번호', I.pageNumber(o, 0), { position: 5, format: 2, dash: false, start: 4 });
  I.setPageHide(o, 0, P(0), { hideHeader: true, hideFooter: false, hideMasterPage: false, hideBorder: false, hideFill: false, hidePageNum: true }); ok('감추기', I.pageHide(o, 0).hidePageNum);
  const a = P(1, 0), b = P(1, 2);
  I.addLink(o, a, b, { uri: 'https://a.kr' }); ok('링크', I.linkAt(o, P(1, 1))?.uri, 'https://a.kr'); ok('링크 밖', I.linkAt(o, P(1, 5)), null);
  I.changeLink(o, P(1, 1), I.linkAt(o, P(1, 1)), { uri: 'https://b.kr' }); ok('링크 고침', I.linkAt(o, P(1, 1))?.uri, 'https://b.kr');
  p = I.addRuby(o, P(2, 1), '본말', '덧말');
  ok('덧말 뒤', p.off, 2);
  p = I.addOverlap(o, p, { text: '10', shape: 1, innerSize: -3 }); ok('겹침 뒤', p.off, 3);
  ok('글', o.text(P(2)), '셋\uFFFC\uFFFC째 문단');
  p = o.insert(p, '뒤');
  ok('뒤에 침', o.text(P(2)), '셋\uFFFC\uFFFC뒤째 문단');
  ok('책갈피', I.addBookmark(o, P(0, 5), '하나'));
  ok('같은 이름', I.addBookmark(o, P(0, 0), '하나'), false);
  ok('책갈피 자리', I.bookmarks(o)[0].pos, P(0, 5));
  I.addField(o, P(3, 2), { guide: '이름을 적으세요', name: 'n' }); ok('누름틀', I.fieldAt(o, P(3, 2))?.guide, '이름을 적으세요');
  I.holdField(o, P(3, 2), true);
  p = o.replaceShort(P(3, 2), 0, '홍');
  p = o.replaceShort(p, 0, '길');
  p = o.replaceShort(p, 0, '동');
  ok('누름틀에 침', [I.fieldAt(o, p).start, I.fieldAt(o, p).end], [2, 5]);
  I.holdField(o, p, false);
  p = o.replaceShort(p, 0, '님');
  ok('밖에 침', [I.fieldAt(o, P(3, 3)).start, I.fieldAt(o, P(3, 3)).end], [2, 5]);
  I.addField(o, P(3, 7), { guide: 'ㄱ' }); I.holdField(o, P(3, 7), true); o.replaceShort(P(3, 7), 0, '끝글'); I.removeField(o, P(3, 8)); ok('틀만 지움', [o.text(P(3)), I.fieldAt(o, P(3, 8))], ['넷째홍길동님 끝글문단', null]);
  const c = o.table(P(3, 0), 2, 2);
  o.insert(c, '칸 안의 글');
  ok('칸 링크', !!I.addLink(o, at(c, 0, 0), at(c, 0, 1), { uri: 'https://c.kr' })); ok('칸 링크 읽기', I.linkAt(o, at(c, 0, 1))?.uri, 'https://c.kr');
  ok('칸 책갈피', I.addBookmark(o, at(c, 0, 3), '칸'));
  const bm = I.bookmarks(o).find((x) => x.name === '칸');
  ok('칸 책갈피 자리', [bm.pos.cell.ppi, bm.pos.off], [c.cell.ppi, 3]);
  const id = I.addMemo(o, P(0, 0), P(0, 2), '자람', '메모'); ok('메모', I.memos(o)[0]?.b, P(0, 2)); I.setMemo(o, id, '고친 메모'); ok('메모 고침', I.memos(o)[0]?.text, '고친 메모');
  p = I.splitSection(o, P(1, 0));
  ok('구역', [p.sec, d.getSectionCount(), o.text(p)], [1, 2, '둘째 문단입니다']);
  const n = re(d, ext), q = new DocOps(n);
  ok('다시: 구역', n.getSectionCount(), 2);
  ok('다시: 쪽 번호', I.pageNumber(q, 0), { position: 5, format: 2, dash: false, start: 4 }); ok('다시: 감추기', I.pageHide(q, 0).hidePageNum); ok('다시: 링크', I.linkAt(q, { ...P(0, 1), sec: 1 })?.uri, 'https://b.kr'); ok('다시: 책갈피', I.bookmarks(q).map((x) => x.name), ['하나', '칸']); ok('다시: 메모', I.memos(q)[0]?.text, '고친 메모');
  ok('다시: 누름틀', J(n.getFieldList()).map((f) => f.value || f.guide).includes('홍길동'));
  I.deleteBookmark(o, I.bookmarks(o)[0]);
  ok('하나만 지움', I.bookmarks(o).map((x) => x.name), ['칸']);
  for (const b of I.bookmarks(o)) I.deleteBookmark(o, b);
  ok('책갈피 지움', I.bookmarks(o).map((x) => x.name), []);
  I.removeLink(o, { ...P(0, 1), sec: 1 }, I.linkAt(o, { ...P(0, 1), sec: 1 })); ok('링크 지움', I.linkAt(o, { ...P(0, 1), sec: 1 }), null); I.removeMemo(o, id); ok('메모 지움', I.memos(o).length, 0);
}
ok('주소', ['www.a.kr', 'a@b.kr', 'https://x.kr/1?q=가', 'javascript:alert(1)', 'file:///c:/a', 'C:\\a', '가나'].map(I.linkUri), ['https://www.a.kr', 'mailto:a@b.kr', 'https://x.kr/1?q=가', null, null, null, null]);
// ---------------------------------------------------------------- 머리말·꼬리말·각주·미주
{
const { doc: d, ops } = text(Array.from({ length: 90 }, (_, i) => '문단 ' + i)), s = ops.side;
for (const make of [() => s.openHeader(1, true), () => s.openHeader(1, false, 2), () => s.insertNote(P(3, 2), 'footnote'), () => s.insertNote(P(7, 3), 'endnote')]) {
  let p = make();
  const k = p.box.kind, m = s.min(p);
  ops.layoutChanged();
  p = ops.insert(p, '가나다라마바사\n둘째 줄 글자');
  ops.layoutChanged();
  assert.equal(ops.paraCount(p), 2);
  assert.equal(p.para, 1);
  assert.equal(p.off, 7);
  assert.equal(ops.text(at(p, 0, 0)).trim(), '가나다라마바사');
  assert.ok(ops.rect(p));
  let q = ops.vertical(p, -1).pos;
  assert.equal(q.para, 0, k + ' 위로');
  assert.ok(ops.lineInfo(q).charEnd >= 7);
  const r = ops.rect(at(p, 1, 3));
  assert.deepEqual([ops.side.hit(p, r.x + 1, r.y + 4, ops.version).para, ops.side.hit(p, r.x + 1, r.y + 4, ops.version).off], [1, 3]);
  if (k === 'footnote' || k === 'endnote') assert.equal(s.noteAt(r.pageIndex, r.x + 1, r.y + 4, ops.version)?.box.kind, k);
  assert.equal(ops.selectionRects(at(p, 0, m + 1), at(p, 1, 3)).length, 2);
  ops.applyChar(at(p, 0, m), at(p, 0, m + 2), { bold: true }); assert.equal(ops.charProps(at(p, 0, m)).bold, true); assert.equal(ops.charProps(at(p, 0, m + 3)).bold, false);
  ops.stepChar(at(p, 0, m), at(p, 0, m + 4), 'spacings', 3, -50, 50);
  assert.equal(ops.charProps(at(p, 0, m + 3)).spacings[0], 3);
  ops.applyPara(p, p, { alignment: 'center' }); assert.equal(ops.paraProps(p).alignment, 'center');
  q = ops.deleteRange(at(p, 0, m + 2), at(p, 1, 3));
  ops.layoutChanged();
  assert.equal(ops.text(at(p, 0, 0)).trim(), '가나줄 글자', k);
  assert.equal(ops.paraCount(p), 1);
  q = ops.deleteRange(at(p, 0, 0), at(p, 0, ops.len(at(p, 0, 0))));
  assert.equal(q.off, m);
  if (isFinite(m) && k.includes('note')) assert.equal(ops.len(q), m, '번호는 남음');
  ops.insert(q, '끝');
  if (k === 'header') { p = s.field(at(q, 0, 1), 1); assert.equal(ops.text(p), '끝#'); }
  const h = new History(ops);
  h.begin(q);
  ops.insert(q, '되돌릴 글');
  assert.equal(h.undo(q).box.kind, k);
  assert.ok(!ops.text(q).includes('되돌릴'));
  pass++;
}}

// ---------------------------------------------------------------- 서식·찾기
for (const ext of ['hwp', 'hwpx']) { const open = (d) => new DocOps(re(d, ext));
  { const { doc: d, ops: o } = text(['하나', '둘', '셋', '넷', '다섯', '여섯', '일곱'], ext); const id = F.numberingId(o, 0); F.setHead(o, P(0), P(3, 1), { type: 'Number', id }); F.stepLevel(o, P(1), P(2, 1), 1); F.stepLevel(o, P(2), P(2), 1); ok('수준', [0, 1, 2, 3].map((i) => F.headOf(o, P(i)).level), [0, 1, 2, 0]); ok('같은 번호 다시', F.numberingId(o, 0), id); ok('모양 찾기', F.numberingIndex(o, id), 0);
    F.setHead(o, P(4), P(5), { type: 'Bullet', id: F.bulletId(o, '■') }); ok('글머리표', F.bulletOf(o, F.headOf(o, P(4)).id), '■'); ok('같은 글머리표', F.bulletId(o, '■'), F.headOf(o, P(4)).id); F.setHead(o, P(6), P(6), { type: 'Number', id }); F.changeList(o, P(6), F.numberingId(o, 0, true, 5)); ok('앞 목록', F.listsBefore(o, P(6)), [id]); F.setHead(o, P(5), P(5), { type: 'None' }); ok('뗌', F.headOf(o, P(5)).type, 'None'); const r = open(d); ok('다시 번호', [0, 1, 2, 3, 4, 5, 6].map((i) => F.headOf(r, P(i)).type[0] + F.headOf(r, P(i)).level), ['N0', 'N1', 'N2', 'N0', 'B0', 'N0', 'N0']); }
  { const { doc: d, ops: o } = text(['하나', '둘', '셋', '넷'], ext); let r = T.moveParagraphs(o, P(1, 1), P(1, 1), -1); ok('위로', [T1(o, 4), r[0].para, r[0].off], [['둘', '하나', '셋', '넷'], 0, 1]); r = T.moveParagraphs(o, P(0), P(1, 1), 1); ok('둘 아래로', T1(o, 4), ['셋', '둘', '하나', '넷']); ok('끝', T.moveParagraphs(o, P(3), P(3), 1), null); ok('구역 그대로', J(d.getPageInfo(0)).width > 700); }
  for (const [n, shape, line, fill] of [['c2', 2, null, ''], ['c3', 3, { type: 1, width: 113, color: '#0d9488' }, '#fff2cc'], ['cm', 'margin', null, '']]) { const { doc: d, ops: o } = text(['앞 문단', '가나다라 마바사 아자차카 타파하 '.repeat(9), '다음'], ext); const t0 = o.text(P(1)); F.setDropCap(o, P(1), { shape, line, fill, gap: 300 }); ok('장식 ' + n, [F.dropCap(o, P(1))?.shape, F.dropCap(o, P(1))?.char, o.text(P(1)).slice(0, 2)], [shape, '가', '나다']); const r = open(d); ok('다시 장식 ' + n, F.dropCap(r, P(1))?.shape, shape); F.setDropCap(o, P(1), { shape: 2, line: null, fill: '', gap: 0 }); ok('다시 고침', F.dropCap(o, P(1)).shape, 2); F.removeDropCap(o, P(1)); ok('장식 뗌', [o.text(P(1)), F.dropCap(o, P(1))], [t0, null]); }
  { const { doc: d, ops: o } = text(['제목', '본문'], ext); const id = F.createStyle(o, { name: '큰 제목', englishName: 'Big' }, { bold: true, fontSize: 2000 }, { alignment: 'center' }); o.applyStyle(P(0), P(0), id); const s = () => { const c = o.charProps(P(0)), q = o.paraProps(P(0)); return [c.bold, c.fontSize, q.alignment, o.styleAt(P(0)).name]; }; ok('스타일', s(), [true, 2000, 'center', '큰 제목']); F.changeStyle(o, id, { name: '더 큰 제목', englishName: 'Big' }, { fontSize: 2400 }, { alignment: 'right' }); ok('스타일 고침', s(), [true, 2400, 'right', '더 큰 제목']); const r = open(d); ok('다시 스타일', [r.styleAt(P(0)).name, r.charProps(P(0)).fontSize], ['더 큰 제목', 2400]); F.deleteStyle(o, id); ok('지운 뒤', o.styles().some((x) => x.id === id && x.name === '더 큰 제목'), false); let e = 0; try { F.deleteStyle(o, 0); } catch { e = 1; } ok('바탕글은 못 지움', e, 1); }
  { const { doc: d, ops: o } = text(['앞', '국어\t영어\t수학', '80\t90\t85', '70\t80', '뒤'], ext); o.applyChar(P(1, 0), P(1, 2), { bold: true }); const c = F.textToTable(o, P(1, 0), P(3, 5), { by: 'auto' }); const t = new TableOps(o); ok('표', [o.tableDims(c).rowCount, o.tableDims(c).colCount, t.text(c, 4), t.text(c, 8), o.charProps(o.cellStart(c, 0)).bold, !!o.charProps(o.cellStart(c, 1)).bold], [3, 3, '90', '', true, false]); const q = F.tableToText(o, t, c, '\t'); o.layoutChanged(); ok('글로', [T1(o, 5), d.getParagraphCount(0)], [['앞', '국어\t영어\t수학', '80\t90\t85', '70\t80\t', '뒤'], 5]); }
  { const { doc: d, ops: o } = text(['사과 사과나무', '배 Apple 사과', '셋'], ext); o.applyChar(P(0, 0), P(0, 2), { bold: true }); const c = o.table(P(2, 1), 1, 2); o.insert(c, '칸 사과'); const h = (x) => G.findAll(o, x).map((y) => [y.p.cell ? 'c' : y.p.para, y.p.off, y.len].join()); ok('찾기', h({ q: '사과' }), ['0,0,2', '0,3,2', '1,8,2', 'c,2,2']); ok('낱말', h({ q: '사과', word: true }), ['0,0,2', '1,8,2', 'c,2,2']); ok('굵은 것', h({ q: '사과', cond: { bold: true } }), ['0,0,2']); ok('서식만', h({ cond: { bold: true } }), ['0,0,2']); ok('대소문자', [h({ q: 'apple' }).length, h({ q: 'apple', caseSensitive: true }).length], [1, 0]);
    G.replaceHits(o, G.findAll(o, { q: '사과' }), '바나나', { char: { italic: true } }); ok('바꿈', [o.text(P(0)), o.text(P(1)), o.text(c), o.charProps(P(0)).bold, o.charProps(P(0)).italic, !!o.charProps(P(0, 4)).bold], ['바나나 바나나나무', '배 Apple 바나나', '칸 바나나', true, true, false]); }
  { const { doc: d, ops: o } = text(['짧은 글', '가나다라 마바사 아자차카 타파하 '.repeat(8), '끝'], ext); o.pageBreak(P(2)); o.layoutChanged(); const L = G.lineIndex(o); ok('줄 가기', [2, 3, L.total].map((n) => L.of(L.at(n))), [2, 3, L.total]); ok('쪽 가기', G.pageStart(o, 1), { sec: 0, para: d.getParagraphCount(0) - 1, off: 0, cell: null }); d.insertFootnote(0, 1, 3); o.layoutChanged(); ok('다음 각주', G.nextControl(o, P(0), 'fn'), P(1, 3)); ok('스타일 가기', G.nextStyle(o, P(0), 0), P(1)); }
}
// ---------------------------------------------------------------- 찾기의 선택 사항
{ const { ops: o } = text(['보통 명사 보통명사', '한글 한문 한 대한', '민족은 민족이 민족으로 민족들', '간 난 국밥 2026년'], 'hwpx');
  const h = (x) => G.findAll(o, x).map((y) => o.text(y.p).slice(y.p.off, y.p.off + y.len));
  ok('띄어쓰기 무시', h({ q: '보통 명사', spaces: true }), ['보통 명사', '보통명사']); ok('여러 단어', h({ q: '한글; 국밥', many: true }), ['한글', '국밥']);
  ok('아무개', [h({ q: '한?', wild: true }), h({ q: '한*', wild: true })], [['한글', '한문'], ['한글', '한문', '한', '한']]); ok('기호 그대로', h({ q: '한?' }), []);
  ok('자소', [h({ q: 'ㄱㅂ', jamos: true }), h({ q: '~ㄴ', jamos: true }).slice(-3), h({ q: '구바', jamos: true })], [['국밥'], ['간', '난', '년'], ['국밥']]);
  ok('조건식', [h({ q: '\\z', regex: true }), h({ q: '[가-깋]\\k', regex: true }), h({ q: '^한', regex: true }).length, h({ q: '{2}.\\0', regex: true })], [['2026'], ['국밥'], 3, ['202']].map((v, i) => (i === 1 ? h({ q: '[가-깋][가-힣]', regex: true }) : v)));
  let bad = false; try { G.findAll(o, { q: '[가', regex: true }); } catch { bad = true; } ok('틀린 조건식', bad, true);
  G.replaceHits(o, G.findAll(o, { q: '민족' }), '겨레', { josa: true }); ok('조사', o.text(P(2)), '겨레는 겨레가 겨레로 겨레들'); ok('조사 셈', [G.fixJosa('길', '문', '로 '), G.fixJosa('a', '문', '는'), G.fixJosa('책', '글', '을')], [[1, '으로'], null, null]); }
// ---------------------------------------------------------------- 묶음 빈칸·고정폭 빈칸은 저장해도 그대로다
for (const ext of ['hwp', 'hwpx']) {
  const { doc, ops } = text(['가나 다라'], ext);
  ops.insert(P(0, 1), '\u00a0'); ops.insert(P(0, 3), '\u2007');
  ok(`${ext} 빈칸 두 가지`, new DocOps(re(doc, ext)).text(P(0)), '가\u00a0나\u2007 다라');
}

// ---------------------------------------------------------------- 글자·문단·도형 모양은 저장해도 번호와 길이가 그대로다
for (const ext of ['hwp', 'hwpx']) {
  const { doc, ops } = text(Array.from({ length: 12 }, () => '가나다라마바'), ext);
  for (let i = 0; i < 11; i++) {
    ops.applyChar(P(i), P(i, 2), { underline: true, underlineType: 'Bottom', underlineShape: i, underlineColor: '#ff0000' });
    ops.applyChar(P(i, 2), P(i, 4), { strikethrough: true, strikeShape: i }); ops.applyChar(P(i, 4), P(i, 6), { outlineType: Math.min(i, 6) });
  }
  ops.applyPara(P(11), P(11), { tabStops: [{ position: 10000, type: 1, fill: 3 }], keepLines: true });
  const o = new DocOps(re(doc, ext)), all = Array.from({ length: 11 }, (_, i) => i);
  ok(`${ext} 밑줄 모양`, all.map((i) => o.charProps(P(i)).underlineShape), all);
  ok(`${ext} 취소선 모양`, all.map((i) => o.charProps(P(i, 3)).strikeShape), all);
  ok(`${ext} 외곽선 모양`, all.map((i) => o.charProps(P(i, 5)).outlineType), all.map((i) => Math.min(i, 6)));
  const p = o.paraProps(P(11)); ok(`${ext} 탭·문단 보호`, [p.tabStops.map((t) => [t.position, t.type, t.fill]), p.keepLines], [[[10000, 1, 3]], true]);
  ok(`${ext} 서로 다른 값`, [ops.mixed([[P(0), P(0, 6)]], 'char').has('underline'), ops.mixed([[P(0), P(0, 2)]], 'char').size], [true, 0]);
}

// ---------------------------------------------------------------- 끄는 개체는 기준(문단·쪽·종이)을 넘지 않는다
{
  const area = { width: 800, height: 1100, left: 100, right: 700, top: 120, bottom: 1000, columns: [{ x: 100, width: 600 }] };
  const o = { page: 0, x: 200, y: 300, w: 200, h: 100 }, go = (p, page, x, y, v = o, a = area) => { const r = within(a, p, v, page, x, y); return [r.x, r.y]; };
  const para = { horzRelTo: 'Para', vertRelTo: 'Para', outerMarginLeft: 300, outerMarginRight: 300 }, paper = { horzRelTo: 'Paper', vertRelTo: 'Paper' };
  ok('문단: 왼쪽·위', go(para, 0, 20, 10), [104, 120]);
  ok('문단: 오른쪽·아래', go(para, 0, 900, 5000), [496, 900]);
  ok('문단: 안에서는 그대로', go(para, 0, 250, 700), [250, 700]);
  ok('종이: 종이 끝까지', [go(paper, 0, 20, 10), go(paper, 0, 900, 5000)], [[20, 10], [600, 1000]]);
  ok('이미 밖에 있으면 그 자리까지', go(para, 0, 10, 20, { ...o, x: 50, y: 60 }), [50, 60]);
  ok('다른 쪽에서는 본문 안', go(para, 1, 50, 60, { ...o, y: 60 }), [104, 120]);
  ok('두 단: 가까운 단 안', go({ ...para, outerMarginLeft: 0, outerMarginRight: 0 }, 0, 500, 300, o, { ...area, columns: [{ x: 100, width: 280 }, { x: 420, width: 280 }] }), [500, 300]);
  ok('쪽보다 긴 표는 위만', go(para, 0, 250, 700, { ...o, h: 2000 })[1], 700);
}

// ---------------------------------------------------------------- 커서가 든 표의 투명 선: 어느 쪽 셀에도 선이 없는 경계만
{
  const { bareEdges } = await import('../src/edit/table-lines.js');
  const box = (cellIdx, x, y, w = 10, h = 10) => ({ cellIdx, x, y, w, h }), all = { left: true, right: true, top: true, bottom: true }, none = { left: false, right: false, top: false, bottom: false };
  ok('둘 다 투명하면 가운데는 한 번만', bareEdges([box(0, 0, 0), box(1, 10, 0)], () => all).length, 7);
  ok('선이 있으면 없음', bareEdges([box(0, 0, 0), box(1, 10, 0)], () => none), []);
  ok('이웃 셀의 선도 본다', bareEdges([box(0, 0, 0), box(1, 10, 0)], (i) => (i ? none : all)).some(([a, , b]) => a === 10 && b === 10), false);
  ok('합친 셀 옆은 선 없는 구간만', bareEdges([box(0, 0, 0, 10, 20), box(1, 10, 0), box(2, 10, 10)], (i) => (i === 1 ? none : all)).filter(([a, , b]) => a === 10 && b === 10), [[10, 10, 10, 20]]);
}

// ---------------------------------------------------------------- 언어마다 따로 정한 글꼴, 글꼴 바꾸기, 문서 요약
{
  const { replaceFont, fontUse } = await import('../src/edit/font-ops.js');
  const seven = (v) => Array.from({ length: 7 }, (_, i) => v[i] ?? null);
  for (const ext of ['hwp', 'hwpx']) {
    const { doc, ops } = text(['한글 abc', '둘째 줄']);
    ops.applyChar(P(0), P(0, 6), { langs: { fontNames: seven(['궁서', 'Arial']), ratios: seven([80]), spacings: seven([null, 10]) } });
    const back = new DocOps(re(doc, ext)), c = back.charProps(P(0)), rest = back.charProps(P(1));
    ok(`${ext}: 한글·영문 글꼴이 따로 남음`, c.fontFamilies.slice(0, 2), ['궁서', 'Arial']);
    ok(`${ext}: 나머지 칸은 그대로`, c.fontFamilies.slice(2), rest.fontFamilies.slice(2));
    ok(`${ext}: 장평은 한글만, 자간은 영문만`, [c.ratios.slice(0, 3), c.spacings.slice(0, 3)], [[80, 100, 100], [0, 10, 0]]);
    ok(`${ext}: 다른 문단은 안 바뀜`, [rest.fontFamilies[0] === '궁서', rest.ratios[0]], [false, 100]);
    ok(`${ext}: 글꼴 바꾸기는 그 글꼴 칸만`, [replaceFont(back, 'Arial', '돋움'), back.charProps(P(0)).fontFamilies.slice(0, 2)], [1, ['궁서', '돋움']]);
    ok(`${ext}: 쓴 글꼴 목록`, [[...(fontUse(back).get('돋움') || [])], fontUse(back).has('Arial')], [[1], false]);
    const sum = { title: '가정 통신문', subject: '체험 학습', author: '자람', keywords: '학교, 안내', comments: '둘째 판' };
    doc.setDocumentSummary(JSON.stringify(sum));
    const got = J(re(doc, ext).getDocumentSummary());
    ok(`${ext}: 문서 요약이 남음`, Object.fromEntries(Object.keys(sum).map((k) => [k, got[k]])), sum);
  }
}

console.log(`고치기 시험 둘째 묶음 ${pass}개 통과`);
