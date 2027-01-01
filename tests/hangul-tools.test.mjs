// 한글 도구 시험: 번호 모양 직접 만들기, 찾아보기, 차트, 쪽 중간의 단, 다각형·곡선·호, 도형 채우기. 저장한 뒤 다시 열어서도 본다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps, at } = await import('../src/edit/doc-ops.js');
const F = await import('../src/edit/format-ops.js'), L = await import('../src/edit/long-ops.js'), I = await import('../src/edit/index-ops.js'), C = await import('../src/edit/chart-ops.js'), G = await import('../src/edit/page-ops.js'), D = await import('../src/edit/draw-path.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

let pass = 0;
const J = JSON.parse, P = (para, off = 0, sec = 0) => ({ sec, para, off, cell: null });
const ok = (name, got, want = true) => { assert.deepEqual(got === undefined ? null : got, want, name); pass++; };
const make = (lines, ext) => { const doc = new HwpDocument(blankBytes(HwpDocument, ext)), ops = new DocOps(doc); let c = P(0); lines.forEach((t, i) => { if (i) c = ops.split(c); c = ops.insert(c, t) || at(c, c.para, t.length); }); return { doc, ops }; };
const again = (d, ext) => { const doc = new HwpDocument(new Uint8Array(ext === 'hwp' ? d.exportHwp() : d.exportHwpx())); return { doc, ops: new DocOps(doc) }; };
const both = (d, o, ext, fn) => { fn(o, `${ext}`); for (const e of ['hwpx', 'hwp']) fn(again(d, e).ops, `${ext}→${e}`); };

// 화면을 쓰지 않는 셈
ok('묶음', ['사과', '까치', 'apple', '3월', 'ㅎ', '(가)'].map(I.headOfWord), ['ㅅ', 'ㄱ', 'A', '#', 'ㅎ', '#']);
ok('표에서 차트', C.fromRows([['', '1반', '2반'], ['3월', '1,200', '없음'], ['4월', '5%', null]]), { labels: ['3월', '4월'], series: [{ name: '1반', values: ['1200', '5'] }, { name: '2반', values: ['0', '0'] }] });
ok('한 줄로는 차트가 안 됨', C.fromRows([['가', '나']]), null);
ok('끈 쪽의 호', [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => D.quarterOf(x, y)), [0, 1, 2, 3]);

for (const ext of ['hwpx', 'hwp']) {
  { // 번호 모양 직접 만들기. 쉼표·괄호·빈 서식도 그대로 남는다
    const own = { f: ['<^1>', '^1-^2,', '[^3]', '{^4}', '', '(^6)', '^7'], n: [12, 5, 13, 2, 0, 9, 3] }, { doc, ops } = make(['하나', '둘', '셋', '제목', '끝'], ext);
    ok(`${ext} 보기 글`, F.numberingSample(own, 7), ['<일>', '일-a,', '[一]', '{Ⅰ}', '', '(㉮)', 'i']);
    const id = F.numberingId(ops, own); F.setHead(ops, P(0), P(2, 1), { type: 'Number', id }); F.stepLevel(ops, P(1), P(1), 1);
    ok(`${ext} 같은 모양은 다시 쓴다`, F.numberingId(ops, own), id);
    ops.applyPara(P(3), P(3), { headType: 'Outline', numberingId: 0, paraLevel: 0 }); L.setOutlineNumbering(ops, 0, own);
    both(doc, ops, ext, (o, n) => {
      ok(`${n} 번호`, F.numberingKind(o, F.headOf(o, P(0)).id), own); ok(`${n} 목록에 없는 모양`, F.numberingIndex(o, F.headOf(o, P(0)).id), -1);
      ok(`${n} 개요 번호`, L.outlineNumbering(o, 0).kind, own); ok(`${n} 둘째 수준`, F.headOf(o, P(1)).level, 1);
      const seen = o.doc.renderPageSvg(0).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s/g, '');
      ok(`${n} 그린 번호`, ['<일>하나', '일-a,둘', '<이>셋', '<일>제목'].filter((t) => !seen.includes(t)), []);
    });
  }
  { // 찾아보기
    const { doc, ops } = make(['사과는 나무에서 자란다', '포도와 사과', 'apple 나무', '끝'], ext);
    ok(`${ext} 모든 문단에 표시`, I.addIndexMark(ops, P(0), { first: '사과', all: true }), 2); ok(`${ext} 두 번 달지 않음`, I.addIndexMark(ops, P(0), { first: '사과', all: true }), 0);
    I.addIndexMark(ops, P(1, 0), { first: '포도' }); I.addIndexMark(ops, P(2, 0), { first: 'apple' }); I.addIndexMark(ops, P(2, 0), { first: '사과', second: '나무' });
    ops.applyPara(P(1), P(1), { pageBreakBefore: true });
    both(doc, ops, ext, (o, n) => {
      ok(`${n} 글은 그대로`, o.text(P(1)).replace(/\uFFFC/g, ''), '포도와 사과');
      ok(`${n} 모으기`, I.indexEntries(o).map((w) => [w.head, w.first, w.pages, w.subs]), [['ㅅ', '사과', [1, 2], [{ second: '나무', pages: [2] }]], ['ㅍ', '포도', [2], []], ['A', 'apple', [2], []]]);
    });
    const end = I.makeIndex(ops, P(3, ops.len(P(3))), { title: true, heads: true, columns: 2, leader: 3 });
    const rows = ['끝', '<찾아보기>', 'ㅅ', '사과\t1, 2', '나무\t2', 'ㅍ', '포도\t2', 'A', 'apple\t2'];
    ok(`${ext} 끝 자리`, [end.para, end.off], [11, 7]);
    both(doc, ops, ext, (o, n) => {
      ok(`${n} 만든 글`, Array.from({ length: 9 }, (_, i) => o.text(P(3 + i)).replace(/\uFFFC/g, '')), rows);
      ok(`${n} 두 단`, [4, 5, 11].map((k) => J(o.doc.getColumnDefAt(0, k)).columnCount), [1, 2, 2]);
    });
  }
  for (const [type] of C.CHARTS) { // 차트
    const { doc, ops } = make(['차트:', '끝'], ext), v = { labels: ['1월', '2월', '3월'], series: [{ name: '자람', values: ['3', '5.5', '2'] }, { name: '도담 & <나>', values: ['4', '-1', '6'] }] };
    const q = C.addChart(ops, P(0, 3), { type, title: '보기', legend: 'b', ...v }, 30000, 18000);
    ok(`${ext} ${type} 뒤 자리`, [q.para, q.off], [0, 4]);
    const o0 = C.charts(ops)[0], pos = { sec: 0, para: 0, ctrl: o0.control }, read = (o) => { const r = C.chartData(o, { ...pos, ctrl: C.charts(o)[0].control }); return r && [r.plot, r.labels, r.series]; };
    both(doc, ops, ext, (o, n) => ok(`${n} ${type} 값`, read(o), [type, v.labels, v.series]));
    ok(`${ext} ${type} 그린 이름`, ops.doc.renderPageSvg(0).includes('도담 &amp; &lt;나&gt;') || C.isRound(type));
    C.setChartData(ops, pos, { labels: v.labels, series: [v.series[0], { ...v.series[1], values: ['4', '9', '6'] }] }); ok(`${ext} ${type} 특수 글자 이름은 두고 값만`, read(ops)[2][1], { name: '도담 & <나>', values: ['4', '9', '6'] });
    assert.throws(() => C.setChartData(ops, pos, { labels: ['<', '2월', '3월'], series: v.series }), /쓸 수 없습니다/);
    const next = { labels: ['봄', '여름', '가을', '겨울'], series: [{ name: '자람', values: ['1', '2', '3', '4'] }] };
    C.setChartData(ops, pos, next);
    both(doc, ops, ext, (o, n) => { ok(`${n} ${type} 고친 값`, read(o), [type, next.labels, next.series]); ok(`${n} ${type} 고를 수 있음`, J(o.doc.getPageControlLayout(0)).controls.filter((c) => c.type === 'ole').length, 1); });
  }
  { // 단: 고른 글만, 커서부터
    const { doc, ops } = make(['가', '나', '다', '라', '마'], ext), n = (o) => [0, 1, 2, 3, 4].map((k) => J(o.doc.getColumnDefAt(0, k)).columnCount);
    G.setColumns(ops, 0, { count: 2, type: 0, spacing: 2268, line: { type: 1, width: 1 }, scope: 'sel' }, P(1), P(2, 1));
    both(doc, ops, ext, (o, e) => ok(`${e} 고른 글만 두 단`, n(o), [1, 2, 2, 1, 1]));
    G.setColumns(ops, 0, { count: 3, type: 0, spacing: 1000, scope: 'here' }, P(4), P(4));
    both(doc, ops, ext, (o, e) => ok(`${e} 커서부터 세 단`, n(o), [1, 2, 2, 1, 3]));
    G.setColumns(ops, 0, { count: 1, type: 0, spacing: 0, scope: 'sec' }, P(0), P(0));
    both(doc, ops, ext, (o, e) => ok(`${e} 구역 모두 한 단`, n(o), [1, 1, 1, 1, 1]));
  }
}
// 표마당: 모든 모양이 저장한 뒤에도 그대로인가
{
  const { LOOKS, dress, wear } = await import('../src/edit/table-looks.js'), { TableOps } = await import('../src/edit/table-ops.js');
  const c = (row, col, rowSpan = 1, colSpan = 1) => ({ row, col, rowSpan, colSpan }), all = { head: true, side: true, total: true, band: true }, teal = LOOKS.find((l) => l.id === 'teal'), three = LOOKS.find((l) => l.id === 'three');
  ok('꾸밀 곳', [c(0, 0), c(1, 0), c(3, 0), c(1, 1), c(2, 1), c(2, 1, 2)].map((x) => dress(teal, all, x, 4, 3).fill), ['#0f766e', '#e6f4f2', '#ccebe7', null, '#f1f9f8', '#ccebe7']);
  ok('맞닿은 칸의 선은 같다', LOOKS.every((l) => [0, 1, 2].every((r) => dress(l, all, c(r, 1), 4, 3).bottom === dress(l, all, c(r + 1, 1), 4, 3).top)));
  ok('가로줄 셋', [0, 1, 2, 3].map((r) => { const d = dress(three, { head: true }, c(r, 0), 4, 3); return [d.top.type, d.bottom.type, d.left.type]; }), [[1, 1, 0], [1, 0, 0], [0, 0, 0], [0, 1, 0]]);
  for (const ext of ['hwpx', 'hwp']) for (const look of LOOKS) {
    const { doc, ops } = make(['표'], ext), p = ops.table(P(0, 1), 4, 3), t = new TableOps(ops);
    t.merge(p, { ...t.region(p, 9), c1: 1, cells: t.cells(p).filter((x) => x.row === 3 && x.col < 2) });
    for (const x of t.cells(p)) ops.insert(ops.cellStart(p, x.cellIdx), `칸${x.cellIdx}`);
    wear(t, p, teal, all); wear(t, p, look, all);
    both(doc, ops, ext, (o, n) => {
      const u = new TableOps(o), bad = [];
      for (const x of u.cells(p)) {
        const w = dress(look, all, x, 4, 3), q = u.props(p, x.cellIdx), ch = o.charProps(o.cellStart(p, x.cellIdx));
        if ((q.fillType === 'solid' ? q.fillColor : null) !== w.fill || ch.textColor !== w.color || !!ch.bold !== w.bold) bad.push([x.cellIdx, q.fillType, q.fillColor, ch.textColor, ch.bold, w]);
        for (const [k, b] of [['top', q.borderTop], ['bottom', q.borderBottom], ['left', q.borderLeft], ['right', q.borderRight]]) if (b.type !== w[k].type || (b.type && (b.width !== w[k].width || b.color !== w[k].color))) bad.push([x.cellIdx, k, b, w[k]]);
      }
      ok(`${n} ${look.name}`, bad, []);
    });
  }
}
console.log(`한글 도구 ${pass}개 통과`);
